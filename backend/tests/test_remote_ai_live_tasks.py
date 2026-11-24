"""VS-222: narrow owner-thread authority, backed by the real Studio task ledger."""
from __future__ import annotations

from types import SimpleNamespace
from uuid import UUID, uuid4

import pytest
from sqlmodel import select

from voxarium_studio.ai_access import grants, identity, protocol as p
from voxarium_studio.ai_access.executor import Executor, execution_policy_digest, now_ms
from voxarium_studio.models.teams import AgentChat, AgentMessage, MemberKind, TeamMember, TeamTask, TaskStatus
from voxarium_studio.teams.backends.base import Inbox
from voxarium_studio.teams.effort_solver import is_effort_solver
from voxarium_studio.teams.producer_identity import is_producer


def uid() -> str:
    return str(uuid4())


@pytest.fixture
async def owner(ctx):
    ctx.teams.config.project_code = "TS"
    async with ctx.db.session() as session:
        member = next(m for m in (await session.exec(select(TeamMember))).all()
                      if m.kind == MemberKind.AGENT and not is_effort_solver(m) and not is_producer(m))
    identity.ensure_client_id()
    studio = identity.record_registration(profile_id=uid(), url="https://relay.invalid",
        server_instance_id=uid(), user_id=uid(), registration_id=uid(), display_name="Test PC")
    identity.set_publication_enabled(studio.registration_id, True, expected_revision=studio.revision)
    digest = execution_policy_digest(ctx, member)
    export = identity.create_export(root=ctx.paths.root, registration_id=studio.registration_id,
        persistent_id="fixture", storage_epoch="a" * 32, identity_revision=1, display_name="Test PC",
        policy_digest="b" * 64, owner_hosting=identity.OwnerHosting(
            enabled=True, policies={member.id: digest}, task_threads=True))
    frame = identity.publish_export(export.export_id, expected_revision=export.export_revision)
    identity.apply_export_ack(p.MirrorAck(export_id=export.export_id, revision=frame.revision,
        hash=frame.hash, state=p.MirrorState.EFFECTIVE))
    target = identity.export_target(identity.get_export(export.export_id))
    device, epoch = uid(), uid()

    def create(*, scope=p.ResourceScope.OWNER_TASK_THREADS, automatic=True, **changes):
        args = dict(grantee_user_id=studio.user_id, grantee_registration_id=device,
            operations=sorted(p.OWNER_TASK_THREAD_PERMISSIONS), team_ids=[member.team_id],
            member_ids=[member.id], execution_policy_digest=digest, now_ms=now_ms(),
            owner_member_id=member.id if automatic else None, resource_scope=scope)
        return grants.create_grant(export.export_id, **(args | changes))

    def ack(record):
        return grants.apply_grant_ack(p.MirrorAck(export_id=export.export_id, grant_id=record.grant.grant_id,
            revision=record.grant.revision, hash=record.mirror_hash, state=p.MirrorState.EFFECTIVE))

    def set_consent(value):
        def update(store):
            old = store.exports[export.export_id]
            updated = identity.replace_model(old,
                owner_hosting=identity.replace_model(old.owner_hosting, task_threads=value))
            return identity.replace_model(store, exports=store.exports | {old.export_id: updated}), None
        identity.mutate_registry(update)

    ctx_executor = Executor(lambda candidate: ctx if candidate == target else None)
    try:
        yield SimpleNamespace(ctx=ctx, executor=ctx_executor, studio=studio, target=target, member=member,
                              device=device, epoch=epoch, create=create, ack=ack, set_consent=set_consent)
    finally:
        await ctx_executor.close_streams()


