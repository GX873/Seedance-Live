<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { useComposerStore } from '@/stores/composer'
import { useTasksStore } from '@/stores/tasks'
import { useToastStore } from '@/stores/toast'
import { useSettingsStore } from '@/stores/settings'
import { useI18nStore } from '@/stores/i18n'
import PromptArea from './PromptArea.vue'
import { imagePadding } from '@/lib/seedanceImage'
import { validateTask, validateAssets } from '@/lib/validate'
import type { SeedanceModel } from '@/types'
import { knownModel, MODEL_LIST } from '@/config/models'
import Icon from '@/components/common/Icon.vue'
import AssetSlots from './AssetSlots.vue'
import ParamPanel from './ParamPanel.vue'

const composer = useComposerStore()
const tasks = useTasksStore()
const toast = useToastStore()
const settings = useSettingsStore()
const { t } = useI18nStore()

// 素材类错误（数量/体积/时长/互斥等）伴随素材状态，实时展示
const assetErrors = computed(() => validateAssets(composer.assets, composer.renderParams.model, settings.activeProfile.kind))
const paddedImages = computed(() => {
  if (settings.activeProfile.kind !== 'seedance') return []
  return composer.assets.filter(asset => {
    const padding = asset.kind === 'image' && imagePadding(asset)
    return padding && !padding.error
  })
})
// 点击生成时才计算的错误（含提示词为空、超长、params 类）
const submitErrors = ref<string[]>([])

// 合并展示：素材实时错误 + 点击时错误（去重）
const validationErrors = computed(() => {
  const merged = [...assetErrors.value]
  for (const e of submitErrors.value) {
    if (!merged.includes(e)) merged.push(e)
  }
  return merged
})

// 提示词为空：点击生成时给出说明
const isPromptEmpty = computed(() => !composer.prompt.trim())

// 参数、模型或素材变化后移除上次提交的错误。
watch(
  [() => composer.prompt, () => composer.renderParams, assetErrors],
  () => { submitErrors.value = [] },
)

async function submit() {
  // 无提示词：弹 toast 警告 + 显示错误条，不提交
  if (isPromptEmpty.value) {
    toast.show(t('toast.promptEmpty'), 'error')
    submitErrors.value = validateTask(composer.renderParams, composer.prompt, composer.assets, settings.activeProfile.kind)
    return
  }
  if (!settings.activeProfile?.apiKey.trim()) {
    toast.show(t('toast.apiKeyMissing'), 'error')
    return
  }
  // 点击生成时校验全部：有错误则显示且不提交
  const errors = validateTask(composer.renderParams, composer.prompt, composer.assets, settings.activeProfile.kind)
  if (errors.length) {
    submitErrors.value = errors
    return
  }
  submitErrors.value = []
  const res = await tasks.submitTask()
  if (!res.ok) {
    toast.show(res.error ?? t('toast.submitFailed'), 'error')
  } else {
    toast.show(t('toast.submitted'), 'success')
  }
}

const profile = computed(() => settings.activeProfile)
const pinnedModel = computed(() => knownModel(profile.value?.model))
const modelLabel = computed(() => t(profile.value?.model && !pinnedModel.value ? 'param.preset' : 'param.model'))
const running = computed(() => tasks.tasks.some(task => task.status === 'running'))
const assets = ref<InstanceType<typeof AssetSlots>>()
const prompt = ref<InstanceType<typeof PromptArea>>()
const otherAssets = computed(() => composer.assets.filter(asset =>
  asset.role.startsWith('reference') !== (composer.activeMode === 'REF_MODE'),
).length)

defineExpose({ focusPrompt: () => prompt.value?.focus() })
</script>

