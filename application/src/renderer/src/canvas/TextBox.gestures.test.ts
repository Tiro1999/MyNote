import type { ReactElement, ReactNode } from 'react'
import { Children, isValidElement } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Reveal } from './arrival'
import TextBox from './TextBox'
import type { TextBoxElement, TextBoxPatch } from './model'
import { hooks } from './hooks.testing'

interface Drag {
  onMove(dx: number, dy: number): void
  onEnd?(): void
  start: ReturnType<typeof vi.fn>
  origin: { x: number; y: number } | null
}

// A stand-in editor that keeps its event listeners, so a test can emit focus and blur
const { drags, editorState, noteEditor, openTextBoxMenu, revealHeading } = vi.hoisted(() => {
  const listeners: { event: string; listener: () => void }[] = []
  return {
    drags: [] as Drag[],
    editorState: { created: true },
    openTextBoxMenu: vi.fn(),
    revealHeading: vi.fn(() => true),
    noteEditor: {
      listeners,
      on: (event: string, listener: () => void) => void listeners.push({ event, listener }),
      off: (event: string, listener: () => void) => {
        const at = listeners.findIndex((entry) => entry.event === event && entry.listener === listener)
        if (at >= 0) listeners.splice(at, 1)
      },
      emit: (event: string) => listeners.filter((entry) => entry.event === event).forEach((entry) => entry.listener())
    }
  }
})

vi.mock('react', async (importOriginal) => {
  const { hooks: shim } = await import('./hooks.testing')
  return {
    ...(await importOriginal<typeof import('react')>()),
    useRef: (value: unknown) => shim.useRef(value),
    useState: (value: unknown) => shim.useState(value),
    useEffect: (effect: Parameters<typeof shim.useEffect>[0], deps?: unknown[]) => shim.useEffect(effect, deps)
  }
})

vi.mock('@renderer/editor', () => ({
  Toolbar: () => null,
  // Like the real hook, null until the editor is created
  useNoteEditor: () => (editorState.created ? noteEditor : null),
  openTextBoxMenu,
  revealHeading
}))
vi.mock('@tiptap/react', () => ({ EditorContent: () => null }))

// Like usePointerDrag: the deltas count from the event the drag was started with
vi.mock('@renderer/ui', () => ({
  usePointerDrag: (onMove: Drag['onMove'], onEnd?: Drag['onEnd']) => {
    const drag: Drag = {
      onMove,
      onEnd,
      origin: null,
      start: vi.fn((e: { clientX: number; clientY: number }) => {
        drag.origin = { x: e.clientX, y: e.clientY }
      })
    }
    drags.push(drag)
    return drag.start
  }
}))

type Props = Parameters<typeof TextBox>[0]
type Handlers = Record<string, ((e: unknown) => void) | undefined>

const element: TextBoxElement = {
  id: 'b1',
  type: 'textbox',
  x: 40,
  y: 60,
  width: 320,
  height: 200,
  zIndex: 3,
  content: { type: 'doc', content: [] }
}

const callbacks = { onFocus: vi.fn(), onBlur: vi.fn(), onUpdate: vi.fn(), onCommit: vi.fn(), onDelete: vi.fn() }
const page = { kind: 'page' as const, id: 'p1' }

function pointer(clientX: number, clientY: number, overrides: Record<string, unknown> = {}) {
  return { button: 0, buttons: 1, clientX, clientY, stopPropagation: vi.fn(), ...overrides }
}

function findHandlers(node: ReactNode, className: string): Handlers | null {
  if (!isValidElement(node)) return null
  const props = (node as ReactElement<Handlers & { className?: string; children?: ReactNode }>).props
  if (typeof props.className === 'string' && props.className.includes(className)) return props
  for (const child of Children.toArray(props.children)) {
    const found = findHandlers(child, className)
    if (found) return found
  }
  return null
}

