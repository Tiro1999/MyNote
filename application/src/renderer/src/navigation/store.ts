import { create } from 'zustand'
import { createLogger } from '@shared/log'
import { contentPath, contentRefs, resolves, sameRef, useNotebookStore, type ContentRef } from '@renderer/notebook'
import { isRecord, readJson } from '@renderer/storage'
import { notify } from '@renderer/ui'
import { findTarget, headingIdCount, pageHeadingIds, type PageSource } from './find'
import type { JumpTarget } from './model'

export const HISTORY_LIMIT = 50

/** Pan and zoom of a canvas; the same shape as the canvas `Viewport`. */
export interface View {
  panX: number
  panY: number
  zoom: number
}

/** The canvas on screen, registered so a jump reads its live elements and view. */
export interface OpenCanvas {
  ref: ContentRef
  view(): View
  elements(): unknown
}

/** The internal link copied last in this session, with the text to label it by. */
export interface CopiedLink {
  link: string
  text: string
}

/** What the canvas does once its page is open; `seq` tells one arrival from the next. */
export type Arrival =
  | { kind: 'reveal'; page: ContentRef; boxId: string; headingId: string | null; seq: number }
  | { kind: 'restore'; page: ContentRef; view: View; seq: number }

interface Place {
  page: ContentRef
  view: View
}

interface NavigationState {
  history: Place[]
  arrival: Arrival | null
  copied: CopiedLink | null

  jumpTo(target: JumpTarget): Promise<void>
  back(): void
  settle(seq: number): void
  remember(copied: CopiedLink): void
  takeCopied(): void
}

const log = createLogger('navigation')
let openCanvas: OpenCanvas | null = null
let jumps = 0
let arrivals = 0

// The returned function unregisters only this canvas, so a late cleanup cannot drop the next one
export function registerCanvas(canvas: OpenCanvas): () => void {
  openCanvas = canvas
  return () => {
    if (openCanvas === canvas) openCanvas = null
  }
}

export function openPageHeadingCount(id: string): number {
  return openCanvas ? headingIdCount(openCanvas.elements(), id) : 0
}

// One read of the open page for many lookups, e.g. all headings of a paste
export function openPageHeadingIds(): Set<string> {
  return new Set(openCanvas ? pageHeadingIds(openCanvas.elements()) : [])
}

// The open page comes from its canvas, so edits not saved yet count; any other page from disk
function pageSource(): PageSource {
  const { notebooks } = useNotebookStore.getState()
  return {
    refs: contentRefs(notebooks),
    elements: async (ref) => {
      if (openCanvas && sameRef(openCanvas.ref, ref)) return openCanvas.elements()
      const path = contentPath(notebooks, ref)
      if (path === null) return []
      try {
        return (await readJson(path, (raw) => (isRecord(raw) ? raw.elements : null))) ?? []
      } catch (error) {
        log.debug('skipped', path, error)
        throw error
      }
    }
  }
}

export const useNavigationStore = create<NavigationState>((set, get) => ({
  history: [],
  arrival: null,
  copied: null,

  // A jump overtaken by a later one or by a new selection is dropped, its toast too
  jumpTo: async (target) => {
    const request = ++jumps
    const { selection } = useNotebookStore.getState()
    const canvas = openCanvas
    const place = canvas ? { page: canvas.ref, view: canvas.view() } : null
    const found = await findTarget(target, pageSource())
    if (request !== jumps || !sameRef(selection, useNotebookStore.getState().selection)) return
    if (!found) {
      notify(target.kind === 'heading' ? 'Heading not found.' : 'Text box not found.')
      return
    }
    set((state) => ({
      history: place ? [...state.history, place].slice(-HISTORY_LIMIT) : state.history,
      arrival: { kind: 'reveal', ...found, seq: ++arrivals }
    }))
    useNotebookStore.getState().select(found.page)
  },

  // Places whose page was deleted meanwhile are dropped on the way
  back: () => {
    const { notebooks } = useNotebookStore.getState()
    const { history } = get()
    const index = history.findLastIndex((place) => resolves(notebooks, place.page))
    if (index < 0) {
      if (history.length > 0) set({ history: [] })
      return
    }
    const place = history[index]
    // A jump still searching is dropped, so going back wins
    jumps++
    set({ history: history.slice(0, index), arrival: { kind: 'restore', ...place, seq: ++arrivals } })
    useNotebookStore.getState().select(place.page)
  },

  // A later arrival stays, so a late settle of an earlier one cannot clear it
  settle: (seq) => {
    if (get().arrival?.seq === seq) set({ arrival: null })
  },

  remember: (copied) => set({ copied }),

  takeCopied: () => set({ copied: null })
}))

// An arrival belongs to its page: selecting another page drops it, so it cannot fire later by surprise
export function startArrivalSync(): () => void {
  return useNotebookStore.subscribe(({ selection }, previous) => {
    const { arrival } = useNavigationStore.getState()
    if (selection === previous.selection || !arrival || sameRef(arrival.page, selection)) return
    useNavigationStore.setState({ arrival: null })
  })
}
