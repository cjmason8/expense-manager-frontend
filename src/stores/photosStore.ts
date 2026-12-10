import axios from 'axios'

import type { Document } from '@/types/document'
import type { PhotoSearchParams, PhotoSearchResults } from '@/types/photo'

const jsonHeaders = {
  'Content-Type': 'application/json',
  'Accept': 'application/json',
}

export const usePhotosStore = defineStore('photos', () => {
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

  /** Keep each multipart request small enough for prod nginx / gateway limits. */
  const UPLOAD_BATCH_MAX_FILES = 8
  const UPLOAD_BATCH_MAX_BYTES = 40 * 1024 * 1024
  const UPLOAD_TIMEOUT_MS = 10 * 60 * 1000

  const buildUploadBatches = (files: File[], relativePaths: string[]) => {
    const batches: { files: File[]; relativePaths: string[] }[] = []
    let batchFiles: File[] = []
    let batchPaths: string[] = []
    let batchBytes = 0

    for (let i = 0; i < files.length; i++) {
      const file = files[i]
      const path = relativePaths[i] ?? file.name
      const nextBytes = batchBytes + (file.size || 0)

      const wouldExceed = batchFiles.length > 0
        && (batchFiles.length >= UPLOAD_BATCH_MAX_FILES || nextBytes > UPLOAD_BATCH_MAX_BYTES)

      if (wouldExceed) {
        batches.push({ files: batchFiles, relativePaths: batchPaths })
        batchFiles = []
        batchPaths = []
        batchBytes = 0
      }

      batchFiles.push(file)
      batchPaths.push(path)
      batchBytes += file.size || 0
    }

    if (batchFiles.length)
      batches.push({ files: batchFiles, relativePaths: batchPaths })

    return batches
  }

  const uploadBatch = async (
    files: File[],
    relativePaths: string[],
    metaDataChunk?: string,
    applyFolderFromToPhotos = false,
  ) => {
    const formData = new FormData()

    files.forEach(file => formData.append('files', file))
    relativePaths.forEach(path => formData.append('relativePaths', path))
    if (metaDataChunk)
      formData.append('metaDataChunk', metaDataChunk)
    if (applyFolderFromToPhotos)
      formData.append('applyFolderFromToPhotos', 'true')

    const response = await axios.post('/photos/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: UPLOAD_TIMEOUT_MS,
    })

    return response.data as Document[]
  }

  const upload = async (
    files: File[],
    relativePaths: string[],
    metaDataChunk?: string,
    applyFolderFromToPhotos = false,
  ) => {
    const batches = buildUploadBatches(files, relativePaths)
    const uploaded: Document[] = []

    for (const batch of batches) {
      const batchResult = await uploadBatch(
        batch.files,
        batch.relativePaths,
        metaDataChunk,
        applyFolderFromToPhotos,
      )

      uploaded.push(...batchResult)
    }

    return uploaded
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
    search,
    upload,
    createDirectory,
    listFolderPhotos,
    updateFolder,
    getPhotoBlob,
    getThumbnailObjectUrl,
  }
})
