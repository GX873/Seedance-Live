import type { ProviderProfile, ProxyConfig, VideoTask } from '@/types'
import { isRecoverableError } from '@/types'
import type { SubmitContext } from '@/provider/types'
import { resolveProvider } from '@/provider/resolve'
import { getAssets } from '@/db/repos'
import { saveTaskResult } from '@/services/taskResult'
import { log } from '@/lib/logger'
import { videoProviderChanged } from '@/lib/referenceVideo'
import {
  POLL_LOG_EVERY_SEC,
  POLL_MAX_DURATION_SEC,
  RECOVER_DELAY_MS,
  RECOVER_MAX_ATTEMPTS,
  SUBMIT_TIMEOUT_SEC,
} from '@/config/options'

export interface TaskRunnerDependencies {
  getTask: (taskId: string) => VideoTask | undefined
  patchTask: (taskId: string, patch: Partial<VideoTask>) => Promise<void>
  replaceTask: (task: VideoTask) => void
  getProfile: (task: VideoTask) => ProviderProfile
  getProxy: () => ProxyConfig | undefined
  getPollIntervalSec: () => number
  translate: (key: string, params?: Record<string, string | number>) => string
  onStorageError: (error: unknown, task: VideoTask) => void
  onSucceeded: (task: VideoTask) => void
}

export interface TaskRunner {
  execute: (taskId: string) => Promise<void>
  resumePolling: (taskId: string) => Promise<void>
  cancel: (taskId: string) => void
  reset: (taskId: string) => void
  dispose: () => void
}

