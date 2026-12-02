import { afterEach, describe, expect, it, vi } from 'vitest'
import { copyText } from './clipboard'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('copyText', () => {
  it('hands the text to main', async () => {
    const writeText = vi.fn(() => Promise.resolve())
    vi.stubGlobal('window', { api: { clipboard: { writeText } } })
    await copyText('mynote://box/b1?page=page:p1')
    expect(writeText).toHaveBeenCalledExactlyOnceWith('mynote://box/b1?page=page:p1')
  })

  it('passes a failed write on to the caller', async () => {
    const writeText = vi.fn(() => Promise.reject(new Error('Invalid clipboard text')))
    vi.stubGlobal('window', { api: { clipboard: { writeText } } })
    await expect(copyText('x')).rejects.toThrow('Invalid clipboard text')
  })
})
