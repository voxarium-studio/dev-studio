/** Local browser boundary for Studio Remote AI (ACP/1). No Remote credentials or project selection. */
import { authHeaders } from './auth'
import { rendererSession } from '@/session/project-session'

export interface AiDevice {
  registration_id: string
  user_id: string
  client_id: string
  display_name: string
  kind: string
}

export interface AiRegistration extends AiDevice {
  profile_id: string
  url: string
  server_instance_id: string
  publication_enabled: boolean
  revision: number
  has_device_token: boolean
}

export interface AiTarget {
  server_instance_id: string
  executor_registration_id: string
  export_id: string
  persistent_id: string
  storage_epoch: string
  export_revision: number
}

export type AiPermission = 'view_status' | 'view_transcript' | 'create_task' | 'edit_task' | 'run_task'
  | 'write_task' | 'cancel_task' | 'create_chat' | 'run_chat' | 'cancel_chat' | 'operate_existing'
export type AiResourceScope = 'created_by_this_grantee' | 'selected_resources' | 'all_resources_in_selected_teams'
type AiGrantResourceScope = AiResourceScope | 'owner_task_threads' | 'owner_producer_thread'
type AiGrantPermission = AiPermission | 'view_producer_plan'

interface AiGrantScope {
  operations: AiPermission[]
  team_ids: string[]
  member_ids: string[]
  expires_at: number
}

export interface AiTargetEntry {
  target: AiTarget
  display_name: string
  state: 'online' | 'offline'
  executor_epoch: string | null
  registration_label?: string
  // The legacy directory masks the plan permission, and the project consumer
  // only targets ordinary Studio work. Producer plan consent is Android-only.
  grant: AiGrantScope & {
    grant_id: string; revision: number; resource_scope: AiGrantResourceScope
    team_name?: string; member_name?: string
  }
}

export interface AiHostStatus {
  enabled: boolean
  /** The desired state and Remote's acknowledgement are separate. */
  confirmed: boolean
  pending: boolean
  name: string | null
}

export interface AiProducerShares {
  export_id: string
  export_revision: number
  sessions: { id: string; name: string }[]
  devices: { id: string; name: string }[]
  shares: { session_id: string; registration_id: string; state: 'active' | 'pending' | 'inactive' }[]
}

export interface AiConsumer {
  registration_id: string
  project_id: string
  storage_epoch: string
  server_instance_id?: string
}

/** A usable assignment is a particular grant, member and executor lease, not a label. */
export interface AiAssignment {
  key: string
  consumer: AiConsumer
  target: AiTarget
  grantId: string
  grantRevision: number
  executorEpoch: string | null
  teamId: string
  memberId: string
  teamName: string
  memberName: string
  source: string
  canStart: boolean
}

export interface AiExport {
  target: AiTarget
  enabled: boolean
  display_name: string
  mirror_state: string
}

export interface AiExportInput {
  registration_id: string
  profile_id: string
  server_instance_id: string
  project_id: string
  project_epoch: string
  persistent_id: string
  storage_epoch: string
  identity_revision: number
  display_name: string
}

export interface AiPolicy {
  target: AiTarget
  team_id: string
  member_id: string
  execution_policy_digest: string
  backend: string
  permission_mode: string
  tools: { backend_native_tools_may_include_shell: boolean }
  mcp: { strict: boolean; project_server_count: number }
  limits: {
    max_turns: number | null
    max_run_continuations: number
    project_agent_slots: number
    remote_runs_per_export: number
    remote_runs_per_grant: number
  }
}

export interface AiGrantInput extends Omit<AiGrantScope, 'expires_at'> {
  grantee_user_id: string
  grantee_registration_id: string
  expected_export_revision: number
  execution_policy_digest: string
  resource_scope?: AiResourceScope
  resource_ids?: string[]
  expires_at?: number
}

export type AiGrantUpdate = Omit<AiGrantInput, 'grantee_user_id' | 'grantee_registration_id'> & {
  expected_revision: number
}

export interface AiGrant extends Omit<AiGrantInput, 'expected_export_revision' | 'resource_scope' | 'operations'> {
  grant_id: string
  revision: number
  target: AiTarget
  issued_at: number
  expires_at: number
  revoked_at: number | null
  resource_scope: AiGrantResourceScope
  resource_ids: string[]
  operations: AiGrantPermission[]
}

export interface AiGrantReceipt {
  grant: AiGrant
  acked_revision: number | null
}

