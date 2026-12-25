<script setup lang="ts">
defineProps<{ label: string; hint?: string; modelValue: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()
</script>

<template>
  <button class="flex gap-5 items-center text-left w-full justify-between min-h-11" role="switch" :aria-checked="modelValue"
    @click="emit('update:modelValue', !modelValue)">
    <span>{{ label }}<span v-if="hint" class="block text-xs text-th-text-muted mt-1 leading-relaxed">{{ hint }}</span></span>
    <span class="switch"></span>
  </button>
</template>
