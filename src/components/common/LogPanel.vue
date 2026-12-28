<script setup lang="ts">
import { ref, computed, shallowRef, watch } from 'vue'
import Modal from './Modal.vue'
import Icon from './Icon.vue'
import VirtualLogList from './VirtualLogList.vue'
import LogDetails from './LogDetails.vue'
import LogGroups from './LogGroups.vue'
import { groupLogs, logGroupKey } from '@/lib/logGroups'
import { exportEntries, isSubmitRequest, useLogsStore, type LogCategory, type LogEntry, type LogLevel } from '@/stores/logs'
import { HISTORY_LIMIT } from '@/lib/logHistory'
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
const selected = ref('all')
// 阅读时冻结分组和列表，防止新提交、头部插入和底部淘汰挪动当前行。
const listVersion = ref(0)
const reading = shallowRef<LogEntry[]>()
const displayed = computed(() => reading.value ?? logs.entries)
const groups = computed(() => groupLogs(displayed.value))
const scoped = computed(() => selected.value === 'all' ? displayed.value : groups.value.get(selected.value)?.entries ?? [])
const emptyLabel = computed(() => {
  if (!logs.entries.length) return t('log.systemIdle')
  if (!scoped.value.length && selected.value !== 'system') return t('log.groupGone')
  return t('log.noEntries')
})
const query = computed(() => keyword.value.trim().toLowerCase())
function matches(e: LogEntry) {
  const kw = query.value
  return levelFilter.value.has(e.level)
    && (catFilter.value === 'all' || e.category === catFilter.value)
    && (!kw || e.message.toLowerCase().includes(kw) || e.taskId?.toLowerCase().includes(kw) || e.dataText?.toLowerCase().includes(kw))
}
const filtered = computed(() => scoped.value.filter(matches))
const newCount = computed(() => {
  const id = reading.value?.[0]?.id
  if (id == null) return 0
  let count = 0
  for (const entry of logs.entries) {
    if (entry.id <= id) break
    if ((selected.value === 'all' || logGroupKey(entry) === selected.value) && matches(entry)) count++
  }
  return count
})
function onScroll(event: Event) {
  // scroll 不冒泡，捕获阶段也能识别用户在展开的请求体内下滑。
  const list = event.currentTarget as HTMLElement
  const scroller = event.target as HTMLElement
  if (list.scrollTop > 0 || scroller.scrollTop > 0) reading.value ??= logs.entries
  else if (newCount.value && scroller === list) showLatest()
  else reading.value = undefined
}
function showLatest() {
  if (!reading.value) return
  // 切回实时列表时丢弃旧的测量偏移，避免虚拟器按旧位置补偿滚动。
  listVersion.value++
  reading.value = undefined
}
watch([keyword, catFilter, () => [...levelFilter.value], () => props.show], showLatest)

watch(selected, () => {
  reading.value = undefined
  listVersion.value++
})

const levelCount = computed(() => {
  const counts: Record<LogLevel, number> = { debug: 0, info: 0, warn: 0, error: 0 }
  for (const e of scoped.value) counts[e.level]++
  return counts
})

