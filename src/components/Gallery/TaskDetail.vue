<script setup lang="ts">
import { computed } from 'vue'
import { useI18nStore } from '@/stores/i18n'
import { useTasksStore } from '@/stores/tasks'
import { MODEL_META } from '@/config/models'
import { useTicker } from '@/composables/useTicker'
import { useTaskMedia } from '@/composables/useTaskItem'
import Modal from '@/components/common/Modal.vue'
import Icon from '@/components/common/Icon.vue'
import TaskChain from './TaskChain.vue'
import TaskActions from './TaskActions.vue'

const props = defineProps<{ show: boolean; taskId: string | null }>()
const emit = defineEmits<{ close: []; select: [id: string] }>()
const tasks = useTasksStore()
const { t } = useI18nStore()
const task = computed(() => props.show && props.taskId ? tasks.tasks.find(item => item.id === props.taskId) : undefined)
const chain = computed(() => task.value ? tasks.getTaskChain(task.value.id) : [])
const { videoUrl, coverUrl, lastFrameUrl } = useTaskMedia(() => task.value)
const now = useTicker(() => task.value?.status === 'running')
const elapsedSec = computed(() => {
  if (!task.value) return 0
  const end = task.value.finishedAt ?? now.value
  return Math.max(0, Math.floor((end - task.value.createdAt) / 1000))
})
const flags = [
  ['generateAudio', 'param.audioGen'], ['returnLastFrame', 'param.lastFrame'],
  ['watermark', 'param.watermark'], ['webSearch', 'gallery.web'],
] as const
</script>

<template>
  <Modal :show="show" :title="t('gallery.detail')" width="820px" @close="emit('close')">
    <div v-if="task" class="space-y-5">
      <div class="relative aspect-video max-h-[46dvh] w-full rounded-xl overflow-hidden bg-th-bg-base">
        <video v-if="videoUrl" :src="videoUrl" controls autoplay playsinline class="absolute inset-0 h-full w-full object-contain" />
        <img v-else-if="coverUrl" :src="coverUrl" class="absolute inset-0 h-full w-full object-contain" alt="" />
        <div v-else class="empty-state h-full"><Icon name="film" :size="32" />{{ t('gallery.noVideo') }}</div>
      </div>
      <TaskActions :task="task" :video-url="videoUrl" @close="emit('close')" />
      <TaskChain :chain="chain" :active-id="task.id" @select="emit('select', $event)" />
      <div class="flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] text-th-text-secondary">
        <span class="text-th-accent">{{ t('status.' + (task.status === 'running' && task.recoverable ? 'reconnecting' : task.status)) }}</span>
        <span>{{ t('gallery.elapsed') }} · {{ elapsedSec }}s</span>
        <span>{{ t('gallery.assets') }} · {{ task.assetIds.length }}</span>
        <span v-if="task.remoteTaskId" class="select-all">{{ t('gallery.remote') }} · {{ task.remoteTaskId }}</span>
      </div>
      <p v-if="task.error" class="text-th-error">{{ task.error }}</p>
      <details v-if="task.errorDetails && Object.keys(task.errorDetails).length" class="rounded-xl bg-th-bg-base p-4">
        <summary class="text-th-text-secondary flex items-center gap-2"><Icon name="down" :size="14" />{{ t('gallery.diagnostic') }}</summary>
        <pre class="whitespace-pre-wrap break-all text-xs mt-3">{{ JSON.stringify(task.errorDetails, null, 2) }}</pre>
      </details>
      <div>
        <h3 class="field-label text-th-text-muted">{{ t('composer.promptInput') }}</h3>
        <p class="whitespace-pre-wrap leading-6">{{ task.prompt || '—' }}</p>
      </div>
      <dl class="grid grid-cols-2 gap-4 sm:grid-cols-4 border-t border-th-border pt-5">
        <div>
          <dt>{{ t('param.model') }}</dt>
          <dd>{{ MODEL_META[task.params.model]?.label ?? task.params.model }}</dd>
          <dd v-if="task.modelId && task.modelId !== task.params.model" class="mt-1 text-xs text-th-text-secondary">{{ task.modelId }}</dd>
        </div>
        <div><dt>{{ t('param.aspectRatio') }}</dt><dd>{{ task.params.ratio === 'adaptive' ? t('param.autoRatio') : task.params.ratio }}</dd></div>
        <div><dt>{{ t('param.resolution') }}</dt><dd>{{ task.params.resolution }}</dd></div>
        <div><dt>{{ t('param.duration') }}</dt><dd>{{ task.params.duration === -1 ? t('param.auto') : task.params.duration + 's' }}</dd></div>
        <div v-for="[flag, label] in flags" :key="flag">
          <dt>{{ t(label) }}</dt><dd>{{ t(task.params[flag] ? 'common.on' : 'common.off') }}</dd>
        </div>
        <div v-if="task.params.referenceTaskType"><dt>{{ t('param.videoTask') }}</dt><dd>{{ t('param.' + task.params.referenceTaskType) }}</dd></div>
        <div v-else-if="MODEL_META[task.params.model]?.family !== '2.5'"><dt>{{ t('param.randSeed') }}</dt><dd>{{ task.params.seed ?? t('param.seedPlaceholder') }}</dd></div>
      </dl>
      <div v-if="lastFrameUrl" class="flex items-center gap-3 text-th-text-secondary">
        <img :src="lastFrameUrl" class="h-20 w-32 object-contain rounded-lg bg-th-bg-base" alt="" />{{ t('wb.lastFrame') }}
      </div>
    </div>
  </Modal>
</template>

<style scoped>
dt { font-size: 13px; color: var(--th-text-muted); margin-bottom: 5px; }
</style>