// Renders the box once and returns what a pointer can reach on it
function mount(overrides: Partial<Props> = {}) {
  drags.length = 0
  const inner = (TextBox as unknown as { type: (props: Props) => ReactElement }).type
  const props = { element, features: [], zoom: 1, focused: false, page, reveal: null, ...callbacks, ...overrides }
  const tree = hooks.render(inner, props)
  const box = (tree.props as Handlers)
  const [boxDrag, cornerDrag] = drags.slice(-2)
  const frame = (findHandlers(tree, 'rounded-sm') as { className?: string } | null)?.className ?? ''
  return { box, corner: findHandlers(tree, 'cursor-se-resize') as Handlers, boxDrag, cornerDrag, frame }
}

// The pointer goes to (x, y); the drag reports the way from where it started
function dragTo(drag: Drag, x: number, y: number): void {
  if (!drag.origin) throw new Error('the drag has not started')
  drag.onMove(x - drag.origin.x, y - drag.origin.y)
}

beforeEach(() => {
  hooks.reset()
  editorState.created = true
  noteEditor.listeners.length = 0
  vi.clearAllMocks()
})

describe('a press on an unfocused box', () => {
  it('stays a click while the pointer stays within 3 px', () => {
    const { box, boxDrag } = mount()
    box.onPointerDown?.(pointer(100, 100))
    box.onPointerMove?.(pointer(102, 101))
    box.onPointerUp?.(pointer(102, 101))
    box.onPointerMove?.(pointer(130, 130, { buttons: 0 }))
    expect(boxDrag.start).not.toHaveBeenCalled()
    expect(callbacks.onUpdate).not.toHaveBeenCalled()
  })

  it('keeps the press from reaching the canvas, which would pan on Alt', () => {
    const { box } = mount()
    const down = pointer(100, 100, { altKey: true })
    box.onPointerDown?.(down)
    expect(down.stopPropagation).toHaveBeenCalled()
  })

  it('starts the drag at the first move 3 px away, and the box stays under the pointer', () => {
    const { box, boxDrag } = mount()
    box.onPointerDown?.(pointer(100, 100))
    box.onPointerMove?.(pointer(103, 100))
    expect(boxDrag.start).toHaveBeenCalledTimes(1)
    expect(callbacks.onUpdate).not.toHaveBeenCalled()
    dragTo(boxDrag, 110, 100)
    expect(callbacks.onUpdate).toHaveBeenLastCalledWith('b1', { x: 50, y: 60 })
    dragTo(boxDrag, 130, 140)
    expect(callbacks.onUpdate).toHaveBeenLastCalledWith('b1', { x: 70, y: 100 })
  })

  it('counts a fast flick from the press, not from the move that crossed the threshold', () => {
    const { box, boxDrag } = mount()
    box.onPointerDown?.(pointer(100, 100))
    box.onPointerMove?.(pointer(160, 100))
    dragTo(boxDrag, 160, 100)
    expect(callbacks.onUpdate).toHaveBeenLastCalledWith('b1', { x: 100, y: 60 })
  })

  it('follows a drag up and to the left', () => {
    const { box, boxDrag } = mount()
    box.onPointerDown?.(pointer(100, 100))
    box.onPointerMove?.(pointer(96, 99))
    dragTo(boxDrag, 70, 80)
    expect(callbacks.onUpdate).toHaveBeenLastCalledWith('b1', { x: 10, y: 40 })
  })

  it('divides the whole way from the press by the zoom', () => {
    const { box, boxDrag } = mount({ zoom: 2 })
    box.onPointerDown?.(pointer(100, 100))
    box.onPointerMove?.(pointer(108, 100))
    dragTo(boxDrag, 120, 110)
    expect(callbacks.onUpdate).toHaveBeenLastCalledWith('b1', { x: 50, y: 65 })
  })

  it('saves nothing while moving and commits the last position once on release', () => {
    const { box, boxDrag } = mount()
    box.onPointerDown?.(pointer(100, 100))
    box.onPointerMove?.(pointer(104, 100))
    dragTo(boxDrag, 110, 100)
    dragTo(boxDrag, 120, 130)
    expect(callbacks.onCommit).not.toHaveBeenCalled()
    boxDrag.onEnd?.()
    expect(callbacks.onCommit.mock.calls).toEqual([['b1', { x: 60, y: 90 }]])
  })

  it('starts one drag only, however many moves follow', () => {
    const { box, boxDrag } = mount()
    box.onPointerDown?.(pointer(100, 100))
    box.onPointerMove?.(pointer(105, 100))
    box.onPointerMove?.(pointer(120, 100))
    box.onPointerMove?.(pointer(140, 100))
    expect(boxDrag.start).toHaveBeenCalledTimes(1)
  })

  it('is dropped when the button was released outside the box', () => {
    const { box, boxDrag } = mount()
    box.onPointerDown?.(pointer(100, 100))
    box.onPointerMove?.(pointer(150, 150, { buttons: 0 }))
    box.onPointerMove?.(pointer(160, 160))
    expect(boxDrag.start).not.toHaveBeenCalled()
  })

  it('is ignored for a secondary button', () => {
    const { box, boxDrag } = mount()
    const down = pointer(100, 100, { button: 2 })
    box.onPointerDown?.(down)
    box.onPointerMove?.(pointer(160, 100))
    expect(down.stopPropagation).not.toHaveBeenCalled()
    expect(boxDrag.start).not.toHaveBeenCalled()
  })
})

