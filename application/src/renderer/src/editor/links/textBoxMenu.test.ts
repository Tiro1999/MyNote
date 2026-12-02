import { Editor, type JSONContent } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ContextMenuItem } from '@renderer/ui'
import { buildExtensions } from '../extensions'
import { openTextBoxMenu, textBoxMenuItems, type MenuHit, type TextBoxMenuActions } from './textBoxMenu'

const { openContextMenu, openHyperlinkMenu, requestOpen, copyHeadingLink, copyTextBoxLink } = vi.hoisted(() => ({
  openContextMenu: vi.fn(),
  openHyperlinkMenu: vi.fn(),
  requestOpen: vi.fn(),
  copyHeadingLink: vi.fn(),
  copyTextBoxLink: vi.fn()
}))

vi.mock('@renderer/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@renderer/ui')>()),
  openContextMenu
}))
vi.mock('./HyperlinkMenu', () => ({ openHyperlinkMenu }))
vi.mock('./linkStore', () => ({ useLinkStore: { getState: () => ({ requestOpen }) } }))
vi.mock('./copyLink', () => ({ copyHeadingLink, copyTextBoxLink }))

const extensions = buildExtensions([])
const href = 'mynote://box/b2?page=page:p1'
const place = { page: { kind: 'page' as const, id: 'p1' }, boxId: 'b1' }
const ALL = ['Hyperlink…', 'Open link', 'Remove link', 'Copy heading link', 'Copy text box link']

// Heading "Pumpe – Wartung" is 0..17 (text 1..16); paragraph 17..34: "Siehe " 18..24, link "Pumpe" 24..29, " hier" 29..34
const content: JSONContent = {
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 2, id: 'h1' }, content: [{ type: 'text', text: 'Pumpe – Wartung' }] },
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Siehe ' },
        { type: 'text', text: 'Pumpe', marks: [{ type: 'link', attrs: { href } }] },
        { type: 'text', text: ' hier' }
      ]
    }
  ]
}

const actions: TextBoxMenuActions = {
  hyperlink: vi.fn(),
  openLink: vi.fn(),
  removeLink: vi.fn(),
  copyHeading: vi.fn(),
  copyBox: vi.fn()
}
const hit = (over: Partial<MenuHit> = {}): MenuHit => ({
  editable: true,
  link: false,
  heading: false,
  canCopyHeading: false,
  canCopyBox: true,
  linkable: true,
  ...over
})
const labels = (items: ContextMenuItem[]): string[] => items.map((item) => item.label)

const created: Editor[] = []

interface Mounted {
  editor: Editor
  destroy(): void
}

// A headless editor counts as destroyed and has no posAtCoords, so the menu gets a mounted stand-in
function mounted(pointerAt: number | null, editable = true, doc: JSONContent = content): Mounted {
  const real = new Editor({ extensions, content: doc, editable })
  created.push(real)
  let destroyed = false
  const posAtCoords = (): { pos: number; inside: number } | null => (pointerAt === null ? null : { pos: pointerAt, inside: -1 })
  const view = new Proxy(real.view, { get: (target, key) => (key === 'posAtCoords' ? posAtCoords : Reflect.get(target, key)) })
  const editor = new Proxy(real, {
    get: (target, key) => {
      if (key === 'isDestroyed') return destroyed
      if (key === 'view') return view
      return Reflect.get(target, key, target)
    }
  })
  return { editor, destroy: () => void (destroyed = true) }
}

// A DOM element with a tag name, enough for closest() with a list of tags
class FakeElement {
  constructor(private readonly tag: string) {}

  closest(selectors: string): FakeElement | null {
    return selectors.split(',').some((selector) => selector.trim() === this.tag) ? this : null
  }
}

function rightClick(target: unknown = null): MouseEvent {
  return { defaultPrevented: false, clientX: 50, clientY: 60, target, preventDefault: vi.fn() } as unknown as MouseEvent
}

// The items the last openContextMenu call showed
function shown(): ContextMenuItem[] {
  return openContextMenu.mock.lastCall?.[2] ?? []
}

function select(label: string): void {
  const item = shown().find((entry) => entry.label === label)
  if (!item) throw new Error(`no item ${label}`)
  item.onSelect()
}

beforeAll(() => {
  vi.stubGlobal('Element', FakeElement)
})

afterAll(() => {
  vi.unstubAllGlobals()
})

beforeEach(() => {
  vi.clearAllMocks()
})

afterEach(() => {
  created.splice(0).forEach((editor) => editor.destroy())
})

