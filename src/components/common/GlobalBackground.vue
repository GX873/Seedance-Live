<script setup lang="ts">
import { useThemeStore } from '@/stores/theme'
import { artworkUrl } from '@/config/themes'

const theme = useThemeStore()
</script>

<template>
  <img v-if="theme.showCover" :src="artworkUrl(theme.cover)" class="absolute inset-0 h-full w-full object-cover" fetchpriority="high" alt="" />
</template>
