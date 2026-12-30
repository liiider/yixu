import { useEffect, useRef, useState } from 'react'
import { ArrowUp, ImagePlus, Sparkles } from 'lucide-react'
import { addDays, dayLabel, localDate } from '../domain/defaults'
import { planDraft, readItinerary, readTripScreenshot } from '../domain/itinerary'
import { scenes, type Trip } from '../domain/schema'
import { request, useCapabilities } from '../services/api'
import { preparePhoto } from '../services/photo'
import { itinerarySchema, type Itinerary } from '../services/vision'
import { Field, Text, Segment, Choice, Check } from './controls'

export function TripBrief({ trip, use }: { trip: Trip; use: (draft: Trip) => void }) {
  const caps = useCapabilities()
  const [text, setText] = useState('')
  const [image, setImage] = useState('')
  const [busy, wait] = useState(false)
  const [progress, report] = useState<number>()
  const [error, fail] = useState('')
  const [info, propose] = useState<Itinerary>()
  const [missing, setMissing] = useState({ city: false, start: false, days: false })
  const file = useRef<HTMLInputElement>(null)
  const latest = useRef<AbortController | null>(null)
  useEffect(() => () => latest.current?.abort(), [])
  const today = localDate()
  const draft = info ? planDraft(info, trip) : undefined
  function preview(next?: Itinerary) {
    if (!next || (!next.city && !next.start && !next.days?.length)) {
      fail('这趟去哪儿、待几天？支持 1 至 3 天。')
      return
    }
    fail('')
    setMissing({ city: !next.city && !trip.city, start: !next.start, days: !next.days })
    propose(next)
  }
  function reset() {
    fail('')
    setImage('')
    propose(undefined)
  }
  async function pick(f?: File) {
    if (!f) return
    reset()
    wait(true)
    try {
      const prepared = await preparePhoto(f)
      setImage(prepared.image)
    } catch {
      fail('图片没读清，试试换一张 JPG、PNG 或 WebP 截图。')
    } finally {
      wait(false)
    }
  }
  async function scan() {
    if (!image || busy) return
    const controller = new AbortController()
    latest.current = controller
    report(0)
    wait(true)
    fail('')
    try {
      const { readImageText } = await import('../services/ocr')
      const raw = await readImageText(image, controller.signal, report)
      const found = raw && readTripScreenshot(raw, today)
      if (!controller.signal.aborted) {
        if (found) preview(found)
        else fail('请截取城市和日期，或改用文字。')
      }
    } catch {
      if (!controller.signal.aborted) fail('未识别行程，请重试或改用文字。')
    } finally {
      if (!controller.signal.aborted) {
        report(undefined)
        wait(false)
      }
    }
  }
  async function online() {
    const controller = new AbortController()
    latest.current = controller
    wait(true)
    fail('')
    try {
      const payload = image ? { photo: image, today } : { description: text.trim(), today }
      const result = await request(
        'itinerary',
        itinerarySchema,
        payload,
        AbortSignal.any([controller.signal, AbortSignal.timeout(60000)]),
      )
      if (!controller.signal.aborted) preview(result)
    } catch {
      if (!controller.signal.aborted) fail('行程暂时没读出来，可改用本机整理。')
    } finally {
      wait(false)
    }
  }
  if (draft && info) {
    const notes = [
      draft.oneShoe && '只带一双鞋',
      draft.days.some((_, i) => !info.days?.[i]?.scene) && '未填活动按休闲安排',
      trip.packed.length > 0 && '保留已勾选行李',
    ]
      .filter(Boolean)
      .join(' · ')
    return (
      <section className="stack tight inset">
        <div className="split">
          <h3>
            {draft.city || '这趟旅行'} · {dayLabel(draft.start)}
            {draft.days.length > 1 ? ` – ${dayLabel(addDays(draft.start, draft.days.length - 1))}` : ''}
          </h3>
          <button type="button" className="link" onClick={() => propose(undefined)}>
            重新整理
          </button>
        </div>
        {missing.city && (
          <Text
            label="这趟去哪儿？"
            value={info.city ?? ''}
            limit={40}
            onChange={(city) => propose({ ...info, city })}
          />
        )}
        {missing.start && (
          <Text
            label="哪天出发？"
            type="date"
            value={draft.start}
            onChange={(start) => start && propose({ ...info, start })}
          />
        )}
        {missing.days && (
          <Segment
            label="待几天"
            options={['1 天', '2 天', '3 天']}
            value={`${draft.days.length} 天`}
            onChange={(v) => propose({ ...info, days: Array.from({ length: Number(v[0]) }, () => ({})) })}
          />
        )}
        <p>
          {draft.days
            .map(
              (d, i) =>
                '第' +
                (i + 1) +
                '天' +
                d.scene +
                (d.walk && d.scene !== '步行' ? '，走路多' : '') +
                (d.rain ? '，防雨' : ''),
            )
            .join(' · ')}
        </p>
        <details>
          <summary>调整这份草稿</summary>
          <div className="stack tight">
            {!missing.city && (
              <Text
                label="确认目的地"
                value={draft.city}
                limit={40}
                onChange={(city) => propose({ ...info, city })}
              />
            )}
            {!missing.start && (
              <Text
                type="date"
                label="确认出发日期"
                value={draft.start}
                onChange={(start) => start && propose({ ...info, start })}
              />
            )}
            {!missing.days && (
              <Segment
                label="确认天数"
                options={['1 天', '2 天', '3 天']}
                value={`${draft.days.length} 天`}
                onChange={(n) =>
                  propose({
                    ...info,
                    days: Array.from({ length: Number(n[0]) }, (_, i) => info.days?.[i] ?? {}),
                  })
                }
              />
            )}
            {draft.days.map((day, i) => (
              <Choice
                key={addDays(draft.start, i)}
                label={`第${i + 1}天活动`}
                options={scenes}
                value={day.scene}
                onChange={(scene) =>
                  propose({
                    ...info,
                    days: draft.days.map((_, n) =>
                      n === i
                        ? { ...info.days?.[n], scene, walk: scene === '步行' }
                        : (info.days?.[n] ?? {}),
                    ),
                  })
                }
              />
            ))}
            <Check
              label="这趟只带一双鞋"
              checked={draft.oneShoe}
              onChange={(oneShoe) => propose({ ...info, oneShoe })}
            />
          </div>
        </details>
        {notes && <small>{notes}</small>}
        <button
          type="button"
          className="btn primary"
          disabled={!draft.city.trim()}
          onClick={() => {
            use(draft)
            reset()
            setText('')
          }}
        >
          按这个安排行李
        </button>
      </section>
    )
  }
  return (
    <section className="stack tight">
      <div className="quick-entry">
        <Field label="说说这趟旅行">
          <input
            type="text"
            maxLength={500}
            value={text}
            disabled={busy}
            placeholder="周五去杭州三天，第二天走路多"
            onChange={(e) => {
              reset()
              setText(e.target.value)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) preview(readItinerary(text, today))
            }}
          />
        </Field>
        <button
          type="button"
          className="icon"
          aria-label="整理行程"
          title="本机整理行程"
          disabled={busy || !text.trim() || !!image}
          onClick={() => preview(readItinerary(text, today))}
        >
          <ArrowUp />
        </button>
      </div>
      <div className="stack tight">
        <input
          type="file"
          accept="image/jpeg,image/webp,image/png"
          ref={file}
          hidden
          aria-label="选择行程截图"
          onChange={(e) => {
            void pick(e.target.files?.[0])
            e.target.value = ''
          }}
        />
        {image && (
          <div className="evidence-preview">
            <img src={image} alt="行程截图预览" />
          </div>
        )}
        <div className="row">
          <button
            className="link"
            type="button"
            disabled={busy}
            onClick={() => (image ? reset() : file.current?.click())}
          >
            <ImagePlus />
            {image ? '移除截图' : '用行程截图'}
          </button>
          {image && (
            <button type="button" className="btn" disabled={busy} onClick={scan}>
              {progress === undefined ? '在本机读行程' : `本机识别 ${progress}%`}
            </button>
          )}
          {caps?.assistant && (image || text.trim()) && (
            <button className="btn" type="button" disabled={busy} onClick={online}>
              <Sparkles />
              {busy && progress === undefined ? '整理中…' : image ? '同意并识别截图' : '发给 AI 整理'}
            </button>
          )}
        </div>
        {image && <small>本机识别不上传截图，首次需联网。原图和全文不存入行程。</small>}
        {caps?.assistant && (image || text.trim()) && (
          <small>
            同意后向 {caps.provider} 发送{image ? '截图' : '文字'}和当天日期。
            {image && '请遮住姓名、订单号和证件。'}
          </small>
        )}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  )
}
