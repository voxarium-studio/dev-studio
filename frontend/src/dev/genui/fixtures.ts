import { GENUI_LIMITS, type GenUiComponent, type GenUiDocument, type GenUiSeries } from '@/lib/genui'

const asDocument = (root: GenUiComponent): GenUiDocument => ({ version: 1, root })
const fence = (body: string, marker = '```') => `${marker}genui\n${body}\n${marker}\n`
const render = (document: GenUiDocument, marker?: string) => fence(JSON.stringify(document, null, 2), marker)

const sprintSeries = (id: string, label: string, values: number[]): GenUiSeries => ({
  id, label, points: values.map((y, index) => ({ x: `Day ${index + 1}`, y })),
})

const slices = [
  { id: 'art', label: 'Environment art', value: 52 },
  { id: 'lighting', label: 'Lighting', value: 32 },
  { id: 'audio', label: 'Audio', value: 16 },
]

const releaseCharts = asDocument({
  type: 'card', id: 'release', title: 'Harbor · Release candidate 07',
  detail: 'Six views of a synthetic nightly build. The two breakdowns can be selected independently.',
  children: [
    { type: 'h-stack', id: 'headline', children: [
      { type: 'metric', id: 'mean', label: 'Median frame time', value: 13.8, unit: 'ms', delta: -0.9 },
      { type: 'progress', id: 'coverage', label: 'Scenarios checked', value: 18, max: 24 },
      { type: 'badge', id: 'status', label: 'Candidate', tone: 'info' },
    ] },
    { type: 'divider', id: 'benchmarks', label: 'Benchmarks' },
    { type: 'grid', id: 'chart-grid', columns: 2, children: [
      { type: 'bar', id: 'reviewed', title: 'Assets reviewed', yLabel: 'Assets', series: [
        sprintSeries('accepted', 'Accepted', [4, 6, 5, 9]), sprintSeries('blocked', 'Blocked', [2, 1, 3, 1]),
      ] },
      { type: 'line', id: 'frame-time', title: 'Frame time by build', yLabel: 'ms', series: [
        sprintSeries('low', 'Low preset', [14.7, 14, 14.2, 13.8]),
        sprintSeries('high', 'High preset', [17.5, 17.8, 16.6, 16.1]),
      ] },
      { type: 'area', id: 'download', title: 'Cumulative download size', yLabel: 'MB', series: [
        sprintSeries('size', 'Bundle size', [7, 16, 20, 22]),
      ] },
      { type: 'scatter', id: 'sample', title: 'Draw calls vs. frame time', xLabel: 'Draw calls', yLabel: 'ms', series: [
        { id: 'sample', label: 'Capture', points: [{ x: 86, y: 12.8 }, { x: 122, y: 15.3 }, { x: 118, y: 13.9 }, { x: 162, y: 16.4 }] },
      ] },
      { type: 'pie', id: 'ownership', title: 'Work by discipline', selectable: true, slices },
      { type: 'donut', id: 'downloads', title: 'Bundle breakdown', selectable: true, slices },
    ] },
    { type: 'table', id: 'assets', title: 'Asset review queue', selectable: true, columns: [
      { id: 'asset', label: 'Asset' }, { id: 'size', label: 'Size (MB)' }, { id: 'ready', label: 'Ready' },
    ], rows: [
      { id: 'port', cells: ['Port mesh', 10.4, true] },
      { id: 'sky', cells: ['Sky lightmap', 4.7, false] },
      { id: 'ambience', cells: ['Ambience set', null, false] },
    ] },
  ],
})

const releaseDiagrams = asDocument({
  type: 'v-stack', id: 'diagram-stack', children: [
    { type: 'flow', id: 'pipeline', title: 'Build flow', selectable: true, nodes: [
      { id: 'scan', label: 'Scan sources' }, { id: 'bake', label: 'Bake assets' }, { id: 'pack', label: 'Pack candidate' },
    ], edges: [{ id: 'scan-bake', from: 'scan', to: 'bake' }, { id: 'bake-pack', from: 'bake', to: 'pack' }] },
    { type: 'architecture', id: 'runtime', title: 'Preview architecture', nodes: [
      { id: 'client', label: 'Preview client' }, { id: 'manifest', label: 'Asset manifest' }, { id: 'cache', label: 'Local cache' },
    ], edges: [
      { id: 'index', from: 'client', to: 'manifest', label: 'Load index' },
      { id: 'read', from: 'client', to: 'cache', label: 'Read bundle' },
    ] },
    { type: 'dependency', id: 'dependencies', title: 'Candidate dependencies', nodes: [
      { id: 'rc', label: 'Release candidate' }, { id: 'mesh', label: 'Harbor meshes' }, { id: 'mat', label: 'Water material' },
    ], edges: [{ id: 'mesh-rc', from: 'mesh', to: 'rc' }, { id: 'mat-rc', from: 'mat', to: 'rc' }] },
    { type: 'sequence', id: 'fetch', title: 'Loading a preview', participants: [
      { id: 'client', label: 'Client' }, { id: 'cache', label: 'Cache' }, { id: 'decoder', label: 'Decoder' },
    ], messages: [
      { id: 'lookup', from: 'client', to: 'cache', label: 'Lookup bundle' },
      { id: 'bytes', from: 'cache', to: 'decoder', label: 'Open cached bytes' },
      { id: 'loaded', from: 'decoder', to: 'client', label: 'Scene ready' },
    ] },
    { type: 'tree', id: 'scene', title: 'Scene hierarchy', selectable: true, nodes: [
      { id: 'harbor', label: 'Harbor' }, { id: 'quay', parent: 'harbor', label: 'Quay' },
      { id: 'lanterns', parent: 'quay', label: 'Lanterns' }, { id: 'water', parent: 'harbor', label: 'Water' },
    ] },
    { type: 'timeline', id: 'milestones', title: 'Candidate milestones', selectable: true, events: [
      { id: 'lock', at: 'Mon 09:00', label: 'Art locked', detail: 'Geometry and materials' },
      { id: 'test', at: 'Tue 14:00', label: 'Playtest', detail: 'Low and high presets' },
      { id: 'ship', at: 'Thu 16:00', label: 'Review handoff' },
    ] },
  ],
})

