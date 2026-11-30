"""Required Teams materials persist and reach real orchestration before model dispatch (§10.10)."""

import asyncio
from pathlib import Path

import pytest
import yaml
from sqlalchemy import text

from voxarium_studio.core.config import TeamsConfig, load_config
from voxarium_studio.core.db import Database
from voxarium_studio.core.paths import ProjectPaths
from voxarium_studio.models.teams import AgentMessage, TaskStatus, TeamMember, TeamTask
from voxarium_studio.teams.backends import base
from voxarium_studio.teams.backends.base import AgentEvent
from voxarium_studio.teams.chat import UserContext
from voxarium_studio.teams.docs import DocStore
from voxarium_studio.teams.effort_solver_runner import EffortSolution
from voxarium_studio.teams.installed_skills import InstalledSkill
from voxarium_studio.teams.project_skills import SkillStore
from voxarium_studio.teams.required_context import checked_documents, load_required_context
from voxarium_studio.teams import skill as studio_skill
from voxarium_studio.teams.skill import rule_path

TEAM = "team_default"
DEV = f"{TEAM}__dev"


def materials(project: Path):
    paths = ProjectPaths(project)
    for name in ("shared-skill", "member-skill", "task-skill", "optional-skill"):
        folder = paths.skills / name
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "SKILL.md").write_text(f"---\ndescription: {name}\n---\nACTIVATE {name}", encoding="utf-8")
    paths.docs.mkdir(parents=True, exist_ok=True)
    (paths.docs / "required.md").write_text("# Required\nДокумент целиком\n", encoding="utf-8")
    (paths.docs / "local.md").write_text("LOCAL DOCUMENT", encoding="utf-8")
    (paths.docs / "task.md").write_text("TASK DOCUMENT", encoding="utf-8")
    return paths


def test_global_and_member_requirements_persist_and_deduplicate(client, project):
    paths = materials(project)
    response = client.put("/api/settings", json={"teams": {
        "required_skills": ["shared-skill", "shared-skill"],
        "required_documents": ["required", "required.md"],
    }})
    assert response.status_code == 200, response.text
    config = load_config(paths).teams
    assert config.required_skills == ["shared-skill"]
    assert config.required_documents == ["required.md"]
    endpoint = f"/api/teams/{TEAM}/members/{DEV}"
    response = client.patch(endpoint, json={
        "required_skills": ["member-skill", "member-skill"],
        "required_documents": ["local.md"],
    })
    assert response.status_code == 200, response.text
    assert response.json()["required_skills"] == ["member-skill"]
    roster = yaml.safe_load((paths.teams / "default-team.yaml").read_text(encoding="utf-8"))
    member = next(row for row in roster["members"] if row["id"] == "dev")
    assert member["required_skills"] == ["member-skill"]
    assert member["required_documents"] == ["local.md"]
    # Partial settings writes retain requirements; absent fields never clear them.
    assert client.put("/api/settings", json={"teams": {"max_turns": 41}}).status_code == 200
    assert load_config(paths).teams.required_documents == ["required.md"]
    assert client.patch(endpoint, json={"required_skills": None}).json()["required_skills"] == []
    assert client.get(f"/api/teams/{TEAM}").json()["members"]


@pytest.mark.parametrize("patch", [
    {"required_skills": ["missing-skill"]},
    {"required_documents": ["missing.md"]},
    {"required_documents": ["../secret.md"]},
    {"required_documents": ["/secret.md"]},
    {"required_documents": ["C:\\secret.md"]},
])
def test_invalid_new_requirements_fail_atomically(client, patch):
    before = client.get("/api/settings").json()
    assert client.put("/api/settings", json={"teams": patch, "project_name": "Do not save"}).status_code == 400
    assert client.get("/api/settings").json() == before
    endpoint = f"/api/teams/{TEAM}/members/{DEV}"
    assert client.patch(endpoint, json=patch).status_code == 400


