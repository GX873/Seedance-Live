<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { useComposerStore } from '@/stores/composer'
import { useTasksStore } from '@/stores/tasks'
import { useThemeStore } from '@/stores/theme'
import { useI18nStore } from '@/stores/i18n'
import { useTaskMedia, useTaskActions } from '@/composables/useTaskItem'
import { ARTWORKS, artworkUrl, type Artwork } from '@/config/themes'
import Composer from '@/components/Composer/Composer.vue'
import GlobalBackground from '@/components/common/GlobalBackground.vue'
import Modal from '@/components/common/Modal.vue'
import Icon from '@/components/common/Icon.vue'
import TaskDetail from '@/components/Gallery/TaskDetail.vue'

const composer = useComposerStore()
const tasks = useTasksStore()
const theme = useThemeStore()
const { t } = useI18nStore()
const inspiration = ref<Artwork>()
const detailId = ref<string | null>(null)
const running = computed(() => tasks.tasks.find(task => task.status === 'running' || task.status === 'queued'))
const latest = computed(() => running.value ?? tasks.tasks[0])
const result = computed(() => latest.value?.status === 'succeeded' ? latest.value : undefined)
const { videoUrl, coverUrl } = useTaskMedia(() => result.value)
const { download } = useTaskActions(() => result.value, videoUrl)
const params = computed(() => latest.value?.params ?? composer.renderParams)
const stage = ref<HTMLElement>()
const editor = ref<InstanceType<typeof Composer>>()

async function usePrompt() {
  if (!inspiration.value) return
  composer.setPrompt(t('prompt.' + inspiration.value))
  inspiration.value = undefined
  await nextTick()
  editor.value?.focusPrompt()
}

function expand() {
  if (document.fullscreenElement) void document.exitFullscreen()
  else void stage.value?.requestFullscreen()
}
const canExpand = document.fullscreenEnabled
</script>

<template>
  <div class="page workspace">
    <Composer ref="editor" />
    <div class="studio-output">
      <section class="preview panel">
        <div class="flex items-center justify-between gap-3">
          <h2 class="section-heading"><Icon name="screen" :size="20" />{{ t('wb.preview') }}</h2>
          <div class="flex items-center gap-3 text-xs text-th-text-secondary">
            <button v-if="latest" class="flex items-center gap-1 text-th-accent" @click="detailId = latest.id">
              {{ t('wb.detail') }}<Icon name="arrow" :size="14" />
            </button>
            <button v-if="videoUrl" class="icon-btn" :title="t('gallery.download')" @click="download"><Icon name="download" /></button>
            <button v-if="canExpand" class="icon-btn" :title="t('wb.expand')" @click="expand"><Icon name="expand" :size="20" /></button>
          </div>
        </div>
        <div ref="stage" class="stage">
          <video v-if="videoUrl" :src="videoUrl" :poster="coverUrl || undefined" controls playsinline preload="metadata" />
          <img v-else-if="coverUrl" :src="coverUrl" class="h-full w-full object-contain" alt="" />
          <template v-else>
            <GlobalBackground v-if="!latest" />
            <button v-if="!latest && theme.showCover" class="example" @click="inspiration = theme.cover">
              <Icon name="image" :size="15" />{{ t('wb.example') }}<Icon name="arrow" :size="13" />
            </button>
            <div v-else class="empty-state relative">
              <Icon :name="running ? 'clock' : 'film'" :size="36" />
              <p v-if="running" role="status">{{ t('wb.active') }} {{ running.progress != null ? running.progress + '%' : '…' }}</p>
              <button v-else-if="latest" class="hover:text-th-accent" @click="detailId = latest.id">
                {{ t('status.' + latest.status) }} · {{ t('wb.detail') }}
              </button>
              <span v-else>{{ t('wb.waitingForData') }}</span>
            </div>
          </template>
        </div>
        <div class="preview-info">
          <span class="mr-auto">{{ latest ? t('status.' + latest.status) : t('wb.waitingForData') }}</span>
          <span><Icon name="screen" :size="15" />{{ params.ratio === 'adaptive' ? t('param.autoRatio') : params.ratio }}</span>
          <span>{{ params.resolution }}</span>
          <span><Icon name="clock" :size="14" />{{ params.duration === -1 ? t('param.auto') : params.duration + 's' }}</span>
        </div>
      </section>
      <section>
        <div class="flex justify-between items-center gap-2 mb-4">
          <h2 class="section-heading"><Icon name="bulb" :size="21" />{{ t('wb.inspiration') }}</h2>
          <span class="text-xs text-th-text-muted">{{ t('wb.inspirationHint') }}</span>
        </div>
        <div class="art-grid">
          <button v-for="art in ARTWORKS.filter(a => a !== theme.cover)" :key="art" @click="inspiration = art">
            <img :src="artworkUrl(art)" alt="" />
            <span>{{ t('art.' + art) }}<Icon name="arrow" :size="16" /></span>
          </button>
        </div>
      </section>
    </div>
    <Modal :show="!!inspiration" :title="t('art.' + inspiration)" width="570px" @close="inspiration = undefined">
      <div v-if="inspiration" class="space-y-5">
        <img :src="artworkUrl(inspiration)" class="w-full rounded-xl" alt="" />
        <p class="text-th-text-secondary leading-7">{{ t('prompt.' + inspiration) }}</p>
        <button class="primary w-full" @click="usePrompt"><Icon name="sparkle" />{{ t(composer.prompt ? 'common.replace' : 'common.use') }}</button>
      </div>
    </Modal>
    <TaskDetail v-if="detailId" :show="true" :task-id="detailId" @close="detailId = null" @select="detailId = $event" />
  </div>
