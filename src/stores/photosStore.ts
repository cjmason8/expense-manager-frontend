import axios from 'axios'
import { computed, ref } from 'vue'

import { useAuthStore } from '@/stores/authStore'
import type { Document } from '@/types/document'
import type { PhotoSearchParams, PhotoSearchResults } from '@/types/photo'
import { photoUploadErrorMessage } from '@/utils/photoUploadError'

const jsonHeaders = {
  'Content-Type': 'application/json',
  'Accept': 'application/json',
}

export interface PhotoUploadProgress {
  percent: number
  loadedBytes: number
  totalBytes: number
  batchIndex: number
  batchCount: number
  phase: 'uploading' | 'processing'
}

export type PhotoUploadStatus = 'idle' | 'uploading' | 'success' | 'error'

export const usePhotosStore = defineStore('photos', () => {
  const uploadStatus = ref<PhotoUploadStatus>('idle')
  const uploadProgress = ref<PhotoUploadProgress | null>(null)
  const uploadMessage = ref('')
  const uploadFileCount = ref(0)
  const isUploading = computed(() => uploadStatus.value === 'uploading')

  const clearUploadFeedback = () => {
    if (uploadStatus.value === 'uploading')
      return

    uploadStatus.value = 'idle'
    uploadProgress.value = null
    uploadMessage.value = ''
    uploadFileCount.value = 0
  }

  const search = async (params: PhotoSearchParams) => {
    const response = await axios.post(
      '/photos/search',
      {
        keyWords: params.keyWords || '',
        metaDataChunk: params.metaDataChunk || '',
        startDateString: params.startDateString || '',
        endDateString: params.endDateString || '',
      },
      { headers: jsonHeaders },
    )

    return response.data as PhotoSearchResults
  }

  /**
   * Keep each multipart request under common front-proxy caps (often ~32MB).
   * App nginx/Spring allow 250MB, but an outer reverse proxy may reject earlier with 413.
   */
  const UPLOAD_BATCH_MAX_FILES = 4
  const UPLOAD_BATCH_MAX_BYTES = 18 * 1024 * 1024
  const UPLOAD_TIMEOUT_MS = 10 * 60 * 1000

  const buildUploadBatches = (files: File[], relativePaths: string[]) => {
    const batches: { files: File[]; relativePaths: string[] }[] = []
    let batchFiles: File[] = []
    let batchPaths: string[] = []
    let batchBytes = 0

    const flush = () => {
      if (!batchFiles.length)
        return

      batches.push({ files: batchFiles, relativePaths: batchPaths })
      batchFiles = []
      batchPaths = []
      batchBytes = 0
    }

    for (let i = 0; i < files.length; i++) {
      const file = files[i]
      const path = relativePaths[i] ?? file.name
      const fileBytes = file.size || 0

      // Oversized single files still go alone; anything already in the batch must flush first.
      if (batchFiles.length > 0
        && (batchFiles.length >= UPLOAD_BATCH_MAX_FILES || batchBytes + fileBytes > UPLOAD_BATCH_MAX_BYTES))
        flush()

      batchFiles.push(file)
      batchPaths.push(path)
      batchBytes += fileBytes

      // A single file at/over the batch limit should not absorb the next photo.
      if (fileBytes >= UPLOAD_BATCH_MAX_BYTES)
        flush()
    }

    flush()

    return batches
  }

  /**
   * After the request body is fully sent, proxies often idle-timeout while the
   * server finishes saving (ALB ~60s) and return network errors or 408/502/504.
   * The batch is usually already saved — continue so later batches still run.
   */
  const isLikelyPostUploadDrop = (error: unknown) => {
    if (!error || typeof error !== 'object')
      return false

    const err = error as {
      code?: string
      message?: string
      response?: { status?: number }
    }

    const status = err.response?.status
    if (status === 408 || status === 502 || status === 503 || status === 504)
      return true

    // Axios may still expose a status-less response object for some resets.
    if (err.response && status == null)
      return true

    if (err.response)
      return false

    const message = (err.message || '').toLowerCase()

    return err.code === 'ERR_NETWORK'
      || err.code === 'ECONNABORTED'
      || message.includes('network error')
      || message.includes('err_network')
      || message.includes('timeout')
  }

  const uploadBatch = async (
    files: File[],
    relativePaths: string[],
    metaDataChunk?: string,
    applyFolderFromToPhotos = false,
    onBatchProgress?: (loaded: number, total: number) => void,
  ) => {
    const formData = new FormData()

    files.forEach(file => formData.append('files', file))
    relativePaths.forEach(path => formData.append('relativePaths', path))
    if (metaDataChunk)
      formData.append('metaDataChunk', metaDataChunk)
    if (applyFolderFromToPhotos)
      formData.append('applyFolderFromToPhotos', 'true')

    let bytesFullySent = false
    const fileBytesTotal = files.reduce((sum, file) => sum + (file.size || 0), 0)

    try {
      const response = await axios.post('/photos/upload', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: UPLOAD_TIMEOUT_MS,
        onUploadProgress: event => {
          const total = event.total && event.total > 0
            ? event.total
            : fileBytesTotal

          const loaded = event.loaded || 0

          // Multipart framing can make loaded lag file-size totals slightly.
          if ((total > 0 && loaded >= total * 0.98)
            || (fileBytesTotal > 0 && loaded >= fileBytesTotal))
            bytesFullySent = true

          onBatchProgress?.(loaded, total)
        },
      })

      return response.data as Document[]
    }
    catch (error) {
      if (bytesFullySent && isLikelyPostUploadDrop(error)) {
        console.warn('Upload batch response dropped after bytes were sent; continuing.', error)

        return []
      }

      throw error
    }
  }

  const runUpload = async (
    files: File[],
    relativePaths: string[],
    metaDataChunk?: string,
    applyFolderFromToPhotos = false,
    onProgress?: (progress: PhotoUploadProgress) => void,
  ) => {
    const batches = buildUploadBatches(files, relativePaths)
    const uploaded: Document[] = []

    const batchByteTotals = batches.map(batch =>
      batch.files.reduce((sum, file) => sum + (file.size || 0), 0),
    )

    const totalBytes = batchByteTotals.reduce((sum, size) => sum + size, 0) || 1
    let completedBytes = 0
    let assumedSavedAfterAbort = 0

    const emit = (
      loadedInBatch: number,
      batchTotal: number,
      batchIndex: number,
      phase: PhotoUploadProgress['phase'],
    ) => {
      if (!onProgress)
        return

      const cappedLoaded = Math.min(Math.max(loadedInBatch, 0), batchTotal || loadedInBatch)
      const loadedBytes = Math.min(completedBytes + cappedLoaded, totalBytes)
      const percent = Math.min(100, Math.round((loadedBytes / totalBytes) * 100))

      onProgress({
        percent,
        loadedBytes,
        totalBytes,
        batchIndex,
        batchCount: batches.length,
        phase,
      })
    }

    const auth = useAuthStore()

    for (let i = 0; i < batches.length; i++) {
      const batch = batches[i]
      const batchTotal = batchByteTotals[i] || 1

      // Access tokens expire (~1h); long folder uploads outlive a single JWT.
      await auth.refreshSession()

      emit(0, batchTotal, i + 1, 'uploading')

      const batchResult = await uploadBatch(
        batch.files,
        batch.relativePaths,
        metaDataChunk,
        applyFolderFromToPhotos,
        (loaded, total) => {
          const effectiveTotal = total > 0 ? total : batchTotal
          if (loaded >= effectiveTotal)
            emit(effectiveTotal, effectiveTotal, i + 1, 'processing')
          else
            emit(loaded, effectiveTotal, i + 1, 'uploading')
        },
      )

      completedBytes += batchTotal
      emit(0, batchTotal, i + 1, 'processing')
      if (batchResult.length)
        uploaded.push(...batchResult)
      else
        assumedSavedAfterAbort += batch.files.length
    }

    onProgress?.({
      percent: 100,
      loadedBytes: totalBytes,
      totalBytes,
      batchIndex: batches.length,
      batchCount: batches.length,
      phase: 'processing',
    })

    return {
      uploaded,
      assumedSavedAfterAbort,
    }
  }

  /**
   * Starts an upload owned by the store so progress survives leaving the Upload page.
   * Only one upload can run at a time.
   */
  const startUpload = async (
    files: File[],
    relativePaths: string[],
    metaDataChunk?: string,
    applyFolderFromToPhotos = false,
  ) => {
    if (uploadStatus.value === 'uploading')
      throw new Error('An upload is already in progress.')

    if (!files.length)
      throw new Error('Add at least one photo or folder first.')

    uploadStatus.value = 'uploading'
    uploadFileCount.value = files.length
    uploadMessage.value = ''
    uploadProgress.value = {
      percent: 0,
      loadedBytes: 0,
      totalBytes: files.reduce((sum, file) => sum + (file.size || 0), 0) || 1,
      batchIndex: 1,
      batchCount: 1,
      phase: 'uploading',
    }

    try {
      const result = await runUpload(
        files,
        relativePaths,
        metaDataChunk,
        applyFolderFromToPhotos,
        progress => {
          uploadProgress.value = progress
        },
      )

      const savedCount = result.uploaded.length + result.assumedSavedAfterAbort

      uploadStatus.value = 'success'
      uploadProgress.value = null
      uploadMessage.value = result.assumedSavedAfterAbort > 0
        ? `Uploaded about ${savedCount} photo(s). Some responses were dropped after save — re-upload the folder to fill any gaps (existing files are skipped).`
        : `Uploaded ${result.uploaded.length} photo(s).`

      return result.uploaded
    }
    catch (error) {
      console.error('Photo upload failed:', error)
      uploadStatus.value = 'error'
      uploadProgress.value = null
      uploadMessage.value = photoUploadErrorMessage(error)
      throw error
    }
  }

  const createDirectory = async (directory: Document) => {
    const response = await axios.post(
      '/photos/directories',
      {
        fileName: directory.fileName,
        folderPath: directory.folderPath,
        isFolder: true,
        ...(directory.metaDataChunk ? { metaDataChunk: directory.metaDataChunk } : {}),
      },
      { headers: jsonHeaders },
    )

    return response.data as Document
  }

  /** Authenticated fetch — raw <img src> cannot send the Cognito Bearer token. */
  const getThumbnailObjectUrl = async (id: string | number) => {
    const response = await axios.get(`/photos/${id}/thumbnail`, {
      responseType: 'blob',
      headers: { Accept: 'image/jpeg,image/*' },
    })

    return URL.createObjectURL(response.data)
  }

  const listFolderPhotos = async (folder: Document) => {
    if (!folder.id)
      throw new Error('Folder id is required')

    const response = await axios.get(`/photos/folders/${folder.id}/photos`, {
      headers: { Accept: 'application/json' },
    })

    return response.data as PhotoSearchResults
  }

  const updateFolder = async (
    folderId: string | number,
    metaDataChunk: string,
    applyFolderFromToPhotos = false,
  ) => {
    const response = await axios.put(
      `/photos/folders/${folderId}`,
      { metaDataChunk },
      {
        headers: jsonHeaders,
        params: { applyFolderFromToPhotos },
      },
    )

    return response.data as Document
  }

  const deleteFolder = async (folderId: string | number) => {
    await axios.delete(`/photos/folders/${folderId}`, { headers: jsonHeaders })
  }

  const deletePhoto = async (photoId: string | number) => {
    await axios.delete(`/photos/${photoId}`, { headers: jsonHeaders })
  }

  const getPhotoBlob = async (id: string | number, fileName: string) => {
    const extension = fileName.split('.').pop()?.toLowerCase()

    const mediaType = extension === 'png'
      ? 'image/png'
      : extension === 'webp'
        ? 'image/webp'
        : extension === 'mp4'
          ? 'video/mp4'
          : 'image/jpeg'

    const response = await axios.get(`/documents/get/${id}`, {
      responseType: 'arraybuffer',
      headers: { Accept: mediaType },
    })

    return new Blob([response.data], { type: mediaType })
  }

  return {
    uploadStatus,
    uploadProgress,
    uploadMessage,
    uploadFileCount,
    isUploading,
    clearUploadFeedback,
    search,
    startUpload,
    createDirectory,
    listFolderPhotos,
    updateFolder,
    deleteFolder,
    deletePhoto,
    getPhotoBlob,
    getThumbnailObjectUrl,
  }
})
