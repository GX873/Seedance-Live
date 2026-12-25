<script setup lang="ts">
import { ref } from 'vue'
import { useComposerStore } from '@/stores/composer'
import { useI18nStore } from '@/stores/i18n'
import { PROMPT_MAX, PROMPT_SUGGEST } from '@/config/options'
import Icon from '@/components/common/Icon.vue'

const composer = useComposerStore()
const { t } = useI18nStore()
const textarea = ref<HTMLTextAreaElement>()
defineExpose({ focus: () => textarea.value?.focus() })
</script>

<template>
  <label class="field-label" for="prompt">{{ t('composer.promptInput') }}</label>
  <div class="field flex flex-col flex-1 py-2.5">
    <textarea id="prompt" ref="textarea" :value="composer.prompt" :placeholder="t('composer.describeScene')" rows="3"
      class="bg-transparent w-full leading-6 min-h-[78px] flex-1 resize-none outline-none"
      @input="composer.setPrompt(($event.target as HTMLTextAreaElement).value)" />
    <div class="mt-1 flex items-center justify-end gap-3 text-xs text-th-text-muted tabular-nums">
      <button v-if="composer.prompt" :title="t('common.clear')" class="mr-auto hover:text-th-accent" @click="composer.setPrompt('')"><Icon name="trash" :size="15" /></button>
      <span :class="composer.prompt.length > PROMPT_MAX ? 'text-th-error' : composer.prompt.length > PROMPT_SUGGEST ? 'text-th-warning' : ''">
        {{ composer.prompt.length }} / {{ PROMPT_MAX }}
      </span>
    </div>
  </div>
</template>
