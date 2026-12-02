import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useNotebookStore, type ContentRef, type PageMeta } from '@renderer/notebook'
import { readJson } from '@renderer/storage'
import { notify } from '@renderer/ui'
import type { JumpTarget } from './model'
import {
  openPageHeadingCount,
  openPageHeadingIds,
  registerCanvas,
  startArrivalSync,
  useNavigationStore,
  type View
} from './store'

vi.mock('@renderer/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@renderer/ui')>()),
  notify: vi.fn()
}))

vi.mock('@renderer/storage', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@renderer/storage')>()),
  readJson: vi.fn()
}))

const NOW = '2026-11-30T12:00:00.000Z'
const s1: ContentRef = { kind: 'section', id: 's1' }
const p1: ContentRef = { kind: 'page', id: 'p1' }
const p2: ContentRef = { kind: 'page', id: 'p2' }
const p3: ContentRef = { kind: 'page', id: 'p3' }
const gone: ContentRef = { kind: 'page', id: 'gone' }
const P1 = 'nb1/s1/p1/page.json'
const P2 = 'nb1/s1/p2/page.json'
const P3 = 'nb1/s1/p3/page.json'
const S1 = 'nb1/s1/page.json'
const VIEW: View = { panX: 1, panY: 2, zoom: 1 }

// Raw page.json values by path; an Error makes readJson reject like a corrupt file
let disk: Map<string, unknown>
// A read of a path in gates waits until its promise settles
let gates: Map<string, Promise<void>>
let unregister: () => void = () => undefined
let stopArrivalSync: () => void = () => undefined

async function fakeReadJson<T>(path: string, parse: (raw: unknown) => T): Promise<T | null> {
  await gates.get(path)
  const raw = disk.get(path)
  if (raw instanceof Error) throw raw
  return raw === undefined ? null : parse(raw)
}

function page(id: string): PageMeta {
  return { id, sectionId: 's1', title: id.toUpperCase(), createdAt: NOW, updatedAt: NOW, children: [] }
}

function box(id: string, ...headingIds: string[]): Record<string, unknown> {
  const content = headingIds.map((headingId) => ({ type: 'heading', attrs: { level: 1, id: headingId } }))
  return { id, type: 'textbox', x: 0, y: 0, width: 320, height: 200, zIndex: 1, content: { type: 'doc', content } }
}

function heading(headingId: string, target: ContentRef, boxId: string | null = null): JumpTarget {
  return { kind: 'heading', headingId, page: target, boxId }
}

// Registers p1 as the open canvas in place of the one before
function openP1(elements: unknown[], view: () => View = () => VIEW): void {
  unregister()
  unregister = registerCanvas({ ref: p1, view, elements: () => elements })
}

function state(): ReturnType<typeof useNavigationStore.getState> {
  return useNavigationStore.getState()
}

function jumpTo(target: JumpTarget): Promise<void> {
  return state().jumpTo(target)
}

function selection(): ContentRef | null {
  return useNotebookStore.getState().selection
}

beforeEach(() => {
  disk = new Map()
  gates = new Map()
  vi.mocked(readJson).mockReset().mockImplementation(fakeReadJson)
  vi.mocked(notify).mockClear()
  const pages = ['p1', 'p2', 'p3'].map(page)
  const section = { id: 's1', notebookId: 'nb1', name: 'Projects', color: '#E3008C', pages }
  useNotebookStore.setState({
    notebooks: [{ id: 'nb1', name: 'Work', color: '#0078D4', sections: [section] }],
    activeNotebookId: 'nb1',
    selection: p1
  })
  useNavigationStore.setState({ history: [], arrival: null, copied: null })
  openP1([box('b1', 'h1')])
  stopArrivalSync = startArrivalSync()
})

afterEach(() => {
  stopArrivalSync()
  unregister()
  vi.restoreAllMocks()
})

