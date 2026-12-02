type Cleanup = (() => void) | void

interface EffectCell {
  deps: readonly unknown[] | null
  cleanup: Cleanup
}

let slots: unknown[] = []
let effects: EffectCell[] = []
let index = 0

function slot<T>(init: () => T): T {
  const at = index++
  if (!(at in slots)) slots[at] = init()
  return slots[at] as T
}

const sameDeps = (before: readonly unknown[] | null, after: readonly unknown[] | undefined): boolean =>
  before !== null && after !== undefined && after.every((dep, at) => Object.is(dep, before[at]))

// A stand-in for React's hooks: a test calls a component function itself and its state survives between calls
export const hooks = {
  useRef<T>(value: T): { current: T } {
    return slot(() => ({ current: value }))
  },
  useState<T>(value: T): [T, (next: T) => void] {
    const cell = slot(() => {
      const state: [T, (next: T) => void] = [value, (next) => void (state[0] = next)]
      return state
    })
    return [cell[0], cell[1]]
  },
  useMemo<T>(create: () => T, deps: readonly unknown[]): T {
    const cell = slot(() => ({ value: undefined as T | undefined, deps: null as readonly unknown[] | null }))
    if (!sameDeps(cell.deps, deps)) Object.assign(cell, { value: create(), deps })
    return cell.value as T
  },
  useCallback<T>(callback: T, deps: readonly unknown[]): T {
    return hooks.useMemo(() => callback, deps)
  },
  // Runs the effect during the render call whenever its deps changed; unmount runs the cleanups
  useEffect(effect: () => Cleanup, deps?: readonly unknown[]): void {
    const cell = slot(() => {
      const created: EffectCell = { deps: null, cleanup: undefined }
      effects.push(created)
      return created
    })
    if (sameDeps(cell.deps, deps)) return
    cell.cleanup?.()
    cell.deps = deps ?? null
    cell.cleanup = effect()
  },
  render<P, R>(component: (props: P) => R, props: P): R {
    index = 0
    return component(props)
  },
  unmount(): void {
    for (const cell of effects) cell.cleanup?.()
    hooks.reset()
  },
  reset(): void {
    slots = []
    effects = []
    index = 0
  }
}
