<script setup lang="ts">
import { computed, ref } from 'vue'
import { isSubmitRequest, type LogEntry } from '@/stores/logs'
import { useI18nStore } from '@/stores/i18n'
import { useToastStore } from '@/stores/toast'

const props = defineProps<{ entry: LogEntry }>()
const { t } = useI18nStore()
const toast = useToastStore()
const full = ref(false)
const page = ref(1)
const pageSize = 16384
const request = computed(() => isSubmitRequest(props.entry))

// 仅在用户查看原文时格式化大请求，每页限制 DOM 文本量，避免排版整段 Base64。
function fullText() {
  const entry = props.entry
  const value = isSubmitRequest(entry) ? entry.data.body : entry.data
  return typeof value === 'string' ? value : JSON.stringify(value, null, 2)
}
const text = computed(() => full.value ? fullText() : props.entry.dataText ?? '')
const pages = computed(() => Math.ceil(text.value.length / pageSize))
const visible = computed(() => text.value.slice((page.value - 1) * pageSize, page.value * pageSize))

function changePage(event: Event) {
  const input = event.target as HTMLInputElement
  page.value = Math.min(pages.value, Math.max(1, Math.floor(input.valueAsNumber) || 1))
  input.value = String(page.value)
}
async function copyBody() {
  try {
    await navigator.clipboard.writeText(full.value ? text.value : fullText())
    toast.show(t('log.bodyCopied'), 'success')
  } catch {
    toast.show(t('log.copyError'), 'error')
  }
}
</script>

<template>
  <div class="mt-3 bg-th-bg-base rounded-xl text-xs">
    <div v-if="request || entry.abbreviated || pages > 1" class="flex items-center flex-wrap gap-x-4 gap-y-2 px-4 pt-3 text-th-accent">
      <button v-if="entry.abbreviated" :aria-pressed="full" @click="full = !full; page = 1">
        {{ t(full ? 'log.overview' : request ? 'log.fullBody' : 'log.fullData') }}
      </button>
      <button v-if="request" @click="copyBody">{{ t('log.copyBody') }}</button>
      <div v-if="pages > 1" class="ml-auto flex items-center gap-2 tabular-nums">
        <button :disabled="page === 1" @click="page--">{{ t('log.prev') }}</button>
        <input type="number" min="1" :max="pages" :value="page" :aria-label="t('log.page')" class="no-spin w-12 p-1 rounded bg-th-bg-elevated text-center" @change="changePage" />
        <span class="text-th-text-muted">/ {{ pages }}</span>
        <button :disabled="page === pages" @click="page++">{{ t('log.next') }}</button>
      </div>
    </div>
    <pre :key="`${full}-${page}`" class="p-4 max-h-72 overflow-auto whitespace-pre-wrap break-all">{{ visible }}</pre>
  </div>
</template>
