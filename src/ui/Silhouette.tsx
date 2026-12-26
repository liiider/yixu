import { useId } from 'react'
import type { Category } from '../domain/schema'

const shapes: Record<Category, { outline: string; stitch: string; detail?: string }> = {
  上装: {
    outline:
      'M76 24Q100 32 124 24L157 40Q163 43 167 59L191 149L166 159L143 88L145 179Q100 186 55 179L57 88L34 159L9 149L33 59Q37 43 43 40Z',
    stitch:
      'M74 25Q100 60 126 25M69 28Q100 73 131 28M43 41L57 88M157 41L143 88M55 169Q99 176 145 169M12 140L37 150M188 140L163 150',
    detail: 'M57 90L65 153L59 170M143 89L135 150L142 164M54 154L89 163L55 163',
  },
  外套: {
    outline:
      'M81 20H119L133 30L159 39Q168 42 173 66L193 158L169 166L145 95L148 179Q100 184 52 179L55 95L31 166L7 158L27 66Q32 42 41 39L67 30Z',
    stitch:
      'M80 20L100 48L120 20M67 30L69 59L97 45M133 30L131 59L103 45M98 47V181M102 47V181M40 41Q45 65 55 95M160 41Q155 65 145 95M55 170H147M9 149L34 157M166 157L191 149M59 144L80 125L83 129L62 148ZM141 144L120 125L117 129L138 148Z',
    detail:
      'M80 20H120L100 48ZM55 96L66 127L54 135M145 96L135 128L146 135M54 162L98 171H53M146 162L102 171H147',
  },
  下装: {
    outline: 'M58 15Q100 20 142 15L149 60L155 183L114 186L100 78L86 186L45 183L51 60Z',
    stitch:
      'M57 26Q100 32 143 26M69 17V28M131 17V28M98 29V75M107 29V53Q107 60 98 63M78 28Q75 46 53 48M122 28Q125 46 147 48M45 176L87 179M113 179L155 176',
    detail: 'M100 77L75 180L85 182M100 77L125 180L115 182M51 54L72 48L52 61M149 54L128 48L148 61',
  },
  连体装: {
    outline:
      'M79 17Q100 35 121 17L145 27L160 68L140 75L127 53L123 86Q138 126 156 176Q100 195 44 176Q62 126 77 86L73 53L60 75L40 68L55 27Z',
    stitch:
      'M76 18Q100 64 124 18M55 27L73 53M145 27L127 53M77 82H123M77 88H123M46 170Q100 188 154 170M97 89L92 133M104 89L110 117',
    detail: 'M77 90L70 175L59 177M123 90L130 175L141 177M100 100L106 184H96',
  },
  鞋履: {
    outline:
      'M26 56L29 42Q47 58 63 54L81 37Q100 62 142 74L164 80Q176 84 174 98Q152 106 27 97Q18 73 26 56ZM174 126L171 112Q153 128 137 124L119 107Q100 132 58 144L36 150Q24 154 26 168Q48 176 173 167Q182 143 174 126Z',
    stitch:
      'M24 86Q118 96 174 89M24 60L48 68L53 89M73 49L103 70L136 73M80 59L89 50M90 65L100 58M102 70L111 63M137 74L147 90M176 156Q82 166 26 159M176 130L152 138L147 159M127 119L97 140L64 143M120 129L111 120M110 135L100 128M98 140L89 133M63 144L53 160',
    detail: 'M25 87Q90 95 174 90L174 98Q137 104 27 97ZM175 157Q110 165 26 160L26 168Q63 174 173 167Z',
  },
}
export function Silhouette({ category }: { category: Category }) {
  const id = useId()
  const { outline, stitch, detail } = shapes[category]
  return (
    <svg aria-hidden="true" className="silhouette" viewBox="0 0 200 200" strokeLinejoin="round">
      <defs>
        <linearGradient id={id} x2="1" y2=".12">
          {[
            [0, 0.14],
            [0.17, 0.025],
            [0.27, 0.16],
            [0.34, 0],
            [0.67, 0.03],
            [0.74, 0.19],
            [0.87, 0.04],
            [1, 0.12],
          ].map(([p, o]) => (
            <stop key={p} offset={p} stopColor="#07111f" stopOpacity={o} />
          ))}
        </linearGradient>
      </defs>
      <path d={outline} fill="var(--swatch)" stroke="#151c2626" />
      <path d={outline} fill={`url(#${id})`} />
      <path d={detail} fill="#020b1719" />
      <path d={stitch} fill="none" stroke="#00061350" strokeWidth="1.4" />
      <path d={stitch} fill="none" stroke="#ffffff45" strokeWidth=".8" transform="translate(0 1)" />
    </svg>
  )
}