export const suggestedDraft = 'Explain the Harbor build budget and flag the biggest uncertainty.'

export const releaseControls = asDocument({
  type: 'card', id: 'budget', title: 'Playtest budget',
  detail: 'Adjust the tester count to recompute the estimate. Edits and selections stay inside this fence.',
  children: [
    { type: 'collapsible', id: 'setup', title: 'Playtest settings', open: true, children: [
      { type: 'v-stack', id: 'settings', children: [
        { type: 'slider', id: 'testers', label: 'Testers', min: 0, max: 12, step: 1, initial: 4 },
        { type: 'calculator', id: 'estimate', label: 'Estimated spend (USD)', operation: 'multiply', operands: [
          { kind: 'slider', id: 'testers' }, { kind: 'literal', value: 24 },
        ] },
        { type: 'checkbox', id: 'capture', label: 'Capture performance', initial: true },
        { type: 'radio', id: 'session', label: 'Session type', initial: 'guided', options: [
          { id: 'guided', label: 'Guided' }, { id: 'solo', label: 'Solo' },
        ] },
        { type: 'select', id: 'preset', label: 'Visual preset', initial: 'low', options: [
          { id: 'low', label: 'Low' }, { id: 'high', label: 'High' },
        ] },
        { type: 'input', id: 'notes', label: 'Session notes', initial: 'Check the quay at sunset', maxLength: 96 },
      ] },
    ] },
    { type: 'h-stack', id: 'actions', children: [
      { type: 'button', id: 'reset', label: 'Reset playtest settings', action: { kind: 'reset' } },
      { type: 'button', id: 'draft', label: 'Suggest a follow-up', action: { kind: 'suggest-message', text: suggestedDraft } },
    ] },
  ],
})

export const galleryText = [
  '### Harbor release check\n\nHere is the **nightly build** recap, followed by a local playtest estimate.\n',
  render(releaseCharts),
  '**Playtest estimate.** Adjust the settings, then try the reset button.\n',
  render(releaseControls),
  '**Build and runtime diagrams.** The preview reads from the local cache. Here is the ordinary code fence from the build log:\n\n```text\nHarbor.rc07: cache hit\n```\n',
  render(releaseDiagrams, '~~~'),
  '**Next step:** review the low-preset capture before handoff.\n',
].join('\n')

// Deltas deliberately cut both framing and payload. The showcase accumulates these into
// snapshots just as the production assistant row does; this fixture never parses them itself.
const intro = '**Incoming:** a playtest estimate for Harbor.\n\n'
const json = JSON.stringify(releaseControls, null, 2)
const bodySplit = Math.floor(json.length / 2)
export const replayChunks: readonly string[] = [
  intro,
  '```gen',
  'ui\n' + json.slice(0, bodySplit),
  json.slice(bodySplit) + '\n``',
  '`\n',
  '\n**The estimate is local.** Changing the tester count sends nothing.\n',
  '\n' + fence('{"version":2,"root":{"type":"divider","id":"later"}}'),
]

export const replaySnapshots = replayChunks.map((_, index) => replayChunks.slice(0, index + 1).join(''))

export const fallbackFixtures = [
  { id: 'malformed', reason: 'invalid-json', text: fence('{"version":1,"root":') },
  { id: 'unknown-version', reason: 'unsupported-version', text: fence('{"version":2,"root":{"type":"divider","id":"demo"}}') },
  { id: 'invalid-document', reason: 'invalid-schema', text: fence('{"version":1,"root":{"type":"unknown","id":"demo"}}') },
  { id: 'over-budget', reason: 'limit-bytes', text: fence(' '.repeat(GENUI_LIMITS.maxBytes + 1)) },
  { id: 'unclosed', reason: 'unclosed', text: '```genui\n{"version":1,"root":{"type":"divider","id":"demo"}}\n' },
  { id: 'cancelled', reason: 'cancelled', text: '```genui\n{"version":1,"root":' },
] as const
