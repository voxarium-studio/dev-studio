"""VS-254: dispatched instructions, provider wire fixtures and durable chat output.

All provider traffic is intercepted; this suite does not require a provider account.
"""
from __future__ import annotations

import asyncio
import json
import sys
from importlib.resources import files
from types import ModuleType, SimpleNamespace
from uuid import uuid4

import httpx
import pytest

from voxarium_studio.core.api_backends import ApiBackendConfig
from voxarium_studio.models.teams import TeamMember
from voxarium_studio.teams.backends import antigravity, claude_code, codex, qwen
from voxarium_studio.teams.backends.base import AgentEvent, AgentRunRequest
from voxarium_studio.teams.backends.openai_api import OpenAIApiBackend
from voxarium_studio.teams.chat import UserContext
from voxarium_studio.teams.compaction import SUMMARY_KIND
from voxarium_studio.teams.genui.instructions import chat_genui_instructions
from voxarium_studio.teams.genui.native import (
    NATIVE_TOOL_NAME,
    native_arguments_to_fence,
    native_tool_parameters,
)
from voxarium_studio.ws.events import EventType


DEV = "team_default__dev"
PRODUCER = "team_default__studio-producer"
DOC = {"version": 1, "root": {"type": "divider", "id": "sample"}}
FENCE = '```genui\n' + json.dumps(DOC, separators=(",", ":")) + '\n```\n'


def test_instruction_uses_packaged_catalog():
    schema = json.loads(files("voxarium_studio").joinpath("teams", "genui", "schema.json")
                        .read_text(encoding="utf-8"))
    instruction = chat_genui_instructions()
    for component in schema["$defs"]["component"]["oneOf"]:
        shape = schema["$defs"][component["$ref"].rsplit("/", 1)[1]]
        assert shape["properties"]["type"]["const"] in instruction
        for key in shape["properties"]:
            assert key in instruction
    assert "65536" in instruction.replace(",", "").replace("_", "")
    assert "```genui" in instruction


@pytest.mark.parametrize("backend_name", ["codex", "claude_code", "qwen", "antigravity"])
async def test_chat_dispatch_adds_one_instruction_on_fresh_and_resumed_turns(
    ctx, wait_for, monkeypatch, backend_name,
):
    requests = []

    class TextBackend:
        named_agents = False
        session_recovery = True

        async def run(self, request):
            requests.append(request)
            parts = ["Intro\n\n", FENCE[:4], FENCE[4:], "\nOutro."] if len(requests) == 1 else ["Plain reply."]
            snapshot = ""
            for part in parts:
                snapshot += part
                yield AgentEvent("text", part, session_id="saved-chat", data={
                    "stream_id": str(len(requests)), "stream_text": snapshot,
                })
            yield AgentEvent("result", snapshot, session_id="saved-chat", is_final=True)

    selected = []

    def backend(name, *_):
        selected.append(name)
        return TextBackend()

    monkeypatch.setattr("voxarium_studio.teams.chat.get_backend", backend)
    async with ctx.db.session() as session:
        member = await session.get(TeamMember, DEV)
        member.agent_backend = backend_name
        member.model = "test-model"
        session.add(member)
    chat = await ctx.chats.create_chat(DEV)
    sub = ctx.bus.subscribe()
    try:
        for text in ("Show me a divider", "Say something normally"):
            await ctx.chats.send(chat.id, text, UserContext(page="Chats"))
            await wait_for(chat.id)
            assert (await ctx.chats.get_chat(chat.id)).error is None
        updates = _live_assistant_text(sub, chat.id)
    finally:
        sub.close()

    assert selected and set(selected) == {backend_name}
    assert [r.resume_session_id for r in requests] == [None, "saved-chat"]
    instruction = chat_genui_instructions()
    for request in requests:
        assert request.chat_genui and request.system_prompt.count(instruction) == 1
        assert instruction not in request.prompt and instruction not in request.recovery_prompt
    assert FENCE in requests[1].recovery_prompt
    saved = _assistant_text(await ctx.chats.messages(chat.id))
    assert [row.text for row in saved] == ["Intro\n\n" + FENCE + "\nOutro.", "Plain reply."]
    assert [p["text"] for p in updates if p["id"] == saved[0].id] == [
        "Intro\n\n", "Intro\n\n" + FENCE[:4], "Intro\n\n" + FENCE, saved[0].text,
    ]
    assert updates[-1]["id"] == saved[-1].id and updates[-1]["text"] == saved[-1].text


