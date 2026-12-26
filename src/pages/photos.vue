<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { format } from 'date-fns'
import { useRoute, useRouter } from 'vue-router'
import type { Document } from '@/types/document'
import type { PhotoSearchParams } from '@/types/photo'
import { usePhotosStore } from '@/stores/photosStore'
import { albumDateRangeFromMedia, mergePhotoDatesIntoChunk, photoDateLabel, toIsoDate } from '@/utils/photoDates'
import { isVideoFileName } from '@/utils/photoMedia'
import {
  folderMediaCountLabel,
  mergePhotoStaticMetadata,
  parsePhotoStaticMetadata,
  photoAlbumHoverLines,
  photoAlbumLabel,
  photoMediaLabel,
} from '@/utils/photoMetadata'

type PhotosView = 'results' | 'folder' | 'photo'

const route = useRoute()
const router = useRouter()
const photosStore = usePhotosStore()

const searchParams = ref<PhotoSearchParams>({
  keyWords: '',
  metaDataChunk: '',
  startDateString: '',
  endDateString: '',
  fileTypes: [],
})

const extraMetaDataChunk = ref('')
const searchFromDate = ref<Date | null>(null)
const searchToDate = ref<Date | null>(null)
const places = ref<string[]>([])
const photoName = ref('')
const people = ref<string[]>([])
const searchFileTypes = ref<string[]>([])
const searchMetadataKey = ref(0)

const FILE_TYPE_OPTIONS = [
  { title: 'JPEG', value: 'jpeg' },
  { title: 'PNG', value: 'png' },
  { title: 'WebP', value: 'webp' },
  { title: 'MP4', value: 'mp4' },
  { title: 'MOV', value: 'mov' },
]

const folders = ref<Document[]>([])
const photos = ref<Document[]>([])
const videos = ref<Document[]>([])
const loading = ref(false)
const errorMessage = ref('')

const view = ref<PhotosView>('results')
const selectedFolder = ref<Document | null>(null)
const folderPhotos = ref<Document[]>([])
const folderVideos = ref<Document[]>([])
const selectedPhoto = ref<Document | null>(null)
const photoPreviewUrl = ref('')

/** True when photoPreviewUrl is an object URL we created (must revoke). */
const photoPreviewOwned = ref(false)
const photoLoadingFull = ref(false)
const photoZoom = ref(1)
const rotatingPhoto = ref(false)
const photoReturnView = ref<PhotosView>('results')
const downloading = ref(false)
const selectedIsVideo = computed(() => isVideoFileName(selectedPhoto.value?.fileName))

const PHOTO_ZOOM_MIN = 0.5
const PHOTO_ZOOM_MAX = 4
const PHOTO_ZOOM_STEP = 0.25
const photoZoomPercent = computed(() => `${Math.round(photoZoom.value * 100)}%`)

const editFolderDialog = ref(false)
const editFolderSaving = ref(false)
const editFolderError = ref('')
const editFolderMetadataKey = ref(0)
const editPlaces = ref<string[]>([])
const editName = ref('')
const editPeople = ref<string[]>([])
const editFromDate = ref<Date | null>(null)
const editToDate = ref<Date | null>(null)
const editExtraMetaDataChunk = ref('')
const editApplyFromToPhotos = ref(false)
const editDateBaseline = ref<{ from: string; to: string } | null>(null)
const editPhotoDialog = ref(false)
const editPhotoSaving = ref(false)
const editPhotoError = ref('')
const editPhotoMetadataKey = ref(0)
const editPhotoPlaces = ref<string[]>([])
const editPhotoName = ref('')
const editPhotoPeople = ref<string[]>([])
const editPhotoFromDate = ref<Date | null>(null)
const editPhotoToDate = ref<Date | null>(null)
const editPhotoExtraMetaDataChunk = ref('')
const deletingFolder = ref(false)
const deletingPhoto = ref(false)
const selectionMode = ref(false)
const selectedMediaIds = ref<string[]>([])
/** Anchor for Shift+click range select within the folder grid. */
const selectionAnchorId = ref<string | null>(null)
const deletingSelected = ref(false)
const moveDialog = ref(false)
const movingSelected = ref(false)
const moveError = ref('')
const moveTargetFolderName = ref<string | { title?: string; value?: string } | null>('')
const moveAlbumFolders = ref<Document[]>([])
const moveAlbumsLoading = ref(false)
const moveProgress = ref<{ percent: number; moved: number; total: number } | null>(null)

const folderMediaCount = computed(() => folderPhotos.value.length + folderVideos.value.length)
const folderContentsCountLabel = computed(() =>
  folderMediaCountLabel(folderPhotos.value.length, folderVideos.value.length),
)
const selectedMediaCount = computed(() => selectedMediaIds.value.length)

const moveDestinationFolderName = computed(() => {
  const raw = moveTargetFolderName.value
  if (raw && typeof raw === 'object')
    return String(raw.value || raw.title || '').trim()

  return String(raw || '').trim()
})

const moveAlbumOptions = computed(() =>
  moveAlbumFolders.value
    .filter(folder => folder.fileName !== selectedFolder.value?.fileName)
    .map(folder => ({
      title: photoAlbumLabel(folder.fileName, folder.metaDataChunk),
      value: folder.fileName,
      subtitle: folder.fileName !== photoAlbumLabel(folder.fileName, folder.metaDataChunk)
        ? folder.fileName
        : undefined,
    })),
)

const moveIntoExisting = computed(() => {
  const name = moveDestinationFolderName.value
  if (!name)
    return false

  return moveAlbumFolders.value.some(folder => folder.fileName === name)
})

const allFolderMediaSelected = computed(
  () => folderMediaCount.value > 0 && selectedMediaCount.value === folderMediaCount.value,
)

const editDatesChanged = computed(() => {
  if (!editDateBaseline.value)
    return Boolean(editFromDate.value || editToDate.value)

  const fromIso = editFromDate.value ? toIsoDate(editFromDate.value) : ''
  const toIso = editToDate.value ? toIsoDate(editToDate.value) : ''

  return fromIso !== editDateBaseline.value.from || toIso !== editDateBaseline.value.to
})

