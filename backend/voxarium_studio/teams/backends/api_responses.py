"""Responses wire translation over the shared local API history (§10.6).

Use store=false and replay complete output items, including encrypted reasoning,
instead of depending on remotely stored response IDs. No tool executes in this layer.
"""
from __future__ import annotations

from ..genui.native import NATIVE_TOOL_NAME, native_arguments_to_fence


# Restored only for the capable provider. The normal retained output (including
# the Context Viewer projection) contains canonical text, not display-tool input.
NATIVE_REPLAY = "responses_native_replay"
_DISPLAYED = "Displayed in the reply. Continue without repeating this display in prose, a fence or another call."
_REJECTED = "Display not accepted. Continue with ordinary Markdown; do not repeat the rejected payload."


def input_items(messages, *, replay_native=False):
    items = []
    for message in messages:
        role = message["role"]
        if role == "assistant" and replay_native and (replay := message.get(NATIVE_REPLAY)):
            items.extend(replay["output"])
            items.extend(replay["acknowledgments"])
            continue
        if role == "assistant" and message.get("responses_output"):
            # A locally projected display has no provider-generated output item ID.
            # Use the ordinary input message shape when replaying to a different model.
            items.extend({"role": "assistant", "content": item["content"]}
                         if item.get("type") == "message" and isinstance(item.get("content"), str)
                         else item for item in message["responses_output"])
            continue
        if role == "tool":
            items.append({"type": "function_call_output", "call_id": message["tool_call_id"],
                          "output": message["content"]})
            continue
        content = message.get("content")
        if isinstance(content, list):
            parts = []
            for part in content:
                if part["type"] == "text":
                    parts.append({"type": "input_text", "text": part["text"]})
                elif part["type"] == "image_url":
                    parts.append({"type": "input_image", "image_url": part["image_url"]["url"],
                                  "detail": part["image_url"].get("detail", "auto")})
            content = parts
        if content:
            items.append({"role": role, "content": content})
        for call in message.get("tool_calls", []):
            items.append({"type": "function_call", "call_id": call["id"],
                          "name": call["function"]["name"], "arguments": call["function"]["arguments"]})
    return items


def request_body(body, *, replay_native=False):
    result = {"model": body["model"], "input": input_items(body["messages"], replay_native=replay_native),
              "stream": body["stream"], "store": False, "include": ["reasoning.encrypted_content"],
              "max_output_tokens": body.get("max_completion_tokens", body.get("max_tokens", 4096))}
    if body.get("reasoning_effort"):
        result["reasoning"] = {"effort": body["reasoning_effort"]}
    if body.get("tools"):
        # Responses defaults function schemas to strict; Studio/MCP schemas allow
        # optional properties, so explicitly retain their non-strict contract.
        result["tools"] = [{"type": "function", "strict": False, **tool["function"]} for tool in body["tools"]]
    return result


def usage_stats(response):
    usage = response.get("usage") or {}
    if not usage:
        return None
    return {"prompt_tokens": usage.get("input_tokens", 0),
            "completion_tokens": usage.get("output_tokens", 0),
            "prompt_tokens_details": {"cached_tokens": (usage.get("input_tokens_details") or {}).get("cached_tokens", 0)}}


def summary_result(response):
    text = "".join(part.get("text", "") for item in response.get("output", [])
                   if item.get("type") == "message" for part in item.get("content", [])
                   if part.get("type") == "output_text")
    return {"choices": [{"message": {"content": text},
                         "finish_reason": "stop" if response.get("status") == "completed" else "incomplete"}],
            "usage": usage_stats(response)}


