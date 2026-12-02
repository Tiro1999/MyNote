import type { ReactNode } from 'react'
import { Children, isValidElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Arrival, OpenCanvas } from '@renderer/navigation'
import type { ContentRef } from '@renderer/notebook'
import type { Reveal } from './arrival'
import CanvasView from './CanvasView'
import { hooks } from './hooks.testing'
import type { PageContent, TextBoxElement } from './model'
import TextBox from './TextBox'

// The canvas as the navigation store sees it: settle clears the arrival it names, like the real store
const { store, nav, controls, registerCanvas, unregister, notify } = vi.hoisted(() => {
  const nav = {
    arrival: null as Arrival | null,
    settle: vi.fn((seq: number) => {
      if (nav.arrival?.seq === seq) nav.arrival = null
    })
  }
  const unregister = vi.fn()
  return {
    nav,
    unregister,
    registerCanvas: vi.fn<(canvas: OpenCanvas) => () => void>(() => unregister),
    notify: vi.fn(),
    store: {
      ref: null as ContentRef | null,
      content: null as PageContent | null,
      error: null as string | null,
      addElement: () => {},
      updateElement: () => {},
      commitElement: () => {},
      deleteElement: () => {}
    },
    controls: {
      ref: { current: null },
      viewport: { panX: 40, panY: 40, zoom: 1 },
      size: { width: 800, height: 600 },
      panHandlers: { onPointerDown: () => {}, onMouseDown: () => {} },
      step: vi.fn(),
      reset: vi.fn(),
      navigateTo: vi.fn(),
      show: vi.fn()
    }
  }
})

vi.mock('react', async (importOriginal) => {
  const { hooks: shim } = await import('./hooks.testing')
  return {
    ...(await importOriginal<typeof import('react')>()),
    useRef: (value: unknown) => shim.useRef(value),
    useState: (value: unknown) => shim.useState(value),
    useEffect: (effect: Parameters<typeof shim.useEffect>[0], deps?: unknown[]) => shim.useEffect(effect, deps),
    useCallback: (callback: unknown, deps: unknown[]) => shim.useCallback(callback, deps),
    useMemo: (create: () => unknown, deps: unknown[]) => shim.useMemo(create, deps)
  }
})

vi.mock('./contentStore', () => ({
  useContentStore: Object.assign((selector: (state: typeof store) => unknown) => selector(store), {
    getState: () => store
  })
}))

vi.mock('./useViewport', () => ({ useViewport: () => controls }))
vi.mock('./TextBox', () => ({ default: () => null }))
vi.mock('@renderer/editor', () => ({ REVEAL_MS: 1500 }))
vi.mock('@renderer/ui', () => ({ notify, usePointerDrag: () => () => {} }))

vi.mock('@renderer/navigation', () => ({
  registerCanvas,
  useNavigationStore: (selector: (state: typeof nav) => unknown) => selector(nav)
}))

interface BoxProps {
  element: TextBoxElement
  reveal: Reveal | null
}

const p1: ContentRef = { kind: 'page', id: 'p1' }

function box(id: string, x = 0, y = 0): TextBoxElement {
  return { id, type: 'textbox', x, y, width: 320, height: 200, zIndex: 1, content: { type: 'doc', content: [] } }
}

function boxProps(node: ReactNode): BoxProps[] {
  if (!isValidElement(node)) return []
  const own = node.type === TextBox ? [node.props as BoxProps] : []
  return [...own, ...Children.toArray((node.props as { children?: ReactNode }).children).flatMap(boxProps)]
}

// Renders the canvas once, effects included, and returns the props of the text boxes it draws
function render(): BoxProps[] {
  return boxProps(hooks.render(CanvasView, { features: [] }))
}

const revealOf = (boxes: BoxProps[], id: string): BoxProps['reveal'] | undefined =>
  boxes.find((props) => props.element.id === id)?.reveal

beforeEach(() => {
  hooks.reset()
  vi.clearAllMocks()
  store.ref = p1
  store.content = { pageId: 'p1', elements: [box('b1', 100, 50), box('b2')] }
  store.error = null
  nav.arrival = null
  controls.viewport = { panX: 40, panY: 40, zoom: 1 }
})

afterEach(() => {
  vi.useRealTimers()
})

describe('the canvas registration', () => {
  it('registers the open page once, with its live view and elements', () => {
    render()
    const [canvas] = registerCanvas.mock.calls[0]
    expect(canvas.ref).toBe(p1)
    controls.viewport = { panX: -5, panY: 7, zoom: 2 }
    store.content = { pageId: 'p1', elements: [box('b3')] }
    render()
    expect(registerCanvas).toHaveBeenCalledTimes(1)
    expect(canvas.view()).toEqual({ panX: -5, panY: 7, zoom: 2 })
    expect(canvas.elements()).toEqual([box('b3')])
  })

  it('unregisters when the canvas goes away', () => {
    render()
    hooks.unmount()
    expect(unregister).toHaveBeenCalledTimes(1)
  })

  it('registers nothing while no page is open', () => {
    store.ref = null
    render()
    expect(registerCanvas).not.toHaveBeenCalled()
  })
})

