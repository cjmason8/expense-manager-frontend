<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { format } from 'date-fns'
import { useRouter } from 'vue-router'
import type { Document } from '@/types/document'
import type { PhotoSearchParams } from '@/types/photo'
import { usePhotosStore } from '@/stores/photosStore'
import { photoDateLabel } from '@/utils/photoDates'
import { isVideoFileName } from '@/utils/photoMedia'
import { mergePhotoStaticMetadata, photoDisplayName } from '@/utils/photoMetadata'

type PhotosView = 'results' | 'folder' | 'photo'

const router = useRouter()
const photosStore = usePhotosStore()

const searchParams = ref<PhotoSearchParams>({
  keyWords: '',
  metaDataChunk: '',
  startDateString: '',
  endDateString: '',
})

const extraMetaDataChunk = ref('')
const searchFromDate = ref<Date | null>(null)
const searchToDate = ref<Date | null>(null)
const place = ref('')
const photoName = ref('')
const people = ref<string[]>([])
const searchMetadataKey = ref(0)
const folders = ref<Document[]>([])
const photos = ref<Document[]>([])
const videos = ref<Document[]>([])
const loading = ref(false)
const errorMessage = ref('')
const showingRecentUploads = ref(true)

const view = ref<PhotosView>('results')
const selectedFolder = ref<Document | null>(null)
const folderPhotos = ref<Document[]>([])
const folderVideos = ref<Document[]>([])
const selectedPhoto = ref<Document | null>(null)
const photoPreviewUrl = ref('')
const photoReturnView = ref<PhotosView>('results')
const downloading = ref(false)
const selectedIsVideo = computed(() => isVideoFileName(selectedPhoto.value?.fileName))

function syncSearchParams() {
  searchParams.value.startDateString = searchFromDate.value
    ? format(searchFromDate.value, 'dd-MM-yyyy')
    : ''
  searchParams.value.endDateString = searchToDate.value
    ? format(searchToDate.value, 'dd-MM-yyyy')
    : ''
  searchParams.value.metaDataChunk = mergePhotoStaticMetadata(extraMetaDataChunk.value, {
    place: place.value,
    name: photoName.value,
    people: people.value,
  })
}

function hasActiveSearch() {
  return Boolean(
    searchParams.value.keyWords.trim()
    || searchParams.value.metaDataChunk.trim()
    || searchParams.value.startDateString
    || searchParams.value.endDateString
    || place.value.trim()
    || photoName.value.trim()
    || people.value.length,
  )
}

function clearPhotoPreview() {
  if (photoPreviewUrl.value) {
    URL.revokeObjectURL(photoPreviewUrl.value)
    photoPreviewUrl.value = ''
  }
}

async function runSearch() {
  loading.value = true
  errorMessage.value = ''
  syncSearchParams()
  showingRecentUploads.value = !hasActiveSearch()
  view.value = 'results'
  selectedFolder.value = null
  folderPhotos.value = []
  selectedPhoto.value = null
  clearPhotoPreview()
  try {
    const results = await photosStore.search(searchParams.value)

    folders.value = results.folders ?? []
    photos.value = results.photos ?? []
    videos.value = results.videos ?? []
  }
  catch (error) {
    console.error('Photo search failed:', error)
    errorMessage.value = 'Search failed. Please try again.'
    folders.value = []
    photos.value = []
    videos.value = []
  }
  finally {
    loading.value = false
  }
}

function clearSearch() {
  searchParams.value = {
    keyWords: '',
    metaDataChunk: '',
    startDateString: '',
    endDateString: '',
  }
  extraMetaDataChunk.value = ''
  searchFromDate.value = null
  searchToDate.value = null
  place.value = ''
  photoName.value = ''
  people.value = []
  searchMetadataKey.value += 1
  runSearch()
}

function goUpload() {
  router.push({ name: 'photos-upload' })
}

function axiosErrorMessage(error: unknown, fallback: string) {
  if (error && typeof error === 'object' && 'response' in error) {
    const response = (error as { response?: { data?: { errorName?: string; message?: string }; status?: number } }).response
    const named = response?.data?.errorName || response?.data?.message
    if (named)
      return named
    if (response?.status)
      return `${fallback} (HTTP ${response.status})`
  }

  return fallback
}