def _assistant_text(rows):
    return [row for row in rows if row.role == "assistant" and row.kind == "text"]


def _live_assistant_text(subscription, chat_id):
    rows = []
    while True:
        try:
            event = subscription._queue.get_nowait()
        except asyncio.QueueEmpty:
            return rows
        if (event.type == EventType.TEAM_CHAT_MESSAGE and event.data["chat_id"] == chat_id
                and event.data["role"] == "assistant" and event.data["kind"] == "text"):
            rows.append(event.data)


def _assert_producer_reply(request):
    instruction = chat_genui_instructions()
    assert "(optional," in instruction.splitlines()[0]
    assert request.chat_genui and not request.text_only
    assert request.system_prompt.count(instruction) == 1
    assert instruction not in request.prompt and instruction not in request.recovery_prompt
    assert "voxarium_studio" in request.mcp_servers
    assert "mcp__voxarium_studio__update_producer_checklist" in request.extra_allowed_tools


async def test_producer_replies_opt_in_on_initial_resumed_and_queued_turns(
    ctx, wait_for, monkeypatch,
):
    requests = []
    resumed = asyncio.Event()
    release = asyncio.Event()
    replies = ["Board report.\n\n" + FENCE, "Plain follow-up.", "Queued reply."]

    class ProducerBackend:
        named_agents = False
        session_recovery = True

        async def run(self, request):
            requests.append(request)
            turn = len(requests) - 1
            if turn == 1:
                resumed.set()
                await release.wait()
            yield AgentEvent("text", replies[turn], session_id="producer-session")
            yield AgentEvent("result", replies[turn], is_final=True)

    monkeypatch.setattr("voxarium_studio.teams.chat.get_backend", lambda *_: ProducerBackend())
    chat = await ctx.chats.create_chat(PRODUCER, producer_mode=True, model="test-model", effort="low")
    context = UserContext(page="Tasks")
    await ctx.chats.send(chat.id, "Show the board", context)
    await wait_for(chat.id)
    assert (await ctx.chats.get_chat(chat.id)).error is None

    await ctx.chats.send(chat.id, "Continue in prose", context)
    try:
        await asyncio.wait_for(resumed.wait(), timeout=10)
        queued = await ctx.chats.send(chat.id, "Also mention the next step", context)
        assert queued.data["delivery"] == "queued"
    finally:
        release.set()
    await wait_for(chat.id)
    assert (await ctx.chats.get_chat(chat.id)).error is None

    assert [r.resume_session_id for r in requests] == [None, "producer-session", "producer-session"]
    for request, prompt in zip(requests, ("Show the board", "Continue in prose", queued.text), strict=True):
        _assert_producer_reply(request)
        assert request.prompt.count(prompt) == 1
    assert FENCE.strip() in requests[1].recovery_prompt
    rows = await ctx.chats.messages(chat.id)
    assert next(row for row in rows if row.id == queued.id).data["delivery"] == "delivered"
    assert [row.text for row in _assistant_text(rows)] == replies