export interface AiRequest {
  target: AiTarget
  grant_id: string
  grant_revision: number
  expected_executor_epoch: string
  op: string
  payload: Record<string, unknown>
  command_id?: string
  issued_at?: number
  expected_resource_revision?: number
  expected_run_id?: string
}

export interface AiResponse<T = Record<string, unknown>> {
  target: AiTarget
  state: string
  command_id?: string
  code?: string
  result?: T
}

export interface AiReceipt {
  registration_id: string
  command_id: string
  op: string
  target: AiTarget
  saved_at: number
  expires_at: number
  state: string
  response: AiResponse | null
}

export interface AiEvent {
  kind: 'remote' | 'resync_required'
  data: Record<string, unknown>
}

export class AiAccessError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code)
    this.name = 'AiAccessError'
  }
}

const prefix = '/api/ai-access'
function id(value: string): string {
  if (!value || value === '.' || value === '..') throw new AiAccessError(422, 'invalid_request')
  return encodeURIComponent(value)
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

async function failure(response: Response): Promise<AiAccessError> {
  const body: unknown = await response.json().catch(() => null)
  const detail = record(body) ? body.detail : null
  const code = record(detail) ? detail.code : detail
  return new AiAccessError(response.status,
    typeof code === 'string' && /^[a-z][a-z0-9_]{0,63}$/.test(code) ? code : 'remote_error')
}

async function localFetch(path: string, init: RequestInit, base = prefix): Promise<Response> {
  try {
    return await fetch(base + path, {
      ...init, credentials: 'same-origin', redirect: 'error', cache: 'no-store',
      headers: { ...init.headers, ...authHeaders() },
    })
  } catch (cause) {
    if (init.signal?.aborted) throw cause
    throw new AiAccessError(0, 'network')
  }
}

async function call<T>(method: string, path: string, body?: unknown, base = prefix): Promise<T> {
  const response = await localFetch(path, {
    method, headers: { Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  }, base)
  if (!response.ok) throw await failure(response)
  if (response.status === 204) return undefined as T
  return await response.json().catch(() => { throw new AiAccessError(response.status, 'invalid_response') }) as T
}

/** Only the project-owned ACP routes are mounted here (§5.3.2, §16.12).
 *  The legacy browser resolves the selected context server-side once per request. */
async function projectCall<T>(method: string, path: string, body?: unknown): Promise<T> {
  const current = rendererSession.capture()
  const projectId = rendererSession.projectId
  if (projectId && !rendererSession.scope) throw new AiAccessError(409, 'stale_target')
  try {
    return await call<T>(method, path, body, projectId ? `/api/projects/${id(projectId)}/ai-access` : prefix)
  } finally { current() }
}

function revision(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1
}

function named(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim()
}

async function hostStatus(enabled?: boolean): Promise<AiHostStatus> {
  const value = await projectCall<unknown>(enabled === undefined ? 'GET' : 'PUT', '/host',
    enabled === undefined ? undefined : { enabled })
  if (!record(value) || typeof value.enabled !== 'boolean' || typeof value.confirmed !== 'boolean'
    || typeof value.pending !== 'boolean' || (value.name !== null && !named(value.name))) {
    throw new AiAccessError(200, 'invalid_response')
  }
  return { enabled: value.enabled, confirmed: value.confirmed, pending: value.pending, name: value.name }
}

async function producerShares(): Promise<AiProducerShares> {
  const value = await projectCall<unknown>('GET', '/host/producer')
  const choice = (item: unknown): item is AiProducerShares['sessions'][number] =>
    record(item) && named(item.id) && typeof item.name === 'string'
  const share = (item: unknown): item is AiProducerShares['shares'][number] =>
    record(item) && named(item.session_id) && named(item.registration_id)
    && (item.state === 'active' || item.state === 'pending' || item.state === 'inactive')
  if (!record(value) || !named(value.export_id) || !revision(value.export_revision)
    || !Array.isArray(value.devices) || !value.devices.every(choice)
    || !Array.isArray(value.sessions) || !value.sessions.every(choice)
    || !Array.isArray(value.shares) || !value.shares.every(share)) {
    throw new AiAccessError(200, 'invalid_response')
  }
  return { export_id: value.export_id, export_revision: value.export_revision,
    devices: value.devices, sessions: value.sessions, shares: value.shares }
}

async function consumer(): Promise<AiConsumer> {
  const value = await projectCall<unknown>('POST', '/consumer')
  if (!record(value) || value.state !== 'ready' || !named(value.registration_id) || !named(value.project_id) || !named(value.storage_epoch)
    || (value.server_instance_id !== undefined && !named(value.server_instance_id))) {
    throw new AiAccessError(200, 'invalid_response')
  }
  return { registration_id: value.registration_id, project_id: value.project_id,
    storage_epoch: value.storage_epoch, server_instance_id: value.server_instance_id }
}

export function sameAiTarget(a: AiTarget, b: AiTarget): boolean {
  return a.server_instance_id === b.server_instance_id && a.executor_registration_id === b.executor_registration_id
    && a.export_id === b.export_id && a.persistent_id === b.persistent_id && a.storage_epoch === b.storage_epoch
    && a.export_revision === b.export_revision
}

// One local fetch, no redirects, no URL credentials and no automatic reconnection. A reconnect
// needs a fresh snapshot and an explicit new subscription; an aborted read must release the reader.
async function events(signal: AbortSignal, onEvent: (event: AiEvent) => void, onReady?: () => void): Promise<void> {
  const response = await localFetch('/events', { method: 'GET', signal, headers: { Accept: 'text/event-stream' } })
  if (!response.ok) throw await failure(response)
  if (!response.body || response.headers.get('content-type')?.split(';')[0]?.trim() !== 'text/event-stream') {
    throw new AiAccessError(response.status, 'invalid_response')
  }
  const reader = response.body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const activityLimit = 30_000 // The server sends a heartbeat every 15s on idle.
  const frameLimit = 128 * 1024 // A projected ACP frame fits in 64 KiB before the local SSE wrapper.
  let kind = ''
  let data = ''
  let tail = ''
  const cancel = () => { void reader.cancel().catch(() => {}) }
  signal.addEventListener('abort', cancel, { once: true })
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    if (signal.aborted) return
    onReady?.()
    while (!signal.aborted) {
      const chunk = await Promise.race([
        reader.read(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new AiAccessError(0, 'offline')), activityLimit)
        }),
      ]).finally(() => clearTimeout(timer))
      if (chunk.done || signal.aborted) break
      try {
        tail += decoder.decode(chunk.value, { stream: true })
      } catch {
        throw new AiAccessError(200, 'invalid_response')
      }
      let newline: number
      while ((newline = tail.indexOf('\n')) !== -1) {
        if (newline > frameLimit) throw new AiAccessError(200, 'invalid_response')
        const line = tail.slice(0, newline).replace(/\r$/, '')
        tail = tail.slice(newline + 1)
        if (line.startsWith('event:')) kind = line.slice(6).trim()
        else if (line.startsWith('data:')) data += (data ? '\n' : '') + line.slice(5).replace(/^ /, '')
        else if (line === '') {
          if (kind === 'remote' || kind === 'resync_required') {
            let event: unknown
            try { event = JSON.parse(data) } catch { throw new AiAccessError(200, 'invalid_response') }
            if (!record(event)) throw new AiAccessError(200, 'invalid_response')
            onEvent({ kind, data: event })
          }
          kind = data = ''
        }
        if (data.length + kind.length > frameLimit) throw new AiAccessError(200, 'invalid_response')
        if (signal.aborted) break
      }
      if (tail.length > frameLimit) throw new AiAccessError(200, 'invalid_response')
    }
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', cancel)
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

