import { findChildren, type Editor } from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { messageOf } from '@shared/errors'
import { formatInternalLink, useNavigationStore } from '@renderer/navigation'
import type { ContentRef } from '@renderer/notebook'
import { notify } from '@renderer/ui'
import { copyText } from './clipboard'
import { ensureHeadingId } from './headingId'

/** The text box a link is copied from: the open page and the box id. */
export interface TextBoxPlace {
  page: ContentRef
  boxId: string
}

export const BOX_LABEL_LENGTH = 60

// A hard break counts as a space
const plainText = (node: ProseMirrorNode): string => node.textBetween(0, node.content.size, ' ', ' ').trim()

// A hard break ends a line; any other inline leaf counts as a space
const linesOf = (node: ProseMirrorNode): string[] =>
  node
    .textBetween(0, node.content.size, ' ', (leaf) => (leaf.type.name === 'hardBreak' ? '\n' : ' '))
    .split('\n')
    .map((line) => line.trim())

// The first heading with text, else the first line with text; cut by characters, not UTF-16 units, so no emoji is split
export function boxLabel(doc: ProseMirrorNode): string {
  const blocks = findChildren(doc, (node) => node.isTextblock).map(({ node }) => node)
  const heading = blocks.filter((node) => node.type.name === 'heading').map(plainText).find(Boolean)
  const label = heading ?? blocks.flatMap(linesOf).find(Boolean) ?? ''
  return [...label].slice(0, BOX_LABEL_LENGTH).join('')
}

async function copyLink(link: string, text: string, confirmation: string): Promise<void> {
  try {
    await copyText(link)
  } catch (error) {
    notify(`Couldn't copy the link: ${messageOf(error)}`, 'error')
    return
  }
  useNavigationStore.getState().remember({ link, text })
  notify(confirmation)
}

// ensureHeadingId gives a heading without a usable id a new one, as an edit of the text box
export function copyHeadingLink(editor: Editor, headingPos: number, place: TextBoxPlace): Promise<void> {
  const headingId = ensureHeadingId(editor, headingPos)
  const link = formatInternalLink({ kind: 'heading', headingId, page: place.page, boxId: place.boxId })
  const heading = editor.state.doc.nodeAt(headingPos)
  return copyLink(link, heading ? plainText(heading) : '', 'Heading link copied.')
}

export function copyTextBoxLink(editor: Editor, place: TextBoxPlace): Promise<void> {
  const link = formatInternalLink({ kind: 'box', boxId: place.boxId, page: place.page })
  return copyLink(link, boxLabel(editor.state.doc), 'Text box link copied.')
}