def test_missing_requirement_can_be_kept_or_removed_and_required_skill_cannot_be_deleted(client, project):
    paths = materials(project)
    endpoint = f"/api/teams/{TEAM}/members/{DEV}"
    assert client.patch(endpoint, json={"required_skills": ["member-skill"],
        "required_documents": ["required.md", "local.md"]}).status_code == 200
    assert client.put("/api/settings", json={"teams": {"required_skills": ["shared-skill"]}}).status_code == 200
    listing = client.get("/api/skills").json()["skills"]
    assert DEV in {m["id"] for s in listing if s["name"] == "member-skill" for m in s["used_by"]}
    assert DEV in {m["id"] for s in listing if s["name"] == "shared-skill" for m in s["used_by"]}
    assert client.delete("/api/skills/member-skill").status_code == 409
    assert client.delete("/api/skills/shared-skill").status_code == 409
    assert (paths.skills / "member-skill" / "SKILL.md").exists()
    (paths.docs / "required.md").unlink()
    # An unavailable old selection must not prevent removing another item.
    assert client.patch(endpoint, json={"required_documents": ["required.md"]}).status_code == 200
    assert client.patch(endpoint, json={"required_documents": []}).status_code == 200


def test_full_content_deduplicated_and_read_fresh_without_editor_or_summary_limits(project):
    paths = materials(project)
    body = "# Large document\r\n" + "Полный текст.\r\n" * 90_000 + "FINAL DOCUMENT LINE"
    with (paths.docs / "required.md").open("w", encoding="utf-8", newline="") as handle:
        handle.write(body)
    skill_body = "# Required instructions\n" + "Do every step.\n" * 90_000 + "FINAL SKILL LINE"
    (paths.skills / "shared-skill" / "SKILL.md").write_text(skill_body, encoding="utf-8")
    settings = TeamsConfig(required_skills=["shared-skill"], required_documents=["required.md"])
    member = TeamMember(team_id=TEAM, name="Dev", required_skills=["shared-skill", "member-skill"],
                        required_documents=["required", "local.md"])
    skills, docs = SkillStore(paths), DocStore(paths)
    context = load_required_context(settings, member, skills, docs)
    assert [s.name for s in context.skills.found] == ["shared-skill", "member-skill"]
    assert context.documents == ("required.md", "local.md")
    assert context.text.index("BEGIN REQUIRED SKILL: voxarium_studio:studio") < context.text.index(
        "BEGIN REQUIRED SKILL: shared-skill")
    assert "# Working inside Voxarium Studio" in context.text
    assert body in context.text and skill_body in context.text
    assert context.text.count("FINAL DOCUMENT LINE") == context.text.count("FINAL SKILL LINE") == 1
    assert context.prepend("Assignment").endswith("\n\nAssignment")
    (paths.docs / "required.md").write_text("CURRENT CONTENT", encoding="utf-8")
    assert "CURRENT CONTENT" in load_required_context(settings, member, skills, docs).text


def test_invalid_old_document_requirement_can_be_removed(project):
    paths = materials(project)
    assert checked_documents(DocStore(paths), [], ["../outside.md", "C:/secret.md"]) == []
    assert checked_documents(DocStore(paths), ["required.md"], ["../outside.md"]) == ["required.md"]


