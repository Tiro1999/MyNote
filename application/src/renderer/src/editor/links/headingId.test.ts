import { Editor, getAttributesFromExtensions, getSchema, type JSONContent } from '@tiptap/core'
import type { Node as ProseMirrorNode, Slice } from '@tiptap/pm/model'
import { EditorState, type Transaction } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerCanvas } from '@renderer/navigation'
import { isValidId } from '@renderer/storage'
import { coreBlocks } from '../blocks'
import { buildExtensions } from '../extensions'
import {
  ensureHeadingId,
  findHeadingPos,
  hasUsableHeadingId,
  HeadingId,
  headingIdPlugin,
  headingIdUpdate,
  REVEAL_MS,
  revealHeading,
  stripTakenHeadingIds
} from './headingId'

const extensions = buildExtensions([coreBlocks])
const schema = getSchema(extensions)

const heading = (id: unknown, text = 'Title'): JSONContent => ({
  type: 'heading',
  attrs: { level: 2, id },
  content: [{ type: 'text', text }]
})
const paragraph = (text: string): JSONContent => ({ type: 'paragraph', content: [{ type: 'text', text }] })
const blockquote = (...content: JSONContent[]): JSONContent => ({ type: 'blockquote', content })
const docJson = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content })
const docOf = (...content: JSONContent[]): ProseMirrorNode => schema.nodeFromJSON(docJson(...content))
const docWith = (stored: unknown): ProseMirrorNode => docOf(heading(stored))

function headingIds(node: ProseMirrorNode | Slice): unknown[] {
  const ids: unknown[] = []
  node.content.descendants((child) => {
    if (child.type.name === 'heading') ids.push(child.attrs.id)
  })
  return ids
}

// A raw text box of the open page, the way the canvas store holds it
function box(id: string, ...headingIdsInBox: string[]): Record<string, unknown> {
  const content = headingIdsInBox.map((headingId) => ({ type: 'heading', attrs: { level: 1, id: headingId } }))
  return { id, type: 'textbox', content: { type: 'doc', content } }
}

let unregister: () => void = () => undefined
const editors: Editor[] = []

// Mounting adds the plugins of all extensions; a headless editor gets them the same way here
function editorWithPlugins(...content: JSONContent[]): Editor {
  const editor = new Editor({ extensions, content: docJson(...content) })
  editor.view.updateState(editor.state.reconfigure({ plugins: editor.extensionManager.plugins }))
  editors.push(editor)
  return editor
}

function openPage(...elements: unknown[]): void {
  unregister()
  unregister = registerCanvas({
    ref: { kind: 'page', id: 'p1' },
    view: () => ({ panX: 0, panY: 0, zoom: 1 }),
    elements: () => elements
  })
}

afterEach(() => {
  unregister()
  unregister = () => undefined
  editors.splice(0).forEach((editor) => editor.destroy())
})

describe('HeadingId', () => {
  const idAttribute = getAttributesFromExtensions([HeadingId]).find(
    (entry) => entry.type === 'heading' && entry.name === 'id'
  )?.attribute
  const element = (value: string | null): HTMLElement =>
    ({ getAttribute: (name: string) => (name === 'data-heading-id' ? value : null) }) as unknown as HTMLElement

  it('gives the heading an id attribute that defaults to null', () => {
    expect(schema.nodes.heading.create({ level: 1 }).attrs.id).toBeNull()
  })

  it('reads only a valid data-heading-id from HTML and writes it back', () => {
    expect(idAttribute?.parseHTML?.(element('h1'))).toBe('h1')
    expect(idAttribute?.parseHTML?.(element('a b'))).toBeNull()
    expect(idAttribute?.parseHTML?.(element(null))).toBeNull()
    expect(idAttribute?.renderHTML?.({ id: 'h1' })).toEqual({ 'data-heading-id': 'h1' })
    expect(idAttribute?.renderHTML?.({ id: null })).toEqual({})
  })

  it('writes no data-heading-id for an invalid stored id', () => {
    expect(idAttribute?.renderHTML?.({ id: 7 })).toEqual({})
    expect(idAttribute?.renderHTML?.({ id: 'a b' })).toEqual({})
  })
})