async def test_autonomous_producer_wake_keeps_workflow_without_genui(ctx, wait_for, monkeypatch):
    requests = []

    class ProducerBackend:
        named_agents = False

        async def run(self, request):
            requests.append(request)
            yield AgentEvent("text", "Automatic status update.", session_id="producer-session")
            yield AgentEvent("result", "Automatic status update.", is_final=True)

    monkeypatch.setattr("voxarium_studio.teams.chat.get_backend", lambda *_: ProducerBackend())
    chat = await ctx.chats.create_chat(PRODUCER, producer_mode=True, model="test-model", effort="low")
    await ctx.chats.send(chat.id, "Review the current work", UserContext(page="Tasks"))
    await wait_for(chat.id)
    async with ctx.chats.lock(chat.id):
        await ctx.chats.producer.queue(chat.id, ctx.config.teams.prompts.text("producer_wake"))
    await wait_for(chat.id)

    assert (await ctx.chats.get_chat(chat.id)).error is None
    user_turn, wake_turn = requests
    _assert_producer_reply(user_turn)
    assert wake_turn.resume_session_id == "producer-session"
    assert not wake_turn.chat_genui and not wake_turn.text_only
    assert chat_genui_instructions() not in wake_turn.system_prompt
    assert set(wake_turn.mcp_servers) == set(user_turn.mcp_servers)
    assert wake_turn.extra_allowed_tools == user_turn.extra_allowed_tools
    assert wake_turn.permission_mode == user_turn.permission_mode


@pytest.mark.parametrize("limit", [None, 1024], ids=["legacy", "token-limit"])
async def test_producer_compaction_is_text_only_but_overflow_retry_keeps_genui(
    ctx, wait_for, monkeypatch, limit,
):
    requests = []
    summary_text = "Keep the agreed scope."
    ctx.config.teams.context_window_limit = limit

    class ProducerBackend:
        named_agents = False
        handles_context_window_limit = False

        async def run(self, request):
            requests.append(request)
            if len(requests) == 2:
                yield AgentEvent("error", "context window exceeded")
                return
            if request.session_key.endswith(":summary"):
                yield AgentEvent("result", summary_text, is_final=True)
                return
            yield AgentEvent("text", "Board report.", session_id="producer-session")
            yield AgentEvent("result", "Board report.", is_final=True)

    monkeypatch.setattr("voxarium_studio.teams.chat.get_backend", lambda *_: ProducerBackend())
    chat = await ctx.chats.create_chat(PRODUCER, producer_mode=True, model="test-model", effort="low")
    for prompt in ("Show the board", "Continue with the agreed scope"):
        await ctx.chats.send(chat.id, prompt, UserContext(page="Tasks"))
        await wait_for(chat.id)
        assert (await ctx.chats.get_chat(chat.id)).error is None

    initial, overflow, summary, retry = requests
    for request in (initial, overflow, retry):
        _assert_producer_reply(request)
    assert overflow.resume_session_id == "producer-session" and retry.resume_session_id is None
    assert summary.session_key == f"{chat.id}:summary" and summary.resume_session_id is None
    assert summary.text_only and not summary.chat_genui
    assert not summary.mcp_servers and not summary.extra_allowed_tools
    assert summary.system_prompt == ctx.config.teams.prompts.text("producer_compact")
    assert "Show the board" in summary.prompt and "Board report." in summary.prompt
    instruction = chat_genui_instructions()
    assert all(instruction not in part for part in (summary.system_prompt, summary.prompt, summary.recovery_prompt))
    assert summary_text in retry.prompt and "Continue with the agreed scope" in retry.prompt
    kind = "producer_compacted" if limit is None else SUMMARY_KIND
    assert [row.text for row in await ctx.chats.messages(chat.id) if row.kind == kind] == [summary_text]


def _sse(*events):
    return "".join("data: " + json.dumps(event) + "\n\n" for event in events) + "data: [DONE]\n\n"


def _response_message(index, text):
    return {"type": "message", "id": f"msg_{index}", "role": "assistant", "status": "completed",
            "content": [{"type": "output_text", "text": text, "annotations": []}]}


def _response_text(index, text):
    return {"type": "response.output_text.delta", "item_id": f"msg_{index}", "output_index": index,
            "content_index": 0, "delta": text}


def _function_call(name, arguments, call_id, *, item_id=None):
    return {"type": "function_call", "id": item_id or f"fc_{call_id}", "call_id": call_id,
            "name": name, "arguments": arguments, "status": "completed"}


def _item_done(index, item):
    return {"type": "response.output_item.done", "output_index": index, "item": item}


