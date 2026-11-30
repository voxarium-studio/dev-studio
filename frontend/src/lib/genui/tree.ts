import type { GenUiComponent } from './schema-types'

/** Preorder walk of a validated component tree, independent of any renderer. */
export function* walkGenUi(root: GenUiComponent): IterableIterator<GenUiComponent> {
  const work = [root]
  while (work.length) {
    const node = work.pop()!
    yield node
    if ('children' in node) {
      for (let i = node.children.length - 1; i >= 0; i--) work.push(node.children[i])
    }
  }
}
