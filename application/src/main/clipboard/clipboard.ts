import { clipboard } from 'electron'
import { IPC } from '@shared/ipc'
import { handle } from '../ipc'

export const MAX_CLIPBOARD_TEXT = 2048

// The session blocks navigator.clipboard, see documentation/software/main/ipc.md
export function registerClipboardIpc(): void {
  handle(IPC.clipboard.writeText, (text: unknown) => {
    if (typeof text !== 'string' || text.length > MAX_CLIPBOARD_TEXT) {
      throw new Error('Invalid clipboard text')
    }
    clipboard.writeText(text)
  })
}
