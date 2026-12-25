<script setup lang="ts">
import { ref } from 'vue'
import type { TextWatermark } from '@/types'
import WatermarkLayer from '@/components/common/WatermarkLayer.vue'

defineProps<{ src: string; poster?: string | null; autoplay?: boolean; mark?: TextWatermark }>()
const video = ref<HTMLVideoElement>()
const ratio = ref(0)
function measure() {
  const el = video.value
  ratio.value = el?.videoHeight ? el.videoWidth / el.videoHeight : 0
}
</script>

<template>
  <video ref="video" :src="src" :poster="poster || undefined" :autoplay="autoplay" controls playsinline preload="metadata"
    :controlslist="mark ? 'nodownload nofullscreen' : undefined" :disablepictureinpicture="!!mark"
    class="absolute inset-0 w-full h-full object-contain" @resize="measure" @loadedmetadata="measure" @emptied="measure" />
  <WatermarkLayer v-if="mark && ratio" :mark="mark" :ratio="ratio" />
</template>