describe('jumpTo', () => {
  it('reads the open page from the registered canvas, not from disk', async () => {
    disk.set(P1, { elements: [box('saved', 'h1')] })
    await jumpTo(heading('h1', p1))
    expect(state().arrival).toMatchObject({ kind: 'reveal', page: p1, boxId: 'b1', headingId: 'h1' })
    expect(readJson).not.toHaveBeenCalledWith(P1, expect.anything())
  })

  it('pushes the current page and view, sets a reveal arrival and selects the target page', async () => {
    disk.set(P2, { elements: [box('b9', 'h1')] })
    await jumpTo(heading('h1', p2))
    expect(state().history).toEqual([{ page: p1, view: { panX: 1, panY: 2, zoom: 1 } }])
    expect(state().arrival).toMatchObject({ kind: 'reveal', page: p2, boxId: 'b9', headingId: 'h1' })
    expect(selection()).toEqual(p2)
  })

  it('pushes no place while no canvas is registered', async () => {
    unregister()
    disk.set(P2, { elements: [box('b9', 'h1')] })
    await jumpTo(heading('h1', p2))
    expect(state().history).toEqual([])
    expect(state().arrival).toMatchObject({ kind: 'reveal', page: p2, boxId: 'b9' })
  })

  it('not found pushes no history', async () => {
    await jumpTo(heading('missing', p1))
    expect(notify).toHaveBeenCalledWith('Heading not found.')
    expect(state().history).toEqual([])
    expect(state().arrival).toBeNull()
    expect(selection()).toEqual(p1)
  })

  it('says Text box not found. for a missing box', async () => {
    disk.set(P2, { elements: [box('b2')] })
    await jumpTo({ kind: 'box', boxId: 'b9', page: p2 })
    expect(notify).toHaveBeenCalledWith('Text box not found.')
    expect(state().history).toEqual([])
    expect(state().arrival).toBeNull()
  })

  it('a corrupt page is skipped', async () => {
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined)
    disk.set(P2, new Error('Unexpected token'))
    disk.set(P3, { elements: [box('b3', 'h3')] })
    await jumpTo(heading('h3', p2, 'b2'))
    expect(state().arrival).toMatchObject({ kind: 'reveal', page: p3, boxId: 'b3', headingId: 'h3' })
    expect(debug).toHaveBeenCalledWith('[navigation]', 'skipped', P2, expect.any(Error))
  })

  it('searches the other pages when the stored page is gone', async () => {
    await jumpTo(heading('h1', gone, 'b1'))
    expect(state().arrival).toMatchObject({ kind: 'reveal', page: p1, boxId: 'b1', headingId: 'h1' })
    expect(vi.mocked(readJson).mock.calls.map(([path]) => path)).toEqual([S1])
  })

  it('the later of two overlapping jumps wins', async () => {
    const gate = Promise.withResolvers<void>()
    gates.set(P2, gate.promise)
    disk.set(P2, { elements: [box('b2', 'slow')] })
    openP1([box('b1', 'fast')])
    const first = jumpTo(heading('slow', p2))
    const second = jumpTo(heading('fast', p1))
    await second
    gate.resolve()
    await Promise.all([first, second])
    expect(state().arrival).toMatchObject({ headingId: 'fast' })
    expect(state().history).toHaveLength(1)
    expect(selection()).toEqual(p1)
  })

  it('an overtaken jump that finds nothing shows no toast', async () => {
    const gate = Promise.withResolvers<void>()
    gates.set(P2, gate.promise)
    const first = jumpTo(heading('missing', p2))
    await jumpTo(heading('h1', p1))
    gate.resolve()
    await first
    expect(notify).not.toHaveBeenCalled()
    expect(state().arrival).toMatchObject({ headingId: 'h1' })
  })

  // One target would land, the other would say not found
  it.each(['h2', 'missing'])('drops a jump to %s when another page was selected meanwhile', async (headingId) => {
    const gate = Promise.withResolvers<void>()
    gates.set(P2, gate.promise)
    disk.set(P2, { elements: [box('b2', 'h2')] })
    const jump = jumpTo(heading(headingId, p2))
    useNotebookStore.getState().select(p3)
    gate.resolve()
    await jump
    expect(state().arrival).toBeNull()
    expect(state().history).toEqual([])
    expect(notify).not.toHaveBeenCalled()
    expect(selection()).toEqual(p3)
  })

  it('keeps at most 50 places and drops the oldest', async () => {
    let jump = 0
    openP1([box('b1', 'h1')], () => ({ panX: jump, panY: 0, zoom: 1 }))
    for (jump = 1; jump <= 51; jump++) await jumpTo(heading('h1', p1))
    expect(state().history).toHaveLength(50)
    expect(state().history[0].view.panX).toBe(2)
    expect(state().history.at(-1)?.view.panX).toBe(51)
  })
})

