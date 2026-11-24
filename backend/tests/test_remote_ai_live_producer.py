"""VS-223: Producer permission is added only by a project-local, device/session opt-in."""
from __future__ import annotations

import json
from types import SimpleNamespace
from uuid import uuid4

import pytest
from sqlmodel import select

import test_remote_ai_access as x
from test_remote_ai_access import rig  # noqa: F401 -- pytest fixture
from voxarium_studio.ai_access import projection, protocol, service
from voxarium_studio.ai_access.transport import DeviceCredentials
from voxarium_studio.models.teams import TeamMember, TeamTask
from voxarium_studio.teams.producer_identity import is_producer


SCOPE = "owner_producer_thread"
PATH = "/ai-access/host/producer"


async def producer_member(pc):
    async with pc.context.db.session() as session:
        member = next(row for row in (await session.exec(select(TeamMember))).all() if is_producer(row))
        member.agent_backend = x.BACKEND
        member.model = "fixture-model"
        member.isolate_worktree = False
        session.add(member)
    return member


async def producer_chat(pc, member, title):
    return x._ok(await pc.project_api("POST", "/chats", json={
        "member_id": member.id, "title": title, "producer_mode": True,
    }), 201)


async def producer_permission(pc, android, chat, *, allow, include_plan=False):
    data = x._ok(await pc.project_api("GET", PATH))
    return await pc.project_api("PUT", PATH, json={
        "export_id": data["export_id"], "expected_revision": data["export_revision"],
        "registration_id": android, "session_id": chat, "enabled": allow,
        **({"include_plan": True} if include_plan else {}),
    })


async def directory(sock):
    await sock.send(json.dumps({"acp": 1, "type": "directory.list", "request_id": str(uuid4()), "body": {}}))
    return json.loads(await sock.recv())["body"]["result"]["targets"]


async def request(sock, entry, op, payload, *, mutation=False):
    fields = {"expected_resource_revision": 1} if op == "chat.send" else {}
    parsed = protocol.RequestBody.from_wire(x._request(entry, op, payload, mutation=mutation, **fields))
    await sock.send(json.dumps({"acp": 1, "type": "request", "request_id": str(uuid4()),
                                "body": service._wire_request(parsed)}))
    return json.loads(await sock.recv())["body"]


