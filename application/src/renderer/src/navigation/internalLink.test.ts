import { describe, expect, it } from 'vitest'
import { formatInternalLink, parseInternalLink } from './internalLink'

const page = { kind: 'page', id: 'p1' } as const

describe('internal link', () => {
  it('formats and parses a heading link with and without a box', () => {
    const withBox = { kind: 'heading', headingId: 'h1', page, boxId: 'b1' } as const
    expect(formatInternalLink(withBox)).toBe('mynote://heading/h1?page=page:p1&box=b1')
    expect(parseInternalLink('mynote://heading/h1?page=page:p1&box=b1')).toEqual(withBox)
    expect(parseInternalLink('mynote://heading/h1?page=section:s1')).toEqual({
      kind: 'heading',
      headingId: 'h1',
      page: { kind: 'section', id: 's1' },
      boxId: null
    })
  })

  it('formats and parses a text box link', () => {
    expect(formatInternalLink({ kind: 'box', boxId: 'b1', page })).toBe('mynote://box/b1?page=page:p1')
    expect(parseInternalLink('mynote://box/b1?page=page:p1')).toEqual({ kind: 'box', boxId: 'b1', page })
  })

  it('leaves out a box id that is not a valid id', () => {
    expect(formatInternalLink({ kind: 'heading', headingId: 'h1', page, boxId: 'a b' })).toBe(
      'mynote://heading/h1?page=page:p1'
    )
  })

  it.each([
    '',
    'https://example.com',
    'MYNOTE://box/b1?page=page:p1',
    'mynote://box/b1',
    'mynote://box/b1?page=note:p1',
    'mynote://box/b1?page=page:p1&x=1',
    'mynote://box/b1?page=page:p1&box=b2',
    'mynote://heading/../x?page=page:p1',
    'mynote://heading/h%2F1?page=page:p1',
    ' mynote://box/b1?page=page:p1',
    'mynote://box/b1?page=page:p1#top',
    `mynote://box/${'a'.repeat(65)}?page=page:p1`,
    'mynote://page/p1',
    'mynote://heading/h1?page=page:p.1',
    'mynote://heading/h1?page=page:p1&box=b.1',
    'mynote://box/b1?page=page:p%201',
    'mynote://heading/h1?page=page:p1&box=b1&x=1',
    'mynote://heading/h1?page=page:p1&box=',
    'mynote://heading/h1?page=Page:p1'
  ])('rejects %j', (href) => expect(parseInternalLink(href)).toBeNull())
})
