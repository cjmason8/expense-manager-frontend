<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { useRouter } from 'vue-router'
import { layoutConfig } from '@layouts'
import { useLayoutConfigStore } from '@layouts/stores/config'
import { usePhotosStore } from '@/stores/photosStore'

const router = useRouter()
const route = useRoute()
const configStore = useLayoutConfigStore()
const photosStore = usePhotosStore()

const {
  isUploading,
  uploadProgress,
  uploadFileCount,
  uploadStatus,
  activeJob,
  hasActiveServerJob,
} = storeToRefs(photosStore)

const isMini = configStore.isVerticalNavMini()

/** Hide on the upload page itself so it only nudges you when you've left. */
const showInNav = computed(() =>
  (isUploading.value || uploadStatus.value === 'interrupted' || hasActiveServerJob.value)
  && Boolean(uploadProgress.value)
  && route.name !== 'photos-upload',
)

const statusLabel = computed(() => {
  if (uploadStatus.value === 'interrupted' || (!isUploading.value && hasActiveServerJob.value))
    return 'Paused'

  const progress = uploadProgress.value
  if (!progress)
    return 'In progress'

  if (progress.phase === 'processing')
    return 'Processing'

  return 'In progress'
})

const percentLabel = computed(() => {
  const progress = uploadProgress.value
  if (!progress)
    return ''

  return `${progress.percent}%`
})

const title = computed(() => {
  const progress = uploadProgress.value
  const job = activeJob.value
  if (!progress)
    return 'Photo upload in progress'

  const counts = job
    ? ` · ${job.uploadedCount}/${job.totalCount}`
    : (uploadFileCount.value ? ` · ${uploadFileCount.value} files` : '')

  return `${statusLabel.value} ${progress.percent}%${counts}`
})

function openUploadPage() {
  router.push({ name: 'photos-upload' })
}

function onVisibilityChange() {
  if (document.visibilityState === 'visible')
    photosStore.refreshActiveJob().catch(() => {})
}

onMounted(() => {
  photosStore.refreshActiveJob().catch(() => {})
  document.addEventListener('visibilitychange', onVisibilityChange)
})

onUnmounted(() => {
  document.removeEventListener('visibilitychange', onVisibilityChange)
})
</script>

<template>
  <div
    v-if="showInNav"
    class="photo-upload-nav-section"
    :class="{ 'photo-upload-nav-section--mini': isMini }"
  >
    <div class="nav-section-title">
      <div class="title-wrapper">
        <Component
          :is="isMini ? layoutConfig.app.iconRenderer : 'span'"
          :class="isMini ? 'placeholder-icon' : 'title-text'"
          v-bind="isMini ? layoutConfig.icons.sectionTitlePlaceholder : undefined"
        >
          {{ isMini ? null : 'Upload' }}
        </Component>
      </div>
    </div>

    <button
      type="button"
      class="photo-upload-nav-item"
      :title="title"
      @click="openUploadPage"
    >
      <span class="photo-upload-nav-item__row">
        <VIcon
          icon="ri-upload-2-line"
          size="20"
          class="photo-upload-nav-item__icon"
        />
        <span
          v-show="!isMini"
          class="photo-upload-nav-item__text"
        >{{ statusLabel }}</span>
        <span
          v-show="!isMini"
          class="photo-upload-nav-item__percent"
        >{{ percentLabel }}</span>
      </span>
      <VProgressLinear
        :model-value="uploadProgress.percent"
        color="primary"
        height="4"
        rounded
        class="photo-upload-nav-item__bar"
      />
    </button>
  </div>
</template>

<style scoped>
.photo-upload-nav-section {
  flex: 0 0 auto;
  margin-block-start: auto;
  padding-block-end: 0.75rem;
}

.photo-upload-nav-item {
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
  width: 100%;
  margin: 0;
  padding-block: 0.35rem;
  padding-inline: 1.25rem;
  border: 0;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
}

.photo-upload-nav-section--mini .photo-upload-nav-item {
  padding-inline: 0.85rem;
  align-items: center;
}

.photo-upload-nav-item__row {
  display: flex;
  align-items: center;
  gap: 0.65rem;
  min-width: 0;
  width: 100%;
}

.photo-upload-nav-section--mini .photo-upload-nav-item__row {
  justify-content: center;
}

.photo-upload-nav-item__icon {
  flex: 0 0 auto;
  opacity: 0.8;
}

.photo-upload-nav-item__text {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 0.9375rem;
  line-height: 1.375rem;
}

.photo-upload-nav-item__percent {
  flex: 0 0 auto;
  font-size: 0.75rem;
  line-height: 1;
  opacity: 0.7;
}

.photo-upload-nav-item__bar {
  width: 100%;
}
</style>