function syncSearchParams() {
  searchParams.value.startDateString = searchFromDate.value
    ? format(searchFromDate.value, 'dd-MM-yyyy')
    : ''
  searchParams.value.endDateString = searchToDate.value
    ? format(searchToDate.value, 'dd-MM-yyyy')
    : ''
  searchParams.value.metaDataChunk = mergePhotoStaticMetadata(extraMetaDataChunk.value, {
    places: places.value,
    name: photoName.value,
    people: people.value,
  })
  searchParams.value.fileTypes = [...searchFileTypes.value]
}

function clearPhotoPreview() {
  if (photoPreviewUrl.value && photoPreviewOwned.value)
    URL.revokeObjectURL(photoPreviewUrl.value)

  photoPreviewUrl.value = ''
  photoPreviewOwned.value = false
  photoLoadingFull.value = false
  photoZoom.value = 1
}

function setPhotoPreview(url: string, owned: boolean) {
  if (photoPreviewUrl.value && photoPreviewOwned.value && photoPreviewUrl.value !== url)
    URL.revokeObjectURL(photoPreviewUrl.value)

  photoPreviewUrl.value = url
  photoPreviewOwned.value = owned
}

function zoomIn() {
  photoZoom.value = Math.min(PHOTO_ZOOM_MAX, Math.round((photoZoom.value + PHOTO_ZOOM_STEP) * 100) / 100)
}

async function rotateSelectedPhoto(degrees: 90 | -90 | 180) {
  const photo = selectedPhoto.value
  if (!photo?.id || rotatingPhoto.value)
    return

  rotatingPhoto.value = true
  errorMessage.value = ''
  try {
    await photosStore.rotatePhoto(photo.id, degrees)
    if (selectedPhoto.value?.id !== photo.id)
      return

    photoZoom.value = 1

    const previewUrl = await photosStore.getPreviewObjectUrl(photo.id)
    if (selectedPhoto.value?.id === photo.id)
      setPhotoPreview(previewUrl, false)
  }
  catch (error) {
    console.error('Failed to rotate photo:', error)
    if (selectedPhoto.value?.id === photo.id)
      errorMessage.value = axiosErrorMessage(error, 'Could not rotate photo.')
  }
  finally {
    rotatingPhoto.value = false
  }
}

function zoomOut() {
  photoZoom.value = Math.max(PHOTO_ZOOM_MIN, Math.round((photoZoom.value - PHOTO_ZOOM_STEP) * 100) / 100)
}

function resetZoom() {
  photoZoom.value = 1
}

function onVideoPlaybackError() {
  if (!selectedIsVideo.value)
    return

  errorMessage.value
    = 'This video could not be played in the browser (common for some MOV/HEVC files). You can still download it.'
}

async function runSearch() {
  loading.value = true
  errorMessage.value = ''
  syncSearchParams()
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
    fileTypes: [],
  }
  extraMetaDataChunk.value = ''
  searchFromDate.value = null
  searchToDate.value = null
  places.value = []
  photoName.value = ''
  people.value = []
  searchFileTypes.value = []
  searchMetadataKey.value += 1
  runSearch()
}

function goUpload(folderName?: string) {
  if (folderName)
    router.push({ name: 'photos-upload', query: { folder: folderName } })
  else
    router.push({ name: 'photos-upload' })
}

function goUploadToSelectedFolder() {
  const name = selectedFolder.value?.fileName?.trim()
  if (name)
    goUpload(name)
  else
    goUpload()
}

function axiosErrorMessage(error: unknown, fallback: string) {
  if (error && typeof error === 'object' && 'response' in error) {
    const response = (error as {
      response?: {
        data?: { errorName?: string; message?: string } | string
        status?: number
      }
    }).response

    const data = response?.data
    if (typeof data === 'string' && data.trim())
      return data.trim()

    if (data && typeof data === 'object') {
      const named = data.errorName || data.message
      if (named)
        return named
    }

    if (response?.status)
      return `${fallback} (HTTP ${response.status})`
  }

  return fallback
}

function clearMediaSelection() {
  selectionMode.value = false
  selectedMediaIds.value = []
  selectionAnchorId.value = null
  closeMoveDialog()
}

function closeMoveDialog() {
  if (movingSelected.value)
    return

  moveDialog.value = false
  moveError.value = ''
  moveTargetFolderName.value = ''
  movingSelected.value = false
  moveProgress.value = null
}

async function openMoveDialog() {
  if (!selectedMediaIds.value.length || deletingSelected.value || movingSelected.value)
    return

  moveError.value = ''
  moveTargetFolderName.value = ''
  moveDialog.value = true
  moveAlbumsLoading.value = true
  try {
    moveAlbumFolders.value = await photosStore.listAlbumFolders()
  }
  catch (error) {
    console.error('Failed to load albums for move:', error)
    moveError.value = axiosErrorMessage(error, 'Could not load albums.')
  }
  finally {
    moveAlbumsLoading.value = false
  }
}

async function confirmMoveSelectedMedia() {
  const destination = moveDestinationFolderName.value
  if (!selectedMediaIds.value.length || !destination || movingSelected.value)
    return

  if (destination === selectedFolder.value?.fileName) {
    moveError.value = 'Choose a different album than the current folder.'

    return
  }

  movingSelected.value = true
  moveError.value = ''
  errorMessage.value = ''
  moveProgress.value = { percent: 0, moved: 0, total: selectedMediaIds.value.length }
  const ids = [...selectedMediaIds.value]
  let completedCount = 0
  try {
    await photosStore.movePhotos(ids, destination, (progress) => {
      moveProgress.value = {
        percent: progress.percent,
        moved: progress.moved,
        total: progress.total,
      }
      for (const id of progress.batchIds) {
        removeMediaFromLists(id)
        selectedMediaIds.value = selectedMediaIds.value.filter(item => item !== id)
        completedCount++
      }
    })

    syncSelectedFolderDatesFromMedia()
    movingSelected.value = false
    moveProgress.value = null
    clearMediaSelection()
  }
  catch (error) {
    console.error('Failed to move selected media:', error)
    moveError.value = axiosErrorMessage(error, 'Could not move selected items.')
    if (completedCount) {
      moveError.value += ` Moved ${completedCount} of ${ids.length} before the error.`
      syncSelectedFolderDatesFromMedia()
    }
    movingSelected.value = false
  }
}

