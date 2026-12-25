import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { DEFAULT_MODEL, SEEDANCE_25, SEEDANCE_25_FLASH } from '@/config/models'
import { defaultParams } from '@/config/options'
import { getAllTasks, getAsset, putCover } from '@/db/repos'
import { seedanceProvider } from '@/provider/seedanceProvider'
import { useComposerStore } from '@/stores/composer'
import { useSettingsStore } from '@/stores/settings'
import { useTasksStore } from '@/stores/tasks'
import type { StoredAsset } from '@/types'

// Let the tests drive the real provider explicitly, without starting background jobs.
vi.mock('@/scheduler/taskRunner', () => ({
  createTaskRunner: () => ({ execute: vi.fn(), reset: vi.fn(), dispose: vi.fn() }),
}))

const video: StoredAsset = {
  id: 'ref', name: 'ref.mp4', kind: 'video', role: 'referenceVideo', mime: 'video/mp4',
  blobId: '', sourceUrl: 'https://cdn.example.com/ref.mp4', createdAt: 0, durationMs: 8000, size: 0,
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn() })
  setActivePinia(createPinia())
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('Seedance 2.5 composer', () => {
  it('fits the selected model without carrying 2.5-only values into 2.0', () => {
    const composer = useComposerStore()
    composer.setModel(SEEDANCE_25)
    composer.patchParams({ resolution: '4K', duration: 28, seed: 42 })
    expect(composer.renderParams.seed).toBeUndefined()
    composer.setModel(SEEDANCE_25_FLASH)
    expect(composer.renderParams).toMatchObject({ resolution: '720p', duration: 28 })
    composer.setModel(DEFAULT_MODEL)
    expect(composer.renderParams).toMatchObject({ duration: 15, seed: 42 })
    composer.setModel(SEEDANCE_25)
    composer.patchParams({ duration: -1, referenceTaskType: 'extend' })
    composer.setModel(DEFAULT_MODEL)
    expect(composer.renderParams.duration).toBe(5)
    expect(composer.params.referenceTaskType).toBeUndefined()
  })

  it('applies the pinned profile before fitting a restored draft', () => {
    const settings = useSettingsStore()
    settings.activeProfile.model = 'dreamina-seedance-2-5-flash-261115'
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({
      params: { ...defaultParams(), duration: 26, resolution: '1080p', referenceTaskType: 'extend' },
    }), setItem: vi.fn() })
    const composer = useComposerStore()
    composer.addAsset(video)
    expect(composer.renderParams).toMatchObject({
      model: SEEDANCE_25_FLASH, duration: 26, resolution: '720p', referenceTaskType: 'extend', ratio: 'adaptive',
    })
    settings.activeProfile.model = ''
    expect(composer.renderParams).toMatchObject({ model: DEFAULT_MODEL, duration: 15, resolution: '1080p' })
  })

  it('restores user parameters when sources are removed or providers switch', () => {
    const settings = useSettingsStore()
    const profileId = settings.activeProfile.id
    const composer = useComposerStore()
    composer.setModel(SEEDANCE_25)
    composer.addAsset(video)
    composer.patchParams({ duration: 9, ratio: '9:16', seed: 7, referenceTaskType: 'edit' })
    expect(composer.renderParams).toMatchObject({ duration: -1, ratio: 'adaptive' })
    settings.addProfile('custom')
    expect(composer.renderParams).toMatchObject({ duration: 9, ratio: '9:16', seed: 7 })
    expect(composer.renderParams.referenceTaskType).toBeUndefined()
    settings.setActiveProfile(profileId)
    expect(composer.renderParams.referenceTaskType).toBe('edit')
    composer.removeAsset(video.id)
    expect(composer.renderParams).toMatchObject({ duration: 9, ratio: '9:16' })
    composer.addAsset(video)
    expect(composer.renderParams.referenceTaskType).toBeUndefined()
    composer.clearAssets()
    composer.addAsset({ ...video, kind: 'image', role: 'firstFrame' })
    expect(composer.renderParams.ratio).toBe('adaptive')
  })
})

