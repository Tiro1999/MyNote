import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { IPC } from '@shared/ipc'
import { registeredListener } from '../ipc.testing'
import { MAX_CLIPBOARD_TEXT, registerClipboardIpc } from './clipboard'

const electron = vi.hoisted(() => ({
  app: { isPackaged: false },
  ipcMain: { handle: vi.fn() },
  clipboard: { writeText: vi.fn() }
}))
vi.mock('electron', () => electron)

const fromApp = { senderFrame: { url: 'http://localhost:5173/#/page' } }
const listenerFor = (channel: string): ReturnType<typeof registeredListener> =>
  registeredListener(electron.ipcMain.handle, channel)

beforeEach(() => {
  vi.stubEnv('ELECTRON_RENDERER_URL', 'http://localhost:5173/')
  vi.clearAllMocks()
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('clipboard IPC', () => {
  it('writes a string to the clipboard', () => {
    registerClipboardIpc()
    listenerFor(IPC.clipboard.writeText)(fromApp, 'mynote://box/b1?page=page:p1')
    expect(electron.clipboard.writeText).toHaveBeenCalledWith('mynote://box/b1?page=page:p1')
  })

  it('accepts exactly MAX_CLIPBOARD_TEXT characters', () => {
    registerClipboardIpc()
    listenerFor(IPC.clipboard.writeText)(fromApp, 'x'.repeat(MAX_CLIPBOARD_TEXT))
    expect(electron.clipboard.writeText).toHaveBeenCalledWith('x'.repeat(MAX_CLIPBOARD_TEXT))
  })

  it.each([[42], [null], [{}], ['x'.repeat(MAX_CLIPBOARD_TEXT + 1)]])(
    'rejects %j and writes nothing',
    (value) => {
      registerClipboardIpc()
      expect(() => listenerFor(IPC.clipboard.writeText)(fromApp, value)).toThrow(
        'Invalid clipboard text'
      )
      expect(electron.clipboard.writeText).not.toHaveBeenCalled()
    }
  )
})