function isMediaSelected(id: string | number | undefined | null) {
  return id != null && selectedMediaIds.value.includes(String(id))
}

/** Folder grid order: photos first, then videos (matches the UI sections). */
function folderMediaIdsInOrder() {
  return [
    ...folderPhotos.value.map(item => String(item.id)),
    ...folderVideos.value.map(item => String(item.id)),
  ].filter(Boolean)
}

function toggleMediaSelected(id: string | number) {
  const key = String(id)
  if (selectedMediaIds.value.includes(key))
    selectedMediaIds.value = selectedMediaIds.value.filter(item => item !== key)
  else
    selectedMediaIds.value = [...selectedMediaIds.value, key]
}

function selectMediaRange(fromId: string, toId: string) {
  const order = folderMediaIdsInOrder()
  const start = order.indexOf(fromId)
  const end = order.indexOf(toId)
  if (start < 0 || end < 0)
    return

  const [lo, hi] = start <= end ? [start, end] : [end, start]
  const rangeIds = order.slice(lo, hi + 1)
  const selected = new Set(selectedMediaIds.value)
  for (const id of rangeIds)
    selected.add(id)

  selectedMediaIds.value = [...selected]
}

function selectAllFolderMedia() {
  selectedMediaIds.value = folderMediaIdsInOrder()
}

function onFolderMediaClick(media: Document, event?: MouseEvent) {
  if (selectionMode.value) {
    if (media.id == null)
      return

    const key = String(media.id)
    if (event?.shiftKey && selectionAnchorId.value) {
      selectMediaRange(selectionAnchorId.value, key)
      return
    }

    toggleMediaSelected(key)
    selectionAnchorId.value = key

    return
  }

  openPhoto(media, 'folder')
}

async function deleteSelectedMedia() {
  if (!selectedMediaIds.value.length || deletingSelected.value)
    return

  const count = selectedMediaIds.value.length
  const confirmed = confirm(`Are you sure you want to delete ${count} selected item${count === 1 ? '' : 's'}?`)

  if (!confirmed)
    return

  deletingSelected.value = true
  errorMessage.value = ''
  try {
    const ids = [...selectedMediaIds.value]

    await photosStore.deletePhotos(ids)
    for (const id of ids)
      removeMediaFromLists(id)

    syncSelectedFolderDatesFromMedia()
    clearMediaSelection()
  }
  catch (error) {
    console.error('Failed to delete selected media:', error)
    errorMessage.value = axiosErrorMessage(error, 'Could not delete selected items.')
  }
  finally {
    deletingSelected.value = false
  }
}

async function openFolder(folder: Document) {
  loading.value = true
  errorMessage.value = ''
  clearMediaSelection()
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
  errorMessage.value = ''
  clearPhotoPreview()
  selectedPhoto.value = photo
  photoReturnView.value = returnTo
  view.value = 'photo'
  photoLoadingFull.value = true

  const isVideo = isVideoFileName(photo.fileName)

  if (isVideo) {
    try {
      const blob = await photosStore.getVideoPlaybackBlob(photo.id)
      if (selectedPhoto.value?.id !== photo.id)
        return

      setPhotoPreview(URL.createObjectURL(blob), true)
    }
    catch (error) {
      console.error('Failed to open video:', error)
      if (selectedPhoto.value?.id === photo.id)
        errorMessage.value = axiosErrorMessage(error, 'Could not open video.')
    }
    finally {
      if (selectedPhoto.value?.id === photo.id)
        photoLoadingFull.value = false
    }

    return
  }

  // Photos: thumb instantly, then screen-sized preview (not the multi‑MB original).
  if (photo.id != null) {
    try {
      const thumbUrl = await photosStore.getThumbnailObjectUrl(photo.id)
      if (selectedPhoto.value?.id === photo.id && photoLoadingFull.value)
        setPhotoPreview(thumbUrl, false)
    }
    catch {
      // Preview load below is the source of truth.
    }
  }

  try {
    const previewUrl = await photosStore.getPreviewObjectUrl(photo.id)
    if (selectedPhoto.value?.id !== photo.id)
      return

    setPhotoPreview(previewUrl, false)
  }
  catch (error) {
    console.error('Failed to open photo:', error)
    if (selectedPhoto.value?.id === photo.id) {
      errorMessage.value = 'Could not open photo.'
      if (!photoPreviewUrl.value)
        clearPhotoPreview()
    }
  }
  finally {
    if (selectedPhoto.value?.id === photo.id)
      photoLoadingFull.value = false
  }
}

function backToResults() {
  selectedFolder.value = null
  folderPhotos.value = []
  folderVideos.value = []
  selectedPhoto.value = null
  clearPhotoPreview()
  clearMediaSelection()
  editFolderDialog.value = false
  view.value = 'results'
}

function openEditFolder() {
  if (!selectedFolder.value)
    return

  const parsed = parsePhotoStaticMetadata(selectedFolder.value.metaDataChunk)

  editPlaces.value = [...parsed.places]
  editName.value = parsed.name
  editPeople.value = [...parsed.people]
  editFromDate.value = parsed.dateFrom
  editToDate.value = parsed.dateTo
  editExtraMetaDataChunk.value = parsed.extraMetaDataChunk
  editApplyFromToPhotos.value = false
  editDateBaseline.value = {
    from: parsed.dateFrom ? toIsoDate(parsed.dateFrom) : '',
    to: parsed.dateTo ? toIsoDate(parsed.dateTo) : '',
  }
  editFolderError.value = ''
  editFolderMetadataKey.value += 1
  editFolderDialog.value = true
}