@pytest.mark.parametrize("rig", [True], indirect=True)
async def test_producer_share_does_not_expand_old_consent_or_general_grants(rig):
    from voxarium_studio_remote.auth import hash_token

    pc = rig.executor
    await x._select_project(rig, pc)
    _, _, ordinary = await pc.in_home(x._seed_local_rows, pc)
    producer = await pc.in_home(producer_member, pc)
    chat = await producer_chat(pc, producer, "Original Producer")
    private = await producer_chat(pc, producer, "Unshared Producer")
    await pc.in_home(pc.context.chats.record, chat["id"], producer.id, role="assistant",
                     kind="text", text="Visible message")
    await pc.in_home(pc.context.chats.record, chat["id"], producer.id, role="system",
                     kind="text", text="Hidden system instruction")
    await pc.in_home(pc.context.chats.record, chat["id"], producer.id, role="assistant",
                     kind="thinking", text="Hidden reasoning")
    await pc.in_home(pc.context.chats.record, chat["id"], producer.id, role="assistant",
                     kind="tool_use", text="Hidden tool payload")
    android, token = x._register_android(rig, pc.user_id)
    same_owner, _ = x._register_android(rig, pc.user_id)
    outside_key = "fixture-key-other-producer-owner"
    outside = rig.remote.state.store.create_user("outside-producer-owner", hash_token(outside_key))
    outside_android, _ = x._register_android(rig, outside.id)
    await rig.requester.register(rig.wire, rig.server_id)

    assert (await pc.project_api("GET", PATH)).status_code == 404
    host = "/ai-access/host"
    assert x._ok(await pc.project_api("PUT", host, json={"enabled": True}))["confirmed"]
    preview = x._ok(await pc.project_api("GET", PATH))
    assert {row["id"] for row in preview["sessions"]} == {chat["id"], private["id"]}
    assert {row["id"] for row in preview["devices"]} == {android.id, same_owner.id}
    assert preview["shares"] == []
    for device in (outside_android.id, rig.requester.id):
        assert (await producer_permission(pc, device, chat["id"], allow=True)).status_code == 403
    assert (await producer_permission(pc, android.id, ordinary.id, allow=True)).status_code == 404
    assert (await pc.project_api("PUT", PATH, json={
        "export_id": preview["export_id"], "expected_revision": preview["export_revision"] + 1,
        "registration_id": android.id, "session_id": chat["id"], "enabled": True,
    })).status_code == 409

    transport = rig.wire.transport()
    async with transport.connect(x.URL, pc.key, DeviceCredentials(android.client_id, token)) as sock:
        await sock.recv()  # HELLO

        async def shares():
            return [row for row in await directory(sock) if row["grant"]["resource_scope"] == SCOPE]

        assert await shares() == []
        assert x._ok(await pc.project_api("PUT", host, json={"enabled": True}))["confirmed"]
        assert await shares() == []
        for _ in range(2):
            assert x._ok(await producer_permission(pc, android.id, chat["id"], allow=True)) == {"state": "active"}
        entry, = await shares()
        record, = [row.record for row in rig.remote.state.ai_store.grants_for(android.id)
                   if row.record["resource_scope"] == SCOPE]
        assert record["resource_ids"] == [chat["id"]]
        assert all(row.record["resource_scope"] != SCOPE for row in rig.remote.state.ai_store.grants_for(same_owner.id))

        listed = x._result(await request(sock, entry, "resource.list", {"kind": "chat"}))
        assert [item["resource_id"] for item in listed["items"]] == [chat["id"]]
        for resource in (private["id"], ordinary.id):
            assert (await request(sock, entry, "resource.get", {"resource_id": resource}))["state"] == "rejected"
        history = x._result(await request(sock, entry, "transcript.page", {"resource_id": chat["id"]}))
        assert [item["text"] for item in history["items"]] == ["Visible message"]
        assert (await request(sock, entry, "stream.subscribe", {"resource_id": chat["id"], "topic": "status"}))["state"] == "rejected"
        assert (await request(sock, entry, "chat.send", {"resource_id": private["id"], "text": "Not this chat"},
                              mutation=True))["state"] == "rejected"
        slash = await request(sock, entry, "chat.send", {"resource_id": chat["id"], "text": "/model fixture"},
                              mutation=True)
        assert slash["state"] == "rejected" and slash["code"] == "denied"
        await pc.in_home(pc.context.chats.producer._save, chat["id"], producer_state="awaiting_approval")
        approval = await request(sock, entry, "chat.send", {"resource_id": chat["id"], "text": "Proceed"},
                                 mutation=True)
        assert approval["state"] == "rejected" and approval["code"] == "denied"
        actual = x._ok(await pc.project_api("GET", f"/chats/{chat['id']}"))
        assert actual["producer_state"] == "awaiting_approval"
        assert all(m["role"] != "user" for m in actual["messages"])
        base = next(row for row in await directory(sock) if row["grant"]["resource_scope"] == "owner_task_threads")
        assert (await request(sock, base, "resource.get", {"resource_id": chat["id"]}))["state"] == "rejected"

        assert x._ok(await producer_permission(pc, android.id, chat["id"], allow=False)) == {"state": "inactive"}
        assert await shares() == []
        assert (await request(sock, entry, "transcript.page", {"resource_id": chat["id"]}))["state"] == "rejected"
        assert x._ok(await producer_permission(pc, android.id, private["id"], allow=True))["state"] == "active"
        deleted, = await shares()
        assert x._ok(await pc.project_api("DELETE", f"/chats/{private['id']}"))["deleted"]
        assert x._ok(await producer_permission(pc, android.id, chat["id"], allow=True))["state"] == "active"
        renewed, = await shares()
        assert renewed["grant"]["grant_id"] != entry["grant"]["grant_id"]
        assert rig.remote.state.ai_store.grant(deleted["grant"]["grant_id"]).state == "revoked"
        assert x._ok(await pc.project_api("PUT", host, json={"enabled": False}))["confirmed"]
        assert x._ok(await pc.project_api("PUT", host, json={"enabled": True}))["confirmed"]
        assert await shares() == []
    assert not rig.dispatches


