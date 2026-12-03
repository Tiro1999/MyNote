import { describe, expect, it } from 'vitest'
import config from '../../../electron-builder'

// GitHub stores a release asset under this alphabet; anything else is renamed and breaks the update feed
const GITHUB_SAFE = /^[0-9A-Za-z._-]+$/

function fileName(pattern: string | null | undefined, ext: string, arch = 'x64'): string {
  return (pattern ?? '')
    .replace('${productName}', config.productName ?? '')
    .replace('${version}', '0.3.0')
    .replace('${arch}', arch)
    .replace('${ext}', ext)
}

describe('installer file names', () => {
  it('names the Windows installer exactly as latest.yml refers to it', () => {
    expect(fileName(config.nsis?.artifactName, 'exe')).toBe('MyNote-Setup-0.3.0.exe')
  })

  it('names the macOS images per architecture', () => {
    expect(fileName(config.dmg?.artifactName, 'dmg', 'x64')).toBe('MyNote-0.3.0-x64.dmg')
    expect(fileName(config.dmg?.artifactName, 'dmg', 'arm64')).toBe('MyNote-0.3.0-arm64.dmg')
  })

  it('names the Linux image', () => {
    expect(fileName(config.appImage?.artifactName, 'AppImage')).toBe('MyNote-0.3.0.AppImage')
  })

  it('uses only characters GitHub keeps, so the dot only starts the extension', () => {
    const names = [
      fileName(config.nsis?.artifactName, 'exe'),
      fileName(config.dmg?.artifactName, 'dmg', 'arm64'),
      fileName(config.appImage?.artifactName, 'AppImage')
    ]
    for (const name of names) expect(name, name).toMatch(GITHUB_SAFE)
  })
})
