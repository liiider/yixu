import { secureUrl } from '../src/domain/schema.ts'

export class ServiceError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}
export function validateUrl(input: string) {
  const parsed = secureUrl.safeParse(input)
  if (!parsed.success) throw new ServiceError(400, '网址无效，请使用 HTTPS 官网链接。')
  return new URL(input)
}

export async function boundedBytes(response: Response, maxBytes: number) {
  if (!response.ok || !response.body) throw new ServiceError(502, '来源暂不可用，请稍后重试。')
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let count = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      count += value.length
      if (count > maxBytes) {
        await reader.cancel()
        throw new ServiceError(413, '来源内容过大，请改用截图。')
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  return Buffer.concat(chunks)
}
export async function boundedText(response: Response, maxBytes: number) {
  return (await boundedBytes(response, maxBytes)).toString('utf8')
}
export async function download(url: URL, limit: number, timeout = 10000) {
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(timeout) })
  return boundedText(response, limit)
}
