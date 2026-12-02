import { sameRef, type ContentRef } from '@renderer/notebook'
import { isRecord, isValidId } from '@renderer/storage'
import type { JumpTarget } from './model'

/** Where a jump lands: a text box, and for a heading link the heading in it. */
export interface Found {
  page: ContentRef
  boxId: string
  headingId: string | null
}

/** The chapter notes and pages to search, in search order, and a reader for their content. */
export interface PageSource {
  refs: ContentRef[]
  // The raw `elements` value of the page; throws for a corrupt page
  elements(ref: ContentRef): Promise<unknown>
}

interface RawTextBox {
  id: string
  content: unknown
}

// Page data comes from disk, so every shape is checked; anything else is no text box
function textBoxes(elements: unknown): RawTextBox[] {
  if (!Array.isArray(elements)) return []
  return elements.flatMap((element) =>
    isRecord(element) && element.type === 'textbox' && typeof element.id === 'string'
      ? [{ id: element.id, content: element.content }]
      : []
  )
}

// An explicit stack, so a deeply nested document cannot overflow the call stack
export function headingIdsIn(content: unknown): string[] {
  const ids: string[] = []
  const stack: unknown[] = [content]
  while (stack.length > 0) {
    const node = stack.pop()
    if (!isRecord(node)) continue
    const { type, attrs, content: children } = node
    if (type === 'heading' && isRecord(attrs) && isValidId(attrs.id)) ids.push(attrs.id)
    if (!Array.isArray(children)) continue
    // Pushed in reverse, so the first child comes off the stack first
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i])
  }
  return ids
}

// The heading ids of all text boxes of one page, a repeated id as often as it occurs
export function pageHeadingIds(elements: unknown): string[] {
  return textBoxes(elements).flatMap((box) => headingIdsIn(box.content))
}

export function headingIdCount(elements: unknown, id: string): number {
  return pageHeadingIds(elements).filter((found) => found === id).length
}

// A page that cannot be read counts as a page without text boxes
async function readBoxes(pages: PageSource, ref: ContentRef): Promise<RawTextBox[]> {
  try {
    return textBoxes(await pages.elements(ref))
  } catch {
    return []
  }
}

// The box with storedBoxId when it holds the heading, else the first box in order that does
function boxWithHeading(boxes: RawTextBox[], headingId: string, storedBoxId: string | null): RawTextBox | undefined {
  const holds = (box: RawTextBox): boolean => headingIdsIn(box.content).includes(headingId)
  return boxes.find((box) => box.id === storedBoxId && holds(box)) ?? boxes.find(holds)
}

// A text box is searched on its stored page only; a heading there first, then on the other pages of refs
export async function findTarget(target: JumpTarget, pages: PageSource): Promise<Found | null> {
  const stored = await readBoxes(pages, target.page)
  if (target.kind === 'box') {
    const found = stored.some((box) => box.id === target.boxId)
    return found ? { page: target.page, boxId: target.boxId, headingId: null } : null
  }
  const { headingId } = target
  const inStored = boxWithHeading(stored, headingId, target.boxId)
  if (inStored) return { page: target.page, boxId: inStored.id, headingId }
  for (const page of pages.refs) {
    if (sameRef(page, target.page)) continue
    const box = boxWithHeading(await readBoxes(pages, page), headingId, null)
    if (box) return { page, boxId: box.id, headingId }
  }
  return null
}
