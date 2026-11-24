"""The Team Settings context-window override for ordinary chats (§10.9)."""

from __future__ import annotations

import asyncio

import pytest

from voxarium_studio.models.teams import TeamMember
from voxarium_studio.teams.backends.base import AgentEvent, AgentRunRequest, register_backend
from voxarium_studio.teams.chat import UserContext
from voxarium_studio.teams.compaction import SUMMARY_KIND

MEMBER = "team_default__dev"


class BoundaryBackend:
    named_agents = False
    session_recovery = True
    handles_context_window_limit = False
    requests: list[AgentRunRequest] = []
    occupied: list[int | None] = []
    fail_summary = False
    summary_started: asyncio.Event
    release_summary: asyncio.Event

    def is_available(self):
        return True, "test backend"

    async def run(self, request):
        self.requests.append(request)
        if request.session_key.endswith(":summary"):
            self.summary_started.set()
            await self.release_summary.wait()
            if self.fail_summary:
                yield AgentEvent(kind="error", text="summarizer unavailable")
            else:
                yield AgentEvent(kind="text", text="Durable handoff")
            return
        used = self.occupied.pop(0)
        session = request.resume_session_id or f"session-{len(self.requests)}"
        yield AgentEvent(kind="text", text="Answer", session_id=session)
        if used is not None:
            yield AgentEvent(kind="system", text="usage_update", data={
                "subtype": "usage_update", "context_tokens": used,
            })
        yield AgentEvent(kind="result", data={"num_turns": 1, "total_tokens": 100_000})


register_backend("chat_context_boundary_test", BoundaryBackend)


@pytest.fixture
async def boundary_chat(ctx, monkeypatch):
    monkeypatch.setattr(BoundaryBackend, "requests", [])
    monkeypatch.setattr(BoundaryBackend, "occupied", [])
    monkeypatch.setattr(BoundaryBackend, "summary_started", asyncio.Event(), raising=False)
    monkeypatch.setattr(BoundaryBackend, "release_summary", asyncio.Event(), raising=False)
    BoundaryBackend.release_summary.set()
    async with ctx.db.session() as session:
        member = await session.get(TeamMember, MEMBER)
        member.agent_backend = "chat_context_boundary_test"
        member.model = "chosen-model"
        session.add(member)
    return ctx, await ctx.chats.create_chat(MEMBER)


async def finished(ctx, chat_id):
    handle = ctx.jobs.get(chat_id)
    if handle and handle.task:
        await asyncio.wait_for(asyncio.shield(handle.task), 10)


@pytest.mark.parametrize(
    ("limit", "used", "in_run", "compacted"),
    [(None, 100_000, False, False), (1024, 1023, False, False),
     (1024, 1024, False, True), (1024, 1024, True, False)],
)
async def test_chat_context_window_boundary(boundary_chat, monkeypatch, limit, used, in_run, compacted):
    ctx, chat = boundary_chat
    ctx.config.teams.context_window_limit = limit
    monkeypatch.setattr(BoundaryBackend, "handles_context_window_limit", in_run)
    BoundaryBackend.occupied.extend([used, 32])
    first = await ctx.chats.send(chat.id, "First user requirement", UserContext())
    await finished(ctx, chat.id)
    saved = await ctx.chats.get_chat(chat.id)
    assert saved.error is None
    assert BoundaryBackend.requests[0].context_window_limit == limit
    assert (saved.agent_session_id is None) is compacted
    assert len(BoundaryBackend.requests) == 1 + compacted
    if compacted:
        summary = BoundaryBackend.requests[1]
        assert first.text in summary.prompt
        assert summary.member.model == summary.model == "chosen-model"
        assert summary.runtime_key.owner.owner_kind == "chat_summary"
        assert summary.context_window_limit is None and summary.inbox is None
        assert summary.text_only and not summary.mcp_servers and not summary.writable_roots
        # An existing handoff remains usable even when the setting is turned off.
        ctx.config.teams.context_window_limit = None
    second = await ctx.chats.send(chat.id, "Follow-up requirement", UserContext())
    await finished(ctx, chat.id)
    continuation = BoundaryBackend.requests[-1]
    assert continuation.resume_session_id == saved.agent_session_id
    assert continuation.runtime_key.owner.owner_kind == "chat"
    assert continuation.runtime_key.owner.owner_id == chat.id
    assert "First user requirement" not in continuation.prompt
    assert continuation.prompt.count(second.text) == 1
    assert ("Durable handoff" in continuation.prompt) is compacted
    messages = await ctx.chats.messages(chat.id)
    assert {first.id, second.id}.issubset(m.id for m in messages)
    assert sum(m.kind == SUMMARY_KIND for m in messages) == compacted


