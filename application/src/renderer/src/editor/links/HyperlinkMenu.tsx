import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Editor } from '@tiptap/core'
import { create } from 'zustand'
import { useNavigationStore } from '@renderer/navigation'
import { buttonClass, clampToViewport } from '@renderer/ui'
import {
  applyHyperlink,
  canLink,
  menuSelection,
  menuStart,
  targetHint,
  type HyperlinkResult,
  type MenuForm,
  type MenuStart,
  type MenuTab
} from './hyperlinkForm'

// The menu opens this far below the caret
const CARET_GAP = 4

type MenuError = Exclude<HyperlinkResult, 'done'>

const ERRORS: Record<MenuError, string> = {
  'web-invalid': 'Enter a web address or a mailto: link.',
  'internal-invalid': 'Paste a heading or text box link: right-click a heading or a text box and choose Copy …',
  'label-missing': 'Enter a label.'
}

const TABS: { tab: MenuTab; title: string; placeholder: string }[] = [
  { tab: 'web', title: 'Web', placeholder: 'https://…' },
  { tab: 'internal', title: 'Internal', placeholder: 'mynote://…' }
]

const inputClass =
  'w-full rounded-sm border border-gray-300 bg-white px-2 py-1 text-sm outline-hidden focus:border-blue-400 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100'

interface OpenMenu {
  editor: Editor
  start: MenuStart
  x: number
  y: number
  seq: number
}

export const useHyperlinkMenuStore = create<{ menu: OpenMenu | null }>(() => ({ menu: null }))
let opened = 0

// Also the destroy listener: the back gesture can switch the page and destroy the editor while its menu is open
function dropMenu(): void {
  useHyperlinkMenuStore.getState().menu?.editor.off('destroy', dropMenu)
  useHyperlinkMenuStore.setState({ menu: null })
}

// A read-only text box must stay unchanged, so it gets no menu, and neither does a place without links
export function openHyperlinkMenu(editor: Editor): void {
  if (editor.isDestroyed || !editor.isEditable || !canLink(editor)) return
  dropMenu()
  const { state, view } = editor
  const start = menuStart(menuSelection(state), useNavigationStore.getState().copied)
  const caret = view.coordsAtPos(state.selection.to)
  editor.on('destroy', dropMenu)
  useHyperlinkMenuStore.setState({ menu: { editor, start, x: caret.left, y: caret.bottom + CARET_GAP, seq: ++opened } })
}

export function closeHyperlinkMenu(): void {
  const editor = useHyperlinkMenuStore.getState().menu?.editor
  dropMenu()
  if (editor && !editor.isDestroyed) editor.commands.focus()
}

// OK and Remove; on an editor destroyed meanwhile or where no link fits nothing changes and the menu just closes
export function submitHyperlink(editor: Editor, form: MenuForm, start: MenuStart): HyperlinkResult {
  if (editor.isDestroyed || !canLink(editor)) return 'done'
  const result = applyHyperlink(editor, form, start)
  const { copied, takeCopied } = useNavigationStore.getState()
  if (result === 'done' && form.tab === 'internal' && form.target.trim() === copied?.link) takeCopied()
  return result
}

interface MenuProps {
  editor: Editor
  start: MenuStart
  onClose: () => void
}

