import { defineStore } from 'pinia'
import { ref, computed, shallowRef } from 'vue'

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
}

const MAX_ENTRIES = 500
// 单次生成可内联数十 MB 的素材，除条数外也限制保留的字符总量。
const MAX_DATA_CHARS = 96 * 1024 * 1024
let seq = 1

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
  return entries.map(({ id, ts, level, category, message, data, taskId }) => ({ id, ts, level, category, message, data, taskId }))
}

export const useLogsStore = defineStore('logs', () => {
  const entries = shallowRef<LogEntry[]>([])
  const isVerbose = ref(true)

  const unreadErrors = computed(() => entries.value.filter(e => e.level === 'error').length)

  function push(level: LogLevel, category: LogCategory, message: string, data?: unknown, taskId?: string) {
    if (!isVerbose.value && level !== 'warn' && level !== 'error') return
    const entry = { id: seq++, ts: Date.now(), level, category, message, data, taskId, ...describeData(data) }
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
  }

  function clear() {
    entries.value = []
  }

  function setVerbose(enabled: boolean) {
    isVerbose.value = enabled
  }

  return { entries, isVerbose, unreadErrors, push, clear, setVerbose }
})