async def test_chat_messages_queued_during_summary_are_delivered_once_to_fresh_session(boundary_chat):
    ctx, chat = boundary_chat
    ctx.config.teams.context_window_limit = 1024
    BoundaryBackend.occupied.extend([1024, 200, 32])
    BoundaryBackend.release_summary.clear()
    await ctx.chats.send(chat.id, "Completed input", UserContext())
    try:
        await asyncio.wait_for(BoundaryBackend.summary_started.wait(), 10)
        queued = await ctx.chats.send(chat.id, "Queued during summary", UserContext())
        assert queued.data["delivery"] == "queued"
    finally:
        BoundaryBackend.release_summary.set()
    await finished(ctx, chat.id)
    first, summary, resumed = BoundaryBackend.requests
    assert queued.text not in summary.prompt
    assert resumed.resume_session_id is None
    assert resumed.runtime_key.generation != first.runtime_key.generation
    assert resumed.prompt.count(queued.text) == 1
    assert "Durable handoff" in resumed.prompt
    transcript = await ctx.chats.messages(chat.id)
    assert next(m.data["delivery"] for m in transcript if m.id == queued.id) == "delivered"
    await ctx.chats.send(chat.id, "Next standalone turn", UserContext())
    await finished(ctx, chat.id)
    # The earlier queued input predates the summary entry but survives in recovery.
    assert BoundaryBackend.requests[-1].recovery_prompt.count(queued.text) == 1


async def test_chat_newly_enabled_limit_compacts_before_reusing_the_old_session(boundary_chat):
    ctx, chat = boundary_chat
    BoundaryBackend.occupied.extend([1024, 32])
    await ctx.chats.send(chat.id, "Existing completed input", UserContext())
    await finished(ctx, chat.id)
    assert len(BoundaryBackend.requests) == 1
    ctx.config.teams.context_window_limit = 1024
    pending = await ctx.chats.send(chat.id, "Pending input is not history", UserContext())
    await finished(ctx, chat.id)
    _, summary, resumed = BoundaryBackend.requests
    assert "Existing completed input" in summary.prompt
    assert pending.text not in summary.prompt
    assert resumed.resume_session_id is None
    assert "Durable handoff" in resumed.prompt
    assert resumed.prompt.count(pending.text) == 1


async def test_chat_uses_dialogue_estimate_when_runtime_does_not_report_occupancy(boundary_chat):
    ctx, chat = boundary_chat
    ctx.config.teams.context_window_limit = 1024
    BoundaryBackend.occupied.append(None)
    await ctx.chats.send(chat.id, "Long conversation input. " * 175, UserContext())
    await finished(ctx, chat.id)
    assert (await ctx.chats.get_chat(chat.id)).agent_session_id is None
    assert BoundaryBackend.requests[-1].session_key.endswith(":summary")


async def test_chat_failed_summary_does_not_rotate_or_hide_the_transcript(boundary_chat, monkeypatch):
    ctx, chat = boundary_chat
    ctx.config.teams.context_window_limit = 1024
    BoundaryBackend.occupied.append(1024)
    monkeypatch.setattr(BoundaryBackend, "fail_summary", True)
    first = await ctx.chats.send(chat.id, "Keep this original", UserContext())
    await finished(ctx, chat.id)
    saved = await ctx.chats.get_chat(chat.id)
    assert saved.error is None and saved.agent_session_id == "session-1"
    assert chat.id not in ctx.chats.compacting
    transcript = await ctx.chats.messages(chat.id)
    assert any(m.id == first.id for m in transcript)
    assert not any(m.kind == SUMMARY_KIND for m in transcript)
    assert any(m.kind == "continued" and "summarizer unavailable" in m.text for m in transcript)
