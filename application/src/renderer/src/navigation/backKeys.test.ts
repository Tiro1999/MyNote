import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isBackGesture, startBackNavigation, type BackEvent } from './backKeys'
import { useNavigationStore } from './store'

const NO_MODIFIERS = { altKey: false, metaKey: false, ctrlKey: false, shiftKey: false }

function key(k: string, mods: Partial<BackEvent> = {}): BackEvent {
  return { type: 'keydown', key: k, ...NO_MODIFIERS, ...mods }
}

describe('isBackGesture', () => {
  it('is Alt+ArrowLeft on Windows and Linux only', () => {
    expect(isBackGesture(key('ArrowLeft', { altKey: true }), false)).toBe(true)
    expect(isBackGesture(key('ArrowLeft', { altKey: true }), true)).toBe(false)
  })

  it('is Meta+[ on macOS only', () => {
    expect(isBackGesture(key('[', { metaKey: true }), true)).toBe(true)
    expect(isBackGesture(key('[', { metaKey: true }), false)).toBe(false)
  })

  it('ignores extra modifiers and auto-repeat', () => {
    expect(isBackGesture(key('ArrowLeft', { altKey: true, shiftKey: true }), false)).toBe(false)
    expect(isBackGesture(key('ArrowLeft', { altKey: true, ctrlKey: true }), false)).toBe(false)
    expect(isBackGesture(key('ArrowLeft', { altKey: true, metaKey: true }), false)).toBe(false)
    expect(isBackGesture(key('[', { metaKey: true, altKey: true }), true)).toBe(false)
    expect(isBackGesture(key('ArrowLeft', { altKey: true, repeat: true }), false)).toBe(false)
    expect(isBackGesture(key('[', { metaKey: true, repeat: true }), true)).toBe(false)
  })

  it('is mouse button 3 on mouseup everywhere', () => {
    const up = { type: 'mouseup', button: 3, ...NO_MODIFIERS }
    expect(isBackGesture(up, false)).toBe(true)
    expect(isBackGesture(up, true)).toBe(true)
    expect(isBackGesture({ ...up, button: 0 }, false)).toBe(false)
    expect(isBackGesture({ ...up, type: 'mousedown' }, false)).toBe(false)
  })
})

describe('startBackNavigation', () => {
  const back = vi.fn<() => void>()
  let target: EventTarget
  let stop: () => void = () => undefined

  function dispatch(type: string, fields: Partial<BackEvent>): Event {
    const event = Object.assign(new Event(type, { cancelable: true }), NO_MODIFIERS, fields)
    target.dispatchEvent(event)
    return event
  }

  beforeEach(() => {
    target = new EventTarget()
    vi.stubGlobal('window', target)
    vi.stubGlobal('navigator', { platform: 'Win32' })
    back.mockClear()
    useNavigationStore.setState({ back })
  })

  afterEach(() => {
    stop()
    vi.unstubAllGlobals()
    useNavigationStore.setState(useNavigationStore.getInitialState(), true)
  })

  it('calls back and prevents the default on a back gesture, and stops listening when stopped', () => {
    stop = startBackNavigation()
    expect(dispatch('keydown', { key: 'ArrowLeft', altKey: true }).defaultPrevented).toBe(true)
    expect(dispatch('mouseup', { button: 3 }).defaultPrevented).toBe(true)
    expect(back).toHaveBeenCalledTimes(2)
    expect(dispatch('keydown', { key: 'ArrowLeft' }).defaultPrevented).toBe(false)
    expect(dispatch('mouseup', { button: 0 }).defaultPrevented).toBe(false)
    expect(back).toHaveBeenCalledTimes(2)
    stop()
    dispatch('keydown', { key: 'ArrowLeft', altKey: true })
    dispatch('mouseup', { button: 3 })
    expect(back).toHaveBeenCalledTimes(2)
  })

  it('reads the platform once at start', () => {
    vi.stubGlobal('navigator', { platform: 'MacIntel' })
    stop = startBackNavigation()
    vi.stubGlobal('navigator', { platform: 'Win32' })
    dispatch('keydown', { key: 'ArrowLeft', altKey: true })
    expect(back).not.toHaveBeenCalled()
    dispatch('keydown', { key: '[', metaKey: true })
    expect(back).toHaveBeenCalledTimes(1)
  })
})
