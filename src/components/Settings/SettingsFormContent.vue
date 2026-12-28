<script setup lang="ts">
import { ref, computed } from 'vue'
import { useSettingsStore } from '@/stores/settings'
import { useToastStore } from '@/stores/toast'
import { useTasksStore } from '@/stores/tasks'
import { useLogsStore } from '@/stores/logs'
import { useI18nStore } from '@/stores/i18n'
import { httpFetch, buildApiUrl } from '@/net/httpClient'
import { MODEL_LIST } from '@/config/models'
import { TEMPLATE_VARS } from '@/lib/template'
import { log } from '@/lib/logger'
import AiConfigModal from './AiConfigModal.vue'
import ToggleRow from './ToggleRow.vue'
import ThemePicker from './ThemePicker.vue'
import Icon from '@/components/common/Icon.vue'

const props = defineProps<{ tab: 'provider' | 'proxy' | 'ai' | 'general' }>()
const MAX_BACKUP_FILE_BYTES = 500 * 1024 * 1024

const { t } = useI18nStore()

const settings = useSettingsStore()
const toast = useToastStore()
const tasks = useTasksStore()
const logs = useLogsStore()

const profile = computed(() => settings.activeProfile)
const isAiModalOpen = ref(false)

const submitHeaders = computed<{ k: string; v: string }[]>(() => {
  const h = profile.value?.custom?.submitHeaders
  return h ? Object.entries(h).map(([k, v]) => ({ k, v })) : []
})
const pollHeaders = computed<{ k: string; v: string }[]>(() => {
  const h = profile.value?.custom?.pollHeaders
  return h ? Object.entries(h).map(([k, v]) => ({ k, v })) : []
})

function patchProfile(patch: Partial<NonNullable<typeof profile.value>>) {
  if (!profile.value) return
  settings.upsertProfile({ ...profile.value, ...patch })
}

function patchCustom(patch: Partial<NonNullable<typeof profile.value>['custom']>) {
  if (!profile.value || !profile.value.custom) return
  settings.upsertProfile({ ...profile.value, custom: { ...profile.value.custom, ...patch } })
}

function headersToObject(arr: { k: string; v: string }[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const { k, v } of arr) if (k.trim()) out[k.trim()] = v
  return out
}

function updateSubmitHeaderField() {
  if (!profile.value?.custom) return
  patchCustom({ submitHeaders: headersToObject(submitHeaders.value) })
}
function updatePollHeaderField() {
  if (!profile.value?.custom) return
  patchCustom({ pollHeaders: headersToObject(pollHeaders.value) })
}
function addSubmitHeader() {
  if (!profile.value?.custom) return
  patchCustom({ submitHeaders: { ...profile.value.custom.submitHeaders, '': '' } })
}
function addPollHeader() {
  if (!profile.value?.custom) return
  patchCustom({ pollHeaders: { ...profile.value.custom.pollHeaders, '': '' } })
}
function delSubmitHeader(key: string) {
  if (!profile.value?.custom) return
  const next = { ...profile.value.custom.submitHeaders }
  delete next[key]
  patchCustom({ submitHeaders: next })
}
function delPollHeader(key: string) {
  if (!profile.value?.custom) return
  const next = { ...profile.value.custom.pollHeaders }
  delete next[key]
  patchCustom({ pollHeaders: next })
}

function addSeedance() { settings.addProfile('seedance') }
function addCustom() { settings.addProfile('custom') }
function removeCurrent() { if (profile.value && window.confirm(t('form.confirmDelete'))) { settings.removeProfile(profile.value.id) } }
function selectProfile(id: string) { settings.setActiveProfile(id) }