const reg = (value: string) => `/registrations/${id(value)}`
const exp = (value: string) => `/exports/${id(value)}`

export const aiAccessApi = {
  capabilities: (profileId: string) => call<{ kind: string; code: string | null; server_instance_id: string | null }>(
    'GET', `/profiles/${id(profileId)}/capabilities`),
  registrations: async () => (await call<{ registrations: AiRegistration[] }>('GET', '/registrations')).registrations,
  register: (body: { profile_id: string; server_instance_id: string; display_name: string }) =>
    call<AiRegistration>('POST', '/registrations', body),
  unregister: (registrationId: string, expected_revision: number) => call<void>('DELETE', reg(registrationId), { expected_revision }),
  publication: (registrationId: string, enabled: boolean, expected_revision: number) =>
    call<AiRegistration>('PUT', `${reg(registrationId)}/publication`, { enabled, expected_revision }),
  directory: async (registrationId: string) =>
    (await call<{ registrations: AiDevice[] }>('GET', `${reg(registrationId)}/directory`)).registrations,
  targets: (registrationId: string, after?: string) => call<{ targets: AiTargetEntry[]; next_after: string | null }>(
    'GET', `${reg(registrationId)}/targets${after === undefined ? '' : `?after=${id(after)}`}`),
  exports: async () => (await call<{ exports: AiExport[] }>('GET', '/exports')).exports,
  createExport: (body: AiExportInput) => call<AiExport>('POST', '/exports', body),
  publish: (exportId: string, enabled: boolean, expected_revision: number) =>
    call<AiExport>('PUT', `${exp(exportId)}/publication`, { enabled, expected_revision }),
  policy: (exportId: string, teamId: string, memberId: string) =>
    call<AiPolicy>('GET', `${exp(exportId)}/teams/${id(teamId)}/members/${id(memberId)}/execution-policy`),
  grants: async (exportId: string) => (await call<{ grants: AiGrantReceipt[] }>('GET', `${exp(exportId)}/grants`)).grants,
  createGrant: (exportId: string, body: AiGrantInput) => call<AiGrantReceipt>('POST', `${exp(exportId)}/grants`, body),
  updateGrant: (exportId: string, grantId: string, body: AiGrantUpdate) =>
    call<AiGrantReceipt>('PUT', `${exp(exportId)}/grants/${id(grantId)}`, body),
  revoke: (grantId: string, expected_revision: number) => call<AiGrantReceipt>('DELETE', `/grants/${id(grantId)}`, { expected_revision }),
  request: <T = Record<string, unknown>>(registration_id: string, request: AiRequest) =>
    call<AiResponse<T>>('POST', '/requests', { registration_id, request }),
  receipts: async () => (await call<{ receipts: AiReceipt[] }>('GET', '/receipts')).receipts,
  recover: (commandId: string, executor_epoch: string) =>
    call<AiResponse>('POST', `/receipts/${id(commandId)}/recover`, { executor_epoch, resend: false }),
  events,
  hostStatus,
  producerShares,
  setProducerShare: (body: { export_id: string; expected_revision: number; registration_id: string;
    session_id: string; enabled: boolean; include_plan?: true }) => projectCall<unknown>('PUT', '/host/producer', body),
  consumer,
  consumerTargets: (after?: string) => projectCall<{ targets: AiTargetEntry[]; next_after: string | null }>(
    'GET', `/consumer/targets${after === undefined ? '' : `?after=${id(after)}`}`),
  consumerRequest: (registration_id: string, request: AiRequest) =>
    projectCall<AiResponse>('POST', '/consumer/request', { registration_id, request }),
}