export function HyperlinkMenu({ editor, start, onClose }: MenuProps): React.JSX.Element {
  const id = useId()
  const copied = useNavigationStore((state) => state.copied)
  const [tab, setTab] = useState(start.tab)
  const [label, setLabel] = useState(start.label)
  // Each tab keeps its own target
  const [targets, setTargets] = useState<Record<MenuTab, string>>(() => ({
    web: '',
    internal: '',
    [start.tab]: start.target
  }))
  const [error, setError] = useState<MenuError | null>(null)
  const target = targets[tab]
  const hint = tab === 'internal' ? targetHint(target, copied) : null

  const submit = (form: MenuForm): void => {
    const result = submitHyperlink(editor, form, start)
    if (result === 'done') onClose()
    else setError(result)
  }

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        submit({ tab, label, target })
      }}
    >
      <p className="text-xs font-semibold text-gray-500 dark:text-gray-400">Hyperlink</p>
      <div role="tablist" className="flex gap-1">
        {TABS.map((entry) => (
          <button
            key={entry.tab}
            type="button"
            role="tab"
            aria-selected={entry.tab === tab}
            className={`rounded-sm px-2 py-0.5 text-xs font-medium ${
              entry.tab === tab
                ? 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300'
                : 'text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800'
            }`}
            onClick={() => {
              setTab(entry.tab)
              setError(null)
            }}
          >
            {entry.title}
          </button>
        ))}
      </div>
      <label htmlFor={`${id}-label`} className="text-xs text-gray-600 dark:text-gray-300">
        Label
      </label>
      <input
        id={`${id}-label`}
        autoFocus={!start.label}
        value={label}
        onChange={(e) => {
          setLabel(e.target.value)
          setError(null)
        }}
        className={inputClass}
      />
      <label htmlFor={`${id}-target`} className="text-xs text-gray-600 dark:text-gray-300">
        Target
      </label>
      <input
        id={`${id}-target`}
        autoFocus={Boolean(start.label)}
        value={target}
        placeholder={TABS.find((entry) => entry.tab === tab)?.placeholder}
        onChange={(e) => {
          setTargets({ ...targets, [tab]: e.target.value })
          setError(null)
        }}
        className={inputClass}
      />
      {hint && <p className="text-xs text-gray-500 dark:text-gray-400">{hint}</p>}
      {error && (
        <p role="alert" className="text-xs text-red-600 dark:text-red-400">
          {ERRORS[error]}
        </p>
      )}
      <div className="flex justify-end gap-2">
        {start.editing && (
          <button type="button" className={buttonClass.secondary} onClick={() => submit({ tab, label, target: '' })}>
            Remove
          </button>
        )}
        <button type="submit" className={buttonClass.primary}>
          OK
        </button>
      </div>
    </form>
  )
}

function MenuPanel({ menu }: { menu: OpenMenu }): React.JSX.Element {
  const panelRef = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState({ x: menu.x, y: menu.y })

  useLayoutEffect(() => {
    const rect = panelRef.current?.getBoundingClientRect()
    if (!rect) return
    setPosition(clampToViewport(menu.x, menu.y, rect.width, rect.height, window.innerWidth, window.innerHeight))
  }, [menu])

  useEffect(() => {
    // An outside press does not take the focus back, so the focus stays where the press put it
    const closeOnOutsidePointer = (e: PointerEvent): void => {
      if (!panelRef.current?.contains(e.target as Node)) dropMenu()
    }
    const closeOnEscape = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') closeHyperlinkMenu()
    }
    window.addEventListener('pointerdown', closeOnOutsidePointer, true)
    window.addEventListener('keydown', closeOnEscape, true)
    return () => {
      window.removeEventListener('pointerdown', closeOnOutsidePointer, true)
      window.removeEventListener('keydown', closeOnEscape, true)
    }
  }, [])

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Hyperlink"
      className="fixed z-50 w-80 rounded-lg border border-gray-200 bg-white p-3 shadow-xl dark:border-gray-700 dark:bg-gray-900"
      style={{ left: position.x, top: position.y }}
    >
      <HyperlinkMenu editor={menu.editor} start={menu.start} onClose={closeHyperlinkMenu} />
    </div>,
    document.body
  )
}

// Keyed per opening, so every menu starts with a fresh form
export function HyperlinkMenuHost(): React.JSX.Element | null {
  const menu = useHyperlinkMenuStore((state) => state.menu)
  return menu ? <MenuPanel key={menu.seq} menu={menu} /> : null
}
