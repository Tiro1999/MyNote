import type { AnyExtension } from '@tiptap/core'
import { describe, expect, it } from 'vitest'
import { coreBlocks } from './blocks'
import { buildExtensions } from './extensions'
import type { EditorFeature, SlashItem } from './feature'
import { isLinkHref } from './links/allowedLinkUrl'
import { HyperlinkKeys } from './links/hyperlinkKeys'

const run = (): void => undefined
const slashItem = (id: string): SlashItem => ({
  id,
  title: id,
  description: '',
  icon: '',
  keywords: [],
  run
})
const extra: EditorFeature = { name: 'extra', extensions: [], slashItems: [slashItem('extra-1')] }

function names(extensions: AnyExtension[]): string[] {
  return extensions.map((extension) => extension.name)
}

describe('buildExtensions', () => {
  it('contains the base editor, the legacy nodes, the heading id and the slash command', () => {
    expect(names(buildExtensions([]))).toEqual(
      expect.arrayContaining(['starterKit', 'textAlign', 'tableKit', 'templateLink', 'headingId', 'slashCommand'])
    )
  })

  it('opens links only through the link guard', () => {
    expect(names(buildExtensions([]))).toContain('linkGuard')
  })

  it('accepts web and internal hrefs and nothing else', () => {
    const allowed = ['https://a.de', 'mailto:x@example.com', 'mynote://box/b1?page=page:p1', 'www.example.com', 'x@example.com']
    const blocked = ['', 'ftp://a.de', 'javascript:alert(1)', 'file:///C:/x', 'mynote://box/b1']
    for (const href of allowed) expect(isLinkHref(href), href).toBe(true)
    for (const href of blocked) expect(isLinkHref(href), href).toBe(false)
  })

  it('checks an href with a scheme as written, not with https:// in front', () => {
    const portLike = ['javascript:1/alert(1)', 'JaVaScRiPt:1?alert(1):0', 'data:1/x', 'file:1/x', 'vbscript:1/x', 'localhost:3000']
    for (const href of portLike) expect(isLinkHref(href), href).toBe(false)
  })

  it('gives the link mark the same check and keeps openOnClick off', () => {
    const link = buildExtensions([]).find((e) => e.name === 'starterKit')?.options.link
    expect(link.openOnClick).toBe(false)
    expect(link.isAllowedUri('mynote://box/b1?page=page:p1')).toBe(true)
    expect(link.isAllowedUri('ftp://a.de')).toBe(false)
  })

  it('rejects a link mark without href and never autolinks mynote: text', () => {
    const link = buildExtensions([]).find((e) => e.name === 'starterKit')?.options.link
    expect(link.isAllowedUri(null)).toBe(false)
    expect(link.protocols).toBeUndefined()
  })

  it('adds the extensions of every feature', () => {
    const result = names(buildExtensions([coreBlocks]))
    expect(result).toEqual(
      expect.arrayContaining(['callout', 'tocBlock', 'pageHierarchyBlock', 'table'])
    )
  })

  it('gives the slash command the items of all features, in feature order', () => {
    const slash = buildExtensions([coreBlocks, extra]).find((e) => e.name === 'slashCommand')
    const ids = (slash?.options.items as SlashItem[]).map((item) => item.id)
    expect(ids).toEqual([...coreBlocks.slashItems.map((item) => item.id), 'extra-1'])
  })

  it('binds Mod-k and lists the hyperlink slash item last', () => {
    expect(names(buildExtensions([coreBlocks]))).toContain('hyperlinkKeys')
    const shortcuts = HyperlinkKeys.config.addKeyboardShortcuts?.call({ editor: {} } as never)
    expect(Object.keys(shortcuts ?? {})).toEqual(['Mod-k'])
    expect(coreBlocks.slashItems.map((item) => item.id).at(-1)).toBe('hyperlink')
  })

  it('registers no extension name twice', () => {
    const result = names(buildExtensions([coreBlocks]))
    expect(new Set(result).size).toBe(result.length)
  })
})

describe('coreBlocks', () => {
  it('has unique slash item ids and the callout, toc, hierarchy, table and hyperlink items', () => {
    const ids = coreBlocks.slashItems.map((item) => item.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids).toEqual([
      'callout-info',
      'callout-note',
      'callout-warning',
      'callout-error',
      'table-of-contents',
      'page-hierarchy',
      'table',
      'hyperlink'
    ])
  })
})
