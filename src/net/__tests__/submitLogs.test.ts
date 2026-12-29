import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { defaultParams } from '@/config/options'
import { SEEDANCE_25 } from '@/config/models'
import { putBlob } from '@/db/repos'
import { httpFetch } from '@/net/httpClient'
import { customProvider } from '@/provider/customProvider'
import { seedanceProvider } from '@/provider/seedanceProvider'
import type { SubmitContext } from '@/provider/types'
import { exportEntries, isSubmitRequest, useLogsStore } from '@/stores/logs'
import { createDefaultCustomProfile, createDefaultSeedanceProfile } from '@/stores/settings'
import type { StoredAsset } from '@/types'

const key = ['test', 'provider', 'credential'].join('-')
const image: StoredAsset = {
  id: 'local', role: 'firstFrame', kind: 'image', name: 'local.png', mime: 'image/png',
  blobId: 'log-image', createdAt: 0, size: 30000,
}
const video: StoredAsset = {
  ...image, id: 'video', kind: 'video', role: 'referenceVideo', blobId: '', sourceUrl: 'asset://video-123',
}
const audio: StoredAsset = {
  ...image, id: 'audio', kind: 'audio', role: 'referenceAudio', blobId: '', sourceUrl: 'https://example.invalid/test.mp3',
}
const fetchMock = vi.fn<typeof fetch>()

function context(assets: StoredAsset[], profile = createDefaultSeedanceProfile()): SubmitContext {
  profile.apiKey = key
  profile.baseUrl = 'https://example.invalid'
  return {
    profile, assets, signal: new AbortController().signal, onEnqueued: vi.fn(),
    task: {
      id: 'job', prompt: 'a long prompt '.repeat(40), params: defaultParams(SEEDANCE_25), modelId: 'ep-pinned',
      assetIds: assets.map(a => a.id), providerId: profile.id, providerKind: profile.kind,
      status: 'running', recoverable: false, error: null, createdAt: 0, finishedAt: null, elapsed: null,
    },
  }
}

