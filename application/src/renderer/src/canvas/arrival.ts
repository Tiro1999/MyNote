import type { Arrival } from '@renderer/navigation'
import { sameRef, type ContentRef } from '@renderer/notebook'
import type { Point, Rect, Size, Viewport } from './geometry'
import type { TextBoxElement } from './model'

// Screen pixels between the view top and a tall box revealed from its top
export const REVEAL_TOP_MARGIN = 24

/** The link target a text box reveals; a new `seq` is a new jump. */
export interface Reveal {
  headingId: string | null
  seq: number
}

// What the open canvas does for an arrival; `missing` is a target box deleted since the search
export type ArrivalAction =
  | { kind: 'reveal'; center: Point; boxId: string; headingId: string | null; seq: number }
  | { kind: 'restore'; view: Viewport; seq: number }
  | { kind: 'missing'; headingId: string | null; seq: number }

// The point to centre on: the box middle, but a heading link into a box taller than the view shows the box top
export function revealCenter(box: Rect, headingId: string | null, zoom: number, viewHeight: number): Point {
  const x = box.x + box.width / 2
  if (headingId === null || box.height * zoom <= viewHeight) return { x, y: box.y + box.height / 2 }
  return { x, y: box.y + (viewHeight / 2 - REVEAL_TOP_MARGIN) / zoom }
}

// Null until the arrival's page is open, its content loaded (boxes) and the canvas measured (size)
export function arrivalAction(
  arrival: Arrival | null,
  ref: ContentRef | null,
  boxes: TextBoxElement[] | null,
  size: Size,
  zoom: number
): ArrivalAction | null {
  const measured = size.width > 0 && size.height > 0
  if (!arrival || !ref || !sameRef(arrival.page, ref) || !boxes || !measured) return null
  if (arrival.kind === 'restore') return { kind: 'restore', view: arrival.view, seq: arrival.seq }
  const { boxId, headingId, seq } = arrival
  const box = boxes.find((candidate) => candidate.id === boxId)
  if (!box) return { kind: 'missing', headingId, seq }
  return { kind: 'reveal', center: revealCenter(box, headingId, zoom, size.height), boxId, headingId, seq }
}
