import { getMarkRange, isNodeSelection, type Editor } from '@tiptap/core'
import type { EditorState, Selection } from '@tiptap/pm/state'
import { parseInternalLink, type CopiedLink } from '@renderer/navigation'
import { allowedLinkUrl } from './allowedLinkUrl'

export type MenuTab = 'web' | 'internal'

/** What the hyperlink menu opens with; `editing` when it opened on a link. */
export interface MenuStart {
  tab: MenuTab
  label: string
  target: string
  editing: boolean
}

export interface MenuForm {
  tab: MenuTab
  label: string
  target: string
}

export interface MenuSelection {
  selectedText: string
  linkHref: string | null
  linkText: string | null
}

export type HyperlinkResult = 'done' | 'web-invalid' | 'internal-invalid' | 'label-missing'

/** The link the selection is on, with the range extendMarkRange('link') takes. */
export interface SelectedLink {
  href: string
  from: number
  to: number
}

// A selected block, e.g. a horizontal rule, counts as a caret after it, so the label never replaces it
const isCaret = (selection: Selection): boolean => selection.empty || isNodeSelection(selection)

// Not in a code block; a caret by inline code still gets a link, a range of inline code alone does not
export function canLink(editor: Editor): boolean {
  const { selection, schema } = editor.state
  if (isNodeSelection(selection)) return true
  if (selection.empty) return selection.$from.parent.type.allowsMarkType(schema.marks.link)
  return editor.can().setMark('link')
}

// A caret is on a link when the toolbar's isActive('link') says so; a range only when the link holds all of it
export function linkAtSelection(state: EditorState): SelectedLink | null {
  const { $from, from, to, empty } = state.selection
  const type = state.schema.marks.link
  if (empty && !type.isInSet(state.storedMarks ?? $from.marks())) return null
  const range = getMarkRange($from, type)
  if (!range || range.from > from || range.to < to) return null
  const href: unknown = type.isInSet(state.doc.nodeAt(range.from)?.marks ?? [])?.attrs.href
  return typeof href === 'string' ? { href, ...range } : null
}

export function menuSelection(state: EditorState): MenuSelection {
  const { from, to } = state.selection
  const selectedText = isCaret(state.selection) ? '' : state.doc.textBetween(from, to, ' ')
  const link = linkAtSelection(state)
  if (!link) return { selectedText, linkHref: null, linkText: null }
  return { selectedText, linkHref: link.href, linkText: state.doc.textBetween(link.from, link.to) }
}

// A link under the caret wins over a copied link, the selected text over the copied text
export function menuStart(at: MenuSelection, copied: CopiedLink | null): MenuStart {
  if (at.linkHref !== null) {
    const tab = parseInternalLink(at.linkHref) ? 'internal' : 'web'
    return { tab, label: at.linkText ?? at.selectedText, target: at.linkHref, editing: true }
  }
  if (copied) return { tab: 'internal', label: at.selectedText || copied.text, target: copied.link, editing: false }
  return { tab: 'web', label: at.selectedText, target: '', editing: false }
}

function hrefOf(form: MenuForm, target: string): string | null {
  if (form.tab === 'web') return allowedLinkUrl(target)
  return parseInternalLink(target) ? target : null
}

// A blank target removes the link; an unchanged label keeps the text and its other marks
export function applyHyperlink(editor: Editor, form: MenuForm, start: MenuStart): HyperlinkResult {
  const target = form.target.trim()
  if (!target) {
    editor.chain().focus().extendMarkRange('link').unsetLink().run()
    return 'done'
  }
  const href = hrefOf(form, target)
  if (!href) return form.tab === 'web' ? 'web-invalid' : 'internal-invalid'
  if (!form.label.trim()) return 'label-missing'
  const chain = editor.chain().focus()
  if (start.editing) chain.extendMarkRange('link')
  const { selection } = editor.state
  const keepText = form.label === start.label && (start.editing || !isCaret(selection))
  if (keepText) {
    chain.setLink({ href }).run()
    return 'done'
  }
  const label = { type: 'text', text: form.label, marks: [{ type: 'link', attrs: { href } }] }
  const inserted = isNodeSelection(selection) ? chain.insertContentAt(selection.to, label) : chain.insertContent(label)
  // Without unsetMark the text typed next would join the link
  inserted.unsetMark('link').run()
  return 'done'
}

export function targetHint(target: string, copied: CopiedLink | null): string | null {
  const trimmed = target.trim()
  const found = parseInternalLink(trimmed)
  if (!found) return null
  const kind = found.kind === 'heading' ? 'Heading' : 'Text box'
  return copied?.link === trimmed && copied.text ? `↳ ${kind} "${copied.text}"` : `↳ ${kind}`
}
