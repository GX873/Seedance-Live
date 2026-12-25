<script setup lang="ts">
import { ref, watch } from 'vue'
import type { VideoTask } from '@/types'
import { useTasksStore } from '@/stores/tasks'
import { useI18nStore } from '@/stores/i18n'
import { MODEL_META } from '@/config/models'
import Icon from '@/components/common/Icon.vue'

const props = defineProps<{ chain: VideoTask[]; activeId: string }>()
const emit = defineEmits<{ select: [id: string] }>()
const tasks = useTasksStore()
const { t } = useI18nStore()
const covers = ref<Record<string, string | null>>({})

watch(() => props.chain.map(task => task.coverImageId), async (_, __, onCleanup) => {
  if (props.chain.length < 2) return
  let stale = false
  onCleanup(() => { stale = true })
  const entries = await Promise.all(props.chain.map(async task => [task.id, await tasks.resolveCoverUrl(task)] as const))
  if (!stale) covers.value = Object.fromEntries(entries)
}, { immediate: true })
</script>

<template>
  <div v-if="chain.length > 1">
    <h3 class="field-label">{{ t('gallery.chain') }} · {{ chain.length }}</h3>
    <div class="flex gap-2 overflow-x-auto pb-2">
      <button v-for="(segment, index) in chain" :key="segment.id" :aria-pressed="segment.id === activeId"
        class="flex items-center shrink-0 gap-3 p-2 pr-4 rounded-xl border border-th-border aria-pressed:border-th-accent aria-pressed:bg-th-bg-elevated"
        @click="emit('select', segment.id)">
        <span class="grid place-items-center rounded-lg bg-th-bg-base w-20 h-12 overflow-hidden">
          <img v-if="covers[segment.id]" :src="covers[segment.id]!" class="w-full h-full object-cover" alt="" />
          <Icon v-else name="film" class="text-th-text-muted" />
        </span>
        <span class="text-xs text-left text-th-text-secondary">
          {{ index + 1 }} · {{ MODEL_META[segment.params.model]?.label ?? segment.params.model }}
          <span class="block mt-1 text-th-accent">{{ t('status.' + segment.status) }}</span>
        </span>
      </button>
    </div>
  </div>
</template>