async function testConnection() {
  const p = profile.value
  if (!p?.apiKey.trim()) { toast.show(t('toast.fillApiKey'), 'error'); return }
  toast.show(t('toast.testing'), 'info')
  try {
    let url: string
    if (p.kind === 'seedance') {
      url = buildApiUrl(p.baseUrl, '/contents/generations/tasks/__test__')
    } else {
      const rendered = (p.custom?.pollUrl ?? '')
        .replace(/\{\{baseUrl\}\}/g, p.baseUrl.replace(/\/+$/, ''))
        .replace(/\{\{taskId\}\}/g, '__test__')
        .replace(/\{\{apiKey\}\}/g, p.apiKey)
      url = /^https?:\/\//.test(rendered)
        ? rendered
        : `${p.baseUrl.replace(/\/+$/, '')}/${rendered.replace(/^\//, '')}`
    }
    await httpFetch(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${p.apiKey}` },
      timeoutSec: p.timeout,
      proxy: settings.proxy.enabled ? settings.proxy : undefined,
      logCategory: 'test',
      redactApiKey: p.apiKey,
    })
    toast.show(t('toast.connSuccess'), 'success')
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    if (/40[04]|not.?found|task_id/i.test(msg))
      toast.show(t('toast.connAuthed'), 'success')
    else if (/40[13]|unauthorized|forbidden|auth/i.test(msg))
      toast.show(t('toast.authFailed'), 'error')
    else { toast.show(t('toast.connFailed'), 'error'); log.error('test', '连接失败', msg) }
  }
}

async function testProxy() {
  const p = settings.proxy
  if (!p.enabled || !p.url) { toast.show(t('toast.enableProxyFirst'), 'error'); return }
  toast.show(t('toast.proxySaved'), 'success')
}

function patchLlm(patch: Partial<NonNullable<typeof settings.settings.llmConfig>>) {
  const cur = settings.settings.llmConfig ?? { baseUrl: '', apiKey: '', model: '' }
  settings.update({ llmConfig: { ...cur, ...patch } })
}

// verbose 开关需同时写设置与日志 store
function toggleVerbose(enabled: boolean) {
  settings.update({ verboseLogs: enabled })
  logs.setVerbose(enabled)
}
async function testLlm() {
  const cfg = settings.settings.llmConfig
  if (!cfg?.baseUrl || !cfg?.apiKey || !cfg?.model) { toast.show(t('toast.fillLlmConfig'), 'error'); return }
  toast.show(t('toast.llmTesting'), 'info')
  try {
    await httpFetch(`${cfg.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
      body: JSON.stringify({ model: cfg.model, messages: [{ role: 'user', content: 'ping' }], max_tokens: 1 }),
      timeoutSec: 30,
      proxy: settings.proxy.enabled ? settings.proxy : undefined,
      logCategory: 'ai',
      redactApiKey: cfg.apiKey,
    })
    toast.show(t('toast.llmConnected'), 'success')
  } catch (err) {
    toast.show(t('toast.llmFailed'), 'error')
    log.error('ai', 'LLM 测试失败', err instanceof Error ? err.message : String(err))
  }
}

function onAiApplied() {
  isAiModalOpen.value = false
  toast.show(t('toast.aiApplied'), 'success')
}

async function clearAllTasks() {
  if (!confirm(t('confirm.clearAllTasks'))) return
  const result = await tasks.clearAllTasks()
  if (result.failed) {
    toast.show(t('toast.tasksClearPartial', result), 'error')
  } else {
    toast.show(t('toast.tasksCleared'), 'success')
  }
}

