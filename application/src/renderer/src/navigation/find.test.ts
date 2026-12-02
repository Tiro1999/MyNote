import { describe, expect, it } from 'vitest'
import type { ContentRef } from '@renderer/notebook'
import type { JumpTarget } from './model'
import { findTarget, headingIdCount, headingIdsIn, type PageSource } from './find'

const p1: ContentRef = { kind: 'page', id: 'p1' }
const p2: ContentRef = { kind: 'page', id: 'p2' }
const p3: ContentRef = { kind: 'page', id: 'p3' }

function heading(id: string): Record<string, unknown> {
  return { type: 'heading', attrs: { level: 1, id }, content: [{ type: 'text', text: id }] }
}

function doc(...headingIds: string[]): Record<string, unknown> {
  return { type: 'doc', content: headingIds.map(heading) }
}

function box(id: string, ...headingIds: string[]): Record<string, unknown> {
  return { id, type: 'textbox', x: 0, y: 0, width: 320, height: 200, zIndex: 1, content: doc(...headingIds) }
}

function headingLink(headingId: string, page: ContentRef, boxId: string | null = null): JumpTarget {
  return { kind: 'heading', headingId, page, boxId }
}

// The elements of each page; an Error makes elements() reject like a corrupt page
function source(pages: [ContentRef, unknown][]): PageSource {
  return {
    refs: pages.map(([ref]) => ref),
    elements: async (ref) => {
      const entry = pages.find(([candidate]) => candidate.kind === ref.kind && candidate.id === ref.id)
      if (entry?.[1] instanceof Error) throw entry[1]
      return entry ? entry[1] : []
    }
  }
}

describe('findTarget', () => {
  it('finds a heading in the stored box first, then in the other boxes of the page, then on other pages', async () => {
    const pages = source([
      [p1, [box('b1'), box('b2', 'h1')]],
      [p2, [box('b3', 'h1', 'h2')]]
    ])
    expect(await findTarget(headingLink('h1', p1, 'b1'), pages)).toEqual({ page: p1, boxId: 'b2', headingId: 'h1' })
    expect(await findTarget(headingLink('h2', p1, 'b1'), pages)).toEqual({ page: p2, boxId: 'b3', headingId: 'h2' })
    expect(await findTarget(headingLink('h3', p1, 'b1'), pages)).toBeNull()
  })

  it('prefers the stored page over an earlier ref, then the first other page in refs', async () => {
    const pages = source([
      [p1, [box('b1', 'h1')]],
      [p2, [box('b2', 'h1')]],
      [p3, [box('b3')]]
    ])
    expect(await findTarget(headingLink('h1', p2, 'b2'), pages)).toEqual({ page: p2, boxId: 'b2', headingId: 'h1' })
    expect(await findTarget(headingLink('h1', p3, 'b3'), pages)).toEqual({ page: p1, boxId: 'b1', headingId: 'h1' })
  })

  it('prefers the stored box when the id occurs twice on the page', async () => {
    const pages = source([[p1, [box('b1', 'h1'), box('b2', 'h1')]]])
    expect(await findTarget(headingLink('h1', p1, 'b2'), pages)).toEqual({ page: p1, boxId: 'b2', headingId: 'h1' })
    expect(await findTarget(headingLink('h1', p1), pages)).toEqual({ page: p1, boxId: 'b1', headingId: 'h1' })
  })

  it('finds a text box only on its stored page', async () => {
    const pages = source([
      [p1, [box('b1')]],
      [p2, [box('b2')]]
    ])
    expect(await findTarget({ kind: 'box', boxId: 'b1', page: p1 }, pages)).toEqual({
      page: p1,
      boxId: 'b1',
      headingId: null
    })
    expect(await findTarget({ kind: 'box', boxId: 'b2', page: p1 }, pages)).toBeNull()
  })

  it('a corrupt page is skipped', async () => {
    const pages = source([
      [p1, [box('b1')]],
      [p2, new Error('p2: Unexpected token')],
      [p3, [box('b3', 'h1')]]
    ])
    const found = { page: p3, boxId: 'b3', headingId: 'h1' }
    expect(await findTarget(headingLink('h1', p1, 'b1'), pages)).toEqual(found)
    expect(await findTarget(headingLink('h1', p2, 'b2'), pages)).toEqual(found)
    expect(await findTarget({ kind: 'box', boxId: 'b2', page: p2 }, pages)).toBeNull()
  })
})

describe('headingIdsIn', () => {
  it('lists heading ids in document order', () => {
    const content = { type: 'doc', content: [{ type: 'blockquote', content: [heading('a')] }, heading('b')] }
    expect(headingIdsIn(content)).toEqual(['a', 'b'])
  })

  it('walks a deeply nested document without recursion', () => {
    let node: unknown = { type: 'heading', attrs: { id: 'deep' } }
    for (let i = 0; i < 10_000; i++) node = { type: 'blockquote', content: [node] }
    expect(headingIdsIn({ type: 'doc', content: [node] })).toEqual(['deep'])
  })

  it('ignores entries that are not nodes and ids that are not valid', () => {
    expect(
      headingIdsIn({
        content: [
          null,
          7,
          'x',
          { type: 'heading', attrs: { id: 5 } },
          { type: 'heading', attrs: { id: 'a b' } },
          { type: 'paragraph', attrs: { id: 'p' } }
        ]
      })
    ).toEqual([])
  })
})

describe('headingIdCount', () => {
  it('counts a heading id over all text boxes and skips other element types', () => {
    const elements = [box('b1', 'h1'), box('b2', 'h1'), { id: 'i', type: 'image', content: doc('h1') }]
    expect(headingIdCount(elements, 'h1')).toBe(2)
    expect(headingIdCount('not a list', 'h1')).toBe(0)
  })
})
