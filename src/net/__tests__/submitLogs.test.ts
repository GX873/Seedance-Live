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
      taskId: ctx.task.id, level: 'info', abbreviated: true,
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