def test_automatic_scope_has_separate_identity_and_cannot_expand_via_advanced_api(owner):
    base = owner.create(scope=p.ResourceScope.CREATED_BY_THIS_GRANTEE,
        operations=[p.Permission.VIEW_STATUS, p.Permission.WRITE_TASK])
    thread = owner.create()
    assert owner.create().grant.grant_id == thread.grant.grant_id != base.grant.grant_id
    with pytest.raises(identity.AiAccessError, match="invalid_grant"):
        owner.create(automatic=False)
    with pytest.raises(identity.AiAccessError, match="stale_target"):
        owner.create(grantee_user_id=uid())
    with pytest.raises(identity.AiAccessError, match="invalid_grant"):
        grants.update_grant(base.grant.grant_id, expected_revision=1, now_ms=now_ms(),
                            resource_scope=p.ResourceScope.OWNER_TASK_THREADS,
                            operations=sorted(p.OWNER_TASK_THREAD_PERMISSIONS))
    for changes in (
        dict(operations=[*thread.grant.operations, p.Permission.RUN_TASK]),
        dict(resource_scope=p.ResourceScope.ALL_RESOURCES_IN_SELECTED_TEAMS),
        dict(team_ids=["other-team"]), dict(member_ids=["other-assignee"]),
        dict(execution_policy_digest="9" * 64),
        dict(expires_at=thread.grant.expires_at + 60_000),
    ):
        with pytest.raises(identity.AiAccessError, match="invalid_grant"):
            grants.update_grant(thread.grant.grant_id, expected_revision=1, now_ms=now_ms(), **changes)
    owner.ack(thread)
    shortened = grants.update_grant(thread.grant.grant_id, expected_revision=1, now_ms=now_ms(),
                                    expires_at=thread.grant.expires_at - 120_000)
    assert shortened.active.revision == 2 and shortened.acked_revision == 1
    owner.ack(shortened)
    kept = grants.update_grant(thread.grant.grant_id, expected_revision=2, now_ms=now_ms(), owner_renewal=True,
                               expires_at=shortened.grant.expires_at + 60_000)
    assert kept.grant == shortened.grant
    owner.set_consent(False)
    with pytest.raises(identity.AiAccessError, match="stale_target"):
        owner.create()
    assert grants.revoke_grant(thread.grant.grant_id, now_ms=now_ms()).revision == 3


