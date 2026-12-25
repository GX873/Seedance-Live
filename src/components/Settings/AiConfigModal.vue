<script setup lang="ts">
import { ref } from 'vue'
import Modal from '@/components/common/Modal.vue'
import { useSettingsStore } from '@/stores/settings'
import { useToastStore } from '@/stores/toast'
import { useI18nStore } from '@/stores/i18n'
import { callLLM, parseLLMJson } from '@/lib/llmClient'
import { httpFetch } from '@/net/httpClient'
import { SYSTEM_PROMPT, buildUserMessage, type AiParsedConfig } from '@/config/llmPrompt'
import { log } from '@/lib/logger'
import { blobToDataUrl } from '@/lib/blob'
import type { CustomTemplate, ProviderProfile } from '@/types'

const props = defineProps<{ show: boolean }>()
const emit = defineEmits<{ close: []; applied: [] }>()

const settings = useSettingsStore()
const toast = useToastStore()
const { t } = useI18nStore()

const mode = ref<'text' | 'image' | 'url'>('text')
const docText = ref('')
const docUrl = ref('')
const images = ref<string[]>([])
const loading = ref(false)
const parsed = ref<AiParsedConfig | null>(null)
const rawContent = ref('')

async function onPickImages(e: Event) {
  const input = e.target as HTMLInputElement
  if (!input.files) return
  for (const file of Array.from(input.files)) {
    const dataUrl = await blobToDataUrl(file)
    images.value.push(dataUrl)
  }
  input.value = ''
}
function removeImage(i: number) {
  images.value.splice(i, 1)
}

async function fetchUrlContent(): Promise<string> {
  // 经 proxy 抓取 URL 文本
  const proxy = settings.proxy.enabled ? settings.proxy : undefined
  const txt = await httpFetch<string>(docUrl.value, { method: 'GET', responseType: 'text', proxy, logCategory: 'ai', timeoutSec: 30 })
  return typeof txt === 'string' ? txt : String(txt)
}

async function parse() {
  const cfg = settings.settings.llmConfig
  if (!cfg?.baseUrl || !cfg?.apiKey || !cfg?.model) {
    toast.show(t('toast.aiConfigLlmFirst'), 'error')
    return
  }
  loading.value = true
  parsed.value = null
  rawContent.value = ''
  try {
    let text = ''
    if (mode.value === 'text') text = docText.value
    else if (mode.value === 'url') text = await fetchUrlContent()
    const imgs = mode.value === 'image' ? images.value : undefined

    const messages = [
      { role: 'system' as const, content: SYSTEM_PROMPT },
      buildUserMessage(text, imgs),
    ]
    log.info('ai', t('log.aiParseRequest'), { mode: mode.value, textLen: text.length, images: imgs?.length ?? 0 })
    const content = await callLLM(cfg, messages, { proxy: settings.proxy.enabled ? settings.proxy : undefined })
    rawContent.value = content
    log.debug('ai', t('log.aiRawResponse'), content)
    const obj = parseLLMJson(content) as AiParsedConfig
    parsed.value = obj
    log.info('ai', t('log.aiParsedDone'), obj)
    toast.show(t('toast.aiParsed'), 'success')
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    toast.show(t('toast.aiParseFailed', { msg }), 'error')
    log.error('ai', t('log.aiParseFailed'), msg)
  } finally {
    loading.value = false
  }
}

function apply() {
  const p = parsed.value
  if (!p || !settings.activeProfile) return
  if (!p.submit?.url || !p.submit?.body || !p.response?.taskIdPath || !p.response?.statusPath || !p.response?.videoUrlPath) {
    toast.show(t('toast.aiMissingFields'), 'error')
    return
  }
  const tpl: CustomTemplate = {
    submitUrl: p.submit.url,
    submitMethod: 'POST',
    submitHeaders: p.submit.headers ?? { 'Content-Type': 'application/json', Authorization: 'Bearer {{apiKey}}' },
    submitBody: p.submit.body,
    pollUrl: p.poll?.url ?? '',
    pollMethod: (p.poll?.method === 'POST' ? 'POST' : 'GET'),
    pollHeaders: p.poll?.headers ?? { Authorization: 'Bearer {{apiKey}}' },
    taskIdPath: p.response.taskIdPath,
    statusPath: p.response.statusPath,
    successValues: p.response.successValues ?? ['success'],
    failureValues: p.response.failureValues ?? ['failure'],
    videoUrlPath: p.response.videoUrlPath,
    lastFrameUrlPath: p.response.lastFrameUrlPath,
    errorPath: p.response.errorPath,
    progressPath: p.response.progressPath,
    pollIntervalSec: p.pollIntervalSec ?? 3,
  }
  const patch: Partial<ProviderProfile> = { custom: tpl }
  if (p.model) patch.model = p.model
  settings.upsertProfile({ ...settings.activeProfile, ...patch })
  emit('applied')
}
</script>

