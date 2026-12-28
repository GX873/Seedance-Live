<script setup lang="ts">
import Icon from '@/components/common/Icon.vue'
import { computed, ref } from 'vue'
import WatermarkEditor from '@/components/common/WatermarkEditor.vue'
import type { TextWatermark } from '@/types'
import { useComposerStore } from '@/stores/composer'
import { useSettingsStore } from '@/stores/settings'
import { useI18nStore } from '@/stores/i18n'
import { needsAdaptiveRatio, ratiosForModel } from '@/config/models'
import { DURATION_MIN } from '@/config/options'

const composer = useComposerStore()
const settings = useSettingsStore()
const { t } = useI18nStore()

const params = computed(() => composer.renderParams)
const is25 = computed(() => composer.modelMeta.family === '2.5')
const showVideoTask = computed(() => is25.value && settings.activeProfile.kind === 'seedance' &&
  composer.assets.some(asset => asset.role === 'referenceVideo'))
const videoTasks = ['auto', 'edit', 'extend'] as const
const resolutions = computed(() => composer.modelMeta.resolutions)
const ratios = computed(() => needsAdaptiveRatio(params.value, composer.assets)
  ? ['adaptive'] as const : ratiosForModel(params.value.model))

function randomizeSeed() {
  composer.patchParams({ seed: Math.floor(Math.random() * 1_000_000) })
}
function clearSeed() {
  composer.patchParams({ seed: undefined })
}
function stepSeed(delta: number) {
  const cur = composer.params.seed ?? 0
  const next = Math.max(0, cur + delta)
  composer.patchParams({ seed: next })
}

const flags = [
  ['generateAudio', 'param.audioGen'], ['returnLastFrame', 'param.lastFrame'],
] as const
const editingMark = ref(false)
const enabledFlags = computed(() => {
  const labels = flags.filter(([key]) => params.value[key]).map(([, key]) => t(key))
  if (params.value.customWatermark) labels.push(t('mark.custom'))
  else if (params.value.watermark) labels.push(t('mark.provider'))
  return labels
})
function applyMark(mark?: TextWatermark) {
  composer.setWatermark(mark ?? false)
  editingMark.value = false
}
const sizes: Record<string, [number, number]> = {
  '16:9': [22, 13], '9:16': [11, 18], '1:1': [16, 16], '4:3': [19, 14], '3:4': [13, 17], '21:9': [23, 10],
}
const durationPercent = computed(() => (params.value.duration - DURATION_MIN) / (composer.modelMeta.maxDuration - DURATION_MIN) * 100)
</script>

