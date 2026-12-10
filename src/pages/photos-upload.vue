<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { usePhotosStore } from '@/stores/photosStore'
import type { PhotoUploadProgress } from '@/stores/photosStore'
import { toIsoDate } from '@/utils/photoDates'
import { extractPhotoCaptureDate } from '@/utils/photoExifDate'
import { mergePhotoStaticMetadata } from '@/utils/photoMetadata'

interface PendingUpload {
  file: File
  relativePath: string
}

const router = useRouter()
const photosStore = usePhotosStore()

const pending = ref<PendingUpload[]>([])
const metaDataChunk = ref('')
const metadataKey = ref(0)
const dragging = ref(false)
const uploading = ref(false)
const uploadProgress = ref<PhotoUploadProgress | null>(null)
const errorMessage = ref('')
const successMessage = ref('')

const uploadProgressLabel = computed(() => {
  const progress = uploadProgress.value
  if (!progress)
    return ''

  if (progress.phase === 'processing') {
    if (progress.batchCount > 1)
      return `Processing batch ${progress.batchIndex} of ${progress.batchCount}…`

    return 'Processing on server…'
  }

  if (progress.batchCount > 1)
    return `Uploading batch ${progress.batchIndex} of ${progress.batchCount} — ${progress.percent}%`

  return `Uploading ${progress.percent}%`
})

const folderFromDate = ref<Date | null>(null)
const folderToDate = ref<Date | null>(null)
const singlePhotoDate = ref<Date | null>(null)
const places = ref<string[]>([])
const photoName = ref('')
const people = ref<string[]>([])

/** EXIF-derived From/To used to detect whether the user edited folder dates. */
const exifFolderDateBaseline = ref<{ from: string; to: string } | null>(null)

const fileInput = ref<HTMLInputElement | null>(null)
const folderInput = ref<HTMLInputElement | null>(null)

const pendingCount = computed(() => pending.value.length)
const isFolderUpload = computed(() => pending.value.some(item => item.relativePath.includes('/')))

const isSinglePhotoUpload = computed(() =>
  pending.value.length === 1 && !pending.value[0].relativePath.includes('/'),
)

const showDateFields = computed(() => pendingCount.value > 0 && (isFolderUpload.value || isSinglePhotoUpload.value))

const allowedExtensions = new Set(['jpg', 'jpeg', 'png', 'webp', 'mp4'])

function extensionOf(name: string) {
  const dot = name.lastIndexOf('.')
  if (dot < 0)
    return ''

  return name.slice(dot + 1).toLowerCase()
}

function isAllowedMedia(file: File) {
  const type = (file.type || '').toLowerCase()
  if (type === 'image/jpeg' || type === 'image/jpg' || type === 'image/png' || type === 'image/webp' || type === 'video/mp4')
    return true

  return allowedExtensions.has(extensionOf(file.name))
}

async function addFiles(files: PendingUpload[]) {
  const accepted: PendingUpload[] = []
  const rejected: PendingUpload[] = []

  for (const item of files) {
    if (isAllowedMedia(item.file))
      accepted.push(item)
    else
      rejected.push(item)
  }

  if (rejected.length > 0) {
    const names = rejected.map(item => item.relativePath || item.file.name)

    errorMessage.value = `${rejected.length} file(s) skipped (only JPEG, PNG, WebP, and MP4 are supported): ${names.join(', ')}`
  }
  else {
    errorMessage.value = ''
  }

  const existing = new Set(pending.value.map(item => `${item.relativePath}::${item.file.name}::${item.file.size}`))
  let added = false
  for (const item of accepted) {
    const key = `${item.relativePath}::${item.file.name}::${item.file.size}`
    if (!existing.has(key)) {
      pending.value.push(item)
      added = true
    }
  }
  if (added)
    await prepopulateDatesFromExif()
}

async function prepopulateDatesFromExif() {
  const dates: Date[] = []
  for (const item of pending.value) {
    const captured = await extractPhotoCaptureDate(item.file)
    if (captured)
      dates.push(captured)
  }
  if (!dates.length)
    return

  dates.sort((a, b) => a.getTime() - b.getTime())

  const earliest = dates[0]
  const latest = dates[dates.length - 1]

  if (isSinglePhotoUpload.value) {
    if (!singlePhotoDate.value)
      singlePhotoDate.value = earliest

    return
  }

  if (isFolderUpload.value) {
    if (!folderFromDate.value)
      folderFromDate.value = earliest
    if (!folderToDate.value)
      folderToDate.value = latest
    if (!exifFolderDateBaseline.value && folderFromDate.value && folderToDate.value) {
      exifFolderDateBaseline.value = {
        from: toIsoDate(folderFromDate.value),
        to: toIsoDate(folderToDate.value),
      }
    }
  }
}