describe('headingIdUpdate', () => {
  it('keeps a valid id that occurs once on the page', () => {
    expect(headingIdUpdate(docWith('h1'), 0, () => 1, () => 'new')).toEqual({ id: 'h1', changed: false })
  })

  it('gives a heading without id, with an invalid id or with an id used twice a new one', () => {
    for (const [stored, count] of [[null, 0], ['a b', 0], [7, 0], ['h1', 2]] as const) {
      expect(headingIdUpdate(docWith(stored), 0, () => count, () => 'new')).toEqual({ id: 'new', changed: true })
    }
  })

  it('throws for a position without a heading', () => {
    expect(() => headingIdUpdate(docOf(paragraph('text')), 0, () => 0, () => 'new')).toThrow(RangeError)
  })
})

describe('hasUsableHeadingId', () => {
  it('is true for a valid id the open page holds at most once', () => {
    openPage(box('b1', 'h1'))
    expect(hasUsableHeadingId(docWith('h1').child(0))).toBe(true)
    openPage(box('b1'))
    expect(hasUsableHeadingId(docWith('h1').child(0))).toBe(true)
  })

  it('is false for a missing or invalid id and for one the open page holds twice', () => {
    expect(hasUsableHeadingId(docWith(null).child(0))).toBe(false)
    expect(hasUsableHeadingId(docWith('a b').child(0))).toBe(false)
    openPage(box('b1', 'h1'), box('b2', 'h1'))
    expect(hasUsableHeadingId(docWith('h1').child(0))).toBe(false)
  })
})

describe('ensureHeadingId', () => {
  function editorWith(stored: unknown): { editor: Editor; onUpdate: ReturnType<typeof vi.fn> } {
    const onUpdate = vi.fn()
    const editor = new Editor({ extensions, content: docJson(heading(stored)), onUpdate })
    editors.push(editor)
    return { editor, onUpdate }
  }

  it('gives a heading without an id a new one as a single edit, so the text box saves it', () => {
    const { editor, onUpdate } = editorWith(null)
    const id = ensureHeadingId(editor, 0)
    expect(isValidId(id)).toBe(true)
    expect(editor.state.doc.nodeAt(0)?.attrs.id).toBe(id)
    expect(onUpdate).toHaveBeenCalledTimes(1)
  })

  it('keeps a usable id without an edit', () => {
    openPage(box('b1', 'h1'))
    const { editor, onUpdate } = editorWith('h1')
    expect(ensureHeadingId(editor, 0)).toBe('h1')
    expect(onUpdate).not.toHaveBeenCalled()
  })

  it('replaces an id another heading on the open page has', () => {
    openPage(box('b1', 'h1'), box('b2', 'h1'))
    const { editor } = editorWith('h1')
    const id = ensureHeadingId(editor, 0)
    expect(id).not.toBe('h1')
    expect(editor.state.doc.nodeAt(0)?.attrs.id).toBe(id)
  })

  it('keeps the new id when the edits around it are undone, so undo cannot break a copied link', () => {
    const editor = editorWithPlugins(heading(null, 'Title'))
    editor.commands.insertContentAt(1, { type: 'text', text: 'New ' })
    const id = ensureHeadingId(editor, 0)
    editor.commands.insertContentAt(editor.state.doc.content.size - 1, { type: 'text', text: '!' })
    expect(editor.commands.undo()).toBe(true)
    expect(editor.state.doc.nodeAt(0)?.attrs.id).toBe(id)
    expect(editor.commands.undo()).toBe(true)
    expect(editor.state.doc.textContent).toBe('Title')
    expect(editor.state.doc.nodeAt(0)?.attrs.id).toBe(id)
  })
})