def _completed(*items):
    return {"type": "response.completed", "response": {"id": "resp_mock", "status": "completed",
            "output": list(items), "usage": {"input_tokens": 20, "output_tokens": 10}}}


def _http_fixture(monkeypatch, *streams):
    sent = []
    factory = httpx.AsyncClient
    replies = iter(streams)

    def handle(req):
        sent.append((req.url, json.loads(req.content)))
        reply = next(replies)
        if isinstance(reply, httpx.Response):
            return reply
        return httpx.Response(200, text=reply, headers={"content-type": "text/event-stream"})

    monkeypatch.setattr("voxarium_studio.teams.backends.openai_api.httpx.AsyncClient",
                        lambda **kw: factory(transport=httpx.MockTransport(handle), **kw))
    return sent


def _api_connection(**options):
    return ApiBackendConfig(id=str(uuid4()), name="SSE fixture", **{
        "model": "gpt-4.1", "api_mode": "responses", "context_window": 100000, **options,
    })


def _api_request(tmp_path, **options):
    return AgentRunRequest(
        member=TeamMember(team_id="test", name="API", model="", allowed_tools=["Read"]),
        task=None, workdir=tmp_path, session_key="genui-fixture",
        prompt="Visualize the data if useful.", permission_mode="plan",
        **{"system_prompt": chat_genui_instructions(), "chat_genui": True, **options},
    )


@pytest.mark.parametrize("resumed", [None, "existing-session"])
async def test_fenced_instructions_reach_real_adapter_launch_parameters(tmp_path, monkeypatch, resumed):
    instruction = chat_genui_instructions()
    req = _api_request(tmp_path, resume_session_id=resumed)
    codex_instructions = tmp_path / "instructions.md"
    _, args, prompt = codex._build_command(["codex"], req, codex_instructions)
    assert codex_instructions.read_text(encoding="utf-8") == instruction
    assert any(arg.startswith("model_instructions_file=") for arg in args)
    assert "--output-schema" not in args and prompt == req.prompt
    argv, prompt, _ = qwen._command(["qwen"], req, tmp_path / "mcp.json")
    assert argv[argv.index("--system-prompt") + 1] == instruction and prompt == req.prompt
    acp = antigravity.AntigravityBackend._session_params(req)
    assert acp["_meta"]["antigravity"]["systemPrompt"]["append"] == instruction

    sdk = ModuleType("claude_agent_sdk")
    for name in ("AssistantMessage", "ResultMessage", "SystemMessage", "UserMessage"):
        setattr(sdk, name, type(name, (), {}))
    sdk.ClaudeAgentOptions = lambda **kwargs: SimpleNamespace(**kwargs)
    seen_options, prompts = [], []

    class Client:
        def __init__(self, options: SimpleNamespace):
            seen_options.append(options)

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            pass

        async def query(self, prompt):
            prompts.append(prompt)

        async def receive_response(self):
            yield sdk.SystemMessage()

    sdk.SystemMessage.subtype = "fixture"
    sdk.SystemMessage.data = {}
    sdk.ClaudeSDKClient = Client
    monkeypatch.setitem(sys.modules, "claude_agent_sdk", sdk)
    monkeypatch.setattr(claude_code, "_option_fields", lambda: frozenset())
    monkeypatch.setattr(claude_code, "_session_cost_baseline", lambda *_: 0)
    monkeypatch.setattr(claude_code.ClaudeCodeBackend, "is_available", lambda self: (True, "fixture"))
    async for _ in claude_code.ClaudeCodeBackend().run(req):
        pass
    assert len(seen_options) == 1 and seen_options[0].resume == resumed
    assert seen_options[0].system_prompt == instruction
    assert not getattr(seen_options[0], "output_format", None) and prompts == [req.prompt]


def _native_args():
    # The strict transport uses explicit null for optional, absent properties.
    return json.dumps({"version": 1, "root": {**DOC["root"], "label": None}})