function toggle<T>(set: Set<T>, value: T) {
  if (set.has(value)) set.delete(value)
  else set.add(value)
}
function clear() {
  if (!window.confirm(t('log.confirmClear'))) return
  showLatest()
  selected.value = 'all'
  logs.clear()
  expanded.value.clear()
}
async function copyAll() {
  try {
    const text = scoped.value
      .map(e => `[${new Date(e.ts).toLocaleString()}] [${e.level}] [${e.category}] ${e.taskId ? `[${e.taskId}${e.submittedAt != null ? ` @ ${e.submittedAt}` : ''}] ` : ''}${e.message}${e.data != null ? '\n' + JSON.stringify(e.data, null, 2) : ''}`)
      .join('\n\n')
    await navigator.clipboard.writeText(text)
    toast.show(t('log.copied'), 'success')
  } catch {
    toast.show(t('log.copyError'), 'error')
  }
}
function exportJson() {
  const blob = new Blob([JSON.stringify(exportEntries(scoped.value), null, 2)], { type: 'application/json' })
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
      <LogGroups v-model="selected" :groups="groups" :total="displayed.length" />
      <div class="controls">
        <div class="filters flex items-center flex-wrap gap-2">
          <div class="levels flex gap-1 flex-wrap">
            <button :aria-pressed="levelFilter.size === levels.length" @click="levelFilter = new Set(levels)">
              {{ t('log.catAll') }} <span>{{ scoped.length }}</span>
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
        <div class="tools flex items-center flex-wrap gap-2">
          <label class="field flex items-center gap-2 flex-1 min-w-[130px] sm:max-w-sm">
            <Icon name="search" :size="17" class="text-th-text-muted" />
            <input v-model="keyword" type="search" class="bg-transparent min-w-0 flex-1 outline-none" :placeholder="t('log.searchLogs')" />
          </label>
          <select v-model="catFilter" class="field w-28" :aria-label="t('log.category')">
            <option v-for="(label, value) in categories" :key="value" :value="value">{{ label }}</option>
          </select>
          <div class="actions flex gap-2 sm:ml-auto">
            <button class="btn" :disabled="!scoped.length" @click="copyAll">{{ t(selected === 'all' ? 'log.copy' : 'log.copyGroup') }}</button>
            <button class="btn" :disabled="!scoped.length" @click="exportJson"><Icon name="download" :size="15" />{{ t(selected === 'all' ? 'log.export' : 'log.exportGroup') }}</button>
            <button class="btn danger" :disabled="!logs.entries.length && !logs.storageFailed" @click="clear">{{ t('log.clear') }}</button>
          </div>
        </div>
        <div class="notices flex items-center gap-3 text-xs text-th-text-muted">
          <div class="flex-1">
            <p v-if="logs.storageFailed" role="alert" class="text-th-error">{{ t('log.storageFailed') }}</p>
            <p v-else>{{ t('log.retention', { n: HISTORY_LIMIT }) }}</p>
            <p>{{ t('log.privacy') }}</p>
          </div>
          <button class="w-28 text-right text-th-accent tabular-nums" :class="{ invisible: !reading }" @click="showLatest">
            ↑ {{ newCount ? t('log.newEntries', { n: newCount }) : t('log.latest') }}
          </button>
        </div>
      </div>
      <div class="log-list min-h-0 border-t border-th-border">
        <VirtualLogList :key="listVersion" :items="filtered" :estimate-size="69" @scroll.capture.passive="onScroll">
          <template #empty>
            <div class="h-full empty-state"><Icon name="logs" :size="32" />{{ emptyLabel }}</div>
          </template>
          <template #row="{ item }">
            <div class="entry">
              <time class="text-th-text-muted tabular-nums">
                <span class="block text-xs">{{ new Date(item.ts).toLocaleDateString() }}</span>
                {{ new Date(item.ts).toLocaleTimeString() }}
              </time>
              <span :class="colors[item.level]" class="font-mono">{{ item.level }}</span>
              <span class="text-th-text-secondary">{{ categories[item.category] }}</span>
              <div class="message">
                <button v-if="item.taskId && selected === 'all'" class="text-xs text-th-accent hover:underline font-mono mr-2"
                  :title="`${t('log.openGroup')} · ${item.taskId}`" @click="selected = logGroupKey(item)">#{{ item.taskId.slice(0, 8) }}</button>
                {{ item.message }}
                <button v-if="item.data != null" class="text-th-accent ml-2" :aria-expanded="expanded.has(item.id)" @click="toggle(expanded, item.id)">
                  {{ t(expanded.has(item.id) ? 'log.collapse' : isSubmitRequest(item) ? 'log.request' : 'log.expand') }}
                </button>
                <LogDetails v-if="expanded.has(item.id)" :entry="item" />
              </div>
            </div>
          </template>
        </VirtualLogList>
      </div>
    </div>
  </component>
</template>

<style scoped>
.logs { container-type: inline-size; display: grid; grid-template-columns: auto minmax(0, 1fr); grid-template-rows: auto auto minmax(0, 1fr); height: max(530px, calc(100dvh - var(--bar) - 140px)); overflow: hidden; }
.logs.in-dialog { height: max(480px, 65dvh); }
.controls { grid-area: 2 / 2; display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px; padding: 20px 24px; }
.log-list { grid-area: 3 / 2; }
.message { overflow-wrap: anywhere; }
.in-dialog .controls { padding: 0 0 16px; }
.levels button { display: flex; align-items: center; gap: 7px; padding: 7px 12px; font-size: 13px; text-transform: capitalize; border-radius: 8px; color: var(--th-text-muted); border: 1px solid transparent; }
.levels button[aria-pressed=true] { color: var(--th-text-primary); background: var(--th-bg-elevated); border-color: var(--th-border); }
.levels button:first-child[aria-pressed=true] { color: var(--th-accent); background: var(--gold-tint); border-color: var(--gold-border); }
.levels span { min-width: 3ch; opacity: .75; font-variant-numeric: tabular-nums; }
.entry { display: grid; grid-template-columns: 110px 60px 84px minmax(0, 1fr); gap: 10px; padding: 15px 24px; font-size: 13px; line-height: 22px; border-bottom: 1px solid var(--th-border); }
@container (max-width: 960px) {
  .controls { padding: 14px; gap: 10px; }
}
@container (max-width: 720px) {
  .controls, .entry { padding: 14px; }
  .entry { grid-template-columns: auto auto 1fr; gap: 4px 16px; }
  .message { grid-column: 1 / -1; }
  .levels button { padding: 6px 8px; font-size: 12px; }
}
@container (max-width: 480px) {
  .controls { grid-template-columns: auto minmax(0, 1fr); padding: 10px; gap: 8px; }
  .filters, .notices { display: contents; }
  .levels, .tools, .notices > div { grid-column: 1 / -1; }
  .levels { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); }
  .levels button { flex-direction: column; gap: 0; padding: 4px 0; }
  .filters [role=switch] { grid-area: 2 / 1; gap: 6px; }
  .notices button { grid-area: 2 / 2; width: auto; }
  .actions { flex: 1 1 100%; gap: 5px; }
  .actions button { flex: auto; padding: 6px 4px; font-size: 12px; }
  .actions svg { display: none; }
  .entry { padding: 10px; gap: 4px 10px; }
  .entry time span { display: inline; margin-right: 4px; }
}
</style>
