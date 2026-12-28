import { useId } from 'react'
import type { Item, Look } from '../domain/schema'
import { swatch } from './art'

function Hem({ item, light }: { item: Item; light: string }) {
  const skirt = /裙|skirt/i.test(item.name)
  const shorts = /短裤|短裙|shorts|mini/i.test(item.name)
  const wide = item.cut === '宽松' || /阔腿|宽腿|wide/i.test(item.name)
  const end = shorts ? 384 : skirt ? 493 : /九分|cropped/i.test(item.name) ? 512 : 553
  const edge = wide ? 68 : 85
  const line = skirt
    ? `M99 265H181L${wide ? 224 : 208} ${end}Q140 ${end + 17} ${wide ? 56 : 72} ${end}Z`
    : `M97 265H183L190 338L${280 - edge} ${end}H${wide ? 147 : 157}L141 342L${wide ? 133 : 123} ${end}H${edge}L90 338Z`
  return (
    <g data-shape={skirt ? '半身裙' : shorts ? '短裤' : '长裤'} fill={swatch(item.color)}>
      <path d={line} />
      <path d={line} stroke="none" fill={light} />
      <path
        fill="none"
        d={`M97 288H183M101 296L93 315M179 296L187 315M118 319L${wide ? 98 : 108} ${end - 8} M162 319L${wide ? 182 : 172} ${end - 8}`}
        opacity=".28"
      />
      {skirt && <path d={`M135 318L130 ${end - 6}M149 318L153 ${end - 6}`} fill="none" opacity=".24" />}
    </g>
  )
}

function Shirt({ item, light }: { item: Item; light: string }) {
  const one = item.category === '连体装'
  const jumpsuit = one && /裤|jumpsuit/i.test(item.name)
  const short = /短袖|T\s*恤|短款|tee|t-shirt/i.test(item.name)
  const vest = /背心|吊带|无袖|tank|sleeveless/i.test(item.name)
  const collar = /衬衣|衬衫|翻领|polo|shirt/i.test(item.name) && !short
  const high = /高领|turtleneck/i.test(item.name)
  const width = item.cut === '宽松' ? 54 : item.cut === '修身' ? 36 : 44
  const sleeve = vest
    ? 'M119 108L95 119Q106 151 98 173'
    : short
      ? 'M119 108L80 122Q66 126 56 200L86 207L96 168'
      : 'M119 108L79 122Q64 126 62 171L49 323L77 328L95 175'
  const start = one ? 97 : 140 - width
  const right = vest
    ? 'L182 173Q174 151 185 119L161 108'
    : short
      ? 'L184 168L194 207L224 200Q214 126 200 122L161 108'
      : 'L185 175L203 328L231 323L218 171Q216 126 201 122L161 108'
  const center = one
    ? jumpsuit
      ? 'L90 331L85 550H124L140 340L156 550H195L190 331L183 263'
      : 'L68 496Q140 514 212 496L183 263'
    : `L${start} 290Q140 299 ${140 + width} 290L${140 + width} 263`
  const body = `${sleeve} L${start} 263 ${center} ${right} ${high ? 'L160 91H120L119 108' : 'Q140 146 119 108'}Z`
  return (
    <g
      data-shape={
        one ? (jumpsuit ? '连体裤' : '连衣裙') : vest ? '无袖' : short ? '短袖' : collar ? '翻领' : '长袖'
      }
      fill={swatch(item.color)}
    >
      <path d={body} />
      <path d={body} fill={light} stroke="none" />
      {!short && !vest && (
        <path d="M51 308L77 312M203 312L229 308M58 221L73 231M222 221L207 231" opacity=".5" fill="none" />
      )}
      {collar && (
        <>
          <path d="M119 102L140 125L124 145L109 112ZM161 102L140 125L156 145L171 112Z" />
          <path d="M140 125V291" fill="none" opacity=".55" />
          {[153, 184, 215, 246, 277].map((y) => (
            <circle key={y} r="1.75" cx="144" cy={y} fill="#f4f3ee" />
          ))}
        </>
      )}
      {high && <path d="M120 103Q140 110 160 103" fill="none" opacity=".5" />}
      {one && (
        <path
          d="M97 262Q140 270 183 262M97 269Q140 277 183 269 M110 290L97 398M170 290L183 398"
          fill="none"
          opacity=".44"
        />
      )}
      {/条纹|striped/i.test(item.name) &&
        [154, 173, 192, 211, 230, 249].map((y) => (
          <path key={y} d={`M103 ${y}Q140 ${y + 5} 177 ${y}`} fill="none" strokeWidth="4" opacity=".46" />
        ))}
    </g>
  )
}