function shouldApplyFolderFromToPhotos() {
  if (!isFolderUpload.value)
    return false
  if (!folderFromDate.value && !folderToDate.value)
    return false
  if (!exifFolderDateBaseline.value)
    return true

  const fromIso = folderFromDate.value ? toIsoDate(folderFromDate.value) : ''
  const toIso = folderToDate.value ? toIsoDate(folderToDate.value) : ''

  return fromIso !== exifFolderDateBaseline.value.from || toIso !== exifFolderDateBaseline.value.to
}

async function onFileInputChange(event: Event) {
  const input = event.target as HTMLInputElement

  const files = Array.from(input.files ?? []).map(file => ({
    file,
    relativePath: file.name,
  }))

  await addFiles(files)
  input.value = ''
}

async function onFolderInputChange(event: Event) {
  const input = event.target as HTMLInputElement

  const files = Array.from(input.files ?? []).map(file => ({
    file,
    relativePath: (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name,
  }))

  await addFiles(files)
  input.value = ''
}

async function readDirectoryEntries(reader: FileSystemDirectoryReader): Promise<FileSystemEntry[]> {
  const entries: FileSystemEntry[] = []
  while (true) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => {
      reader.readEntries(resolve, reject)
    })

    if (!batch.length)
      break
    entries.push(...batch)
  }

  return entries
}

async function traverseEntry(entry: FileSystemEntry, parentPath: string): Promise<PendingUpload[]> {
  if (entry.isFile) {
    const fileEntry = entry as FileSystemFileEntry

    const file = await new Promise<File>((resolve, reject) => {
      fileEntry.file(resolve, reject)
    })

    const relativePath = parentPath ? `${parentPath}/${file.name}` : file.name

    return [{ file, relativePath }]
  }

  if (entry.isDirectory) {
    const directoryEntry = entry as FileSystemDirectoryEntry
    const childPath = parentPath ? `${parentPath}/${directoryEntry.name}` : directoryEntry.name
    const children = await readDirectoryEntries(directoryEntry.createReader())
    const nested: PendingUpload[] = []
    for (const child of children)
      nested.push(...await traverseEntry(child, childPath))

    return nested
  }

  return []
}

async function onDrop(event: DragEvent) {
  event.preventDefault()
  dragging.value = false

  const items = event.dataTransfer?.items
  if (!items?.length) {
    const files = Array.from(event.dataTransfer?.files ?? []).map(file => ({
      file,
      relativePath: file.name,
    }))

    addFiles(files)

    return
  }

  const collected: PendingUpload[] = []
  for (const item of Array.from(items)) {
    const entry = item.webkitGetAsEntry?.()
    if (entry) {
      const nested = await traverseEntry(entry, '')

      collected.push(...nested)
    }
    else if (item.kind === 'file') {
      const file = item.getAsFile()
      if (!file)
        continue

      collected.push({ file, relativePath: file.name })
    }
  }
  await addFiles(collected)
}

function removePending(index: number) {
  pending.value.splice(index, 1)
  if (pending.value.length > 0)
    return

  clearStaticMetadata()
}

function clearStaticMetadata() {
  folderFromDate.value = null
  folderToDate.value = null
  singlePhotoDate.value = null
  places.value = []
  photoName.value = ''
  people.value = []
  exifFolderDateBaseline.value = null
}

function clearPending() {
  pending.value = []
  successMessage.value = ''
  clearStaticMetadata()
}

function buildUploadMetaDataChunk() {
  const fields = {
    places: places.value,
    name: photoName.value,
    people: people.value,
    dateFrom: null as Date | null,
    dateTo: null as Date | null,
    singleDate: null as Date | null,
  }

  if (isFolderUpload.value) {
    fields.dateFrom = folderFromDate.value
    fields.dateTo = folderToDate.value
  }
  else if (isSinglePhotoUpload.value) {
    fields.singleDate = singlePhotoDate.value
  }

  return mergePhotoStaticMetadata(metaDataChunk.value, fields)
}