describe('an id that an edit duplicates inside one text box', () => {
  // Text and id of each top-level heading, in document order
  function headingsOf(editor: Editor): unknown[][] {
    const headings: unknown[][] = []
    editor.state.doc.forEach((node) => {
      if (node.type.name === 'heading') headings.push([node.textContent, node.attrs.id])
    })
    return headings
  }

  it('keeps the id in the part before a split and leaves the part after it without one', () => {
    const editor = editorWithPlugins(heading('h1', 'Title'))
    editor.commands.setTextSelection(3)
    editor.commands.splitBlock()
    expect(headingsOf(editor)).toEqual([
      ['Ti', 'h1'],
      ['tle', null]
    ])
  })

  it('keeps the id on the original when a copy is inserted before it', () => {
    const editor = editorWithPlugins(heading('h1', 'Original'))
    editor.commands.insertContentAt(0, heading('h1', 'Copy'))
    expect(headingsOf(editor)).toEqual([
      ['Copy', null],
      ['Original', 'h1']
    ])
  })

  // A drop is one transaction: a move deletes the heading and inserts it again, a copy only inserts it
  it('keeps the id on a heading dragged to another place in the box', () => {
    const editor = editorWithPlugins(heading('h1', 'Moved'), paragraph('end'))
    const { state } = editor
    const moved = state.doc.child(0)
    const tr = state.tr.delete(0, moved.nodeSize)
    editor.view.dispatch(tr.insert(tr.doc.content.size, moved))
    expect(headingsOf(editor)).toEqual([['Moved', 'h1']])
    expect(editor.state.doc.child(0).type.name).toBe('paragraph')
  })

  it('gives a heading copied by a drag no id, also when it lands before the original', () => {
    const editor = editorWithPlugins(paragraph('start'), heading('h1', 'Original'))
    const original = editor.state.doc.child(1)
    editor.view.dispatch(editor.state.tr.insert(0, original))
    editor.view.dispatch(editor.state.tr.insert(editor.state.doc.content.size, original))
    expect(headingsOf(editor)).toEqual([
      ['Original', null],
      ['Original', 'h1'],
      ['Original', null]
    ])
  })

  it('keeps the id on the first of two pasted headings that share one', () => {
    const editor = editorWithPlugins(paragraph('start'))
    editor.commands.insertContentAt(editor.state.doc.content.size, [heading('h1', 'A'), heading('h1', 'B')])
    expect(headingsOf(editor)).toEqual([
      ['A', 'h1'],
      ['B', null]
    ])
  })

  it('leaves a duplicate that was already stored as it is', () => {
    const editor = editorWithPlugins(heading('h1', 'One'), heading('h1', 'Two'))
    editor.commands.insertContentAt(1, { type: 'text', text: 'more ' })
    expect(headingIds(editor.state.doc)).toEqual(['h1', 'h1'])
  })
})

describe('findHeadingPos', () => {
  // The paragraph is 7 long, the first heading 7, so the quoted heading starts at 15
  const page = docOf(paragraph('intro'), heading('h1'), blockquote(heading('h2')))

  it('finds a heading by id and nothing for an unknown id', () => {
    expect(findHeadingPos(page, 'h1')).toBe(7)
    expect(findHeadingPos(page, 'h2')).toBe(15)
    expect(findHeadingPos(page, 'h3')).toBeNull()
  })

  it('ignores an invalid stored id', () => {
    expect(findHeadingPos(docWith('a b'), 'a b')).toBeNull()
  })
})

describe('stripTakenHeadingIds', () => {
  const page = docOf(heading('h1', 'One'), blockquote(heading('h2', 'Two'), heading('h1', 'Three')), paragraph('end'))
  // Cut one inside each end, so the slice is open like a real selection
  const slice = page.slice(1, page.content.size - 1)

  it('strips pasted heading ids the open page already has and keeps the others', () => {
    const result = stripTakenHeadingIds(slice, (id) => id === 'h1')
    expect(headingIds(result)).toEqual([null, 'h2', null])
  })

  it('keeps the text and how open the slice is', () => {
    const result = stripTakenHeadingIds(slice, () => true)
    expect(result.content.textBetween(0, result.content.size, '|')).toBe(slice.content.textBetween(0, slice.content.size, '|'))
    expect([result.openStart, result.openEnd]).toEqual([slice.openStart, slice.openEnd])
  })
})

