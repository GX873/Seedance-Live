import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useThemeStore } from '../theme'

describe('studio appearance', () => {
  const getItem = vi.fn<() => string | null>()
  const setItem = vi.fn()

  beforeEach(() => {
    setActivePinia(createPinia())
    vi.stubGlobal('localStorage', { getItem, setItem })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetAllMocks()
  })

  it('retains motion preferences but ignores retired palettes and decorations', () => {
    getItem.mockReturnValue(JSON.stringify({ themeId: 'sakura-pearl', sealSetId: 'all', transition: false }))
    expect(useThemeStore().$state).toMatchObject({ cover: 'summit', showCover: true, transition: false })
    expect(setItem).not.toHaveBeenCalled()
  })

  it.each(['{', 'null', '{"cover":"unknown"}'])('rejects invalid artwork preferences: %s', saved => {
    getItem.mockReturnValue(saved)
    expect(useThemeStore().cover).toBe('summit')
  })

  it('persists only studio appearance and restores it on a fresh load', async () => {
    const theme = useThemeStore()
    theme.cover = 'aurora'
    theme.showCover = false
    await nextTick()
    const prefs = { cover: 'aurora', showCover: false, transition: true }
    expect(setItem).toHaveBeenCalledWith('seedance-live:theme', JSON.stringify(prefs))
    setActivePinia(createPinia())
    getItem.mockReturnValue(JSON.stringify(prefs))
    expect(useThemeStore().$state).toMatchObject(prefs)
  })

  it('keeps changes in memory when storage is unavailable', async () => {
    const blocked = () => { throw new Error('storage blocked') }
    getItem.mockImplementation(blocked)
    setItem.mockImplementation(blocked)
    const theme = useThemeStore()
    theme.cover = 'sail'
    await nextTick()
    expect(theme.cover).toBe('sail')
  })
})