def test_task_requirements_create_read_replace_and_clear(client, project):
    paths = materials(project)
    endpoint = f"/api/teams/{TEAM}/tasks"
    base_task = {"assignee_id": DEV, "title": "Required task materials"}
    default = client.post(endpoint, json=base_task).json()
    assert default["required_skills"] == default["required_documents"] == []

    created = client.post(endpoint, json={
        **base_task,
        "required_skills": ["member-skill", "task-skill", "member-skill"],
        "required_documents": ["task", "task.md", "local.md"],
    })
    assert created.status_code == 201, created.text
    expected_skills, expected_docs = ["member-skill", "task-skill"], ["task.md", "local.md"]
    url = f"{endpoint}/{created.json()['id']}"
    for data in (created.json(), client.get(url).json(),
                 client.patch(url, json={"brief": "Different description"}).json()):
        assert data["required_skills"] == expected_skills
        assert data["required_documents"] == expected_docs
    assert client.delete("/api/skills/task-skill").status_code == 409
    (paths.skills / "task-skill" / "SKILL.md").unlink()
    (paths.docs / "task.md").unlink()
    kept = client.patch(url, json={
        "required_skills": ["task-skill"], "required_documents": ["task"],
    })
    assert kept.status_code == 200, kept.text
    assert kept.json()["required_skills"] == ["task-skill"]
    assert kept.json()["required_documents"] == ["task.md"]
    cleared = client.patch(url, json={"required_skills": [], "required_documents": []})
    assert cleared.status_code == 200, cleared.text
    assert cleared.json()["required_skills"] == cleared.json()["required_documents"] == []
    assert client.delete("/api/skills/task-skill").status_code == 200


@pytest.mark.parametrize("requirements", [
    {"required_skills": ["unknown"]},
    {"required_documents": ["unknown"]},
    {"required_documents": ["../secret.md"]},
    {"required_documents": ["/secret.md"]},
    {"required_documents": [" /secret.md"]},
    {"required_documents": ["C:\\secret.md"]},
])
def test_task_validates_new_requirements_atomically(client, requirements):
    endpoint = f"/api/teams/{TEAM}/tasks"
    base_task = {"assignee_id": DEV, "title": "Keep title"}
    assert client.post(endpoint, json={**base_task, **requirements}).status_code == 400
    created = client.post(endpoint, json=base_task).json()
    url = f"{endpoint}/{created['id']}"
    assert client.patch(url, json={"title": "Do not save", **requirements}).status_code == 400
    assert client.get(url).json()["title"] == "Keep title"


async def test_existing_task_rows_get_empty_requirements(ctx):
    task = await ctx.teams.create_task(team_id=TEAM, assignee_id=DEV, title="Existing", brief="")
    async with ctx.db._engine.begin() as conn:
        await conn.execute(text("ALTER TABLE team_task DROP COLUMN required_documents"))
        await conn.execute(text("ALTER TABLE team_task DROP COLUMN required_skills"))
    reopened = Database(ctx.db.path)
    try:
        await reopened.create_all()
        async with reopened.session() as session:
            saved = await session.get(TeamTask, task.id)
            assert saved.title == task.title and saved.status == task.status
            assert saved.required_skills == saved.required_documents == []
    finally:
        await reopened.close()


def test_required_installed_skill_survives_backend_change(project):
    paths = materials(project)
    name = "installed:" + "a" * 32
    installed = InstalledSkill(name=name, directory=paths.skills / "member-skill",
        source="codex", scope="global", backends=("codex",), display_name="Installed skill")
    skills = SkillStore(paths, installed=lambda: {name: installed})
    member = TeamMember(team_id=TEAM, name="Dev", agent_backend="qwen", required_skills=[name])
    context = load_required_context(TeamsConfig(), member, skills, DocStore(paths))
    assert "ACTIVATE member-skill" in context.text
    assert context.skills.found[0].name == name


@pytest.fixture
async def recorded(ctx, monkeypatch):
    requests = []

    class Backend:
        named_agents = False
        session_recovery = True

        def is_available(self):
            return True, "test backend"

        async def run(self, request):
            requests.append(request)
            yield AgentEvent(kind="result", text="Done", is_final=True, session_id="required-session")

    monkeypatch.setitem(base._BACKENDS, "required_test", Backend)
    ctx.config.teams.context_compression_tokens = 0
    ctx.config.teams.result_follow_up = False
    materials(ctx.paths.root)
    ctx.config.teams.required_skills = ["shared-skill"]
    ctx.config.teams.required_documents = ["required.md"]
    async with ctx.db.session() as session:
        member = await session.get(TeamMember, DEV)
        member.agent_backend = "required_test"
        member.isolate_worktree = False
        member.skills = ["optional-skill"]
        member.required_skills = ["shared-skill", "member-skill"]
        member.required_documents = ["required.md", "local.md"]
        session.add(member)
    return ctx, requests


