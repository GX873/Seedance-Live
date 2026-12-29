<script setup lang="ts">
import { computed } from 'vue'
import Icon from '@/components/common/Icon.vue'
import { isAssetUrl } from '@/lib/blob'
import { isAssetSource } from '@/lib/assetSource'
import { useI18nStore } from '@/stores/i18n'
import type { StoredAsset } from '@/types'

const props = defineProps<{ asset: StoredAsset; editable: boolean; frameLabel?: string }>()
const { t } = useI18nStore()
const icons = { image: 'image', video: 'film', audio: 'music' } as const
const label = computed(() => [
  props.editable ? t('asset.replace') : '', t(`asset.${props.asset.role}`), props.asset.name,
].filter(Boolean).join(' · '))
</script>

<template>
  <button class="absolute inset-0 grid place-items-center" :disabled="!editable" :title="label" :aria-label="label">
    <span class="absolute left-1.5 top-1 text-[10px] font-semibold">
      <span v-if="!isAssetSource(asset.sourceUrl)" class="text-th-warning">!</span>
      <span v-else class="text-th-accent">{{ isAssetUrl(asset.sourceUrl) ? 'ID' : 'URL' }}</span>
    </span>
    <Icon :name="icons[asset.kind]" :size="22" class="text-th-accent" />
    <span class="absolute bottom-0 inset-x-0 truncate bg-black/60 text-[11px] px-1 py-0.5">
      <template v-if="frameLabel">{{ frameLabel }} · </template>{{ asset.name }}
    </span>
  </button>
</template>
