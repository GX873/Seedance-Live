<script setup lang="ts">
import { ref, computed } from 'vue'
import Modal from './Modal.vue'
import Icon from './Icon.vue'
import VirtualLogList from './VirtualLogList.vue'
import { useLogsStore, type LogCategory, type LogLevel } from '@/stores/logs'
import { useI18nStore } from '@/stores/i18n'
import { useSettingsStore } from '@/stores/settings'
import { useToastStore } from '@/stores/toast'

const props = defineProps<{ show: boolean; isView?: boolean }>()
const emit = defineEmits<{ close: [] }>()
const logs = useLogsStore()
const settings = useSettingsStore()
const toast = useToastStore()
const { t } = useI18nStore()
const levels: LogLevel[] = ['debug', 'info', 'warn', 'error']
const colors: Record<LogLevel, string> = {
  debug: 'text-th-text-muted', info: 'text-th-accent', warn: 'text-th-warning', error: 'text-th-error',
}
const categories = computed<Record<'all' | LogCategory, string>>(() => ({
  all: t('log.catAll'), submit: t('log.catSubmit'), poll: t('log.catPoll'), http: 'HTTP',
  task: t('log.catTask'), test: t('log.catTest'), ai: t('log.catAi'), settings: t('log.catSettings'),
}))
const expanded = ref(new Set<number>())
const levelFilter = ref(new Set(levels))
const catFilter = ref<'all' | LogCategory>('all')
const keyword = ref('')
const filtered = computed(() => {
  const kw = keyword.value.trim().toLowerCase()
  return logs.entries.filter(e => levelFilter.value.has(e.level)
    && (catFilter.value === 'all' || e.category === catFilter.value)
    && (!kw || e.message.toLowerCase().includes(kw) || e.dataText?.toLowerCase().includes(kw)))
})
const levelCount = computed(() => {
  const counts: Record<LogLevel, number> = { debug: 0, info: 0, warn: 0, error: 0 }
  for (const e of logs.entries) counts[e.level]++
  return counts
})