async def launch(ctx, surface, **task_fields):
    if surface == "chat":
        job = await ctx.chats.create_chat(DEV)
        await ctx.chats.send(job.id, "Start assignment", UserContext())
    else:
        job = await ctx.teams.create_task(team_id=TEAM, assignee_id=DEV,
            title="Required materials", brief="Start assignment", auto_start=False, **task_fields)
        await ctx.teams.update_task(job.id, {"status": TaskStatus.PENDING})
        await ctx.teams.start_task(job.id)
    return job


@pytest.mark.parametrize("surface", ["task", "chat"])
async def test_required_context_initial_only_and_complete_on_recovery(recorded, wait_for, surface):
    ctx, requests = recorded
    job = await launch(ctx, surface)
    await wait_for(job.id)
    first = requests[-1]
    assert first.resume_session_id is None
    for text in ("ACTIVATE shared-skill", "ACTIVATE member-skill", "Документ целиком", "LOCAL DOCUMENT"):
        assert first.prompt.count(text) == 1
    assert first.prompt.count("--- BEGIN REQUIRED SKILL: voxarium_studio:studio ---") == 1
    assert "ACTIVATE optional-skill" not in first.prompt
    assert "optional-skill" in first.system_prompt
    permission = rule_path(ctx.paths.skills / "member-skill")
    if permission:
        assert f"Read({permission}/**)" in first.extra_allowed_tools
    if surface == "chat":
        await ctx.chats.send(job.id, "Continue assignment", UserContext())
    else:
        await ctx.teams.request_changes(job.id, "Continue assignment")
    await wait_for(job.id)
    resumed = requests[-1]
    assert resumed.resume_session_id == "required-session"
    assert "ACTIVATE shared-skill" not in resumed.prompt
    assert "Документ целиком" not in resumed.prompt
    assert resumed.recovery_prompt.count("ACTIVATE shared-skill") == 1
    assert resumed.recovery_prompt.count("Документ целиком") == 1
    assert resumed.recovery_prompt.count("--- BEGIN REQUIRED SKILL: voxarium_studio:studio ---") == 1


@pytest.mark.parametrize("surface", ["task", "chat"])
async def test_studio_skill_autoloads_without_selected_requirements(recorded, wait_for, surface):
    ctx, requests = recorded
    ctx.config.teams.required_skills = []
    ctx.config.teams.required_documents = []
    async with ctx.db.session() as session:
        member = await session.get(TeamMember, DEV)
        member.required_skills = []
        member.required_documents = []
        session.add(member)
    job = await launch(ctx, surface)
    await wait_for(job.id)
    request = requests[-1]
    assert request.prompt.count("--- BEGIN REQUIRED SKILL: voxarium_studio:studio ---") == 1
    assert "--- BEGIN REQUIRED SKILL: voxarium_studio:producer ---" not in request.prompt
    assert "voxarium_studio:producer" not in request.skill_files
    assert "# Working inside Voxarium Studio" in request.prompt
    assert str(studio_skill.BUNDLE / "skills" / "studio" / "SKILL.md") in request.prompt
    assert "BEGIN REQUIRED DOCUMENT" not in request.prompt


def test_selected_studio_skill_is_not_loaded_twice(project):
    paths = materials(project)
    skills = SkillStore(paths, builtins=lambda: {
        studio_skill.SKILL_NAME: (studio_skill.BUNDLE / "skills" / "studio", "voxarium_studio"),
    })
    member = TeamMember(team_id=TEAM, name="Dev", required_skills=[studio_skill.SKILL_NAME])
    context = load_required_context(TeamsConfig(required_skills=[studio_skill.SKILL_NAME]),
                                    member, skills, DocStore(paths))
    assert context.text.count("--- BEGIN REQUIRED SKILL: voxarium_studio:studio ---") == 1


