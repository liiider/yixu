import { draftSchema } from '../domain/lookbook'
import { request } from './api'
import type { LookMode } from './looks'
import { preparePhoto } from './photo'

export async function prepareOutfit(file: File) {
  const { image: photo } = await preparePhoto(file)
  // Compare original bytes to official imports. Only retain the resized JPEG.
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
  const sha256 = Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('')
  return { photo, sha256 }
}

export function recognizeOutfit(photo: string, mode: LookMode, signal: AbortSignal) {
  const local = mode === 'local'
  return request(
    local ? 'look-outfit' : 'look-online',
    draftSchema,
    local ? { photo, consent: true } : { action: 'outfit', mode, photo, consent: true },
    typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, AbortSignal.timeout(110000)]) : signal,
  )
}