describe('a press on a focused box', () => {
  it('neither drags nor stops the press, so the text can be selected', () => {
    const { box, boxDrag } = mount({ focused: true })
    const down = pointer(100, 100)
    box.onPointerDown?.(down)
    box.onPointerMove?.(pointer(160, 100))
    expect(down.stopPropagation).not.toHaveBeenCalled()
    expect(boxDrag.start).not.toHaveBeenCalled()
  })
})

describe('the resize handle', () => {
  it('starts the drag at the press, so the corner stays under the pointer', () => {
    const { corner, cornerDrag } = mount({ zoom: 2 })
    const down = pointer(300, 250)
    corner.onPointerDown?.(down)
    expect(down.stopPropagation).toHaveBeenCalled()
    expect(cornerDrag.start).toHaveBeenCalledTimes(1)
    dragTo(cornerDrag, 340, 270)
    expect(callbacks.onUpdate).toHaveBeenLastCalledWith('b1', { width: 340, height: 210 })
  })

  it('commits once on release', () => {
    const { corner, cornerDrag } = mount()
    corner.onPointerDown?.(pointer(300, 250))
    dragTo(cornerDrag, 310, 260)
    cornerDrag.onEnd?.()
    const patch: TextBoxPatch = { width: 330, height: 210 }
    expect(callbacks.onCommit.mock.calls).toEqual([['b1', patch]])
  })

  it('ignores a secondary button', () => {
    const { corner, cornerDrag } = mount()
    corner.onPointerDown?.(pointer(300, 250, { button: 2 }))
    expect(cornerDrag.start).not.toHaveBeenCalled()
  })
})