describe('Seedance 2.5 task submission', () => {
  it.each([
    { override: '', expected: 'doubao-seedance-2-5-260628' },
    { override: SEEDANCE_25_FLASH, expected: 'doubao-seedance-2-5-flash-261115' },
    { override: 'ep-test', expected: 'ep-test' },
    { override: 'dreamina-seedance-2-5-260628', expected: 'dreamina-seedance-2-5-260628' },
  ])('keeps $expected on retry and polls the returned task id', async ({ override, expected }) => {
    const profile = useSettingsStore().activeProfile
    profile.apiKey = 'test-only'
    profile.model = override
    const composer = useComposerStore()
    composer.setModel(SEEDANCE_25)
    composer.setPrompt('Edit the sky')
    composer.addAsset(video)
    composer.patchParams({ referenceTaskType: 'edit', duration: 12, seed: 12 })
    const tasks = useTasksStore()
    const result = await tasks.submitTask()
    expect(result.ok).toBe(true)
    expect(composer.params.referenceTaskType).toBeUndefined()
    profile.model = DEFAULT_MODEL
    await tasks.retryTask(result.taskId!)
    const task = (await getAllTasks()).find(t => t.id === result.taskId)!
    expect(task.modelId).toBe(expected)
    expect(task.params).toMatchObject({ model: override === SEEDANCE_25_FLASH ? SEEDANCE_25_FLASH : SEEDANCE_25, ratio: 'adaptive', duration: -1 })

    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ id: 'remote-1' }))
      .mockResolvedValueOnce(Response.json({ status: 'succeeded', content: { video_url: 'video.mp4', last_frame_url: 'frame.png' } }))
    vi.stubGlobal('fetch', fetchMock)
    const onEnqueued = vi.fn(async () => {})
    const signal = new AbortController().signal
    const { remoteTaskId } = await seedanceProvider.submit({ task, assets: [video], profile, onEnqueued, signal })
    expect(onEnqueued).toHaveBeenCalledWith('remote-1')
    const url = 'https://ark.cn-beijing.volces.com/api/v3/contents/generations/tasks'
    expect(fetchMock).toHaveBeenCalledWith(url, expect.objectContaining({
      method: 'POST', headers: { Authorization: 'Bearer test-only', 'Content-Type': 'application/json' },
    }))
    const body = JSON.parse(fetchMock.mock.calls[0][1]!.body as string)
    expect(body).toMatchObject({ model: expected, ratio: 'adaptive', duration: -1, omni_reference_task_type: 'edit' })
    expect(body.content[1]).toEqual({ type: 'video_url', video_url: { url: video.sourceUrl }, role: 'reference_video' })
    expect(body).not.toHaveProperty('seed')
    await expect(seedanceProvider.poll(profile, remoteTaskId, signal)).resolves.toEqual({
      status: 'succeeded', videoUrl: 'video.mp4', lastFrameUrl: 'frame.png',
    })
    expect(fetchMock).toHaveBeenLastCalledWith(`${url}/remote-1`, expect.objectContaining({ method: 'GET' }))
  })

  it('continues an edit with a first frame, not a second edit', async () => {
    const profile = useSettingsStore().activeProfile
    profile.apiKey = 'test-only'
    profile.model = 'ep-test'
    const composer = useComposerStore()
    composer.setModel(SEEDANCE_25)
    composer.setPrompt('Edit the sky')
    composer.addAsset(video)
    composer.patchParams({ referenceTaskType: 'edit' })
    const tasks = useTasksStore()
    const { taskId } = await tasks.submitTask()
    await putCover({ id: 'cover', dataUrl: 'data:image/png;base64,AA==' })
    tasks.tasks[0].lastFrameImageId = 'cover'
    const result = await tasks.continueFromTask(taskId!)
    expect(result.ok).toBe(true)
    const child = tasks.tasks[0]
    expect(child).toMatchObject({ modelId: 'ep-test', parentTaskId: taskId, params: { ratio: 'adaptive', returnLastFrame: true } })
    expect(child.params.referenceTaskType).toBeUndefined()
    expect((await getAsset(child.assetIds[0]))?.role).toBe('firstFrame')
  })
})