/** Read only the authorized create targets for this exact Remote project. Never infer
 *  team/member pairs from a broad multiroster grant or from a human-facing label. */
export async function loadAiAssignments(): Promise<AiAssignment[]> {
  return await readAssignments(await aiAccessApi.consumer())
}

async function readAssignments(consumer: AiConsumer): Promise<AiAssignment[]> {
  const current = rendererSession.capture()
  const assignments = new Map<string, AiAssignment>()
  const cursors = new Set<string>()
  let after: string | undefined
  do {
    const page = await aiAccessApi.consumerTargets(after)
    current()
    if (!Array.isArray(page.targets) || (page.next_after !== null && !named(page.next_after))) {
      throw new AiAccessError(200, 'invalid_response')
    }
    for (const row of page.targets) {
      const { target, grant } = row
      if (target.persistent_id !== consumer.project_id || target.storage_epoch !== consumer.storage_epoch
        || target.executor_registration_id === consumer.registration_id
        || (consumer.server_instance_id !== undefined && target.server_instance_id !== consumer.server_instance_id)
        || grant.resource_scope !== 'created_by_this_grantee' || grant.expires_at <= Date.now()
        || !grant.operations.includes('create_task') || grant.team_ids.length !== 1 || grant.member_ids.length !== 1
        || !revision(grant.revision) || !revision(target.export_revision)) continue
      const [teamId] = grant.team_ids
      const [memberId] = grant.member_ids
      if (!named(teamId) || !named(memberId)) continue
      const epoch = row.state === 'online' && named(row.executor_epoch) ? row.executor_epoch : null
      const key = JSON.stringify([consumer.registration_id, target.server_instance_id, target.persistent_id,
        target.storage_epoch, target.executor_registration_id, target.export_id, target.export_revision,
        grant.grant_id, grant.revision, epoch, teamId, memberId])
      assignments.set(key, { key, consumer, target, grantId: grant.grant_id, grantRevision: grant.revision,
        executorEpoch: epoch, teamId, memberId, teamName: grant.team_name || teamId, memberName: grant.member_name || memberId,
        source: row.registration_label || target.executor_registration_id,
        canStart: grant.operations.includes('run_task') && grant.operations.includes('view_status') })
    }
    after = page.next_after ?? undefined
    if (after) {
      if (cursors.has(after)) throw new AiAccessError(200, 'invalid_response')
      cursors.add(after)
    }
  } while (after)
  return [...assignments.values()]
}

