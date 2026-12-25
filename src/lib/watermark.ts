import type { TextWatermark, VideoParams } from '@/types'

export const WATERMARK_MAX_LENGTH = 64
export const DEFAULT_WATERMARK: TextWatermark = {
  text: 'Seedance Live', color: '#ffffff', size: 5, opacity: 80, x: 100, y: 100,
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

// Persisted drafts and imported tasks can come from older versions.
export function normalizeWatermark(value?: Partial<TextWatermark>): TextWatermark {
  const defaults = DEFAULT_WATERMARK
  const number = (key: 'size' | 'opacity' | 'x' | 'y', min = 0, max = 100) => {
    const n = value?.[key]
    return typeof n === 'number' && Number.isFinite(n) ? clamp(Math.round(n), min, max) : defaults[key]
  }
  return {
    text: typeof value?.text === 'string' ? value.text.slice(0, WATERMARK_MAX_LENGTH).trim() : defaults.text,
    color: typeof value?.color === 'string' && /^#[a-f\d]{6}$/i.test(value.color) ? value.color : defaults.color,
    size: number('size', 2, 20), opacity: number('opacity', 1), x: number('x'), y: number('y'),
  }
}

export function providerWatermark(params: VideoParams) {
  return params.watermark === true && !params.customWatermark
}

// The editor, video overlay and encoder use the same coordinates, excluding any letterboxing.
export function drawWatermark(ctx: CanvasRenderingContext2D, mark: TextWatermark) {
  const { width, height } = ctx.canvas
  const short = Math.min(width, height)
  const inset = short * 0.035
  const maxWidth = width - inset * 2
  const fontSize = short * mark.size / 100
  ctx.save()
  ctx.font = `600 ${fontSize}px "Segoe UI", "Microsoft YaHei", sans-serif`
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  const measured = ctx.measureText(mark.text).width
  const scale = Math.min(1, maxWidth / (measured || 1))
  const textWidth = measured * scale
  const textHeight = fontSize * scale
  const x = inset + (maxWidth - textWidth) * mark.x / 100
  const y = inset + (height - inset * 2 - textHeight) * mark.y / 100
  ctx.translate(x, y + textHeight / 2)
  ctx.scale(scale, scale)
  ctx.globalAlpha = mark.opacity / 100
  ctx.fillStyle = mark.color
  ctx.shadowColor = '#0009'
  ctx.shadowBlur = textHeight * 0.12
  ctx.shadowOffsetY = textHeight * 0.04
  ctx.fillText(mark.text, 0, 0)
  ctx.restore()
  return { x, y, textWidth, textHeight, inset }
}
