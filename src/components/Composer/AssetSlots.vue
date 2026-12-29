<script setup lang="ts">
import { computed, ref, watch, onMounted, onBeforeUnmount } from 'vue'
import { useComposerStore } from '@/stores/composer'
import { useSettingsStore } from '@/stores/settings'
import { useToastStore } from '@/stores/toast'
import { useI18nStore } from '@/stores/i18n'
import { ingestFile, fileMatchesRole } from '@/lib/asset'
import { getBlob } from '@/db/repos'
import { arrayBufferToBlob, isAssetUrl } from '@/lib/blob'
import { requiresArkReference, type SourceMode } from '@/lib/assetSource'
import AssetReferenceCard from './AssetReferenceCard.vue'
import AssetReferenceDialog from './AssetReferenceDialog.vue'
import type { AssetRole, StoredAsset } from '@/types'

import Icon from '@/components/common/Icon.vue'
import Modal from '@/components/common/Modal.vue'

const composer = useComposerStore()
const settings = useSettingsStore()
const limits = computed(() => composer.modelMeta.limits)
const toast = useToastStore()
const { t } = useI18nStore()

const props = defineProps<{
  mode: 'REF_MODE' | 'KEYFRAME_MODE'
}>()

const fileInputs = ref<Record<string, HTMLInputElement | null>>({})

function assetsOf(role: AssetRole): StoredAsset[] {
  return composer.assets.filter((a) => a.role === role)
}

// 跟随 assets 顺序（不按类型分组），使网格顺序 = payload 顺序，拖拽排序所见即所发
const refAssets = computed(() =>
  composer.assets.filter(
    (a) => a.role === 'referenceImage' || a.role === 'referenceVideo' || a.role === 'referenceAudio',
  ),
)

const official = computed(() => settings.activeProfile.kind === 'seedance')
type FrameRole = 'firstFrame' | 'lastFrame'
const dialog = ref<{ mode: SourceMode; frame?: FrameRole; asset?: StoredAsset }>()
const sources = [
  { mode: 'local', icon: 'upload', label: 'asset.local', short: 'asset.file' },
  { mode: 'url', icon: 'globe', label: 'asset.url', short: 'asset.link' },
  { mode: 'id', icon: 'cube', label: 'asset.id', short: 'ID' },
] as const

function addFrom(mode: 'local' | SourceMode, frame?: FrameRole) {
  if (mode === 'local') fileInputs.value[frame ?? 'refPool']?.click()
  else dialog.value = { mode, frame }
}

function isReference(asset: StoredAsset) {
  return official.value ? requiresArkReference(asset) : asset.sourceUrl !== undefined
}

function replaceReference(asset: StoredAsset) {
  dialog.value = { asset, mode: isAssetUrl(asset.sourceUrl ?? '') ? 'id' : 'url' }
}

async function addLocalFile(file: File, role: AssetRole) {
  const showLimit = () => toast.show(t('toast.assetRoleMax', { role: t(`asset.${role}`) }), 'error')
  if (!composer.canAddAsset(role)) return showLimit()
  try {
    const asset = await ingestFile(file, role, settings.activeProfile.kind)
    if (!composer.addAsset(asset)) showLimit()
  } catch (err) {
    toast.show(t('toast.assetFailedDetailed', { name: file.name, msg: err instanceof Error ? err.message : String(err) }), 'error')
  }
}

async function handleFiles(role: AssetRole, files: FileList | null, autoRole: boolean = false) {
  if (!files || !files.length) return

  let skippedVideo = false
  for (const file of Array.from(files)) {
    let targetRole = role
    if (autoRole) {
      if (file.type.startsWith('video/')) targetRole = 'referenceVideo'
      else if (file.type.startsWith('audio/')) targetRole = 'referenceAudio'
      else targetRole = 'referenceImage'
    }

    if (official.value && autoRole && (targetRole === 'referenceVideo' || /\.(mp4|mov)$/i.test(file.name))) {
      skippedVideo = true
      continue
    }
    if (!fileMatchesRole(file, targetRole)) {
      toast.show(t('toast.assetTypeMismatch', { name: file.name }), 'error')
      continue
    }

    await addLocalFile(file, targetRole)
  }

  if (skippedVideo) toast.show(t('asset.localVideo'), 'info', 6000)
  const input = fileInputs.value[autoRole ? 'refPool' : role]
  if (input) input.value = ''
}

