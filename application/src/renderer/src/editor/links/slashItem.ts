import type { SlashItem } from '../feature'
import { openHyperlinkMenu } from './HyperlinkMenu'

export const hyperlinkSlashItem: SlashItem = {
  id: 'hyperlink',
  title: 'Hyperlink',
  description: 'Link to a web page, a heading or a text box',
  icon: '🔗',
  keywords: ['link', 'url', 'web', 'heading', 'headline', 'text box', 'überschrift', 'verweis', 'textfeld'],
  run: (editor, range) => {
    editor.chain().focus().deleteRange(range).run()
    openHyperlinkMenu(editor)
  }
}
