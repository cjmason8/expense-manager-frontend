<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { storeToRefs } from 'pinia'
import { useRoute, useRouter } from 'vue-router'
import type { Document } from '@/types/document'
import { usePhotosStore } from '@/stores/photosStore'
import { toIsoDate } from '@/utils/photoDates'
import { extractPhotoCaptureDate } from '@/utils/photoExifDate'
import { mergePhotoStaticMetadata, photoAlbumLabel } from '@/utils/photoMetadata'
import { pathSafeAlbumName, remapPathsIntoFolder } from '@/utils/photoUploadPaths'

interface PendingUpload {
  file: File
  relativePath: string
}

const route = useRoute()
const router = useRouter()
const photosStore = usePhotosStore()

const {
  isUploading,
  uploadProgress,
  uploadStatus,
  uploadMessage,
  uploadedAlbum,
  activeJob,
  hasActiveServerJob,
  canCancelUpload,
} = storeToRefs(photosStore)

const pending = ref<PendingUpload[]>([])
const metaDataChunk = ref('')
const metadataKey = ref(0)
const dragging = ref(false)
const errorMessage = ref('')

const uploadProgressLabel = computed(() => {
  const progress = uploadProgress.value
  const job = activeJob.value
  if (!progress)
    return ''

  if (job && (progress.uploadedCount != null || progress.totalCount != null)) {
    const uploaded = progress.uploadedCount ?? job.uploadedCount
    const total = progress.totalCount ?? job.totalCount

    return `Server job: ${uploaded} of ${total} photos saved (${progress.percent}%)`
  }

  if (progress.phase === 'processing') {
    if (progress.batchCount > 1)
      return `Processing batch ${progress.batchIndex} of ${progress.batchCount}…`

    return 'Processing on server…'
  }

  if (progress.batchCount > 1)
    return `Uploading batch ${progress.batchIndex} of ${progress.batchCount} — ${progress.percent}%`

  return `Uploading ${progress.percent}%`
})

const canResumeJob = computed(() =>
  hasActiveServerJob.value && uploadStatus.value === 'interrupted' && pending.value.length > 0,
)

const showJobProgressCard = computed(() =>
  Boolean(uploadProgress.value)
  && (isUploading.value || uploadStatus.value === 'interrupted'),
)

function onVisibilityChange() {
  if (document.visibilityState === 'visible')
    photosStore.refreshActiveJob().catch(() => {})
}

const folderFromDate = ref<Date | null>(null)
const folderToDate = ref<Date | null>(null)
const singlePhotoDate = ref<Date | null>(null)
const places = ref<string[]>([])
const photoName = ref('')
const people = ref<string[]>([])

/** Loose files plus a Name: put them in an album with that name unless unticked. */
const createAlbumFromName = ref(true)

/** Album folder name: pick existing or type a new name (required for Google import). */
const targetFolderName = ref<string | { title?: string; value?: string } | null>('')
const albumFolders = ref<Document[]>([])
const albumsLoading = ref(false)
const googleShareUrl = ref('')
const oneDriveShareUrl = ref('')

/** EXIF-derived From/To used to detect whether the user edited folder dates. */
const exifFolderDateBaseline = ref<{ from: string; to: string } | null>(null)

const fileInput = ref<HTMLInputElement | null>(null)
const folderInput = ref<HTMLInputElement | null>(null)

const pendingCount = computed(() => pending.value.length)
const googleShareUrlTrimmed = computed(() => String(googleShareUrl.value || '').trim())
const hasGoogleShare = computed(() => Boolean(googleShareUrlTrimmed.value))
const oneDriveShareUrlTrimmed = computed(() => String(oneDriveShareUrl.value || '').trim())
const hasOneDriveShare = computed(() => Boolean(oneDriveShareUrlTrimmed.value))
const hasShareImport = computed(() => hasGoogleShare.value || hasOneDriveShare.value)

const destinationFolderName = computed(() => {
  const raw = targetFolderName.value
  if (raw && typeof raw === 'object')
    return String(raw.value || raw.title || '').trim()

  return String(raw || '').trim()
})

const photoNameTrimmed = computed(() => String(photoName.value || '').trim())

/** Album folder for share import: destination field, else the Name metadata. */
const shareImportFolderName = computed(() =>
  destinationFolderName.value || photoNameTrimmed.value,
)

