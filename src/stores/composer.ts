import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import type { AssetRole, StoredAsset, TextWatermark, VideoParams } from '@/types'
import { normalizeWatermark } from '@/lib/watermark'
import { defaultParams } from '@/config/options'
import { DEFAULT_MODEL, MODEL_META, fitModel, knownModel, paramsForInput } from '@/config/models'
import { useSettingsStore } from './settings'
import { getAssets, putAssets } from '@/db/repos'
import { generateId } from '@/lib/id'

const STORAGE_KEY = 'seedance-live:composer'

interface ComposerDraft {
  prompt: string
  params: VideoParams
  watermarkPreset?: TextWatermark
  assetIds: string[]
  activeMode?: 'REF_MODE' | 'KEYFRAME_MODE'
}

function loadDraft(): ComposerDraft {
  const defaultDraft: ComposerDraft = {
    prompt: '',
    params: defaultParams(),
    assetIds: [],
    activeMode: 'REF_MODE',
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return defaultDraft
    const parsed = JSON.parse(raw) as Partial<ComposerDraft>
    return {
      prompt: parsed.prompt ?? '',
      // 只记住样式，不恢复旧草稿中开启的水印。
      params: { ...defaultDraft.params, ...parsed.params, watermark: false, customWatermark: undefined },
      watermarkPreset: parsed.watermarkPreset,
      assetIds: Array.isArray(parsed.assetIds) ? parsed.assetIds : [],
      activeMode: parsed.activeMode === 'KEYFRAME_MODE' ? 'KEYFRAME_MODE' : 'REF_MODE',
    }
  } catch {
    return defaultDraft
  }
}

