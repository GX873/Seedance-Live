<script setup lang="ts">
import { computed, ref } from 'vue'
import { useTasksStore } from '@/stores/tasks'
import { useI18nStore } from '@/stores/i18n'
import TaskCard from './TaskCard.vue'
import TaskDetail from './TaskDetail.vue'
import Icon from '@/components/common/Icon.vue'

const tasks = useTasksStore()
const { t } = useI18nStore()
const filters = ['all', 'running', 'succeeded', 'failed'] as const
const filter = ref<typeof filters[number]>('all')
const keyword = ref('')
const detailId = ref<string | null>(null)

const filtered = computed(() => {
  const kw = keyword.value.trim().toLowerCase()
  return tasks.tasks.filter(task => {
    if (kw && !task.prompt.toLowerCase().includes(kw)) return false
    if (filter.value === 'running') return task.status === 'running' || task.status === 'queued'
    return filter.value === 'all' || task.status === filter.value
  })
})

function reset() {
  keyword.value = ''
  filter.value = 'all'
}
</script>

<template>
  <div class="flex flex-wrap gap-3 items-center mb-6">
    <div class="segments w-full sm:w-auto sm:min-w-[410px]">
      <button v-for="value in filters" :key="value" :aria-pressed="value === filter" @click="filter = value">
        {{ t('filter.' + value) }}
      </button>
    </div>
    <label class="field flex items-center gap-2 flex-1 min-w-[180px] sm:max-w-sm ml-auto">
      <Icon name="search" :size="17" class="text-th-text-muted" />
      <input v-model="keyword" type="search" class="bg-transparent min-w-0 flex-1 outline-none" :placeholder="t('gallery.search')" />
    </label>
    <button v-if="keyword || filter !== 'all'" class="btn" @click="reset">{{ t('common.reset') }}</button>
  </div>
  <div v-if="filtered.length" class="grid gap-5 grid-cols-1 md:grid-cols-2 xl:grid-cols-3">
    <TaskCard v-for="task in filtered" :key="task.id" :task="task" @open="detailId = task.id" />
  </div>
  <div v-else class="empty-state panel min-h-[46vh]">
    <Icon :name="tasks.tasks.length ? 'search' : 'film'" :size="34" />
    <p class="text-base text-th-text-secondary">{{ t(tasks.tasks.length ? 'gallery.noMatch' : 'gallery.empty') }}</p>
    <router-link v-if="!tasks.tasks.length" to="/" class="btn mt-2">
      {{ t('gallery.start') }}<Icon name="arrow" :size="16" />
    </router-link>
  </div>
  <TaskDetail v-if="detailId" :show="true" :task-id="detailId" @close="detailId = null" @select="detailId = $event" />
</template>
