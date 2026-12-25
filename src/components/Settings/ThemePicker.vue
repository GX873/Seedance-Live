<script setup lang="ts">
import { useThemeStore } from '@/stores/theme'
import { useI18nStore } from '@/stores/i18n'
import ArtworkPicker from './SealSetPicker.vue'
import ToggleRow from './ToggleRow.vue'

const theme = useThemeStore()
const { t } = useI18nStore()
</script>

<template>
  <div class="space-y-5 border-b border-th-border pb-6">
    <h3 class="font-medium text-base">{{ t('theme.sectionTitle') }}</h3>
    <ToggleRow v-model="theme.showCover" :label="t('theme.showCover')" :hint="t('theme.coverHint')" />
    <ArtworkPicker v-if="theme.showCover" />
    <ToggleRow v-model="theme.transition" :label="t('theme.transition')" :hint="t('theme.transitionHint')" />
  </div>
</template>