async def test_executor_reads_and_appends_the_same_ordinary_task_but_never_starts_it(owner):
    ctx, member = owner.ctx, owner.member
    async with ctx.db.session() as session:
        tasks = [TeamTask(number=i, team_id=member.team_id, assignee_id=member.id,
                          title=f"Task {i}", brief="") for i in range(1, 6)]
        ordinary, finished, archived, internal, running = tasks
        finished.status = TaskStatus.DONE
        archived.archived = True
        archived.status = TaskStatus.DONE
        internal.producer_chat_id = "private-producer"
        running.status = TaskStatus.IN_PROGRESS
        chat = AgentChat(member_id=member.id, title="Not a task")
        session.add_all([*tasks, chat])
    inbox = Inbox()
    ctx.teams._inboxes[running.id] = inbox
    ordinary_local = await ctx.teams.add_note(ordinary.id, "Note from Studio")
    created = owner.create()
    grant = created.grant
    requests = []

    async def send(op, payload, *, as_grant=grant, device=None, user=None, command=None,
                   issued=None, subscribe=None, **request_fields):
        stamp = now_ms()
        if op in p.MUTATIONS:
            request_fields |= dict(command_id=command or uid(), issued_at=issued or stamp)
        request = p.RequestBody(target=as_grant.target, expected_executor_epoch=owner.epoch,
            grant_id=as_grant.grant_id, grant_revision=as_grant.revision, op=op,
            payload=payload, **request_fields)
        envelope = p.ForwardBody(request=request, source_user_id=user or owner.studio.user_id,
            source_registration_id=device or owner.device, connection_id=uid(),
            current_grant_revision=as_grant.revision, deadline_ms=stamp + 5000)
        requests.append(envelope)
        return await owner.executor.handle(envelope, executor_epoch=owner.epoch,
                                           live=lambda: True, subscribe=subscribe)

    async def get(resource, **kwargs):
        return await send(p.Operation.RESOURCE_GET, {"resource_id": resource.id}, **kwargs)

    assert (await get(ordinary)).code == p.ErrorCode.DENIED  # pending is not consent
    owner.ack(created)
    base = owner.create(scope=p.ResourceScope.CREATED_BY_THIS_GRANTEE, operations=[p.Permission.VIEW_STATUS])
    owner.ack(base)
    assert (await get(ordinary, as_grant=base.grant)).code == p.ErrorCode.DENIED
    page = await send(p.Operation.RESOURCE_LIST, {"kind": "task"})
    assert {item["resource_id"]: item["display_id"] for item in page.result["items"]} == {
        ordinary.id: "TS-01", finished.id: "TS-02", running.id: "TS-05",
    }
    assert (await send(p.Operation.RESOURCE_LIST, {"kind": "chat"})).code == p.ErrorCode.NOT_AVAILABLE
    assert (await get(ordinary)).result["display_id"] == "TS-01"
    for inaccessible in (archived, internal, chat):
        assert (await get(inaccessible)).code == p.ErrorCode.NOT_AVAILABLE
    assert (await get(ordinary, user=uid())).code == p.ErrorCode.DENIED
    assert (await get(ordinary, device=uid())).code == p.ErrorCode.DENIED
    index = await owner.executor.index(ctx, identity.get_export(owner.target.export_id))
    assert {row["resource_id"] for row in index} == {ordinary.id, finished.id, running.id}
    assert all("display_id" not in row for row in index)

    denied = await send(p.Operation.TASK_START, {"resource_id": ordinary.id}, expected_resource_revision=1)
    assert denied.code == p.ErrorCode.DENIED
    note = {"resource_id": ordinary.id, "text": "Note from Android"}
    command, issued = uid(), now_ms()
    written = await send(p.Operation.TASK_NOTE, note, command=command, issued=issued)
    assert written.state == p.CommandState.COMPLETED, written
    receipt_forward = requests[-1]
    assert await owner.executor.allow_owner_thread_response(receipt_forward, live=lambda: True)
    replay = await send(p.Operation.TASK_NOTE, note, command=command, issued=issued)
    assert replay.result["message_id"] == written.result["message_id"]
    receipt = await send(p.Operation.COMMAND_GET, {"command_id": command})
    assert receipt.result["message_id"] == written.result["message_id"]
    assert (await send(p.Operation.COMMAND_GET, {"command_id": command},
                       as_grant=base.grant)).code == p.ErrorCode.NOT_AVAILABLE
    assert (await send(p.Operation.TASK_NOTE, {"resource_id": finished.id, "text": "A finished task note"}
                       )).state == p.CommandState.COMPLETED
    assert (await send(p.Operation.TASK_NOTE, {"resource_id": running.id, "text": "For the inbox"}
                       )).state == p.CommandState.COMPLETED
    assert len(inbox) == 1
    history = await send(p.Operation.TRANSCRIPT_PAGE, {"resource_id": ordinary.id})
    notes = {item["message_id"]: item for item in history.result["items"] if item["kind"] == "note"}
    assert (notes[ordinary_local.id]["text"], notes[written.result["message_id"]]["text"]) == (
        "Note from Studio", "Note from Android",
    )
    async with ctx.db.session() as session:
        rows = (await session.exec(select(AgentMessage).where(
            AgentMessage.task_id.in_([ordinary.id, running.id])))).all()
        assert {row.text: row.data.get("delivery") for row in rows} == {
            "Note from Studio": None, "Note from Android": None, "For the inbox": "queued",
        }
        assert (await session.get(TeamTask, ordinary.id)).status == TaskStatus.TODO

    streams = []
    response = await send(p.Operation.STREAM_SUBSCRIBE, {"resource_id": ordinary.id, "topic": "status"},
                          subscribe=streams.append)
    assert response.state == p.CommandState.COMPLETED and len(streams) == 1
    assert await owner.executor.allow_stream_frame(streams[0])
    async with ctx.db.session() as session:
        changed = await session.get(TeamMember, member.id)
        changed.model = "different-policy"
        session.add(changed)
    assert (await get(ordinary)).code == p.ErrorCode.DENIED
    assert not await owner.executor.allow_stream_frame(streams[0])
    async with ctx.db.session() as session:
        changed = await session.get(TeamMember, member.id)
        changed.model = member.model
        session.add(changed)
    assert await owner.executor.allow_stream_frame(streams[0])
    owner.set_consent(False)  # even an ACKed mirror cannot revive local consent
    assert not await owner.executor.allow_stream_frame(streams[0])
    assert not await owner.executor.allow_owner_thread_response(receipt_forward, live=lambda: True)
    assert (await get(ordinary)).code == p.ErrorCode.DENIED
    assert (await send(p.Operation.TASK_NOTE, note, command=command, issued=issued)).code == p.ErrorCode.DENIED
    streams[0].close()
    ctx.teams._inboxes.pop(running.id, None)