def test_native_arguments_validate_before_serialization():
    accepted = native_arguments_to_fence(_native_args())
    assert json.loads(accepted.split("```genui", 1)[1].split("```", 1)[0]) == DOC
    for unsafe in (
        '{"version":1,"version":1,"root":{"type":"divider","id":"sample","label":null}}',
        '{"version":2,"root":{"type":"divider","id":"sample","label":null}}',
        '{"version":1,"root":{"type":"divider","id":"constructor","label":null}}',
        '{"version":1,"root":{"type":"divider","id":"sample","label":null,"onclick":"launch"}}',
        '{"version":1,"root":{"type":"divider","id":"sample","label":"\\ud800"}}',
        '{"version":1,"root":{"type":"flow","id":"flow","nodes":[{"id":"a","label":"A"}],'
        '"edges":[{"id":"edge","from":"a","to":"missing"}]}}',
        '{"version":1,"root":{"type":"slider","id":"slider","label":"X",'
        '"min":0,"max":10,"step":3,"initial":3}}',
        " " * 300000 + _native_args(),
    ):
        with pytest.raises(ValueError):
            native_arguments_to_fence(unsafe)


def test_strict_projection_preserves_tags_and_closed_objects():
    parameters = native_tool_parameters()
    assert "$schema" not in parameters and parameters["type"] == "object"
    assert parameters["properties"]["version"]["enum"] == [1]
    assert parameters["$defs"]["divider"]["properties"]["label"]["anyOf"][-1] == {"type": "null"}
    definitions = parameters["$defs"]
    assert {definitions[branch["$ref"].rsplit("/", 1)[1]]["properties"]["type"]["enum"][0]
            for branch in definitions["component"]["anyOf"]} >= {"divider", "calculator", "flow"}

    def verify(node):
        if isinstance(node, dict):
            assert "oneOf" not in node
            if node.get("type") == "object":
                assert node.get("additionalProperties") is False
                assert set(node["properties"]) == set(node["required"])
            for value in node.values():
                verify(value)
        elif isinstance(node, list):
            for item in node:
                verify(item)

    verify(parameters)


