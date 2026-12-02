import { Extension } from '@tiptap/core'
import { openHyperlinkMenu } from './HyperlinkMenu'

// Mod is Ctrl on Windows and Linux, Cmd on macOS; it works only in a focused text box
export const HyperlinkKeys = Extension.create({
  name: 'hyperlinkKeys',

  addKeyboardShortcuts() {
    return {
      'Mod-k': () => {
        openHyperlinkMenu(this.editor)
        return true
      }
    }
  }
})
