import { useI18nStore } from '@/stores/i18n'
import type { StoredAsset, VideoTask } from '@/types'
import { isDirectUrl } from './blob'

type ImageSize = Pick<StoredAsset, 'width' | 'height' | 'sourceUrl'>

export function exceedsImageLimit(bytes: number, is25: boolean) {
  const limit = 30 * 1024 * 1024
  return is25 ? bytes >= limit : bytes > limit
}

// 提交接口允许 0.39，但生成阶段要求 0.40–2.50。两边都按 2/5 向上取整。
export function imagePadding({ width, height, sourceUrl }: ImageSize) {
  if (!width || !height) return null
  const targetWidth = Math.max(width, Math.ceil(height * 2 / 5))
  const targetHeight = Math.max(height, Math.ceil(width * 2 / 5))
  if (targetWidth === width && targetHeight === height) return null
  if (sourceUrl && isDirectUrl(sourceUrl)) return { error: 'validate.remoteImageRatio' } as const
  // 极长的窄图可能只占几 KB，但补边后的 RGBA 画布会耗尽内存。
  if (targetWidth * targetHeight > 32 * 1024 * 1024) return { error: 'validate.paddingTooLarge' } as const
  return { width: targetWidth, height: targetHeight }
}

export async function loadImage(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    if (!image.naturalWidth || !image.naturalHeight) throw new Error()
    return image
  } catch {
    throw new Error(useI18nStore().t('validate.imageDecode'))
  } finally {
    URL.revokeObjectURL(url)
  }
}

// 历史任务和续帧素材可能没有尺寸。以实际图片为准，只转换提交副本。
export async function prepareSeedanceImage(blob: Blob, is25: boolean): Promise<Blob> {
  const image = await loadImage(blob)
  const { naturalWidth: width, naturalHeight: height } = image
  const padding = imagePadding({ width, height })
  if (!padding) return blob
  const { t } = useI18nStore()
  if (padding.error) throw new Error(t(padding.error))

  const canvas = document.createElement('canvas')
  let output: Blob | null
  try {
    canvas.width = padding.width
    canvas.height = padding.height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error()
    const x = Math.floor((padding.width - width) / 2)
    const y = Math.floor((padding.height - height) / 2)
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, padding.width, padding.height)
    ctx.clearRect(x, y, width, height)
    ctx.drawImage(image, x, y)
    const mime = blob.type === 'image/jpeg' || blob.type === 'image/webp' ? blob.type : 'image/png'
    output = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, mime, 0.96))
    if (!output?.size) throw new Error()
  } catch {
    throw new Error(t('validate.imagePaddingFailed'))
  } finally {
    canvas.width = canvas.height = 0
  }
  if (exceedsImageLimit(output.size, is25)) throw new Error(t('validate.paddedImageSize'))
  return output
}

// 同时适配原生错误和中转服务嵌套在 message 字符串里的错误，保留原始日志。
export function imageRatioHint({ error, providerKind }: Pick<VideoTask, 'error' | 'providerKind'>): string | undefined {
  if (providerKind !== 'seedance' || !error) return
  const match = error.match(/expected the aspect ratio to be between (\d+(?:\.\d+)?) and (\d+(?:\.\d+)?),?\s+but received image with aspect ratio:\s*(\d+(?:\.\d+)?)/i)
    ?? error.match(/invalid image ratio,?\s*should be in\s*\[\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*\],?\s*ratio:\s*(\d+(?:\.\d+)?)/i)
  if (match) return useI18nStore().t('error.imageRatio', { min: match[1], max: match[2], actual: match[3] })
}
