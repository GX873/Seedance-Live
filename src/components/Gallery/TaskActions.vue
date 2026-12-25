<script setup lang="ts">
import { toRef } from 'vue'
import { useRouter } from 'vue-router'
import type { VideoTask } from '@/types'
import { useI18nStore } from '@/stores/i18n'
import { useTaskActions } from '@/composables/useTaskItem'
import Icon from '@/components/common/Icon.vue'

const props = defineProps<{ task: VideoTask; videoUrl: string | null }>()
const emit = defineEmits<{ close: [] }>()
const { t } = useI18nStore()
const router = useRouter()
const actions = useTaskActions(() => props.task, toRef(props, 'videoUrl'))

function reuse() {
  actions.reuseConfig()
  emit('close')
  void router.push('/')
}

async function remove() {
  if (!window.confirm(t('gallery.confirmDelete'))) return
  await actions.remove()
  emit('close')
}
</script>

<template>
  <div class="flex items-center flex-wrap gap-2">
    <button v-if="task.status === 'running' || task.status === 'queued' || (task.status === 'failed' && task.recoverable)"
      class="btn" @click="actions.cancel">{{ t('gallery.cancel') }}</button>
    <template v-if="task.status === 'succeeded'">
      <button class="primary" :disabled="!videoUrl && !task.videoUrl" @click="actions.download">
        <Icon name="download" :size="15" />{{ t('gallery.download') }}
      </button>
      <button v-if="task.lastFrameImageId" class="btn" @click="actions.continueFrame">{{ t('gallery.continue') }}</button>
    </template>
    <button v-if="['failed', 'cancelled', 'expired'].includes(task.status)" class="btn" @click="actions.retry">{{ t('gallery.retry') }}</button>
    <button class="btn" @click="reuse">{{ t('gallery.reuse') }}</button>
    <button class="icon-btn ml-auto danger" :title="t('common.delete')" @click="remove"><Icon name="trash" :size="17" /></button>
  </div>
</template>
