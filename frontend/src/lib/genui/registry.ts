import { isGenUiType, type GenUiNode, type GenUiType } from './catalog'
import type { GenUiComponent } from './schema-types'

/** For trusted host adapters (Vue components, formatters, etc.), never callbacks from JSON. */
export function createGenUiRegistry<T>() {
  const entries = new Map<GenUiType, T>()
  return {
    register(type: GenUiType, adapter: T): void {
      if (!isGenUiType(type)) throw new Error(`Unknown GenUI type: ${type}`)
      if (entries.has(type)) throw new Error(`Duplicate GenUI registration: ${type}`)
      entries.set(type, adapter)
    },
    get(type: GenUiType): T | undefined {
      return entries.get(type)
    },
  }
}

/** Variant-aware dispatch for host functions. Registration is the only per-type dispatch. */
export function createGenUiDispatch<Context, Result>() {
  const registry = createGenUiRegistry<(node: GenUiComponent, context: Context) => Result>()
  return {
    register<K extends GenUiType>(type: K, handler: (node: GenUiNode<K>, context: Context) => Result): void {
      // The lookup is always by this node's discriminant, so the adapter receives its own variant.
      registry.register(type, (node, context) => handler(node as GenUiNode<K>, context))
    },
    dispatch(node: GenUiComponent, context: Context): Result | undefined {
      return registry.get(node.type)?.(node, context)
    },
  }
}
