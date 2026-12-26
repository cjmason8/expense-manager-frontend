<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { usePhotosStore } from '@/stores/photosStore'

const props = withDefaults(defineProps<{
  photoId: string | number
  alt?: string
  title?: string

  /** Show a play badge over the frame (video thumbs). */
  showPlayBadge?: boolean
}>(), {
  showPlayBadge: false,
})

const photosStore = usePhotosStore()
const src = ref('')
const failed = ref(false)
let objectUrl = ''

async function load() {
  clear()
  failed.value = false
  if (props.photoId == null || props.photoId === '')
    return

  try {
    objectUrl = await photosStore.getThumbnailObjectUrl(props.photoId)
    src.value = objectUrl
  }
  catch (error) {
    console.error('Failed to load photo thumbnail:', error)
    failed.value = true
  }
}

function clear() {
  // Store owns cached thumbnail object URLs — do not revoke here.
  objectUrl = ''
  src.value = ''
}

watch(() => [props.photoId, photosStore.mediaVersion(props.photoId)], () => {
  load()
}, { immediate: true })

onBeforeUnmount(() => {
  clear()
})
</script>

<template>
  <div class="photo-thumb__frame">
    <VImg
      v-if="src"
      :src="src"
      :alt="alt"
      :title="title"
      aspect-ratio="1"
      cover
      class="photo-thumb__image"
    />
    <div
      v-else
      class="photo-thumb__placeholder"
      :title="title"
    >
      <VIcon
        :icon="failed ? (showPlayBadge ? 'ri-video-line' : 'ri-image-line') : 'ri-loader-4-line'"
        :class="{ 'photo-thumb__spinner': !failed }"
        size="22"
      />
    </div>
    <span
      v-if="showPlayBadge && src"
      class="photo-thumb__play"
      aria-hidden="true"
    >
      <VIcon
        icon="ri-play-fill"
        size="18"
      />
    </span>
  </div>
</template>

<style scoped>
.photo-thumb__frame {
  position: relative;
}

.photo-thumb__placeholder {
  aspect-ratio: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 4px;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  background: rgba(var(--v-theme-on-surface), 0.06);
  color: rgba(var(--v-theme-on-surface), 0.45);
}

.photo-thumb__play {
  position: absolute;
  right: 6px;
  bottom: 6px;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.55);
  color: #fff;
}

.photo-thumb__spinner {
  animation: photo-thumb-spin 0.9s linear infinite;
}

@keyframes photo-thumb-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