<template>
  <Modal :show="props.show" :title="t('form.aiParseDocs')" width="680px" @close="emit('close')">
    <div class="space-y-4 settings-form">
      <p class="text-[13px] text-th-text-muted leading-relaxed border-l-2 border-th-accent pl-2">
        {{ t('notice.aiPasteHint') }}
      </p>

      <div class="segments">
        <button v-for="tab in [{k:'text',key:'ai.tabText'},{k:'image',key:'ai.tabImage'},{k:'url',key:'ai.tabUrl'}]" :key="tab.k"
           :aria-pressed="mode === tab.k"
          @click="mode = tab.k as typeof mode">{{ t(tab.key) }}</button>
      </div>

      <textarea v-if="mode === 'text'" v-model="docText" rows="6" :placeholder="t('ai.placeholderPaste')" />

      <div v-else-if="mode === 'image'" class="space-y-3 p-4 border border-dashed border-th-border rounded-lg">
        <input type="file" accept="image/*" multiple @change="onPickImages" />
        <div class="flex flex-wrap gap-2">
          <div v-for="(img, i) in images" :key="i" class="relative group">
            <img :src="img" class="h-24 w-auto object-cover border border-th-border group-hover:border-th-accent transition-colors" />
            <button class="icon-btn absolute -right-2 -top-2 bg-th-bg-elevated rounded-full" :aria-label="t('common.remove')" @click="removeImage(i)">×</button>
          </div>
        </div>
      </div>

      <div v-else>
        <input v-model="docUrl" placeholder="https://docs.example.com/api/..." />
        <p class="mt-1 text-[13px] text-th-text-muted">{{ t('notice.aiUrlProxyHint') }}</p>
      </div>

      <button class="primary" :disabled="loading" @click="parse">

        {{ loading ? t('ai.processing') : t('ai.initiateParse') }}
      </button>

      <div v-if="parsed" class="border rounded-xl border-th-border bg-th-bg-base p-4 mt-4">
        <div class="text-[13px] font-bold text-th-accent border-b border-th-border pb-1 mb-3">{{ t('ai.resultPreview') }}</div>
        <div class="space-y-1.5 text-[13px] text-th-text-secondary">
          <div><span class="text-th-text-muted">{{ t('ai.fieldModel') }}:</span> <span class="text-th-text-primary">{{ parsed.model || 'N/A' }}</span></div>
          <div><span class="text-th-text-muted">{{ t('form.submitUrl') }}:</span> <span class="text-th-text-primary">{{ parsed.submit?.url || 'N/A' }}</span></div>
          <div class="pt-1"><span class="text-th-text-muted block mb-1">{{ t('ai.fieldSubmitBody') }}:</span><pre class="max-h-32 overflow-auto bg-th-bg-panel border border-th-border p-2 text-th-accent">{{ parsed.submit?.body }}</pre></div>
          <div class="pt-2"><span class="text-th-text-muted">{{ t('form.pollUrl') }}:</span> <span class="text-th-text-primary">{{ parsed.poll?.url || 'N/A' }}</span></div>
          <div><span class="text-th-text-muted">{{ t('form.taskIdPath') }}:</span> <span class="text-th-text-primary">{{ parsed.response?.taskIdPath || 'N/A' }}</span></div>
          <div><span class="text-th-text-muted">{{ t('form.statusPath') }}:</span> <span class="text-th-text-primary">{{ parsed.response?.statusPath || 'N/A' }}</span></div>
          <div><span class="text-th-text-muted">{{ t('form.successValues') }}:</span> <span class="text-th-text-primary">{{ parsed.response?.successValues?.join(', ') || 'N/A' }}</span></div>
          <div><span class="text-th-text-muted">{{ t('form.failureValues') }}:</span> <span class="text-th-text-primary">{{ parsed.response?.failureValues?.join(', ') || 'N/A' }}</span></div>
          <div><span class="text-th-text-muted">{{ t('form.videoUrlPath') }}:</span> <span class="text-th-text-primary">{{ parsed.response?.videoUrlPath || 'N/A' }}</span></div>
          <div v-if="parsed.notes" class="text-th-accent mt-2 border-l-2 border-th-accent pl-2">{{ t('ai.fieldNote') }}: {{ parsed.notes }}</div>
        </div>
        <button class="primary mt-4" @click="apply">{{ t('ai.applyToProfile') }}</button>
      </div>
    </div>
  </Modal>
</template>
