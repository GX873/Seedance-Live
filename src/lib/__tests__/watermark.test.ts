import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_WATERMARK, drawWatermark, normalizeWatermark, WATERMARK_MAX_LENGTH } from '@/lib/watermark'

describe('watermark style', () => {
  it('normalizes untrusted presets and clamps percentages', () => {
    expect(normalizeWatermark({
      text: '  Studio  ', color: 'invalid', size: -1, opacity: 0, x: 101, y: 12.7,
    })).toEqual({ text: 'Studio', color: '#ffffff', size: 2, opacity: 1, x: 100, y: 13 })
    expect(normalizeWatermark({ size: 99, opacity: Infinity, x: NaN, y: -10 })).toMatchObject({
      size: 20, opacity: DEFAULT_WATERMARK.opacity, x: DEFAULT_WATERMARK.x, y: 0,
    })
    expect(normalizeWatermark({ text: '  ' }).text).toBe('')
    expect(normalizeWatermark({ text: 'x'.repeat(100) }).text).toHaveLength(WATERMARK_MAX_LENGTH)
  })

  it.each([[360, 640], [1920, 1080]])('keeps long text inside the %i x %i frame', (width, height) => {
    const ctx = {
      canvas: { width, height }, save: vi.fn(), restore: vi.fn(), translate: vi.fn(), scale: vi.fn(),
      measureText: () => ({ width: width * 2 }), fillText: vi.fn(),
    } as unknown as CanvasRenderingContext2D
    const mark = { ...DEFAULT_WATERMARK, text: 'long credit', x: 100, y: 100 }
    const box = drawWatermark(ctx, mark)
    expect(box.x).toBeCloseTo(box.inset)
    expect(box.x + box.textWidth).toBeCloseTo(width - box.inset)
    expect(box.y + box.textHeight).toBeCloseTo(height - box.inset)
    expect(ctx.fillText).toHaveBeenCalledWith(mark.text, 0, 0)
    expect(ctx.restore).toHaveBeenCalledOnce()
  })
})