async function swapKeyframes() {
  try {
    await composer.swapKeyframes()
  } catch {
    toast.show(t('toast.storageUnavailable'), 'error')
  }
}

// ===== 拖拽 / 粘贴上传 =====
// 各投放区高亮态
const isDragOver = ref<Record<string, boolean>>({})

// 参考图缩略图拖拽排序：draggingId 非空表示正在拖内部素材（排序），否则为外部文件拖入（上传）
const draggingId = ref<string | null>(null)
const dropTargetId = ref<string | null>(null)

function onAssetDragStart(a: StoredAsset, e: DragEvent) {
  draggingId.value = a.id
  if (e.dataTransfer) {
    e.dataTransfer.effectAllowed = 'move'
    // Firefox 需 setData 才能触发后续 dragover/drop
    e.dataTransfer.setData('text/plain', a.id)
  }
}
function onAssetDragEnd() {
  draggingId.value = null
  dropTargetId.value = null
}
function onAssetDragOver(a: StoredAsset, e: DragEvent) {
  // 仅内部拖拽时启用排序投放；外部文件交给框级 onDragOver
  if (!draggingId.value) return
  e.preventDefault()
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
  dropTargetId.value = a.id
}
function onAssetDragLeave(a: StoredAsset, e: DragEvent) {
  if (dropTargetId.value !== a.id) return
  // 仅当真正离开该缩略图（而非进入其子元素）时清除，避免子元素间闪烁
  const related = e.relatedTarget as Node | null
  const current = e.currentTarget as Element | null
  if (!related || !current || !current.contains(related)) dropTargetId.value = null
}
function onAssetDrop(a: StoredAsset, e: DragEvent) {
  // 外部文件落到缩略图上：不拦截，冒泡到框级 onDrop 入库
  if (!draggingId.value) return
  e.preventDefault()
  e.stopPropagation()
  if (draggingId.value !== a.id) composer.swapAssets(draggingId.value, a.id)
  draggingId.value = null
  dropTargetId.value = null
}

// 拖入文件（支持拖到参考图框或首尾帧框）
function onDrop(role: AssetRole, e: DragEvent, autoRole = false) {
  e.preventDefault()
  isDragOver.value[role] = false
  // 内部拖拽落到空白处：不做排序
  if (draggingId.value) {
    draggingId.value = null
    dropTargetId.value = null
    return
  }
  const files = e.dataTransfer?.files
  if (files && files.length) handleFiles(role, files, autoRole)
}

function onDragOver(role: AssetRole, e: DragEvent) {
  e.preventDefault()
  if (e.dataTransfer) e.dataTransfer.dropEffect = draggingId.value ? 'move' : 'copy'
  // 仅外部文件高亮整框；内部排序时由缩略图自身指示落点
  if (!draggingId.value) isDragOver.value[role] = true
}

function onDragLeave(role: AssetRole, e: DragEvent) {
  // 仅当离开该元素本身（而非进入子元素）时清除高亮
  if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node | null)) isDragOver.value[role] = false
}

// 全局粘贴：页面任意处粘贴文件都能入当前模式的输入框
function isTextTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false
  const tag = el.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || el.isContentEditable
}

// 首尾帧模式：按“先首帧后尾帧”顺序填空位（已有则跳过该栏）
async function fillKeyframesInOrder(files: FileList) {
  for (const file of Array.from(files)) {
    if (!fileMatchesRole(file, 'firstFrame')) {
      toast.show(t('toast.keyframeNotImage', { name: file.name }), 'error')
      continue
    }
    let targetRole: AssetRole | null = null
    if (assetsOf('firstFrame').length === 0) targetRole = 'firstFrame'
    else if (assetsOf('lastFrame').length === 0) targetRole = 'lastFrame'
    else break // 首尾帧都已填，停止
    await addLocalFile(file, targetRole)
  }
}

