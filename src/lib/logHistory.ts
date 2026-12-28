import type { LogCategory, LogEntry } from '@/stores/logs'

const KEY = 'seedance-live:diagnostics:v1'
export const HISTORY_LIMIT = 100
const MAX_MESSAGE = 512
const categories: LogCategory[] = ['submit', 'poll', 'http', 'task', 'settings', 'test', 'ai']

export interface Diagnostic {
  ts: number
  level: 'warn' | 'error'
  category: LogCategory
  message: string
  taskId?: string
  submittedAt?: number
  status?: 'failed' | 'expired'
}

interface History {
  seeded: boolean
  entries: Diagnostic[]
}

// 超出 Date 可表示范围的整数会导致分组时间格式化失败。
function validTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 8.64e15
}

// HTTP 错误可能把整份响应、甚至另一层 JSON 放进 message。只提取错误码和原因。
function errorText(text: string, depth = 0): string {
  const start = text.indexOf('{')
  if (start < 0) return text
  const prefix = text.slice(0, start)
  if (depth >= 3) return `${prefix}…`
  try {
    const obj = JSON.parse(text.slice(start))
    const error = obj.error ?? obj
    const code = typeof error.code === 'string' && /^[\w.-]{1,64}$/.test(error.code) ? `${error.code} ` : ''
    const reason = typeof error === 'string' ? error : error.message
    return prefix + code + (typeof reason === 'string' ? errorText(reason, depth + 1) : '…')
  } catch {
    return `${prefix}…`
  }
}

// 预览 dataText 仍可能包含原始素材片段。持久化时不复制 data、请求头或响应对象。
export function diagnostic(entry: Pick<LogEntry, 'ts' | 'level' | 'category' | 'message' | 'taskId' | 'submittedAt' | 'data'>): Diagnostic {
  const { ts, level, category, data } = entry
  const taskId = entry.taskId && /^[\w-]{1,80}$/.test(entry.taskId) ? entry.taskId : undefined
  const status = data && typeof data === 'object' && 'status' in data ? data.status : undefined
  const message = errorText(entry.message.slice(0, 4096))
    .replace(/(?:https?|asset|blob):\/\/[^\s"'<>]+|data:[^\s"'<>]+/gi, '***')
    .replace(/\b(?:bearer|basic)\s+\S+|\bsk-[\w-]+|[\w+/=-]{64,}/gi, '***')
    .replace(/(?:\b(?:authorization|cookie|api[-_ ]?key|key|(?:access|refresh|id|auth)?[-_]?token|password|secret|signature|prompt|body|content|messages|base64)\b|提示词|密钥)["']?\s*[:=：][\s\S]*/i, '***')
    .slice(0, MAX_MESSAGE)
  return {
    ts, level: level === 'warn' ? 'warn' : 'error', category, message,
    taskId, submittedAt: taskId && validTimestamp(entry.submittedAt) ? entry.submittedAt : undefined,
    status: status === 'failed' || status === 'expired' ? status : undefined,
  }
}

export function readHistory(): History {
  const raw = localStorage.getItem(KEY)
  if (!raw) return { seeded: false, entries: [] }
  const history: History = JSON.parse(raw)
  if (!Array.isArray(history?.entries)) throw new Error('Invalid log history')
  const entries = history.entries.slice(0, HISTORY_LIMIT).filter(e => e && validTimestamp(e.ts)
    && (e.level === 'warn' || e.level === 'error') && categories.includes(e.category)
    && typeof e.message === 'string' && e.message.length <= MAX_MESSAGE
    && (e.taskId === undefined || (typeof e.taskId === 'string' && /^[\w-]{1,80}$/.test(e.taskId)))
    && (e.status === undefined || e.status === 'failed' || e.status === 'expired'))
    .map(({ ts, level, category, message, taskId, submittedAt, status }) => ({
      ts, level, category, message, taskId, status,
      submittedAt: taskId && validTimestamp(submittedAt) ? submittedAt : undefined,
    }))
  return { seeded: history.seeded === true, entries }
}

// 仅在告警/失败时同步写入小快照，立即刷新也无需等待异步队列。空快照保留已回填标记。
export function writeHistory(history: History) {
  localStorage.setItem(KEY, JSON.stringify({ seeded: history.seeded, entries: history.entries.slice(0, HISTORY_LIMIT) }))
}