class ResponseStream:
    """Normalize semantic SSE events to the existing tool/event loop's chunks."""

    def __init__(self, *, genui=False, native_ids=None, native_fences=None):
        self.text = ""
        self.calls = set()
        self.genui = genui
        self.native_ids = native_ids if native_ids is not None else set()
        self.native_fences = native_fences if native_fences is not None else set()
        # Do not publish an uncommitted display, or let later prose jump ahead of
        # it. Earlier prose (and replies without a display) still streams live.
        self.display_pending = False
        self.held_text = []

    @staticmethod
    def _is_display(item):
        return item.get("type") == "function_call" and item.get("name") == NATIVE_TOOL_NAME

    def _project_output(self, output):
        projected, wire_output, acknowledgments, displays = [], [], [], {}
        for item in output:
            if not self._is_display(item):
                projected.append(item)
                wire_output.append(item)
                continue
            call_id = item.get("call_id")
            if not self.genui or not isinstance(call_id, str) or not call_id or call_id in self.native_ids:
                continue
            self.native_ids.add(call_id)
            try:
                arguments = item.get("arguments")
                if not isinstance(arguments, str) or item.get("status") not in (None, "completed"):
                    raise ValueError("Incomplete display arguments")
                fence = native_arguments_to_fence(arguments)
            except ValueError:
                # Don't retain/replay rejected model content (even in provider context).
                wire_output.append({**item, "arguments": "{}"})
                acknowledgment = _REJECTED
            else:
                wire_output.append(item)
                acknowledgment = _DISPLAYED
                if fence not in self.native_fences:
                    self.native_fences.add(fence)
                    block = "\n\n" + fence.strip("\n") + "\n\n"
                    displays[len(projected)] = block
                    projected.append({"type": "message", "role": "assistant", "content": block})
            acknowledgments.append({"type": "function_call_output", "call_id": call_id, "output": acknowledgment})
        replay = {"output": wire_output, "acknowledgments": acknowledgments} if acknowledgments else None
        return projected, replay, displays

    def _text_tail(self, output, displays):
        # Mark native fences as independent text items: unlike an authored
        # fence, one cannot belong to an open code block or list in nearby prose.
        # Consume only the already streamed prefix; don't replay its snapshots.
        tail, prose, streamed = [], [], 0
        for index, item in enumerate(output):
            if block := displays.get(index):
                if streamed < len(self.text):
                    break
                if prose:
                    tail.append((False, "".join(prose)))
                    prose.clear()
                tail.append((True, block))
                continue
            if item.get("type") != "message":
                continue
            text = item.get("content", [])
            if not isinstance(text, str):
                text = "".join(
                    part.get("text", "") if part.get("type") == "output_text" else part.get("refusal", "")
                    for part in text if part.get("type") in {"output_text", "refusal"}
                )
            size = min(len(self.text) - streamed, len(text))
            if not self.text.startswith(text[:size], streamed):
                break
            streamed += size
            if size < len(text):
                prose.append(text[size:])
        else:
            if streamed == len(self.text):
                if prose:
                    tail.append((False, "".join(prose)))
                return tail
        # On the official stream output_item.added precedes later prose. If that
        # contract is broken, don't replay prose already sent to the client.
        return [(True, block) for block in displays.values()] + (
            [(False, "".join(self.held_text))] if self.held_text else []
        )

    def _call(self, item, index):
        call_id = item["call_id"]
        if call_id in self.calls:
            return None
        self.calls.add(call_id)
        return {"choices": [{"delta": {"tool_calls": [{"index": index, "id": call_id,
                "function": {"name": item["name"], "arguments": item["arguments"]}}]}}]}

    def chunks(self, event):
        kind = event.get("type")
        if kind in {"response.output_text.delta", "response.refusal.delta"}:
            if self.display_pending:
                self.held_text.append(event["delta"])
            else:
                self.text += event["delta"]
                field = "content" if kind == "response.output_text.delta" else "refusal"
                yield {"choices": [{"delta": {field: event["delta"]}}]}
        elif kind == "response.reasoning_summary_text.delta":
            yield {"choices": [{"delta": {"reasoning_content": event["delta"]}}]}
        elif kind in {"response.output_item.added", "response.output_item.done"}:
            item = event["item"]
            if self._is_display(item):
                self.display_pending = self.genui
            elif kind == "response.output_item.done" and item.get("type") == "function_call":
                if chunk := self._call(item, event["output_index"]):
                    yield chunk
        elif kind in {"response.completed", "response.incomplete", "response.failed"}:
            response = event["response"]
            if kind == "response.failed":
                yield {"error": response.get("error") or {"code": "response_failed"}}
                return
            output = response.get("output", [])
            terminal = {}
            if kind == "response.completed":
                for index, item in enumerate(output):
                    if item.get("type") == "function_call" and not self._is_display(item):
                        if chunk := self._call(item, index):
                            yield chunk
                output, replay, displays = self._project_output(output)
                if replay:
                    terminal[NATIVE_REPLAY] = replay
                if self.display_pending or replay:
                    # Keep the ordered suffix on the terminal chunk. The runtime
                    # writes the replay/ack atomically before publishing it.
                    terminal["display_tail"] = self._text_tail(output, displays)
                # Some compatible servers send only the terminal response.
                elif not self.text:
                    text = summary_result(response)["choices"][0]["message"]["content"]
                    if text:
                        yield {"choices": [{"delta": {"content": text}}]}
                finish = "tool_calls" if self.calls or replay else "stop"
            else:
                reason = (response.get("incomplete_details") or {}).get("reason")
                match reason:
                    case "max_output_tokens":
                        finish = "length"
                    case "content_filter":
                        finish = "content_filter"
                    case _:
                        finish = "incomplete"
            yield {**terminal, "choices": [{"delta": {}, "finish_reason": finish}],
                   "usage": usage_stats(response), "responses_output": output}
        elif kind == "error":
            yield {"error": event.get("error") or event}