</template>

<style scoped>
.workspace { display: grid; grid-template-columns: clamp(395px, 31vw, 466px) minmax(0, 1fr); gap: clamp(20px, 2vw, 34px); }
.studio-output { display: flex; flex-direction: column; gap: clamp(24px, 3vh, 36px); min-width: 0; }
.preview { padding: 15px 21px 17px; }
.stage { position: relative; display: grid; place-items: center; aspect-ratio: 16/9; margin-block: 14px 16px; border-radius: 12px; overflow: hidden; background: #09090b; }
.stage:fullscreen { margin: 0; border-radius: 0; }
.stage:fullscreen img { object-fit: contain; }
.stage video { position: absolute; width: 100%; height: 100%; }
.example { position: absolute; bottom: 16px; left: 16px; display: flex; align-items: center; gap: 7px; font-size: 12px; padding: 6px 11px; border-radius: 8px; background: #14131199; backdrop-filter: blur(8px); border: 1px solid #ffffff25; }
.example:hover { color: var(--th-accent); }
.preview-info, .preview-info span { display: flex; align-items: center; gap: 6px; }
.preview-info { color: var(--th-text-secondary); font-size: 13px; gap: 16px; flex-wrap: wrap; }
.preview-info span:first-child { color: var(--th-text-muted); }
.art-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: clamp(10px, 1.1vw, 18px); }
.art-grid button { aspect-ratio: 1.63; position: relative; overflow: hidden; border-radius: 13px; isolation: isolate; }
.art-grid img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; transition: transform .55s; }
.art-grid span { position: absolute; inset: 0; display: flex; align-items: end; justify-content: space-between; padding: 13px 15px; background: linear-gradient(transparent 40%, #030303df); box-shadow: inset 0 0 0 1px #ffffff17; border-radius: inherit; }
.art-grid svg { opacity: .8; margin-bottom: 3px; }
.art-grid button:hover img { transform: scale(1.07); }
.art-grid button:hover span { color: var(--th-accent); }
@media (min-width: 961px) and (max-width: 1250px) {
  .art-grid { grid-template-columns: 1fr 1fr; }
  .art-grid button { aspect-ratio: 2.35; }
}
@media (min-width: 961px) and (max-height: 920px) {
  .workspace { align-items: start; padding-block: 20px; }
}
@media (min-width: 961px) and (max-height: 800px) {
  .workspace { padding-block: 12px; }
  .preview { padding-block: 10px 12px; }
  .stage { margin-block: 8px 10px; }
  .studio-output { gap: 14px; }
  .art-grid button { aspect-ratio: 2; }
}
@media(max-width: 960px) {
  .workspace { grid-template-columns: minmax(0, 1fr); max-width: 720px; }
  .preview { padding: 10px 14px 14px; }
  .stage { margin: 10px 0; border-radius: 9px; }
  .example { font-size: 11px; bottom: 9px; left: 9px; padding: 5px 8px; }
  .preview-info { font-size: 12px; gap: 10px; }
}
@media(max-width: 640px) {
  .preview-info span:first-child { width: 100%; }
  .art-grid { grid-template-columns: 1fr 1fr; }
  .art-grid span { font-size: 13px; padding: 10px; }
}
</style>
