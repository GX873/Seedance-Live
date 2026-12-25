<script setup lang="ts">
import { onMounted, watch, ref } from 'vue'
import { useTasksStore } from '@/stores/tasks'
import { useSettingsStore } from '@/stores/settings'
import { useLogsStore } from '@/stores/logs'
import { useComposerStore } from '@/stores/composer'
import { useI18nStore } from '@/stores/i18n'
import { useThemeStore } from '@/stores/theme'
import { useToastStore } from '@/stores/toast'
import Icon from '@/components/common/Icon.vue'
import Toast from '@/components/common/Toast.vue'

const tasks = useTasksStore()
const settings = useSettingsStore()
const logs = useLogsStore()
const composer = useComposerStore()
const { t, toggleLocale } = useI18nStore()
const theme = useThemeStore()
const toast = useToastStore()
const links = [
  ['/', 'studio', 'nav.index'], ['/history', 'history', 'nav.archive'],
  ['/settings', 'settings', 'nav.system'], ['/logs', 'logs', 'nav.terminal'],
] as const
const providers = ref<HTMLDetailsElement>()

function closeProviders() {
  if (providers.value) providers.value.open = false
}

onMounted(async () => {
  logs.setVerbose(settings.settings.verboseLogs)
  const initResults = await Promise.allSettled([composer.initAssets(), tasks.initTasks()])
  if (initResults.some((result) => result.status === 'rejected')) {
    toast.show(t('toast.storageUnavailable'), 'error', 7000)
  }
  if ('Notification' in window && Notification.permission === 'default') {
    Notification.requestPermission().catch(() => {})
  }
})

watch(() => settings.settings.verboseLogs, (v) => logs.setVerbose(v))
watch(() => theme.transition, (on) => {
  document.documentElement.dataset.motion = on ? 'on' : 'off'
}, { immediate: true })
</script>

<template>
  <Toast />
  <div class="min-h-dvh" @click="closeProviders" @keydown.esc="closeProviders">
    <header>
      <div class="topbar">
        <router-link to="/" class="brand">
          <img src="/favicon.svg" width="38" height="38" alt="" />
          <span>Seedance <em>Live</em></span>
        </router-link>
        <nav>
          <router-link v-for="[path, icon, key] in links" :key="path" :to="path">
            <Icon :name="icon" />{{ t(key) }}
          </router-link>
        </nav>
        <div class="tools">
          <button class="icon-btn" :title="t('lang.toggle')" @click="toggleLocale">
            <Icon name="globe" />{{ t('lang.rawZh') }}
          </button>
          <details ref="providers" class="relative" @click.stop
            @focusout="!providers?.contains($event.relatedTarget as Node) && closeProviders()">
            <summary class="btn" :title="t('wb.selectProvider')">
              <Icon name="layers" :size="16" class="text-th-accent" />
              <span class="truncate">{{ settings.activeProfile?.name || t('wb.selectProvider') }}</span>
              <Icon name="down" :size="14" />
            </summary>
            <div class="provider-menu panel" @click="closeProviders">
              <button v-for="p in settings.settings.profiles" :key="p.id" :aria-pressed="p.id === settings.activeProfile?.id"
                @click="settings.setActiveProfile(p.id)">
                <span class="flex-1">{{ p.name }}<small v-if="p.model" class="block text-th-text-muted">{{ p.model }}</small></span>
                <Icon v-if="p.id === settings.activeProfile?.id" name="check" :size="15" />
              </button>
              <router-link to="/settings?tab=provider"><Icon name="settings" :size="16" />{{ t('wb.configureProviders') }}</router-link>
            </div>
          </details>
        </div>
      </div>
    </header>
    <main><router-view /></main>
  </div>
</template>

<style scoped>
header { position: sticky; top: 0; z-index: 30; border-bottom: 1px solid #ffffff12; background: #101012f5; backdrop-filter: blur(20px); }
.topbar { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; width: min(100% - 2 * var(--edge), 1480px); margin: auto; height: var(--bar); }
.brand, nav, nav a, .tools { display: flex; align-items: center; }
.brand { gap: 10px; font-size: 22px; letter-spacing: -.75px; font-weight: 650; width: fit-content; }
.brand em { color: var(--th-accent); font: italic 1.09em Georgia, serif; }
nav { height: 100%; gap: clamp(12px, 2.6vw, 48px); }
nav a { gap: 8px; height: 100%; position: relative; padding: 0 6px; font-weight: 500; color: #aaa9ae; }
nav a:hover { color: white; }
nav a.router-link-active, .provider-menu button[aria-pressed=true] { color: var(--th-accent); }
nav a.router-link-active::after { content: ''; position: absolute; inset: auto 0 -1px; background: currentColor; height: 2px; }
.tools { justify-self: end; gap: clamp(10px, 1.6vw, 24px); }
.tools .btn { max-width: 176px; border-radius: 22px; font-size: 13px; background: #1b1b1d; }
.provider-menu { position: absolute; right: 0; top: calc(100% + 12px); width: min(275px, 89vw); max-height: 60dvh; overflow: auto; padding: 6px; border-radius: 13px; box-shadow: 0 10px 50px #0008; }
.provider-menu > * { display: flex; align-items: center; gap: 10px; width: 100%; padding: 10px; text-align: left; border-radius: 8px; }
.provider-menu a { color: var(--th-text-secondary); }
.provider-menu > *:hover { background: var(--th-bg-elevated); }
@media(max-width: 1060px) {
  .topbar { display: flex; justify-content: space-between; }
  nav { gap: 10px; }
  .tools .btn { max-width: 148px; }
}
@media(max-width: 800px) {
  .topbar { display: grid; grid-template-columns: repeat(2, auto); grid-template-rows: 58px 1fr; }
  .brand { font-size: 18px; gap: 5px; }
  .brand img { width: 29px; }
  nav { grid-column: 1/-1; grid-row: 2; justify-content: space-between; gap: 0; }
  nav a { padding: 0 4px; font-size: 13px; gap: 6px; }
  .tools { gap: 4px; }
  .tools .btn { max-width: 118px; font-size: 12px; min-height: 33px; padding: 4px 9px; gap: 4px; }
  .tools .btn > svg:first-child { display: none; }
}
@media(max-width: 374px) {
  .tools .btn { max-width: 76px; }
  .brand { font-size: 16px; }
  nav a { flex-direction: column; justify-content: center; gap: 1px; font-size: 11px; }
}
</style>