function closeEditFolder() {
  editFolderDialog.value = false
  editFolderError.value = ''
}

function buildEditFolderMetaDataChunk() {
  return mergePhotoStaticMetadata(editExtraMetaDataChunk.value, {
    places: editPlaces.value,
    name: editName.value,
    people: editPeople.value,
    dateFrom: editFromDate.value,
    dateTo: editToDate.value,
  })
}

function mediaLabel(media: Document | null | undefined) {
  if (!media)
    return selectedIsVideo.value ? 'this video' : 'this photo'

  return photoMediaLabel(
    media.fileName,
    media.metaDataChunk,
    selectedFolder.value?.fileName,
    selectedFolder.value?.metaDataChunk,
  )
}

function openEditPhoto() {
  if (!selectedPhoto.value)
    return

  const parsed = parsePhotoStaticMetadata(selectedPhoto.value.metaDataChunk)

  editPhotoPlaces.value = [...parsed.places]
  editPhotoName.value = parsed.name
  editPhotoPeople.value = [...parsed.people]
  editPhotoFromDate.value = parsed.dateFrom
  editPhotoToDate.value = parsed.dateTo
  editPhotoExtraMetaDataChunk.value = parsed.extraMetaDataChunk
  editPhotoError.value = ''
  editPhotoMetadataKey.value += 1
  editPhotoDialog.value = true
}

function closeEditPhoto() {
  editPhotoDialog.value = false
  editPhotoError.value = ''
}

function buildEditPhotoMetaDataChunk() {
  return mergePhotoStaticMetadata(editPhotoExtraMetaDataChunk.value, {
    places: editPhotoPlaces.value,
    name: editPhotoName.value,
    people: editPhotoPeople.value,
    dateFrom: editPhotoFromDate.value,
    dateTo: editPhotoToDate.value,
  })
}

function replaceMediaInLists(updated: Document) {
  const id = String(updated.id)
  const patch = (list: Document[]) => {
    const index = list.findIndex(item => String(item.id) === id)
    if (index >= 0)
      list[index] = { ...list[index], ...updated }
  }

  patch(photos.value)
  patch(videos.value)
  patch(folderPhotos.value)
  patch(folderVideos.value)
}

async function saveEditPhoto() {
  if (!selectedPhoto.value?.id)
    return

  editPhotoSaving.value = true
  editPhotoError.value = ''
  try {
    const metaDataChunk = buildEditPhotoMetaDataChunk()
    const updated = await photosStore.updatePhoto(selectedPhoto.value.id, metaDataChunk)

    selectedPhoto.value = {
      ...selectedPhoto.value,
      ...updated,
      metaDataChunk: updated.metaDataChunk ?? metaDataChunk,
    }
    replaceMediaInLists(selectedPhoto.value)
    syncSelectedFolderDatesFromMedia()
    editPhotoDialog.value = false
  }
  catch (error) {
    console.error('Failed to update photo:', error)
    editPhotoError.value = axiosErrorMessage(
      error,
      selectedIsVideo.value ? 'Could not save video.' : 'Could not save photo.',
    )
  }
  finally {
    editPhotoSaving.value = false
  }
}

async function saveEditFolder() {
  if (!selectedFolder.value?.id)
    return

  editFolderSaving.value = true
  editFolderError.value = ''
  try {
    const metaDataChunk = buildEditFolderMetaDataChunk()
    const applyDates = editApplyFromToPhotos.value && Boolean(editFromDate.value || editToDate.value)

    const updated = await photosStore.updateFolder(
      selectedFolder.value.id,
      metaDataChunk,
      applyDates,
    )

    selectedFolder.value = {
      ...selectedFolder.value,
      ...updated,
      metaDataChunk: updated.metaDataChunk ?? metaDataChunk,
    }

    const index = folders.value.findIndex(item => String(item.id) === String(selectedFolder.value?.id))
    if (index >= 0)
      folders.value[index] = { ...folders.value[index], ...selectedFolder.value }

    if (applyDates) {
      const media = await photosStore.listFolderPhotos(selectedFolder.value)

      folderPhotos.value = media.photos ?? []
      folderVideos.value = media.videos ?? []
    }

    editFolderDialog.value = false
  }
  catch (error) {
    console.error('Failed to update folder:', error)
    editFolderError.value = axiosErrorMessage(error, 'Could not save folder.')
  }
  finally {
    editFolderSaving.value = false
  }
}

async function deleteSelectedFolder() {
  if (!selectedFolder.value?.id || deletingFolder.value)
    return

  const label = photoAlbumLabel(selectedFolder.value.fileName, selectedFolder.value.metaDataChunk)
    || selectedFolder.value.fileName
    || 'this folder'

  const confirmed = confirm(
    `Are you sure you want to delete folder "${label}"? This will also delete all photos and videos in this folder.`,
  )

  if (!confirmed)
    return

  deletingFolder.value = true
  errorMessage.value = ''
  try {
    const folderId = selectedFolder.value.id

    await photosStore.deleteFolder(folderId)

    folders.value = folders.value.filter(item => String(item.id) !== String(folderId))
    backToResults()
  }
  catch (error) {
    console.error('Failed to delete folder:', error)
    errorMessage.value = axiosErrorMessage(error, 'Could not delete folder.')
  }
  finally {
    deletingFolder.value = false
  }
}

function removeMediaFromLists(mediaId: string | number) {
  const id = String(mediaId)

  photos.value = photos.value.filter(item => String(item.id) !== id)
  videos.value = videos.value.filter(item => String(item.id) !== id)
  folderPhotos.value = folderPhotos.value.filter(item => String(item.id) !== id)
  folderVideos.value = folderVideos.value.filter(item => String(item.id) !== id)
}

