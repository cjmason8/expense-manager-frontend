export class Document {
  id: string | number = ''
  fileName: string = ''
  originalFileName: string = ''
  isFolder: boolean = false
  isArchived: boolean = false
  folderPath: string = ''
  metaDataChunk?: string = ''
  /** Image count under this folder (photos API). */
  photoCount?: number | null = null
  /** Video count under this folder (photos API). */
  videoCount?: number | null = null

  constructor() {
  }
}