async function upload() {
  if (!pending.value.length) {
    errorMessage.value = 'Add at least one photo or folder first.'

    return
  }

  uploading.value = true
  uploadProgress.value = {
    percent: 0,
    loadedBytes: 0,
    totalBytes: pending.value.reduce((sum, item) => sum + (item.file.size || 0), 0) || 1,
    batchIndex: 1,
    batchCount: 1,
    phase: 'uploading',
  }
  errorMessage.value = ''
  successMessage.value = ''
  try {
    const files = pending.value.map(item => item.file)
    const relativePaths = pending.value.map(item => item.relativePath)
    const chunk = buildUploadMetaDataChunk()

    const uploaded = await photosStore.upload(
      files,
      relativePaths,
      chunk || undefined,
      shouldApplyFolderFromToPhotos(),
      progress => {
        uploadProgress.value = progress
      },
    )

    successMessage.value = `Uploaded ${uploaded.length} photo(s).`
    pending.value = []
    metaDataChunk.value = ''
    clearStaticMetadata()
    metadataKey.value += 1
  }
  catch (error) {
    console.error('Photo upload failed:', error)
    errorMessage.value = axiosErrorMessage(error) || 'Upload failed. Please try again.'
  }
  finally {
    uploading.value = false
    uploadProgress.value = null
  }
}

function axiosErrorMessage(error: unknown) {
  if (!error || typeof error !== 'object')
    return ''

  if ('code' in error && (error as { code?: string }).code === 'ECONNABORTED')
    return 'Upload timed out. Try a smaller folder, or upload again.'

  if (!('response' in error)) {
    if ('message' in error && typeof (error as { message?: unknown }).message === 'string')
      return (error as { message: string }).message

    return 'Network error during upload. The request may have been blocked before reaching the server.'
  }

  const response = (error as {
    response?: {
      status?: number
      data?: { errorName?: string; errorMessage?: string; message?: string } | string
    }
  }).response

  if (response?.status === 413)
    return 'Upload too large for the server. Try fewer photos at once.'

  if (response?.status === 504 || response?.status === 502)
    return 'Upload gateway timed out. Try fewer photos at once.'

  const data = response?.data
  if (typeof data === 'string' && data.trim()) {
    if (data.toLowerCase().includes('request entity too large'))
      return 'Upload too large for the server. Try fewer photos at once.'

    return data.slice(0, 200)
  }

  if (data && typeof data === 'object')
    return data.errorName || data.message || data.errorMessage || ''

  if (response?.status)
    return `Upload failed (HTTP ${response.status}).`

  return ''
}

function goBack() {
  router.push({ name: 'photos' })
}
</script>