describe('textBoxMenuItems', () => {
  it('lists Hyperlink… with its shortcut, then the link, heading and box entries that apply', () => {
    const items = textBoxMenuItems(hit({ link: true, heading: true, canCopyHeading: true }), actions, false)
    expect(items.map((item) => [item.label, item.shortcut])).toEqual([
      ['Hyperlink…', 'Ctrl+K'],
      ['Open link', undefined],
      ['Remove link', undefined],
      ['Copy heading link', undefined],
      ['Copy text box link', undefined]
    ])
    expect(labels(textBoxMenuItems(hit(), actions, true))).toEqual(['Hyperlink…', 'Copy text box link'])
    expect(textBoxMenuItems(hit(), actions, true)[0].shortcut).toBe('⌘K')
  })

  it('offers no heading copy in a read-only box without an id', () => {
    expect(labels(textBoxMenuItems(hit({ heading: true, canCopyHeading: false }), actions, false))).not.toContain(
      'Copy heading link'
    )
  })

  it('offers neither Hyperlink… nor Remove link in a read-only box', () => {
    const items = textBoxMenuItems(hit({ editable: false, link: true, heading: true, canCopyHeading: true }), actions, false)
    expect(labels(items)).toEqual(['Open link', 'Copy heading link', 'Copy text box link'])
  })

  it('offers no Hyperlink… where no link fits', () => {
    expect(labels(textBoxMenuItems(hit({ linkable: false, link: true }), actions, false))).toEqual([
      'Open link',
      'Remove link',
      'Copy text box link'
    ])
  })

  it('offers no text box link for a box without a valid id', () => {
    expect(labels(textBoxMenuItems(hit({ canCopyBox: false }), actions, false))).toEqual(['Hyperlink…'])
  })

  it('runs the action of each entry', () => {
    const items = textBoxMenuItems(hit({ link: true, heading: true, canCopyHeading: true }), actions, false)
    items.forEach((item) => item.onSelect())
    Object.values(actions).forEach((action) => expect(action).toHaveBeenCalledTimes(1))
  })
})

