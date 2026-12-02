import { describe, expect, it } from 'vitest'
import type { Arrival } from '@renderer/navigation'
import type { ContentRef } from '@renderer/notebook'
import { arrivalAction, REVEAL_TOP_MARGIN, revealCenter } from './arrival'
import { centerOn } from './geometry'
import type { TextBoxElement } from './model'

const p1: ContentRef = { kind: 'page', id: 'p1' }
const p2: ContentRef = { kind: 'section', id: 'p2' }
const SIZE = { width: 800, height: 600 }
const UNMEASURED = { width: 0, height: 0 }

function box(id: string, rect = { x: 0, y: 0, width: 320, height: 200 }): TextBoxElement {
  return { id, type: 'textbox', ...rect, zIndex: 1, content: { type: 'doc', content: [] } }
}

function reveal(page: ContentRef, boxId = 'b1', headingId: string | null = null): Arrival {
  return { kind: 'reveal', page, boxId, headingId, seq: 1 }
}

const boxes = [box('b1')]

describe('arrivalAction', () => {
  it('waits until the arrival page is open, loaded and measured', () => {
    expect(arrivalAction(reveal(p2), p1, boxes, SIZE, 1)).toBeNull()
    expect(arrivalAction(reveal(p1), p1, null, SIZE, 1)).toBeNull()
    expect(arrivalAction(reveal(p1), p1, boxes, UNMEASURED, 1)).toBeNull()
  })

  it('does nothing without an arrival or an open page', () => {
    expect(arrivalAction(null, p1, boxes, SIZE, 1)).toBeNull()
    expect(arrivalAction(reveal(p1), null, boxes, SIZE, 1)).toBeNull()
  })

  it('tells pages of the same id but another kind apart', () => {
    expect(arrivalAction(reveal({ kind: 'section', id: 'p1' }), p1, boxes, SIZE, 1)).toBeNull()
  })

  it('centres on the target box', () => {
    const target = box('b1', { x: 100, y: 50, width: 320, height: 200 })
    expect(arrivalAction(reveal(p1, 'b1', 'h1'), p1, [box('b0'), target], SIZE, 1)).toEqual({
      kind: 'reveal',
      center: { x: 260, y: 150 },
      boxId: 'b1',
      headingId: 'h1',
      seq: 1
    })
  })

  it('keeps a text box link without a heading', () => {
    expect(arrivalAction(reveal(p1, 'b1'), p1, boxes, SIZE, 1)).toMatchObject({ kind: 'reveal', headingId: null })
  })

  it('reports a box that vanished since the search', () => {
    const missing = { kind: 'missing', seq: 1 }
    expect(arrivalAction(reveal(p1, 'gone', 'h1'), p1, boxes, SIZE, 1)).toEqual({ ...missing, headingId: 'h1' })
    expect(arrivalAction(reveal(p1, 'gone'), p1, [], SIZE, 1)).toEqual({ ...missing, headingId: null })
  })

  it('shows a heading link into a box taller than the view from the box top', () => {
    const tall = box('b1', { x: 100, y: 50, width: 320, height: 500 })
    expect(arrivalAction(reveal(p1, 'b1', 'h1'), p1, [tall], SIZE, 1.5)).toMatchObject({ center: { x: 260, y: 234 } })
  })

  it('restores the stored view', () => {
    const view = { panX: -120, panY: 35, zoom: 1.5 }
    expect(arrivalAction({ kind: 'restore', page: p1, view, seq: 4 }, p1, [], SIZE, 1)).toEqual({
      kind: 'restore',
      view,
      seq: 4
    })
  })
})

describe('revealCenter', () => {
  const tall = { x: 100, y: 50, width: 320, height: 2000 }
  const boxTopOnScreen = (point: { x: number; y: number }, zoom: number): number =>
    tall.y * zoom + centerOn({ panX: 0, panY: 0, zoom }, point, SIZE).panY

  it('centres on the box middle for a text box link and for a box that fits the view', () => {
    expect(revealCenter(tall, null, 1, SIZE.height)).toEqual({ x: 260, y: 1050 })
    expect(revealCenter({ ...tall, height: 600 }, 'h1', 1, SIZE.height)).toEqual({ x: 260, y: 350 })
    expect(revealCenter({ ...tall, height: 400 }, 'h1', 1.5, SIZE.height)).toEqual({ x: 260, y: 250 })
  })

  it('puts the top of a box taller than the view near the view top for a heading link', () => {
    for (const zoom of [0.5, 1, 1.5]) {
      expect(boxTopOnScreen(revealCenter(tall, 'h1', zoom, SIZE.height), zoom), `zoom ${zoom}`).toBe(REVEAL_TOP_MARGIN)
    }
    expect(revealCenter(tall, 'h1', 1, SIZE.height).x).toBe(260)
  })
})
