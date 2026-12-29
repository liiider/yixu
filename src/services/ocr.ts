import { parseListing } from '../domain/listing'
import { photoSchema } from '../domain/schema'
import type { Worker as Reader } from 'tesseract.js'

// A separate, short-lived worker for each scan. No source text is persisted.
export async function readScreenshot(
  image: string,
  signal: AbortSignal,
  progress: (p: number) => void,
  proof = false,
) {
  const text = await readImageText(image, signal, progress)
  return text ? parseListing(text, proof, true) : undefined
}

export async function readImageText(image: string, signal: AbortSignal, progress: (p: number) => void) {
  if (!photoSchema.safeParse(image).success || typeof Worker === 'undefined')
    throw new Error('本机暂时无法读图。')
  signal.throwIfAborted()
  const { createWorker, OEM, PSM } = await import('tesseract.js')
  signal.throwIfAborted()
  const root = new URL('/ocr-v7/', location.origin).href
  let reader: Reader | undefined
  const cancelled = AbortSignal.any([signal, AbortSignal.timeout(45000)])
  let end: () => void = () => {}
  const interrupted = new Promise<never>((_, reject) => {
    const cancel = () => reject(new Error('本机识别已结束。'))
    end = () => cancelled.removeEventListener('abort', cancel)
    cancelled.addEventListener('abort', cancel, { once: true })
  })
  try {
    const start = createWorker('chi_sim+eng', OEM.LSTM_ONLY, {
      workerPath: `${root}worker.js`,
      corePath: `${root}core.js`,
      langPath: root.slice(0, -1),
      workerBlobURL: false,
      cacheMethod: 'none',
      gzip: true,
      errorHandler: () => {
        if (!cancelled.aborted) progress(0)
      },
      logger: ({ status, progress: p }) => {
        if (!cancelled.aborted && status === 'recognizing text') progress(Math.min(99, Math.round(p * 100)))
      },
    }).then((worker) => {
      if (cancelled.aborted) void worker.terminate()
      return worker
    })
    reader = await Promise.race([start, interrupted])
    await Promise.race([
      reader.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT, user_defined_dpi: '180' }),
      interrupted,
    ])
    const result = await Promise.race([reader.recognize(image), interrupted])
    cancelled.throwIfAborted()
    if (result.data.confidence < 35) return
    return result.data.text.slice(0, 4000)
  } finally {
    end()
    await reader?.terminate()
  }
}
