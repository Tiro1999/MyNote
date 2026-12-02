import { createElement, type ReactElement } from 'react'
import { renderToString } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clampToViewport,
  closeContextMenu,
  MenuEntry,
  openContextMenu,
  useContextMenuStore,
  type ContextMenuItem
} from './ContextMenu'

describe('clampToViewport', () => {
  it('keeps the menu inside the viewport, 8 px from each edge', () => {
    expect(clampToViewport(790, 590, 100, 50, 800, 600)).toEqual({ x: 692, y: 542 })
    expect(clampToViewport(-5, -5, 100, 50, 800, 600)).toEqual({ x: 8, y: 8 })
    expect(clampToViewport(10, 10, 900, 700, 800, 600)).toEqual({ x: 8, y: 8 })
  })

  it('leaves a menu that fits where it is', () => {
    expect(clampToViewport(100, 200, 100, 50, 800, 600)).toEqual({ x: 100, y: 200 })
  })

  it('uses the given margin', () => {
    expect(clampToViewport(790, 590, 100, 50, 800, 600, 0)).toEqual({ x: 700, y: 550 })
  })
})

describe('context menu', () => {
  const rename: ContextMenuItem = { label: 'Rename', onSelect: vi.fn() }
  const remove: ContextMenuItem = { label: 'Delete', onSelect: vi.fn(), danger: true }

  beforeEach(() => closeContextMenu())

  it('opens at the given point with the given items', () => {
    openContextMenu(10, 20, [rename, remove])
    expect(useContextMenuStore.getState().menu).toEqual({ x: 10, y: 20, items: [rename, remove] })
  })

  it('keeps one menu at a time, so a new menu replaces the open one', () => {
    openContextMenu(10, 20, [rename])
    openContextMenu(30, 40, [remove])
    expect(useContextMenuStore.getState().menu).toEqual({ x: 30, y: 40, items: [remove] })
  })

  it('closes', () => {
    openContextMenu(10, 20, [rename])
    closeContextMenu()
    expect(useContextMenuStore.getState().menu).toBeNull()
  })
})

describe('MenuEntry', () => {
  it('shows the shortcut of an entry next to its label, in grey', () => {
    const html = renderToString(
      createElement(MenuEntry, { item: { label: 'Hyperlink…', shortcut: 'Ctrl+K', onSelect: vi.fn() } })
    )
    expect(html).toContain('Hyperlink…')
    expect(html).toMatch(/<span class="[^"]*text-gray-400[^"]*">Ctrl\+K<\/span>/)
  })

  it('shows no shortcut span for an entry without one', () => {
    expect(
      renderToString(createElement(MenuEntry, { item: { label: 'Rename', onSelect: vi.fn() } }))
    ).not.toContain('text-gray-400')
  })

  it('closes the menu before it runs the action, so the action may open the next one', () => {
    let menuDuringSelect: unknown = 'not selected'
    const onSelect = vi.fn(() => {
      menuDuringSelect = useContextMenuStore.getState().menu
    })
    const item: ContextMenuItem = { label: 'Rename', onSelect }
    openContextMenu(10, 20, [item])
    const button = MenuEntry({ item }) as ReactElement<{ onClick(): void }>
    button.props.onClick()
    expect(menuDuringSelect).toBeNull()
    expect(onSelect).toHaveBeenCalledOnce()
  })
})
