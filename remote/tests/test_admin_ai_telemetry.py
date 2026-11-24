"""VS-231: serving-process aggregate and the private Admin RPC boundary."""
from __future__ import annotations

import asyncio
import json
import os
import socket
import subprocess
import sys
import time
from contextlib import asynccontextmanager, closing, contextmanager
from pathlib import Path
from uuid import uuid4

import httpx
import pytest
import uvicorn
from fastapi.testclient import TestClient
from typer.testing import CliRunner

from test_ai_relay import World
from test_ai_routes import Scene, CONTROL, register, client, store  # noqa: F401 (pytest fixtures)
from voxarium_studio_remote import admin_rpc as rpc
from voxarium_studio_remote import ai_protocol as p
from voxarium_studio_remote.cli import cli
from voxarium_studio_remote.store import Store


def snapshot(publications, leases):
    return {"state": "enabled", "allowed_publications": publications, "active_executor_leases": leases}


def request(data_dir, payload=None):
    request_id = uuid4().hex
    raw = json.dumps({"admin_rpc_version": 1, "request_id": request_id,
                      "operation": "ai.telemetry", "payload": {} if payload is None else payload}).encode()
    return rpc.validate_response(rpc.handle_request(raw, data_dir), request_id, "ai.telemetry")


def test_online_and_authorized_publications_are_independent():
    world = World()
    read = world.relay.admin_telemetry
    try:
        assert read() == snapshot(0, 0)
        first = world.scene()
        assert read() == snapshot(1, 1)
        other_grantee = world.device(world.person("Other"), "android")
        extra = world.grant(first.executor, first.ex, first.export, other_grantee)
        assert read() == snapshot(1, 1)  # two grants, one publication, one executor
        second = world.scene(expires_in_ms=(p.LEASE_SECONDS + 5) * 1000)
        assert read() == snapshot(2, 2)
        world.ask(first.ex, "grant.revoke", world.revoke_body(first.export, first.grant_id))
        assert read() == snapshot(2, 2)  # the second grantee still has a current grant
        world.ask(first.ex, "grant.revoke", world.revoke_body(first.export, extra))
        assert read() == snapshot(1, 2)
        world.grant(first.executor, first.ex, first.export, other_grantee)
        assert read() == snapshot(2, 2)
        off = {**first.export, "revision": 2, "expected_revision": 1}
        off = {k: off[k] for k in ("export_id", "revision", "expected_revision")}
        off["hash"] = p.semantic_hash(p.unpublish_record(off["export_id"], off["revision"]))
        assert world.ask(first.ex, "export.unpublish", off)["state"] == "completed"
        assert read() == snapshot(1, 2)  # this registration can still be attached for other projects
        world.relay.disconnect(first.ex)
        assert read() == snapshot(1, 1)
        world.clock.advance(p.LEASE_SECONDS)
        assert read() == snapshot(1, 0)  # expired even before the maintenance tick
        world.clock.advance(5)
        assert read() == snapshot(0, 0)  # unchanged export; its last grant expired
    finally:
        world.close()


def test_vs230_owner_task_producer_grants_share_publication(client, store):
    scene = Scene(client, store)
    _, owner_phone = register(client, scene.alice_key, "android")
    with client.websocket_connect(CONTROL, headers=scene.ex_headers) as executor, \
            client.websocket_connect(CONTROL, headers=scene.rq_headers) as requester:
        scene.setup(executor, requester)
        read = lambda: client.portal.call(client.app.state.ai_relay.admin_telemetry)
        assert read() == snapshot(1, 1)
        assert client.get("/api/ai/v1/telemetry", headers=scene.ex_headers).status_code == 404
        assert client.get("/admin-rpc").status_code == 404
        task = scene.owner_grant(owner_phone, p.OWNER_TASK_THREAD_SCOPE)
        producer = scene.owner_grant(owner_phone, p.OWNER_PRODUCER_THREAD_SCOPE, plan=True)
        scene.index(executor, [{"resource_id": "chat_1", "kind": "chat", "team_id": "t1",
                               "member_id": "m1", "remote_origin": None, "revision": 1}], index_revision=2)
        for grant in (task, producer):
            assert scene.put(executor, grant)["state"] == "completed"
        assert read() == snapshot(1, 1)
        for grant_id in (scene.grant_id, task["grant_id"]):
            assert scene.answer(executor, "grant.revoke", World.revoke_body({
                "export_id": scene.export_id, "revision": 1}, grant_id))["state"] == "completed"
        assert read() == snapshot(1, 1)  # VS-230 Producer alone still authorizes this publication
        scene.index(executor, [], index_revision=3)
        assert read() == snapshot(0, 1)  # no longer has the exact indexed Producer chat


