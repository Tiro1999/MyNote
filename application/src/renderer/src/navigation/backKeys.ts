import { isMacPlatform } from '@renderer/ui'
import { useNavigationStore } from './store'

/** The fields of a keyboard or mouse event that tell a back gesture. */
export interface BackEvent {
  type: string
  key?: string
  button?: number
  altKey: boolean
  metaKey: boolean
  ctrlKey: boolean
  shiftKey: boolean
  repeat?: boolean
}

// The "back" side button of a mouse
const MOUSE_BACK_BUTTON = 3

// Alt+ArrowLeft only off macOS, where Option+ArrowLeft moves the caret by a word
export function isBackGesture(e: BackEvent, mac: boolean): boolean {
  if (e.type === 'mouseup') return e.button === MOUSE_BACK_BUTTON
  if (e.type !== 'keydown' || e.repeat || e.ctrlKey || e.shiftKey) return false
  if (mac) return e.key === '[' && e.metaKey && !e.altKey
  return e.key === 'ArrowLeft' && e.altKey && !e.metaKey
}

// Listens on window until the returned function stops it; the platform is read once here
export function startBackNavigation(): () => void {
  const mac = isMacPlatform()
  const onEvent = (e: KeyboardEvent | MouseEvent): void => {
    if (!isBackGesture(e, mac)) return
    e.preventDefault()
    useNavigationStore.getState().back()
  }
  window.addEventListener('keydown', onEvent)
  window.addEventListener('mouseup', onEvent)
  return () => {
    window.removeEventListener('keydown', onEvent)
    window.removeEventListener('mouseup', onEvent)
  }
}
