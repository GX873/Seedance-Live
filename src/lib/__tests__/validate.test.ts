import { describe, it, expect, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { validateAssets, validateTask } from '@/lib/validate'
import { SEEDANCE_25, SEEDANCE_25_FLASH } from '@/config/models'
import { defaultParams } from '@/config/options'
import type { StoredAsset, VideoParams } from '@/types'

// validateTask/validateAssets 内部经 i18n store 翻译文案，需活跃 Pinia
beforeEach(() => setActivePinia(createPinia()))

function asset(overrides: Partial<StoredAsset>): StoredAsset {
  return {
    id: 'a1',
    role: 'referenceImage',
    kind: 'image',
    blobId: 'b1',
    name: 'x.png',
    mime: 'image/png',
    size: 100,
    createdAt: 0,
    ...overrides,
  }
}

describe('validateTask', () => {
  it('基本文生视频通过', () => {
    const params: VideoParams = { ...defaultParams() }
    expect(validateTask(params, '一只猫在奔跑', [])).toEqual([])
  })

  it('空提示词报错', () => {
    expect(validateTask(defaultParams(), '   ', [])).toContain('提示词不能为空')
  })

  it('首尾帧与参考视频互斥', () => {
    const params = defaultParams()
    const assets = [
      asset({ id: '1', role: 'firstFrame' }),
      asset({ id: '2', role: 'referenceVideo', kind: 'video', mime: 'video/mp4', durationMs: 3000 }),
    ]
    const errors = validateTask(params, 'test', assets)
    expect(errors.some((e) => e.includes('不能同时使用'))).toBe(true)
  })

  it('仅官方接口拦截本地视频及无效引用，远程视频时长未知不误判', () => {
    const local = asset({ role: 'referenceVideo', kind: 'video', mime: 'video/mp4' })
    const inline = { ...local, sourceUrl: 'data:video/mp4;base64,AA==' }
    expect(validateAssets([local, inline])).toEqual([expect.stringContaining('公网链接')])
    expect(validateAssets([local], defaultParams().model, 'custom')).toEqual([])
    const large = { ...local, size: 50 * 1024 * 1024 }
    expect(validateAssets([large], SEEDANCE_25)).toEqual([expect.stringContaining('公网链接')])
    expect(validateAssets([large], SEEDANCE_25, 'custom')).toEqual([expect.stringContaining('64 MB')])
    const params = { ...defaultParams(SEEDANCE_25), duration: -1, ratio: 'adaptive', referenceTaskType: 'edit' } as const
    expect(validateTask(params, 'x', [{ ...local, blobId: '', sourceUrl: 'asset://clip-01' }])).toEqual([])
  })

  it('图片、音频和帧图支持本地文件与远程引用，拒绝无效来源', () => {
    for (const role of ['referenceImage', 'referenceAudio', 'firstFrame', 'lastFrame'] as const) {
      const local = asset({ role, kind: role === 'referenceAudio' ? 'audio' : 'image' })
      const check = (input: StoredAsset) => validateAssets(role === 'lastFrame' ? [asset({ role: 'firstFrame' }), input] : [input], SEEDANCE_25)
      expect(check(local)).toEqual([])
      for (const sourceUrl of ['asset://a-1', 'https://cdn.example.invalid/asset?part=2&part=1']) {
        expect(check({ ...local, sourceUrl, blobId: '', size: 0 })).toEqual([])
      }
      for (const sourceUrl of ['', 'asset://', 'http://10.0.0.5/media', 'data:audio/wav;base64,AQ==']) {
        expect(check({ ...local, sourceUrl })).toEqual([expect.stringContaining('公网链接')])
      }
      expect(check({ ...local, blobId: '' })).toEqual([expect.stringContaining('公网链接')])
    }
  })

  it('远程图片不按 Base64 估算请求体，仍遵守首尾帧互斥', () => {
    const remote = asset({ blobId: '', size: 24 * 1024 * 1024, sourceUrl: 'asset://photo' })
    expect(validateAssets([remote, remote], SEEDANCE_25)).toEqual([])
    expect(validateAssets([remote, { ...remote, role: 'firstFrame' }], SEEDANCE_25)).toEqual([expect.stringContaining('不能同时使用')])
  })

  it('fast 模型不支持 1080p', () => {
    const params: VideoParams = { ...defaultParams('doubao-seedance-2.0-fast'), resolution: '1080p' }
    const errors = validateTask(params, 'x', [])
    expect(errors.some((e) => e.includes('不支持 1080p'))).toBe(true)
  })

  it('参考音频必须配合参考图或视频', () => {
    const params = defaultParams()
    const assets = [asset({ id: '1', role: 'referenceAudio', kind: 'audio', mime: 'audio/mpeg' })]
    const errors = validateTask(params, 'x', assets)
    expect(errors.some((e) => e.includes('配合参考图或参考视频'))).toBe(true)
  })

  it('参考视频超量', () => {
    const params = defaultParams()
    const assets = Array.from({ length: 4 }, (_, i) =>
      asset({ id: String(i), role: 'referenceVideo', kind: 'video', mime: 'video/mp4', durationMs: 3000 }),
    )
    const errors = validateTask(params, 'x', assets)
    expect(errors.some((e) => e.includes('参考视频最多 3 个'))).toBe(true)
  })
})

describe('Seedance 2.5', () => {
  const params = defaultParams(SEEDANCE_25)
  const video = asset({ role: 'referenceVideo', kind: 'video', blobId: '', sourceUrl: 'asset://video-1', durationMs: 3000 })
  const audio = asset({ role: 'referenceAudio', kind: 'audio', durationMs: 3000 })
  const image = asset({})

  it.each([SEEDANCE_25, SEEDANCE_25_FLASH] as const)('%s 支持自动和 4–30 秒的整数时长', model => {
    for (const duration of [-1, 4, 30]) expect(validateTask({ ...params, model, duration }, 'x', [])).toEqual([])
    for (const duration of [3, 4.5, 31]) expect(validateTask({ ...params, model, duration }, 'x', [])).toHaveLength(1)
  })

  it('保留 2.0 时长限制和 Flash 分辨率限制', () => {
    for (const duration of [-1, 16]) expect(validateTask({ ...defaultParams(), duration }, 'x', [])).toHaveLength(1)
    for (const resolution of ['1080p', '4K'] as const) {
      expect(validateTask({ ...params, resolution }, 'x', [])).toEqual([])
      expect(validateTask({ ...defaultParams(SEEDANCE_25_FLASH), resolution }, 'x', [])).toHaveLength(1)
    }
  })

  it.each([
    { model: SEEDANCE_25, images: 30, videos: 10, audios: 10 },
    { model: SEEDANCE_25_FLASH, images: 10, videos: 5, audios: 5 },
  ] as const)('$model 各种参考素材可同时达到上限，但不能多一项', ({ model, images, videos, audios }) => {
    const full = [...Array(images).fill(image), ...Array(videos).fill(video), ...Array(audios).fill(audio)]
    expect(validateAssets(full, model)).toEqual([])
    for (const extra of [image, video, audio]) {
      expect(validateAssets([...full, { ...extra, durationMs: undefined }], model)).toHaveLength(1)
    }
  })

  it('音频可单独使用，视频和音频按各自的单条及总时长限制校验', () => {
    for (const input of [audio, video]) {
      expect(validateAssets([{ ...input, durationMs: 2000 }], SEEDANCE_25)).toEqual([])
      expect(validateAssets([{ ...input, durationMs: 1999 }], SEEDANCE_25)).toHaveLength(1)
      expect(validateAssets([{ ...input, durationMs: 30000 }], SEEDANCE_25)).toEqual([])
      expect(validateAssets([{ ...input, durationMs: 30001 }], SEEDANCE_25)).toHaveLength(2)
      expect(validateAssets([input, { ...input, durationMs: 27001 }], SEEDANCE_25)).toHaveLength(1)
    }
  })

  it('区分单文件限制、URL 和本地素材 Base64 请求大小', () => {
    const mb = 1024 * 1024
    const remote = { ...video, sourceUrl: 'https://cdn.example.com/v.mp4' }
    expect(validateAssets([{ ...remote, size: 200 * mb }], SEEDANCE_25)).toEqual([])
    expect(validateAssets([{ ...remote, size: 200 * mb + 1 }], SEEDANCE_25)).toHaveLength(1)
    expect(validateAssets(Array(2).fill({ ...image, size: 24 * mb }), SEEDANCE_25)[0]).toContain('64 MB')
    expect(validateAssets([{ ...image, size: 30 * mb }], SEEDANCE_25)).toHaveLength(1)
    expect(validateAssets([{ ...audio, size: 15 * mb + 1 }], SEEDANCE_25)).toHaveLength(1)
  })

  it('本地图片可自动补边，不能补边的素材仅在 Seedance 下拦截', () => {
    const wide = asset({ width: 2580, height: 1000 })
    expect(validateTask(params, 'x', [wide])).toEqual([])
    const oversized = asset({ width: 100, height: 20000 })
    const remote = { ...wide, sourceUrl: 'https://cdn.example.com/x.png' }
    expect(validateTask(params, 'x', [remote])[0]).toContain('远程图片')
    expect(validateAssets([oversized, oversized], SEEDANCE_25)).toEqual([expect.stringContaining('补边后尺寸过大')])
    expect(validateTask(params, 'x', [remote, oversized], 'custom')).toEqual([])
    expect(validateAssets([{ ...video, width: 100, height: 20000 }], SEEDANCE_25)).toEqual([])
  })

  it('首尾帧要求自适应画幅、首帧且不能混用参考素材', () => {
    const first = asset({ role: 'firstFrame' })
    const last = asset({ role: 'lastFrame' })
    expect(validateTask(params, 'x', [first])).toHaveLength(1)
    expect(validateTask({ ...params, ratio: 'adaptive' }, 'x', [first, last])).toEqual([])
    expect(validateAssets([last], SEEDANCE_25)).toHaveLength(1)
    expect(validateAssets([first, image], SEEDANCE_25)).toHaveLength(1)
  })

  it('编辑需要自动时长、视频及至少一个可能的 4–30 秒编辑目标', () => {
    const edit: VideoParams = { ...params, duration: -1, ratio: 'adaptive', referenceTaskType: 'edit' }
    const valid = { ...video, durationMs: 4000 }
    expect(validateTask(edit, 'x', [])).toHaveLength(1)
    expect(validateTask(edit, 'x', [video])).toHaveLength(1)
    expect(validateTask(edit, 'x', [valid, video])).toEqual([])
    expect(validateTask({ ...edit, duration: 5 }, 'x', [valid])).toHaveLength(1)
    expect(validateTask({ ...edit, referenceTaskType: 'extend', duration: 5 }, 'x', [video])).toEqual([])
  })
})