@pytest.mark.parametrize(("env", "flag", "enabled"), [
    (None, None, False), ("", None, False), ("false", None, False), ("0", None, False),
    ("off", None, False), ("1", None, True), ("true", None, True),
    ("0", "--ai-control", True), ("1", "--no-ai-control", False),
])
def test_cli_effective_state_uses_runtime_flag_and_env(monkeypatch, tmp_path, env, flag, enabled):
    from voxarium_studio_remote.app import AI_CONTROL_ENV_VAR

    if env is None:
        monkeypatch.delenv(AI_CONTROL_ENV_VAR, raising=False)
    else:
        monkeypatch.setenv(AI_CONTROL_ENV_VAR, env)
    calls = []

    @asynccontextmanager
    async def local_ipc(data_dir, snapshot_fn):
        calls.append((data_dir, snapshot_fn()))
        yield

    def run(app, **_options):
        with TestClient(app) as client:
            assert client.get("/healthz").status_code == 200
            assert client.get("/api/ai/v1/capabilities").status_code == (401 if enabled else 404)

    monkeypatch.setattr(rpc, "serve_ai_telemetry", local_ipc)
    monkeypatch.setattr(uvicorn, "run", run)
    args = ["serve", "--data", str(tmp_path)]
    result = CliRunner().invoke(cli, args + ([flag] if flag else []))
    assert result.exit_code == 0, result.exception
    assert calls == [(tmp_path.resolve(), snapshot(0, 0) if enabled else {"state": "disabled"})]