/** Never substitute a refreshed grant, new executor epoch, or project binding for the selected one. */
export async function validateAiAssignment(choice: AiAssignment): Promise<void> {
  if (!choice.executorEpoch) throw new AiAccessError(409, 'offline')
  if (!(await readAssignments(choice.consumer)).some(row => row.key === choice.key)) throw new AiAccessError(409, 'stale_target')
}

export class AiTaskDispatchError extends AiAccessError {
  constructor(readonly code: string, readonly unknown: boolean, readonly draftId: string | null,
    readonly commandId: string | null = null) {
    super(0, code)
  }
}

const deniedBeforeMutation = new Set(['denied', 'not_available', 'offline', 'stale_target', 'revision_conflict',
  'busy', 'expired', 'rate_limited', 'capacity_exceeded', 'invalid_request', 'auth_failure', 'disabled'])

/** One intent can create one draft and, only after confirmation of that draft, start it.
 *  Every step uses the same selected grant and executor generation; there is no local
 *  mirror, automatic retry, or start after an ambiguous create response (§16.12). */
export async function createAiAssignmentTask(
  choice: AiAssignment, payload: { title: string; brief: string; write_paths: string[]; locale: 'en' | 'ru' },
  start: boolean, checkCurrent: () => void,
): Promise<{ draftId: string; started: boolean }> {
  let draftId: string | null = null
  let awaitingCommand: string | null = null
  try {
    if (!choice.executorEpoch || (start && !choice.canStart)) throw new AiAccessError(409, 'denied')
    await validateAiAssignment(choice)
    checkCurrent()
    const base = {
      target: choice.target, grant_id: choice.grantId, grant_revision: choice.grantRevision,
      expected_executor_epoch: choice.executorEpoch,
    }
    async function send(command: AiRequest) {
      const response = await aiAccessApi.consumerRequest(choice.consumer.registration_id, command)
      if (!response?.target || !sameAiTarget(response.target, choice.target) || response.command_id !== command.command_id) {
        throw new AiAccessError(200, 'invalid_response')
      }
      // A revoke after forwarding can carry code=denied on an unknown receipt.
      // Unknown must not be rendered as a definite rejection (or invite another click).
      if (response.state === 'outcome_unknown') throw new AiAccessError(200, 'outcome_unknown')
      if (response.code) throw new AiAccessError(200, response.code)
      return response
    }
    async function receipt(
      op: 'task.create' | 'task.start', fields: AiRequest['payload'], expected?: number,
    ): Promise<Record<string, unknown>> {
      const commandId = crypto.randomUUID()
      const request: AiRequest = { ...base, op, payload: fields, command_id: commandId, issued_at: Date.now(),
        ...(expected === undefined ? {} : { expected_resource_revision: expected }) }
      awaitingCommand = commandId
      const response = await send(request)
      const result = response.result
      if (!(op === 'task.create' ? response.state === 'completed'
        : ['accepted', 'dispatching', 'running', 'completed'].includes(response.state))
        || !record(result) || result.command_id !== commandId || result.state !== response.state
        || result.op !== op || result.resource_kind !== 'task' || !named(result.resource_id)
        || (op === 'task.start' && (draftId !== result.resource_id || !named(result.run_id)))) {
        throw new AiAccessError(200, 'invalid_response')
      }
      awaitingCommand = null
      return result
    }
    const created = await receipt('task.create', { ...payload, team_id: choice.teamId, assignee_id: choice.memberId })
    draftId = created.resource_id as string
    if (start) {
      checkCurrent()
      const status = await send({ ...base, op: 'resource.get', payload: { resource_id: draftId } })
      const result = status.result
      if (status.state !== 'completed' || !record(result) || result.resource_id !== draftId
        || result.kind !== 'task' || result.team_id !== choice.teamId || !revision(result.revision)) {
        throw new AiAccessError(200, 'invalid_response')
      }
      checkCurrent()
      await receipt('task.start', { resource_id: draftId }, result.revision)
    }
    return { draftId, started: start }
  } catch (cause) {
    const code = cause instanceof AiAccessError ? cause.code : 'invalid_response'
    throw new AiTaskDispatchError(code, awaitingCommand !== null && !deniedBeforeMutation.has(code), draftId, awaitingCommand)
  }
}
