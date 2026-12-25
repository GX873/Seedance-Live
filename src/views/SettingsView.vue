<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import SettingsFormContent from '@/components/Settings/SettingsFormContent.vue'
import Icon from '@/components/common/Icon.vue'
import { useI18nStore } from '@/stores/i18n'

const { t } = useI18nStore()
const route = useRoute()
const tabs = [
  ['provider', 'layers'], ['proxy', 'globe'], ['ai', 'sparkle'], ['general', 'sliders'],
] as const
const current = computed(() => tabs.find(([tab]) => route.query.tab === tab)?.[0] ?? 'provider')
</script>

<template>
  <div class="page max-w-[1160px]">
    <h1 class="page-title">{{ t('nav.system') }}</h1>
    <div class="grid gap-5 md:gap-9 md:grid-cols-[200px_minmax(0,1fr)]">
      <nav class="settings-tabs">
        <router-link v-for="[tab, icon] in tabs" :key="tab" :to="{ path: '/settings', query: { tab } }"
          :class="{ selected: current === tab }" :aria-current="current === tab ? 'page' : undefined">
          <Icon :name="icon" />{{ t('settings.' + tab) }}
        </router-link>
      </nav>
      <section class="panel min-w-0 p-4 sm:p-7">
        <div class="flex flex-wrap items-center justify-between gap-2 mb-6">
          <h2 class="section-heading">{{ t('settings.' + current) }}</h2>
          <span class="text-xs text-th-text-muted flex items-center gap-1.5"><Icon name="check" :size="15" />{{ t('settings.autoSaved') }}</span>
        </div>
        <SettingsFormContent :tab="current" :key="current" />
      </section>
    </div>
  </div>
</template>

<style scoped>
.settings-tabs { display: grid; gap: 6px; align-self: start; position: sticky; top: calc(var(--bar) + 20px); }
.settings-tabs a { display: flex; align-items: center; gap: 12px; padding: 13px 16px; color: var(--th-text-secondary); border-radius: 10px; }
.settings-tabs a:hover { background: var(--th-bg-panel); }
.settings-tabs a.selected { color: var(--th-accent); background: var(--gold-tint); }
@media (max-width: 767px) {
  .settings-tabs { grid-template-columns: repeat(4, 1fr); position: static; gap: 3px; }
  .settings-tabs a { flex-direction: column; font-size: 12px; gap: 4px; padding: 9px 1px; }
}
</style>