function toggle<T>(set: Set<T>, value: T) {
  if (set.has(value)) set.delete(value)
  else set.add(value)
}
function clear() {
  if (!window.confirm(t('log.confirmClear'))) return
  logs.clear()
  expanded.value.clear()
}
async function copyAll() {
  try {
    const text = logs.entries
      .map(e => `[${new Date(e.ts).toLocaleTimeString()}] [${e.level}] [${e.category}] ${e.message}${e.data != null ? '\n' + JSON.stringify(e.data, null, 2) : ''}`)
      .join('\n\n')
    await navigator.clipboard.writeText(text)
    toast.show(t('log.copied'), 'success')
  } catch {
    toast.show(t('log.copyError'), 'error')
  }
}
function exportJson() {
  const blob = new Blob([JSON.stringify(logs.entries, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `seedance-logs-${Date.now()}.json`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
</script>

<template>
  <component :is="isView ? 'section' : Modal" v-bind="isView ? {} : { show: props.show, title: t('nav.terminal'), width: '960px' }" @close="emit('close')">
    <div class="logs" :class="isView ? 'panel' : 'in-dialog'">
      <div class="controls">
        <div class="flex items-center flex-wrap gap-2">
          <div class="levels flex gap-1 flex-wrap">
            <button :aria-pressed="levelFilter.size === levels.length" @click="levelFilter = new Set(levels)">
              {{ t('log.catAll') }} <span>{{ logs.entries.length }}</span>
            </button>
            <button v-for="level in levels" :key="level" :aria-pressed="levelFilter.has(level)" @click="toggle(levelFilter, level)">
              {{ level }} <span>{{ levelCount[level] }}</span>
            </button>
          </div>
          <button class="flex items-center ml-auto gap-3 text-[13px] py-1" role="switch" :aria-checked="logs.isVerbose" :title="t('hint.verboseLog')"
            @click="settings.update({ verboseLogs: !logs.isVerbose })">
            {{ t('form.verboseLogging') }}<span class="switch"></span>
          </button>
        </div>
        <div class="flex items-center flex-wrap gap-2">
          <label class="field flex items-center gap-2 flex-1 min-w-[130px] sm:max-w-sm">
            <Icon name="search" :size="17" class="text-th-text-muted" />
            <input v-model="keyword" type="search" class="bg-transparent min-w-0 flex-1 outline-none" :placeholder="t('log.searchLogs')" />
          </label>
          <select v-model="catFilter" class="field w-28" :aria-label="t('log.category')">
            <option v-for="(label, value) in categories" :key="value" :value="value">{{ label }}</option>
          </select>
          <div class="flex gap-2 sm:ml-auto">
            <button class="btn" :disabled="!logs.entries.length" @click="copyAll">{{ t('log.copy') }}</button>
            <button class="btn" :disabled="!logs.entries.length" @click="exportJson"><Icon name="download" :size="15" />{{ t('log.export') }}</button>
            <button class="btn danger" :disabled="!logs.entries.length" @click="clear">{{ t('log.clear') }}</button>
          </div>
        </div>
      </div>
      <div class="flex-1 min-h-0 border-t border-th-border">
        <VirtualLogList :items="filtered" :estimate-size="52">
          <template #empty>
            <div class="h-full empty-state"><Icon name="logs" :size="32" />{{ t(logs.entries.length ? 'log.noEntries' : 'log.systemIdle') }}</div>
          </template>
          <template #row="{ item }">
            <div class="entry">
              <time class="text-th-text-muted tabular-nums">{{ new Date(item.ts).toLocaleTimeString() }}</time>
              <span :class="colors[item.level]" class="font-mono">{{ item.level }}</span>
              <span class="text-th-text-secondary">{{ categories[item.category] }}</span>
              <div class="message">
                {{ item.message }}
                <button v-if="item.data != null" class="text-th-accent ml-2" :aria-expanded="expanded.has(item.id)" @click="toggle(expanded, item.id)">
                  {{ t(expanded.has(item.id) ? 'log.collapse' : 'log.expand') }}
                </button>
                <pre v-if="expanded.has(item.id)" class="mt-3 bg-th-bg-base p-4 rounded-xl max-h-60 overflow-auto whitespace-pre-wrap break-all text-xs">{{ JSON.stringify(item.data, null, 2) }}</pre>
              </div>
            </div>
          </template>
        </VirtualLogList>
      </div>
    </div>
  </component>
</template>

<style scoped>
.logs { display: flex; flex-direction: column; height: max(530px, calc(100dvh - var(--bar) - 140px)); overflow: hidden; }
.logs.in-dialog { height: max(480px, 65dvh); }
.controls { display: grid; gap: 14px; padding: 20px 24px; }
.in-dialog .controls { padding: 0 0 16px; }
.levels button { display: flex; align-items: center; gap: 7px; padding: 7px 12px; font-size: 13px; text-transform: capitalize; border-radius: 8px; color: var(--th-text-muted); border: 1px solid transparent; }
.levels button[aria-pressed=true] { color: var(--th-text-primary); background: var(--th-bg-elevated); border-color: var(--th-border); }
.levels button:first-child[aria-pressed=true] { color: var(--th-accent); background: var(--gold-tint); border-color: var(--gold-border); }
.levels span { opacity: .75; font-variant-numeric: tabular-nums; }
.entry { display: grid; grid-template-columns: 110px 60px 84px minmax(0, 1fr); gap: 10px; padding: 15px 24px; font-size: 13px; line-height: 22px; border-bottom: 1px solid var(--th-border); }
@media (max-width: 720px) {
  .controls, .entry { padding: 14px; }
  .entry { grid-template-columns: auto auto 1fr; gap: 4px 16px; }
  .message { grid-column: 1 / -1; }
  .levels button { padding: 6px 8px; font-size: 12px; }
}
</style>