describe('an arrival on the canvas', () => {
  it('waits for the content of its page', () => {
    store.content = null
    nav.arrival = { kind: 'reveal', page: p1, boxId: 'b1', headingId: null, seq: 1 }
    render()
    expect(controls.navigateTo).not.toHaveBeenCalled()
    expect(nav.settle).not.toHaveBeenCalled()
    store.content = { pageId: 'p1', elements: [box('b1', 100, 50)] }
    render()
    expect(controls.navigateTo).toHaveBeenCalledWith({ x: 260, y: 150 })
  })

  it('centres on the target box, hands the reveal to that box only and settles', () => {
    nav.arrival = { kind: 'reveal', page: p1, boxId: 'b1', headingId: 'h1', seq: 3 }
    render()
    expect(controls.navigateTo).toHaveBeenCalledWith({ x: 260, y: 150 })
    expect(nav.settle).toHaveBeenCalledWith(3)
    const boxes = render()
    expect(revealOf(boxes, 'b1')).toMatchObject({ headingId: 'h1', seq: 3 })
    expect(revealOf(boxes, 'b2')).toBeNull()
  })

  it('shows a box taller than the view at the current zoom from its top for a heading link', () => {
    controls.viewport = { panX: 40, panY: 40, zoom: 2 }
    store.content = { pageId: 'p1', elements: [{ ...box('b1', 100, 50), height: 1000 }] }
    nav.arrival = { kind: 'reveal', page: p1, boxId: 'b1', headingId: 'h1', seq: 3 }
    render()
    expect(controls.navigateTo).toHaveBeenCalledWith({ x: 260, y: 188 })
  })

  it('drops the reveal after REVEAL_MS, so a box mounted again later does not reveal it twice', () => {
    vi.useFakeTimers()
    nav.arrival = { kind: 'reveal', page: p1, boxId: 'b1', headingId: null, seq: 1 }
    render()
    // React renders again once the arrival has set the reveal
    render()
    vi.advanceTimersByTime(1499)
    expect(revealOf(render(), 'b1')).not.toBeNull()
    vi.advanceTimersByTime(1)
    expect(revealOf(render(), 'b1')).toBeNull()
  })

  it('clears the REVEAL_MS timer when the canvas goes away', () => {
    vi.useFakeTimers()
    nav.arrival = { kind: 'reveal', page: p1, boxId: 'b1', headingId: null, seq: 1 }
    render()
    render()
    expect(vi.getTimerCount()).toBe(1)
    hooks.unmount()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('restores the stored view and settles', () => {
    const view = { panX: -120, panY: 35, zoom: 1.5 }
    nav.arrival = { kind: 'restore', page: p1, view, seq: 2 }
    render()
    expect(controls.show).toHaveBeenCalledWith(view)
    expect(controls.navigateTo).not.toHaveBeenCalled()
    expect(nav.settle).toHaveBeenCalledWith(2)
  })

  it('says which target vanished since the search and settles', () => {
    nav.arrival = { kind: 'reveal', page: p1, boxId: 'gone', headingId: 'h1', seq: 4 }
    render()
    expect(notify).toHaveBeenLastCalledWith('Heading not found.')
    nav.arrival = { kind: 'reveal', page: p1, boxId: 'gone', headingId: null, seq: 5 }
    render()
    expect(notify).toHaveBeenLastCalledWith('Text box not found.')
    expect(nav.settle.mock.calls).toEqual([[4], [5]])
    expect(controls.navigateTo).not.toHaveBeenCalled()
  })

  it('settles the arrival of a page that failed to load, without acting on it', () => {
    store.content = null
    store.error = 'Unexpected token } in JSON'
    nav.arrival = { kind: 'reveal', page: p1, boxId: 'b1', headingId: 'h1', seq: 7 }
    render()
    nav.arrival = { kind: 'restore', page: p1, view: { panX: 1, panY: 2, zoom: 1 }, seq: 8 }
    render()
    expect(nav.settle.mock.calls).toEqual([[7], [8]])
    expect(controls.navigateTo).not.toHaveBeenCalled()
    expect(controls.show).not.toHaveBeenCalled()
    expect(notify).not.toHaveBeenCalled()
  })

  it('leaves an arrival for another page to that page, even while this one failed to load', () => {
    store.error = 'Unexpected token } in JSON'
    nav.arrival = { kind: 'reveal', page: { kind: 'page', id: 'p2' }, boxId: 'b1', headingId: null, seq: 9 }
    render()
    expect(nav.settle).not.toHaveBeenCalled()
  })

  it('leaves an arrival for another page to that page', () => {
    nav.arrival = { kind: 'reveal', page: { kind: 'page', id: 'p2' }, boxId: 'b1', headingId: null, seq: 6 }
    render()
    expect(controls.navigateTo).not.toHaveBeenCalled()
    expect(nav.settle).not.toHaveBeenCalled()
  })
})