<template>
  <div>
    <VRow class="mb-4">
      <VCol
        cols="12"
        class="d-flex align-center justify-space-between flex-wrap gap-3"
      >
        <h2 class="text-h5 mb-0">
          Upload Photos
        </h2>
        <VBtn
          variant="tonal"
          prepend-icon="ri-arrow-left-line"
          @click="goBack"
        >
          Back to Photos
        </VBtn>
      </VCol>
    </VRow>

    <VCard class="mb-4">
      <VCardTitle>Drop photos, videos, or a folder</VCardTitle>
      <VCardText>
        <div
          class="photo-dropzone"
          :class="{ 'photo-dropzone--active': dragging }"
          @dragenter.prevent="dragging = true"
          @dragover.prevent="dragging = true"
          @dragleave.prevent="dragging = false"
          @drop="onDrop"
        >
          <div class="text-body-1 mb-2">
            Drag and drop photos, videos, or a folder here
          </div>
          <div class="text-caption text-medium-emphasis mb-4">
            JPEG, PNG, WebP, and MP4
          </div>
          <div class="d-flex flex-wrap gap-2 justify-center">
            <VBtn
              color="primary"
              @click="fileInput?.click()"
            >
              Choose Files
            </VBtn>
            <VBtn
              variant="tonal"
              @click="folderInput?.click()"
            >
              Choose Folder
            </VBtn>
          </div>
          <input
            ref="fileInput"
            class="d-none"
            type="file"
            accept="image/jpeg,image/png,image/webp,video/mp4,.jpg,.jpeg,.png,.webp,.mp4"
            multiple
            @change="onFileInputChange"
          >
          <input
            ref="folderInput"
            class="d-none"
            type="file"
            multiple
            webkitdirectory
            @change="onFolderInputChange"
          >
        </div>
      </VCardText>
    </VCard>

    <VCard
      v-if="showDateFields"
      class="mb-4"
    >
      <VCardTitle>{{ isFolderUpload ? 'Folder dates' : 'Photo date' }}</VCardTitle>
      <VCardText>
        <p class="text-caption text-medium-emphasis mb-3">
          <template v-if="isFolderUpload">
            Prefilled from photo EXIF when available (earliest → From, latest → To). Leave as-is to keep each photo’s capture date. Change From/To to stamp every photo with the From date. From only = a single day.
          </template>
          <template v-else>
            Prefilled from the photo’s EXIF capture date when available. Stored as dateFrom and dateTo on the photo.
          </template>
        </p>
        <VRow v-if="isFolderUpload">
          <VCol
            cols="12"
            md="4"
          >
            <label class="text-caption mb-1 d-inline-block">From</label>
            <AppDatePicker
              v-model="folderFromDate"
              class="w-100"
              show-icon
            />
          </VCol>
          <VCol
            cols="12"
            md="4"
          >
            <label class="text-caption mb-1 d-inline-block">To</label>
            <AppDatePicker
              v-model="folderToDate"
              class="w-100"
              show-icon
            />
          </VCol>
        </VRow>
        <VRow v-else>
          <VCol
            cols="12"
            md="4"
          >
            <label class="text-caption mb-1 d-inline-block">Date</label>
            <AppDatePicker
              v-model="singlePhotoDate"
              class="w-100"
              show-icon
            />
          </VCol>
        </VRow>
      </VCardText>
    </VCard>

    <template v-if="pendingCount > 0">
      <VCard class="mb-4">
        <VCardTitle>Places, name & people</VCardTitle>
        <VCardText>
          <p class="text-caption text-medium-emphasis mb-3">
            Applied to uploaded folders (and inherited by photos inside), or directly to loose photos. Places and people use the shared lists; name is free text.
          </p>
          <PhotoStaticMetadataFields
            v-model:places="places"
            v-model:name="photoName"
            v-model:people="people"
          />
        </VCardText>
      </VCard>

      <VCard class="mb-4">
        <VCardTitle>Other metadata (optional)</VCardTitle>
        <VCardText>
          <MetadataEditor
            :key="`photo-upload-meta-${metadataKey}`"
            v-model="metaDataChunk"
          />
        </VCardText>
      </VCard>
    </template>

    <VAlert
      v-if="errorMessage"
      type="error"
      class="mb-4"
      variant="tonal"
    >
      {{ errorMessage }}
    </VAlert>
    <VAlert
      v-if="successMessage"
      type="success"
      class="mb-4"
      variant="tonal"
    >
      {{ successMessage }}
    </VAlert>

    <VCard
      v-if="uploading && uploadProgress"
      class="mb-4"
    >
      <VCardTitle>{{ uploadProgressLabel }}</VCardTitle>
      <VCardText>
        <VProgressLinear
          :model-value="uploadProgress.percent"
          color="primary"
          height="10"
          rounded
        />
        <div class="text-caption text-medium-emphasis mt-2">
          {{ uploadProgress.percent }}%
          <template v-if="uploadProgress.batchCount > 1">
            · batch {{ uploadProgress.batchIndex }} of {{ uploadProgress.batchCount }}
          </template>
        </div>
      </VCardText>
    </VCard>

    <VCard>
      <VCardTitle class="d-flex align-center justify-space-between flex-wrap gap-2">
        <span>Ready to upload ({{ pendingCount }})</span>
        <div class="d-flex gap-2">
          <VBtn
            variant="tonal"
            :disabled="!pendingCount || uploading"
            @click="clearPending"
          >
            Clear
          </VBtn>
          <VBtn
            color="primary"
            :loading="uploading"
            :disabled="!pendingCount || uploading"
            @click="upload"
          >
            Upload
          </VBtn>
        </div>
      </VCardTitle>
      <VCardText>
        <div
          v-if="!pendingCount"
          class="text-medium-emphasis"
        >
          No files selected yet.
        </div>
        <VList
          v-else
          density="compact"
        >
          <VListItem
            v-for="(item, index) in pending"
            :key="`${item.relativePath}-${index}`"
            :title="item.relativePath"
            :subtitle="`${Math.round(item.file.size / 1024)} KB`"
          >
            <template #append>
              <VBtn
                icon="ri-close-line"
                variant="text"
                size="small"
                :disabled="uploading"
                @click="removePending(index)"
              />
            </template>
          </VListItem>
        </VList>
      </VCardText>
    </VCard>
  </div>
</template>

<style scoped>
.photo-dropzone {
  border: 2px dashed rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 8px;
  padding: 2.5rem 1.5rem;
  text-align: center;
  transition: border-color 0.15s ease, background-color 0.15s ease;
}

.photo-dropzone--active {
  border-color: rgb(var(--v-theme-primary));
  background: rgba(var(--v-theme-primary), 0.06);
}
</style>
