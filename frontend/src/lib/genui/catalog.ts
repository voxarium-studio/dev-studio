import schema from '../../../../backend/voxarium_studio/teams/genui/schema.json'

import type { GenUiComponent } from './schema-types'

export type GenUiType = GenUiComponent['type']
export type GenUiNode<K extends GenUiType> = Extract<GenUiComponent, { type: K }>

/** One read-only dispatch catalog, derived from the canonical tagged union. */
export const GENUI_TYPES: readonly GenUiType[] = Object.freeze(
  schema.$defs.component.oneOf.map(({ $ref }) => {
    const key = $ref.slice('#/$defs/'.length) as keyof typeof schema.$defs
    const definition = schema.$defs[key]
    if (!definition || !('properties' in definition) || !('type' in definition.properties)) {
      throw new Error(`Invalid GenUI component definition: ${$ref}`)
    }
    return definition.properties.type.const as GenUiType
  }),
)

const knownTypes = new Set<string>(GENUI_TYPES)

export function isGenUiType(type: string): type is GenUiType {
  return knownTypes.has(type)
}
