import type { AssetRole, ProviderProfile, SeedanceModel, StoredAsset, VideoParams } from '@/types'
import { exceedsImageLimit, imagePadding } from './seedanceImage'
import { isVideoSource } from './referenceVideo'
import { DEFAULT_MODEL, MODEL_META, SEEDANCE_25_MAX_REQUEST_BYTES, needsAdaptiveRatio } from '@/config/models'
import { DURATION_MIN, PROMPT_MAX } from '@/config/options'
import { useI18nStore } from '@/stores/i18n'

export function validateTask(params: VideoParams, prompt: string, assets: StoredAsset[], provider: ProviderProfile['kind'] = 'seedance'): string[] {
  const { t } = useI18nStore()
  const errors: string[] = []
  const meta = MODEL_META[params.model]
  const p = prompt.trim()

  if (!p) errors.push(t('validate.promptEmpty'))
  if (p.length > PROMPT_MAX) errors.push(t('validate.promptTooLong', { n: PROMPT_MAX }))
  errors.push(...validateAssets(assets, params.model, provider))

  if (!meta.resolutions.includes(params.resolution)) {
    errors.push(t('validate.modelResolution', { label: meta.label, res: params.resolution }))
  }
  const automatic = meta.family === '2.5' && params.duration === -1
  if (!automatic && (!Number.isInteger(params.duration) || params.duration < DURATION_MIN || params.duration > meta.maxDuration)) {
    errors.push(t('validate.durationRange', { min: DURATION_MIN, max: meta.maxDuration }))
  }
  if (needsAdaptiveRatio(params, assets) && params.ratio !== 'adaptive') errors.push(t('validate.adaptiveRequired'))
  if (params.referenceTaskType === 'edit' || params.referenceTaskType === 'extend') {
    const videos = assets.filter(a => a.role === 'referenceVideo')
    if (!videos.length || meta.family !== '2.5') errors.push(t('validate.referenceVideoRequired'))
    if (params.referenceTaskType === 'edit') {
      if (!automatic) errors.push(t('validate.editAutoDuration'))
      // 多视频时由模型确定编辑目标；仅在所有候选均不符合时拒绝。
      if (videos.length && videos.every(a => a.durationMs != null && a.durationMs < 4000)) {
        errors.push(t('validate.editSourceDuration'))
      }
    }
  }
  return errors
}

export function validateAssets(assets: StoredAsset[], model: SeedanceModel = DEFAULT_MODEL, provider: ProviderProfile['kind'] = 'seedance'): string[] {
  const { t } = useI18nStore()
  const errors: string[] = []
  const { family, limits } = MODEL_META[model]
  const is25 = family === '2.5'
  const byRole = (role: AssetRole) => assets.filter(a => a.role === role)
  const images = byRole('referenceImage')
  const videos = byRole('referenceVideo')
  const audios = byRole('referenceAudio')
  const first = byRole('firstFrame')
  const last = byRole('lastFrame')

  if (images.length > limits.images) errors.push(t('validate.imagesMax', { n: limits.images }))
  if (videos.length > limits.videos) errors.push(t('validate.videosMax', { n: limits.videos }))
  if (audios.length > limits.audios) errors.push(t('validate.audiosMax', { n: limits.audios }))

  const mb = 1024 * 1024
  const allImages = assets.filter(a => a.kind === 'image')
  if ((is25 ? allImages : images).some(a => exceedsImageLimit(a.size, is25))) errors.push(t('validate.imageSize'))
  if (provider === 'seedance') {
    if (videos.some(a => !isVideoSource(a.sourceUrl))) errors.push(t('validate.videoSource'))
    for (const asset of allImages) {
      const padding = imagePadding(asset)
      if (padding?.error) {
        const message = t(padding.error)
        if (!errors.includes(message)) errors.push(message)
      }
    }
  }
  if (videos.some(a => a.size > limits.videoMaxMB * mb)) errors.push(t('validate.videoSize', { n: limits.videoMaxMB }))
  if (audios.some(a => a.size > 15 * mb)) errors.push(t('validate.audioSize'))
  // 旧草稿中的本地视频在官方接口下需要换成引用，不会计入 Base64 体积。
  const encodedBytes = assets.reduce((sum, a) => {
    if (a.sourceUrl || (provider === 'seedance' && a.role === 'referenceVideo')) return sum
    return sum + 4 * Math.ceil(a.size / 3)
  }, 0)
  if (is25 && encodedBytes >= SEEDANCE_25_MAX_REQUEST_BYTES) errors.push(t('validate.requestSize'))

  const max = limits.mediaSeconds
  const invalidDuration = (a: StoredAsset) => a.durationMs != null && (a.durationMs < 2000 || a.durationMs > max * 1000)
  const totalMs = (items: StoredAsset[]) => items.reduce((sum, a) => sum + (a.durationMs ?? 0), 0)
  if (videos.some(invalidDuration)) errors.push(t('validate.videoDuration', { max }))
  if (is25 && audios.some(invalidDuration)) errors.push(t('validate.audioDuration', { max }))
  if (totalMs(videos) > max * 1000) errors.push(t('validate.videoTotalDuration', { max }))
  if (totalMs(audios) > max * 1000) errors.push(t('validate.audioTotalDuration', { max }))

  if (is25 && last.length && !first.length) errors.push(t('validate.firstFrameRequired'))
  if ((first.length || last.length) && (videos.length || audios.length || (is25 && images.length))) {
    errors.push(t(is25 ? 'validate.frameReferenceMutex' : 'validate.frameMutex'))
  }
  if (!is25 && audios.length && !images.length && !videos.length && !first.length && !last.length) {
    errors.push(t('validate.audioNeedsCompanion'))
  }
  return errors
}
