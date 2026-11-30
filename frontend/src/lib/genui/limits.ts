import schema from '../../../../backend/voxarium_studio/teams/genui/schema.json'

/** Shared with the provider-facing schema; no second copy of the budgets. */
export const GENUI_LIMITS = Object.freeze({ ...schema['x-genui-limits'] })
