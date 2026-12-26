import type { BrandLook } from '../src/services/contracts'
import { catalog } from '../src/domain/defaults'

export const exampleLook: BrandLook = {
  title: '冬日通勤',
  author: 'Test studio',
  id: 'test',
  license: '应用测试授权',
  url: 'https://www.asket.com/sample',
  image: 'https://images.asket.com/sample-model.png',
  scene: '通勤',
  updated: '2021-01-01',
  expires: '2099-12-31',
  pieces: catalog.slice(0, 4).map(({ category, color, name }, index) => ({
    category,
    color,
    name,
    sku: `sku-${index}`,
    url: `https://www.asket.com/test-${index}`,
    image: `https://images.asket.com/test-${index}.png`,
  })),
}
