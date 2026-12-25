<script setup lang="ts">
import { onUnmounted, ref, watch } from 'vue'
import type { VideoTask } from '@/types'
import { useI18nStore } from '@/stores/i18n'
import { useToastStore } from '@/stores/toast'
import { saveBlob, saveUrl } from '@/lib/download'
import Icon from '@/components/common/Icon.vue'
import Modal from '@/components/common/Modal.vue'

const props = defineProps<{ task: VideoTask; videoUrl: string | null; compact?: boolean }>()
const { t } = useI18nStore()
const toast = useToastStore()
const progress = ref<number | null>(null)
let active: AbortController | undefined

function cancel() {
  active?.abort()
}
onUnmounted(cancel)
watch(() => props.task.id, cancel)

async function download() {
  const { task, videoUrl } = props
  const url = videoUrl || task.videoUrl
  if (active || !url) return
  const name = `seedance-${task.id.slice(0, 8)}`
  const mark = task.params.customWatermark
  if (!mark) {
    if (videoUrl) {
      const anchor = document.createElement('a')
      anchor.href = videoUrl
      anchor.download = `${name}.mp4`
      anchor.click()
    } else {
      await saveUrl(url, `${name}.mp4`)
    }
    return
  }
  const controller = new AbortController()
  const { signal } = controller
  active = controller
  progress.value = 0
  let errorKey = 'mark.sourceError'
  try {
    const response = await fetch(url, { signal })
    if (!response.ok) throw new Error(String(response.status))
    const source = await response.blob()
    errorKey = 'mark.exportError'
    const { exportWatermarkedVideo } = await import('@/services/watermarkExport')
    const output = await exportWatermarkedVideo(source, mark, signal, fraction => {
      progress.value = Math.round(fraction * 100)
    })
    if (!signal.aborted) saveBlob(output, `${name}-watermark.${output.type === 'video/webm' ? 'webm' : 'mp4'}`)
  } catch {
    if (!signal.aborted) toast.show(t(errorKey), 'error', 7000)
  } finally {
    active = undefined
    progress.value = null
  }
}
</script>

<template>
  <button :class="compact ? 'icon-btn' : 'primary'" :disabled="progress !== null || (!videoUrl && !task.videoUrl)"
    :title="t(task.params.customWatermark ? 'mark.download' : 'gallery.download')" @click="download">
    <Icon name="download" :size="compact ? 18 : 15" /><template v-if="!compact">{{ t('gallery.download') }}</template>
  </button>
  <Modal v-if="progress !== null" show :title="t('mark.export')" width="390px" @close="cancel">
    <div role="status" class="flex gap-3 items-center mb-5">
      <progress :value="progress" max="100" class="flex-1 min-w-0 h-1.5 accent-th-accent" />{{ progress }}%
    </div>
    <button class="btn w-full" @click="cancel">{{ t('mark.cancel') }}</button>
  </Modal>
</template>
