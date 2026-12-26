export const manifest = {
  id: '/',
  name: '衣序 Yixu',
  short_name: '衣序',
  lang: 'zh-CN',
  description: '用自己的衣橱，安排每日穿搭与短途行李。',
  start_url: '/',
  scope: '/',
  display: 'standalone' as const,
  theme_color: '#ffffff',
  background_color: '#ffffff',
  icons: [192, 512].map((size) => ({
    src: `/icon-${size}.png`,
    type: 'image/png',
    sizes: `${size}x${size}`,
    purpose: 'any',
  })),
}
