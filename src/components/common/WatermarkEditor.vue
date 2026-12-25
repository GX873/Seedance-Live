<script setup lang="ts">
import { computed, ref } from 'vue'
import type { TextWatermark, VideoRatio } from '@/types'
import { DEFAULT_WATERMARK, normalizeWatermark, WATERMARK_MAX_LENGTH } from '@/lib/watermark'
import { useI18nStore } from '@/stores/i18n'
import { useThemeStore } from '@/stores/theme'
import { artworkUrl } from '@/config/themes'
import Modal from './Modal.vue'
import WatermarkLayer from './WatermarkLayer.vue'

const props = defineProps<{
  initial?: TextWatermark; ratio: VideoRatio; videoUrl?: string | null; removable?: boolean; saving?: boolean
}>()
const emit = defineEmits<{ close: []; save: [mark?: TextWatermark] }>()
const { t } = useI18nStore()
const theme = useThemeStore()
const draft = ref(normalizeWatermark(props.initial))
const actualRatio = ref(0)
const aspect = computed(() => {
  const [width, height] = props.ratio.split(':').map(Number)
  return actualRatio.value || (width && height ? width / height : 16 / 9)
})
const sliders = [
  { key: 'size', min: 2, max: 20 }, { key: 'opacity', min: 1, max: 100 },
  { key: 'x', min: 0, max: 100 }, { key: 'y', min: 0, max: 100 },
] as const

function measure(event: Event) {
  const el = event.target as HTMLVideoElement
  if (el.videoHeight) actualRatio.value = el.videoWidth / el.videoHeight
}
</script>

<template>
  <Modal show :title="t('mark.edit')" width="570px" @close="emit('close')">
    <div class="space-y-4">
      <div>
        <div class="relative mx-auto rounded-lg overflow-hidden bg-black"
          :style="{ aspectRatio: aspect, width: `min(100%, ${aspect * 32}dvh)` }">
          <video v-if="videoUrl" :src="videoUrl" muted playsinline preload="auto" class="h-full w-full object-contain" @loadedmetadata="measure" />
          <img v-else :src="artworkUrl(theme.cover)" class="w-full h-full object-cover" alt="" draggable="false" />
          <WatermarkLayer :mark="draft" :ratio="aspect" interactive @move="(x, y) => Object.assign(draft, { x, y })" />
        </div>
        <p class="mt-2 text-xs text-th-text-secondary text-center">{{ t(videoUrl ? 'mark.drag' : 'mark.sample') }}</p>
      </div>
      <div class="flex items-end gap-3">
        <label class="flex-1 min-w-0">
          <span class="field-label">{{ t('mark.text') }} <span class="text-th-text-muted">{{ draft.text.length }}/{{ WATERMARK_MAX_LENGTH }}</span></span>
          <input v-model="draft.text" type="text" :maxlength="WATERMARK_MAX_LENGTH" :aria-label="t('mark.text')" class="field" />
        </label>
        <label>
          <span class="field-label">{{ t('mark.color') }}</span>
          <input v-model="draft.color" type="color" class="block cursor-pointer w-14 h-11 rounded-lg p-1 bg-th-bg-elevated" />
        </label>
      </div>
      <div class="grid grid-cols-2 gap-x-5 gap-y-3">
        <label v-for="{ key, min, max } in sliders" :key="key" class="min-w-0">
          <span class="field-label mb-1">{{ t('mark.' + key) }}<span class="tabular-nums text-th-accent">{{ draft[key] }}%</span></span>
          <input v-model.number="draft[key]" type="range" :aria-label="t('mark.' + key)" :min="min" :max="max" class="w-full block cursor-pointer h-6" />
        </label>
      </div>
      <p class="text-xs leading-5 text-th-text-secondary">{{ t('mark.local') }}</p>
      <div class="flex items-center flex-wrap justify-end gap-2">
        <button class="mr-auto text-[13px] text-th-text-muted hover:text-th-accent" @click="draft = { ...DEFAULT_WATERMARK }">{{ t('common.reset') }}</button>
        <button v-if="removable" class="btn" :disabled="saving" @click="emit('save')">{{ t('mark.disable') }}</button>
        <button class="primary" :disabled="saving || !draft.text.trim()" @click="emit('save', normalizeWatermark(draft))">{{ t('mark.apply') }}</button>
      </div>
    </div>
  </Modal>
</template>
