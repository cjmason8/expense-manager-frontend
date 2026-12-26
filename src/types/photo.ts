import type { Document } from '@/types/document'

export interface PhotoSearchParams {
  keyWords: string
  metaDataChunk: string
  startDateString: string
  endDateString: string
  fileTypes?: string[]
}

export interface PhotoSearchResults {
  folders: Document[]
  photos: Document[]
  videos: Document[]
}

export interface PhotoUploadJob {
  id: string
  folderName: string
  status: 'IN_PROGRESS' | 'COMPLETED' | 'FAILED' | 'CANCELLED' | string
  metaDataChunk?: string
  applyFolderFromToPhotos?: boolean
  totalCount: number
  uploadedCount: number
  failedCount: number
  skippedCount?: number
  pendingCount: number
  percentComplete: number
  created?: string
  updated?: string
  pendingRelativePaths?: string[]
}
