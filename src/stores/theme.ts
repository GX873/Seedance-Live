import { defineStore } from 'pinia'
import { ref, watch } from 'vue'
import { ARTWORKS, type Artwork } from '@/config/themes'

const STORAGE_KEY = 'seedance-live:theme'

// 旧版的主题与刻印不再应用。只恢复已知的本地封面和动效偏好。
function loadPrefs() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}')
    return {
      cover: ARTWORKS.find(id => id === saved?.cover) ?? ARTWORKS[0],
      showCover: saved?.showCover !== false,
      transition: saved?.transition !== false,
    }
  } catch {
    return { cover: ARTWORKS[0], showCover: true, transition: true }
  }
}

export const useThemeStore = defineStore('theme', () => {
  const prefs = loadPrefs()
  const cover = ref<Artwork>(prefs.cover)
  const showCover = ref(prefs.showCover)
  const transition = ref(prefs.transition)
  watch([cover, showCover, transition], ([cover, showCover, transition]) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ cover, showCover, transition }))
    } catch { /* 在禁用本地存储的浏览器中保留本次选择 */ }
  })
  return { cover, showCover, transition }
})
