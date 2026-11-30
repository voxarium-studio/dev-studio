# GenUI renderer (VS-253)

Import `GenUiRenderer` and `GenUiUserAction` from `@/components/genui`. The renderer
takes `document: GenUiDocument` from a **validated** `ui` segment from
`@/lib/genui`; the type alone does not validate untrusted JSON. See
[the v1 contract](../../../../docs/genui.md) for the stream projection.

```vue
<GenUiRenderer
  v-if="segment.kind === 'ui'"
  :key="JSON.stringify([conversationId, assistantItemId, segment.offset])"
  :document="segment.value"
  :can-suggest-message="canOfferDraftFromThisItem"
  @user-action="offerDraft"
/>
```

Keep the completed segment's document reference stable during unrelated stream
updates. Unmounting, a different key, or a replacement document resets local
state. Each fence is independent, even if component IDs repeat across fences.

`user-action` carries only `{ kind: 'suggest-message', nodeId, text }`. It comes
from a trusted native button click (including keyboard activation), not from
mount, replay, synthetic clicks, or local controls. The host can offer `text` as
a draft in the same conversation; it must not send it automatically or silently
overwrite a nonempty composer. The host must opt in with `canSuggestMessage` for
the current item. By default (including restored history), both the button and
its event are disabled. `reset` is entirely local to the fence.

The trusted renderer registry is in `registry.ts`. Chart and diagram views and
their geometry libraries load only for fences that need them. Keep wire data
in explicit typed fields and do not spread it onto Vue components or DOM/SVG
attributes.

Verify from `frontend/`: `npm test -- src/components/genui src/lib/genui` and
`npm run typecheck`.
