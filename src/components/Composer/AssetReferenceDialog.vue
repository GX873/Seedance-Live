<script setup lang="ts">
import { computed, ref } from 'vue'
import Modal from '@/components/common/Modal.vue'
import { ingestUrl, roleKind } from '@/lib/asset'
import { assetSourceFromInput, isAssetSource, type SourceMode } from '@/lib/assetSource'
import { useComposerStore } from '@/stores/composer'
import { useI18nStore } from '@/stores/i18n'
import type { AssetRole, StoredAsset } from '@/types'

const props = defineProps<{ mode: SourceMode; frame?: 'firstFrame' | 'lastFrame'; asset?: StoredAsset }>()
const emit = defineEmits<{ close: [] }>()
const composer = useComposerStore()
const { t } = useI18nStore()
const roles = ['referenceImage', 'referenceVideo', 'referenceAudio'] as const
const examples = { image: 'image.png', video: 'video.mp4', audio: 'audio.wav' }
const fixedRole = props.asset?.role ?? props.frame
const role = ref<AssetRole>(fixedRole ?? roles.find(r => composer.canAddAsset(r)) ?? 'referenceImage')
const kind = computed(() => roleKind(role.value))
const choices = computed(() => roles.map(key => ({ key, ...composer.assetQuota(key) })))
const full = computed(() => !props.asset && !composer.canAddAsset(role.value))
const original = isAssetSource(props.asset?.sourceUrl) ? props.asset.sourceUrl : ''
const mode = ref(props.mode)
const inputs = ref({ url: mode.value === 'url' ? original : '', id: mode.value === 'id' ? original : '' })
const source = computed(() => assetSourceFromInput(inputs.value[mode.value], mode.value))
const saving = ref(false)
const error = ref('')
const action = computed(() => t(props.asset ? 'asset.replace' : 'asset.add'))
const title = computed(() => fixedRole ? `${action.value} · ${t(`asset.${fixedRole}`)}` : t('asset.addRemote'))

async function save() {
  if (saving.value || full.value || source.value === original) return
  if (!source.value) {
    error.value = t(mode.value === 'id' ? 'asset.invalidId' : 'asset.invalidUrl')
    return
  }
  saving.value = true
  try {
    const asset = await ingestUrl(source.value, role.value)
    if (props.asset) composer.replaceAsset(props.asset.id, asset)
    else if (!composer.addAsset(asset)) return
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
      <div v-if="!fixedRole" class="segments" role="group" :aria-label="t('asset.type')">
        <button v-for="{ key, count, max } in choices" :key="key" type="button" :disabled="saving || count >= max"
          :aria-pressed="role === key" class="flex-col !gap-0.5 sm:flex-row sm:!gap-2" @click="role = key; error = ''">
          {{ t(`asset.${key}`) }}<small class="tabular-nums opacity-80">{{ count }}/{{ max }}</small>
        </button>
      </div>
      <div class="segments">
        <button v-for="key in (['url', 'id'] as const)" :key="key" type="button" :disabled="saving"
          :aria-pressed="mode === key" @click="mode = key; error = ''">
          {{ t(key === 'url' ? 'asset.url' : 'asset.id') }}
        </button>
      </div>
      <div>
        <input v-model="inputs[mode]" class="field" :aria-label="t(mode === 'url' ? 'asset.url' : 'asset.id')"
          :placeholder="mode === 'url' ? `https://example.com/${examples[kind]}` : 'asset://asset-123'"
          autocomplete="off" autocapitalize="off" spellcheck="false" autofocus :disabled="saving"
          :aria-invalid="!!error" aria-describedby="source-hint" @input="error = ''" />
        <p v-if="full || error" role="alert" class="mt-2 text-th-error text-[13px]">
          {{ full ? t('toast.assetRoleMax', { role: t(`asset.${role}`) }) : error }}
        </p>
        <p id="source-hint" class="mt-2 text-th-text-secondary text-[13px] leading-5">
          {{ mode === 'url' ? t('asset.urlHint', { format: t(`asset.format.${kind}`) }) : t('asset.idHint') }}
        </p>
      </div>
      <p class="text-xs text-th-text-muted leading-5">{{ t('asset.referencePrivacy') }}</p>
      <button type="submit" class="primary w-full" :disabled="saving || full || source === original">{{ action }}</button>
    </form>
  </Modal>
</template>
