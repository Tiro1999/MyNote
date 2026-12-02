import { describe, expect, it } from 'vitest'
import { isMacPlatform, modShortcut } from './shortcuts'

describe('shortcuts', () => {
  it('detects macOS from the platform string', () => {
    expect(isMacPlatform('MacIntel')).toBe(true)
    expect(isMacPlatform('Win32')).toBe(false)
    expect(isMacPlatform('Linux x86_64')).toBe(false)
    expect(isMacPlatform('')).toBe(false)
  })

  it('labels a Mod shortcut per platform', () => {
    expect(modShortcut('k', false)).toBe('Ctrl+K')
    expect(modShortcut('k', true)).toBe('⌘K')
  })
})