def test_producer_skill_loads_only_for_active_mode_and_is_not_duplicated(project):
    paths = materials(project)
    producer_name = studio_skill.PRODUCER_SKILL_NAME
    skills = SkillStore(paths, builtins=lambda: {
        producer_name: (studio_skill.BUNDLE / "skills" / "producer", "voxarium_studio"),
    })
    member = TeamMember(team_id=TEAM, name="Producer", required_skills=[producer_name])
    context = load_required_context(TeamsConfig(), member, skills, DocStore(paths), producer_mode=True)
    assert context.text.count(f"--- BEGIN REQUIRED SKILL: {producer_name} ---") == 1
    assert context.text.index("voxarium_studio:studio") < context.text.index(producer_name)
    ordinary = load_required_context(TeamsConfig(), TeamMember(team_id=TEAM, name="Dev"),
                                     skills, DocStore(paths))
    assert f"--- BEGIN REQUIRED SKILL: {producer_name} ---" not in ordinary.text


@pytest.mark.parametrize("surface", ["task", "chat"])
@pytest.mark.parametrize("missing", ["skill", "document"])
async def test_missing_requirements_fail_before_backend_call(recorded, wait_for, surface, missing):
    ctx, requests = recorded
    if missing == "skill":
        (ctx.paths.skills / "member-skill" / "SKILL.md").unlink()
    else:
        (ctx.paths.docs / "required.md").unlink()
    job = await launch(ctx, surface)
    await wait_for(job.id)
    assert requests == []
    if surface == "chat":
        saved = await ctx.chats.get_chat(job.id)
        assert "required" in saved.error.lower()
    else:
        saved = await ctx.teams.find_task(job.id)
        assert saved.status == TaskStatus.BLOCKED
        messages = await ctx.teams._messages_of(job.id)
        assert any("required" in message.text.lower() for message in messages if message.kind == "error")


async def test_task_compaction_restores_full_required_context(recorded, wait_for, monkeypatch):
    ctx, requests = recorded
    job = await launch(ctx, "task", required_skills=["task-skill"], required_documents=["task.md"])
    await wait_for(job.id)

    async def compress(_backend, request):
        async with ctx.db.session() as session:
            task = await ctx.teams.find_task(job.id)
            task.agent_session_id = None
            session.add(task)
            session.add(AgentMessage(task_id=job.id, member_id=DEV, role="system",
                                     kind="compressed summary", text="COMPACTED HISTORY"))

    monkeypatch.setattr(ctx.teams, "_auto_compress", compress)
    await ctx.teams.request_changes(job.id, "After compaction")
    await wait_for(job.id)
    fresh = requests[-1]
    assert fresh.resume_session_id is None
    assert "COMPACTED HISTORY" in fresh.prompt
    assert fresh.prompt.count("ACTIVATE shared-skill") == 1
    assert fresh.prompt.count("ACTIVATE task-skill") == fresh.prompt.count("TASK DOCUMENT") == 1
    assert fresh.prompt.count("Документ целиком") == 1


