import { ref, watch, onUnmounted } from 'vue'
import type { VideoTask } from '@/types'
import { useTasksStore } from '@/stores/tasks'
import { useComposerStore } from '@/stores/composer'
import { useToastStore } from '@/stores/toast'
import { useI18nStore } from '@/stores/i18n'

/**
 * 加载任务的封面 / 视频 / 末帧 URL，并在重载与卸载时释放占用的 blob: URL。
 *
 * 监听任务 id、状态及各媒体 id 的变化自动重载——任务切换、状态推进、
 * 视频下载完成等场景都会触发对应媒体的刷新。
 *
 * @param getTask 返回当前任务的 getter（可为 undefined）
 */
export function useTaskMedia(getTask: () => VideoTask | undefined) {
  const tasks = useTasksStore()
  const videoUrl = ref<string | null>(null)
  const coverUrl = ref<string | null>(null)
  const lastFrameUrl = ref<string | null>(null)

  function revokeVideo() {
    if (videoUrl.value?.startsWith('blob:')) URL.revokeObjectURL(videoUrl.value)
  }

  let revision = 0
  async function loadMedia() {
    const current = ++revision
    // 先释放上一轮的 blob: URL，避免每次重载都泄漏一个 object URL
    revokeVideo()
    videoUrl.value = null
    coverUrl.value = null
    lastFrameUrl.value = null
    const task = getTask()
    if (!task) return
    const cover = await tasks.resolveCoverUrl(task)
    if (current !== revision) return
    coverUrl.value = cover
    if (task.status === 'succeeded') {
      const url = await tasks.resolveVideoUrl(task)
      if (current !== revision) {
        if (url?.startsWith('blob:')) URL.revokeObjectURL(url)
        return
      }
      videoUrl.value = url
    }
    if (task.lastFrameImageId) {
      const last = await tasks.resolveLastFrameUrl(task)
      if (current === revision) lastFrameUrl.value = last
    }
  }

  // Editing local watermark metadata must not reload the player or revoke the video URL.
  watch([
    () => getTask()?.id, () => getTask()?.status, () => getTask()?.videoBlobId,
    () => getTask()?.videoUrl, () => getTask()?.coverImageId, () => getTask()?.lastFrameImageId,
  ], loadMedia, { immediate: true })

  onUnmounted(() => { revision++; revokeVideo() })

  return { videoUrl, coverUrl, lastFrameUrl, reload: loadMedia }
}

/**
 * 任务操作集合：重试 / 取消 / 删除 / 续帧 / 复用配置。
 *
 * 这些 action 只负责数据层动作与提示，不处理 UI 关闭——由调用方
 * （如详情弹窗）在动作完成后自行决定是否关闭。
 *
 * @param getTask 返回当前任务的 getter
 */
export function useTaskActions(getTask: () => VideoTask | undefined) {
  const tasks = useTasksStore()
  const composer = useComposerStore()
  const toast = useToastStore()
  const { t } = useI18nStore()

  async function retry() {
    const task = getTask()
    if (!task) return
    const result = await tasks.retryTask(task.id)
    if (!result.ok) toast.show(result.error, 'error', 6000)
    else toast.show(t('toast.retried'), 'success')
  }

  async function cancel() {
    const task = getTask()
    if (!task) return
    await tasks.cancelTask(task.id)
  }

  async function remove() {
    const task = getTask()
    if (!task) return
    await tasks.removeTask(task.id)
  }

  /** 续帧：用当前任务的末帧作为新任务的首帧。 */
  async function continueFrame() {
    const task = getTask()
    if (!task) return
    const res = await tasks.continueFromTask(task.id)
    if (!res.ok) toast.show(res.error ?? t('toast.chainFailed'), 'error')
    else toast.show(t('toast.chained'), 'success')
  }

  /** 复用任务的提示词与参数到输入区。 */
  function reuseConfig() {
    const task = getTask()
    if (!task) return
    composer.setPrompt(task.prompt)
    composer.patchParams({ referenceTaskType: undefined, ...task.params })
    // Reuse editable text, but never silently re-enable a baked-in provider mark.
    composer.setWatermark(task.params.customWatermark ?? false)
    toast.show(t('toast.configLoaded'), 'info')
  }

  return { retry, cancel, remove, continueFrame, reuseConfig }
}