def test_separate_remote_process_and_admin_command(tmp_path):
    """Real loopback Remote process via the package CLI; no host Docker required."""
    from voxarium_studio_remote.auth import hash_token, new_token

    # The serving process and admin-rpc child use the same temp root.
    env = {**os.environ, "VOXARIUM_REMOTE_AI_CONTROL": "0", "PYTHONDONTWRITEBYTECODE": "1"}
    data = tmp_path / "data"
    posix_ipc = os.name == "posix" and hasattr(socket, "AF_UNIX")
    with closing(Store(data / "remote.db")) as registry:
        key = new_token()
        registry.create_user("Telemetry fixture", hash_token(key))
    headers = {"Authorization": f"Bearer {key}", p.AI_FEATURES_HEADER: p.LIVE_WORKFLOWS_FEATURE}
    base_args = [sys.executable, "-B", "-m", "voxarium_studio_remote.cli"]
    creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)

    def admin_read():
        request_id = uuid4().hex
        envelope = {"admin_rpc_version": 1, "request_id": request_id, "operation": "ai.telemetry", "payload": {}}
        result = subprocess.run(base_args + ["admin-rpc", "--data", str(data)], input=json.dumps(envelope).encode(),
                                capture_output=True, check=True, env=env, timeout=10, creationflags=creationflags)
        assert result.stderr == b""
        return rpc.validate_response(result.stdout, request_id, "ai.telemetry")["result"]

    @contextmanager
    def running(flags):
        with socket.socket() as reserve:
            reserve.bind(("127.0.0.1", 0))
            port = reserve.getsockname()[1]
        args = base_args + ["serve", "--host", "127.0.0.1", "--port", str(port), "--data", str(data), *flags]
        with (tmp_path / f"remote-{port}.log").open("wb") as log:
            process = subprocess.Popen(args, stdout=log, stderr=log, env=env, creationflags=creationflags)
            try:
                with httpx.Client(base_url=f"http://127.0.0.1:{port}", trust_env=False, timeout=1) as http:
                    deadline = time.monotonic() + 10
                    while time.monotonic() < deadline and process.poll() is None:
                        try:
                            if http.get("/healthz").json().get("service") == "voxarium_studio_remote":
                                break
                        except (httpx.RequestError, ValueError):
                            pass
                        time.sleep(0.05)
                    else:
                        pytest.fail("Disposable Remote did not start")
                    yield http
            finally:
                process.terminate()
                try:
                    process.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait(timeout=5)

    # Termination is deliberately abrupt: a POSIX process may leave a stale
    # socket node, but no read from it succeeds and the next process recovers.
    try:
        with running(["--ai-control"]) as http:
            caps = http.get("/api/ai/v1/capabilities", headers=headers)
            assert caps.status_code == 200
            assert caps.json()["ai_control"]["features"] == [p.LIVE_WORKFLOWS_FEATURE]
            assert admin_read() == (snapshot(0, 0) if posix_ipc else {"state": "unsupported"})
            assert http.get("/api/ai/v1/telemetry", headers=headers).status_code == 404
        assert admin_read() == {"state": "unavailable" if posix_ipc else "unsupported"}
        with running([]) as http:
            assert http.get("/api/ai/v1/capabilities", headers=headers).status_code == 404
            assert admin_read() == {"state": "disabled" if posix_ipc else "unsupported"}
        with running(["--ai-control"]) as http:
            assert http.get("/api/ai/v1/capabilities", headers=headers).json() == caps.json()
    finally:
        if posix_ipc:
            directory = rpc._telemetry_directory(data)
            (directory / "ai.sock").unlink(missing_ok=True)
            (directory / "lock").unlink(missing_ok=True)
            if directory.is_dir():
                directory.rmdir()


def test_rpc_unavailable_or_unsupported_has_no_counts_and_no_data_creation(tmp_path, monkeypatch):
    monkeypatch.setattr(rpc, "_telemetry_directory", lambda _: tmp_path / "absent-private-ipc")
    data = tmp_path / "missing-data"
    expected = "unavailable" if os.name == "posix" and hasattr(socket, "AF_UNIX") else "unsupported"
    assert request(data) == {"result": {"state": expected}}
    assert request(data, {"include": "all"})["error"]["code"] == "invalid_request"
    assert list(tmp_path.iterdir()) == []


@pytest.mark.skipif(os.name != "posix" or not hasattr(socket, "AF_UNIX"), reason="POSIX Admin IPC")
def test_real_unix_ipc_is_private_recovers_stale_socket_and_never_opens_db(tmp_path, monkeypatch):
    # Use a relative socket path (AF_UNIX sockaddr has a platform length limit).
    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr(rpc, "_telemetry_directory", lambda _: Path("ipc"))
    data = tmp_path / "missing-data"

    async def scenario():
        state = {"state": "disabled"}
        read = lambda: asyncio.to_thread(request, data)
        assert await read() == {"result": {"state": "unavailable"}}
        Path("ipc").mkdir(mode=0o700)
        # A hard-killed process can leave a socket entry. It is replaced only
        # after the listener acquires the same owner-only lock.
        with socket.socket(socket.AF_UNIX) as stale:
            stale.bind("ipc/ai.sock")
        async with rpc.serve_ai_telemetry(data, lambda: state):
            assert os.stat("ipc").st_mode & 0o077 == 0
            assert await read() == {"result": {"state": "disabled"}}
            state = snapshot(2, 1)
            async with rpc.serve_ai_telemetry(data, lambda: snapshot(999, 999)):
                assert await read() == {"result": snapshot(2, 1)}
            state["secret"] = "must-not-leak"
            assert await read() == {"result": {"state": "unavailable"}}
        assert await read() == {"result": {"state": "unavailable"}}
        assert not data.exists()
        assert not Path("ipc/ai.sock").exists()

    asyncio.run(scenario())