function Outer({ item, light }: { item: Item; light: string }) {
  const puffer = /羽绒|棉服|puffer/i.test(item.name)
  const long = !/短/.test(item.name) && /大衣|长款|风衣|trench|overcoat/i.test(item.name)
  const y = long ? 448 : puffer ? 336 : 313
  const width = item.cut === '宽松' || puffer ? 60 : 51
  const panel = `M114 103L70 122Q57 126 55 158L40 322L78 330L90 204L${long ? 67 : 140 - width} ${y}L128 ${y + 4}L123 203Z`
  return (
    <g fill={swatch(item.color)} data-shape={puffer ? '绗缝外套' : long ? '长外套' : '短外套'}>
      {[false, true].map((right) => (
        <g key={String(right)} transform={right ? 'translate(280 0) scale(-1 1)' : undefined}>
          <path d={panel} />
          <path d={panel} fill={light} stroke="none" />
          <path d="M43 305L79 311M91 268L116 252M91 272L116 256" fill="none" opacity=".56" />
          {puffer ? (
            <path
              d="M79 148H116 M83 184H120 M89 224H122 M88 263H124 M84 302H125 M55 173L80 178M51 210L78 215M47 248L77 253 M45 283L76 288"
              fill="none"
              opacity=".57"
            />
          ) : (
            <>
              <path d="M114 103L87 134L102 139L93 155L124 228Z" />
              <path d="M87 134L109 131L124 228L93 155L102 139Z" fill="#172027" opacity=".10" />
            </>
          )}
          {long && <path d="M83 259L124 259L125 271L82 271Z" />}
        </g>
      ))}
      {!puffer && [233, 277].map((y) => <circle key={y} cx="117" cy={y} r="3" fill="#34393e" />)}
    </g>
  )
}

function Footwear({ item, light }: { item: Item; light: string }) {
  const high = /长靴|高筒|knee.high/i.test(item.name)
  const tall = high ? 427 : /靴|boot/i.test(item.name) ? 506 : 548
  const trainer = /运动|球鞋|德训|跑鞋|sneaker|trainer/i.test(item.name)
  const shape = `M86 ${tall}H119L121 578Q102 588 64 583Q60 573 70 569L87 558Z`
  return (
    <g data-shape={high ? '高筒靴' : trainer ? '运动鞋' : '鞋履'} fill={swatch(item.color)}>
      {[false, true].map((right) => (
        <g key={String(right)} transform={right ? 'translate(280 0) scale(-1 1)' : undefined}>
          <path d={shape} />
          <path d={shape} stroke="none" fill={light} />
          <path d="M64 578Q99 582 120 573" fill="none" />
          {trainer && (
            <path
              d="M85 559L101 565M80 563L95 569M91 555L105 561"
              stroke="#fafafa"
              strokeWidth="2"
              fill="none"
            />
          )}
        </g>
      ))}
    </g>
  )
}

export function Sketch({ look }: { look: Look }) {
  const id = useId()
  const light = `url(#${id})`
  const get = (category: Item['category']) => look.pieces.find((i) => i.category === category)
  const shirt = get('连体装') ?? get('上装')
  const hem = get('下装'),
    coat = get('外套'),
    shoes = get('鞋履')
  return (
    <svg
      viewBox="0 0 280 620"
      className="sketch"
      role="img"
      aria-label="根据本套颜色和品类绘制的搭配线稿"
      stroke="#30343a"
      strokeWidth="1.25"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <title>{look.pieces.map((i) => i.name).join(' · ')}</title>
      <defs>
        <linearGradient id={id}>
          <stop stopColor="#1a2430" stopOpacity=".19" />
          <stop offset=".21" stopColor="#fff" stopOpacity=".21" />
          <stop offset=".4" stopColor="#38434c" stopOpacity=".05" />
          <stop offset=".63" stopColor="#fff" stopOpacity=".1" />
          <stop offset=".95" stopColor="#1f242a" stopOpacity=".21" />
        </linearGradient>
      </defs>
      <ellipse cx="140" cy="591" rx="89" ry="6" fill="#20242b" stroke="none" opacity=".11" />
      <g fill="#efe8df" stroke="#a9a29c">
        <path d="M121 83L120 106L82 125L52 323Q48 344 54 355Q61 365 65 356L68 342Q75 352 74 336L72 323L93 176L100 287H180L187 176L208 323L206 336Q205 352 212 342L215 356Q219 365 226 355Q232 344 228 323L198 125L160 106L159 83Z" />
        <path d="M108 48Q109 14 140 14T172 48L168 75Q154 99 140 99Q126 99 112 75Z" />
        <path
          fill="#3b3c40"
          stroke="none"
          d="M109 63Q90 13 135 9Q182 3 172 64L166 44L158 29Q142 45 114 45Z"
        />
        <path d="M100 272L91 559H117L140 340L163 559H189L180 272Z" />
      </g>
      {hem && <Hem item={hem} light={light} />}
      {shirt && <Shirt item={shirt} light={light} />}
      {coat && <Outer item={coat} light={light} />}
      {shoes && <Footwear item={shoes} light={light} />}
    </svg>
  )
}