async def test_native_responses_preserves_mixed_chat_live_history_and_resume(
    ctx, wait_for, monkeypatch,
):
    connection = _api_connection()
    read = _function_call("Read", '{"path":"notes.txt"}', "call_read")
    native = _function_call(NATIVE_TOOL_NAME, _native_args(), "call_ui")
    first, second = _response_message(0, "Before."), _response_message(2, "After.")
    summary = _response_message(0, "The note was read.")
    follow = _response_message(0, "Plain follow-up.")
    sent = _http_fixture(
        monkeypatch,
        _sse(
            _response_text(0, "Be"), _response_text(0, "fore."),
            _item_done(0, first),
            {"type": "response.output_item.added", "output_index": 1,
             "item": {**native, "status": "in_progress", "arguments": ""}},
            {"type": "response.function_call_arguments.delta", "output_index": 1,
             "item_id": native["id"], "delta": native["arguments"][:20]},
            {"type": "response.function_call_arguments.delta", "output_index": 1,
             "item_id": native["id"], "delta": native["arguments"][20:]},
            {"type": "response.function_call_arguments.done", "output_index": 1,
             "item_id": native["id"], "name": NATIVE_TOOL_NAME, "arguments": native["arguments"]},
            _item_done(1, native),
            _response_text(2, "After."), _item_done(2, second), _item_done(3, read),
            _completed(first, native, second, read),
        ),
        _sse(_response_text(0, "The note was read."), _completed(summary)),
        _sse(_response_text(0, "Plain follow-up."), _completed(follow)),
    )
    monkeypatch.setattr("voxarium_studio.teams.chat.get_backend", lambda *_: OpenAIApiBackend(connection))
    (ctx.paths.root / "notes.txt").write_text("Unrelated tool works.", encoding="utf-8")
    async with ctx.db.session() as session:
        member = await session.get(TeamMember, DEV)
        member.agent_backend = connection.backend_id
        member.model = connection.model
        member.permission_mode = "plan"
        member.allowed_tools = ["Read"]
        session.add(member)
    chat = await ctx.chats.create_chat(DEV)
    sub = ctx.bus.subscribe()
    try:
        for prompt in ("Show me a divider and read the note.", "Continue normally."):
            await ctx.chats.send(chat.id, prompt, UserContext(page="Chats"))
            await wait_for(chat.id)
            assert (await ctx.chats.get_chat(chat.id)).error is None
        live = _live_assistant_text(sub, chat.id)
    finally:
        sub.close()

    assert len(sent) == 3
    assert all(url.path == "/v1/responses" for url, _ in sent)
    first_body = sent[0][1]
    native_wire = next(t for t in first_body["tools"] if t["name"] == NATIVE_TOOL_NAME)
    assert native_wire["type"] == "function" and native_wire["strict"] is True
    assert native_wire["parameters"] == native_tool_parameters()
    assert next(t for t in first_body["tools"] if t["name"] == "Read")["strict"] is False
    assert first_body.get("tool_choice", "auto") == "auto" and "text" not in first_body
    for _, body in sent[1:]:
        assert any(item.get("type") == "function_call" and item.get("call_id") == "call_ui"
                   for item in body["input"])
        assert {item["call_id"] for item in body["input"] if item.get("type") == "function_call_output"} == {
            "call_ui", "call_read",
        }

    rows = await ctx.chats.messages(chat.id)
    assert [row.text for row in rows if row.kind == "tool_use"] == ["Read"]
    assert [row.text for row in rows if row.kind == "tool_result"] == ["Unrelated tool works."]
    saved = _assistant_text(rows)
    merged = "".join(row.text for row in saved)
    assert merged.count("```genui") == 1
    assert merged.index("Before.") < merged.index("```genui") < merged.index("After.")
    assert merged.endswith("The note was read.Plain follow-up.")
    assert all(NATIVE_TOOL_NAME not in json.dumps(row.model_dump(mode="json")) for row in rows)
    by_id = {p["id"]: p["text"] for p in live}
    assert list(by_id) == [row.id for row in saved]
    assert all(by_id[row.id] == row.text for row in saved)
    assert live[0]["text"] == "Be"  # The opening prose was streamed, not replaced by JSON.


@pytest.mark.parametrize("overrides", [
    {"base_url": "https://compatible.example/v1"},
    {"api_mode": "chat_completions"},
    {"model": "endpoint-specific-alias"},
    {"request": {"chat_genui": False}},
    {"request": {"text_only": True}},
])
async def test_unsupported_and_unrelated_runs_do_not_offer_native_tool(tmp_path, monkeypatch, overrides):
    connection = _api_connection(**{k: v for k, v in overrides.items() if k != "request"})
    text = "Lead.\n\n" + FENCE + "\nTail."
    if connection.effective_api_mode == "responses":
        frame = _sse(_response_text(0, text), _completed(_response_message(0, text)))
    else:
        frame = _sse({"choices": [{"delta": {"content": text}, "finish_reason": "stop"}]})
    sent = _http_fixture(monkeypatch, frame)
    request = _api_request(tmp_path, **overrides.get("request", {}))
    events = [event async for event in OpenAIApiBackend(connection).run(request)]
    assert not events[-1].data["is_error"]
    assert NATIVE_TOOL_NAME not in json.dumps([body for _, body in sent])
    assert "".join(event.text for event in events if event.kind == "text") == text


async def test_invalid_native_call_is_not_exposed_or_executed(tmp_path, monkeypatch):
    invalid = _function_call(NATIVE_TOOL_NAME, '{"unexpected":"unsafe-payload"}', "call_bad")
    sent = _http_fixture(
        monkeypatch, _sse(_item_done(0, invalid), _completed(invalid)),
        _sse(_response_text(0, "Plain answer."), _completed(_response_message(0, "Plain answer."))),
    )
    events = [event async for event in OpenAIApiBackend(_api_connection()).run(_api_request(tmp_path))]
    assert not events[-1].data["is_error"]
    assert not any(event.kind in {"tool_use", "tool_result"} for event in events)
    assert not any("unsafe-payload" in event.text or "unsafe-payload" in str(event.data) for event in events)
    assert "".join(event.text for event in events if event.kind == "text") == "Plain answer."
    assert any(item.get("type") == "function_call_output" and item.get("call_id") == "call_bad"
               for item in sent[1][1]["input"])
    assert "unsafe-payload" not in json.dumps(sent[1][1])