const importInput = ref<HTMLInputElement | null>(null)
async function exportData() {
  try {
    const json = await tasks.exportData()
    const blob = new Blob([json], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `seedance-live-backup-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    toast.show(t('toast.exported'), 'success')
  } catch (err) {
    toast.show(t('toast.exportFailed', { msg: err instanceof Error ? err.message : String(err) }), 'error')
  }
}
function importData() { importInput.value?.click() }
async function onImportFile(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  if (file.size > MAX_BACKUP_FILE_BYTES) {
    toast.show(t('toast.backupTooLarge'), 'error')
    input.value = ''
    return
  }
  try {
    const text = await file.text()
    const res = await tasks.importData(text)
    toast.show(t('toast.importedDetailed', res), 'success')
  } catch (err) {
    toast.show(t('toast.importFailed', { msg: err instanceof Error ? err.message : String(err) }), 'error')
  }
  input.value = ''
}
</script>

<template>
  <div class="settings-form">
    <!-- 供应商 -->
    <div v-if="props.tab === 'provider'" class="space-y-6">
      <div class="flex flex-wrap items-center gap-2">
        <select
          :value="settings.activeProfile?.id"
          class="flex-1 basis-44" :aria-label="t('wb.selectProvider')"
          @change="selectProfile(($event.target as HTMLSelectElement).value)"
        >
          <option v-for="p in settings.settings.profiles" :key="p.id" :value="p.id">{{ p.name }} [{{ p.kind === 'seedance' ? t('form.officialMode') : t('form.customTemplateMode') }}]</option>
        </select>
        <button class="btn" @click="addSeedance">+ {{ t('form.addOfficial') }}</button>
        <button class="btn" @click="addCustom">+ {{ t('form.addCustom') }}</button>
        <button class="btn danger" :disabled="settings.settings.profiles.length < 2" @click="removeCurrent">{{ t('form.purge') }}</button>
      </div>

      <template v-if="profile">
        <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
          <label class="flex flex-col gap-2 min-w-0">
            <span>{{ t('form.profileName') }}</span>
            <input :value="profile.name" @input="patchProfile({ name: ($event.target as HTMLInputElement).value })" />
          </label>
          <label class="flex flex-col gap-2 min-w-0">
            <span>{{ t('form.baseEndpointUrl') }}</span>
            <input :value="profile.baseUrl" placeholder="https://ark.cn-beijing.volces.com/api/v3" @input="patchProfile({ baseUrl: ($event.target as HTMLInputElement).value })" />
          </label>
          <label class="flex flex-col gap-2 min-w-0 md:col-span-2">
            <span>{{ t('form.authToken') }}</span>
            <input :value="profile.apiKey" type="password" placeholder="Bearer token" @input="patchProfile({ apiKey: ($event.target as HTMLInputElement).value })" />
            <span class="text-xs leading-relaxed text-th-warning">{{ t('notice.keyStorageRisk') }}</span>
          </label>
          <label class="flex flex-col gap-2 min-w-0 md:col-span-2">
            <span>{{ t('form.modelOverride') }}</span>
            <input :value="profile.model" :list="profile.kind === 'seedance' ? 'official-models' : undefined" placeholder="doubao-seedance-2-5-260628" @input="patchProfile({ model: ($event.target as HTMLInputElement).value.trim() })" />
            <template v-if="profile.kind === 'seedance'">
              <datalist id="official-models">
                <option v-for="model in MODEL_LIST" :key="model.id" :value="model.id">{{ model.label }}</option>
              </datalist>
              <span class="text-xs leading-relaxed text-th-text-muted">{{ t('param.overrideHint') }}</span>
            </template>
          </label>
        </div>

        <div class="flex flex-wrap items-center gap-4 pt-6 border-t border-th-border mt-6">
          <button class="primary" @click.prevent="testConnection">{{ t('form.initiateTestSeq') }}
          </button>
          <button v-if="profile.kind === 'custom'" class="btn" @click.prevent="isAiModalOpen = true">

            {{ t('form.aiParseDocs') }}
          </button>

        </div>

        <!-- 自定义模板 -->
        <div v-if="profile.kind === 'custom' && profile.custom" class="space-y-8 pt-6">
          <div class="space-y-6">
            <div class="flex items-center gap-3">

               <div class="font-semibold text-base">{{ t('form.submitCfg') }}</div>
            </div>
            <div class="grid grid-cols-1 md:grid-cols-3 gap-6">
              <label class="flex flex-col gap-2 min-w-0 md:col-span-2">
                <span>{{ t('form.submitUrl') }}</span>
                <input :value="profile.custom.submitUrl" @input="patchCustom({ submitUrl: ($event.target as HTMLInputElement).value })" />
              </label>
              <label class="flex flex-col gap-2 min-w-0">
                <span>{{ t('form.httpMethod') }}</span>
                <select :value="profile.custom.submitMethod" @change="patchCustom({ submitMethod: ($event.target as HTMLSelectElement).value as 'POST' })">
                  <option value="POST">POST</option>
                </select>
              </label>
            </div>
            <div class="space-y-2">
              <div class="flex items-center flex-wrap gap-2 justify-between">
                <span>{{ t('form.headersPayload') }}</span>
                <button class="btn" @click="addSubmitHeader">{{ t('form.addHeader') }}</button>
              </div>
              <div class="space-y-3">
                <div v-for="h in submitHeaders" :key="h.k" class="flex gap-2 items-end">
                  <div class="w-1/3 min-w-0">
                    <input :value="h.k" placeholder="Key" @input="h.k = ($event.target as HTMLInputElement).value; updateSubmitHeaderField()" />
                  </div>
                  <div class="flex-1 min-w-0">
                    <input :value="h.v" placeholder="Value" @input="h.v = ($event.target as HTMLInputElement).value; updateSubmitHeaderField()" />
                  </div>
                  <button class="btn" :title="t('form.deleteHeader')" @click="delSubmitHeader(h.k)">×</button>
                </div>
              </div>
            </div>
            <label class="flex flex-col gap-2 min-w-0">
              <span>{{ t('form.bodyTemplate') }}</span>
              <textarea :value="profile.custom.submitBody" rows="8" @input="patchCustom({ submitBody: ($event.target as HTMLTextAreaElement).value })" />
            </label>
          </div>

          <div class="space-y-6 pt-6 border-t border-th-border">
            <div class="flex items-center gap-3">

               <div class="font-semibold text-base">{{ t('form.pollCfg') }}</div>
            </div>
            <div class="grid grid-cols-1 md:grid-cols-3 gap-6">
              <label class="flex flex-col gap-2 min-w-0 md:col-span-2">
                <span>{{ t('form.pollUrl') }}</span>
                <input :value="profile.custom.pollUrl" @input="patchCustom({ pollUrl: ($event.target as HTMLInputElement).value })" />
              </label>
              <label class="flex flex-col gap-2 min-w-0">
                <span>{{ t('form.httpMethod') }}</span>
                <select :value="profile.custom.pollMethod" @change="patchCustom({ pollMethod: ($event.target as HTMLSelectElement).value as 'GET' })">
                  <option value="GET">GET</option>
                </select>
              </label>
            </div>
            <div class="space-y-2">
              <div class="flex items-center flex-wrap gap-2 justify-between">
                <span>{{ t('form.headersPayload') }}</span>
                <button class="btn" @click="addPollHeader">{{ t('form.addHeader') }}</button>
              </div>
              <div class="space-y-3">
                <div v-for="h in pollHeaders" :key="h.k" class="flex gap-2 items-end">
                  <div class="w-1/3 min-w-0">
                    <input :value="h.k" placeholder="Key" @input="h.k = ($event.target as HTMLInputElement).value; updatePollHeaderField()" />
                  </div>
                  <div class="flex-1 min-w-0">
                    <input :value="h.v" placeholder="Value" @input="h.v = ($event.target as HTMLInputElement).value; updatePollHeaderField()" />
                  </div>
                  <button class="btn" :title="t('form.deleteHeader')" @click="delPollHeader(h.k)">×</button>
                </div>
              </div>
            </div>
          </div>

          <div class="space-y-6 pt-6 border-t border-th-border">
             <div class="flex items-center gap-3">

               <div class="font-semibold text-base">{{ t('form.responsePaths') }}</div>
            </div>
            <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              <label class="flex flex-col gap-2 min-w-0"><span>{{ t('form.taskIdPath') }}</span><input :value="profile.custom.taskIdPath" @input="patchCustom({ taskIdPath: ($event.target as HTMLInputElement).value })" /></label>
              <label class="flex flex-col gap-2 min-w-0"><span>{{ t('form.statusPath') }}</span><input :value="profile.custom.statusPath" @input="patchCustom({ statusPath: ($event.target as HTMLInputElement).value })" /></label>
              <label class="flex flex-col gap-2 min-w-0"><span>{{ t('form.successValues') }}</span><input :value="profile.custom.successValues.join(',')" @input="patchCustom({ successValues: ($event.target as HTMLInputElement).value.split(',').map(s=>s.trim()).filter(Boolean) })" /></label>
              <label class="flex flex-col gap-2 min-w-0"><span>{{ t('form.failureValues') }}</span><input :value="profile.custom.failureValues.join(',')" @input="patchCustom({ failureValues: ($event.target as HTMLInputElement).value.split(',').map(s=>s.trim()).filter(Boolean) })" /></label>
              <label class="flex flex-col gap-2 min-w-0"><span>{{ t('form.videoUrlPath') }}</span><input :value="profile.custom.videoUrlPath" @input="patchCustom({ videoUrlPath: ($event.target as HTMLInputElement).value })" /></label>
              <label class="flex flex-col gap-2 min-w-0"><span>{{ t('form.lastFrameUrlPath') }}</span><input :value="profile.custom.lastFrameUrlPath ?? ''" @input="patchCustom({ lastFrameUrlPath: ($event.target as HTMLInputElement).value })" /></label>
              <label class="flex flex-col gap-2 min-w-0"><span>{{ t('form.errorPath') }}</span><input :value="profile.custom.errorPath ?? ''" @input="patchCustom({ errorPath: ($event.target as HTMLInputElement).value })" /></label>
              <label class="flex flex-col gap-2 min-w-0"><span>{{ t('form.progressPath') }}</span><input :value="profile.custom.progressPath ?? ''" @input="patchCustom({ progressPath: ($event.target as HTMLInputElement).value })" /></label>
              <label class="flex flex-col gap-2 min-w-0"><span>{{ t('form.pollIntervalSec') }}</span><input type="number" :value="profile.custom.pollIntervalSec" @input="patchCustom({ pollIntervalSec: Number(($event.target as HTMLInputElement).value) })" /></label>
            </div>

          <details class="rounded-xl bg-th-bg-base p-4">
            <summary class="flex items-center gap-2 text-th-accent">
              <Icon name="down" :size="15" />{{ t('form.viewVariables') }}
              </summary>
              <div class="mt-4 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs font-mono text-th-text-secondary pt-4 border-t border-th-border">
                <div v-for="v in TEMPLATE_VARS" :key="v.name" class="flex flex-col gap-1">
                  <span>{{ v.name }}</span>
                  <span>{{ v.desc }}</span>
                </div>
              </div>
            </details>
          </div>
        </div>
      </template>
    </div>

    <!-- 代理 -->
    <div v-else-if="props.tab === 'proxy'" class="space-y-6">
      <ToggleRow
        :label="t('form.enableProxyRouting')"

        :model-value="settings.proxy.enabled"
        @update:model-value="settings.setProxy({ enabled: $event })"
      />

      <div class="rounded-xl bg-th-bg-base p-4">
        <p class="text-sm text-th-text-secondary leading-relaxed">
           {{ t('notice.cors') }}
        </p>
      </div>
      <p class="text-[13px] leading-relaxed text-th-warning">{{ t('notice.proxyKeyRisk') }}</p>

      <div class="space-y-5">
        <div class="flex flex-col gap-2">
          <span>{{ t('form.proxyEndpointUrl') }}</span>
          <input :value="settings.proxy.url" placeholder="https://your-proxy.workers.dev" @input="settings.setProxy({ url: ($event.target as HTMLInputElement).value })" />
        </div>
        <div class="flex flex-col gap-2">
          <span>{{ t('form.rewriteStrategy') }}</span>
          <select :value="settings.proxy.mode" @change="settings.setProxy({ mode: ($event.target as HTMLSelectElement).value as 'path' | 'query' })">
            <option value="query">{{ t('form.proxyQuery') }}</option>
            <option value="path">{{ t('form.proxyPath') }}</option>
          </select>
        </div>
      </div>

      <button class="primary" @click="testProxy">{{ t('form.applyProxyCfg') }}
      </button>
    </div>

    <!-- AI 辅助 -->
    <div v-else-if="props.tab === 'ai'" class="space-y-6">
      <div class="rounded-xl bg-th-bg-base p-4">
        <p class="text-sm text-th-text-secondary leading-relaxed flex items-start gap-2">

          <span>{{ t('notice.aiAssist') }}</span>
        </p>
      </div>

      <div class="space-y-5">
        <div class="flex flex-col gap-2">
          <span>{{ t('form.llmBaseUrl') }}</span>
          <input :value="settings.settings.llmConfig?.baseUrl ?? ''" placeholder="https://api.openai.com/v1" @input="patchLlm({ baseUrl: ($event.target as HTMLInputElement).value })" />
        </div>
        <div class="flex flex-col gap-2">
          <span>{{ t('form.authToken') }}</span>
          <input :value="settings.settings.llmConfig?.apiKey ?? ''" type="password" @input="patchLlm({ apiKey: ($event.target as HTMLInputElement).value })" />
          <span class="text-xs leading-relaxed text-th-warning">{{ t('notice.keyStorageRisk') }}</span>
        </div>
        <div class="flex flex-col gap-2">
          <span>{{ t('form.modelIdVision') }}</span>
          <input :value="settings.settings.llmConfig?.model ?? ''" placeholder="gpt-4o / glm-4v" @input="patchLlm({ model: ($event.target as HTMLInputElement).value })" />
        </div>
      </div>

      <button class="primary" @click.prevent="testLlm">{{ t('form.testLlmLink') }}
      </button>

      <div class="pt-5 border-t border-th-border">
        <ToggleRow
          :label="t('form.verboseLogging')"
          :hint="t('hint.verboseLog')"
          :model-value="settings.settings.verboseLogs"
          @update:model-value="toggleVerbose"
        />
      </div>
    </div>

    <!-- 通用 -->
    <div v-else class="space-y-6">
      <ThemePicker />

      <div class="space-y-4">
        <ToggleRow
          :label="t('form.autoClearInput')"
          :hint="t('hint.clearComposer')"
          :model-value="settings.settings.clearComposerAfterSubmit"
          @update:model-value="settings.update({ clearComposerAfterSubmit: $event })"
        />

        <ToggleRow
          :label="t('form.desktopNotify')"
          :hint="t('hint.notify')"
          :model-value="settings.settings.notifyOnComplete"
          @update:model-value="settings.update({ notifyOnComplete: $event })"
        />
      </div>

      <div class="space-y-5">
        <div class="flex flex-col gap-2">
          <span>{{ t('form.officialPollInterval') }}</span>
          <div class="flex items-center gap-2">
          <div class="flex items-center gap-2 max-w-[210px]">
            <button class="icon-btn" :title="t('param.decrease')" @click="settings.update({ pollIntervalSec: Math.max(1, (settings.settings.pollIntervalSec || 1) - 1) })"><Icon name="minus" /></button>

            <input type="number" class="no-spin text-center" :aria-label="t('form.officialPollInterval')" :value="settings.settings.pollIntervalSec" @input="settings.update({ pollIntervalSec: Number(($event.target as HTMLInputElement).value) })" />
            <button class="icon-btn" :title="t('param.increase')" @click="settings.update({ pollIntervalSec: (settings.settings.pollIntervalSec || 0) + 1 })"><Icon name="plus" /></button>

            </div>

          </div>
        </div>
      </div>

      <div class="pt-6 mt-6 border-t border-th-border">
        <div class="flex items-center gap-3 mb-6">

          <div class="font-semibold text-base">{{ t('form.dataManagement') }}</div>
        </div>

        <p class="text-sm text-th-text-muted mb-6">
          {{ t('notice.exportData') }}
        </p>

        <div class="flex flex-wrap gap-4">
          <button class="btn" @click="exportData">

            {{ t('form.exportDb') }}
          </button>
          <button class="btn" @click="importData">

            {{ t('form.importDb') }}
          </button>
          <button class="btn danger" @click="clearAllTasks">

            {{ t('form.purgeAllTasks') }}
          </button>
        </div>
        <input class="hidden" ref="importInput" type="file" accept="application/json,.json" @change="onImportFile" />
      </div>
    </div>

    <AiConfigModal :show="isAiModalOpen" @close="isAiModalOpen = false" @applied="onAiApplied" />
  </div>
</template>

<style scoped>
.settings-form :is(label, div) > span:first-child { font-size: 13px; color: var(--th-text-secondary); }
.settings-form textarea { font-family: Consolas, monospace; font-size: 13px; }
</style>
