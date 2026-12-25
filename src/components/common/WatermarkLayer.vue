<script setup lang="ts">
import { ref, watchEffect } from 'vue'
import type { TextWatermark } from '@/types'
import { drawWatermark, normalizeWatermark } from '@/lib/watermark'

const props = defineProps<{ mark: TextWatermark; ratio: number; interactive?: boolean }>()
const emit = defineEmits<{ move: [x: number, y: number] }>()
const canvas = ref<HTMLCanvasElement>()
let bounds: ReturnType<typeof drawWatermark> | undefined
let offsetX = 0
let offsetY = 0

watchEffect(() => {
  const el = canvas.value
  const ctx = el?.getContext('2d')
  if (!el || !ctx || !props.ratio) return
  el.width = Math.round(1440 * Math.min(1, props.ratio))
  el.height = Math.round(1440 * Math.min(1, 1 / props.ratio))
  bounds = drawWatermark(ctx, normalizeWatermark(props.mark))
})

function position(event: PointerEvent) {
  const el = canvas.value
  if (!props.interactive || !el || !bounds || !event.isPrimary) return
  const rect = el.getBoundingClientRect()
  const px = (event.clientX - rect.left) / rect.width * el.width
  const py = (event.clientY - rect.top) / rect.height * el.height
  const { x, y, textWidth, textHeight, inset } = bounds
  if (event.type === 'pointerdown') {
    el.setPointerCapture(event.pointerId)
    const hit = px >= x && px <= x + textWidth && py >= y && py <= y + textHeight
    offsetX = hit ? px - x : textWidth / 2
    offsetY = hit ? py - y : textHeight / 2
  } else if (!el.hasPointerCapture(event.pointerId)) return
  const percent = (value: number, space: number, current: number) =>
    space < 1 ? current : Math.round(100 * Math.max(0, Math.min(1, value / space)))
  emit('move', percent(px - inset - offsetX, el.width - 2 * inset - textWidth, props.mark.x),
    percent(py - inset - offsetY, el.height - 2 * inset - textHeight, props.mark.y))
}
</script>

<template>
  <canvas ref="canvas" class="absolute inset-0 w-full h-full object-contain"
    :class="interactive ? 'cursor-move touch-none' : 'pointer-events-none'" aria-hidden="true"
    @pointerdown="position" @pointermove="position" />
</template>
