import type { ProviderProfile, ProxyConfig } from '@/types'
import { httpFetch, buildApiUrl } from '@/net/httpClient'
import { MODEL_META, SEEDANCE_25_MAX_REQUEST_BYTES } from '@/config/models'
import { buildSeedancePayload } from './seedancePayload'
import { log, redactJson, redactText } from '@/lib/logger'
import { useI18nStore } from '@/stores/i18n'
import type { PollResult, SubmitContext, VideoProvider } from './types'

// 火山 Seedance 响应里的任务对象
interface SeedanceTask {
  id?: string
  task_id?: string
  status?: string
  error?: { code?: string; message?: string } | null
  content?: { video_url?: string; last_frame_url?: string } | null
}

// 从提交响应里取 task id（兼容多种包装）
function extractTaskId(payload: unknown): string {
  const { t } = useI18nStore()
  if (payload == null) throw new Error(t('error.emptySubmitResponse'))
  const obj = payload as Record<string, unknown>
  const direct = (obj.id ?? obj.task_id) as string | undefined
  if (direct) return direct
  const inner = (obj.data ?? obj.result) as Record<string, unknown> | undefined
  const innerId = inner ? ((inner.id ?? inner.task_id) as string | undefined) : undefined
  if (innerId) return innerId
  throw new Error(t('error.noTaskIdInResponse'))
}

function parseTask(payload: unknown): SeedanceTask {
  const obj = payload as Record<string, unknown>
  // 兼容 { data: {...} } 包装
  const inner = (obj.data ?? obj.result ?? obj) as SeedanceTask
  return inner
}

function authHeaders(profile: ProviderProfile, json = true): Record<string, string> {
  const h: Record<string, string> = {
    Authorization: `Bearer ${profile.apiKey}`,
  }
  if (json) h['Content-Type'] = 'application/json'
  return h
}

export const seedanceProvider: VideoProvider = {
  async submit(ctx: SubmitContext): Promise<{ remoteTaskId: string }> {
    const { t } = useI18nStore()
    const { task, assets, profile, proxy, signal } = ctx
    if (assets.length !== task.assetIds.length) throw new Error(t('error.retrySource'))
    const payload = await buildSeedancePayload(task.params, task.prompt, assets)
    payload.model = task.modelId || profile.model || task.params.model
    const body = JSON.stringify(payload)
    // 素材预检不含提示词和 JSON 开销；对可能超限的请求按 UTF-8 实际字节数复核。
    if (MODEL_META[task.params.model]?.family === '2.5' && body.length * 3 > SEEDANCE_25_MAX_REQUEST_BYTES &&
        new Blob([body]).size > SEEDANCE_25_MAX_REQUEST_BYTES) {
      throw new Error(t('validate.requestSize'))
    }
    const url = buildApiUrl(profile.baseUrl, '/contents/generations/tasks')
    const res = await httpFetch<unknown>(url, {
      method: 'POST',
      headers: authHeaders(profile),
      body,
      timeoutSec: ctx.timeoutSec ?? profile.timeout,
      signal,
      proxy,
      logCategory: 'submit',
      redactApiKey: profile.apiKey,
      taskId: task.id,
      submittedAt: task.createdAt,
    })
    const remoteTaskId = extractTaskId(res)
    log.info('submit', t('log.enqueuedLocal', { id: remoteTaskId }), undefined, task.id, task.createdAt)
    await ctx.onEnqueued(remoteTaskId)
    return { remoteTaskId }
  },

  async poll(
    profile: ProviderProfile,
    remoteTaskId: string,
    signal: AbortSignal,
    proxy?: ProxyConfig,
    taskId?: string,
    submittedAt?: number,
  ): Promise<PollResult> {
    const { t } = useI18nStore()
    const url = buildApiUrl(profile.baseUrl, `/contents/generations/tasks/${encodeURIComponent(remoteTaskId)}`)
    const res = await httpFetch<unknown>(url, {
      method: 'GET',
      headers: authHeaders(profile, false),
      timeoutSec: profile.timeout,
      signal,
      proxy,
      logCategory: 'poll',
      taskId,
      submittedAt,
      redactApiKey: profile.apiKey,
      retry: { retries: 2 },
    })
    log.debug('poll', t('log.rawPollResponse'), redactJson(res, profile.apiKey), taskId, submittedAt)
    const task = parseTask(res)
    const status = (task.status ?? '').toLowerCase()
    if (status === 'succeeded') {
      const videoUrl = task.content?.video_url
      if (!videoUrl) {
        return { status: 'failed', error: t('error.noVideoUrl') }
      }
      log.info('poll', t('log.successVideoUrl', { url: redactText(videoUrl, profile.apiKey).slice(0, 80) }), undefined, taskId, submittedAt)
      return {
        status: 'succeeded',
        videoUrl,
        lastFrameUrl: task.content?.last_frame_url,
      }
    }
    if (status === 'failed' || status === 'cancelled' || status === 'expired') {
      const message = task.error?.message
      return { status, error: typeof message === 'string' && message ? redactText(message, profile.apiKey) : t('error.genFailed', { status }) }
    }
    // queued / running / 未知
    return { status: 'running' }
  },
}
