import type { DatabaseSync } from 'node:sqlite'
import { ServiceError } from './remote.ts'

export type StorageConfig = { blob: true } | { database: string | DatabaseSync }
export interface PrivateStore {
  read(path: string, mode?: 'update'): Promise<{ bytes: Buffer; tag: string } | undefined>
  // No tag means create-only. Updating a manifest always needs its current tag.
  write(path: string, bytes: Buffer, tag?: string, ttlDays?: number): Promise<void>
  keep(paths: string[]): Promise<void>
  remove(paths: string[]): Promise<void>
  close(): void
}
export const conflict = () => new ServiceError(409, '另一台设备刚更新了衣橱，正在重新合并。')
export const missingPhoto = () => new ServiceError(400, '单品照片还没传完，请重新同步。')
export async function openStore(config: StorageConfig): Promise<PrivateStore> {
  if ('blob' in config) return (await import('./cloud-blob.ts')).blobStore
  return (await import('./cloud-sqlite.ts')).sqliteStore(config.database)
}
