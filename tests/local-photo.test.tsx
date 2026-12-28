// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { readScreenshot } from '../src/services/ocr'
import { imageRows, listingImage, preparePhoto } from '../src/services/photo'
import { PhotoCrop } from '../src/ui/PhotoCrop'
import { ocrMime } from '../server/ocr-assets'

const create = vi.hoisted(() => vi.fn())
vi.mock('tesseract.js', () => ({ createWorker: create, OEM: { LSTM_ONLY: 1 }, PSM: { SPARSE_TEXT: 11 } }))

const image = 'data:image/png;base64,YWJj'
const webp = 'data:image/webp;base64,ZGVm'
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  create.mockReset()
})

function ocr() {
  vi.stubGlobal('Worker', class {})
  const reader = {
    recognize: vi.fn(),
    setParameters: vi.fn().mockResolvedValue({}),
    terminate: vi.fn().mockResolvedValue({}),
  }
  create.mockResolvedValue(reader)
  return reader
}

test('只提供同源识别文件，拒绝任意文件和路径', () => {
  expect(ocrMime('ocr-v7/core.js')).toContain('javascript')
  expect(ocrMime('ocr-v7/eng.traineddata.gz')).toBe('application/gzip')
  expect(ocrMime('ocr-v7/LICENSE.txt')).toContain('text/plain')
  expect(ocrMime('ocr-v7/../../server/api.ts')).toBeUndefined()
  expect(ocrMime('ocr-v7/other.js')).toBeUndefined()
  expect(ocrMime('server/ocr-assets.ts')).toBeUndefined()
})
test('浏览器文字识别限制输入来源和低可信度，结束后释放工作线程', async () => {
  const worker = ocr()
  const log = vi.fn()
  const controller = new AbortController()
  await expect(
    readScreenshot('https://images.asket.com/test.png', controller.signal, log),
  ).rejects.toThrow()
  expect(create).not.toHaveBeenCalled()
  worker.recognize
    .mockResolvedValueOnce({ data: { text: '黑色运动鞋', confidence: 16 } })
    .mockResolvedValueOnce({ data: { text: '白色宽松毛衣\n尺码 XL\n售价 499元', confidence: 89 } })
  expect(await readScreenshot(image, controller.signal, log)).toBeUndefined()
  const result = await readScreenshot(image, controller.signal, log)
  expect(result).toMatchObject({ color: '白色', category: '上装', size: 'XL', price: 499 })
  expect(worker.terminate).toHaveBeenCalledTimes(2)
  const settings = create.mock.calls[0][2]
  for (const field of ['corePath', 'workerPath', 'langPath'])
    expect(new URL(settings[field]).origin).toBe(location.origin)
  expect(settings.workerBlobURL).toBe(false)
  expect(settings.cacheMethod).toBe('none')
  settings.logger({ status: 'recognizing text', progress: 0.512 })
  expect(log).toHaveBeenCalledWith(51)
  settings.errorHandler()
  expect(log).toHaveBeenCalledWith(0)
})
test('停止识别会结束尚未返回的任务，取消后不再读取原图', async () => {
  const worker = ocr()
  const controller = new AbortController()
  worker.recognize.mockReturnValueOnce(new Promise(() => {}))
  const request = readScreenshot(image, controller.signal, vi.fn())
  await waitFor(() => expect(worker.recognize).toHaveBeenCalled())
  controller.abort()
  await expect(request).rejects.toThrow()
  expect(worker.terminate).toHaveBeenCalledTimes(1)
  await expect(readScreenshot(image, controller.signal, vi.fn())).rejects.toThrow()
  expect(create).toHaveBeenCalledTimes(1)
})
function mockImage() {
  const width = 300,
    height = 500
  const data = new Uint8ClampedArray(width * height * 4).fill(255)
  for (let y = 40; y < 260; y++) {
    for (let x = 36; x < 260; x++) {
      const shade = (x + y) % 155
      data.set([shade, shade, shade, 255], 4 * (x + y * width))
    }
  }
  const bitmap = { width, height, close: vi.fn() }
  vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(bitmap))
  vi.stubGlobal(
    'Image',
    class {
      naturalWidth = width
      naturalHeight = height
      decode = vi.fn().mockResolvedValue(undefined)
    },
  )
  const canvas = {
    fillRect: vi.fn(),
    drawImage: vi.fn(),
    getImageData: () => ({ data }),
    createImageData: () => ({ data: new Uint8ClampedArray(data.length) }),
    putImageData: vi.fn(),
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    canvas as unknown as CanvasRenderingContext2D,
  )
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation((type) =>
    type === 'image/webp' ? webp : image,
  )
  return { width, height, canvas, data }
}
test('商品长截图只预览连续的图片段，不把价签和底部资料一起裁入', async () => {
  const { width, height, data, canvas } = mockImage()
  expect(imageRows(data, width, height)).toEqual({ x: 0, y: 20 / height, w: 1, h: 259 / height })
  expect(imageRows(new Uint8ClampedArray(width * height * 4).fill(255), width, height)).toBeUndefined()
  expect(imageRows(data, 10, 20)).toBeUndefined()
  expect(await listingImage('not a photo')).toBeUndefined()
  expect(await listingImage(image)).toBe(image)
  const processed = await preparePhoto(new File(['sample'], 'pic.png', { type: 'image/png' }), true)
  expect(processed.cutout).toBe(webp)
  expect(processed.image).toBe(image)
  expect(canvas.putImageData).toHaveBeenCalled()
})
test('键盘可调四角。出现截取失败时仍可调整选区再试', async () => {
  mockImage()
  const save = vi.fn()
  const cancel = vi.fn()
  render(<PhotoCrop src={image} finish={save} cancel={cancel} />)
  function key(name: string, key: string) {
    fireEvent.keyDown(screen.getByRole('button', { name }), { key })
  }
  key('调整左上角', 'ArrowRight')
  key('调整左上角', 'ArrowDown')
  key('调整右下角', 'ArrowUp')
  key('调整右下角', 'ArrowLeft')
  key('调整右下角', 'Escape')
  vi.mocked(HTMLCanvasElement.prototype.toDataURL).mockReturnValueOnce('invalid')
  fireEvent.click(screen.getByText('用这个区域'))
  await screen.findByRole('alert')
  expect(save).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('用这个区域'))
  await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ image })))
  expect(cancel).not.toHaveBeenCalled()
})
