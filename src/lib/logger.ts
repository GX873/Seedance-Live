import { useLogsStore, type LogCategory, type LogLevel } from '@/stores/logs'

const credential = /^(?:proxy-authorization|authorization|cookie|set-cookie|(?:x[-_])?(?:api[-_]?key|(?:(?:access|refresh|id|auth)[-_]?)?token)|pass(?:word|wd)?|(?:client[-_]?)?secret)$/i

export function redactText(text: string, apiKey?: string): string {
  if (apiKey) text = text.replaceAll(apiKey, '***')
  return text.replace(/([?&](?:key|api[-_]?key|(?:(?:access|refresh|id|auth)[-_]?)?token|(?:x-[\w-]+-)?signature|secret)=)[^&#\s"']+/gi, '$1***')
}

export function redactHeaders(headers?: Record<string, string>, apiKey?: string): Record<string, string> | undefined {
  if (!headers) return undefined
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(headers)) {
    out[k] = credential.test(k) ? (/^Bearer\s/i.test(v) ? 'Bearer ***' : '***') : redactText(v, apiKey)
  }
  return out
}

// 只处理用于日志的 JSON 副本；自定义模板可在任意字段中插入 API Key。
export function redactJson(value: unknown, apiKey?: string): unknown {
  if (typeof value === 'string') return redactText(value, apiKey)
  if (Array.isArray(value)) return value.map(item => redactJson(item, apiKey))
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [
      apiKey ? k.replaceAll(apiKey, '***') : k, credential.test(k) ? '***' : redactJson(v, apiKey),
    ]))
  }
  return value
}

// 直接用 store push；store 在 Pinia 初始化后可用。调用方都在组件/store 运行时，安全。
function push(level: LogLevel, category: LogCategory, message: string, data?: unknown, taskId?: string) {
  try {
    useLogsStore().push(level, category, message, data, taskId)
  } catch {
    // store 未初始化时仅输出下方的控制台日志
  }
  // 不让控制台另外持有提交内容（可能包含几十 MB 的私有素材）。
  const fn = level === 'debug' ? console.log : level === 'warn' ? console.warn : level === 'error' ? console.error : console.info
  fn(`[${category}] ${message}`, category === 'submit' ? '' : data ?? '')
}

export const log = {
  debug: (category: LogCategory, message: string, data?: unknown, taskId?: string) => push('debug', category, message, data, taskId),
  info: (category: LogCategory, message: string, data?: unknown, taskId?: string) => push('info', category, message, data, taskId),
  warn: (category: LogCategory, message: string, data?: unknown, taskId?: string) => push('warn', category, message, data, taskId),
  error: (category: LogCategory, message: string, data?: unknown, taskId?: string) => push('error', category, message, data, taskId),
}
