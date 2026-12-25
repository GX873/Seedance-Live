<script setup lang="ts">
import { useToastStore } from '@/stores/toast'
import Icon from './Icon.vue'
const toast = useToastStore()
</script>

<template>
  <div role="status" class="toast-stack fixed inset-x-4 top-6 z-50 flex flex-col items-center gap-2 pointer-events-none">
    <button v-for="item in toast.items" :key="item.id" class="panel flex items-center gap-3 py-3 px-4 w-fit max-w-full sm:max-w-lg text-left pointer-events-auto"
      @click="toast.dismiss(item.id)">
      <Icon :name="item.type === 'success' ? 'check' : 'alert'"
        :class="item.type === 'success' ? 'text-th-success' : item.type === 'error' ? 'text-th-error' : 'text-th-accent'" />
      <span class="min-w-0">{{ item.message }}</span><Icon name="close" :size="15" class="text-th-text-muted" />
    </button>
  </div>
</template>