function onDocPaste(e: ClipboardEvent) {
  // 焦点在文本输入框时，让文本正常粘贴，不拦截
  if (dialog.value || isTextTarget(e.target)) return
  const files = e.clipboardData?.files
  if (!files || !files.length) return
  e.preventDefault()
  if (props.mode === 'KEYFRAME_MODE') {
    fillKeyframesInOrder(files)
  } else {
    // 参考图模式：自动判定图/视/音
    handleFiles('referenceImage', files, true)
  }
}

onMounted(() => document.addEventListener('paste', onDocPaste))
onBeforeUnmount(() => document.removeEventListener('paste', onDocPaste))

// ===== 素材预览 URL 解析 =====
// 远程素材只作为引用展示，不为缩略图或草稿恢复请求签名链接。
const previewUrls = ref<Record<string, string>>({})

async function resolveAssetUrl(asset: StoredAsset): Promise<string | null> {
  if (!asset.blobId) return null
  const stored = await getBlob(asset.blobId)
  if (!stored) return null
  const blob = arrayBufferToBlob(stored.buffer, stored.mime)
  return URL.createObjectURL(blob)
}

const previewableAssets = computed(() => composer.assets.filter(a => !isReference(a)))

watch(
  previewableAssets,
  async (list, _, onCleanup) => {
    let stale = false
    onCleanup(() => { stale = true })
    // 释放不再需要的 objectURL
    const validIds = new Set(list.map((a) => a.id))
    for (const [id, url] of Object.entries(previewUrls.value)) {
      if (!validIds.has(id)) {
        if (url.startsWith('blob:')) URL.revokeObjectURL(url)
        delete previewUrls.value[id]
      }
    }
    // 解析新增的
    for (const a of list) {
      if (!previewUrls.value[a.id]) {
        const url = await resolveAssetUrl(a)
        if (stale) {
          if (url?.startsWith('blob:')) URL.revokeObjectURL(url)
          return
        }
        if (url) previewUrls.value[a.id] = url
      }
    }
  },
  { immediate: true, deep: true },
)

// ===== 放大预览 Lightbox =====
const lightboxAsset = ref<StoredAsset | null>(null)
const lightboxUrl = computed(() => (lightboxAsset.value ? previewUrls.value[lightboxAsset.value.id] : ''))
function openLightbox(a: StoredAsset) {
  if (!previewUrls.value[a.id]) return
  lightboxAsset.value = a
}
function closeLightbox() {
  lightboxAsset.value = null
}

onBeforeUnmount(() => {
  for (const url of Object.values(previewUrls.value)) {
    if (url.startsWith('blob:')) URL.revokeObjectURL(url)
  }
})

function dropFiles(event: DragEvent) {
  const files = event.dataTransfer?.files
  if (!files?.length) return
  event.preventDefault()
  if (props.mode === 'KEYFRAME_MODE') void fillKeyframesInOrder(files)
  else void handleFiles('referenceImage', files, true)
}
defineExpose({ dropFiles })

const frames = (['firstFrame', 'lastFrame'] as const).map(role => ({ role, label: `asset.${role}` }))
</script>

