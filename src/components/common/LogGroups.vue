<script setup lang="ts">
import { computed } from 'vue'
import type { LogGroup } from '@/lib/logGroups'
import { useI18nStore } from '@/stores/i18n'
import Icon from './Icon.vue'

const props = defineProps<{ groups: Map<string, LogGroup>; total: number }>()
const selected = defineModel<string>({ required: true })
const { t } = useI18nStore()
const fixed = computed(() => [
  { key: 'all', name: t('log.allLogs'), icon: 'logs', count: props.total },
  { key: 'system', name: t('log.systemLogs'), icon: 'settings', count: props.groups.get('system')?.entries.length ?? 0 },
] as const)

// 按提交时间排序，后台轮询不会把旧任务反复移到列表顶部。
const time = new Intl.DateTimeFormat(undefined, { dateStyle: 'short', timeStyle: 'medium', hour12: false })
const submissions = computed(() => [...props.groups.values()]
  .filter(group => group.taskId)
  .map(group => {
    const ts = group.submittedAt ?? group.entries[0].ts
    return {
      key: group.key, id: group.taskId!, ts, count: group.entries.length,
      date: time.format(ts), legacy: group.submittedAt == null,
      errors: group.errors ? t('log.groupErrors', { n: group.errors }) : '',
    }
  })
  .sort((a, b) => b.ts - a.ts))
</script>

<template>
  <aside class="groups" :aria-label="t('log.submissions')">
    <button v-for="item in fixed" :key="item.key" :aria-pressed="selected === item.key" @click="selected = item.key">
      <Icon :name="item.icon" :size="16" />{{ item.name }}<span class="count">{{ item.count }}</span>
    </button>
    <h3>{{ t('log.submissions') }} <span class="count">{{ submissions.length }}</span></h3>
    <div class="overflow-y-auto min-h-0">
      <p v-if="!submissions.length" class="px-3 py-1 text-xs leading-5 text-th-text-muted">{{ t('log.noSubmissions') }}</p>
      <button v-for="item in submissions" :key="item.key" class="submission" :aria-pressed="selected === item.key"
        :title="`${item.id} · ${item.date}`" @click="selected = item.key">
        <span class="flex items-center gap-2">
          <span class="font-mono">#{{ item.id.slice(0, 8) }}</span>
          <span v-if="item.errors" class="text-xs text-th-error">{{ item.errors }}</span>
          <span class="count">{{ item.count }}</span>
        </span>
        <span class="text-xs text-th-text-muted tabular-nums">{{ item.legacy ? t('log.legacy') + ' · ' : '' }}{{ item.date }}</span>
      </button>
    </div>
  </aside>
  <label class="picker">
    <Icon name="layers" :size="16" class="text-th-accent" /><span>{{ t('log.submissions') }}</span>
    <select v-model="selected" class="field flex-1" :aria-label="t('log.submissions')">
      <option v-for="item in fixed" :key="item.key" :value="item.key">{{ item.name }} ({{ item.count }})</option>
      <option v-if="selected !== 'all' && selected !== 'system' && !groups.has(selected)" :value="selected" disabled>{{ t('log.groupGone') }}</option>
      <option v-for="item in submissions" :key="item.key" :value="item.key">
        #{{ item.id.slice(0, 8) }} · {{ item.legacy ? t('log.legacy') + ' · ' : '' }}{{ item.date }} ({{ item.count }}) {{ item.errors }}
      </option>
    </select>
  </label>
</template>

<style scoped>
.groups { grid-area: 1 / 1 / -1 / 2; width: 240px; min-height: 0; display: flex; flex-direction: column; gap: 4px; padding: 20px 12px; border-right: 1px solid var(--th-border); background: var(--field); }
.groups button, h3 { display: flex; align-items: center; gap: 10px; width: 100%; padding: 10px 12px; font-size: 13px; color: var(--th-text-secondary); }
.groups button { border: 1px solid transparent; border-radius: 10px; }
.groups button:hover { background: var(--th-bg-elevated); }
.groups button[aria-pressed=true] { background: var(--gold-tint); border-color: var(--gold-border); color: var(--th-accent); }
.groups .submission { flex-direction: column; align-items: stretch; text-align: left; gap: 5px; }
.count { margin-left: auto; font-size: 12px; font-variant-numeric: tabular-nums; opacity: .8; }
h3 { border-top: 1px solid var(--th-border); margin-top: 10px; padding-top: 16px; font-size: 12px; color: var(--th-text-muted); }
.picker { display: none; }
@container (max-width: 960px) {
  .groups { display: none; }
  .picker { grid-area: 1 / 2; display: flex; gap: 8px; align-items: center; padding: 14px 14px 0; font-size: 13px; }
  .picker select { padding: 8px; font-variant-numeric: tabular-nums; }
}
@container (max-width: 480px) {
  .picker { padding: 10px 10px 0; }
  .picker span { display: none; }
}
</style>
