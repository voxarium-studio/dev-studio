import { afterEach, describe, expect, it, vi } from 'vitest'
import { aiAccessApi, createAiAssignmentTask, loadAiAssignments, type AiRequest, type AiTargetEntry } from './ai-access'

vi.mock('./auth', () => ({ authHeaders: () => ({ Authorization: 'Bearer studio-test-token' }) }))
vi.mock('@/session/project-session', async (importOriginal) => {
  const module = await importOriginal<typeof import('@/session/project-session')>()
  const rendererSession = new module.ProjectSession('scoped')
  rendererSession.bind({ project_id: 'scoped', epoch: 'runtime-epoch' })
  return { ...module, rendererSession }
})

afterEach(() => vi.unstubAllGlobals())

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status })

describe('local Remote AI API', () => {
  it('encodes the target cursor and sends read-only receipt recovery without a resend', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(json({ targets: [], next_after: null })).mockResolvedValueOnce(json({}))
    vi.stubGlobal('fetch', fetch)
    await expect(aiAccessApi.targets('requester', 'page cursor')).resolves.toEqual({ targets: [], next_after: null })
    await aiAccessApi.recover('command', 'epoch')
    expect(fetch).toHaveBeenNthCalledWith(1, '/api/ai-access/registrations/requester/targets?after=page%20cursor',
      expect.objectContaining({ method: 'GET', redirect: 'error', cache: 'no-store' }))
    expect(fetch).toHaveBeenNthCalledWith(2, '/api/ai-access/receipts/command/recover',
      expect.objectContaining({ method: 'POST', body: '{"executor_epoch":"epoch","resend":false}' }))
  })

  it('sends only the displayed draft evidence and distinct export and grant revisions', async () => {
    const fetch = vi.fn().mockImplementation(async () => json({}))
    vi.stubGlobal('fetch', fetch)
    const draft = {
      registration_id: 'executor', profile_id: 'profile', server_instance_id: 'server',
      project_id: 'runtime', project_epoch: 'generation', identity_revision: 7,
      persistent_id: 'catalog-project', storage_epoch: 'storage', display_name: 'Work copy',
    }
    const grant = {
      expected_export_revision: 3, execution_policy_digest: 'digest', team_ids: ['team'], member_ids: ['member'],
      operations: ['view_status'] as 'view_status'[],
    }
    const grantee = { ...grant, grantee_registration_id: 'device', grantee_user_id: 'user' }
    await aiAccessApi.createExport(draft)
    await aiAccessApi.createGrant('export', grantee)
    await aiAccessApi.updateGrant('export', 'grant', { ...grant, expected_revision: 5 })
    expect(fetch.mock.calls.map(([url, init]) => [url, init.method, JSON.parse(init.body)])).toEqual([
      ['/api/ai-access/exports', 'POST', draft],
      ['/api/ai-access/exports/export/grants', 'POST', grantee],
      ['/api/ai-access/exports/export/grants/grant', 'PUT', { ...grant, expected_revision: 5 }],
    ])
  })

  it('refuses a URL dot segment locally instead of changing endpoints', () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    expect(() => aiAccessApi.policy('..', 'team', 'member')).toThrow('invalid_request')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('preserves structured failures without leaking backend error details or retrying a request', async () => {
    const fetch = vi.fn().mockResolvedValue(json({ detail: { code: 'outcome_unknown', extra: 'discard' } }, 503))
    vi.stubGlobal('fetch', fetch)
    await expect(aiAccessApi.recover('command', 'epoch')).rejects.toMatchObject({ status: 503, code: 'outcome_unknown' })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('uses a single authenticated fetch stream and parses fragmented events and heartbeat comments', async () => {
    const bytes = new TextEncoder()
    const stream = new ReadableStream({ start(writer) {
      for (const chunk of [': heartbeat\r\n\r', '\neve', 'nt: remote\r\ndata: {"text":"', 'ок"}\r\n\r\n',
        'event: resync_required\ndata: {}\n\n']) writer.enqueue(bytes.encode(chunk))
      writer.close()
    } })
    const fetch = vi.fn().mockResolvedValue(new Response(stream, { headers: { 'Content-Type': 'text/event-stream' } }))
    vi.stubGlobal('fetch', fetch)
    const abort = new AbortController(), receive = vi.fn(), ready = vi.fn()
    await aiAccessApi.events(abort.signal, receive, ready)
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/ai-access/events', expect.objectContaining({
      signal: abort.signal, redirect: 'error', cache: 'no-store',
      headers: { Authorization: 'Bearer studio-test-token', Accept: 'text/event-stream' },
    }))
    expect(ready).toHaveBeenCalledTimes(1)
    expect(receive.mock.calls).toEqual([[{ kind: 'remote', data: { text: 'ок' } }], [{ kind: 'resync_required', data: {} }]])
  })

  it('rejects invalid UTF-8 without delivering a frame or restarting the stream', async () => {
    const receive = vi.fn()
    const stream = new ReadableStream({ start(writer) {
      writer.enqueue(new Uint8Array([0xff, 0x0a]))
      writer.close()
    } })
    const fetch = vi.fn().mockResolvedValue(new Response(stream, { headers: { 'Content-Type': 'text/event-stream' } }))
    vi.stubGlobal('fetch', fetch)
    await expect(aiAccessApi.events(new AbortController().signal, receive)).rejects.toMatchObject({ code: 'invalid_response' })
    expect(receive).not.toHaveBeenCalled()
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('releases the stream on abort and refuses a non-SSE response', async () => {
    const cancelled = vi.fn(), abort = new AbortController()
    const response = new Response(new ReadableStream({ cancel: cancelled }), {
      headers: { 'Content-Type': 'text/event-stream' },
    })
    const fetch = vi.fn().mockResolvedValueOnce(response).mockResolvedValueOnce(json({}))
    vi.stubGlobal('fetch', fetch)
    const receive = vi.fn()
    await aiAccessApi.events(abort.signal, receive, () => abort.abort())
    expect(cancelled).toHaveBeenCalledTimes(1)
    expect(receive).not.toHaveBeenCalled()
    await expect(aiAccessApi.events(new AbortController().signal, receive)).rejects.toMatchObject({ code: 'invalid_response' })
    expect(receive).not.toHaveBeenCalled()
  })
})

describe('ordinary task composer scoped requests', () => {
  const base = '/api/projects/scoped/ai-access'
  const input = { title: 'Draft title', brief: 'Same project', locale: 'en' as const, write_paths: [] }
  const consumer = { state: 'ready', registration_id: 'my-device', project_id: 'remote-project', storage_epoch: 'storage-epoch' }
  const target = {
    persistent_id: consumer.project_id, storage_epoch: consumer.storage_epoch, server_instance_id: 'remote',
    executor_registration_id: 'first-pc', export_id: 'export', export_revision: 3,
  }
  const row: AiTargetEntry = {
    target, state: 'online', executor_epoch: 'active-epoch', display_name: 'Same project', registration_label: 'Same PC',
    grant: { grant_id: 'grant', revision: 4, resource_scope: 'created_by_this_grantee', expires_at: 4_102_444_800_000,
      team_ids: ['team'], member_ids: ['developer'], operations: ['create_task', 'run_task', 'view_status'],
      team_name: 'Team', member_name: 'Developer' },
  }

  function scopedFetch(mode?: 'create-lost' | 'start-lost' | 'lease-changed' | 'revoked-after-forward') {
    const commands: AiRequest[] = []
    let catalogReads = 0
    const fetch = vi.fn(async (url: string, init: RequestInit) => {
      if (url === `${base}/consumer` && init.method === 'POST') return json(consumer)
      if (url === `${base}/consumer/targets` && init.method === 'GET') {
        catalogReads++
        const sameName = { ...row, target: { ...target, executor_registration_id: 'second-pc' } }
        const wrongEpoch = { ...row, target: { ...target, storage_epoch: 'other-epoch' } }
        const local = { ...row, target: { ...target, executor_registration_id: consumer.registration_id } }
        const noGrant = { ...row, grant: { ...row.grant, operations: ['view_status'] } }
        return json({ targets: [
          { ...row, ...(catalogReads > 1 && mode === 'lease-changed' ? { executor_epoch: 'new-epoch' } : {}) },
          sameName, wrongEpoch, local, noGrant,
        ], next_after: null })
      }
      if (url === `${base}/consumer/request` && init.method === 'POST') {
        const { registration_id, request } = JSON.parse(String(init.body)) as { registration_id: string; request: AiRequest }
        expect(registration_id).toBe(consumer.registration_id)
        commands.push(request)
        if (request.op === 'resource.get') return json({ state: 'completed', target: request.target,
          result: { resource_id: 'created-task', kind: 'task', team_id: 'team', revision: 7 } })
        const start = request.op === 'task.start'
        if (mode === (start ? 'start-lost' : 'create-lost')) throw new Error('lost response')
        if (start && mode === 'revoked-after-forward') return json({ state: 'outcome_unknown', code: 'denied',
          target: request.target, command_id: request.command_id })
        const state = start ? 'running' : 'completed'
        return json({ state, target: request.target, command_id: request.command_id, result: {
          state, command_id: request.command_id, op: request.op, resource_kind: 'task', resource_id: 'created-task',
          ...(start ? { run_id: 'run' } : {}),
        } })
      }
      throw new Error(`unscoped or unexpected fetch ${url}`)
    })
    vi.stubGlobal('fetch', fetch)
    return { fetch, commands }
  }

  it('shows exact separate targets for duplicate labels and starts only the selected original task', async () => {
    const { commands, fetch } = scopedFetch()
    const assignment = await loadAiAssignments()
    expect(assignment).toHaveLength(2)
    expect(assignment[0].key).not.toBe(assignment[1].key)
    expect(assignment[1]).toMatchObject({ source: 'Same PC', teamName: 'Team', memberName: 'Developer', canStart: true })
    await expect(createAiAssignmentTask(assignment[1], input, true, () => {})).resolves.toEqual({ draftId: 'created-task', started: true })
    expect(commands.map(row => row.op)).toEqual(['task.create', 'resource.get', 'task.start'])
    expect(commands.every(row => row.target.executor_registration_id === 'second-pc'
      && row.grant_revision === 4 && row.target.export_revision === 3 && row.expected_executor_epoch === 'active-epoch')).toBe(true)
    expect(commands[0].payload).toEqual({ ...input, team_id: 'team', assignee_id: 'developer' })
    expect(commands[2]).toMatchObject({ payload: { resource_id: 'created-task' }, expected_resource_revision: 7 })
    expect(commands[0].command_id).not.toBe(commands[2].command_id)
    expect(fetch.mock.calls.every(([url]) => url.startsWith(base))).toBe(true)
  })

  it.each([['create-lost', ['task.create'], null], ['start-lost', ['task.create', 'resource.get', 'task.start'], 'created-task']] as const)(
    'does not replay any command after %s', async (scenario, sequence, draftId) => {
      const { commands } = scopedFetch(scenario)
      const [choice] = await loadAiAssignments()
      await expect(createAiAssignmentTask(choice, input, true, () => {})).rejects.toMatchObject({ unknown: true, draftId })
      expect(commands.map(row => row.op)).toEqual(sequence)
    },
  )

  it('never uses a new executor lease for a previously selected target', async () => {
    const { commands } = scopedFetch('lease-changed')
    const [choice] = await loadAiAssignments()
    await expect(createAiAssignmentTask(choice, input, true, () => {})).rejects.toMatchObject({ code: 'stale_target', unknown: false })
    expect(commands).toEqual([])
  })

  it('treats denial after a forwarded start as unknown without resending', async () => {
    const { commands } = scopedFetch('revoked-after-forward')
    const [choice] = await loadAiAssignments()
    await expect(createAiAssignmentTask(choice, input, true, () => {})).rejects.toMatchObject({
      code: 'outcome_unknown', unknown: true, draftId: 'created-task',
    })
    expect(commands.map(row => row.op)).toEqual(['task.create', 'resource.get', 'task.start'])
  })
})
