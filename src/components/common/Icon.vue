<script setup lang="ts">
const paths = {
  studio: 'M3 8h18v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 8l-1-4 18-3 1 4-18 3ZM7 4l3 3m3-4 3 3m-6 6 5 2.5-5 2.5z',
  history: 'M3 4v5h5 M3.6 9A9 9 0 1 1 4 16M12 7v5l3 2',
  settings: 'M10 3h4l.6 2.5 2 .9 2.2-1.2 2 3.6-1.8 1.7v3l1.8 1.7-2 3.6-2.2-1.2-2 .9L14 21h-4l-.6-2.5-2-.9-2.2 1.2-2-3.6L5 13.5v-3L3.2 8.8l2-3.6 2.2 1.2 2-.9z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  logs: 'M6 3h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM8 8h8M8 12h8M8 16h5',
  globe: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M2 12h20M12 2c-5 5-5 15 0 20 5-5 5-15 0-20Z',
  layers: 'm2 7 10-5 10 5-10 5z M2 12l10 5 10-5M2 17l10 5 10-5',
  cube: 'm12 2 9 5v10l-9 5-9-5V7z M3 7l9 5 9-5M12 12v10M7.5 4.5l9 5',
  down: 'm6 9 6 6 6-6',
  right: 'm9 6 6 6-6 6',
  arrow: 'M5 19 19 5M6 5h13v13',
  close: 'M6 6l12 12M18 6 6 18',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  check: 'M4 12l5 5L20 6',
  expand: 'M8 4H4v4m12-4h4v4M4 16v4h4m8 0h4v-4',
  sliders: 'M3 7h3m4 0h11M3 17h11m4 0h3M10 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M18 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  sparkle: 'M10 3c.7 7 2.4 9 9 10-6.6 1-8.3 3-9 9-.8-6-2.4-8-9-9 6.6-1 8.2-3 9-10ZM19 2v6m-3-3h6',
  screen: 'M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM9 21h6m-3-3v3',
  image: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM3 17l5-5 4 4 4-6 5 6M11 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0',
  frames: 'M2 5h8v14H2zM14 5h8v14h-8z',
  swap: 'M3 8h17l-4-4M21 16H4l4 4',
  upload: 'M7 17H6a5 5 0 0 1-.7-9.95A7 7 0 0 1 18.7 8a4.5 4.5 0 0 1-.2 9H17m-5 4V10m-4 4 4-4 4 4',
  film: 'M3 4h18v16H3zM7 4v16M17 4v16M3 9h4m-4 6h4m10-6h4m-4 6h4M7 12h10',
  music: 'M9 17V5l12-2v12M9 17a3 3 0 1 1-6 0 3 3 0 1 1 6 0M21 15a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  bulb: 'M9 17c0-3-4-3.7-4-8a7 7 0 1 1 14 0c0 4.3-4 5-4 8zM10 21h4M12 17v-6l2-2m-2 2-2-2',
  trash: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  dice: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM8 8h.4m7.2 0h.4m-4 4h.4M8 16h.4m7.2 0h.4',
  alert: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 7v6m0 3v.3',
  search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0ZM16 16l5 5',
  clock: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 6v6l4 2',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
  play: 'M7 4l13 8-13 8z',
}

defineProps<{ name: keyof typeof paths; size?: number }>()
</script>

<template>
  <svg :width="size ?? 18" :height="size ?? 18" viewBox="0 0 24 24" fill="none" aria-hidden="true"
    stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" class="shrink-0">
    <path :d="paths[name]" />
  </svg>
</template>