const uploadingIntoExisting = computed(() => {
  const name = destinationFolderName.value
  if (!name)
    return false

  return albumFolders.value.some(folder => folder.fileName === name)
})

const isFolderUpload = computed(() =>
  hasShareImport.value
  || uploadingIntoExisting.value
  || Boolean(destinationFolderName.value)
  || pending.value.some(item => item.relativePath.includes('/')),
)

const isSinglePhotoUpload = computed(() =>
  !hasShareImport.value
  && !uploadingIntoExisting.value
  && !destinationFolderName.value
  && pending.value.length === 1
  && !pending.value[0].relativePath.includes('/'),
)

/** Several loose files with no album chosen: these would land outside any album. */
const isLooseFilesUpload = computed(() =>
  !canResumeJob.value
  && !hasShareImport.value
  && !destinationFolderName.value
  && pending.value.length > 1
  && pending.value.every(item => !item.relativePath.includes('/')),
)

const albumNameFromPhotoName = computed(() => pathSafeAlbumName(photoNameTrimmed.value))

const showMetadataFields = computed(() => pendingCount.value > 0 || hasShareImport.value)

const showDateFields = computed(() =>
  showMetadataFields.value && (isFolderUpload.value || isSinglePhotoUpload.value),
)

const albumOptions = computed(() =>
  albumFolders.value.map(folder => ({
    title: photoAlbumLabel(folder.fileName, folder.metaDataChunk),
    value: folder.fileName,
    subtitle: folder.fileName !== photoAlbumLabel(folder.fileName, folder.metaDataChunk)
      ? folder.fileName
      : undefined,
  })),
)

/** Display label for the selected destination (metadata name, plus Part/date suffix). */
const targetFolderLabel = computed(() => {
  const selected = String(targetFolderName.value || '').trim()
  if (!selected)
    return ''

  const folder = albumFolders.value.find(item => item.fileName === selected)

  return folder
    ? photoAlbumLabel(folder.fileName, folder.metaDataChunk)
    : selected
})

async function loadAlbumFolders() {
  albumsLoading.value = true
  try {
    albumFolders.value = await photosStore.listAlbumFolders()

    const fromQuery = typeof route.query.folder === 'string' ? route.query.folder.trim() : ''
    if (fromQuery && albumFolders.value.some(folder => folder.fileName === fromQuery))
      targetFolderName.value = fromQuery
  }
  catch (error) {
    console.error('Failed to load album folders:', error)
  }
  finally {
    albumsLoading.value = false
  }
}

onMounted(() => {
  photosStore.refreshActiveJob().catch(() => {})
  loadAlbumFolders().catch(() => {})
  document.addEventListener('visibilitychange', onVisibilityChange)
})

onUnmounted(() => {
  document.removeEventListener('visibilitychange', onVisibilityChange)
})

const allowedExtensions = new Set(['jpg', 'jpeg', 'png', 'webp', 'mp4', 'mov'])

function extensionOf(name: string) {
  const dot = name.lastIndexOf('.')
  if (dot < 0)
    return ''

  return name.slice(dot + 1).toLowerCase()
}

function isAllowedMedia(file: File) {
  const type = (file.type || '').toLowerCase()
  if (type === 'image/jpeg' || type === 'image/jpg' || type === 'image/png' || type === 'image/webp'
    || type === 'video/mp4' || type === 'video/quicktime')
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

    errorMessage.value = `${rejected.length} file(s) skipped (only JPEG, PNG, WebP, MP4, and MOV are supported): ${names.join(', ')}`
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
  createAlbumFromName.value = true
  exifFolderDateBaseline.value = null
}

