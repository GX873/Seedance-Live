import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { getAsset, getBlob } from '@/db/repos'
import { ingestFile } from '@/lib/asset'
import { imagePadding, imageRatioHint, prepareSeedanceImage } from '@/lib/seedanceImage'
import { useI18nStore } from '@/stores/i18n'

beforeEach(() => setActivePinia(createPinia()))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('imagePadding', () => {
  it('不改变边界值、正常比例或尺寸未知的素材', () => {
    for (const width of [400, 1000, 2500]) expect(imagePadding({ width, height: 1000 })).toBeNull()
    expect(imagePadding({})).toBeNull()
  })

  it('只在超限方向补到最小整数尺寸', () => {
    expect(imagePadding({ width: 2580, height: 1000 })).toEqual({ width: 2580, height: 1032 })
    expect(imagePadding({ width: 2501, height: 1000 })).toEqual({ width: 2501, height: 1001 })
    expect(imagePadding({ width: 300, height: 1001 })).toEqual({ width: 401, height: 1001 })
    expect(imagePadding({ width: 390, height: 1000 })).toEqual({ width: 400, height: 1000 })
    expect(imagePadding({ width: 244, height: 625 })).toEqual({ width: 250, height: 625 })
  })
})

function mockImage(width: number, height: number) {
  vi.stubGlobal('Image', class {
    naturalWidth = width
    naturalHeight = height
    async decode() {}
  })
}

function mockCanvas(output: Blob | null) {
  const ctx = { fillStyle: '', fillRect: vi.fn(), clearRect: vi.fn(), drawImage: vi.fn() }
  const canvas = {
    width: 0, height: 0, getContext: () => ctx,
    toBlob: vi.fn((done: BlobCallback) => done(output)),
  }
  vi.stubGlobal('document', { documentElement: {}, createElement: () => canvas })
  return { canvas, ctx }
}

describe('Seedance 本地图片', () => {
  const source = new File(['original'], 'photo.png', { type: 'image/png' })

  it('上传记录实际宽高，补边不会写回原图', async () => {
    mockImage(2580, 1000)
    const asset = await ingestFile(source, 'referenceImage')
    expect(await getAsset(asset.id)).toMatchObject({ width: 2580, height: 1000 })
    const output = new Blob(['padded'], { type: 'image/png' })
    const { canvas, ctx } = mockCanvas(output)
    expect(await prepareSeedanceImage(source, true)).toBe(output)
    expect(ctx.fillStyle).toBe('#fff')
    expect(ctx.fillRect).toHaveBeenCalledWith(0, 0, 2580, 1032)
    expect(ctx.clearRect).toHaveBeenCalledWith(0, 16, 2580, 1000)
    expect(ctx.drawImage).toHaveBeenCalledWith(expect.anything(), 0, 16)
    expect(canvas).toMatchObject({ width: 0, height: 0 })
    expect((await getBlob(asset.blobId))?.buffer).toEqual(await source.arrayBuffer())
  })

  it('窄图左右补边相差至多一像素，保留 JPEG 编码', async () => {
    mockImage(300, 1001)
    const { canvas, ctx } = mockCanvas(new Blob(['jpeg']))
    await prepareSeedanceImage(new Blob([source], { type: 'image/jpeg' }), false)
    expect(ctx.fillRect).toHaveBeenCalledWith(0, 0, 401, 1001)
    expect(ctx.drawImage).toHaveBeenCalledWith(expect.anything(), 50, 0)
    expect(canvas.toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/jpeg', expect.any(Number))
  })

  it('合规图片原样返回，不依赖画布', async () => {
    mockImage(2500, 1000)
    expect(await prepareSeedanceImage(source, true)).toBe(source)
  })

  it('自定义供应商入库不依赖图片解码', async () => {
    expect(await ingestFile(source, 'firstFrame', 'custom')).toMatchObject({ width: undefined, height: undefined })
  })

  it('解码失败释放临时 URL，画布过大时提前拦截', async () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL')
    mockImage(0, 0)
    await expect(prepareSeedanceImage(source, true)).rejects.toThrow('无法读取图片')
    expect(revoke).toHaveBeenCalledOnce()
    mockImage(100, 20000)
    await expect(prepareSeedanceImage(source, true)).rejects.toThrow('补边后尺寸过大')
  })

  it('编码失败释放画布，不回退为违规原图', async () => {
    mockImage(2580, 1000)
    const { canvas } = mockCanvas(null)
    await expect(prepareSeedanceImage(source, true)).rejects.toThrow('无法为图片自动补边')
    expect(canvas).toMatchObject({ width: 0, height: 0 })
  })

  it('按模型对补边后实际文件大小复核 30 MB 边界', async () => {
    mockImage(2580, 1000)
    const output = { size: 30 * 1024 * 1024 } as Blob
    mockCanvas(output)
    await expect(prepareSeedanceImage(source, true)).rejects.toThrow('30 MB')
    expect(await prepareSeedanceImage(source, false)).toBe(output)
  })
})

describe('imageRatioHint', () => {
  const error = 'expected the aspect ratio to be between 0.39 and 2.50, but received image with aspect ratio: 2.58 instead'

  it('识别原生和中转嵌套的历史错误，并随语言切换', () => {
    const nested = `HTTP 400: ${JSON.stringify({ message: JSON.stringify({ error: { message: error } }) })}`
    const hint = imageRatioHint({ providerKind: 'seedance', error })
    expect(hint).toContain('输入图片宽高比为 2.58，要求为 0.39–2.50')
    expect(imageRatioHint({ providerKind: 'seedance', error: nested })).toBe(hint)
    useI18nStore().setLocale('en')
    expect(imageRatioHint({ providerKind: 'seedance', error })).toContain('Input image ratio: 2.58')
  })

  it('识别已经创建任务后返回的生成阶段比例错误', () => {
    const error = 'image input[1] invalid: invalid image ratio, should be in [0.400, 2.500], ratio: 0.3904'
    expect(imageRatioHint({ providerKind: 'seedance', error })).toContain('输入图片宽高比为 0.3904，要求为 0.400–2.500')
    expect(imageRatioHint({ providerKind: 'custom', error })).toBeUndefined()
  })

  it('不改写其他错误或自定义供应商提示', () => {
    expect(imageRatioHint({ providerKind: 'seedance', error: 'HTTP 400: invalid ratio' })).toBeUndefined()
    expect(imageRatioHint({ providerKind: 'custom', error })).toBeUndefined()
  })
})
