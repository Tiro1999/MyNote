import type { ContentKind, ContentRef } from '@renderer/notebook'
import { isValidId } from '@renderer/storage'
import type { JumpTarget } from './model'

// Persisted text forms with a fixed parameter order; they never change once released
const HEADING_LINK = /^mynote:\/\/heading\/([^/?&#]+)\?page=(section|page):([^/?&#]+)(?:&box=([^/?&#]+))?$/
const BOX_LINK = /^mynote:\/\/box\/([^/?&#]+)\?page=(section|page):([^/?&#]+)$/

export function parseInternalLink(href: string): JumpTarget | null {
  const heading = HEADING_LINK.exec(href)
  if (heading) {
    const [, headingId, kind, id, boxId] = heading
    if (!isValidId(headingId) || !isValidId(id)) return null
    if (boxId !== undefined && !isValidId(boxId)) return null
    return { kind: 'heading', headingId, page: pageRef(kind, id), boxId: boxId ?? null }
  }
  const box = BOX_LINK.exec(href)
  if (box) {
    const [, boxId, kind, id] = box
    if (!isValidId(boxId) || !isValidId(id)) return null
    return { kind: 'box', boxId, page: pageRef(kind, id) }
  }
  return null
}

export function formatInternalLink(target: JumpTarget): string {
  const page = `page=${target.page.kind}:${target.page.id}`
  if (target.kind === 'box') return `mynote://box/${target.boxId}?${page}`
  const box = isValidId(target.boxId) ? `&box=${target.boxId}` : ''
  return `mynote://heading/${target.headingId}?${page}${box}`
}

// The link regexes allow only 'section' or 'page' as kind
function pageRef(kind: string, id: string): ContentRef {
  return { kind: kind as ContentKind, id }
}