<template>
  <div v-if="showVideoTask" class="video-task inline-control">
    <div class="field-label">{{ t('param.videoTask') }}</div>
    <div class="segments" role="group" :aria-label="t('param.videoTask')">
      <button v-for="kind in videoTasks" :key="kind" :aria-pressed="(params.referenceTaskType ?? 'auto') === kind"
        @click="composer.patchParams({ referenceTaskType: kind })">{{ t('param.' + kind) }}</button>
    </div>
    <p v-if="params.referenceTaskType && params.referenceTaskType !== 'auto'" class="mt-2 text-xs text-th-text-secondary">
      {{ t('param.' + params.referenceTaskType + 'Hint') }}
    </p>
  </div>
  <div v-if="showVideoTask && ratios.length === 1" class="field-label mb-0">
    {{ t('param.aspectRatio') }}
    <span class="flex items-center gap-1 text-th-accent"><Icon name="expand" :size="16" />{{ t('param.autoRatio') }}</span>
  </div>
  <div v-else>
    <div class="field-label">{{ t('param.aspectRatio') }}</div>
    <div class="choices ratio" role="group" :aria-label="t('param.aspectRatio')">
      <button v-for="r in ratios" :key="r" :aria-pressed="params.ratio === r" @click="composer.patchParams({ ratio: r })">
        <Icon v-if="r === 'adaptive'" name="expand" :size="19" />
        <svg v-else width="24" height="20" viewBox="0 0 24 20" aria-hidden="true">
          <rect :x="12 - sizes[r]![0] / 2" :y="10 - sizes[r]![1] / 2" :width="sizes[r]![0]" :height="sizes[r]![1]"
            rx="2.5" stroke="currentColor" stroke-width="1.4" fill="none" />
        </svg>
        {{ r === 'adaptive' ? t('param.autoRatio') : r }}
      </button>
    </div>
  </div>
  <div :class="{ 'inline-control': showVideoTask }">
    <div class="field-label">{{ t('param.resolution') }}</div>
    <div class="choices" role="group" :aria-label="t('param.resolution')">
      <button v-for="r in resolutions" :key="r" :aria-pressed="params.resolution === r" @click="composer.patchParams({ resolution: r })">{{ r }}</button>
    </div>
  </div>
  <div>
    <div class="field-label">
      <span>{{ t('param.duration') }}</span>
      <label v-if="is25" class="ml-auto flex items-center gap-2 text-xs text-th-text-secondary cursor-pointer">
        <input type="checkbox" :checked="params.duration === -1" :disabled="params.referenceTaskType === 'edit'"
          @change="composer.patchParams({ duration: ($event.target as HTMLInputElement).checked ? -1 : 5 })" />{{ t('param.autoDuration') }}
      </label>
      <span class="text-th-accent tabular-nums">{{ params.duration === -1 ? t('param.auto') : params.duration + 's' }}</span>
    </div>
    <input v-if="params.duration !== -1" type="range" :aria-label="t('param.duration')" :min="DURATION_MIN" :max="composer.modelMeta.maxDuration"
      :value="params.duration" :style="{ '--fill': durationPercent + '%' }"
      @input="composer.patchParams({ duration: Number(($event.target as HTMLInputElement).value) })" />
  </div>
  <details class="border-t border-th-border pt-3">
    <summary class="flex items-center gap-2 text-[13px] font-medium text-th-text-secondary hover:text-th-accent">
      <Icon name="sliders" :size="17" /><span class="shrink-0">{{ t('param.advanced') }}</span>
      <span class="ml-auto min-w-0 text-th-accent truncate text-xs">{{ enabledFlags.join(' · ') }}</span>
      <Icon name="down" :size="16" />
    </summary>
    <div class="flex flex-col gap-2 pt-3">
      <button v-for="[flag, label] in flags" :key="flag" role="switch" :aria-checked="params[flag]"
        class="flex items-center justify-between min-h-9 text-sm" @click="composer.patchParams({ [flag]: !params[flag] })">
        {{ t(label) }}<span class="switch"></span>
      </button>
      <div class="mt-2">
        <div class="field-label">{{ t('wb.watermark') }}</div>
        <div class="segments" role="group" :aria-label="t('wb.watermark')">
          <button :aria-pressed="!params.watermark && !params.customWatermark" @click="composer.setWatermark(false)">{{ t('common.off') }}</button>
          <button :aria-pressed="!!params.customWatermark" @click="editingMark = true">{{ t('mark.custom') }}</button>
          <button :aria-pressed="params.watermark" :disabled="!composer.supportsProviderWatermark" @click="composer.setWatermark(true)">{{ t('mark.provider') }}</button>
        </div>
        <button v-if="params.customWatermark" class="mt-2 w-full flex items-center gap-2 text-[13px]" @click="editingMark = true">
          <span class="rounded-full w-3 h-3 shrink-0 border border-th-border" :style="{ backgroundColor: params.customWatermark.color }"></span>
          <span class="truncate">{{ params.customWatermark.text }}</span>
          <span class="ml-auto text-th-accent shrink-0">{{ t('mark.edit') }}</span>
        </button>
        <p v-if="!composer.supportsProviderWatermark || params.watermark" class="mt-2 text-xs text-th-text-secondary">
          {{ t(composer.supportsProviderWatermark ? 'mark.providerHint' : 'mark.templateHint') }}
        </p>
        <WatermarkEditor v-if="editingMark" :initial="params.customWatermark ?? composer.watermarkPreset" :ratio="params.ratio"
          @close="editingMark = false" @save="applyMark" />
      </div>
      <div v-if="!is25" class="mt-2">
        <label for="seed" class="field-label">{{ t('param.randSeed') }}</label>
        <div class="flex gap-1 items-center">
          <input id="seed" type="number" :value="params.seed ?? ''" :placeholder="t('param.seedPlaceholder')" class="no-spin field flex-1"
            @input="composer.patchParams({ seed: ($event.target as HTMLInputElement).value ? Number(($event.target as HTMLInputElement).value) : undefined })" />
          <button class="icon-btn" :title="t('param.decrease')" @click="stepSeed(-1)"><Icon name="minus" /></button>
          <button class="icon-btn" :title="t('param.increase')" @click="stepSeed(1)"><Icon name="plus" /></button>
          <button class="icon-btn" :title="t('param.randomize')" @click="randomizeSeed"><Icon name="dice" /></button>
          <button class="icon-btn" :title="t('common.clear')" @click="clearSeed"><Icon name="close" /></button>
        </div>
      </div>
    </div>
  </details>
</template>

<style scoped>
.choices { display: flex; flex-wrap: wrap; gap: 6px; }
.choices button { flex: 1; min-width: 54px; border-radius: 9px; min-height: 36px; background: var(--th-bg-elevated); border: 1px solid var(--th-border); color: var(--th-text-secondary); font-size: 13px; }
.choices button:hover { color: white; border-color: #5e5953; }
.choices button[aria-pressed=true] { background: var(--gold-tint); color: var(--th-accent); border-color: var(--gold-border); }
.ratio { flex-wrap: nowrap; }
.ratio button { display: flex; flex-direction: column; justify-content: center; gap: 4px; align-items: center; font-size: 11px; min-width: 0; min-height: 54px; }
.ratio button:last-child { min-width: max-content; padding-inline: 4px; }
input[type=range] { display: block; width: 100%; height: 18px; cursor: pointer; appearance: none; background: linear-gradient(to right, var(--th-accent) var(--fill), #414144 var(--fill)) center / 100% 4px no-repeat; }
input[type=range]::-webkit-slider-thumb { appearance: none; width: 14px; height: 14px; border-radius: 100%; background: #efd29e; box-shadow: 0 0 0 4px #e9ca9014; }
details[open] summary > svg:last-child { transform: rotate(180deg); }
@media (min-width: 961px) {
  .inline-control { display: grid; grid-template-columns: auto 1fr; column-gap: 10px; align-items: center; }
  .inline-control .field-label { margin-bottom: 0; }
  .video-task .segments button { flex: auto; font-size: 12px; }
  .video-task p { grid-column: 1 / -1; }
}
@media(max-width: 425px), (max-height: 820px) {
  .ratio { gap: 4px; }
  .ratio button { min-height: 48px; gap: 2px; }
}
@media(max-width: 360px) {
  .ratio { gap: 3px; }
  .ratio button:last-child { padding-inline: 2px; }
}
</style>
