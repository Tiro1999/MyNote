import { Editor, getSchema } from '@tiptap/core'
import { EditorState } from '@tiptap/pm/state'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useNavigationStore } from '@renderer/navigation'
import { buildExtensions } from '../extensions'
import type { MenuStart } from './hyperlinkForm'
import {
  closeHyperlinkMenu,
  HyperlinkMenu,
  HyperlinkMenuHost,
  openHyperlinkMenu,
  submitHyperlink,
  useHyperlinkMenuStore
} from './HyperlinkMenu'

const copied = { link: 'mynote://heading/h1?page=page:p1&box=b1', text: 'Pumpe – Wartung' }
const boxLink = 'mynote://box/b1?page=page:p1'
const schema = getSchema(buildExtensions([]))

interface FakeEditor {
  editor: Editor
  calls: string[]
  focus: ReturnType<typeof vi.fn>
  emit(event: string): void
  listeners(): number
}

function fakeEditor(over: { isDestroyed?: boolean; isEditable?: boolean } = {}): FakeEditor {
  const calls: string[] = []
  const handlers: (() => void)[] = []
  const focus = vi.fn()
  const record = (name: string) => (...args: unknown[]) => {
    calls.push([name, ...args.map((arg) => JSON.stringify(arg))].join(' '))
    return chain
  }
  const chain: Record<string, unknown> = {
    focus: record('focus'),
    extendMarkRange: record('extendMarkRange'),
    setLink: record('setLink'),
    unsetLink: record('unsetLink'),
    insertContent: record('insertContent'),
    unsetMark: record('unsetMark'),
    run: () => {
      calls.push('run')
      return true
    }
  }
  const doc = schema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph' }] })
  const editor = {
    isDestroyed: false,
    isEditable: true,
    ...over,
    state: EditorState.create({ doc }),
    view: { coordsAtPos: () => ({ left: 120, right: 120, top: 40, bottom: 58 }) },
    chain: () => chain,
    can: () => ({ setMark: () => true }),
    commands: { focus },
    on: (event: string, handler: () => void) => {
      if (event === 'destroy') handlers.push(handler)
    },
    off: (event: string, handler: () => void) => {
      const index = handlers.indexOf(handler)
      if (event === 'destroy' && index >= 0) handlers.splice(index, 1)
    }
  } as unknown as Editor
  return {
    editor,
    calls,
    focus,
    emit: (event) => {
      if (event === 'destroy') [...handlers].forEach((handler) => handler())
    },
    listeners: () => handlers.length
  }
}

const created: Editor[] = []

// A mounted stand-in (headless counts as destroyed) with the caret in a code block
function codeBlockEditor(): Editor {
  const real = new Editor({
    extensions: buildExtensions([]),
    content: { type: 'doc', content: [{ type: 'codeBlock', content: [{ type: 'text', text: 'code' }] }] }
  })
  created.push(real)
  real.commands.setTextSelection(2)
  const coordsAtPos = (): object => ({ left: 0, right: 0, top: 0, bottom: 0 })
  const view = new Proxy(real.view, { get: (target, key) => (key === 'coordsAtPos' ? coordsAtPos : Reflect.get(target, key)) })
  return new Proxy(real, {
    get: (target, key) => {
      if (key === 'isDestroyed') return false
      if (key === 'view') return view
      return Reflect.get(target, key, target)
    }
  })
}

function render(start: MenuStart): string {
  return renderToString(createElement(HyperlinkMenu, { editor: fakeEditor().editor, start, onClose: vi.fn() }))
}

afterEach(() => {
  useHyperlinkMenuStore.setState({ menu: null })
  useNavigationStore.setState({ copied: null })
  created.splice(0).forEach((editor) => editor.destroy())
})

describe('HyperlinkMenu', () => {
  it('shows both tabs, the label and the target, and Remove only while editing', () => {
    const html = render({ tab: 'internal', label: 'Pumpe', target: boxLink, editing: true })
    expect(html).toMatch(/aria-selected="false"[^>]*>Web</)
    expect(html).toMatch(/aria-selected="true"[^>]*>Internal</)
    expect(html).toContain('>Label<')
    expect(html).toContain('>Target<')
    expect(html).toContain('value="Pumpe"')
    expect(html).toContain(`value="${boxLink}"`)
    expect(html).toContain('placeholder="mynote://…"')
    expect(html).toContain('↳ Text box')
    expect(html).toContain('>Remove<')
    expect(html).toContain('>OK<')
    expect(render({ tab: 'internal', label: 'Pumpe', target: boxLink, editing: false })).not.toContain('Remove')
    expect(html).not.toContain('File')
  })

  it('starts the Web tab with its placeholder, no hint and no error', () => {
    const html = render({ tab: 'web', label: 'hier', target: '', editing: false })
    expect(html).toMatch(/aria-selected="true"[^>]*>Web</)
    expect(html).toContain('placeholder="https://…"')
    expect(html).not.toContain('↳')
    expect(html).not.toContain('role="alert"')
  })

  it('renders nothing while no menu is open', () => {
    expect(renderToString(createElement(HyperlinkMenuHost))).toBe('')
  })
})

