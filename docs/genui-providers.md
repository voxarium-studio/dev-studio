# GenUI v1 in agent chat

[GenUI v1](genui.md) is the contract. For user-facing Studio agent chat (§10.9),
including Producer Mode (§10.11), the chat service adds one catalog-derived
block to the runtime system prompt. It is not a chat message, a skill that the
user has to install, or a prefix accumulated on resume. Fresh, resumed and
recovered turns use the same provider capability gate. Conversation remains
Markdown; GenUI is useful when a visual or local interactive control helps
more than prose. Producer approval tools, permissions and workflow are
unchanged. Autonomous Producer turns without user input, task runs,
effort/model evaluation, automatic summaries and other internal text-only
requests do not get the chat instruction or display tool.

## Adapter matrix

| Studio adapter | Optional display transport | How it reaches the model |
| --- | --- | --- |
| Codex CLI | `genui` Markdown fence | Existing `model_instructions_file`; user input still travels over stdin |
| Claude Code SDK | `genui` Markdown fence | Existing SDK `system_prompt`; no whole-answer structured-output mode |
| Qwen CLI | `genui` Markdown fence | Existing system prompt flag or adapter's stdin fallback |
| Antigravity ACP | `genui` Markdown fence | Existing session system-prompt metadata |
| OpenAI Responses on the official OpenAI API, supported model | Optional strict function **or** `genui` Markdown fence | Existing system message and one optional passive function, not an output format |
| OpenAI Chat Completions, compatible Responses endpoints, and other or unknown models | `genui` Markdown fence | Existing system message; no native display function is advertised |
| Other text-capable Studio adapters | `genui` Markdown fence | If the adapter consumes the existing system prompt; no native capability inferred |

The OpenAI function follows the [OpenAI Docs function calling contract](https://developers.openai.com/api/docs/guides/function-calling).
The gate requires exactly `https://api.openai.com/v1`, Responses mode, and a
model ID on the [adapter's allowlist](../backend/voxarium_studio/teams/backends/openai_api.py).
The list is maintained explicitly; aliases, fine-tunes and proxies are not
assumed capable. Reaching the existing tool-count limit leaves GenUI on
Markdown. An HTTP 400/422 that identifies the optional schema is retried once
without the tool; other errors retain the usual runtime behavior.
Ordinary tool schemas and permissions remain separate. Studio does not execute
anything on receipt of GenUI: an accepted call adds display content to the
answer, with a passive acknowledgment in the provider conversation. A rejected
call cannot emit unchecked data into the transcript. Model output cannot call
Studio actions via GenUI; the only external suggestion in v1 offers draft text
after explicit user activation, without sending a message.

## Transcript and limits

Both transports use ordinary assistant Markdown in the existing chat stream,
events and database. For cumulative text frames, the event/row has one stable
ID and the latest text snapshot; a consumer must not append snapshots as if
they were deltas. The frontend does not need Responses items or tool call IDs.
Historical and newly completed fences go through the same v1 parser and
validator. Neither native argument deltas nor tool acknowledgments are display
blocks. Initial prose streams immediately. When a native call intervenes,
the adapter commits only on a completed response; any later prose in that
response is released with the validated fence in provider output order.
The native fence is a standalone assistant text item, so an open Markdown
block in adjacent prose cannot consume it.
Provider history keeps the call/acknowledgment for continued interaction but
does not re-emit them on resume. Existing chat rows need no migration.

The packaged JSON schema is the same one imported by the frontend.
See [GenUI v1 limits and semantic validation](genui.md#resources-and-provider-api)
for the 65,536-byte canonical body, 32-container depth, 128 components, 8,192
values, 4,096 UTF-16-unit strings, and narrower catalog bounds.
Native calls use the [Structured Outputs schema subset](https://developers.openai.com/api/docs/guides/structured-outputs):
nullable placeholders become omitted optional properties, and the packaged v1
catalog and semantic checks are reapplied before serialization. The native
argument envelope has a separate 256 KiB cap to allow transport whitespace,
escapes and placeholders; the serialized fence still obeys all v1 limits.

## Verification

`backend/tests/test_genui_providers.py` exercises chat dispatch, canonical live
events and saved history, Responses SSE fixtures, and fallback/rejection.
Producer cases cover user replies on initial, resumed and queued turns and
verify that autonomous wakeups and automatic compaction still run without
GenUI. Compaction does not receive chat tools.
HTTP fixtures do not use an account, make live provider requests, or demonstrate
how often a real model chooses to use GenUI.

From the repository root, run the targeted suite and build the wheel:

```powershell
$task = Join-Path $PWD '.voxarium_studio/temp/TASK-254'
backend/.venv/Scripts/python.exe -m pytest -q -c backend/pyproject.toml -n0 -p no:cacheprovider --basetemp "$task/regression-final" backend/tests/test_genui_providers.py backend/tests/test_openai_api_backend.py backend/tests/test_api_responses.py backend/tests/test_api_context.py backend/tests/test_chats.py backend/tests/test_orchestrator_chat.py backend/tests/test_team_run_settings.py backend/tests/test_qwen_backend.py backend/tests/test_antigravity_backend.py backend/tests/test_context_viewer.py
uv build --wheel --out-dir "$task/wheel" backend
```

From `frontend/`, `npm test -- --no-cache src/lib/genui src/lib/transcript.spec.ts`
checks the canonical parser and transcript projection without contacting a
provider.

The wheel smoke test imported the instruction and native validator from the
built wheel, loaded `schema.json` via `importlib.resources`, and compared its
bytes with the checkout before generating a v1 fence.