<template>
  <div v-if="mode === 'REF_MODE'" class="dropzone" :class="{ over: isDragOver.referenceImage }"
    @dragover="onDragOver('referenceImage', $event)" @dragleave="onDragLeave('referenceImage', $event)"
    @drop="onDrop('referenceImage', $event, true)">
    <input :ref="el => fileInputs.refPool = el as HTMLInputElement | null" type="file" multiple class="hidden"
      :accept="official ? 'image/*,audio/mpeg,audio/wav,.mp3,.wav' : 'image/*,video/mp4,video/quicktime,audio/mpeg,audio/wav,.mp3,.wav'"
      @change="handleFiles('referenceImage', ($event.target as HTMLInputElement).files, true)" />
    <button v-if="!official && !refAssets.length" class="upload flex flex-col items-center justify-center w-full gap-1.5 py-2"
      :title="t('asset.importHint') + ' · ' + t('asset.paste')" @click="fileInputs.refPool?.click()">
      <Icon name="upload" :size="27" class="text-th-accent mb-1" />
      <span class="text-[13px]">{{ t('asset.addReference') }}</span>
      <span class="text-xs text-th-text-muted">{{ t('asset.referenceLimits', { ...limits }) }}</span>
    </button>
    <div v-if="refAssets.length" class="asset-grid">
      <div v-for="a in refAssets" :key="a.id" draggable="true" class="thumb"
        :class="{ 'opacity-40': draggingId === a.id, 'ring-2 ring-th-accent': dropTargetId === a.id }"
        @dragstart="onAssetDragStart(a, $event)" @dragend="onAssetDragEnd" @dragover="onAssetDragOver(a, $event)"
        @dragleave="onAssetDragLeave(a, $event)" @drop="onAssetDrop(a, $event)">
        <AssetReferenceCard v-if="isReference(a)" :asset="a" :editable="official" @click="replaceReference(a)" />
        <button v-else class="absolute inset-0 grid place-items-center" :title="a.name" @click="openLightbox(a)">
          <img v-if="a.kind === 'image'" :src="previewUrls[a.id]" :alt="a.name" draggable="false" />
          <template v-else-if="a.kind === 'video'">
            <video :src="previewUrls[a.id]" muted playsinline draggable="false" />
            <Icon name="play" class="absolute" />
          </template>
          <Icon v-else name="music" :size="23" class="text-th-accent" />
          <span class="absolute bottom-0 inset-x-0 truncate bg-black/60 text-[11px] px-1 py-0.5">{{ a.name }}</span>
        </button>
        <button class="remove" :title="t('common.remove')" @click="composer.removeAsset(a.id)"><Icon name="close" :size="14" /></button>
      </div>
      <button v-if="!official" class="thumb flex items-center justify-center text-th-accent" :title="t('asset.add')" @click="fileInputs.refPool?.click()"><Icon name="plus" /></button>
    </div>
    <div v-if="official" class="sources" :class="{ compact: refAssets.length }">
      <button v-for="item in sources" :key="item.mode" :aria-label="t(item.label)" @click="addFrom(item.mode)"
        :title="(item.mode === 'local' ? t('asset.localMedia') + ' · ' + t('asset.paste') : t('asset.allMedia')) + '\n' + t('asset.referenceLimits', { ...limits })">
        <Icon :name="item.icon" :size="20" />
        <span>{{ t(item.label) }}</span>
        <small v-if="!refAssets.length">{{ t(item.mode === 'local' ? 'asset.localMedia' : 'asset.allMedia') }}</small>
      </button>
    </div>
  </div>
  <div v-else class="flex items-center gap-2">
    <template v-for="({ role, label }, index) in frames" :key="role">
      <button v-if="index" class="icon-btn" :title="t('asset.swap')" @click="swapKeyframes"><Icon name="swap" /></button>
      <div class="dropzone relative flex-1" :class="{ over: isDragOver[role] }"
        @dragover="onDragOver(role, $event)" @dragleave="onDragLeave(role, $event)" @drop="onDrop(role, $event)">
        <input :ref="el => fileInputs[role] = el as HTMLInputElement | null" type="file" class="hidden" accept="image/*"
          @change="handleFiles(role, ($event.target as HTMLInputElement).files)" />
        <div v-if="official && !assetsOf(role).length" class="frame-sources" role="group" :aria-label="t(label)">
          <span>{{ t(label) }}</span>
          <button v-for="item in sources" :key="item.mode" :title="t(item.label)" :aria-label="t(label) + ' · ' + t(item.label)"
            @click="addFrom(item.mode, role)">
            <Icon :name="item.icon" :size="17" />{{ item.mode === 'id' ? 'ID' : t(item.short) }}
          </button>
        </div>
        <button v-else-if="!assetsOf(role).length" class="absolute inset-0 flex flex-col justify-center items-center gap-2 text-[13px]"
          @click="fileInputs[role]?.click()"><Icon name="plus" class="text-th-accent" />{{ t(label) }}</button>
        <div v-for="a in assetsOf(role)" :key="a.id" class="absolute inset-0 thumb">
          <AssetReferenceCard v-if="isReference(a)" :asset="a" :frame-label="t(label)" :editable="official" @click="replaceReference(a)" />
          <button v-else class="absolute inset-0" @click="openLightbox(a)">
            <img :src="previewUrls[a.id]" :alt="a.name" />
            <span class="absolute bottom-1 left-1 text-xs px-2 py-1 rounded bg-black/60">{{ t(label) }}</span>
          </button>
          <button class="remove" :title="t('common.remove')" @click="composer.removeAsset(a.id)"><Icon name="close" :size="14" /></button>
        </div>
      </div>
    </template>
  </div>
  <AssetReferenceDialog v-if="official && dialog" v-bind="dialog" @close="dialog = undefined" />
  <Modal :show="!!lightboxAsset" :title="lightboxAsset?.name" width="900px" @close="closeLightbox">
    <img v-if="lightboxAsset?.kind === 'image'" :src="lightboxUrl" :alt="lightboxAsset.name" class="max-h-[72dvh] mx-auto" />
    <video v-else-if="lightboxAsset?.kind === 'video'" :src="lightboxUrl" class="w-full max-h-[72dvh]" controls autoplay playsinline />
    <audio v-else-if="lightboxAsset" :src="lightboxUrl" class="w-full" controls autoplay />
  </Modal>