describe('openTextBoxMenu', () => {
  it('ignores a contextmenu event the table already handled', () => {
    openTextBoxMenu({ defaultPrevented: true } as MouseEvent, mounted(3).editor, place)
    expect(openContextMenu).not.toHaveBeenCalled()
  })

  it('ignores a destroyed editor', () => {
    const { editor, destroy } = mounted(3)
    destroy()
    const event = rightClick()
    openTextBoxMenu(event, editor, place)
    expect(event.preventDefault).not.toHaveBeenCalled()
    expect(openContextMenu).not.toHaveBeenCalled()
  })

  it('takes the event, puts the caret at the pointer and opens the menu there', () => {
    const { editor } = mounted(5)
    const event = rightClick()
    openTextBoxMenu(event, editor, place)
    expect(event.preventDefault).toHaveBeenCalled()
    expect(editor.state.selection.from).toBe(5)
    expect(editor.state.selection.empty).toBe(true)
    expect(openContextMenu).toHaveBeenCalledWith(50, 60, expect.any(Array))
    expect(labels(shown())).toEqual(['Hyperlink…', 'Copy heading link', 'Copy text box link'])
  })

  it('keeps a selected block the pointer is on, also on its lower half', () => {
    const doc: JSONContent = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Text' }] }, { type: 'horizontalRule' }, { type: 'paragraph', content: [{ type: 'text', text: 'After' }] }]
    }
    // posAtCoords gives the position after a leaf block for a point on its lower half
    const { editor } = mounted(7, true, doc)
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 6)))
    openTextBoxMenu(rightClick(), editor, place)
    expect([editor.state.selection.from, editor.state.selection.to]).toEqual([6, 7])
  })

  it('selects a block without text the way a click would', () => {
    const doc: JSONContent = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Text' }] }, { type: 'horizontalRule' }] }
    const { editor } = mounted(6, true, doc)
    openTextBoxMenu(rightClick(), editor, place)
    expect([editor.state.selection.from, editor.state.selection.to]).toEqual([6, 7])
  })

  it('keeps a selection the pointer is inside', () => {
    const { editor } = mounted(26)
    editor.commands.setTextSelection({ from: 25, to: 28 })
    openTextBoxMenu(rightClick(), editor, place)
    expect([editor.state.selection.from, editor.state.selection.to]).toEqual([25, 28])
    expect(labels(shown())).toEqual(['Hyperlink…', 'Open link', 'Remove link', 'Copy text box link'])
  })

  it('moves a selection over more than one block to the pointer, so the entries fit what lies there', () => {
    const { editor } = mounted(26)
    editor.commands.setTextSelection({ from: 3, to: 30 })
    openTextBoxMenu(rightClick(), editor, place)
    expect([editor.state.selection.from, editor.state.selection.to]).toEqual([26, 26])
    expect(labels(shown())).toEqual(['Hyperlink…', 'Open link', 'Remove link', 'Copy text box link'])
  })

  it.each(['input', 'textarea', 'select', 'button'])('opens no menu and leaves the selection on a right-click in a form control: %s', (tag) => {
    const { editor } = mounted(5)
    editor.commands.setTextSelection(30)
    const event = rightClick(new FakeElement(tag))
    openTextBoxMenu(event, editor, place)
    expect(editor.state.selection.from).toBe(30)
    expect(event.preventDefault).not.toHaveBeenCalled()
    expect(openContextMenu).not.toHaveBeenCalled()
  })

  it('moves the caret on a right-click on another element', () => {
    const { editor } = mounted(5)
    editor.commands.setTextSelection(30)
    openTextBoxMenu(rightClick(new FakeElement('p')), editor, place)
    expect(editor.state.selection.from).toBe(5)
  })

  it('keeps the selection when the pointer is outside the text', () => {
    const { editor } = mounted(null)
    editor.commands.setTextSelection(30)
    openTextBoxMenu(rightClick(), editor, place)
    expect(editor.state.selection.from).toBe(30)
  })

  it('counts a link the way the toolbar does: not at a caret right before it', () => {
    openTextBoxMenu(rightClick(), mounted(24).editor, place)
    expect(labels(shown())).not.toContain('Open link')
    openTextBoxMenu(rightClick(), mounted(26).editor, place)
    expect(labels(shown())).toContain('Open link')
  })

  it('opens the link under the caret', () => {
    openTextBoxMenu(rightClick(), mounted(26).editor, place)
    select('Open link')
    expect(requestOpen).toHaveBeenCalledWith(href)
  })

  it('removes the whole link and keeps its text', () => {
    const { editor } = mounted(26)
    openTextBoxMenu(rightClick(), editor, place)
    select('Remove link')
    expect(editor.state.doc.textContent).toBe('Pumpe – WartungSiehe Pumpe hier')
    expect(editor.state.doc.rangeHasMark(18, 34, editor.schema.marks.link)).toBe(false)
  })

  it('removes no link when the caret left it while the menu was open', () => {
    const { editor } = mounted(26)
    openTextBoxMenu(rightClick(), editor, place)
    editor.commands.setTextSelection(24)
    select('Remove link')
    expect(editor.state.doc.rangeHasMark(24, 29, editor.schema.marks.link)).toBe(true)
  })

  it('opens the hyperlink menu', () => {
    const { editor } = mounted(26)
    openTextBoxMenu(rightClick(), editor, place)
    select('Hyperlink…')
    expect(openHyperlinkMenu).toHaveBeenCalledWith(editor)
  })

  it('copies the link of the heading under the caret and of the text box', () => {
    const { editor } = mounted(5)
    openTextBoxMenu(rightClick(), editor, place)
    select('Copy heading link')
    expect(copyHeadingLink).toHaveBeenCalledWith(editor, 0, place)
    select('Copy text box link')
    expect(copyTextBoxLink).toHaveBeenCalledWith(editor, place)
  })

  it('offers no text box link when the box id is not valid', () => {
    openTextBoxMenu(rightClick(), mounted(5).editor, { ...place, boxId: 'b.1' })
    expect(labels(shown())).not.toContain('Copy text box link')
  })

  it('offers a read-only box only what leaves it unchanged', () => {
    openTextBoxMenu(rightClick(), mounted(26, false).editor, place)
    expect(labels(shown())).toEqual(['Open link', 'Copy text box link'])
    openTextBoxMenu(rightClick(), mounted(5, false).editor, place)
    expect(labels(shown())).toEqual(['Copy heading link', 'Copy text box link'])
  })

  it('offers no heading copy in a read-only box whose heading has no id', () => {
    const doc: JSONContent = { type: 'doc', content: [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Pumpe' }] }] }
    openTextBoxMenu(rightClick(), mounted(3, false, doc).editor, place)
    expect(labels(shown())).toEqual(['Copy text box link'])
  })

  it('offers no Hyperlink… in a code block', () => {
    const doc: JSONContent = { type: 'doc', content: [{ type: 'codeBlock', content: [{ type: 'text', text: 'code' }] }] }
    openTextBoxMenu(rightClick(), mounted(2, true, doc).editor, place)
    expect(labels(shown())).toEqual(['Copy text box link'])
  })

  it('opens no empty menu', () => {
    const doc: JSONContent = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Text' }] }] }
    openTextBoxMenu(rightClick(), mounted(2, false, doc).editor, { ...place, boxId: 'b.1' })
    expect(openContextMenu).not.toHaveBeenCalled()
  })

  it('does nothing when the editor was destroyed while the menu was open', () => {
    const linkedHeading: JSONContent = {
      type: 'doc',
      content: [{ type: 'heading', attrs: { level: 2, id: 'h1' }, content: [{ type: 'text', text: 'Pumpe', marks: [{ type: 'link', attrs: { href } }] }] }]
    }
    const { editor, destroy } = mounted(3, true, linkedHeading)
    openTextBoxMenu(rightClick(), editor, place)
    expect(labels(shown())).toEqual(ALL)
    const before = editor.state.doc
    destroy()
    ALL.forEach((label) => select(label))
    expect(openHyperlinkMenu).not.toHaveBeenCalled()
    expect(requestOpen).not.toHaveBeenCalled()
    expect(copyHeadingLink).not.toHaveBeenCalled()
    expect(copyTextBoxLink).not.toHaveBeenCalled()
    expect(editor.state.doc).toBe(before)
  })
})
