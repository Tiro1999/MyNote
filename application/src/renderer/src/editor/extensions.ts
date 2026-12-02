import type { AnyExtension } from '@tiptap/core'
import { TableKit } from '@tiptap/extension-table'
import TextAlign from '@tiptap/extension-text-align'
import StarterKit from '@tiptap/starter-kit'
import { legacyNodes } from './blocks/legacy'
import type { EditorFeature } from './feature'
import { isLinkHref } from './links/allowedLinkUrl'
import { HeadingId } from './links/headingId'
import { HyperlinkKeys } from './links/hyperlinkKeys'
import { linkGuard } from './links/link'
import { SlashCommand } from './slash-command/SlashCommand'

// A link mark loaded without href hands over null
const isAllowedUri = (url: string | null): boolean => typeof url === 'string' && isLinkHref(url)

export function buildExtensions(features: EditorFeature[]): AnyExtension[] {
  return [
    // Clicks go through linkGuard, so Link must not open them; no protocols entry, so mynote: text is never autolinked
    StarterKit.configure({ link: { openOnClick: false, isAllowedUri } }),
    TextAlign.configure({ types: ['heading', 'paragraph'] }),
    TableKit.configure({ table: false }),
    ...legacyNodes,
    HeadingId,
    linkGuard,
    HyperlinkKeys,
    SlashCommand.configure({ items: features.flatMap((feature) => feature.slashItems) }),
    ...features.flatMap((feature) => feature.extensions)
  ]
}
