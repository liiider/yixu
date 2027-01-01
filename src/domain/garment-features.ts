import { colorKey, normalized } from './identity.ts'
import { categoryFor, type Features, type Kind } from './looks.ts'
import type { Category, Item } from './schema.ts'

// Longest/specific matches first. Product listings and existing closet names share this vocabulary.
const names: [RegExp, Kind][] = [
  [/羽绒|downjacket|puffer/, '羽绒服'],
  [/棉服|棉衣|棉袄|paddedjacket/, '棉服'],
  [/西装外套|西服|西装|blazer|suitjacket/, '西装'],
  [/风衣|trench/, '风衣'],
  [/大衣|外套长款|coat|parka/, '大衣'],
  [/夹克|短外套|短款外套|飞行服|棒球服|茄克|皮衣|牛仔外套|jacket|bomber|blouson/, '夹克'],
  [/外套|outerwear/, '外套'],
  [/t[恤衫]|t-?shirt|tee/, 'T恤'],
  [/高领|turtleneck/, '高领衫'],
  [/卫衣|hoodie|sweatshirt/, '卫衣'],
  [/毛衣|针织|开衫|knit|cardigan|sweater|jumper/, '针织衫'],
  [/背心|吊带|tanktop|camisole/, '背心'],
  [/衬[衫衣]|shirt|blouse/, '衬衫'],
  [/上衣|上装|top/, '上衣'],
  [/连衣裙|dress/, '连衣裙'],
  [/连体裤|jumpsuit/, '连体裤'],
  [/短裤|热裤|中裤|shorts/, '短裤'],
  [/裙|skirt/, '半身裙'],
  [/牛仔|jeans|denimpants/, '牛仔裤'],
  [/西装裤|西裤|正装裤|tailoredtrousers/, '西裤'],
  [/运动长?裤|跑步长?裤|训练长?裤|卫裤|joggers?|sweatpants|trackpants|runningpants/, '运动裤'],
  [/裤|trousers|pants|chino/, '长裤'],
  [/德训/, '德训鞋'],
  [/帆布|canvas/, '帆布鞋'],
  [/乐福|loafer/, '乐福鞋'],
  [/高跟|heels/, '高跟鞋'],
  [/凉鞋|凉拖|sandals/, '凉鞋'],
  [/靴|boots/, '靴子'],
  [/皮鞋|牛津鞋|德比鞋|oxfords|derby/, '皮鞋'],
  [/跑鞋|运动鞋|球鞋|板鞋|老爹鞋|sneaker|trainer|runningshoe/, '运动鞋'],
  [/平底|单鞋|flats|鞋/, '平底鞋'],
]

export function kindOf(name: string, category?: Category): Kind | undefined {
  const value = normalized(name)
  const match = names.find(
    ([pattern, kind]) => (!category || categoryFor[kind] === category) && pattern.test(value),
  )
  return match?.[1]
}
const generic: Record<Category, Kind> = {
  外套: '外套',
  上装: '上衣',
  下装: '长裤',
  连体装: '连衣裙',
  鞋履: '平底鞋',
}
const colors: [RegExp, Features['color']][] = [
  [/灰白|offwhite|ivory|cream|象牙白|米白|奶白|燕麦/, '米白'],
  [/浅灰|light-?gr[ae]y/, '浅灰'],
  [/深灰|炭灰|碳灰|dark-?gr[ae]y|charcoal|anthracite/, '深灰'],
  [/藏青|靛|深蓝|牛仔蓝|navy|darkblue|indigo/, '深蓝'],
  [/浅蓝|lightblue|skyblue/, '浅蓝'],
  [/深咖|深棕|巧克力|darkbrown|chocolate|espresso/, '深咖'],
  [/军绿|橄榄|olive|khakigreen/, '军绿'],
  [/米|沙|卡其|驼|beige|sand|khaki|ecru/, '米'],
  [/银|silver/, '银'],
  [/粉|pink/, '粉'],
  [/蓝|blue/, '蓝'],
  [/灰|gr[ae]y/, '灰'],
  [/黑|black/, '黑'],
  [/白|white/, '白'],
  [/深绿|墨绿|darkgreen/, '深绿'],
  [/绿|green/, '绿'],
  [/红|burgundy|red/, '红'],
  [/黄|yellow/, '黄'],
  [/紫|purple/, '紫'],
  [/橙|orange/, '橙'],
  [/咖|棕|brown|tan/, '棕'],
]
export function shadeOf(value: string): Features['color'] {
  const shade = colorKey(value)
  return colors.find(([pattern]) => pattern.test(shade))?.[1] ?? ''
}
export function describeItem(item: Pick<Item, 'name' | 'color' | 'category' | 'cut'>): Features {
  const name = normalized(item.name)
  const kind = kindOf(name, item.category) ?? generic[item.category]
  const color = shadeOf(item.color)
  const pants = ['牛仔裤', '西裤', '运动裤', '长裤', '连体裤'].includes(kind)
  const shoe = item.category === '鞋履'
  let shape: Features['shape'] = ''
  if (!shoe) {
    if (/紧身|修身|紧腿|小脚|slim|skinny|fitted/.test(name) || item.cut === '修身') shape = '修身'
    else if (/喇叭|flar/.test(name)) shape = '喇叭'
    else if (/直筒|straight/.test(name)) shape = '直筒'
    else if (/宽松|廓形|宽腿|阔腿|宽版|oversiz|loose|boxy|relaxed|wide/.test(name) || item.cut === '宽松')
      shape = '宽松'
    else if (item.cut === '合体' || /合身|常规|regular/.test(name)) shape = '常规'
  }
  let length: Features['length'] = ''
  if (kind === '靴子') {
    if (/长筒|高筒|长靴|及膝|过膝|kneehigh|tallboots/.test(name)) length = '长'
    else if (/短靴|踝靴|短筒|ankleboots/.test(name)) length = '短'
  }
  if (!shoe) {
    if (pants && /九分|八分|露踝|cropped|anklelength/.test(name)) length = '九分'
    else if (kind === '半身裙' && /中长|及膝|midi/.test(name)) length = '常规'
    else if (/短款|短夹克|短外套|短裤|短裙|齐腰|露腰|cropped|shortjacket|mini/.test(name)) length = '短'
    else if (/长款|长外套|长大衣|长裤|长裙|及踝|过膝|longline|maxi/.test(name) || pants) length = '长'
    else if (kind === '短裤') length = '短'
    else if (item.category === '上装' || /常规款|常规长/.test(name)) length = '常规'
  }
  return { kind, color, length, shape }
}

export function colorFamily(value: Features['color']) {
  if (['浅灰', '深灰', '灰'].includes(value)) return '灰'
  if (['深蓝', '浅蓝', '蓝'].includes(value)) return '蓝'
  if (value === '米白') return '白'
  if (value === '军绿' || value === '深绿') return '绿'
  if (value === '深咖') return '棕'
  return value
}
export function sameColor(a: Features['color'], b: Features['color']) {
  return (
    !!a &&
    !!b &&
    colorFamily(a) === colorFamily(b) &&
    !((a.startsWith('深') && b.startsWith('浅')) || (b.startsWith('深') && a.startsWith('浅')))
  )
}
