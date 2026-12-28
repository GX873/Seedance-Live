import type { LogEntry } from '@/stores/logs'

export function logGroupKey(entry: LogEntry): string {
  if (!entry.taskId) return 'system'
  if (entry.submittedAt != null) return `task:${entry.taskId}:${entry.submittedAt}`

  // 旧摘要没有提交时间。每条明确的终态单列，不猜测其他警告对应哪次重试。
  const data = entry.data
  const terminal = data && typeof data === 'object' && 'status' in data
    && (data.status === 'failed' || data.status === 'expired')
  return terminal ? `terminal:${entry.id}` : `legacy:${entry.taskId}`
}

export interface LogGroup {
  key: string
  taskId?: string
  submittedAt?: number
  entries: LogEntry[]
  errors: number
}

export function groupLogs(entries: LogEntry[]) {
  const groups = new Map<string, LogGroup>()
  for (const entry of entries) {
    const key = logGroupKey(entry)
    let group = groups.get(key)
    if (!group) {
      group = { key, taskId: entry.taskId, submittedAt: entry.submittedAt, entries: [], errors: 0 }
      groups.set(key, group)
    }
    group.entries.push(entry)
    if (entry.level === 'error') group.errors++
  }
  return groups
}
