import { findParentNode, isNodeSelection, type Editor } from '@tiptap/core'
import { Selection } from '@tiptap/pm/state'
import { isValidId } from '@renderer/storage'
import { isMacPlatform, modShortcut, openContextMenu, type ContextMenuItem } from '@renderer/ui'
import { copyHeadingLink, copyTextBoxLink, type TextBoxPlace } from './copyLink'
import { hasUsableHeadingId } from './headingId'
import { canLink, linkAtSelection } from './hyperlinkForm'
import { openHyperlinkMenu } from './HyperlinkMenu'
import { useLinkStore } from './linkStore'

/** What lies at the caret when the text box menu opens. */
export interface MenuHit {
  editable: boolean
  link: boolean
  heading: boolean
  canCopyHeading: boolean
  canCopyBox: boolean
  linkable: boolean
}

export interface TextBoxMenuActions {
  hyperlink(): void
  openLink(): void
  removeLink(): void
  copyHeading(): void
  copyBox(): void
}

// A read-only box shows the entries that leave it unchanged
export function textBoxMenuItems(hit: MenuHit, actions: TextBoxMenuActions, mac: boolean): ContextMenuItem[] {
  const items: ContextMenuItem[] = []
  if (hit.editable && hit.linkable) items.push({ label: 'Hyperlink…', shortcut: modShortcut('k', mac), onSelect: actions.hyperlink })
  if (hit.link) items.push({ label: 'Open link', onSelect: actions.openLink })
  if (hit.link && hit.editable) items.push({ label: 'Remove link', onSelect: actions.removeLink })
  if (hit.heading && hit.canCopyHeading) items.push({ label: 'Copy heading link', onSelect: actions.copyHeading })
  if (hit.canCopyBox) items.push({ label: 'Copy text box link', onSelect: actions.copyBox })
  return items
}

// A read-only box cannot store a new heading id, so only a heading with a usable one can be copied there
function headingAtCaret(editor: Editor): { pos: number; copyable: boolean } | null {
  const heading = findParentNode((node) => node.type.name === 'heading')(editor.state.selection)
  if (!heading) return null
  return { pos: heading.pos, copyable: editor.isEditable || hasUsableHeadingId(heading.node) }
}

// The actions read the editor when chosen, so an edit made while the menu was open cannot leave them a stale position
function menuActions(editor: Editor, place: TextBoxPlace): TextBoxMenuActions {
  return {
    hyperlink: () => openHyperlinkMenu(editor),
    openLink: () => {
      const link = linkAtSelection(editor.state)
      if (link) useLinkStore.getState().requestOpen(link.href)
    },
    removeLink: () => {
      const link = linkAtSelection(editor.state)
      if (link) editor.chain().setTextSelection(link).unsetLink().run()
    },
    copyHeading: () => {
      const heading = headingAtCaret(editor)
      if (heading?.copyable) void copyHeadingLink(editor, heading.pos, place)
    },
    copyBox: () => void copyTextBoxLink(editor, place)
  }
}

// A form control inside a block, e.g. a ledger input, is not text of the box and keeps its own menu
const FORM_CONTROLS = 'input, textarea, select, button'
const onFormControl = (event: MouseEvent): boolean =>
  event.target instanceof Element && event.target.closest(FORM_CONTROLS) !== null

// Moves the caret to the pointer like a left click, but keeps a selection the pointer is inside
function placeCaret(editor: Editor, event: MouseEvent): void {
  const at = editor.view.posAtCoords({ left: event.clientX, top: event.clientY })
  if (!at) return
  const { doc, selection, tr } = editor.state
  const { $from, $to, from, to } = selection
  const keep = at.pos >= from && at.pos <= to && (isNodeSelection(selection) || ($from.sameParent($to) && $from.parent.isTextblock))
  if (!keep) editor.view.dispatch(tr.setSelection(Selection.near(doc.resolve(at.pos))))
}

// The table opens its own menu first and marks the event handled
export function openTextBoxMenu(event: MouseEvent, editor: Editor, place: TextBoxPlace): void {
  if (event.defaultPrevented || editor.isDestroyed || onFormControl(event)) return
  event.preventDefault()
  placeCaret(editor, event)
  const heading = headingAtCaret(editor)
  const hit: MenuHit = {
    editable: editor.isEditable,
    link: linkAtSelection(editor.state) !== null,
    heading: heading !== null,
    canCopyHeading: heading?.copyable ?? false,
    canCopyBox: isValidId(place.boxId),
    linkable: canLink(editor)
  }
  const items = textBoxMenuItems(hit, menuActions(editor, place), isMacPlatform())
  if (items.length === 0) return
  // The back gesture can destroy the editor while the menu is open
  const guarded = items.map((item) => ({
    ...item,
    onSelect: () => {
      if (!editor.isDestroyed) item.onSelect()
    }
  }))
  openContextMenu(event.clientX, event.clientY, guarded)
}