async def test_plan_requires_new_consent_and_projects_current_scoped_task_status(rig):
    pc = rig.executor
    await x._select_project(rig, pc)
    await pc.in_home(x._seed_local_rows, pc, seed_rows=False)
    producer = await pc.in_home(producer_member, pc)
    chat = await producer_chat(pc, producer, "Visible")
    neighbor = await producer_chat(pc, producer, "Never in the shared plan")
    task_id, other_id = "shared_plan_task", "neighbor_plan_task"

    async def update_rows(status):
        async with pc.context.db.session() as session:
            for ident, chat_id, title in (
                (task_id, chat["id"], "Visible title"),
                (other_id, neighbor["id"], "Hidden neighbor title"),
            ):
                task = await session.get(TeamTask, ident) or TeamTask(
                    id=ident, team_id=producer.team_id, assignee_id=producer.id, producer_chat_id=chat_id,
                    title=title, number=7 if ident == task_id else 8,
                )
                task.status = status
                session.add(task)

    await pc.in_home(update_rows, "todo")
    await pc.in_home(pc.context.chats.producer._save, chat["id"], producer_checklist=[
        {"id": "p1", "text": "First", "done": False, "tasks": [
            {"id": task_id, "status": "todo", "justification": "private instruction"},
        ]},
        {"id": "p2", "text": "Second", "done": True, "tasks": [{"id": other_id}]},
    ])
    android, token = x._register_android(rig, pc.user_id)
    assert x._ok(await pc.project_api("PUT", "/ai-access/host", json={"enabled": True}))["confirmed"]
    assert x._ok(await producer_permission(pc, android.id, chat["id"], allow=True)) == {"state": "active"}
    epoch = rig.storage_epoch

    async with rig.wire.transport().connect(x.URL, pc.key, DeviceCredentials(android.client_id, token)) as sock:
        await sock.recv()
        async def entry():
            await sock.send(json.dumps({"acp": 1, "type": "directory.list", "request_id": str(uuid4()),
                                        "body": {"features": ["live_workflows_v1"]}}))
            return next(row for row in json.loads(await sock.recv())["body"]["result"]["targets"]
                        if row["grant"]["resource_scope"] == SCOPE)

        legacy = await entry()
        assert "view_producer_plan" not in legacy["grant"]["operations"]
        payload = {"resource_id": chat["id"], "include_plan": True}
        assert (await request(sock, legacy, "resource.get", payload))["state"] == "rejected"
        assert (await producer_permission(pc, android.id, chat["id"], allow=True, include_plan=True)).status_code == 409
        assert x._ok(await producer_permission(pc, android.id, chat["id"], allow=False)) == {"state": "inactive"}
        assert x._ok(await producer_permission(pc, android.id, chat["id"], allow=True, include_plan=True)) == {"state": "active"}
        current = await entry()
        assert current["target"]["storage_epoch"] == epoch and "view_producer_plan" in current["grant"]["operations"]
        first = x._result(await request(sock, current, "resource.get", payload))
        plan = first["plan"]
        assert not plan["truncated"] and [row["id"] for row in plan["items"]] == ["p1", "p2"]
        assert plan["items"][0]["tasks"][0]["status"] == "todo"
        assert plan["items"][1]["tasks"] == []
        assert "Hidden neighbor" not in json.dumps(plan) and "private instruction" not in json.dumps(plan)
        await pc.in_home(update_rows, "done")
        updated = x._result(await request(sock, current, "resource.get", payload))
        assert updated["plan"]["items"][0]["tasks"][0]["status"] == "done"
        assert (await request(sock, current, "resource.get", payload | {"resource_id": neighbor["id"]}))["state"] == "rejected"
        assert "plan" not in x._result(await request(sock, current, "resource.get", {"resource_id": chat["id"]}))


def test_large_plan_paginates_without_cutting_tasks_or_reusing_a_stale_cursor():
    chat = SimpleNamespace(id="chat_shared", producer_checklist=[
        {"id": f"p{i}", "text": f"Step {i}", "done": False, "tasks": [{"id": f"task{i}"}]}
        for i in range(20)
    ])
    target = protocol.Target(server_instance_id=str(uuid4()), executor_registration_id=str(uuid4()),
                             export_id=str(uuid4()), persistent_id="test", storage_epoch="a" * 32,
                             export_revision=1)
    grant_id = str(uuid4())
    linked = {f"task{i}": (SimpleNamespace(id=f"task{i}", status="todo", title=f"Task {i}"), f"TS-{i}")
              for i in range(20)}

    def page(cursor, *, grant=grant_id):
        return projection.producer_plan(chat, linked, projection.Redactor(), target=target,
                                        grant_id=grant, grant_revision=1, cursor=cursor)

    first = page(None)
    assert first.next_cursor and not first.truncated
    second = page(first.next_cursor)
    assert second.next_cursor is None and not second.truncated
    assert [task.id for item in first.items + second.items for task in item.tasks] == list(linked)
    with pytest.raises(protocol.ProtocolError, match="snapshot_changed"):
        page(first.next_cursor, grant=str(uuid4()))
    linked["task19"][0].status = "done"
    with pytest.raises(protocol.ProtocolError, match="snapshot_changed"):
        page(first.next_cursor)
