<script setup lang="ts">
import { useThemeStore } from '@/stores/theme'
import { useI18nStore } from '@/stores/i18n'
import { ARTWORKS, artworkUrl } from '@/config/themes'

const theme = useThemeStore()
const { t } = useI18nStore()
</script>

<template>
  <div class="grid grid-cols-3 sm:grid-cols-5 gap-2">
    <button v-for="art in ARTWORKS" :key="art" :aria-pressed="theme.cover === art" :title="t('art.' + art)"
      class="rounded-lg p-0.5 border border-transparent aria-pressed:border-th-accent" @click="theme.cover = art">
      <img class="rounded-md aspect-video w-full object-cover" :src="artworkUrl(art)" :alt="t('art.' + art)" />
    </button>
  </div>
</template>
