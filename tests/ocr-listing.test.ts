import { test, expect } from 'vitest'
import { parseListing } from '../src/domain/listing'
test('本机引擎混淆尺字时要有完整标签行才采用', () => {
  expect(parseListing('深 灰 色 短 外 套\n\n矿 码 M\n\n售 价 399 元', false, true)?.size).toBe('M')
  expect(parseListing('灰色外套\n款码 M\n请选择', false, true)?.size).toBeUndefined()
  expect(parseListing('灰色外套\n尺码\nS M L', false, true)?.size).toBeUndefined()
})
test('整张网页截图的独立字母不当作尺码，文字录入保留简写', () => {
  expect(parseListing('The T-Shirt\nWhite\nM\nSelect size', false, true)?.size).toBeUndefined()
  expect(parseListing('NIKE Men’s Shoes\nS\nSelect Size', false, true)?.size).toBeUndefined()
  expect(parseListing('男款外套 M')?.size).toBe('M')
  expect(parseListing('女款短袖 L码', false, true)?.size).toBe('L')
  expect(parseListing('AIRism T-Shirt\nSize: MEN M\nXS S M L XL', false, true)?.size).toBe('M')
  expect(parseListing('The Field Jacket\nKhaki Green', false, true)?.color).toBe('卡其绿')
  expect(parseListing('The Hoodie\nGrey Melange', false, true)?.color).toBe('灰色')
})