async def test_schema_rejection_retries_without_native_but_with_markdown_and_real_tools(tmp_path, monkeypatch):
    rejection = httpx.Response(400, json={"error": {"code": "invalid_function_parameters",
        "param": "tools[1].parameters", "message": "Fixture rejected the strict schema."}})
    reply = "Fenced fallback.\n\n" + FENCE
    sent = _http_fixture(monkeypatch, rejection, _sse(_response_text(0, reply),
                                                      _completed(_response_message(0, reply))))
    events = [event async for event in OpenAIApiBackend(_api_connection()).run(_api_request(tmp_path))]
    assert not events[-1].data["is_error"]
    assert [[tool["name"] for tool in body["tools"]] for _, body in sent] == [
        ["Read", NATIVE_TOOL_NAME], ["Read"],
    ]
    assert sent[0][1]["input"] == sent[1][1]["input"]
    assert "".join(event.text for event in events if event.kind == "text") == reply


async def test_native_display_is_not_committed_from_an_incomplete_response(tmp_path, monkeypatch):
    native = _function_call(NATIVE_TOOL_NAME, _native_args(), "call_incomplete")
    incomplete = {"type": "response.incomplete", "response": {
        "id": "resp_incomplete", "status": "incomplete",
        "incomplete_details": {"reason": "content_filter"}, "output": [native],
    }}
    _http_fixture(monkeypatch, _sse(_item_done(0, native), incomplete))
    events = [event async for event in OpenAIApiBackend(_api_connection()).run(_api_request(tmp_path))]
    assert events[-1].data["is_error"]
    assert not any(event.kind in {"text", "tool_use", "tool_result"} for event in events)


async def test_native_display_is_top_level_even_beside_unfinished_markdown(tmp_path, monkeypatch):
    native = _function_call(NATIVE_TOOL_NAME, _native_args(), "call_standalone")
    before, after = "Example draft:\n\n```text\nunfinished", "Ordinary *Markdown*."
    _http_fixture(monkeypatch, _sse(
        _response_text(0, before), _item_done(1, native), _response_text(2, after),
        _completed(_response_message(0, before), native, _response_message(2, after)),
    ))
    events = [event async for event in OpenAIApiBackend(_api_connection()).run(
        _api_request(tmp_path, max_turns=1)
    )]
    assert not events[-1].data["is_error"]
    blocks = [event for event in events if event.kind == "text"]
    assert [event.text.strip() for event in blocks] == [before, FENCE.strip(), after]
    assert len({event.data.get("stream_id", id(event)) for event in blocks}) == 3


@pytest.mark.parametrize("mode", ["responses", "chat_completions"])
async def test_unsolicited_display_call_does_not_execute_or_leak(tmp_path, monkeypatch, mode):
    native = _function_call(NATIVE_TOOL_NAME, '{"command":"never-run-this"}', "unsolicited")
    plain = "Normal answer"
    response = (_sse(_completed(_response_message(0, plain), native)) if mode == "responses" else
        _sse({"choices": [{"delta": {"content": plain, "tool_calls": [{
            "index": 0, "id": native["call_id"],
            "function": {"name": native["name"], "arguments": native["arguments"]},
        }]}, "finish_reason": "tool_calls"}]}))
    sent = _http_fixture(monkeypatch, response)
    connection = _api_connection(base_url="https://compatible.example/v1", api_mode=mode)
    events = [event async for event in OpenAIApiBackend(connection).run(_api_request(tmp_path))]
    assert len(sent) == 1 and not events[-1].data["is_error"]
    assert not any(event.kind in {"tool_use", "tool_result"} for event in events)
    assert "".join(event.text for event in events if event.kind == "text") == plain
    assert "never-run-this" not in str(events)
