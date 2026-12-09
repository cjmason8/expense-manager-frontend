import type { Document } from '@/types/document'

export interface PhotoSearchParams {
  keyWords: string
  metaDataChunk: string
  startDateString: string
  endDateString: string
}

export interface PhotoSearchResults {
  folders: Document[]
  photos: Document[]
  videos: Document[]
}