function clearPending() {
  pending.value = []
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

async function importFromGoogleShare() {
  if (isUploading.value) {
    errorMessage.value = 'An upload is already in progress. You can leave this page and come back to check progress.'

    return
  }

  if (pending.value.length > 0) {
    errorMessage.value = 'Clear local files below first — share import and local upload are separate.'

    return
  }

  const shareUrl = googleShareUrlTrimmed.value
  if (!shareUrl) {
    errorMessage.value = 'Paste a Google Photos share link first.'

    return
  }

  const folderName = shareImportFolderName.value
  if (!folderName) {
    errorMessage.value = 'Choose or type an album folder name above, or enter a Name below.'

    return
  }

  // Keep Name in sync with the folder when the user only filled Name.
  if (!String(photoName.value || '').trim())
    photoName.value = folderName

  const chunk = buildUploadMetaDataChunk()
  const applyFolderFromToPhotos = shouldApplyFolderFromToPhotos()

  // Always merge when the user picked an existing album (Camping month-year,
  // Part N, or plain). Only allocate a new Part / dated sibling when the
  // destination name is typed fresh and does not match a folder.
  const mergeIntoExisting = uploadingIntoExisting.value

  googleShareUrl.value = ''
  oneDriveShareUrl.value = ''
  metaDataChunk.value = ''
  clearStaticMetadata()
  metadataKey.value += 1
  errorMessage.value = ''
  photosStore.clearUploadFeedback()

  try {
    await photosStore.startGoogleShareImport(
      shareUrl,
      folderName,
      chunk || undefined,
      applyFolderFromToPhotos,
      mergeIntoExisting,
    )
  }
  catch {
    // Error message is kept on the store for when the user returns.
  }
}

async function importFromOneDriveShare() {
  if (isUploading.value) {
    errorMessage.value = 'An upload is already in progress. You can leave this page and come back to check progress.'

    return
  }

  if (pending.value.length > 0) {
    errorMessage.value = 'Clear local files below first — share import and local upload are separate.'

    return
  }

  const shareUrl = oneDriveShareUrlTrimmed.value
  if (!shareUrl) {
    errorMessage.value = 'Paste a OneDrive share link first.'

    return
  }

  const folderName = shareImportFolderName.value
  if (!folderName) {
    errorMessage.value = 'Choose or type an album folder name above, or enter a Name below.'

    return
  }

  if (!String(photoName.value || '').trim())
    photoName.value = folderName

  const chunk = buildUploadMetaDataChunk()
  const applyFolderFromToPhotos = shouldApplyFolderFromToPhotos()
  const mergeIntoExisting = uploadingIntoExisting.value

  oneDriveShareUrl.value = ''
  googleShareUrl.value = ''
  metaDataChunk.value = ''
  clearStaticMetadata()
  metadataKey.value += 1
  errorMessage.value = ''
  photosStore.clearUploadFeedback()

  try {
    await photosStore.startOneDriveShareImport(
      shareUrl,
      folderName,
      chunk || undefined,
      applyFolderFromToPhotos,
      mergeIntoExisting,
    )
  }
  catch {
    // Error message is kept on the store for when the user returns.
  }
}

async function upload() {
  if (isUploading.value) {
    errorMessage.value = 'An upload is already in progress. You can leave this page and come back to check progress.'

    return
  }

  if (hasGoogleShare.value && !pending.value.length) {
    await importFromGoogleShare()

    return
  }

  if (hasOneDriveShare.value && !pending.value.length) {
    await importFromOneDriveShare()

    return
  }

  if (!pending.value.length) {
    errorMessage.value = 'Add at least one photo or folder first.'

    return
  }

  const files = pending.value.map(item => item.file)

  const newAlbumFromName = isLooseFilesUpload.value && createAlbumFromName.value
    ? albumNameFromPhotoName.value
    : ''

  const destination = destinationFolderName.value || newAlbumFromName

  const relativePaths = destination
    ? remapPathsIntoFolder(pending.value.map(item => item.relativePath), destination)
    : pending.value.map(item => item.relativePath)

  const chunk = buildUploadMetaDataChunk()
  const applyFolderFromToPhotos = shouldApplyFolderFromToPhotos()
  const resume = canResumeJob.value

  // Only pass targetFolderName when the album already exists; otherwise the
  // path prefix (from remap or dropped folder) creates the new album.
  const destinationForJob = uploadingIntoExisting.value ? destination : null

  // Clear pending files/meta so navigating away is safe; progress lives in the
  // store / job. Keep destination album selected so the UI still shows where
  // this upload is going (and the next batch can reuse it).
  pending.value = []
  metaDataChunk.value = ''
  clearStaticMetadata()
  metadataKey.value += 1
  errorMessage.value = ''
  if (!resume)
    photosStore.clearUploadFeedback()

  try {
    if (resume) {
      await photosStore.resumeUpload(files, relativePaths)
    }
    else {
      await photosStore.startUpload(
        files,
        relativePaths,
        chunk || undefined,
        applyFolderFromToPhotos,
        destinationForJob,
      )
    }
  }
  catch {
    // Error / interrupted message is kept on the store for when the user returns.
  }
}

async function cancelJob() {
  errorMessage.value = ''
  try {
    await photosStore.cancelActiveUploadJob()
  }
  catch (error) {
    console.error('Failed to cancel upload job:', error)
    errorMessage.value = 'Could not cancel the upload job.'
  }
}

async function openUploadedAlbum() {
  const folder = await photosStore.resolveUploadedAlbumName()
  if (folder)
    router.push({ name: 'photos', query: { folder } })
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
      <VCardTitle>Destination album</VCardTitle>
      <VCardText>
        <p class="text-caption text-medium-emphasis mb-3">
          Pick an existing album to add into, or type a new folder name. If a Camping name already
          exists (or dated variants like “Camping Lerderderg May 2026”), a new album gets a
          month-year suffix and the plain folder is renamed. Other names, including trip places
          such as Thailand or Asia, get Part 1 / Part 2. For local drops you can leave this blank
          to use the dropped folder name.
        </p>
        <VCombobox
          v-model="targetFolderName"
          :items="albumOptions"
          item-title="title"
          item-value="value"
          :return-object="false"
          :loading="albumsLoading"
          label="Album"
          placeholder="Existing album or new folder name"
          clearable
          hide-details
        >
          <template #item="{ props, item }">
            <VListItem
              v-bind="props"
              :subtitle="item.raw.subtitle"
            />
          </template>
        </VCombobox>
        <p
          v-if="destinationFolderName"
          class="text-caption text-medium-emphasis mt-3 mb-0"
        >
          <template v-if="uploadingIntoExisting">
            Files will be saved under <strong>{{ targetFolderLabel }}</strong>.
            Dropped folder prefixes are stripped so files go directly into this album.
          </template>
          <template v-else>
            A new album based on <strong>{{ destinationFolderName }}</strong> will be created
            (month-year if that Camping name is already used, otherwise Part N).
          </template>
        </p>
      </VCardText>
    </VCard>

    <VCard class="mb-4">
      <VCardTitle>Import from Google Photos</VCardTitle>
      <VCardText>
        <p class="text-caption text-medium-emphasis mb-3">
          Paste a link-shared album URL (photos.app.goo.gl/… or photos.google.com/share/…).
          Photos and videos go into the album above, or into a new folder named from the Name field below.
        </p>
        <VTextField
          v-model="googleShareUrl"
          label="Google Photos share link"
          placeholder="https://photos.app.goo.gl/…"
          hide-details
          clearable
          :disabled="isUploading || hasOneDriveShare"
          class="mb-3"
        />
        <div class="d-flex align-center justify-space-between flex-wrap gap-2">
          <p class="text-caption text-medium-emphasis mb-0">
            <template v-if="pendingCount > 0">
              Clear local files below first.
            </template>
            <template v-else-if="shareImportFolderName && hasGoogleShare">
              Will save under <strong>{{ shareImportFolderName }}</strong>
            </template>
            <template v-else-if="hasGoogleShare">
              Set Album above or Name below.
            </template>
          </p>
          <VBtn
            color="primary"
            :loading="isUploading"
            :disabled="isUploading || pendingCount > 0 || !hasGoogleShare || !shareImportFolderName"
            @click="importFromGoogleShare"
          >
            Import from Google Photos
          </VBtn>
        </div>
      </VCardText>
    </VCard>

    <VCard class="mb-4">
      <VCardTitle>Import from OneDrive</VCardTitle>
      <VCardText>
        <p class="text-caption text-medium-emphasis mb-3">
          Paste a public folder share link (1drv.ms/f/… or onedrive.live.com). Anyone-with-the-link
          shares only — password or specific-people links are not supported. Nested folders are kept
          under the album.
        </p>
        <VTextField
          v-model="oneDriveShareUrl"
          label="OneDrive share link"
          placeholder="https://1drv.ms/f/…"
          hide-details
          clearable
          :disabled="isUploading || hasGoogleShare"
          class="mb-3"
        />
        <div class="d-flex align-center justify-space-between flex-wrap gap-2">
          <p class="text-caption text-medium-emphasis mb-0">
            <template v-if="pendingCount > 0">
              Clear local files below first.
            </template>
            <template v-else-if="shareImportFolderName && hasOneDriveShare">
              Will save under <strong>{{ shareImportFolderName }}</strong>
            </template>
            <template v-else-if="hasOneDriveShare">
              Set Album above or Name below.
            </template>
          </p>
          <VBtn
            color="primary"
            :loading="isUploading"
            :disabled="isUploading || pendingCount > 0 || !hasOneDriveShare || !shareImportFolderName"
            @click="importFromOneDriveShare"
          >
            Import from OneDrive
          </VBtn>
        </div>
      </VCardText>
    </VCard>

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
            JPEG, PNG, WebP, MP4, and MOV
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
            accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,.jpg,.jpeg,.png,.webp,.mp4,.mov"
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

    <template v-if="showMetadataFields">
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
          <template v-if="isLooseFilesUpload">
            <VCheckbox
              v-if="albumNameFromPhotoName"
              v-model="createAlbumFromName"
              :label="`Put these ${pendingCount} files in a new album called “${albumNameFromPhotoName}”`"
              hide-details
              class="mt-3"
            />
            <p class="text-caption text-medium-emphasis mt-2 mb-0">
              <template v-if="!albumNameFromPhotoName">
                No album chosen, so these files won’t be in an album. Enter a Name here to create one, or pick an album at the top.
              </template>
              <template v-else-if="createAlbumFromName">
                If that album already exists, a separate one is created (such as Part 2). To add to an existing album, pick it at the top.
              </template>
              <template v-else>
                These files won’t be in an album. The name is only saved on each photo.
              </template>
            </p>
          </template>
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
      v-if="uploadStatus === 'error' && uploadMessage"
      type="error"
      class="mb-4"
      variant="tonal"
      closable
      @click:close="photosStore.clearUploadFeedback()"
    >
      {{ uploadMessage }}
    </VAlert>
    <VAlert
      v-if="uploadStatus === 'interrupted' && uploadMessage"
      type="warning"
      class="mb-4"
      variant="tonal"
    >
      {{ uploadMessage }}
    </VAlert>
    <VAlert
      v-if="uploadStatus === 'success' && uploadMessage"
      type="success"
      class="mb-4"
      variant="tonal"
      closable
      @click:close="photosStore.clearUploadFeedback()"
    >
      {{ uploadMessage }}
      <RouterLink
        v-if="uploadedAlbum"
        :to="{ name: 'photos', query: { folder: uploadedAlbum.folderName } }"
        class="font-weight-medium text-decoration-underline"
        @click.exact.capture.prevent.stop="openUploadedAlbum"
      >
        Open {{ uploadedAlbum.folderName }}
      </RouterLink>
    </VAlert>

    <VCard
      v-if="showJobProgressCard && uploadProgress"
      class="mb-4"
    >
      <VCardTitle class="d-flex align-center justify-space-between flex-wrap gap-2">
        <span>{{ uploadProgressLabel }}</span>
        <VBtn
          v-if="canCancelUpload"
          color="error"
          variant="tonal"
          @click="cancelJob"
        >
          Cancel
        </VBtn>
      </VCardTitle>
      <VCardText>
        <p class="text-caption text-medium-emphasis mb-3">
          <template v-if="isUploading">
            Files already accepted stay on the server even if this browser sleeps.
            You can leave this page — come back anytime to check status.
          </template>
          <template v-else>
            Re-select the same folder below and click Resume to send the remaining files.
            Already saved photos are skipped.
          </template>
        </p>
        <VProgressLinear
          :model-value="uploadProgress.percent"
          color="primary"
          height="10"
          rounded
        />
        <div class="text-caption text-medium-emphasis mt-2">
          {{ uploadProgress.percent }}%
          <template v-if="uploadProgress.uploadedCount != null && uploadProgress.totalCount != null">
            · {{ uploadProgress.uploadedCount }} / {{ uploadProgress.totalCount }} on server
          </template>
          <template v-else-if="uploadProgress.batchCount > 1">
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
            :disabled="!pendingCount || isUploading"
            @click="clearPending"
          >
            Clear
          </VBtn>
          <VBtn
            color="primary"
            :loading="isUploading"
            :disabled="!pendingCount || isUploading"
            @click="upload"
          >
            {{ canResumeJob ? 'Resume' : 'Upload' }}
          </VBtn>
        </div>
      </VCardTitle>
      <VCardText>
        <div
          v-if="!pendingCount"
          class="text-medium-emphasis"
        >
          <template v-if="isUploading">
            Upload in progress…
          </template>
          <template v-else-if="hasActiveServerJob">
            Re-select the folder to resume the paused server job.
          </template>
          <template v-else>
            No files selected yet.
          </template>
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
                :disabled="isUploading"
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
