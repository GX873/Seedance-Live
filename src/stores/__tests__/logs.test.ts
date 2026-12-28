import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { defaultParams } from '@/config/options'
import { getAllTasks, putTask } from '@/db/repos'
import { HISTORY_LIMIT } from '@/lib/logHistory'
import { exportEntries, useLogsStore } from '@/stores/logs'
import { useTasksStore } from '@/stores/tasks'
import type { VideoTask } from '@/types'

const storage = new Map<string, string>()
const ratio = 'image input[1] invalid: invalid image ratio, should be in [0.400, 2.500], ratio: 0.3904'
const failed: VideoTask = {
  id: 'task-1', prompt: 'private text', params: defaultParams(), assetIds: [],
  providerId: 'provider', providerKind: 'seedance', status: 'failed', remoteTaskId: 'remote-1',
  recoverable: false, error: ratio, createdAt: 100, finishedAt: 200, elapsed: 100,
}

function reload() {
  setActivePinia(createPinia())
  return useLogsStore()
}

beforeEach(() => {
  storage.clear()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('local diagnostic history', () => {
  it('restores errors and warnings immediately in order, even with detailed logging off', () => {
    const logs = reload()
    logs.push('info', 'submit', 'request', { body: { prompt: 'not saved' } })
    logs.setVerbose(false)
    logs.push('debug', 'poll', 'debug')
    logs.push('warn', 'task', 'warning')
    logs.push('error', 'poll', ratio, { status: 'failed', response: 'not saved' }, 'task-1')
    const ts = logs.entries[0].ts
    const restored = reload()
    expect(restored.entries.map(e => e.message)).toEqual([ratio, 'warning'])
    expect(restored.unreadErrors).toBe(1)
    expect(restored.entries[0]).toMatchObject({ ts, taskId: 'task-1', category: 'poll', dataText: expect.stringContaining('failed') })
    const output = JSON.stringify(exportEntries(restored.entries))
    expect(output).not.toContain('dataText')
    expect(output).not.toContain('not saved')
    restored.push('error', 'poll', 'second attempt', undefined, 'task-1')
    const ids = restored.entries.map(e => e.id)
    expect(ids[0]).toBeGreaterThan(ids[1])
    expect(ids[1]).toBeGreaterThan(ids[2])
    expect(reload().entries.map(e => e.message)).toEqual(['second attempt', ratio, 'warning'])
  })

  it('backfills failed and expired tasks once, without removing live entries or refilling after clear', async () => {
    await putTask(failed)
    await putTask({ ...failed, id: 'old', status: 'expired', finishedAt: 150, remoteTaskId: undefined, error: 'expired' })
    await putTask({ ...failed, id: 'cancel', status: 'cancelled' })
    const logs = reload()
    logs.push('warn', 'settings', 'startup')
    const first = logs.entries[0]
    await useTasksStore().initTasks()
    logs.restoreFailures([failed])
    expect(logs.entries[0]).toBe(first)
    expect(logs.entries[1]).toMatchObject({ ts: 200, taskId: 'task-1', category: 'poll', level: 'error', message: ratio })
    const next = reload()
    await useTasksStore().initTasks()
    expect(next.entries.map(e => e.message)).toEqual(['startup', ratio, 'expired'])
    next.clear()
    const cleared = reload()
    await useTasksStore().initTasks()
    expect(cleared.entries).toEqual([])
    expect(await getAllTasks()).toHaveLength(3)
    logs.push('error', 'poll', 'from another tab')
    expect(reload().entries.map(e => e.message)).toEqual(['from another tab'])
  })

  it('honors clear before tasks finish loading', () => {
    const logs = reload()
    logs.push('error', 'task', 'failure')
    logs.clear()
    logs.restoreFailures([failed])
    const next = reload()
    next.restoreFailures([failed])
    expect(next.entries).toEqual([])
  })

  it('does not store request bodies, URLs, media, or credentials in warning or failure summaries', () => {
    const logs = reload()
    const confidential = 'private-value'
    const nested = JSON.stringify({ message: JSON.stringify({ error: { message: ratio }, prompt: confidential }), headers: { cookie: confidential } })
    logs.restoreFailures([{ ...failed, error: `HTTP 400: ${nested}` }, { ...failed, id: 'two', error: `rejected ${failed.prompt}` }])
    for (const value of ['Authorization: Bearer ', 'cookie: id=', 'api_key=', 'prompt: ', 'refresh_token=', 'secret=', 'data:image/png;base64,', 'https://cdn.invalid/?sig=', 'password: ']) {
      logs.push('error', 'submit', `failed ${value}${confidential}`, { body: confidential, response: { message: confidential }, status: confidential })
    }
    logs.push('warn', 'poll', 'warning', { url: confidential })
    const raw = [...storage.values()].join('')
    expect(raw).toContain(`HTTP 400: ${ratio}`)
    for (const value of [confidential, failed.prompt, 'cdn.invalid', 'data:image', 'headers', 'response']) expect(raw).not.toContain(value)
  })

  it('bounds the number and length of summaries independently from in-memory logs', () => {
    const logs = reload()
    for (let i = 0; i <= HISTORY_LIMIT; i++) logs.push('warn', 'http', `warning ${i} ${'long message '.repeat(200)}`)
    expect(logs.entries).toHaveLength(HISTORY_LIMIT + 1)
    const next = reload()
    expect(next.entries).toHaveLength(HISTORY_LIMIT)
    expect(next.entries[0].message).toHaveLength(512)
    expect(next.entries.at(-1)?.message).toMatch(/^warning 1 /)
  })

  it('keeps working in memory on quota and access errors and signals a failed clear', () => {
    const logs = reload()
    const setItem = vi.fn(() => { throw new DOMException('full', 'QuotaExceededError') })
    vi.stubGlobal('localStorage', { getItem: () => null, setItem })
    logs.push('error', 'poll', ratio)
    expect(setItem).toHaveBeenCalledOnce()
    expect(logs.entries[0].message).toBe(ratio)
    expect(logs.storageFailed).toBe(true)
    logs.clear()
    expect(logs.storageFailed).toBe(true)
    expect(logs.entries).toHaveLength(0)
    vi.stubGlobal('localStorage', undefined)
    const blocked = reload()
    blocked.push('warn', 'task', 'unavailable')
    expect(blocked.entries).toHaveLength(1)
    expect(blocked.storageFailed).toBe(true)
  })

  it('handles invalid storage without breaking the log view', () => {
    const logs = reload()
    logs.push('error', 'task', 'broken')
    const key = [...storage.keys()][0]
    storage.set(key, '{')
    expect(reload().storageFailed).toBe(true)
    storage.set(key, JSON.stringify({ entries: [null, { ts: 1, level: 'warn', category: 'task', message: 'bad', taskId: 1 }] }))
    expect(reload().entries).toEqual([])
  })
})