def test_relay_never_forwards_other_kinds_or_non_owner_thread_grants(owner):
    peer_protocol = pytest.importorskip("voxarium_studio_remote.ai_protocol")
    peer_auth = pytest.importorskip("voxarium_studio_remote.ai_auth")
    grant = owner.create().grant
    user = UUID(grant.grantee_user_id).hex
    target = grant.target.model_dump(mode="json")
    record = grant.model_dump(mode="json") | {"grantee_user_id": user}
    peer_protocol.check_grant(record)
    with pytest.raises(peer_protocol.AcpError):
        peer_protocol.check_grant(record | {"operations": [*record["operations"], "create_task"]})
    fake_export = SimpleNamespace(executor_registration_id=target["executor_registration_id"],
        export_id=target["export_id"], persistent_id=target["persistent_id"],
        storage_epoch=target["storage_epoch"], revision=target["export_revision"], state="published")
    peer_grant = SimpleNamespace(
        export_id=fake_export.export_id, export_revision=fake_export.revision, revision=grant.revision,
        record=record, grantee_user_id=user, grantee_registration_id=owner.device,
        expires_at=grant.expires_at, state="active",
    )
    location = {"team_id": owner.member.team_id, "member_id": owner.member.id, "remote_origin": None}
    rows = {"real-task": location | {"kind": "task"}, "chat": location | {"kind": "chat"},
            "unassigned": location | {"kind": "task", "member_id": None}}
    actor = peer_auth.Actor(user, 1, owner.device, uid(), "android")
    executor_registration = SimpleNamespace(user_id=user, active=True, user_credential_version=1, kind="studio")
    android_registration = SimpleNamespace(user_id=user, active=True, user_credential_version=1,
                                           kind="android", client_id=actor.client_id)
    ai = SimpleNamespace(server_instance_id=target["server_instance_id"], grant=lambda _: peer_grant,
        export=lambda _: fake_export, registration={
            owner.device: android_registration, fake_export.executor_registration_id: executor_registration,
        }.get,
        index_row=lambda _e, _v, resource_id: rows.get(resource_id),
        grants_for=lambda _: [peer_grant])
    relay = peer_auth.AiAuth(SimpleNamespace(credential_valid=lambda *_: True), ai, None)
    body = {"target": target, "grant_id": grant.grant_id, "grant_revision": grant.revision,
            "op": "resource.get", "resource_id": "real-task", "payload": {}}
    stamp = now_ms()
    assert relay.authorize(actor, body, stamp).resource["kind"] == "task"
    for diff in ({"resource_id": "chat"}, {"resource_id": "unassigned"},
                 {"op": "task.cancel"}, {"op": "catalog.list"}, {"grant_revision": 2},
                 {"op": "resource.list", "payload": {"kind": "chat"}}):
        with pytest.raises(peer_protocol.RequestRejected):
            relay.authorize(actor, body | diff, stamp)
    with pytest.raises(peer_protocol.RequestRejected, match="expired"):
        relay.authorize(actor, body, grant.expires_at)
    with pytest.raises(peer_protocol.RequestRejected):
        relay.authorize(actor, body, grant.issued_at - 1)
    wrong_kind = peer_auth.Actor(user, 1, owner.device, uid(), "studio")
    with pytest.raises(peer_protocol.RequestRejected):
        relay.authorize(wrong_kind, body, stamp)
    assert relay.visible_grants(wrong_kind, stamp) == []
    assert len(relay.visible_grants(actor, stamp)) == 1
    executor_registration.user_id = uuid4().hex
    with pytest.raises(peer_protocol.RequestRejected):
        relay.authorize(actor, body, stamp)
    assert relay.visible_grants(actor, stamp) == []