async def test_task_scope_order_deduplication_and_recovery_without_repeating_on_resume(recorded, wait_for):
    ctx, requests = recorded
    job = await launch(ctx, "task", required_skills=["member-skill", "task-skill", "shared-skill"],
                       required_documents=["local", "task.md", "required.md"])
    await wait_for(job.id)
    first = requests[-1]
    markers = ("ACTIVATE shared-skill", "ACTIVATE member-skill", "ACTIVATE task-skill",
               "BEGIN REQUIRED DOCUMENT: required.md", "LOCAL DOCUMENT", "TASK DOCUMENT")
    assert [first.prompt.index(marker) for marker in markers] == sorted(first.prompt.index(m) for m in markers)
    assert all(first.prompt.count(marker) == 1 for marker in markers)
    assert "task-skill" in first.skill_files

    await ctx.teams.update_task(job.id, {"required_skills": ["optional-skill"], "required_documents": ["task.md"]})
    (ctx.paths.docs / "task.md").write_text("UPDATED MATERIAL", encoding="utf-8")
    await ctx.teams.request_changes(job.id, "Continue")
    await wait_for(job.id)
    resumed = requests[-1]
    assert resumed.resume_session_id == "required-session"
    assert "UPDATED MATERIAL" not in resumed.prompt and "ACTIVATE optional-skill" not in resumed.prompt
    assert "ACTIVATE task-skill" not in resumed.recovery_prompt and "TASK DOCUMENT" not in resumed.recovery_prompt
    assert resumed.recovery_prompt.count("UPDATED MATERIAL") == resumed.recovery_prompt.count("ACTIVATE optional-skill") == 1

    chat = await launch(ctx, "chat")
    await wait_for(chat.id)
    assert "UPDATED MATERIAL" not in requests[-1].prompt
    assert "ACTIVATE optional-skill" not in requests[-1].prompt


@pytest.mark.parametrize("kind", ["skill", "document"])
async def test_missing_task_material_blocks_before_dispatch(recorded, wait_for, kind):
    ctx, requests = recorded
    job = await ctx.teams.create_task(
        team_id=TEAM, assignee_id=DEV, title="Needs material",
        required_skills=["task-skill"], required_documents=["task.md"], brief="", auto_start=False,
    )
    gone = ctx.paths.skills / "task-skill" / "SKILL.md" if kind == "skill" else ctx.paths.docs / "task.md"
    gone.unlink()
    await ctx.teams.update_task(job.id, {"status": TaskStatus.PENDING})
    await ctx.teams.start_task(job.id)
    await wait_for(job.id)
    assert requests == []
    saved = await ctx.teams.find_task(job.id)
    assert saved.status == TaskStatus.BLOCKED
    assert ("task-skill" if kind == "skill" else "task.md") in saved.error


async def test_subagent_starts_with_latest_parent_task_requirements(recorded, monkeypatch):
    ctx, requests = recorded
    ctx.jobs.update_limits({"agent": 1})
    (ctx.paths.docs / "new-task.md").write_text("NEW MATERIAL FOR THE WORKER", encoding="utf-8")

    async def solve(*_args):
        return EffortSolution(model=2, effort=2, effort_level="medium")

    monkeypatch.setattr(ctx.teams.subagents, "_solve_effort", solve)

    class ParentBackend:
        named_agents = False
        supports_effort = False

        def is_available(self):
            return True, "test backend"

        async def run(self, request):
            requests.append(request)
            if len(requests) == 1:
                assert "TASK DOCUMENT" in request.prompt
                await ctx.teams.update_task(request.task.id, {
                    "required_skills": ["task-skill"], "required_documents": ["new-task.md"],
                })
                await ctx.teams.subagents.create(request.task.id, DEV, description="Check material",
                                                 prompt="Inspect", backend="required_test", model="worker")
            yield AgentEvent(kind="result", text="Done", is_final=True)

    monkeypatch.setitem(base._BACKENDS, "required_parent_test", ParentBackend)
    job = await launch(ctx, "task", agent_backend="required_parent_test", model="parent",
                       required_documents=["task.md"])
    await asyncio.wait_for(ctx.jobs.get(job.id).task, timeout=10)
    _, worker, following = requests
    assert worker.prompt.count("ACTIVATE task-skill") == worker.recovery_prompt.count("ACTIVATE task-skill") == 1
    assert "task-skill" in worker.skill_files
    assert "TASK DOCUMENT" not in worker.prompt
    assert worker.prompt.count("NEW MATERIAL FOR THE WORKER") == 1
    assert worker.recovery_prompt.count("NEW MATERIAL FOR THE WORKER") == 1
    assert following.prompt.count("ACTIVATE task-skill") == 1
    assert following.prompt.count("NEW MATERIAL FOR THE WORKER") == 1
    assert "TASK DOCUMENT" not in following.prompt
