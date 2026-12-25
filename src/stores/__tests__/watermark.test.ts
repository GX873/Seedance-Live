import 'fake-indexeddb/auto'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useTaskActions } from '@/composables/useTaskItem'
import { SEEDANCE_25 } from '@/config/models'
import { getAllTasks, putCover } from '@/db/repos'
import { DEFAULT_WATERMARK } from '@/lib/watermark'
import { customProvider } from '@/provider/customProvider'
import { seedanceProvider } from '@/provider/seedanceProvider'
import { useComposerStore } from '@/stores/composer'
import { useSettingsStore } from '@/stores/settings'
import { useTasksStore } from '@/stores/tasks'

vi.mock('@/scheduler/taskRunner', () => ({
  createTaskRunner: () => ({ execute: vi.fn(), reset: vi.fn(), dispose: vi.fn() }),
}))

const draftKey = 'seedance-live:composer'
const style = { ...DEFAULT_WATERMARK, text: 'local-only-credit', color: '#ffcc22', x: 10, y: 75 }

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const storage = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  })
  setActivePinia(createPinia())
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('watermark drafts', () => {
  it('disarms a legacy provider watermark without losing the rest of the draft', () => {
    localStorage.setItem(draftKey, JSON.stringify({
      prompt: 'A river', assetIds: ['input'], activeMode: 'KEYFRAME_MODE',
      params: { model: SEEDANCE_25, ratio: '9:16', watermark: true },
    }))
    const composer = useComposerStore()
    expect(composer.prompt).toBe('A river')
    expect(composer.assetIds).toEqual(['input'])
    expect(composer.activeMode).toBe('KEYFRAME_MODE')
    expect(composer.params).toMatchObject({ model: SEEDANCE_25, ratio: '9:16', watermark: false })
    expect(composer.renderParams.customWatermark).toBeUndefined()
  })

  it('saves a separate preset, not an enabled watermark, across refreshes', async () => {
    const composer = useComposerStore()
    composer.setWatermark(true)
    composer.setWatermark(style)
    expect(composer.renderParams.watermark).toBe(false)
    await nextTick()
    vi.advanceTimersByTime(300)
    const draft = JSON.parse(localStorage.getItem(draftKey)!)
    expect(draft.params.watermark).toBe(false)
    expect(draft.params).not.toHaveProperty('customWatermark')
    setActivePinia(createPinia())
    const restored = useComposerStore()
    expect(restored.watermarkPreset).toEqual(style)
    expect(restored.renderParams.customWatermark).toBeUndefined()
    restored.setWatermark(restored.watermarkPreset)
    restored.setWatermark(true)
    expect(restored.renderParams.customWatermark).toBeUndefined()
    expect(restored.watermarkPreset).toEqual(style)
  })

  it('does not claim provider support when an existing template omits the variable', () => {
    const settings = useSettingsStore()
    const composer = useComposerStore()
    composer.setWatermark(true)
    settings.addProfile('custom')
    const template = settings.activeProfile.custom!
    template.submitBody = '{"prompt":"{{prompt}}"}'
    expect(composer.supportsProviderWatermark).toBe(false)
    expect(composer.renderParams.watermark).toBe(false)
    expect(template.submitBody).toBe('{"prompt":"{{prompt}}"}')
    template.submitUrl += '?watermark={{ watermark }}'
    expect(composer.supportsProviderWatermark).toBe(true)
  })
})

describe('watermark submission', () => {
  it.each([
    { mode: 'default', mark: undefined, native: false, clear: true },
    { mode: 'provider', mark: true, native: true, clear: false },
    { mode: 'text', mark: style, native: false, clear: true },
    { mode: 'text with retained prompt', mark: style, native: false, clear: false },
  ])('snapshots $mode and turns off both modes for the next creation', async ({ mark, native, clear }) => {
    const settings = useSettingsStore()
    settings.activeProfile.apiKey = 'test-only'
    settings.settings.clearComposerAfterSubmit = clear
    const composer = useComposerStore()
    composer.setPrompt('A river')
    if (mark) composer.setWatermark(mark)
    const tasks = useTasksStore()
    const { taskId } = await tasks.submitTask()
    const task = (await getAllTasks()).find(item => item.id === taskId)!
    expect(task.params.watermark).toBe(native)
    expect(task.params.customWatermark).toEqual(mark === style ? style : undefined)
    expect(composer.prompt).toBe(clear ? '' : 'A river')
    expect(composer.renderParams.watermark).toBe(false)
    expect(composer.renderParams.customWatermark).toBeUndefined()
    composer.setWatermark({ ...style, text: 'other draft' })
    useTaskActions(() => tasks.tasks[0]).reuseConfig()
    expect(composer.renderParams.watermark).toBe(false)
    expect(composer.renderParams.customWatermark).toEqual(task.params.customWatermark)
    if (mark === style) {
      composer.params.customWatermark!.text = 'edited'
      expect(tasks.tasks[0].params.customWatermark).toEqual(style)
    }
  })

  it('keeps the edited mark when submission fails validation', async () => {
    const composer = useComposerStore()
    composer.setWatermark(style)
    expect((await useTasksStore().submitTask()).ok).toBe(false)
    expect(composer.renderParams.customWatermark).toEqual(style)
  })

  it('retries with the original provider option but starts a continuation without it', async () => {
    useSettingsStore().activeProfile.apiKey = 'test-only'
    const composer = useComposerStore()
    composer.setPrompt('A river')
    composer.setWatermark(true)
    const tasks = useTasksStore()
    const { taskId } = await tasks.submitTask()
    await tasks.retryTask(taskId!)
    expect(tasks.tasks[0].params.watermark).toBe(true)
    await putCover({ id: 'last', dataUrl: 'data:image/png;base64,AA==' })
    tasks.tasks[0].lastFrameImageId = 'last'
    expect((await tasks.continueFromTask(taskId!)).ok).toBe(true)
    expect(tasks.tasks[0].params.watermark).toBe(false)
  })

  it.each(['seedance', 'custom'] as const)('sends only a boolean to %s, never the local text or style', async kind => {
    const settings = useSettingsStore()
    if (kind === 'custom') settings.addProfile(kind)
    const profile = settings.activeProfile
    profile.apiKey = 'test-only'
    profile.baseUrl = 'https://example.invalid'
    const composer = useComposerStore()
    const tasks = useTasksStore()
    const provider = kind === 'custom' ? customProvider : seedanceProvider
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ id: 'test', task_id: 'test' }))
    vi.stubGlobal('fetch', fetchMock)
    for (const mark of [undefined, true, style]) {
      composer.setPrompt('A river')
      if (mark) composer.setWatermark(mark)
      expect(await tasks.submitTask()).toMatchObject({ ok: true })
      const task = tasks.tasks[0]
      // Imported tasks can contain conflicting flags; local text still takes precedence.
      if (mark === style) task.params.watermark = true
      await provider.submit({ task, profile, assets: [], signal: new AbortController().signal, onEnqueued: vi.fn() })
      const request = fetchMock.mock.calls.at(-1)!
      const body = JSON.parse(request[1]!.body as string)
      expect(body.watermark).toBe(mark === true)
      expect(body).not.toHaveProperty('customWatermark')
      expect(JSON.stringify(request)).not.toContain(style.text)
      expect(JSON.stringify(request)).not.toContain(style.color)
    }
  })
})
