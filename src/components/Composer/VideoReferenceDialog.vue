<script setup lang="ts">
import { computed, ref } from 'vue'
import Modal from '@/components/common/Modal.vue'
import { ingestUrl } from '@/lib/asset'
import { isAssetUrl } from '@/lib/blob'
import { isVideoSource, videoSourceFromInput } from '@/lib/referenceVideo'
import { useComposerStore } from '@/stores/composer'
import { useI18nStore } from '@/stores/i18n'
import type { StoredAsset } from '@/types'

const props = defineProps<{ asset?: StoredAsset }>()
const emit = defineEmits<{ close: [] }>()
const composer = useComposerStore()
const { t } = useI18nStore()
const original = isVideoSource(props.asset?.sourceUrl) ? props.asset.sourceUrl : ''
const mode = ref<'url' | 'id'>(isAssetUrl(original) ? 'id' : 'url')
const inputs = ref({ url: mode.value === 'url' ? original : '', id: mode.value === 'id' ? original : '' })
const source = computed(() => videoSourceFromInput(inputs.value[mode.value], mode.value))
const saving = ref(false)
const error = ref('')
const title = computed(() => t(props.asset ? 'asset.replaceVideo' : 'asset.addVideo'))

async function save() {
  if (saving.value) return
  if (!source.value) {
    error.value = t(mode.value === 'id' ? 'asset.invalidVideoId' : 'asset.invalidVideoUrl')
    return
  }
  if (!props.asset && !composer.canAddAsset('referenceVideo')) {
    error.value = t('validate.videosMax', { n: composer.modelMeta.limits.videos })
    return
  }
  saving.value = true
  try {
    const video = await ingestUrl(source.value, 'referenceVideo')
    if (props.asset) composer.replaceAsset(props.asset.id, video)
    else composer.addAsset(video)
    emit('close')
  } catch {
    error.value = t('toast.storageUnavailable')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Modal show :title="title" width="480px" @close="!saving && emit('close')">
    <form class="space-y-4" @submit.prevent="save">
      <div class="segments">
        <button v-for="key in (['url', 'id'] as const)" :key="key" type="button" :disabled="saving"
          :aria-pressed="mode === key" @click="mode = key; error = ''">
          {{ t(key === 'url' ? 'asset.videoUrl' : 'asset.videoId') }}
        </button>
      </div>
      <div>
        <input v-model="inputs[mode]" class="field" :aria-label="t(mode === 'url' ? 'asset.videoUrl' : 'asset.videoId')"
          :placeholder="mode === 'url' ? 'https://example.com/video.mp4' : 'asset://asset-123'"
          autocomplete="off" autocapitalize="off" spellcheck="false" autofocus :disabled="saving"
          :aria-invalid="!!error" aria-describedby="video-hint" @input="error = ''" />
        <p v-if="error" role="alert" class="mt-2 text-th-error text-[13px]">{{ error }}</p>
        <p id="video-hint" class="mt-2 text-th-text-secondary text-[13px] leading-5">{{ t(mode === 'url' ? 'asset.videoUrlHint' : 'asset.videoIdHint') }}</p>
      </div>
      <p class="text-xs text-th-text-muted leading-5">{{ t('asset.videoPrivacy') }}</p>
      <button type="submit" class="primary w-full" :disabled="saving || (!!original && source === original)">{{ title }}</button>
    </form>
  </Modal>
</template>
