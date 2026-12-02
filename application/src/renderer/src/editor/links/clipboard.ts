// Main writes the clipboard, because the session blocks navigator.clipboard
export function copyText(text: string): Promise<void> {
  return window.api.clipboard.writeText(text)
}
