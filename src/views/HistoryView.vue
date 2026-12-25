<script setup lang="ts">
import TaskList from '@/components/Gallery/TaskList.vue'
import { useI18nStore } from '@/stores/i18n'

const { t } = useI18nStore()
</script>

<template>
  <div class="page">
    <h1 class="page-title">{{ t('gallery.videoList') }}</h1>
    <TaskList />
  </div>
</template>