async function openFolder(folder: Document) {
  loading.value = true
  errorMessage.value = ''
  try {
    selectedFolder.value = folder

    const media = await photosStore.listFolderPhotos(folder)

    folderPhotos.value = media.photos ?? []
    folderVideos.value = media.videos ?? []
    view.value = 'folder'
  }
  catch (error) {
    console.error('Failed to open folder:', error)
    errorMessage.value = axiosErrorMessage(error, 'Could not open folder.')
  }
  finally {
    loading.value = false
  }
}

async function openPhoto(photo: Document, returnTo: PhotosView) {
  loading.value = true
  errorMessage.value = ''
  clearPhotoPreview()
  try {
    selectedPhoto.value = photo
    photoReturnView.value = returnTo

    const blob = await photosStore.getPhotoBlob(photo.id, photo.fileName || 'photo.jpg')

    photoPreviewUrl.value = URL.createObjectURL(blob)
    view.value = 'photo'
  }
  catch (error) {
    console.error('Failed to open photo:', error)
    errorMessage.value = isVideoFileName(photo.fileName) ? 'Could not open video.' : 'Could not open photo.'
  }
  finally {
    loading.value = false
  }
}

function backToResults() {
  selectedFolder.value = null
  folderPhotos.value = []
  folderVideos.value = []
  selectedPhoto.value = null
  clearPhotoPreview()
  view.value = 'results'
}

function backFromPhoto() {
  selectedPhoto.value = null
  clearPhotoPreview()
  view.value = photoReturnView.value
}

async function downloadPhoto() {
  if (!selectedPhoto.value?.id || !selectedPhoto.value.fileName || !photoPreviewUrl.value)
    return

  downloading.value = true
  try {
    const link = document.createElement('a')

    link.href = photoPreviewUrl.value
    link.download = selectedPhoto.value.fileName
    link.click()
  }
  finally {
    downloading.value = false
  }
}

onMounted(runSearch)

onBeforeUnmount(() => {
  clearPhotoPreview()
})
</script>