describe('a right-click on the box', () => {
  const inBox = { nodeName: 'P' }
  // The box element holds inBox only; a portal drawn over the editor sits elsewhere in the DOM
  const contextMenu = (defaultPrevented: boolean, target: unknown = inBox) => ({
    defaultPrevented,
    target,
    currentTarget: { contains: (node: unknown) => node === inBox },
    nativeEvent: { type: 'contextmenu' }
  })

  it('focuses the box and opens the text box menu with its page and id', () => {
    const { box } = mount()
    const event = contextMenu(false)
    box.onContextMenu?.(event)
    expect(callbacks.onFocus).toHaveBeenCalledWith('b1')
    expect(openTextBoxMenu).toHaveBeenCalledWith(event.nativeEvent, noteEditor, { page, boxId: 'b1' })
  })

  it('focuses the box but leaves the menu to the table, which already took the right-click', () => {
    const { box } = mount()
    box.onContextMenu?.(contextMenu(true))
    expect(callbacks.onFocus).toHaveBeenCalledWith('b1')
    expect(openTextBoxMenu).not.toHaveBeenCalled()
  })

  it('ignores a right-click on a portal drawn over the editor, like the slash menu', () => {
    const { box } = mount()
    box.onContextMenu?.(contextMenu(false, { nodeName: 'DIV' }))
    expect(callbacks.onFocus).not.toHaveBeenCalled()
    expect(openTextBoxMenu).not.toHaveBeenCalled()
  })

  it('opens no menu while no page is open', () => {
    const { box } = mount({ page: null })
    box.onContextMenu?.(contextMenu(false))
    expect(openTextBoxMenu).not.toHaveBeenCalled()
  })
})

// The hyperlink menu takes the focus and gives it back to the editor on Escape, OK or Remove
describe('the editor focus', () => {
  it('focuses the box again when its editor gets the focus', () => {
    mount()
    noteEditor.emit('focus')
    expect(callbacks.onFocus).toHaveBeenCalledWith('b1')
  })

  it('leaves the focus of a press to its click, so the toolbar does not shift the text under the pointer', () => {
    const { box } = mount()
    box.onPointerDown?.(pointer(100, 100))
    noteEditor.emit('focus')
    expect(callbacks.onFocus).not.toHaveBeenCalled()
    noteEditor.emit('blur')
    noteEditor.emit('focus')
    expect(callbacks.onFocus).toHaveBeenCalledWith('b1')
  })

  it('leaves the focus of a right-click to its context menu', () => {
    const { box } = mount()
    box.onPointerDown?.(pointer(100, 100, { button: 2 }))
    noteEditor.emit('focus')
    expect(callbacks.onFocus).not.toHaveBeenCalled()
  })

  it('subscribes once, however often the box renders', () => {
    mount()
    mount()
    expect(noteEditor.listeners.map((entry) => entry.event).sort()).toEqual(['blur', 'focus'])
  })

  it('stops listening when the box unmounts', () => {
    mount()
    hooks.unmount()
    expect(noteEditor.listeners).toEqual([])
  })
})

describe('a link target in the box', () => {
  const headingLink: Reveal = { headingId: 'h1', seq: 1 }

  it('reveals the heading of a heading link once, and leaves the frame alone', () => {
    mount({ reveal: headingLink })
    const { frame } = mount({ reveal: headingLink })
    expect(revealHeading.mock.calls).toEqual([[noteEditor, 'h1']])
    expect(frame).not.toContain('ring-amber-400')
  })

  it('highlights the frame when the heading is no longer in the box', () => {
    revealHeading.mockReturnValueOnce(false)
    mount({ reveal: headingLink })
    expect(mount({ reveal: headingLink }).frame).toContain('ring-2 ring-amber-400')
  })

  it('reveals again for the next link to the same box', () => {
    mount({ reveal: headingLink })
    mount({ reveal: { headingId: 'h1', seq: 2 } })
    expect(revealHeading).toHaveBeenCalledTimes(2)
  })

  it('highlights the frame of a text box link without looking for a heading', () => {
    expect(mount({ reveal: { headingId: null, seq: 1 } }).frame).toContain('ring-2 ring-amber-400')
    expect(revealHeading).not.toHaveBeenCalled()
  })

  it('waits for the editor and reveals the heading once it is created', () => {
    editorState.created = false
    mount({ reveal: headingLink })
    expect(revealHeading).not.toHaveBeenCalled()
    editorState.created = true
    mount({ reveal: headingLink })
    expect(revealHeading.mock.calls).toEqual([[noteEditor, 'h1']])
  })
})
