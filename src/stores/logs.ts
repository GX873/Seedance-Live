import { defineStore } from 'pinia'
import { ref, computed, shallowRef } from 'vue'
import { diagnostic, HISTORY_LIMIT, readHistory, writeHistory, type Diagnostic } from '@/lib/logHistory'
import type { VideoTask } from '@/types'

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'
export type LogCategory = 'submit' | 'poll' | 'http' | 'task' | 'settings' | 'test' | 'ai'

export interface LogEntry {
  id: number
  ts: number
  level: LogLevel
  category: LogCategory
  message: string
  data?: unknown
  /** 供展开和搜索使用的轻量文本，完整内容只保留在 data 中。 */
  dataText?: string
  abbreviated: boolean
  dataSize: number
  taskId?: string
  /** 本地任务的 createdAt；手动重试会更新，恢复轮询不变。 */
  submittedAt?: number
}

const MAX_ENTRIES = 500
// 单次生成可内联数十 MB 的素材，除条数外也限制保留的字符总量。
const MAX_DATA_CHARS = 96 * 1024 * 1024

function restoredEntry({ status, ...entry }: Diagnostic, id: number): LogEntry {
  const data = status ? { status } : undefined
  return { ...entry, id, data, ...describeData(data) }
}

function describeData(data: unknown) {
  let dataText: string | undefined
  let omitted = 0
  if (data != null) {
    try {
      dataText = JSON.stringify(data, (_, value) => {
        if (typeof value !== 'string' || value.length <= (value.startsWith('data:') ? 256 : 16384)) return value
        const preview = `${value.slice(0, 80)}… [${value.length}]`
        omitted += value.length - preview.length
        return preview
      }, 2)
    } catch {
      dataText = String(data)
    }
  }
  return { dataText, abbreviated: omitted > 0, dataSize: (dataText?.length ?? 0) + omitted }
}

export function isSubmitRequest(entry: LogEntry): entry is LogEntry & { data: { method: string; body: unknown } } {
  const { data } = entry
  return entry.category === 'submit' && entry.level === 'info' && !!data && typeof data === 'object'
    && 'method' in data && typeof data.method === 'string' && 'body' in data
}

export function exportEntries(entries: LogEntry[]) {
  return entries.map(({ id, ts, level, category, message, data, taskId, submittedAt }) => ({
    id, ts, level, category, message, data, taskId, submittedAt,
  }))
}

export const useLogsStore = defineStore('logs', () => {
  const storageFailed = ref(false)
  const isVerbose = ref(true)
  let seq = 1
  let pastId = -1
  let restored = false

  function load() {
    try {
      return readHistory()
    } catch {
      storageFailed.value = true
      return { seeded: true, entries: [] }
    }
  }

  function save(history: ReturnType<typeof readHistory>) {
    try {
      writeHistory(history)
      storageFailed.value = false
    } catch {
      // 日志存储不可用时仍保留内存日志，不能再调用 logger。
      storageFailed.value = true
    }
  }

  // 历史记录分配递减的负 ID，异步加载任务时不改变已显示行的 ID 或顺序。
  const entries = shallowRef<LogEntry[]>(load().entries.map(e => restoredEntry(e, pastId--)))

  function restoreFailures(tasks: VideoTask[]) {
    if (restored) return
    restored = true
    const history = load()
    if (history.seeded) return
    const failures = tasks.filter(task => (task.status === 'failed' || task.status === 'expired') && typeof task.error === 'string')
      .sort((a, b) => (b.finishedAt ?? b.createdAt) - (a.finishedAt ?? a.createdAt))
      .slice(0, HISTORY_LIMIT - history.entries.length)
      .map(task => diagnostic({
        ts: task.finishedAt ?? task.createdAt, level: 'error', category: task.remoteTaskId ? 'poll' : 'submit',
        message: task.prompt ? task.error!.replaceAll(task.prompt, '***') : task.error!,
        taskId: task.id, submittedAt: task.createdAt, data: { status: task.status },
      }))
    save({ seeded: true, entries: [...history.entries, ...failures] })
    entries.value = [...entries.value, ...failures.map(e => restoredEntry(e, pastId--))].slice(0, MAX_ENTRIES)
  }

  const unreadErrors = computed(() => entries.value.filter(e => e.level === 'error').length)

  function push(level: LogLevel, category: LogCategory, message: string, data?: unknown, taskId?: string, submittedAt?: number) {
    if (!isVerbose.value && level !== 'warn' && level !== 'error') return
    const entry = { id: seq++, ts: Date.now(), level, category, message, data, taskId, submittedAt, ...describeData(data) }
    const next: LogEntry[] = [entry]
    let size = entry.dataSize
    for (const previous of entries.value) {
      if (next.length >= MAX_ENTRIES) break
      size += previous.dataSize
      if (size > MAX_DATA_CHARS) {
        // 单个超大请求也要能在响应到达后查看；最多为最新的一次提交破例。
        if (isSubmitRequest(previous) && !next.some(isSubmitRequest)) next.push(previous)
        break
      }
      next.push(previous)
    }
    entries.value = next
    if (level === 'warn' || level === 'error') {
      // 追加前重新读取，避免把其他标签页已清除的旧日志写回来。
      const history = load()
      history.entries.unshift(diagnostic(entry))
      save(history)
    }
  }

  function clear() {
    restored = true
    entries.value = []
    save({ seeded: true, entries: [] })
  }

  function setVerbose(enabled: boolean) {
    isVerbose.value = enabled
  }

  return { entries, isVerbose, unreadErrors, storageFailed, push, clear, setVerbose, restoreFailures }
})