describe('openHyperlinkMenu', () => {
  it('opens 4 px below the caret, prefilled with a copied link', () => {
    useNavigationStore.setState({ copied })
    const { editor } = fakeEditor()
    openHyperlinkMenu(editor)
    const menu = useHyperlinkMenuStore.getState().menu
    expect(menu).toMatchObject({ editor, x: 120, y: 62 })
    expect(menu?.start).toEqual({ tab: 'internal', label: copied.text, target: copied.link, editing: false })
  })

  it('does not open on a read-only or destroyed editor', () => {
    openHyperlinkMenu(fakeEditor({ isEditable: false }).editor)
    openHyperlinkMenu(fakeEditor({ isDestroyed: true }).editor)
    expect(useHyperlinkMenuStore.getState().menu).toBeNull()
  })

  it('does not open where no link fits, e.g. in a code block', () => {
    const editor = codeBlockEditor()
    openHyperlinkMenu(editor)
    expect(useHyperlinkMenuStore.getState().menu).toBeNull()
  })

  it('closes without a focus call when its editor is destroyed', () => {
    const fake = fakeEditor()
    openHyperlinkMenu(fake.editor)
    fake.emit('destroy')
    expect(useHyperlinkMenuStore.getState().menu).toBeNull()
    expect(fake.focus).not.toHaveBeenCalled()
    expect(fake.listeners()).toBe(0)
  })

  it('gives the focus back to the editor on close and stops listening to it', () => {
    const fake = fakeEditor()
    openHyperlinkMenu(fake.editor)
    closeHyperlinkMenu()
    expect(useHyperlinkMenuStore.getState().menu).toBeNull()
    expect(fake.focus).toHaveBeenCalledOnce()
    expect(fake.listeners()).toBe(0)
  })

  it('moves to another editor without listening to the first one', () => {
    const first = fakeEditor()
    const second = fakeEditor()
    openHyperlinkMenu(first.editor)
    openHyperlinkMenu(second.editor)
    expect(first.listeners()).toBe(0)
    expect(second.listeners()).toBe(1)
    expect(useHyperlinkMenuStore.getState().menu?.editor).toBe(second.editor)
  })
})

describe('submitHyperlink', () => {
  it('changes nothing on an editor the back gesture destroyed meanwhile', () => {
    useNavigationStore.setState({ copied })
    const { editor, calls } = fakeEditor({ isDestroyed: true })
    const start: MenuStart = { tab: 'internal', label: 'x', target: copied.link, editing: true }
    expect(submitHyperlink(editor, { tab: 'internal', label: 'x', target: copied.link }, start)).toBe('done')
    expect(submitHyperlink(editor, { tab: 'internal', label: 'x', target: '' }, start)).toBe('done')
    expect(calls).toEqual([])
    expect(useNavigationStore.getState().copied).toEqual(copied)
  })

  it('takes the copied link once it is set on the Internal tab', () => {
    useNavigationStore.setState({ copied })
    const { editor, calls } = fakeEditor()
    const start: MenuStart = { tab: 'internal', label: copied.text, target: copied.link, editing: false }
    expect(submitHyperlink(editor, { tab: 'internal', label: copied.text, target: ` ${copied.link} ` }, start)).toBe('done')
    expect(calls).toContain('run')
    expect(useNavigationStore.getState().copied).toBeNull()
  })

  it('changes nothing and keeps the copied link where no link fits', () => {
    useNavigationStore.setState({ copied })
    const editor = codeBlockEditor()
    const before = editor.state.doc
    const start: MenuStart = { tab: 'internal', label: copied.text, target: copied.link, editing: false }
    expect(submitHyperlink(editor, { tab: 'internal', label: copied.text, target: copied.link }, start)).toBe('done')
    expect(editor.state.doc).toBe(before)
    expect(useNavigationStore.getState().copied).toEqual(copied)
  })

  it('keeps the copied link after another link or an error', () => {
    useNavigationStore.setState({ copied })
    const { editor } = fakeEditor()
    const start: MenuStart = { tab: 'internal', label: 'x', target: '', editing: false }
    expect(submitHyperlink(editor, { tab: 'internal', label: 'x', target: boxLink }, start)).toBe('done')
    expect(submitHyperlink(editor, { tab: 'internal', label: '', target: copied.link }, start)).toBe('label-missing')
    expect(useNavigationStore.getState().copied).toEqual(copied)
  })
})