export const useComposerStore = defineStore('composer', () => {
  const prompt = ref('')
  const params = ref<VideoParams>(defaultParams())
  const assetIds = ref<string[]>([])
  // 已入库的素材对象缓存（id → asset），提交时用
  const assets = ref<StoredAsset[]>([])
  // 当前渲染模式（参考图 / 首尾帧），跨页面保留
  const activeMode = ref<'REF_MODE' | 'KEYFRAME_MODE'>('REF_MODE')

  // 恢复 localStorage 中的草稿
  const draft = loadDraft()
  const watermarkPreset = ref(normalizeWatermark(draft.watermarkPreset))
  prompt.value = draft.prompt
  // 供应商可能固定了不同的型号，恢复时不能先按草稿型号截短时长。
  params.value = draft.params
  assetIds.value = draft.assetIds
  activeMode.value = draft.activeMode ?? 'REF_MODE'

  const settings = useSettingsStore()
  const supportsProviderWatermark = computed(() => {
    const profile = settings.activeProfile
    if (profile.kind === 'seedance') return true
    const tpl = profile.custom
    if (!tpl) return false
    const fields = [tpl.submitBody, tpl.submitUrl, ...Object.values(tpl.submitHeaders ?? {})]
    return fields.some(value => /\{\{\s*watermark\s*\}\}/.test(value))
  })
  const renderParams = computed(() => {
    const profile = settings.activeProfile
    // 自定义模板的 model 是独立变量，不继承官方模型的编辑模式和参数约束。
    if (profile.kind === 'custom') {
      const fitted = fitModel(params.value, DEFAULT_MODEL)
      return { ...fitted, watermark: supportsProviderWatermark.value && fitted.watermark }
    }
    const model = knownModel(profile.model) ?? knownModel(params.value.model) ?? DEFAULT_MODEL
    return paramsForInput(fitModel(params.value, model), assets.value)
  })
  const modelMeta = computed(() => MODEL_META[renderParams.value.model])

  // 草稿持久化：拖动 duration 滑块等高频改动会触发 deep watch，故 debounce 300ms，
  // 避免每次改动都同步写 localStorage；页面关闭前再立即落盘一次防止丢失。
  let persistTimer: ReturnType<typeof setTimeout> | null = null
  function flushPersist() {
    if (persistTimer) {
      clearTimeout(persistTimer)
      persistTimer = null
    }
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          prompt: prompt.value, assetIds: assetIds.value, activeMode: activeMode.value,
          params: { ...params.value, watermark: false, customWatermark: undefined },
          watermarkPreset: watermarkPreset.value,
        }),
      )
    } catch (err) {
      console.warn('草稿持久化失败', err)
    }
  }
  function schedulePersist() {
    if (persistTimer) clearTimeout(persistTimer)
    persistTimer = setTimeout(flushPersist, 300)
  }

  watch(
    [prompt, params, assetIds, activeMode],
    schedulePersist,
    { deep: true },
  )

  if (typeof window !== 'undefined') {
    window.addEventListener('beforeunload', flushPersist)
  }

  // 刷新后从 IndexedDB 按 assetIds 水合 assets：localStorage 只存了 id，素材本体（含 blob）在 IDB
  let assetsHydrated = false
  async function initAssets() {
    if (assetsHydrated) return
    assetsHydrated = true
    if (!assetIds.value.length) return
    const stored = await getAssets(assetIds.value)
    const byId = new Map(stored.map((a) => [a.id, a]))
    // 按 assetIds 顺序恢复；DB 中已丢失的 id 顺带清理
    assets.value = assetIds.value
      .map((id) => byId.get(id))
      .filter((a): a is StoredAsset => !!a)
    assetIds.value = assets.value.map((a) => a.id)
  }

  function setPrompt(p: string) {
    prompt.value = p
  }

  function setActiveMode(mode: 'REF_MODE' | 'KEYFRAME_MODE') {
    activeMode.value = mode
  }

  function patchParams(patch: Partial<VideoParams>) {
    params.value = { ...params.value, ...patch }
  }

  function setWatermark(value: boolean | TextWatermark) {
    const customWatermark = typeof value === 'boolean' ? undefined : normalizeWatermark(value)
    if (customWatermark) watermarkPreset.value = { ...customWatermark }
    patchParams({ watermark: value === true, customWatermark })
  }

  function setModel(model: VideoParams['model']) {
    params.value = fitModel(params.value, model)
  }

  function assetQuota(role: AssetRole) {
    const limits = modelMeta.value.limits
    const max = { referenceImage: limits.images, referenceVideo: limits.videos, referenceAudio: limits.audios, firstFrame: 1, lastFrame: 1 }
    return { count: assets.value.filter(a => a.role === role).length, max: max[role] }
  }

  function canAddAsset(role: AssetRole) {
    const { count, max } = assetQuota(role)
    return count < max
  }

  function addAsset(asset: StoredAsset) {
    // 文件读取期间可能又添加了素材，写入草稿前复核名额。
    if (!canAddAsset(asset.role)) return false
    const last = asset.role === 'firstFrame' ? assets.value.findIndex(a => a.role === 'lastFrame') : -1
    const index = last === -1 ? assets.value.length : last
    assets.value.splice(index, 0, asset)
    assetIds.value.splice(index, 0, asset.id)
    return true
  }

  // 新引用仅替换草稿中的同一位置，历史任务仍使用原素材 ID。
  function replaceAsset(id: string, asset: StoredAsset) {
    const index = assets.value.findIndex(a => a.id === id)
    if (index < 0) return
    assets.value[index] = asset
    assetIds.value[index] = asset.id
  }

  async function swapKeyframes() {
    const frame = (role: AssetRole) => assets.value.find(a => a.role === role)
    const first = frame('firstFrame')
    const last = frame('lastFrame')
    if (!first && !last) return
    // 历史任务仍按原 ID 读取帧角色。只复制元数据，复用原 Blob 或远程引用。
    const swapped: StoredAsset[] = []
    if (last) swapped.push({ ...last, id: generateId(), role: 'firstFrame' })
    if (first) swapped.push({ ...first, id: generateId(), role: 'lastFrame' })
    await putAssets(swapped)
    if (first !== frame('firstFrame') || last !== frame('lastFrame')) return
    if (first) replaceAsset(first.id, swapped[0])
    if (last) replaceAsset(last.id, swapped[swapped.length - 1])
  }

  function removeAsset(id: string) {
    assets.value = assets.value.filter((a) => a.id !== id)
    assetIds.value = assetIds.value.filter((aid) => aid !== id)
    if (!assets.value.some(a => a.role === 'referenceVideo')) delete params.value.referenceTaskType
  }

  // 拖拽排序：拖到谁身上就和谁交换位置（双向对称）；同步 assetIds 顺序
  function swapAssets(fromId: string, toId: string) {
    if (fromId === toId) return
    const list = [...assets.value]
    const fromIdx = list.findIndex((a) => a.id === fromId)
    const toIdx = list.findIndex((a) => a.id === toId)
    if (fromIdx < 0 || toIdx < 0) return
    ;[list[fromIdx], list[toIdx]] = [list[toIdx], list[fromIdx]]
    assets.value = list
    assetIds.value = list.map((a) => a.id)
  }

  function clearAssets() {
    assets.value = []
    assetIds.value = []
    delete params.value.referenceTaskType
  }

  function clearAfterSubmit() {
    prompt.value = ''
    clearAssets()
  }

  // 续帧：用某 asset 作为首帧填充
  function setFirstFrame(asset: StoredAsset) {
    // 先记下旧首帧 id，再清 assets，否则 assets 一旦被过滤就再也无法对照清理 assetIds，留下孤儿 id
    const staleIds = new Set(assets.value.filter((a) => a.role === 'firstFrame').map((a) => a.id))
    assets.value = assets.value.filter((a) => a.role !== 'firstFrame')
    assetIds.value = assetIds.value.filter((id) => !staleIds.has(id))
    assets.value.push(asset)
    assetIds.value.push(asset.id)
    params.value = { ...params.value, returnLastFrame: true }
  }

  return {
    prompt,
    params,
    renderParams,
    modelMeta,
    assetIds,
    assets,
    activeMode,
    initAssets,
    setPrompt,
    setActiveMode,
    patchParams,
    watermarkPreset,
    supportsProviderWatermark,
    setWatermark,
    setModel,
    assetQuota,
    canAddAsset,
    addAsset,
    replaceAsset,
    swapKeyframes,
    removeAsset,
    swapAssets,
    clearAssets,
    clearAfterSubmit,
    setFirstFrame,
  }
})
