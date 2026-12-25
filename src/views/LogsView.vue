<script setup lang="ts">
import LogPanel from '@/components/common/LogPanel.vue'
import { useI18nStore } from '@/stores/i18n'

const { t } = useI18nStore()
</script>

<template>
  <div class="page">
    <h1 class="page-title">{{ t('nav.terminal') }}</h1>
    <LogPanel :show="true" is-view />
  </div>
</template>
