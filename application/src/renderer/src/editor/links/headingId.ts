import { Extension, findChildren } from '@tiptap/core'
import type { Editor } from '@tiptap/core'
import { Fragment, Slice, type Node as ProseMirrorNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state'
import { Mapping } from '@tiptap/pm/transform'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { openPageHeadingCount, openPageHeadingIds } from '@renderer/navigation'
import { isValidId, newId } from '@renderer/storage'

// The highlight time of a revealed heading; editor.css fades `heading-flash` over the same time
export const REVEAL_MS = 1500

const FLASH_CLASS = 'heading-flash'
const headingIdKey = new PluginKey<DecorationSet>('headingId')
const flashTimers = new WeakMap<Editor, number>()

const isHeading = (node: ProseMirrorNode | null | undefined): node is ProseMirrorNode => node?.type.name === 'heading'

// A heading id is usable when it is valid and no other heading on the open page has it
const usable = (stored: unknown, countOnPage: (id: string) => number): stored is string =>
  isValidId(stored) && countOnPage(stored) <= 1

export function headingIdUpdate(
  doc: ProseMirrorNode,
  pos: number,
  countOnPage: (id: string) => number,
  makeId: () => string
): { id: string; changed: boolean } {
  const node = doc.nodeAt(pos)
  if (!isHeading(node)) throw new RangeError(`No heading at position ${pos}`)
  const stored: unknown = node.attrs.id
  return usable(stored, countOnPage) ? { id: stored, changed: false } : { id: makeId(), changed: true }
}

export function ensureHeadingId(editor: Editor, pos: number): string {
  const { id, changed } = headingIdUpdate(editor.state.doc, pos, openPageHeadingCount, newId)
  // Out of the undo history: an undo would silently break the link that was just copied
  if (changed) editor.view.dispatch(editor.state.tr.setNodeAttribute(pos, 'id', id).setMeta('addToHistory', false))
  return id
}

export function hasUsableHeadingId(node: ProseMirrorNode): boolean {
  return usable(node.attrs.id, openPageHeadingCount)
}

export function findHeadingPos(doc: ProseMirrorNode, id: string): number | null {
  if (!isValidId(id)) return null
  return findChildren(doc, (node) => isHeading(node) && node.attrs.id === id)[0]?.pos ?? null
}

function stripFragment(fragment: Fragment, taken: (id: string) => boolean): Fragment {
  const nodes: ProseMirrorNode[] = []
  fragment.forEach((node) => {
    if (node.isLeaf) {
      nodes.push(node)
      return
    }
    const content = stripFragment(node.content, taken)
    const id: unknown = node.attrs.id
    const strip = isHeading(node) && isValidId(id) && taken(id)
    nodes.push(strip ? node.type.create({ ...node.attrs, id: null }, content, node.marks) : node.copy(content))
  })
  return Fragment.fromArray(nodes)
}

export function stripTakenHeadingIds(slice: Slice, taken: (id: string) => boolean): Slice {
  return new Slice(stripFragment(slice.content, taken), slice.openStart, slice.openEnd)
}

function headingIdPositions(doc: ProseMirrorNode): Map<string, number[]> {
  const positions = new Map<string, number[]>()
  for (const { node, pos } of findChildren(doc, (child) => isHeading(child) && isValidId(child.attrs.id))) {
    positions.set(node.attrs.id, [...(positions.get(node.attrs.id) ?? []), pos])
  }
  return positions
}

// An id an edit duplicated stays on the headings that had it before, so a copy or the second part of a split loses it
function clearCopiedHeadingIds(oldDoc: ProseMirrorNode, transactions: readonly Transaction[], newState: EditorState): Transaction | null {
  const repeated = [...headingIdPositions(newState.doc)].filter(([, positions]) => positions.length > 1)
  if (repeated.length === 0) return null
  const before = headingIdPositions(oldDoc)
  // The step maps of all transactions, so no step is applied a second time
  const mapping = new Mapping(transactions.flatMap((tr) => tr.mapping.maps))
  const tr = newState.tr
  for (const [id, positions] of repeated) {
    const old = before.get(id) ?? []
    if (positions.length <= old.length) continue
    const kept = new Set(old.map((pos) => mapping.mapResult(pos)).filter((result) => !result.deleted).map((result) => result.pos))
    // No original left (a cut pair pasted back): the first one keeps the id
    if (kept.size === 0) kept.add(positions[0])
    for (const pos of positions) if (!kept.has(pos)) tr.setNodeAttribute(pos, 'id', null)
  }
  return tr.docChanged ? tr : null
}

// The state is the flash decoration; the meta is the position of the heading to flash, or null to end it
export const headingIdPlugin = (): Plugin<DecorationSet> =>
  new Plugin({
    key: headingIdKey,
    state: {
      init: () => DecorationSet.empty,
      apply: (tr, flash) => {
        const meta: unknown = tr.getMeta(headingIdKey)
        if (meta === undefined) return flash.map(tr.mapping, tr.doc)
        if (typeof meta !== 'number') return DecorationSet.empty
        const node = tr.doc.nodeAt(meta)
        if (!isHeading(node)) return DecorationSet.empty
        return DecorationSet.create(tr.doc, [Decoration.node(meta, meta + node.nodeSize, { class: FLASH_CLASS })])
      }
    },
    appendTransaction: (transactions, oldState, newState) =>
      transactions.some((tr) => tr.docChanged) ? clearCopiedHeadingIds(oldState.doc, transactions, newState) : null,
    props: {
      decorations: (state) => headingIdKey.getState(state),
      // A drag from this box keeps its ids: only the drop knows move from copy, and appendTransaction clears a copy
      transformPasted: (slice, view) => {
        if (view.dragging) return slice
        const taken = openPageHeadingIds()
        return stripTakenHeadingIds(slice, (id) => taken.has(id))
      }
    }
  })

// offsetTop ignores the canvas zoom (a CSS transform), unlike getBoundingClientRect
function layoutTop(element: HTMLElement): number {
  let top = 0
  for (let at: Element | null = element; at instanceof HTMLElement; at = at.offsetParent) top += at.offsetTop
  return top
}

function endFlash(editor: Editor): void {
  if (!editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(headingIdKey, null))
}

// A decoration, not a class set on the DOM: ProseMirror redraws a node whose attributes change outside it
export function revealHeading(editor: Editor, id: string): boolean {
  const pos = findHeadingPos(editor.state.doc, id)
  const heading = pos === null ? null : editor.view.nodeDOM(pos)
  if (pos === null || !(heading instanceof HTMLElement)) return false
  // Only the text box scrolls; scrollIntoView could also move the canvas
  const box = heading.closest<HTMLElement>('.tiptap-editor')
  if (box) box.scrollTop = layoutTop(heading) - layoutTop(box)
  window.clearTimeout(flashTimers.get(editor))
  // Ending a running flash and a reflow let the CSS animation start again, also on the same heading
  endFlash(editor)
  void heading.offsetWidth
  editor.view.dispatch(editor.state.tr.setMeta(headingIdKey, pos))
  flashTimers.set(editor, window.setTimeout(() => endFlash(editor), REVEAL_MS))
  return true
}

export const HeadingId = Extension.create({
  name: 'headingId',

  addGlobalAttributes: () => [
    {
      types: ['heading'],
      attributes: {
        id: {
          default: null,
          parseHTML: (element) => {
            const value = element.getAttribute('data-heading-id')
            return isValidId(value) ? value : null
          },
          renderHTML: (attributes) => (isValidId(attributes.id) ? { 'data-heading-id': attributes.id } : {})
        }
      }
    }
  ],

  addProseMirrorPlugins: () => [headingIdPlugin()]
})
