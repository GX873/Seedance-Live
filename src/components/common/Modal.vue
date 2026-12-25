<script setup lang="ts">
import { ref, watch } from 'vue'
import { useI18nStore } from '@/stores/i18n'
import Icon from './Icon.vue'
import Toast from './Toast.vue'

const props = defineProps<{ show: boolean; title?: string; width?: string }>()
const emit = defineEmits<{ close: [] }>()
const { t } = useI18nStore()
const dialog = ref<HTMLDialogElement>()
watch(dialog, el => el?.showModal(), { flush: 'post' })
</script>

<template>
  <Teleport to="body">
    <dialog v-if="props.show" ref="dialog" :aria-label="title" :style="{ width: width || '560px' }"
      class="panel max-w-[94vw] max-h-[90dvh] text-th-text-primary m-auto"
      @cancel.prevent="emit('close')" @click.self="emit('close')">
      <div class="flex flex-col max-h-[89dvh]">
        <div class="flex justify-between items-center gap-3 border-b border-th-border pl-5 pr-3 py-3">
          <h2 class="text-base font-semibold truncate">{{ title }}</h2>
          <button class="icon-btn" :title="t('common.close')" @click="emit('close')"><Icon name="close" :size="20" /></button>
        </div>
        <div class="overflow-y-auto p-4 sm:p-6"><slot /></div>
      </div>
      <Toast />
    </dialog>
  </Teleport>
</template>

<style scoped>
dialog::backdrop { background: var(--th-overlay); backdrop-filter: blur(7px); }
dialog[open] { animation: reveal .2s ease-out; }
:global(html:has(dialog[open])) { overflow: hidden; }
</style>
