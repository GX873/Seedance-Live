import type { SeedanceModel, StoredAsset, VideoParams, VideoRatio, VideoResolution } from '@/types'

export const DEFAULT_MODEL = 'doubao-seedance-2.0'
export const SEEDANCE_25 = 'doubao-seedance-2-5-260628'
export const SEEDANCE_25_FLASH = 'doubao-seedance-2-5-flash-261115'
export const SEEDANCE_25_MAX_REQUEST_BYTES = 64 * 1024 * 1024

const legacy = {
  family: '2.0',
  maxDuration: 15,
  limits: { images: 9, videos: 3, audios: 3, videoMaxMB: 50, mediaSeconds: 15 },
} as const
const v25 = {
  family: '2.5',
  maxDuration: 30,
  limits: { images: 30, videos: 10, audios: 10, videoMaxMB: 200, mediaSeconds: 30 },
} as const

export interface ModelMeta {
  id: SeedanceModel
  label: string
  family: '2.0' | '2.5'
  maxDuration: number
  limits: { images: number; videos: number; audios: number; videoMaxMB: number; mediaSeconds: number }
  resolutions: readonly VideoResolution[]
  face?: boolean
}

const standard = ['480p', '720p', '1080p', '4K'] as const
const fast = ['480p', '720p', '4K'] as const

export const MODEL_META: Record<SeedanceModel, ModelMeta> = {
  [SEEDANCE_25]: {
    ...v25, id: SEEDANCE_25, label: 'Seedance 2.5', resolutions: standard,
  },
  [SEEDANCE_25_FLASH]: {
    ...v25, id: SEEDANCE_25_FLASH, label: 'Seedance 2.5 Flash', resolutions: ['480p', '720p'],
    limits: { ...v25.limits, images: 10, videos: 5, audios: 5 },
  },
  [DEFAULT_MODEL]: {
    ...legacy, id: DEFAULT_MODEL, label: 'Seedance 2.0', resolutions: standard,
  },
  'doubao-seedance-2.0-fast': {
    ...legacy, id: 'doubao-seedance-2.0-fast', label: 'Seedance 2.0 Fast', resolutions: fast,
  },
  'doubao-seedance-2.0-face': {
    ...legacy, id: 'doubao-seedance-2.0-face', label: 'Seedance 2.0 Face', resolutions: standard, face: true,
  },
  'doubao-seedance-2.0-fast-face': {
    ...legacy, id: 'doubao-seedance-2.0-fast-face', label: 'Seedance 2.0 Fast Face', resolutions: fast, face: true,
  },
}

export const MODEL_LIST = Object.values(MODEL_META)

export function knownModel(id?: string): SeedanceModel | undefined {
  if (typeof id !== 'string') return undefined
  const key = id.replace(/^dreamina-seedance-2-5-/, 'doubao-seedance-2-5-')
  return MODEL_LIST.find(model => model.id === key)?.id
}

export function ratiosForModel(model: SeedanceModel): VideoRatio[] {
  const base: VideoRatio[] = ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9']
  return MODEL_META[model].face ? base : [...base, 'adaptive']
}

export function fitModel(params: VideoParams, model: SeedanceModel): VideoParams {
  const meta = MODEL_META[model]
  const next = { ...params, model }
  if (!meta.resolutions.includes(next.resolution)) next.resolution = '720p'
  if (!ratiosForModel(model).includes(next.ratio)) next.ratio = '16:9'
  if (next.duration > meta.maxDuration) next.duration = meta.maxDuration
  if (meta.family === '2.0') {
    if (next.duration === -1) next.duration = 5
    delete next.referenceTaskType
  }
  return next
}

export function needsAdaptiveRatio(params: VideoParams, assets: StoredAsset[]): boolean {
  return MODEL_META[params.model].family === '2.5' && (
    params.referenceTaskType === 'edit' || params.referenceTaskType === 'extend' ||
    assets.some(a => a.role === 'firstFrame' || a.role === 'lastFrame')
  )
}

// 仅对实际提交的参数施加任务约束，移除素材后仍可恢复草稿中的画幅和时长。
export function paramsForInput(params: VideoParams, assets: StoredAsset[]): VideoParams {
  const next = { ...params }
  if (MODEL_META[next.model]?.family === '2.5') {
    if (!assets.some(a => a.role === 'referenceVideo')) delete next.referenceTaskType
    if (needsAdaptiveRatio(next, assets)) next.ratio = 'adaptive'
    if (next.referenceTaskType === 'edit') next.duration = -1
    delete next.seed
  }
  return next
}

// 比例 → 撑高用的 paddingBottom 百分比，实现基于宽度的自适应高度
const RATIO_PADDING_TOP: Record<VideoRatio, string> = {
  '16:9': '56.25%',
  '9:16': '177.77%',
  '1:1': '100%',
  '4:3': '75%',
  '3:4': '133.33%',
  '21:9': '42.85%',
  adaptive: '56.25%',
}

/** 将视频比例转换为 padding-top 百分比，用于按宽度自适应高度的缩略图容器。 */
export function ratioToPaddingTop(ratio: VideoRatio): string {
  return RATIO_PADDING_TOP[ratio] ?? '56.25%'
}
