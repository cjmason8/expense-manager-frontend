import axios from 'axios'
import { computed, reactive, ref } from 'vue'

import { useAuthStore } from '@/stores/authStore'
import type { Document } from '@/types/document'
import type { PhotoSearchParams, PhotoSearchResults, PhotoUploadJob } from '@/types/photo'
import { photoUploadErrorMessage } from '@/utils/photoUploadError'
import { matchPendingJobPath } from '@/utils/photoUploadPaths'

const jsonHeaders = {
  'Content-Type': 'application/json',
  'Accept': 'application/json',
}

const ACTIVE_JOB_STORAGE_KEY = 'expense-manager-photo-upload-job'

/** Job folder name the server uses for loose photos that are not in an album. */
const LOOSE_PHOTOS_FOLDER_NAME = 'photos'

export interface PhotoUploadProgress {
  percent: number
  loadedBytes: number
  totalBytes: number
  batchIndex: number
  batchCount: number
  phase: 'uploading' | 'processing'
  uploadedCount?: number
  totalCount?: number
  pendingCount?: number
}

export type PhotoUploadStatus = 'idle' | 'uploading' | 'success' | 'error' | 'interrupted'

export const usePhotosStore = defineStore('photos', () => {
  const uploadStatus = ref<PhotoUploadStatus>('idle')
  const uploadProgress = ref<PhotoUploadProgress | null>(null)
  const uploadMessage = ref('')
  const uploadFileCount = ref(0)

  /** Album from the last completed upload; null for loose photos. */
  const uploadedAlbum = ref<{ jobId: string; folderName: string } | null>(null)
  const activeJob = ref<PhotoUploadJob | null>(null)
  const isUploading = computed(() => uploadStatus.value === 'uploading')

  const hasActiveServerJob = computed(() =>
    Boolean(activeJob.value && activeJob.value.status === 'IN_PROGRESS'),
  )

  /** Show Cancel during listing/upload, interrupted jobs, or any active server job. */
  const canCancelUpload = computed(() =>
    isUploading.value
    || uploadStatus.value === 'interrupted'
    || hasActiveServerJob.value,
  )

  let pollTimer: ReturnType<typeof setInterval> | null = null
  let refreshActiveJobFn: (() => Promise<PhotoUploadJob | null>) | null = null
  let uploadAbortController: AbortController | null = null

  const beginUploadAbortScope = () => {
    uploadAbortController?.abort()
    uploadAbortController = new AbortController()

    return uploadAbortController.signal
  }

  const clearUploadAbortScope = () => {
    uploadAbortController = null
  }

  const clearUploadFeedback = () => {
    if (uploadStatus.value === 'uploading')
      return

    uploadStatus.value = 'idle'
    uploadProgress.value = null
    uploadMessage.value = ''
    uploadFileCount.value = 0
    uploadedAlbum.value = null
  }

  const persistActiveJobId = (jobId: string | null) => {
    if (!jobId) {
      localStorage.removeItem(ACTIVE_JOB_STORAGE_KEY)

      return
    }
    localStorage.setItem(ACTIVE_JOB_STORAGE_KEY, jobId)
  }

  const readPersistedJobId = () => localStorage.getItem(ACTIVE_JOB_STORAGE_KEY)

  const stopJobPolling = () => {
    if (pollTimer) {
      clearInterval(pollTimer)
      pollTimer = null
    }
  }

  const startJobPolling = () => {
    stopJobPolling()
    pollTimer = setInterval(() => {
      refreshActiveJobFn?.().catch(() => {})
    }, 5000)
  }

  const applyJobToUi = (job: PhotoUploadJob | null, opts?: { message?: string; status?: PhotoUploadStatus }) => {
    activeJob.value = job
    if (!job) {
      persistActiveJobId(null)
      stopJobPolling()

      return
    }

    persistActiveJobId(job.id)
    uploadFileCount.value = job.totalCount
    uploadProgress.value = {
      percent: job.percentComplete ?? 0,
      loadedBytes: job.uploadedCount,
      totalBytes: Math.max(job.totalCount, 1),
      batchIndex: 1,
      batchCount: 1,
      phase: job.status === 'IN_PROGRESS' ? 'uploading' : 'processing',
      uploadedCount: job.uploadedCount,
      totalCount: job.totalCount,
      pendingCount: job.pendingCount,
    }

    if (opts?.status)
      uploadStatus.value = opts.status
    if (opts?.message != null)
      uploadMessage.value = opts.message
  }

  const search = async (params: PhotoSearchParams) => {
    const response = await axios.post(
      '/photos/search',
      {
        keyWords: params.keyWords || '',
        metaDataChunk: params.metaDataChunk || '',
        startDateString: params.startDateString || '',
        endDateString: params.endDateString || '',
        fileTypes: params.fileTypes?.length ? params.fileTypes : [],
      },
      { headers: jsonHeaders },
    )

    return response.data as PhotoSearchResults
  }

  const listAlbumFolders = async () => {
    const response = await axios.get('/photos/albums', {
      headers: { Accept: 'application/json' },
    })

    return (response.data ?? []) as Document[]
  }

  const createUploadJob = async (
    relativePaths: string[],
    metaDataChunk?: string,
    applyFolderFromToPhotos = false,
    targetFolderName?: string | null,
  ) => {
    const response = await axios.post(
      '/photos/jobs',
      {
        relativePaths,
        metaDataChunk: metaDataChunk || '',
        applyFolderFromToPhotos,
        targetFolderName: targetFolderName || undefined,
      },
      { headers: jsonHeaders },
    )

    return response.data as PhotoUploadJob
  }

  /**
   * Server lists a Google Photos share link, creates a job, and downloads
   * photos/videos in the background. Progress uses the same active-job polling.
   */
  const startGoogleShareImport = async (
    shareUrl: string,
    folderName: string,
    metaDataChunk?: string,
    applyFolderFromToPhotos = false,
    mergeIntoExisting = false,
  ) => {
    if (uploadStatus.value === 'uploading')
      throw new Error('An upload is already in progress.')

    const signal = beginUploadAbortScope()

    uploadStatus.value = 'uploading'
    uploadMessage.value = 'Listing Google Photos album…'
    uploadFileCount.value = 0
    uploadProgress.value = {
      percent: 0,
      loadedBytes: 0,
      totalBytes: 1,
      batchIndex: 1,
      batchCount: 1,
      phase: 'processing',
    }

    try {
      const response = await axios.post(
        '/photos/jobs/from-google-share',
        {
          shareUrl,
          folderName,
          metaDataChunk: metaDataChunk || '',
          applyFolderFromToPhotos,
          mergeIntoExisting,
        },
        {
          headers: jsonHeaders,
          signal,

          // Listing + probing each item can take a while on large albums.
          timeout: 10 * 60 * 1000,
        },
      )

      const job = response.data as PhotoUploadJob

      clearUploadAbortScope()
      applyJobToUi(job, { status: 'uploading' })
      startJobPolling()

      return job
    }
    catch (error) {
      clearUploadAbortScope()
      if ((error as { code?: string; name?: string })?.code === 'ERR_CANCELED'
        || (error as { name?: string })?.name === 'CanceledError') {
        uploadStatus.value = 'idle'
        uploadProgress.value = null
        uploadMessage.value = 'Import cancelled.'
        activeJob.value = null

        return null
      }

      console.error('Google Photos import failed:', error)
      uploadStatus.value = 'error'
      uploadProgress.value = null
      uploadMessage.value = photoUploadErrorMessage(error)
      throw error
    }
  }

  /**
   * Server lists a public OneDrive folder share, creates a job, and downloads
   * photos/videos in the background. Progress uses the same active-job polling.
   */
  const startOneDriveShareImport = async (
    shareUrl: string,
    folderName: string,
    metaDataChunk?: string,
    applyFolderFromToPhotos = false,
    mergeIntoExisting = false,
  ) => {
    if (uploadStatus.value === 'uploading')
      throw new Error('An upload is already in progress.')

    const signal = beginUploadAbortScope()

    uploadStatus.value = 'uploading'
    uploadMessage.value = 'Listing OneDrive folder…'
    uploadFileCount.value = 0
    uploadProgress.value = {
      percent: 0,
      loadedBytes: 0,
      totalBytes: 1,
      batchIndex: 1,
      batchCount: 1,
      phase: 'processing',
    }

    try {
      const response = await axios.post(
        '/photos/jobs/from-onedrive-share',
        {
          shareUrl,
          folderName,
          metaDataChunk: metaDataChunk || '',
          applyFolderFromToPhotos,
          mergeIntoExisting,
        },
        {
          headers: jsonHeaders,
          signal,
          timeout: 10 * 60 * 1000,
        },
      )

      const job = response.data as PhotoUploadJob

      clearUploadAbortScope()
      applyJobToUi(job, { status: 'uploading' })
      startJobPolling()

      return job
    }
    catch (error) {
      clearUploadAbortScope()
      if ((error as { code?: string; name?: string })?.code === 'ERR_CANCELED'
        || (error as { name?: string })?.name === 'CanceledError') {
        uploadStatus.value = 'idle'
        uploadProgress.value = null
        uploadMessage.value = 'Import cancelled.'
        activeJob.value = null

        return null
      }

      console.error('OneDrive import failed:', error)
      uploadStatus.value = 'error'
      uploadProgress.value = null
      uploadMessage.value = photoUploadErrorMessage(error)
      throw error
    }
  }

  const fetchUploadJob = async (jobId: string) => {
    const response = await axios.get(`/photos/jobs/${jobId}`, {
      headers: { Accept: 'application/json' },
    })

    return response.data as PhotoUploadJob
  }

  /** The server can rename an album as its job completes, so re-read the name. */
  const resolveUploadedAlbumName = async () => {
    const album = uploadedAlbum.value
    if (!album)
      return ''

    try {
      const job = await fetchUploadJob(album.jobId)

      return job.folderName || album.folderName
    }
    catch {
      return album.folderName
    }
  }

  const fetchActiveUploadJob = async () => {
    const response = await axios.get('/photos/jobs/active', {
      headers: { Accept: 'application/json' },
      validateStatus: status => status === 200 || status === 204,
    })

    if (response.status === 204 || !response.data)
      return null

    return response.data as PhotoUploadJob
  }

  const cancelUploadJob = async (jobId: string) => {
    const response = await axios.post(`/photos/jobs/${jobId}/cancel`, {}, { headers: jsonHeaders })

    return response.data as PhotoUploadJob
  }

  /**
   * Keep each multipart request under common front-proxy caps (often ~32MB).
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

      if (batchFiles.length > 0
        && (batchFiles.length >= UPLOAD_BATCH_MAX_FILES || batchBytes + fileBytes > UPLOAD_BATCH_MAX_BYTES))
        flush()

      batchFiles.push(file)
      batchPaths.push(path)
      batchBytes += fileBytes

      if (fileBytes >= UPLOAD_BATCH_MAX_BYTES)
        flush()
    }

    flush()

    return batches
  }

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

  const uploadJobBatch = async (
    jobId: string,
    files: File[],
    relativePaths: string[],
    onBatchProgress?: (loaded: number, total: number) => void,
  ) => {
    const formData = new FormData()

    files.forEach(file => formData.append('files', file))
    relativePaths.forEach(path => formData.append('relativePaths', path))

    let bytesFullySent = false
    const fileBytesTotal = files.reduce((sum, file) => sum + (file.size || 0), 0)

    try {
      const response = await axios.post(`/photos/jobs/${jobId}/files`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: UPLOAD_TIMEOUT_MS,
        onUploadProgress: event => {
          const total = event.total && event.total > 0
            ? event.total
            : fileBytesTotal

          const loaded = event.loaded || 0

          if ((total > 0 && loaded >= total * 0.98)
            || (fileBytesTotal > 0 && loaded >= fileBytesTotal))
            bytesFullySent = true

          onBatchProgress?.(loaded, total)
        },
      })

      return response.data as PhotoUploadJob
    }
    catch (error) {
      if (bytesFullySent && isLikelyPostUploadDrop(error)) {
        console.warn('Upload job batch response dropped after bytes were sent; continuing.', error)

        return await fetchUploadJob(jobId)
      }

      throw error
    }
  }

  const filterPendingLocalFiles = (
    files: File[],
    relativePaths: string[],
    pendingPaths: string[] | undefined,
    jobFolderName?: string | null,
  ) => {
    if (!pendingPaths?.length)
      return { files: [] as File[], relativePaths: [] as string[] }

    const pendingSet = new Set(pendingPaths.map(path => path.replace(/^\/+/, '')))
    const outFiles: File[] = []
    const outPaths: string[] = []

    for (let i = 0; i < files.length; i++) {
      const path = matchPendingJobPath(relativePaths[i] ?? files[i].name, pendingSet, jobFolderName)
      if (path) {
        outFiles.push(files[i])
        outPaths.push(path)
      }
    }

    return { files: outFiles, relativePaths: outPaths }
  }

  const runJobUpload = async (
    jobId: string,
    files: File[],
    relativePaths: string[],
  ) => {
    const batches = buildUploadBatches(files, relativePaths)

    const batchByteTotals = batches.map(batch =>
      batch.files.reduce((sum, file) => sum + (file.size || 0), 0),
    )

    const totalBytes = batchByteTotals.reduce((sum, size) => sum + size, 0) || 1
    let completedBytes = 0
    let latestJob: PhotoUploadJob | null = activeJob.value

    const auth = useAuthStore()

    for (let i = 0; i < batches.length; i++) {
      const batch = batches[i]
      const batchTotal = batchByteTotals[i] || 1

      await auth.refreshSession()

      const jobAfterBatch = await uploadJobBatch(
        jobId,
        batch.files,
        batch.relativePaths,
        (loaded, total) => {
          const effectiveTotal = total > 0 ? total : batchTotal
          const capped = Math.min(Math.max(loaded, 0), effectiveTotal)
          const basePercent = latestJob?.percentComplete ?? 0
          const batchShare = batches.length ? (100 - basePercent) / batches.length : 0
          const batchPercent = effectiveTotal > 0 ? (capped / effectiveTotal) * batchShare : 0

          uploadProgress.value = {
            percent: Math.min(99, Math.round(basePercent + (i * batchShare) + batchPercent)),
            loadedBytes: Math.min(completedBytes + capped, totalBytes),
            totalBytes,
            batchIndex: i + 1,
            batchCount: batches.length,
            phase: loaded >= effectiveTotal ? 'processing' : 'uploading',
            uploadedCount: latestJob?.uploadedCount,
            totalCount: latestJob?.totalCount,
            pendingCount: latestJob?.pendingCount,
          }
        },
      )

      latestJob = jobAfterBatch
      applyJobToUi(jobAfterBatch, { status: 'uploading' })
      completedBytes += batchTotal

      if (jobAfterBatch.status !== 'IN_PROGRESS')
        break
    }

    return latestJob
  }

  const finishJobUi = (job: PhotoUploadJob | null) => {
    stopJobPolling()
    if (!job) {
      uploadStatus.value = 'error'
      uploadProgress.value = null
      uploadMessage.value = 'Upload job was lost. Create a new upload.'

      return
    }

    applyJobToUi(job)

    if (job.status === 'COMPLETED') {
      uploadStatus.value = 'success'
      uploadProgress.value = null

      const skipped = job.skippedCount ?? 0
      const saved = Math.max(0, job.uploadedCount - skipped)
      if (job.failedCount > 0)
        uploadMessage.value = `Uploaded ${saved} of ${job.totalCount} photo(s) (${job.failedCount} failed).`
      else if (skipped > 0 && saved === 0)
        uploadMessage.value = `No new photos saved. ${skipped} skipped because the filename was already in the album.`
      else if (skipped > 0)
        uploadMessage.value = `Uploaded ${saved} photo(s). ${skipped} skipped because the filename was already in the album.`
      else
        uploadMessage.value = `Uploaded ${saved} photo(s).`
      uploadedAlbum.value = job.folderName && job.folderName !== LOOSE_PHOTOS_FOLDER_NAME
        ? { jobId: job.id, folderName: job.folderName }
        : null
      persistActiveJobId(null)
      activeJob.value = null
    }
    else if (job.status === 'FAILED' || job.status === 'CANCELLED') {
      uploadStatus.value = 'error'
      uploadProgress.value = null
      uploadMessage.value = job.status === 'CANCELLED'
        ? 'Upload cancelled.'
        : `Upload failed (${job.uploadedCount} saved, ${job.failedCount} failed).`
      persistActiveJobId(null)
      activeJob.value = null
    }
    else {
      uploadStatus.value = 'interrupted'
      uploadMessage.value
        = `Upload paused — ${job.uploadedCount} of ${job.totalCount} on the server. `
          + 'Re-select the same folder here to resume; already uploaded files are skipped.'
      startJobPolling()
    }
  }

  /**
   * Creates a server job then streams pending files. Survives leaving the page;
   * hibernate/network drops leave the job IN_PROGRESS for resume.
   */
  const startUpload = async (
    files: File[],
    relativePaths: string[],
    metaDataChunk?: string,
    applyFolderFromToPhotos = false,
    targetFolderName?: string | null,
  ) => {
    if (uploadStatus.value === 'uploading')
      throw new Error('An upload is already in progress.')

    if (!files.length)
      throw new Error('Add at least one photo or folder first.')

    uploadStatus.value = 'uploading'
    uploadMessage.value = ''
    uploadFileCount.value = files.length
    uploadProgress.value = {
      percent: 0,
      loadedBytes: 0,
      totalBytes: files.reduce((sum, file) => sum + (file.size || 0), 0) || 1,
      batchIndex: 1,
      batchCount: 1,
      phase: 'uploading',
    }

    try {
      const normalizedPaths = relativePaths.map((path, index) =>
        (path || files[index]?.name || '').replace(/^\/+/, ''),
      )

      const job = await createUploadJob(
        normalizedPaths,
        metaDataChunk,
        applyFolderFromToPhotos,
        targetFolderName,
      )

      applyJobToUi(job, { status: 'uploading' })
      startJobPolling()

      const pending = filterPendingLocalFiles(files, normalizedPaths, job.pendingRelativePaths, job.folderName)
      if (!pending.files.length) {
        const refreshed = await fetchUploadJob(job.id)

        finishJobUi(refreshed)

        return refreshed
      }

      const finalJob = await runJobUpload(job.id, pending.files, pending.relativePaths)
      const refreshed = finalJob?.id ? await fetchUploadJob(finalJob.id) : finalJob

      finishJobUi(refreshed)

      return refreshed
    }
    catch (error) {
      console.error('Photo upload failed:', error)

      if (activeJob.value?.id) {
        try {
          const job = await fetchUploadJob(activeJob.value.id)

          finishJobUi(job)
          if (uploadStatus.value === 'interrupted')
            return job
        }
        catch {
          /* fall through */
        }
      }

      uploadStatus.value = 'error'
      uploadProgress.value = null
      uploadMessage.value = photoUploadErrorMessage(error)
      throw error
    }
  }

  /** Resume an interrupted server job after the user re-selects the same folder. */
  const resumeUpload = async (files: File[], relativePaths: string[]) => {
    if (uploadStatus.value === 'uploading')
      throw new Error('An upload is already in progress.')

    let job = activeJob.value
    if (!job?.id || job.status !== 'IN_PROGRESS') {
      job = await fetchActiveUploadJob()
      if (!job)
        throw new Error('No active upload job to resume. Start a new upload.')
    }

    const normalizedPaths = relativePaths.map((path, index) =>
      (path || files[index]?.name || '').replace(/^\/+/, ''),
    )

    const latest = await fetchUploadJob(job.id)

    applyJobToUi(latest, { status: 'uploading', message: '' })
    startJobPolling()

    const pending = filterPendingLocalFiles(files, normalizedPaths, latest.pendingRelativePaths, latest.folderName)
    if (!pending.files.length) {
      finishJobUi(latest)

      return latest
    }

    try {
      const finalJob = await runJobUpload(latest.id, pending.files, pending.relativePaths)
      const refreshed = finalJob?.id ? await fetchUploadJob(finalJob.id) : finalJob

      finishJobUi(refreshed)

      return refreshed
    }
    catch (error) {
      console.error('Photo upload resume failed:', error)
      try {
        const current = await fetchUploadJob(latest.id)

        finishJobUi(current)
        if (uploadStatus.value === 'interrupted')
          return current
      }
      catch {
        /* ignore */
      }
      uploadStatus.value = 'interrupted'
      uploadMessage.value = photoUploadErrorMessage(error)
      throw error
    }
  }

  const refreshActiveJob = async () => {
    try {
      const knownId = activeJob.value?.id || readPersistedJobId()

      // While we are tracking a job, poll it by id. Completed jobs drop out of
      // getActiveUploadJob, which previously left the progress bar stuck at the
      // last IN_PROGRESS snapshot (e.g. 9/11) after the server finished.
      if (knownId
        && (uploadStatus.value === 'uploading'
          || uploadStatus.value === 'interrupted'
          || activeJob.value?.status === 'IN_PROGRESS')) {
        try {
          const known = await fetchUploadJob(knownId)
          if (known.status !== 'IN_PROGRESS') {
            applyJobToUi(known)
            finishJobUi(known)

            return known
          }
          if (uploadStatus.value === 'uploading') {
            applyJobToUi(known, { status: 'uploading' })
          }
          else {
            applyJobToUi(known, {
              status: 'interrupted',
              message:
                `Upload paused — ${known.uploadedCount} of ${known.totalCount} on the server. `
                + 'Re-select the same folder here to resume; already uploaded files are skipped.',
            })
          }

          return known
        }
        catch (error) {
          console.warn('Failed to refresh tracked photo upload job', error)
        }
      }

      let job = await fetchActiveUploadJob()
      if (!job) {
        const persistedId = readPersistedJobId()
        if (persistedId) {
          try {
            job = await fetchUploadJob(persistedId)
            if (job.status !== 'IN_PROGRESS') {
              applyJobToUi(job)
              finishJobUi(job)

              return job
            }
          }
          catch {
            persistActiveJobId(null)
            job = null
          }
        }
      }

      if (!job) {
        if (uploadStatus.value === 'uploading' && knownId) {
          // Active endpoint is empty and the tracked job could not be loaded —
          // do not leave the bar spinning forever on a stale percent.
          uploadStatus.value = 'interrupted'
          uploadMessage.value
            = 'Upload status could not be refreshed. Reload the page; files already saved on the server are kept.'
          startJobPolling()
        }
        else if (uploadStatus.value !== 'uploading') {
          activeJob.value = null
          if (uploadStatus.value === 'interrupted') {
            uploadStatus.value = 'idle'
            uploadProgress.value = null
          }
        }

        return null
      }

      if (uploadStatus.value === 'uploading') {
        applyJobToUi(job, { status: 'uploading' })

        // Google share imports (and any server-driven job) complete on the
        // server while the UI is still "uploading" — finish when the job ends.
        if (job.status !== 'IN_PROGRESS')
          finishJobUi(job)
      }
      else if (job.status === 'IN_PROGRESS') {
        applyJobToUi(job, {
          status: 'interrupted',
          message:
            `Upload paused — ${job.uploadedCount} of ${job.totalCount} on the server. `
            + 'Re-select the same folder here to resume; already uploaded files are skipped.',
        })
        startJobPolling()
      }
      else {
        finishJobUi(job)
      }

      return job
    }
    catch (error) {
      console.warn('Failed to refresh photo upload job', error)

      return null
    }
  }

  refreshActiveJobFn = refreshActiveJob

  const cancelActiveUploadJob = async () => {
    uploadAbortController?.abort()
    clearUploadAbortScope()

    const jobId = activeJob.value?.id || readPersistedJobId()
    if (!jobId) {
      stopJobPolling()
      uploadStatus.value = 'idle'
      uploadProgress.value = null
      uploadMessage.value = 'Import cancelled.'
      activeJob.value = null

      return null
    }

    const job = await cancelUploadJob(jobId)

    finishJobUi(job)

    return job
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

  /** Shared object URLs so grid + viewer can reuse without refetch. */
  const thumbnailObjectUrls = new Map<string, string>()
  const previewObjectUrls = new Map<string, string>()

  const MEDIA_VERSION_KEY = 'photo-media-versions'

  /** Changes the image URL so a browser does not reuse a picture cached before this fix. */
  const MEDIA_CACHE_GENERATION = 1

  const readMediaVersions = () => {
    try {
      const raw = localStorage.getItem(MEDIA_VERSION_KEY)
      const parsed = raw ? JSON.parse(raw) as Record<string, number> : {}

      return new Map(Object.entries(parsed).map(([id, version]) => [id, Number(version) || 0]))
    }
    catch {
      return new Map<string, number>()
    }
  }

  const mediaVersions = reactive(readMediaVersions())

  const mediaVersion = (id: string | number) => mediaVersions.get(String(id)) ?? 0

  const versionParams = (id: string | number) => ({
    g: MEDIA_CACHE_GENERATION,
    v: mediaVersion(id),
  })

  /** Authenticated fetch — raw <img src> cannot send the Cognito Bearer token. */
  const getThumbnailObjectUrl = async (id: string | number) => {
    const key = `${id}@${mediaVersion(id)}`
    const cached = thumbnailObjectUrls.get(key)

    if (cached)
      return cached

    const response = await axios.get(`/photos/${id}/thumbnail`, {
      responseType: 'blob',
      params: versionParams(id),
      headers: { Accept: 'image/jpeg,image/*' },
    })

    const url = URL.createObjectURL(response.data)

    thumbnailObjectUrls.set(key, url)

    return url
  }

  /** Screen-sized JPEG for viewing (not the original camera file). */
  const getPreviewObjectUrl = async (id: string | number) => {
    const key = `${id}@${mediaVersion(id)}`
    const cached = previewObjectUrls.get(key)

    if (cached)
      return cached

    const response = await axios.get(`/photos/${id}/preview`, {
      responseType: 'blob',
      params: versionParams(id),
      headers: { Accept: 'image/jpeg,image/*' },
    })

    const url = URL.createObjectURL(response.data)

    previewObjectUrls.set(key, url)

    return url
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

  const updatePhoto = async (
    photoId: string | number,
    metaDataChunk: string,
  ) => {
    const response = await axios.put(
      `/photos/${photoId}`,
      { metaDataChunk },
      { headers: jsonHeaders },
    )

    return response.data as Document
  }

  /** Save a rotated copy of the photo (90, -90 or 180 degrees). */
  const rotatePhoto = async (photoId: string | number, degrees: 90 | -90 | 180) => {
    const response = await axios.post(
      `/photos/${photoId}/rotate`,
      { degrees },
      { headers: jsonHeaders },
    )

    const key = String(photoId)

    mediaVersions.set(key, mediaVersion(key) + 1)
    localStorage.setItem(MEDIA_VERSION_KEY, JSON.stringify(Object.fromEntries(mediaVersions)))
    for (const cache of [thumbnailObjectUrls, previewObjectUrls]) {
      for (const [cacheKey, url] of cache) {
        if (cacheKey.startsWith(`${key}@`)) {
          URL.revokeObjectURL(url)
          cache.delete(cacheKey)
        }
      }
    }

    return response.data as Document
  }

  const deleteFolder = async (folderId: string | number) => {
    await axios.delete(`/photos/folders/${folderId}`, { headers: jsonHeaders })
  }

  const deletePhoto = async (photoId: string | number) => {
    await axios.delete(`/photos/${photoId}`, { headers: jsonHeaders })
  }

  const deletePhotos = async (photoIds: Array<string | number>) => {
    const ids = photoIds.map(id => String(id)).filter(Boolean)
    if (!ids.length)
      return { deleted: 0 }

    const response = await axios.post(
      '/photos/delete',
      { ids },
      { headers: jsonHeaders },
    )

    return response.data as { result?: string; deleted?: number }
  }

  /** Keep each move request short enough for reliable progress updates. */
  const MOVE_BATCH_SIZE = 10

  const movePhotos = async (
    photoIds: Array<string | number>,
    targetFolderName: string,
    onProgress?: (progress: {
      percent: number
      moved: number
      total: number
      batchIds: string[]
    }) => void,
  ) => {
    const ids = photoIds.map(id => String(id)).filter(Boolean)
    const folderName = String(targetFolderName || '').trim()
    if (!ids.length)
      return { moved: 0 }
    if (!folderName)
      throw new Error('Destination album is required')

    const total = ids.length
    let moved = 0
    onProgress?.({ percent: 0, moved: 0, total, batchIds: [] })

    for (let i = 0; i < ids.length; i += MOVE_BATCH_SIZE) {
      const batch = ids.slice(i, i + MOVE_BATCH_SIZE)
      await axios.post(
        '/photos/move',
        { ids: batch, targetFolderName: folderName },
        {
          headers: jsonHeaders,
          // Per-batch timeout; overall progress is tracked across batches.
          timeout: 10 * 60 * 1000,
        },
      )

      moved += batch.length
      const percent = Math.min(100, Math.round((moved / total) * 100))
      onProgress?.({ percent, moved: Math.min(moved, total), total, batchIds: batch })
    }

    return { moved, result: 'ok' as const }
  }

  const getPhotoBlob = async (id: string | number, fileName: string) => {
    const extension = fileName.split('.').pop()?.toLowerCase()

    let mediaType = 'image/jpeg'
    if (extension === 'png')
      mediaType = 'image/png'
    else if (extension === 'webp')
      mediaType = 'image/webp'
    else if (extension === 'mp4' || extension === 'mov')
      mediaType = 'video/mp4'

    // Streamed /photos/{id}/content avoids buffering the whole file in the API JVM.
    const response = await axios.get(`/photos/${id}/content`, {
      responseType: 'blob',
      headers: { Accept: mediaType },
      params: versionParams(id),
    })

    const blob = response.data instanceof Blob
      ? response.data
      : new Blob([response.data], { type: mediaType })

    // Ensure object-URL playback uses a Chromium-friendly MIME (esp. for .mov).
    if (blob.type !== mediaType)
      return new Blob([blob], { type: mediaType })

    return blob
  }

  /** Browser playback (MOV may be remuxed to MP4 server-side when ffmpeg is available). */
  const getVideoPlaybackBlob = async (id: string | number) => {
    const response = await axios.get(`/photos/${id}/playback`, {
      responseType: 'blob',
      headers: {
        'Accept': 'video/mp4',
        'Cache-Control': 'no-cache',
        'Pragma': 'no-cache',
      },

    })

    const blob = response.data instanceof Blob
      ? response.data
      : new Blob([response.data], { type: 'video/mp4' })

    if (blob.type !== 'video/mp4')
      return new Blob([blob], { type: 'video/mp4' })

    return blob
  }

  return {
    uploadStatus,
    uploadProgress,
    uploadMessage,
    uploadFileCount,
    uploadedAlbum,
    resolveUploadedAlbumName,
    activeJob,
    isUploading,
    hasActiveServerJob,
    canCancelUpload,
    clearUploadFeedback,
    search,
    listAlbumFolders,
    startUpload,
    startGoogleShareImport,
    startOneDriveShareImport,
    resumeUpload,
    refreshActiveJob,
    cancelActiveUploadJob,
    createDirectory,
    listFolderPhotos,
    updateFolder,
    updatePhoto,
    rotatePhoto,
    mediaVersion,
    deleteFolder,
    deletePhoto,
    deletePhotos,
    movePhotos,
    getPhotoBlob,
    getVideoPlaybackBlob,
    getThumbnailObjectUrl,
    getPreviewObjectUrl,
  }
})