function syncSelectedFolderDatesFromMedia() {
  if (!selectedFolder.value)
    return

  const range = albumDateRangeFromMedia([...folderPhotos.value, ...folderVideos.value])
  const metaDataChunk = mergePhotoDatesIntoChunk(selectedFolder.value.metaDataChunk, range)

  selectedFolder.value = {
    ...selectedFolder.value,
    metaDataChunk,
  }

  const index = folders.value.findIndex(item => String(item.id) === String(selectedFolder.value?.id))
  if (index >= 0)
    folders.value[index] = { ...folders.value[index], ...selectedFolder.value }
}

async function deleteSelectedPhoto() {
  if (!selectedPhoto.value?.id || deletingPhoto.value)
    return

  const label = mediaLabel(selectedPhoto.value)
  const confirmed = confirm(`Are you sure you want to delete "${label}"?`)

  if (!confirmed)
    return

  deletingPhoto.value = true
  errorMessage.value = ''
  try {
    const mediaId = selectedPhoto.value.id

    await photosStore.deletePhoto(mediaId)
    removeMediaFromLists(mediaId)
    syncSelectedFolderDatesFromMedia()
    backFromPhoto()
  }
  catch (error) {
    console.error('Failed to delete photo:', error)
    errorMessage.value = axiosErrorMessage(
      error,
      selectedIsVideo.value ? 'Could not delete video.' : 'Could not delete photo.',
    )
  }
  finally {
    deletingPhoto.value = false
  }
}

function backFromPhoto() {
  editPhotoDialog.value = false
  editPhotoError.value = ''
  selectedPhoto.value = null
  clearPhotoPreview()
  view.value = photoReturnView.value
}

async function downloadPhoto() {
  if (!selectedPhoto.value?.id || !selectedPhoto.value.fileName || downloading.value)
    return

  downloading.value = true
  try {
    const blob = await photosStore.getPhotoBlob(
      selectedPhoto.value.id,
      selectedPhoto.value.fileName,
    )

    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')

    link.href = url
    link.download = selectedPhoto.value.fileName
    link.click()
    URL.revokeObjectURL(url)
  }
  catch (error) {
    console.error('Failed to download photo:', error)
    errorMessage.value = selectedIsVideo.value ? 'Could not download video.' : 'Could not download photo.'
  }
  finally {
    downloading.value = false
  }
}

/** Open the album named in ?folder=, e.g. from the upload success link. */
async function openFolderFromQuery() {
  const name = typeof route.query.folder === 'string' ? route.query.folder.trim() : ''
  if (!name)
    return

  try {
    const folder = (await photosStore.listAlbumFolders()).find(item => item.fileName === name)
    if (folder)
      await openFolder(folder)
    else
      errorMessage.value = `Folder "${name}" was not found.`
  }
  catch (error) {
    console.error('Failed to open linked folder:', error)
    errorMessage.value = axiosErrorMessage(error, 'Could not open folder.')
  }
}

