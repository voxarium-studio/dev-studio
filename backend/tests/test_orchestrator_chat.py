"""Auto chats resolve before any runtime or Producer compaction (§10.9, §10.11)."""
import pytest

from voxarium_studio.core.application_config import ApplicationConfig, save_application_config
from voxarium_studio.models.teams import TeamMember
from voxarium_studio.teams.backends.base import AgentEvent, register_backend
from voxarium_studio.teams.chat import UserContext
from voxarium_studio.teams.effort_solver_runner import EffortSolution


class ChatBackend:
    requests = []
    name = 'orchestrator_chat'

    def is_available(self):
        return True, ''

    async def run(self, request):
        self.requests.append(request)
        yield AgentEvent(kind='result', text='Done', session_id='auto-chat-session',
                         data={'num_turns': 1}, is_final=True)


register_backend(ChatBackend.name, ChatBackend)


@pytest.mark.parametrize(('member_effort', 'chat_effort', 'expected_effort'), [
    (None, None, 'xhigh'),
    ('low', None, 'low'),
    ('low', 'auto', 'xhigh'),
    ('low', 'high', 'high'),
])
@pytest.mark.parametrize('producer_mode', [False, True])
async def test_auto_chat_reselects_model_and_keeps_policy(
    ctx, monkeypatch, wait_for, producer_mode, member_effort, chat_effort, expected_effort,
):
    import voxarium_studio.teams.effort_solver_runner as evaluator

    ChatBackend.requests = []
    strengths = iter([1, 3, 3])
    calls = []

    async def solve(member, title, brief, **kwargs):
        calls.append((title, brief))
        return EffortSolution(model=next(strengths), effort=4, effort_level='xhigh', usage={})

    monkeypatch.setattr(evaluator, 'solve_effort', solve)
    compacted_models = []

    async def compact(chat_id, backend, request, **kwargs):
        compacted_models.append(request.model)
        assert request.member.model != 'auto'
        return False

    monkeypatch.setattr(ctx.chats.producer, 'compact', compact)
    config = ApplicationConfig()
    config.orchestrator_models[ChatBackend.name] = {'1': 'small', '2': 'mid', '3': 'strong'}
    save_application_config(config)
    member_id = 'team_default__studio-producer' if producer_mode else 'team_default__dev'
    async with ctx.db.session() as session:
        member = await session.get(TeamMember, member_id)
        member.agent_backend = ChatBackend.name
        member.model = 'auto' if chat_effort is None else 'member-model'
        member.effort = member_effort
        session.add(member)
    chat = await ctx.chats.create_chat(member_id, producer_mode=producer_mode,
                                     model='auto' if chat_effort is not None else None, effort=chat_effort)
    for text in ['routine edit', 'hard architecture', 'continue']:
        await ctx.chats.send(chat.id, text, UserContext(page='Tasks'))
        await wait_for(chat.id)
        assert (await ctx.chats.get_chat(chat.id)).error is None
    assert [r.model for r in ChatBackend.requests] == ['small', 'strong', 'strong']
    assert [r.resume_session_id for r in ChatBackend.requests] == [None, None, 'auto-chat-session']
    assert all(r.effort == r.member.effort == expected_effort for r in ChatBackend.requests)
    assert len(calls) == 3
    assert compacted_models == (['small', 'strong', 'strong'] if producer_mode else [])
    stored = await ctx.chats.get_chat(chat.id)
    assert stored.effort == chat_effort
    assert stored.producer_effort_mode == 'agent'
    async with ctx.db.session() as session:
        member = await session.get(TeamMember, member_id)
        assert member.model == ('auto' if chat_effort is None else 'member-model')
        assert member.effort == member_effort


async def test_fixed_model_keeps_its_session_as_effort_changes(ctx, monkeypatch, wait_for):
    import voxarium_studio.teams.effort_solver_runner as evaluator

    ChatBackend.requests = []
    solutions = iter([EffortSolution(1, 4, 'xhigh'), EffortSolution(3, 3, 'high')])
    calls = []

    async def solve(member, title, brief, **kwargs):
        calls.append(brief)
        return next(solutions)

    monkeypatch.setattr(evaluator, 'solve_effort', solve)
    # No strength→model mapping is configured for this backend. Its fixed model must
    # neither require a mapping nor care that the suggested strength changes.
    member_id = 'team_default__dev'
    async with ctx.db.session() as session:
        member = await session.get(TeamMember, member_id)
        member.agent_backend = ChatBackend.name
        member.model = 'auto'
        member.effort = 'low'
        session.add(member)
    chat = await ctx.chats.create_chat(member_id, model='fixed-model', effort='medium')

    async def send(text):
        await ctx.chats.send(chat.id, text, UserContext(page='Tasks'))
        await wait_for(chat.id)
        assert (await ctx.chats.get_chat(chat.id)).error is None

    await send('manual first')
    changed = await ctx.chats.set_model(chat.id, None, 'fixed-model', effort='auto')
    assert changed.agent_session_id == 'auto-chat-session'
    await send('automatic second')
    await send('automatic third')
    inherited = await ctx.chats.set_model(chat.id, None, 'fixed-model', effort=None)
    assert inherited.agent_session_id == 'auto-chat-session'
    await send('inherit fourth')

    assert [r.model for r in ChatBackend.requests] == ['fixed-model'] * 4
    assert [r.effort for r in ChatBackend.requests] == ['medium', 'xhigh', 'high', 'low']
    assert [r.resume_session_id for r in ChatBackend.requests] == [None] + ['auto-chat-session'] * 3
    assert len(calls) == 2
    assert 'automatic second' in calls[0] and 'automatic third' in calls[1]
    decisions = [row.data for row in await ctx.chats.messages(chat.id) if row.kind == 'effort_solver']
    assert [d['resolved_effort'] for d in decisions] == ['xhigh', 'high']
    assert all('resolved_model' not in d for d in decisions)


async def test_auto_chat_failure_does_not_invoke_runtime(ctx, monkeypatch, wait_for):
    import voxarium_studio.teams.effort_solver_runner as evaluator

    ChatBackend.requests = []

    async def fail(*args, **kwargs):
        raise ValueError('invalid Orchestrator response')

    monkeypatch.setattr(evaluator, 'solve_effort', fail)
    async with ctx.db.session() as session:
        member = await session.get(TeamMember, 'team_default__dev')
        member.agent_backend = ChatBackend.name
        member.model = 'auto'
        session.add(member)
    chat = await ctx.chats.create_chat('team_default__dev')
    await ctx.chats.send(chat.id, 'work', UserContext(page='Tasks'))
    await wait_for(chat.id)
    assert 'invalid Orchestrator response' in (await ctx.chats.get_chat(chat.id)).error
    assert not ChatBackend.requests