<template>
  <div>
    <VRow class="mb-4">
      <VCol
        cols="12"
        class="d-flex align-center justify-space-between flex-wrap gap-3"
      >
        <h2 class="text-h5 mb-0">
          Photos
        </h2>
        <VBtn
          color="primary"
          prepend-icon="ri-upload-2-line"
          @click="goUpload"
        >
          Upload
        </VBtn>
      </VCol>
    </VRow>

    <VCard
      v-if="view === 'results'"
      class="mb-4"
    >
      <VCardTitle>Search</VCardTitle>
      <VCardText>
        <VRow>
          <VCol
            cols="12"
            md="6"
          >
            <VTextField
              v-model="searchParams.keyWords"
              label="Keywords"
              clearable
              hide-details
              @keyup.enter="runSearch"
            />
          </VCol>
        </VRow>
        <VRow>
          <VCol
            cols="12"
            md="4"
          >
            <label class="text-caption mb-1 d-inline-block">From date</label>
            <AppDatePicker
              v-model="searchFromDate"
              class="w-100"
              show-icon
            />
          </VCol>
          <VCol
            cols="12"
            md="4"
          >
            <label class="text-caption mb-1 d-inline-block">To date</label>
            <AppDatePicker
              v-model="searchToDate"
              class="w-100"
              show-icon
            />
          </VCol>
        </VRow>
        <VRow>
          <VCol cols="12">
            <label class="text-caption mb-1 d-inline-block">Place, name & people</label>
            <PhotoStaticMetadataFields
              v-model:place="place"
              v-model:name="photoName"
              v-model:people="people"
            />
          </VCol>
        </VRow>
        <VRow>
          <VCol cols="12">
            <label class="text-caption mb-1 d-inline-block">Other metadata</label>
            <MetadataEditor
              :key="`photo-search-meta-${searchMetadataKey}`"
              v-model="extraMetaDataChunk"
            />
          </VCol>
        </VRow>
        <VRow>
          <VCol
            cols="12"
            class="d-flex gap-2"
          >
            <VBtn
              color="primary"
              :loading="loading"
              @click="runSearch"
            >
              Search
            </VBtn>
            <VBtn
              variant="tonal"
              :disabled="loading"
              @click="clearSearch"
            >
              Clear
            </VBtn>
          </VCol>
        </VRow>
      </VCardText>
    </VCard>

    <VAlert
      v-if="errorMessage"
      type="error"
      class="mb-4"
      variant="tonal"
    >
      {{ errorMessage }}
    </VAlert>

    <VCard v-if="view === 'results'">
      <VCardTitle>
        {{ showingRecentUploads ? 'Recent uploads' : 'Results' }}
      </VCardTitle>
      <VCardText>
        <div
          v-if="loading"
          class="text-medium-emphasis"
        >
          {{ showingRecentUploads ? 'Loading…' : 'Searching…' }}
        </div>
        <div
          v-else-if="folders.length === 0 && photos.length === 0 && videos.length === 0"
          class="text-medium-emphasis"
        >
          {{ showingRecentUploads ? 'No uploads yet.' : 'No folders, photos, or videos matched.' }}
        </div>
        <template v-else>
          <div
            v-if="folders.length"
            class="mb-6"
          >
            <h3
              v-if="!showingRecentUploads"
              class="text-h6 mb-3"
            >
              Folders
            </h3>
            <VList lines="two">
              <div
                v-for="folder in folders"
                :key="String(folder.id)"
                :title="folder.fileName || undefined"
              >
                <VListItem
                  :title="photoDisplayName(folder.fileName, folder.metaDataChunk)"
                  :subtitle="photoDateLabel(folder.metaDataChunk) || undefined"
                  prepend-icon="ri-folder-line"
                  class="photo-result-item"
                  @click="openFolder(folder)"
                />
              </div>
            </VList>
          </div>

          <div
            v-if="photos.length"
            class="mb-6"
          >
            <h3 class="text-h6 mb-3">
              Photos
            </h3>
            <div class="photo-thumb-grid">
              <button
                v-for="photo in photos"
                :key="String(photo.id)"
                type="button"
                class="photo-thumb"
                @click="openPhoto(photo, 'results')"
              >
                <VImg
                  :src="photosStore.thumbnailUrl(photo.id)"
                  :alt="photo.fileName"
                  :title="photo.fileName"
                  aspect-ratio="1"
                  cover
                  class="photo-thumb__image"
                />
                <div
                  v-if="photoDateLabel(photo.metaDataChunk)"
                  class="photo-thumb__date"
                >
                  {{ photoDateLabel(photo.metaDataChunk) }}
                </div>
              </button>
            </div>
          </div>

          <div v-if="videos.length">
            <h3 class="text-h6 mb-3">
              Videos
            </h3>
            <div class="photo-thumb-grid">
              <button
                v-for="video in videos"
                :key="String(video.id)"
                type="button"
                class="photo-thumb"
                :title="video.fileName"
                @click="openPhoto(video, 'results')"
              >
                <div class="photo-thumb__video">
                  <VIcon
                    icon="ri-video-line"
                    size="28"
                  />
                </div>
                <div
                  v-if="photoDateLabel(video.metaDataChunk)"
                  class="photo-thumb__date"
                >
                  {{ photoDateLabel(video.metaDataChunk) }}
                </div>
              </button>
            </div>
          </div>
        </template>
      </VCardText>
    </VCard>

    <VCard v-else-if="view === 'folder'">
      <VCardTitle class="d-flex align-center justify-space-between flex-wrap gap-2">
        <span :title="selectedFolder?.fileName || undefined">{{ photoDisplayName(selectedFolder?.fileName, selectedFolder?.metaDataChunk) }}</span>
        <VBtn
          variant="tonal"
          prepend-icon="ri-arrow-left-line"
          @click="backToResults"
        >
          Back to results
        </VBtn>
      </VCardTitle>
      <VCardText>
        <div
          v-if="photoDateLabel(selectedFolder?.metaDataChunk)"
          class="text-caption text-medium-emphasis mb-3"
        >
          {{ photoDateLabel(selectedFolder?.metaDataChunk) }}
        </div>
        <div
          v-if="loading"
          class="text-medium-emphasis"
        >
          Loading…
        </div>
        <div
          v-else-if="folderPhotos.length === 0 && folderVideos.length === 0"
          class="text-medium-emphasis"
        >
          No photos or videos in this folder.
        </div>
        <template v-else>
          <div
            v-if="folderPhotos.length"
            class="mb-6"
          >
            <h3 class="text-h6 mb-3">
              Photos
            </h3>
            <div class="photo-thumb-grid">
              <button
                v-for="photo in folderPhotos"
                :key="String(photo.id)"
                type="button"
                class="photo-thumb"
                @click="openPhoto(photo, 'folder')"
              >
                <VImg
                  :src="photosStore.thumbnailUrl(photo.id)"
                  :alt="photo.fileName"
                  :title="photo.fileName"
                  aspect-ratio="1"
                  cover
                  class="photo-thumb__image"
                />
                <div
                  v-if="photoDateLabel(photo.metaDataChunk)"
                  class="photo-thumb__date"
                >
                  {{ photoDateLabel(photo.metaDataChunk) }}
                </div>
              </button>
            </div>
          </div>

          <div v-if="folderVideos.length">
            <h3 class="text-h6 mb-3">
              Videos
            </h3>
            <div class="photo-thumb-grid">
              <button
                v-for="video in folderVideos"
                :key="String(video.id)"
                type="button"
                class="photo-thumb"
                :title="video.fileName"
                @click="openPhoto(video, 'folder')"
              >
                <div class="photo-thumb__video">
                  <VIcon
                    icon="ri-video-line"
                    size="28"
                  />
                </div>
                <div
                  v-if="photoDateLabel(video.metaDataChunk)"
                  class="photo-thumb__date"
                >
                  {{ photoDateLabel(video.metaDataChunk) }}
                </div>
              </button>
            </div>
          </div>
        </template>
      </VCardText>
    </VCard>

    <VCard v-else-if="view === 'photo'">
      <VCardTitle class="d-flex align-center justify-space-between flex-wrap gap-2">
        <span>{{ selectedPhoto?.fileName }}</span>
        <div class="d-flex flex-wrap gap-2">
          <VBtn
            color="primary"
            prepend-icon="ri-download-line"
            :loading="downloading"
            @click="downloadPhoto"
          >
            Download
          </VBtn>
          <VBtn
            variant="tonal"
            prepend-icon="ri-arrow-left-line"
            @click="backFromPhoto"
          >
            {{ photoReturnView === 'folder' ? 'Back to folder' : 'Back to results' }}
          </VBtn>
        </div>
      </VCardTitle>
      <VCardText>
        <div
          v-if="photoDateLabel(selectedPhoto?.metaDataChunk)"
          class="text-caption text-medium-emphasis mb-3"
        >
          {{ photoDateLabel(selectedPhoto?.metaDataChunk) }}
        </div>
        <div
          v-if="loading"
          class="text-medium-emphasis"
        >
          Loading…
        </div>
        <div
          v-else
          class="photo-preview"
        >
          <video
            v-if="photoPreviewUrl && selectedIsVideo"
            :src="photoPreviewUrl"
            class="photo-preview__video"
            controls
            playsinline
          />
          <img
            v-else-if="photoPreviewUrl"
            :src="photoPreviewUrl"
            :alt="selectedPhoto?.fileName || 'Photo'"
            class="photo-preview__image"
          >
        </div>
      </VCardText>
    </VCard>
  </div>
</template>

<style scoped>
.photo-result-item {
  cursor: pointer;
}

.photo-thumb-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(72px, 1fr));
  gap: 8px;
}

.photo-thumb {
  width: 100%;
  max-width: 88px;
  padding: 0;
  border: 0;
  background: transparent;
  text-align: left;
  cursor: pointer;
}

.photo-thumb__image {
  border-radius: 4px;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}

.photo-thumb__video {
  aspect-ratio: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 4px;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  background: rgba(var(--v-theme-on-surface), 0.08);
  color: rgb(var(--v-theme-on-surface));
}

.photo-thumb__date {
  margin-top: 2px;
  font-size: 0.65rem;
  line-height: 1.2;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.photo-preview {
  display: flex;
  justify-content: center;
  width: 100%;
}

.photo-preview__image,
.photo-preview__video {
  max-width: 100%;
  max-height: min(70vh, 900px);
  object-fit: contain;
  border-radius: 4px;
}

.photo-preview__video {
  width: 100%;
  background: #000;
}
</style>
