export function isMacPlatform(platform = globalThis.navigator?.platform ?? ''): boolean {
  return /^Mac/.test(platform)
}

// The label of a TipTap `Mod-<letter>` shortcut with one letter, e.g. `Mod-k`: Cmd on macOS, Ctrl elsewhere
export function modShortcut(letter: string, mac = isMacPlatform()): string {
  const upper = letter.toUpperCase()
  return mac ? `⌘${upper}` : `Ctrl+${upper}`
}