</template>

<style scoped>
.dropzone { border: 1px dashed #514d45; border-radius: 12px; background: #1e1d1c; transition: border-color .2s, background-color .2s; }
.dropzone.relative, .upload { min-height: var(--upload-height, 112px); }
.dropzone:hover, .dropzone.over { border-color: var(--gold-border); background: var(--gold-tint); }
.sources, .frame-sources { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); padding: 5px; min-height: var(--upload-height, 112px); }
.sources button, .frame-sources button { display: flex; align-items: center; justify-content: center; flex-direction: column; gap: 4px; border-radius: 8px; font-size: 13px; }
.sources button:hover, .frame-sources button:hover { background: var(--gold-tint); }
.sources button + button { box-shadow: -1px 0 var(--th-border); }
.sources svg, .frame-sources svg { color: var(--th-accent); }
.sources small { font-size: 11px; color: var(--th-text-muted); }
.sources.compact { min-height: 48px; border-top: 1px solid var(--th-border); }
.sources.compact button { flex-direction: row; gap: 6px; }
.frame-sources { align-content: center; padding: 3px; text-align: center; font-size: 13px; }
.frame-sources span { grid-column: 1 / -1; margin: 3px 0; }
.frame-sources button { min-height: 46px; font-size: 11px; color: var(--th-text-secondary); }
.asset-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(76px, 1fr)); gap: 8px; padding: 9px; max-height: 35dvh; overflow-y: auto; }
.thumb { border-radius: 9px; background: #29292b; overflow: hidden; }
.asset-grid .thumb { position: relative; aspect-ratio: 1; }
.thumb img, .thumb video { position: absolute; inset: 0; height: 100%; width: 100%; object-fit: cover; }
.remove { position: absolute; top: 4px; right: 4px; background: #000a; padding: 5px; border-radius: 50%; }
.remove:hover { background: #912f2f; }
@media (min-width: 961px) {
  .dropzone:has(.sources.compact) { display: grid; grid-template-columns: minmax(0, 1fr) 114px; align-items: center; }
  .dropzone:has(.sources.compact) .asset-grid { grid-template-columns: repeat(auto-fill, minmax(64px, 1fr)); gap: 6px; padding: 7px; }
  .sources.compact { grid-template-columns: 1fr; border-top: 0; border-left: 1px solid var(--th-border); padding: 4px; }
  .sources.compact button { min-height: 30px; gap: 6px; font-size: 12px; }
  .sources.compact button + button { box-shadow: 0 -1px var(--th-border); }
  .sources.compact svg { width: 16px; }
}
@media (min-width: 961px) and (max-height: 800px) {
  .sources { min-height: 62px; }
  .sources:not(.compact) small { display: none; }
  .sources.compact button { min-height: 26px; }
  .upload { display: grid; grid-template-columns: auto auto; gap: 2px 14px; min-height: 62px; text-align: left; }
  .upload svg { grid-row: span 2; margin: 0; }
}
@media (max-width: 420px) {
  .asset-grid { grid-template-columns: repeat(auto-fill, minmax(68px, 1fr)); gap: 6px; padding: 7px; }
  .sources.compact button { flex-direction: column; gap: 3px; font-size: 12px; }
  .sources small { font-size: 10px; }
}
</style>
