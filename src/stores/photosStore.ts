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

  const upload = async (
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
    })

    return response.data as Document[]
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

  const thumbnailUrl = (id: string | number) => `/photos/${id}/thumbnail`

  const fullImageUrl = (id: string | number) => `/documents/get/${id}`

  const listFolderPhotos = async (folder: Document) => {
    if (!folder.id)
      throw new Error('Folder id is required')

    const response = await axios.get(`/photos/folders/${folder.id}/photos`, {
      headers: { Accept: 'application/json' },
    })

    return response.data as PhotoSearchResults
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
    getPhotoBlob,
    thumbnailUrl,
    fullImageUrl,
  }
})