describe('back', () => {
  it('goes back to the last place and skips places whose page no longer resolves', () => {
    const first = { page: p2, view: { panX: 5, panY: 6, zoom: 2 } }
    const second = { page: s1, view: { panX: 7, panY: 8, zoom: 0.5 } }
    useNavigationStore.setState({ history: [first, second, { page: gone, view: VIEW }] })
    state().back()
    expect(state().arrival).toMatchObject({ kind: 'restore', ...second })
    expect(state().history).toEqual([first])
    expect(selection()).toEqual(s1)
    const seq = state().arrival?.seq ?? 0
    state().back()
    expect(state().arrival).toMatchObject({ kind: 'restore', ...first })
    expect(state().arrival?.seq).toBeGreaterThan(seq)
    expect(state().history).toEqual([])
    expect(selection()).toEqual(p2)
  })

  it('back cancels a jump that is still searching', async () => {
    const before = { page: p2, view: { panX: 5, panY: 6, zoom: 2 } }
    useNavigationStore.setState({ history: [before] })
    const gate = Promise.withResolvers<void>()
    gates.set(P3, gate.promise)
    disk.set(P3, { elements: [box('b3', 'slow')] })
    const jump = jumpTo(heading('slow', p3))
    state().back()
    gate.resolve()
    await jump
    expect(state().arrival).toMatchObject({ kind: 'restore', ...before })
    expect(state().history).toEqual([])
    expect(selection()).toEqual(p2)
  })

  it('drops the places when none of their pages resolves', () => {
    useNavigationStore.setState({ history: [{ page: gone, view: VIEW }] })
    state().back()
    expect(state().history).toEqual([])
    expect(state().arrival).toBeNull()
    expect(selection()).toEqual(p1)
  })

  it('does nothing on back with an empty history', () => {
    const listener = vi.fn()
    const unsubscribe = useNavigationStore.subscribe(listener)
    state().back()
    unsubscribe()
    expect(listener).not.toHaveBeenCalled()
    expect(state().arrival).toBeNull()
    expect(selection()).toEqual(p1)
  })
})

describe('a pending arrival', () => {
  it('is dropped when another page is selected, so it cannot fire later', async () => {
    disk.set(P2, { elements: [box('b9', 'h1')] })
    await jumpTo(heading('h1', p2))
    useNotebookStore.getState().select({ ...p2 })
    expect(state().arrival).toMatchObject({ kind: 'reveal', page: p2 })
    useNotebookStore.getState().select(p3)
    expect(state().arrival).toBeNull()
  })

  it('of back navigation is dropped the same way', () => {
    useNavigationStore.setState({ history: [{ page: p2, view: VIEW }] })
    state().back()
    expect(state().arrival).toMatchObject({ kind: 'restore', page: p2 })
    useNotebookStore.getState().select(p1)
    expect(state().arrival).toBeNull()
  })

  it('drops the arrival when setActiveNotebook clears the selection', async () => {
    disk.set(P2, { elements: [box('b9', 'h1')] })
    await jumpTo(heading('h1', p2))
    useNotebookStore.getState().setActiveNotebook('nb1')
    expect(selection()).toBeNull()
    expect(state().arrival).toBeNull()
  })

  it('stays once the arrival sync is stopped', async () => {
    stopArrivalSync()
    disk.set(P2, { elements: [box('b9', 'h1')] })
    await jumpTo(heading('h1', p2))
    useNotebookStore.getState().select(p3)
    expect(state().arrival).toMatchObject({ kind: 'reveal', page: p2 })
  })
})

describe('settle', () => {
  it('settle clears only the arrival with the same seq', async () => {
    await jumpTo(heading('h1', p1))
    const seq = state().arrival?.seq ?? 0
    state().settle(seq + 1)
    expect(state().arrival).toMatchObject({ seq })
    state().settle(seq)
    expect(state().arrival).toBeNull()
  })
})

describe('copied link', () => {
  it('remembers and takes the copied link', () => {
    const copied = { link: 'mynote://heading/h1?page=page:p1&box=b1', text: 'Pump maintenance' }
    state().remember(copied)
    expect(state().copied).toEqual(copied)
    state().takeCopied()
    expect(state().copied).toBeNull()
  })
})

describe('openPageHeadingCount', () => {
  it('counts heading ids on the open page only while a canvas is registered', () => {
    openP1([box('b1', 'h1'), box('b2', 'h1')])
    expect(openPageHeadingCount('h1')).toBe(2)
    const second = registerCanvas({ ref: p2, view: () => VIEW, elements: () => [box('b3', 'h1')] })
    unregister()
    expect(openPageHeadingCount('h1')).toBe(1)
    second()
    expect(openPageHeadingCount('h1')).toBe(0)
  })
})

describe('openPageHeadingIds', () => {
  it('collects the heading ids of the open page only while a canvas is registered', () => {
    openP1([box('b1', 'h1', 'h2'), box('b2', 'h1'), { id: 'x', type: 'image' }])
    expect(openPageHeadingIds()).toEqual(new Set(['h1', 'h2']))
    unregister()
    expect(openPageHeadingIds()).toEqual(new Set())
  })
})
