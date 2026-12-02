import { parseInternalLink } from '@renderer/navigation'
import { HAS_SCHEME, isAllowedExternalUrl, normalizeLinkInput } from '@shared/links'

// The URL a link input stands for, or null when the allowlist rejects it
export function allowedLinkUrl(input: string): string | null {
  const url = normalizeLinkInput(input)
  return isAllowedExternalUrl(url) ? url : null
}

// An href with a scheme must pass as written, so the DOM never holds another URL than the checked one
export function isLinkHref(href: string): boolean {
  if (parseInternalLink(href) !== null) return true
  return allowedLinkUrl(href) !== null && (isAllowedExternalUrl(href) || !HAS_SCHEME.test(href.trim()))
}