onMounted(async () => {
  await runSearch()
  await openFolderFromQuery()
})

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
          <VCol
            cols="12"
            md="6"
          >
            <VSelect
              v-model="searchFileTypes"
              :items="FILE_TYPE_OPTIONS"
              label="Type"
              multiple
              chips
              closable-chips
              clearable
              hide-details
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
            <label class="text-caption mb-1 d-inline-block">Places, name & people</label>
            <PhotoStaticMetadataFields
              v-model:places="places"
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
        Results
      </VCardTitle>
      <VCardText>
        <div
          v-if="loading"
          class="text-medium-emphasis"
        >
          Loading…
        </div>
        <div
          v-else-if="folders.length === 0 && photos.length === 0 && videos.length === 0"
          class="text-medium-emphasis"
        >
          No folders, photos, or videos found.
        </div>
        <template v-else>
          <div
            v-if="folders.length"
            class="mb-6"
          >
            <h3 class="text-h6 mb-3">
              Folders
            </h3>
            <div class="photo-results-grid">
              <button
                v-for="folder in folders"
                :key="String(folder.id)"
                type="button"
                class="photo-folder-tile"
                @click="openFolder(folder)"
              >
                <VTooltip
                  activator="parent"
                  location="top"
                >
                  <div
                    v-for="line in photoAlbumHoverLines(folder.fileName, folder.metaDataChunk)"
                    :key="line"
                  >
                    {{ line }}
                  </div>
                </VTooltip>
                <VIcon
                  icon="ri-folder-line"
                  size="28"
                  class="mb-1"
                />
                <div class="photo-folder-tile__name">
                  {{ photoAlbumLabel(folder.fileName, folder.metaDataChunk) }}
                </div>
                <div
                  v-if="folderMediaCountLabel(folder.photoCount, folder.videoCount)"
                  class="photo-folder-tile__count"
                >
                  {{ folderMediaCountLabel(folder.photoCount, folder.videoCount) }}
                </div>
                <div
                  v-if="photoDateLabel(folder.metaDataChunk)"
                  class="photo-folder-tile__date"
                >
                  {{ photoDateLabel(folder.metaDataChunk) }}
                </div>
              </button>
            </div>
          </div>

          <div
            v-if="photos.length"
            class="mb-6"
          >
            <h3 class="text-h6 mb-3">
              Photos
            </h3>
            <div class="photo-results-grid">
              <button
                v-for="photo in photos"
                :key="String(photo.id)"
                type="button"
                class="photo-thumb"
                @click="openPhoto(photo, 'results')"
              >
                <PhotoThumbnail
                  :photo-id="photo.id"
                  :alt="photoMediaLabel(photo.fileName, photo.metaDataChunk)"
                  :title="photoMediaLabel(photo.fileName, photo.metaDataChunk)"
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
            <div class="photo-results-grid">
              <button
                v-for="video in videos"
                :key="String(video.id)"
                type="button"
                class="photo-thumb"
                :title="photoMediaLabel(video.fileName, video.metaDataChunk)"
                @click="openPhoto(video, 'results')"
              >
                <PhotoThumbnail
                  :photo-id="video.id"
                  :alt="photoMediaLabel(video.fileName, video.metaDataChunk)"
                  :title="photoMediaLabel(video.fileName, video.metaDataChunk)"
                  show-play-badge
                />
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
        <span>
          {{ photoAlbumLabel(selectedFolder?.fileName, selectedFolder?.metaDataChunk) }}
          <VTooltip
            activator="parent"
            location="top"
          >
            <div
              v-for="line in photoAlbumHoverLines(selectedFolder?.fileName, selectedFolder?.metaDataChunk)"
              :key="line"
            >
              {{ line }}
            </div>
          </VTooltip>
        </span>
        <div class="d-flex flex-wrap gap-2">
          <VBtn
            v-if="!selectionMode"
            variant="tonal"
            prepend-icon="ri-checkbox-multiple-line"
            :disabled="loading || folderMediaCount === 0"
            @click="selectionMode = true"
          >
            Select
          </VBtn>
          <template v-else>
            <VBtn
              variant="tonal"
              :disabled="folderMediaCount === 0 || deletingSelected || movingSelected"
              @click="allFolderMediaSelected ? (selectedMediaIds = []) : selectAllFolderMedia()"
            >
              {{ allFolderMediaSelected ? 'Clear' : 'Select all' }}
            </VBtn>
            <VBtn
              variant="tonal"
              prepend-icon="ri-folder-transfer-line"
              :loading="movingSelected"
              :disabled="selectedMediaCount === 0 || loading || deletingSelected"
              @click="openMoveDialog"
            >
              Move{{ selectedMediaCount ? ` (${selectedMediaCount})` : '' }}
            </VBtn>
            <VBtn
              color="error"
              variant="tonal"
              prepend-icon="ri-delete-bin-line"
              :loading="deletingSelected"
              :disabled="selectedMediaCount === 0 || loading || movingSelected"
              @click="deleteSelectedMedia"
            >
              Delete{{ selectedMediaCount ? ` (${selectedMediaCount})` : '' }}
            </VBtn>
            <VBtn
              variant="text"
              :disabled="deletingSelected || movingSelected"
              @click="clearMediaSelection"
            >
              Cancel
            </VBtn>
          </template>
          <VBtn
            variant="tonal"
            prepend-icon="ri-upload-2-line"
            :disabled="selectionMode"
            @click="goUploadToSelectedFolder"
          >
            Upload here
          </VBtn>
          <VBtn
            variant="tonal"
            prepend-icon="ri-edit-line"
            :disabled="selectionMode"
            @click="openEditFolder"
          >
            Edit
          </VBtn>
          <VBtn
            color="error"
            variant="tonal"
            prepend-icon="ri-delete-bin-line"
            :loading="deletingFolder"
            :disabled="loading || editFolderSaving || selectionMode"
            @click="deleteSelectedFolder"
          >
            Delete folder
          </VBtn>
          <VBtn
            variant="tonal"
            prepend-icon="ri-arrow-left-line"
            @click="backToResults"
          >
            Back to results
          </VBtn>
        </div>
      </VCardTitle>
      <VCardText>
        <div
          v-if="!loading && (folderContentsCountLabel || photoDateLabel(selectedFolder?.metaDataChunk))"
          class="text-caption text-medium-emphasis mb-3"
        >
          <template v-if="folderContentsCountLabel">{{ folderContentsCountLabel }}</template>
          <template v-if="folderContentsCountLabel && photoDateLabel(selectedFolder?.metaDataChunk)"> · </template>
          <template v-if="photoDateLabel(selectedFolder?.metaDataChunk)">
            {{ photoDateLabel(selectedFolder?.metaDataChunk) }}
          </template>
        </div>
        <div
          v-if="selectionMode"
          class="text-caption text-medium-emphasis mb-3"
        >
          Click items to select, Shift+click for a range, then Move or Delete.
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
            <div class="photo-results-grid">
              <button
                v-for="photo in folderPhotos"
                :key="String(photo.id)"
                type="button"
                class="photo-thumb"
                :class="{ 'photo-thumb--selected': isMediaSelected(photo.id) }"
                @click="onFolderMediaClick(photo, $event)"
              >
                <span
                  v-if="selectionMode"
                  class="photo-thumb__check"
                  aria-hidden="true"
                >
                  <VIcon
                    :icon="isMediaSelected(photo.id) ? 'ri-checkbox-circle-fill' : 'ri-checkbox-blank-circle-line'"
                    size="22"
                  />
                </span>
                <PhotoThumbnail
                  :photo-id="photo.id"
                  :alt="photoMediaLabel(photo.fileName, photo.metaDataChunk, selectedFolder?.fileName, selectedFolder?.metaDataChunk)"
                  :title="photoMediaLabel(photo.fileName, photo.metaDataChunk, selectedFolder?.fileName, selectedFolder?.metaDataChunk)"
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
            <div class="photo-results-grid">
              <button
                v-for="video in folderVideos"
                :key="String(video.id)"
                type="button"
                class="photo-thumb"
                :class="{ 'photo-thumb--selected': isMediaSelected(video.id) }"
                :title="photoMediaLabel(video.fileName, video.metaDataChunk, selectedFolder?.fileName, selectedFolder?.metaDataChunk)"
                @click="onFolderMediaClick(video, $event)"
              >
                <span
                  v-if="selectionMode"
                  class="photo-thumb__check"
                  aria-hidden="true"
                >
                  <VIcon
                    :icon="isMediaSelected(video.id) ? 'ri-checkbox-circle-fill' : 'ri-checkbox-blank-circle-line'"
                    size="22"
                  />
                </span>
                <PhotoThumbnail
                  :photo-id="video.id"
                  :alt="photoMediaLabel(video.fileName, video.metaDataChunk, selectedFolder?.fileName, selectedFolder?.metaDataChunk)"
                  :title="photoMediaLabel(video.fileName, video.metaDataChunk, selectedFolder?.fileName, selectedFolder?.metaDataChunk)"
                  show-play-badge
                />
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
        <span>{{ mediaLabel(selectedPhoto) }}</span>
        <div class="d-flex flex-wrap gap-2">
          <template v-if="!selectedIsVideo">
            <VBtn
              variant="tonal"
              icon="ri-zoom-out-line"
              :disabled="photoZoom <= PHOTO_ZOOM_MIN"
              aria-label="Zoom out"
              @click="zoomOut"
            />
            <VBtn
              variant="text"
              class="px-2"
              :disabled="photoZoom === 1"
              @click="resetZoom"
            >
              {{ photoZoomPercent }}
            </VBtn>
            <VBtn
              variant="tonal"
              icon="ri-zoom-in-line"
              :disabled="photoZoom >= PHOTO_ZOOM_MAX"
              aria-label="Zoom in"
              @click="zoomIn"
            />
            <VBtn
              variant="tonal"
              icon="ri-anticlockwise-line"
              :loading="rotatingPhoto"
              :disabled="!selectedPhoto?.id || rotatingPhoto"
              aria-label="Rotate left"
              title="Rotate left"
              @click="rotateSelectedPhoto(-90)"
            />
            <VBtn
              variant="tonal"
              icon="ri-clockwise-line"
              :loading="rotatingPhoto"
              :disabled="!selectedPhoto?.id || rotatingPhoto"
              aria-label="Rotate right"
              title="Rotate right"
              @click="rotateSelectedPhoto(90)"
            />
          </template>
          <VBtn
            variant="tonal"
            prepend-icon="ri-edit-line"
            :disabled="!selectedPhoto?.id || editPhotoSaving"
            @click="openEditPhoto"
          >
            Edit
          </VBtn>
          <VBtn
            color="primary"
            prepend-icon="ri-download-line"
            :loading="downloading"
            :disabled="!selectedPhoto?.id"
            @click="downloadPhoto"
          >
            Download
          </VBtn>
          <VBtn
            color="error"
            variant="tonal"
            prepend-icon="ri-delete-bin-line"
            :loading="deletingPhoto"
            :disabled="loading || downloading || editPhotoSaving"
            @click="deleteSelectedPhoto"
          >
            Delete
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
        <p
          v-if="selectedPhoto?.fileName && mediaLabel(selectedPhoto) !== selectedPhoto.fileName"
          class="text-caption text-medium-emphasis mb-2"
        >
          Original file: {{ selectedPhoto.fileName }}
        </p>
        <div
          v-if="photoDateLabel(selectedPhoto?.metaDataChunk)"
          class="text-caption text-medium-emphasis mb-3"
        >
          {{ photoDateLabel(selectedPhoto?.metaDataChunk) }}
        </div>
        <div
          v-if="photoLoadingFull"
          class="text-caption text-medium-emphasis mb-2"
        >
          {{ selectedIsVideo
            ? 'Preparing video for browser playback (first open of a MOV can take a minute)…'
            : (photoPreviewUrl ? 'Loading sharper preview…' : 'Loading…') }}
        </div>
        <div
          v-if="errorMessage && view === 'photo'"
          class="text-error mb-2"
        >
          {{ errorMessage }}
        </div>
        <div
          v-if="photoPreviewUrl || photoLoadingFull"
          class="photo-preview"
          :class="{ 'photo-preview--zoomed': !selectedIsVideo && photoZoom !== 1 }"
        >
          <video
            v-if="photoPreviewUrl && selectedIsVideo"
            :src="photoPreviewUrl"
            class="photo-preview__video"
            controls
            playsinline
            preload="metadata"
            @error="onVideoPlaybackError"
          />
          <img
            v-else-if="photoPreviewUrl"
            :src="photoPreviewUrl"
            :alt="mediaLabel(selectedPhoto)"
            class="photo-preview__image"
            :style="photoZoom === 1
              ? undefined
              : {
                maxWidth: `${photoZoom * 100}%`,
                width: `${photoZoom * 100}%`,
                maxHeight: 'none',
              }"
          >
        </div>
      </VCardText>
    </VCard>

    <VDialog
      v-model="moveDialog"
      max-width="520px"
      persistent
    >
      <VCard title="Move to album">
        <VCardText>
          <p class="text-body-2 mb-3">
            Move {{ selectedMediaCount }} selected item{{ selectedMediaCount === 1 ? '' : 's' }} to an
            existing album or a new folder name.
          </p>
          <VCombobox
            v-model="moveTargetFolderName"
            :items="moveAlbumOptions"
            item-title="title"
            item-value="value"
            :return-object="false"
            :loading="moveAlbumsLoading"
            :disabled="movingSelected"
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
            v-if="moveDestinationFolderName && !movingSelected"
            class="text-caption text-medium-emphasis mt-3 mb-0"
          >
            <template v-if="moveIntoExisting">
              Items will be moved into <strong>{{ moveDestinationFolderName }}</strong>.
            </template>
            <template v-else>
              A new album named <strong>{{ moveDestinationFolderName }}</strong> will be created.
            </template>
          </p>
          <div
            v-if="movingSelected && moveProgress"
            class="mt-4"
          >
            <div class="d-flex justify-space-between text-caption mb-1">
              <span>Moving…</span>
              <span>{{ moveProgress.moved }} / {{ moveProgress.total }} · {{ moveProgress.percent }}%</span>
            </div>
            <VProgressLinear
              :model-value="moveProgress.percent"
              color="primary"
              height="8"
              rounded
            />
          </div>
          <VAlert
            v-if="moveError"
            type="error"
            class="mt-4"
            variant="tonal"
          >
            {{ moveError }}
          </VAlert>
        </VCardText>
        <VCardText>
          <div class="d-flex gap-4 justify-end">
            <VBtn
              variant="outlined"
              :disabled="movingSelected"
              @click="closeMoveDialog"
            >
              Cancel
            </VBtn>
            <VBtn
              color="primary"
              :loading="movingSelected && !moveProgress"
              :disabled="!moveDestinationFolderName || moveAlbumsLoading || movingSelected"
              @click="confirmMoveSelectedMedia"
            >
              {{ movingSelected && moveProgress ? `${moveProgress.percent}%` : 'Move' }}
            </VBtn>
          </div>
        </VCardText>
      </VCard>
    </VDialog>

    <VDialog
      v-model="editFolderDialog"
      max-width="900px"
      persistent
    >
      <VCard title="Edit folder">
        <VCardText>
          <p
            v-if="selectedFolder?.fileName"
            class="text-caption text-medium-emphasis mb-4"
          >
            Original folder: {{ selectedFolder.fileName }}
          </p>

          <div class="mb-4">
            <h3 class="text-subtitle-1 mb-2">
              Folder dates
            </h3>
            <p class="text-caption text-medium-emphasis mb-3">
              From only = a single day. Change From/To and tick apply below to stamp every photo/video with the From date.
            </p>
            <VRow>
              <VCol
                cols="12"
                md="4"
              >
                <label class="text-caption mb-1 d-inline-block">From</label>
                <AppDatePicker
                  v-model="editFromDate"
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
                  v-model="editToDate"
                  class="w-100"
                  show-icon
                />
              </VCol>
            </VRow>
            <VCheckbox
              v-model="editApplyFromToPhotos"
              class="mt-2"
              hide-details
              :disabled="!editFromDate && !editToDate"
              label="Apply From date to all photos and videos in this folder"
            />
            <p
              v-if="editDatesChanged && !editApplyFromToPhotos"
              class="text-caption text-medium-emphasis mt-1 mb-0"
            >
              Dates will update on the folder only unless you apply them to media.
            </p>
          </div>

          <div class="mb-4">
            <h3 class="text-subtitle-1 mb-2">
              Places, name & people
            </h3>
            <PhotoStaticMetadataFields
              v-model:places="editPlaces"
              v-model:name="editName"
              v-model:people="editPeople"
            />
          </div>

          <div class="mb-2">
            <h3 class="text-subtitle-1 mb-2">
              Other metadata (optional)
            </h3>
            <MetadataEditor
              :key="`photo-folder-edit-meta-${editFolderMetadataKey}`"
              v-model="editExtraMetaDataChunk"
            />
          </div>

          <VAlert
            v-if="editFolderError"
            type="error"
            class="mt-4"
            variant="tonal"
          >
            {{ editFolderError }}
          </VAlert>
        </VCardText>

        <VCardText>
          <div class="d-flex gap-4 justify-end">
            <VBtn
              variant="outlined"
              :disabled="editFolderSaving"
              @click="closeEditFolder"
            >
              Cancel
            </VBtn>
            <VBtn
              color="success"
              :loading="editFolderSaving"
              @click="saveEditFolder"
            >
              Save
            </VBtn>
          </div>
        </VCardText>
      </VCard>
    </VDialog>

    <VDialog
      v-model="editPhotoDialog"
      max-width="900px"
      persistent
    >
      <VCard :title="selectedIsVideo ? 'Edit video' : 'Edit photo'">
        <VCardText>
          <p
            v-if="selectedPhoto?.fileName"
            class="text-caption text-medium-emphasis mb-4"
          >
            Original file: {{ selectedPhoto.fileName }}
          </p>

          <div class="mb-4">
            <h3 class="text-subtitle-1 mb-2">
              Dates
            </h3>
            <VRow>
              <VCol
                cols="12"
                md="4"
              >
                <label class="text-caption mb-1 d-inline-block">From</label>
                <AppDatePicker
                  v-model="editPhotoFromDate"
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
                  v-model="editPhotoToDate"
                  class="w-100"
                  show-icon
                />
              </VCol>
            </VRow>
          </div>

          <div class="mb-4">
            <h3 class="text-subtitle-1 mb-2">
              Places, name & people
            </h3>
            <PhotoStaticMetadataFields
              v-model:places="editPhotoPlaces"
              v-model:name="editPhotoName"
              v-model:people="editPhotoPeople"
            />
          </div>

          <div class="mb-2">
            <h3 class="text-subtitle-1 mb-2">
              Other metadata (optional)
            </h3>
            <MetadataEditor
              :key="`photo-edit-meta-${editPhotoMetadataKey}`"
              v-model="editPhotoExtraMetaDataChunk"
            />
          </div>

          <VAlert
            v-if="editPhotoError"
            type="error"
            class="mt-4"
            variant="tonal"
          >
            {{ editPhotoError }}
          </VAlert>
        </VCardText>

        <VCardText>
          <div class="d-flex gap-4 justify-end">
            <VBtn
              variant="outlined"
              :disabled="editPhotoSaving"
              @click="closeEditPhoto"
            >
              Cancel
            </VBtn>
            <VBtn
              color="success"
              :loading="editPhotoSaving"
              @click="saveEditPhoto"
            >
              Save
            </VBtn>
          </div>
        </VCardText>
      </VCard>
    </VDialog>
  </div>