describe('headingIdPlugin', () => {
  const plugin = headingIdPlugin()
  const transformPasted = plugin.props.transformPasted
  if (!transformPasted) throw new Error('headingIdPlugin has no transformPasted')
  const paste = (slice: Slice, dragging: EditorView['dragging']): Slice =>
    transformPasted.call(plugin, slice, { dragging } as EditorView, false)
  const pasted = docOf(heading('h1'), heading('h2')).slice(0)

  it('strips the ids of pasted headings the open page already has', () => {
    openPage(box('b1', 'h1'))
    expect(headingIds(paste(pasted, null))).toEqual([null, 'h2'])
  })

  it('reads the open page once per paste, however many headings the slice holds', () => {
    const elements = vi.fn(() => [box('b1', 'h1')])
    unregister()
    unregister = registerCanvas({ ref: { kind: 'page', id: 'p1' }, view: () => ({ panX: 0, panY: 0, zoom: 1 }), elements })
    expect(headingIds(paste(pasted, null))).toEqual([null, 'h2'])
    expect(elements).toHaveBeenCalledTimes(1)
  })

  it('leaves a drag from this text box as it is, whether it starts as a move or a copy', () => {
    openPage(box('b1', 'h1', 'h2'))
    expect(paste(pasted, { slice: pasted, move: true })).toBe(pasted)
    expect(paste(pasted, { slice: pasted, move: false })).toBe(pasted)
  })

  describe('flash', () => {
    const flashed = (state: EditorState): { from: number; to: number }[] =>
      (plugin.getState(state)?.find() ?? []).map(({ from, to }) => ({ from, to }))
    const start = EditorState.create({ doc: docOf(paragraph('intro'), heading('h1')), plugins: [plugin] })

    it('marks the heading at the given position until it is ended', () => {
      const on = start.apply(start.tr.setMeta(plugin, 7))
      expect(flashed(on)).toEqual([{ from: 7, to: 14 }])
      expect(flashed(on.apply(on.tr.setMeta(plugin, null)))).toEqual([])
    })

    it('follows the heading when text before it changes', () => {
      const on = start.apply(start.tr.setMeta(plugin, 7))
      expect(flashed(on.apply(on.tr.insertText('more ', 1)))).toEqual([{ from: 12, to: 19 }])
    })

    it('marks nothing at a position without a heading', () => {
      expect(flashed(start.apply(start.tr.setMeta(plugin, 0)))).toEqual([])
    })
  })
})

describe('revealHeading', () => {
  const plugin = headingIdPlugin()
  const flashed = (state: EditorState): string =>
    (plugin.getState(state)?.find() ?? []).map(({ from, to }) => `${from}-${to}`).join(' ') || 'none'

  // Reading the width of the heading is the reflow that lets its CSS animation start again
  class FakeHeadingElement {
    constructor(private readonly log: string[]) {}

    get offsetWidth(): number {
      this.log.push('reflow')
      return 0
    }

    closest(): null {
      return null
    }
  }

  // A mounted stand-in: its view applies each dispatch and logs which heading flashes then
  function revealer(): { editor: Editor; log: string[] } {
    const log: string[] = []
    let state = EditorState.create({ doc: docOf(paragraph('intro'), heading('h1')), plugins: [plugin] })
    const dom = new FakeHeadingElement(log)
    const view = {
      nodeDOM: () => dom,
      dispatch: (tr: Transaction) => {
        state = state.apply(tr)
        log.push(`flash ${flashed(state)}`)
      }
    }
    const editor = {
      isDestroyed: false,
      view,
      get state() {
        return state
      }
    }
    return { editor: editor as unknown as Editor, log }
  }

  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('HTMLElement', FakeHeadingElement)
    vi.stubGlobal('window', {
      setTimeout: (run: () => void, ms: number) => setTimeout(run, ms),
      clearTimeout: (timer: ReturnType<typeof setTimeout>) => clearTimeout(timer)
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('flashes the heading until REVEAL_MS after the last reveal', () => {
    const { editor, log } = revealer()
    expect(revealHeading(editor, 'h1')).toBe(true)
    expect(log.at(-1)).toBe('flash 7-14')
    vi.advanceTimersByTime(REVEAL_MS - 1)
    revealHeading(editor, 'h1')
    vi.advanceTimersByTime(REVEAL_MS - 1)
    expect(log.at(-1)).toBe('flash 7-14')
    vi.advanceTimersByTime(1)
    expect(log.at(-1)).toBe('flash none')
  })

  it('restarts a running flash, so the same heading revealed again flashes again', () => {
    const { editor, log } = revealer()
    revealHeading(editor, 'h1')
    log.splice(0)
    revealHeading(editor, 'h1')
    expect(log).toEqual(['flash none', 'reflow', 'flash 7-14'])
  })

  it('reveals nothing for an unknown heading', () => {
    const { editor, log } = revealer()
    expect(revealHeading(editor, 'h2')).toBe(false)
    expect(log).toEqual([])
  })
})