beforeEach(async () => {
  setActivePinia(createPinia())
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'info').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  fetchMock.mockReset().mockImplementation(async () => Response.json({ id: 'remote', task_id: 'remote' }))
  vi.stubGlobal('fetch', fetchMock)
  await putBlob({ id: image.blobId, mime: image.mime, buffer: new Uint8Array(image.size).fill(255).buffer })
  vi.stubGlobal('Image', class {
    naturalWidth = 1280
    naturalHeight = 720
    async decode() {}
  })
  vi.stubGlobal('FileReader', class {
    result = ''
    onload?: () => void
    async readAsDataURL(blob: Blob) {
      const bytes = new Uint8Array(await blob.arrayBuffer())
      this.result = `data:${blob.type};base64,${btoa(String.fromCharCode(...bytes))}`
      this.onload?.()
    }
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function consoleText() {
  return JSON.stringify([console.log, console.info, console.error, console.warn].map(fn => vi.mocked(fn).mock.calls))
}

describe('video submission logs', () => {
  it('keeps the actual first/last frames, full prompt and pinned model in a single searchable request', async () => {
    const last: StoredAsset = { ...image, id: 'last', role: 'lastFrame', blobId: '', sourceUrl: 'https://example.invalid/last.png' }
    const ctx = context([image, last])
    await seedanceProvider.submit(ctx)
    const sent = JSON.parse(fetchMock.mock.calls[0][1]!.body as string)
    expect(sent.content[1].image_url.url).toHaveLength(40022)
    expect(sent.content[0].text).toContain(ctx.task.prompt.trim())
    const entries = useLogsStore().entries
    const requests = entries.filter(isSubmitRequest)
    expect(requests).toHaveLength(1)
    expect(requests[0]).toMatchObject({
      taskId: ctx.task.id, submittedAt: ctx.task.createdAt, level: 'info', abbreviated: true,
      data: { method: 'POST', headers: { Authorization: 'Bearer ***' }, body: sent },
    })
    expect(requests[0].data.body).toMatchObject({ model: 'ep-pinned', watermark: false })
    for (const text of ['data:image/png;base64,', 'first_frame', 'last_frame', last.sourceUrl!, 'image_url', 'duration']) {
      expect(requests[0].dataText).toContain(text)
    }
    expect(requests[0].dataText!.length).toBeLessThan(3000)
    const exported = JSON.stringify(exportEntries(entries))
    expect(exported.split(sent.content[1].image_url.url)).toHaveLength(2)
    expect(exported).not.toContain('dataText')
    expect(exported).not.toContain(key)
    expect(consoleText()).not.toContain('data:image/')
  })

  it('preserves the reference media order, roles, URLs and actual video options', async () => {
    const ctx = context([video, { ...image, role: 'referenceImage' }, audio])
    ctx.task.params.referenceTaskType = 'edit'
    await seedanceProvider.submit(ctx)
    const body = useLogsStore().entries.find(isSubmitRequest)!.data.body
    expect(body).toEqual(JSON.parse(fetchMock.mock.calls[0][1]!.body as string))
    expect(body).toMatchObject({
      omni_reference_task_type: 'edit',
      content: [{ type: 'text' }, { role: 'reference_video', video_url: { url: video.sourceUrl } },
        { role: 'reference_image' }, { role: 'reference_audio', audio_url: { url: audio.sourceUrl } }],
    })
  })

  it('sends image and audio references verbatim alongside local files without fetching them', async () => {
    const remoteImage: StoredAsset = { ...image, id: 'photo', role: 'referenceImage', blobId: '', size: 0,
      sourceUrl: 'https://Media.example.invalid/a%2Fb?part=1&sig=private-a%2Bb&part=2' }
    const remoteAudio = { ...audio, sourceUrl: 'https://cdn.example.invalid/audio.wav?X-Tos-Signature=private-signature' }
    const ctx = context([remoteImage, remoteAudio, video, { ...image, role: 'referenceImage' },
      { ...remoteImage, id: 'img-id', sourceUrl: 'asset://img-1' }, { ...audio, id: 'audio-id', sourceUrl: 'asset://voice-1' }])
    await seedanceProvider.submit(ctx)
    expect(fetchMock).toHaveBeenCalledOnce()
    const sent = JSON.parse(fetchMock.mock.calls[0][1]!.body as string)
    expect(sent.content).toEqual([
      { type: 'text', text: expect.stringContaining('图片1、音频1、视频1、图片2、图片3、音频2') },
      { type: 'image_url', role: 'reference_image', image_url: { url: remoteImage.sourceUrl } },
      { type: 'audio_url', role: 'reference_audio', audio_url: { url: remoteAudio.sourceUrl } },
      { type: 'video_url', role: 'reference_video', video_url: { url: video.sourceUrl } },
      { type: 'image_url', role: 'reference_image', image_url: { url: expect.stringMatching(/^data:image\/png;base64,/) } },
      { type: 'image_url', role: 'reference_image', image_url: { url: 'asset://img-1' } },
      { type: 'audio_url', role: 'reference_audio', audio_url: { url: 'asset://voice-1' } },
    ])
    const logs = useLogsStore().entries
    expect(JSON.stringify(logs) + JSON.stringify(exportEntries(logs)) + consoleText()).not.toContain('private-')
    expect(logs.find(isSubmitRequest)!.dataText).toContain('part=1&sig=***&part=2')
  })

  it.each([
    ['https://cdn.example.invalid/in?sign=private-in', 'asset://last'],
    ['asset://first', 'https://cdn.example.invalid/out?auth_key=private-out'],
  ])('sends first and last image references in their exact frame roles: %s', async (first, last) => {
    const ctx = context([{ ...image, blobId: '', sourceUrl: first },
      { ...image, id: 'last', role: 'lastFrame', blobId: '', sourceUrl: last }])
    await seedanceProvider.submit(ctx)
    expect(fetchMock).toHaveBeenCalledOnce()
    const sent = JSON.parse(fetchMock.mock.calls[0][1]!.body as string)
    expect(sent.content.slice(1)).toEqual([
      { type: 'image_url', role: 'first_frame', image_url: { url: first } },
      { type: 'image_url', role: 'last_frame', image_url: { url: last } },
    ])
    expect(sent).not.toHaveProperty('omni_reference_task_type')
    expect(JSON.stringify(useLogsStore().entries)).not.toContain('private-')
  })

  it('never sends malformed references, even when a fallback Blob is present', async () => {
    for (const asset of [image, { ...image, role: 'lastFrame' as const }, { ...image, role: 'referenceImage' as const }, audio]) {
      for (const sourceUrl of ['https://localhost/file', 'asset://', 'blob:media', 'file:///image.png']) {
        await expect(seedanceProvider.submit(context([{ ...asset, blobId: image.blobId, sourceUrl }]))).rejects.toThrow('公网链接')
      }
    }
    expect(fetchMock).not.toHaveBeenCalled()
    expect(useLogsStore().entries.filter(isSubmitRequest)).toHaveLength(0)
  })

  it('sends signed videos intact in order but masks query credentials in log copies', async () => {
    const sourceUrl = 'https://cdn.example.invalid/f.MOV?part=2&X-Tos-Signature=private-a%2Bb&X-Tos-Security-Token=private-b&sig=private-c&X-Tos-Credential=private-d'
    const localAudio = { ...audio, sourceUrl: undefined, blobId: 'local-audio', mime: 'audio/wav' }
    await putBlob({ id: localAudio.blobId, mime: localAudio.mime, buffer: new Uint8Array([1]).buffer })
    const ctx = context([{ ...video, id: 'signed', sourceUrl }, localAudio, video])
    ctx.task.params.referenceTaskType = 'extend'
    await seedanceProvider.submit(ctx)
    expect(fetchMock).toHaveBeenCalledOnce()
    const sent = JSON.parse(fetchMock.mock.calls[0][1]!.body as string)
    expect(sent.content).toEqual([
      { type: 'text', text: expect.stringContaining('视频1、音频1、视频2') },
      { type: 'video_url', role: 'reference_video', video_url: { url: sourceUrl } },
      { type: 'audio_url', role: 'reference_audio', audio_url: { url: 'data:audio/wav;base64,AQ==' } },
      { type: 'video_url', role: 'reference_video', video_url: { url: video.sourceUrl } },
    ])
    expect(sent.omni_reference_task_type).toBe('extend')
    const { entries } = useLogsStore()
    expect(JSON.stringify(entries) + JSON.stringify(exportEntries(entries)) + consoleText()).not.toContain('private-')
    expect(entries.find(isSubmitRequest)!.dataText).toContain('f.MOV?part=2&X-Tos-Signature=***')
  })

  it('never falls back to video Base64 on Ark, but still encodes files for custom templates', async () => {
    const local = { ...video, sourceUrl: undefined, blobId: 'local-video', mime: 'video/mp4' }
    await putBlob({ id: local.blobId, mime: local.mime, buffer: new Uint8Array([1]).buffer })
    for (const sourceUrl of [undefined, 'data:video/mp4;base64,AQ==', 'asset://', 'blob:video']) {
      await expect(seedanceProvider.submit(context([{ ...local, sourceUrl }]))).rejects.toThrow('公网链接')
    }
    await expect(seedanceProvider.submit({ ...context([video]), assets: [] })).rejects.toThrow('不可用')
    expect(fetchMock).not.toHaveBeenCalled()
    expect(useLogsStore().entries.filter(isSubmitRequest)).toHaveLength(0)
    const custom = context([local], createDefaultCustomProfile())
    custom.profile.custom!.submitBody = '{"clips":{{referenceVideos}}}'
    await customProvider.submit(custom)
    expect(JSON.parse(fetchMock.mock.calls[0][1]!.body as string)).toEqual({ clips: ['data:video/mp4;base64,AQ=='] })
  })

  it('blocks unreadable local images without dimensions before making any request', async () => {
    vi.stubGlobal('Image', class {
      async decode() { throw new Error('invalid image') }
    })
    await expect(seedanceProvider.submit(context([image]))).rejects.toThrow('无法读取图片')
    expect(fetchMock).not.toHaveBeenCalled()
    expect(useLogsStore().entries.filter(isSubmitRequest)).toHaveLength(0)
  })

  it.each(['asset://image-1', 'https://example.invalid/photo.png'])('checks known dimensions without downloading %s', async sourceUrl => {
    const remote = { ...image, blobId: '', sourceUrl }
    await expect(seedanceProvider.submit(context([{ ...remote, width: 2580, height: 1000 }]))).rejects.toThrow('远程图片')
    expect(fetchMock).not.toHaveBeenCalled()
    await seedanceProvider.submit(context([remote]))
    expect(fetchMock).toHaveBeenCalledOnce()
    const sent = JSON.parse(fetchMock.mock.calls[0][1]!.body as string)
    expect(sent.content[1].image_url.url).toBe(sourceUrl)
  })

  it('logs only rendered custom fields and masks credentials without modifying the real request', async () => {
    vi.stubGlobal('Image', undefined)
    const ctx = context([image, video, audio], createDefaultCustomProfile())
    ctx.proxy = { enabled: true, mode: 'query', url: 'https://proxy.invalid' }
    const tpl = ctx.profile.custom!
    tpl.submitUrl += '?custom={{apiKey}}'
    tpl.submitHeaders = { Authorization: 'Basic demo', 'x-api-key': 'private-header', 'X-User': '{{apiKey}}' }
    tpl.submitBody = '{"pics":{{firstFrameImages}},"clips":{{referenceVideos}},"label":"{{prompt}}","nested":{"sign":"key:{{apiKey}}","access_token":"private-field"}}'
    await customProvider.submit(ctx)
    const [url, init] = fetchMock.mock.calls[0]
    const sent = JSON.parse(init!.body as string)
    expect(url).toContain(key)
    expect(init!.headers).toMatchObject({ 'X-User': key, Authorization: 'Basic demo' })
    expect(sent.nested.sign).toBe(`key:${key}`)
    expect(sent.pics[0].length).toBeGreaterThan(2000)
    const entries = useLogsStore().entries
    const request = entries.find(isSubmitRequest)!
    expect(request.data.body).toEqual({ ...sent, nested: { sign: 'key:***', access_token: '***' } })
    expect(request.data.body).not.toHaveProperty('audio')
    expect(request.dataText).not.toContain(audio.sourceUrl)
    for (const value of [key, 'Basic demo', 'private-header', 'private-field']) {
      expect(JSON.stringify(entries) + consoleText()).not.toContain(value)
    }
  })

  it('retains an unparseable custom body and masks credentials on HTTP failure', async () => {
    const body = `not JSON: ${'a'.repeat(3000)} tail`
    fetchMock.mockResolvedValueOnce(Response.json({ message: `rejected ${key}` }, { status: 400 }))
    await expect(httpFetch(`https://example.invalid/${key}`, {
      method: 'POST', logCategory: 'submit', body, redactApiKey: key,
    })).rejects.toMatchObject({ status: 400, message: expect.not.stringContaining(key) })
    const entries = useLogsStore().entries
    expect(entries.find(isSubmitRequest)!.data.body).toBe(body)
    expect(JSON.stringify(entries) + consoleText()).not.toContain(key)
  })

  it.each(['seedance', 'custom'])('links every %s request, response, and status log to one submission', async kind => {
    const custom = kind === 'custom'
    const provider = custom ? customProvider : seedanceProvider
    const ctx = context([], custom ? createDefaultCustomProfile() : createDefaultSeedanceProfile())
    const { task, profile, signal } = ctx
    task.createdAt = 123456
    const { remoteTaskId } = await provider.submit(ctx)
    const url = 'https://example.invalid/final.mp4?token=private-value'
    fetchMock.mockResolvedValueOnce(Response.json(custom
      ? { status: 'success', data: { output: url } }
      : { status: 'succeeded', content: { video_url: url } }))
    const result = await provider.poll(profile, remoteTaskId, signal, undefined, task.id, task.createdAt)
    expect(result.videoUrl).toBe(url)
    const { entries } = useLogsStore()
    expect(entries.filter(e => e.category === 'poll' && e.level === 'info')).toHaveLength(custom ? 2 : 1)
    expect(entries.some(isSubmitRequest)).toBe(true)
    expect(entries.every(e => e.taskId === task.id && e.submittedAt === task.createdAt)).toBe(true)
    expect(JSON.stringify(exportEntries(entries))).not.toContain('private-value')
    expect(fetchMock.mock.calls[0][1]?.body).not.toContain('submittedAt')
  })

  it('respects the verbose opt-out and never mirrors media to the console', async () => {
    const logs = useLogsStore()
    logs.setVerbose(false)
    await seedanceProvider.submit(context([image]))
    expect(logs.entries).toHaveLength(0)
    expect(consoleText()).not.toContain('data:image/')
    logs.push('warn', 'submit', 'warning')
    expect(logs.entries).toHaveLength(1)
  })

  it('keeps one oversized request through its response without treating echoed fields as a second request', () => {
    const logs = useLogsStore()
    // Reuse one string to exercise the size limit without allocating 100 MiB in the test.
    const media = 'data:image/png;base64,' + 'A'.repeat(1024 * 1024)
    const request = { method: 'POST', body: { images: Array(100).fill(media) } }
    logs.push('info', 'submit', 'first request', request)
    logs.push('debug', 'submit', 'response', { method: 'POST', body: 'echo' })
    logs.push('info', 'submit', 'enqueued')
    expect(logs.entries.filter(isSubmitRequest).map(e => e.message)).toEqual(['first request'])
    logs.push('info', 'submit', 'second request', request)
    expect(logs.entries.filter(isSubmitRequest).map(e => e.message)).toEqual(['second request'])
  })

  it('keeps existing reading snapshots stable through prepends, eviction and clear', () => {
    const logs = useLogsStore()
    logs.push('error', 'task', 'first')
    const reading = logs.entries
    for (let i = 0; i < 510; i++) logs.push('info', 'task', String(i))
    expect(logs.entries).toHaveLength(500)
    expect(logs.entries[0].message).toBe('509')
    expect(logs.entries.at(-1)?.message).toBe('10')
    expect(logs.unreadErrors).toBe(0)
    expect(reading).toHaveLength(1)
    expect(reading[0].message).toBe('first')
    logs.clear()
    expect(logs.entries).toHaveLength(0)
  })
})