</template>

<style scoped>
.photo-results-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
}

.photo-folder-tile {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  width: 100%;
  min-height: 88px;
  padding: 12px;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 6px;
  background: transparent;
  text-align: left;
  cursor: pointer;
  color: inherit;
}

.photo-folder-tile__name {
  font-size: 0.875rem;
  line-height: 1.25rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 100%;
}

.photo-folder-tile__count,
.photo-folder-tile__date {
  margin-top: 4px;
  font-size: 0.75rem;
  line-height: 1rem;
  opacity: 0.7;
}

.photo-folder-tile__date {
  margin-top: 2px;
}

.photo-thumb {
  position: relative;
  width: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  text-align: left;
  cursor: pointer;
}

.photo-thumb--selected .photo-thumb__image,
.photo-thumb--selected .photo-thumb__placeholder {
  outline: 2px solid rgb(var(--v-theme-primary));
  outline-offset: 2px;
}

.photo-thumb__check {
  position: absolute;
  top: 6px;
  left: 6px;
  z-index: 1;
  display: flex;
  color: rgb(var(--v-theme-primary));
  background: rgba(var(--v-theme-surface), 0.85);
  border-radius: 999px;
}

.photo-thumb__image {
  border-radius: 4px;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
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
  align-items: flex-start;
  width: 100%;
  max-height: min(75vh, 960px);
  overflow: auto;
}

.photo-preview--zoomed {
  cursor: grab;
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
