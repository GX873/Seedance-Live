<script setup lang="ts">
import { computed } from 'vue'
import type { VideoTask } from '@/types'
import { useTicker } from '@/composables/useTicker'
import { imageRatioHint } from '@/lib/seedanceImage'
import { useTaskMedia } from '@/composables/useTaskItem'
import { useI18nStore } from '@/stores/i18n'
import { MODEL_META } from '@/config/models'
import Icon from '@/components/common/Icon.vue'
import TaskVideo from './TaskVideo.vue'
import TaskActions from './TaskActions.vue'

const props = defineProps<{ task: VideoTask }>()
const emit = defineEmits<{ open: [] }>()
const { t } = useI18nStore()
const { coverUrl, videoUrl } = useTaskMedia(() => props.task)
const now = useTicker(() => props.task.status === 'running')
const elapsedSec = computed(() => Math.max(0, Math.floor((now.value - props.task.createdAt) / 1000)))
const estimatedProgress = computed(() => {
  if (props.task.progress != null) return props.task.progress
  const duration = props.task.params.duration
  const estimatedTotal = (duration > 0 ? duration : 5) * 50
  return Math.min(95, Math.round((elapsedSec.value / estimatedTotal) * 100))
})
</script>

<template>
  <article class="panel overflow-hidden min-w-0 flex flex-col hover:border-th-accent-dim transition-colors">
    <div class="relative aspect-video bg-black">
      <TaskVideo v-if="videoUrl" :src="videoUrl" :poster="coverUrl" :mark="task.params.customWatermark" />
      <button v-else class="absolute inset-0 w-full h-full bg-th-bg-base" :aria-label="t('gallery.detail')" @click="emit('open')">
        <img v-if="coverUrl" :src="coverUrl" loading="lazy" class="w-full h-full object-contain" alt="" />
        <span v-else class="empty-state">
          <Icon :name="task.status === 'running' || task.status === 'queued' ? 'clock' : 'film'" :size="26" />
          <span v-if="task.status === 'running'">{{ elapsedSec }}s {{ task.progress != null ? ' · ' + task.progress + '%' : '' }}</span>
          <span v-else-if="task.status !== 'queued'">{{ t('gallery.noVideo') }}</span>
        </span>
      </button>
      <button class="badge" :data-status="task.status" @click="emit('open')">
        {{ t('status.' + (task.status === 'running' && task.recoverable ? 'reconnecting' : task.status)) }}
      </button>
      <progress v-if="task.status === 'running'" class="absolute bottom-0 w-full h-1 accent-th-accent" :value="estimatedProgress" max="100" />
    </div>
    <div class="p-4 flex flex-col gap-3 flex-1">
      <button class="text-left" :title="t('gallery.detail')" @click="emit('open')">
        <span class="flex items-center gap-2 mb-2 text-xs text-th-text-muted">
          <span class="flex flex-wrap gap-x-2 gap-y-1">
            <span class="text-th-accent">{{ MODEL_META[task.params.model]?.label ?? task.params.model }}</span>
            <span>{{ task.params.ratio === 'adaptive' ? t('param.autoRatio') : task.params.ratio }} · {{ task.params.resolution }} · {{ task.params.duration === -1 ? t('param.auto') : task.params.duration + 's' }}</span>
          </span>
          <Icon name="right" :size="15" class="ml-auto shrink-0" />
        </span>
        <span class="line-clamp-2 leading-6" :title="task.prompt">{{ task.prompt || t('gallery.detail') }}</span>
      </button>
      <div v-if="task.error" class="text-[13px] text-th-error">
        <p class="line-clamp-2">{{ imageRatioHint(task) ?? task.error }}</p>
        <span v-if="task.errorDetails?.quota_refunded" class="text-th-text-secondary">{{ t('gallery.refunded') }}</span>
      </div>
      <TaskActions :task="task" :video-url="videoUrl" class="mt-auto pt-1" />
    </div>
  </article>
</template>

<style scoped>
.badge { position: absolute; top: 12px; left: 12px; border: 1px solid #ffffff21; border-radius: 8px; background: #111114dc; font-size: 12px; padding: 5px 10px; }
.badge[data-status=running] { color: var(--th-accent); }
.badge[data-status=succeeded] { color: var(--th-success); }
.badge[data-status=failed] { color: var(--th-error); }
</style>