export function createTaskRunner(deps: TaskRunnerDependencies): TaskRunner {
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  const controllers = new Map<string, AbortController>()
  const recoverAttempts = new Map<string, number>()
  const activeRuns = new Map<string, symbol>()
  const tr = deps.translate

  function clearTimer(taskId: string) {
    const timer = timers.get(taskId)
    if (timer) clearTimeout(timer)
    timers.delete(taskId)
  }

  function clearController(taskId: string, abort: boolean) {
    const controller = controllers.get(taskId)
    if (abort) controller?.abort()
    controllers.delete(taskId)
  }

  function releaseController(taskId: string, controller: AbortController) {
    if (controllers.get(taskId) === controller) controllers.delete(taskId)
  }

  function cleanupTerminal(taskId: string) {
    clearTimer(taskId)
    clearController(taskId, false)
    recoverAttempts.delete(taskId)
  }

  function newController(taskId: string): AbortController {
    clearController(taskId, true)
    const controller = new AbortController()
    controllers.set(taskId, controller)
    return controller
  }

  async function execute(taskId: string) {
    if (activeRuns.has(taskId)) return
    const initialTask = deps.getTask(taskId)
    if (!initialTask) return
    const submittedAt = initialTask.createdAt
    const runToken = Symbol(taskId)
    activeRuns.set(taskId, runToken)
    clearTimer(taskId)
    const controller = newController(taskId)
    const profile = deps.getProfile(initialTask)
    const provider = resolveProvider(profile)

    log.info('submit', tr('log.submitStarted', { kind: profile.kind }), {
      profile: profile.name,
      model: initialTask.modelId || profile.model || initialTask.params.model,
      prompt: initialTask.prompt.slice(0, 60),
    }, taskId, submittedAt)

    try {
      await deps.patchTask(taskId, { status: 'running', error: null })
      const task = deps.getTask(taskId)
      if (!task || controller.signal.aborted) return
      const assets = await getAssets(task.assetIds)
      if (videoProviderChanged(task, profile, assets)) throw new Error(tr('error.videoProviderChanged'))
      const context: SubmitContext = {
        task,
        assets,
        profile,
        proxy: deps.getProxy(),
        signal: controller.signal,
        timeoutSec: SUBMIT_TIMEOUT_SEC,
        onEnqueued: async (remoteTaskId) => {
          if (controller.signal.aborted) return
          log.info('submit', tr('log.enqueued', { id: remoteTaskId }), undefined, taskId, submittedAt)
          await deps.patchTask(taskId, { remoteTaskId, recoverable: false, remoteStatus: 'queued' })
        },
      }
      await provider.submit(context)
      if (!controller.signal.aborted) await pollLoop(taskId, controller, submittedAt)
    } catch (error) {
      if (controller.signal.aborted) return
      const currentTask = deps.getTask(taskId)
      const message = errorMessage(error, initialTask, profile)
      if (isRecoverableError(error) && currentTask?.remoteTaskId) {
        await markRecoverable(taskId, message)
        scheduleRecover(taskId, submittedAt)
      } else {
        log.error('submit', tr('log.submitFailed', { msg: message }), undefined, taskId, submittedAt)
        await deps.patchTask(taskId, {
          status: 'failed',
          error: message,
          recoverable: false,
          finishedAt: Date.now(),
          elapsed: Date.now() - (currentTask?.createdAt ?? Date.now()),
        })
        cleanupTerminal(taskId)
      }
    } finally {
      if (activeRuns.get(taskId) === runToken) activeRuns.delete(taskId)
      releaseController(taskId, controller)
    }
  }

  async function resumePolling(taskId: string) {
    if (activeRuns.has(taskId)) return
    const task = deps.getTask(taskId)
    if (!task?.remoteTaskId) return
    const runToken = Symbol(taskId)
    activeRuns.set(taskId, runToken)
    clearTimer(taskId)
    const controller = newController(taskId)
    try {
      await pollLoop(taskId, controller, task.createdAt)
    } finally {
      if (activeRuns.get(taskId) === runToken) activeRuns.delete(taskId)
      releaseController(taskId, controller)
    }
  }

  async function pollLoop(taskId: string, controller: AbortController, submittedAt: number) {
    const initialTask = deps.getTask(taskId)
    if (!initialTask?.remoteTaskId) {
      log.warn('poll', tr('log.pollCannotStart'), { taskId }, taskId, submittedAt)
      return
    }
    const profile = deps.getProfile(initialTask)
    const provider = resolveProvider(profile)
    const intervalSec = profile.kind === 'custom' && profile.custom?.pollIntervalSec
      ? profile.custom.pollIntervalSec
      : undefined
    const pollIntervalSec = intervalSec ?? deps.getPollIntervalSec()
    const startedAt = Date.now()
    let lastHeartbeat = 0
    log.info('poll', tr('log.pollStarted', {
      id: initialTask.remoteTaskId,
      interval: pollIntervalSec,
      max: POLL_MAX_DURATION_SEC,
    }), undefined, taskId, submittedAt)

    while (!controller.signal.aborted) {
      const currentTask = deps.getTask(taskId)
      if (!currentTask || currentTask.status === 'cancelled' || !currentTask.remoteTaskId) return
      const elapsedMs = Date.now() - startedAt
      if (elapsedMs > POLL_MAX_DURATION_SEC * 1000) {
        const error = tr('error.timeout', { n: Math.round(elapsedMs / 1000) })
        log.error('poll', error, undefined, taskId, submittedAt)
        await deps.patchTask(taskId, {
          status: 'failed',
          error,
          recoverable: false,
          finishedAt: Date.now(),
          elapsed: Date.now() - currentTask.createdAt,
        })
        cleanupTerminal(taskId)
        return
      }

      try {
        const result = await provider.poll(profile, currentTask.remoteTaskId, controller.signal, deps.getProxy(), taskId, submittedAt)
        if (controller.signal.aborted) return
        recoverAttempts.delete(taskId)
        if (result.status === 'succeeded') {
          const latestTask = deps.getTask(taskId)
          if (!latestTask || latestTask.status === 'cancelled') return
          try {
            const saved = await saveTaskResult({
              task: latestTask,
              result,
              signal: controller.signal,
              noVideoUrlMessage: tr('error.noVideoUrl'),
              proxy: deps.getProxy(),
            })
            // 取消竞态说明：saveTaskResult 通过原子事务将 task 状态写入 DB 为 succeeded。
            // 若此后检测到取消信号，DB 中保留 succeeded（任务确实已完成并持久化），
            // 但本次不更新内存状态。下次页面加载时 initTasks 会从 DB 恢复为 succeeded。
            // 这是正确行为：远端任务已完成、视频已下载，取消操作来得太晚。
            if (controller.signal.aborted || deps.getTask(taskId)?.status === 'cancelled') return
            deps.replaceTask(saved.task)
            if (saved.videoDownloaded) log.info('poll', tr('log.videoDownloaded', { n: saved.videoSize }), undefined, taskId, submittedAt)
            else log.warn('poll', tr('log.videoDownloadFailed'), undefined, taskId, submittedAt)
            deps.onSucceeded(saved.task)
          } catch (error) {
            if (controller.signal.aborted) return
            const message = errorMessage(error, initialTask, profile)
            log.error('task', tr('log.saveFailed', { msg: message }), undefined, taskId, submittedAt)
            deps.onStorageError(error, latestTask)
            const failedTask: VideoTask = {
              ...latestTask,
              status: 'failed',
              remoteStatus: result.status,
              error: message,
              recoverable: false,
              finishedAt: Date.now(),
              elapsed: Date.now() - latestTask.createdAt,
            }
            deps.replaceTask(failedTask)
            try { await deps.patchTask(taskId, failedTask) } catch { /* 存储不可用时仅保留内存状态 */ }
          }
          cleanupTerminal(taskId)
          return
        }
        if (result.status === 'failed' || result.status === 'cancelled' || result.status === 'expired') {
          const error = result.error ? errorMessage(result.error, currentTask, profile) : tr('error.genFailed', { status: result.status })
          if (result.status === 'cancelled') log.info('poll', tr('log.pollCancelled'), undefined, taskId, submittedAt)
          else log.error('poll', error, { status: result.status }, taskId, submittedAt)
          await deps.patchTask(taskId, {
            status: result.status,
            remoteStatus: result.status,
            error,
            errorDetails: result.details,
            recoverable: false,
            finishedAt: Date.now(),
            elapsed: Date.now() - currentTask.createdAt,
          })
          cleanupTerminal(taskId)
          return
        }
        await deps.patchTask(taskId, { remoteStatus: result.status, progress: result.progress, recoverable: false })
        const now = Date.now()
        if (now - lastHeartbeat >= POLL_LOG_EVERY_SEC * 1000) {
          lastHeartbeat = now
          log.info('poll', tr('log.pollRunning', { n: Math.round((now - startedAt) / 1000) }), {
            remoteStatus: result.status,
            progress: result.progress,
          }, taskId, submittedAt)
        }
      } catch (error) {
        if (controller.signal.aborted) return
        const message = errorMessage(error, initialTask, profile)
        if (isRecoverableError(error)) {
          await markRecoverable(taskId, message)
          scheduleRecover(taskId, submittedAt)
          return
        }
        log.warn('poll', tr('log.pollErrorRetry', { msg: message }), undefined, taskId, submittedAt)
      }

      try {
        await sleep(pollIntervalSec * 1000, controller.signal)
      } catch {
        return
      }
    }
  }

  async function markRecoverable(taskId: string, error: string) {
    await deps.patchTask(taskId, { status: 'running', recoverable: true, error })
  }

  function scheduleRecover(taskId: string, submittedAt: number) {
    clearTimer(taskId)
    const attempts = (recoverAttempts.get(taskId) ?? 0) + 1
    recoverAttempts.set(taskId, attempts)
    if (attempts > RECOVER_MAX_ATTEMPTS) {
      recoverAttempts.delete(taskId)
      const error = tr('error.recoverExhausted')
      log.error('poll', error, undefined, taskId, submittedAt)
      void deps.patchTask(taskId, {
        status: 'failed',
        error,
        recoverable: false,
        finishedAt: Date.now(),
      }).finally(() => cleanupTerminal(taskId))
      return
    }
    const timer = setTimeout(() => {
      timers.delete(taskId)
      void resumePolling(taskId)
    }, RECOVER_DELAY_MS)
    timers.set(taskId, timer)
  }

  function cancel(taskId: string) {
    clearTimer(taskId)
    clearController(taskId, true)
    recoverAttempts.delete(taskId)
    activeRuns.delete(taskId)
  }

  function reset(taskId: string) {
    cancel(taskId)
  }

  function dispose() {
    for (const taskId of new Set([...timers.keys(), ...controllers.keys()])) cancel(taskId)
  }

  return { execute, resumePolling, cancel, reset, dispose }
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('aborted'))
      return
    }
    const timer = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => {
      clearTimeout(timer)
      reject(new Error('aborted'))
    }, { once: true })
  })
}

function errorMessage(error: unknown, task: VideoTask, profile: ProviderProfile): string {
  let message = error instanceof Error ? error.message : String(error)
  // 供应商可能在错误正文中回显请求参数，不能把它们复制到诊断日志。
  if (profile.apiKey) message = message.replaceAll(profile.apiKey, '***')
  if (task.prompt) message = message.replaceAll(task.prompt, '***')
  return message
}