<template>
  <section class="panel editor">
    <div>
      <div class="editor-heading flex items-center justify-between flex-wrap gap-2">
        <h1 class="section-heading"><Icon name="studio" :size="21" />{{ t('wb.title') }}</h1>
        <div v-if="profile?.kind === 'seedance'" class="relative max-w-full">
          <Icon name="cube" :size="16" class="model-icon left-3 text-th-accent" />
          <select id="seedance-model" :aria-label="modelLabel" :title="modelLabel" :value="composer.renderParams.model"
            :disabled="!!pinnedModel" @change="composer.setModel(($event.target as HTMLSelectElement).value as SeedanceModel)">
            <option v-for="model in MODEL_LIST" :key="model.id" :value="model.id">{{ model.label }}</option>
          </select>
          <Icon name="down" :size="15" class="model-icon right-3 text-th-text-secondary" />
        </div>
      </div>
      <div v-if="profile?.model" class="flex items-center gap-2 text-xs mt-2 text-th-text-muted">
        <span class="truncate" :title="profile.model">{{ modelLabel }} · {{ profile.model }}</span>
        <router-link class="ml-auto shrink-0 text-th-accent" to="/settings?tab=provider">{{ t('form.modelOverride') }}</router-link>
      </div>
    </div>
    <div>
      <div class="segments mb-3">
        <button :aria-pressed="composer.activeMode === 'REF_MODE'" @click="composer.setActiveMode('REF_MODE')">
          <Icon name="image" :size="16" />{{ t('wb.modeReference') }}
        </button>
        <button :aria-pressed="composer.activeMode === 'KEYFRAME_MODE'" @click="composer.setActiveMode('KEYFRAME_MODE')">
          <Icon name="frames" :size="16" />{{ t('wb.modeKeyframe') }}
        </button>
      </div>
      <AssetSlots ref="assets" :mode="composer.activeMode" />
      <p v-if="paddedImages.length" role="status" class="text-xs text-th-accent mt-2" :title="paddedImages.map(a => a.name).join('\n')">
        {{ t('asset.padding', { count: paddedImages.length }) }}
      </p>
      <p v-if="otherAssets" class="text-xs text-th-warning mt-2">{{ t('asset.inOtherMode', { count: otherAssets }) }}</p>
    </div>
    <div class="prompt-wrap" @dragover.prevent @drop="assets?.dropFiles($event)">
      <PromptArea ref="prompt" />
    </div>
    <ParamPanel />
    <div>
      <div v-if="validationErrors.length" role="alert" class="text-th-error mb-3 text-[13px]">
        <p v-for="error in validationErrors" :key="error">{{ error }}</p>
      </div>
      <button class="primary w-full text-base h-[50px] rounded-xl" :disabled="running" @click="submit">
        <Icon :name="running ? 'clock' : 'sparkle'" :size="21" />{{ t(running ? 'wb.active' : 'composer.initiateRender') }}
      </button>
    </div>
  </section>
</template>

<style scoped>
.editor {
  display: flex;
  flex-direction: column;
  padding: 20px 24px 22px;
  gap: clamp(12px, 1.75vh, 22px);
  min-width: 0;
  --upload-height: clamp(90px, 11vh, 112px);
}
.prompt-wrap { display: flex; flex-direction: column; flex: 1; }
#seedance-model { appearance: none; background-color: var(--th-bg-elevated); border: 1px solid var(--th-border); border-radius: 10px; padding: 8px 34px 8px 36px; font-size: 13px; font-weight: 500; width: fit-content; field-sizing: content; max-width: 100%; }
#seedance-model:hover { border-color: var(--gold-border); }
.model-icon { position: absolute; top: 50%; transform: translateY(-50%); pointer-events: none; }
@media(max-width: 640px), (max-height: 820px) {
  .editor { padding: 16px; gap: 12px; --upload-height: 90px; }
  .segments { margin-bottom: 8px; }
  #seedance-model { font-size: 12px; }
}
@media (min-width: 961px) and (max-height: 900px) {
  .editor:has(.video-task) { gap: clamp(9px, 4vh - 22px, 14px); }
}
@media (min-width: 961px) and (max-height: 820px) {
  .editor:has(.video-task) .prompt-wrap :deep(textarea) { min-height: 48px; flex-basis: 48px; }
}
@media(max-width: 374px) {
  .editor-heading .section-heading { font-size: 15px; }
  .editor-heading .section-heading svg, .model-icon:first-child { display: none; }
  #seedance-model { padding-left: 10px; }
}
</style>
