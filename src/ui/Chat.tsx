import { useEffect, useRef, useState } from 'react'
import { ArrowUp, RotateCcw } from 'lucide-react'
import { blocked, command, fitQuestion, type ChangeSet } from '../domain/assistant'
import { lastingRequest, temporaryWish } from '../domain/personalization'
import { request, useCapabilities } from '../services/api'
import { instructionSchema } from '../services/vision'
import { useStore } from '../state'
import { Mini } from './art'
import { Check, Sheet } from './controls'

const examples = {
  今日: ['保留裤子，换件上衣', '换双更耐走的鞋', '今天休闲一点'],
  衣橱: ['换件外套', '这条裤子在洗', '解锁裤子'],
  买不买: ['试穿时怎么感受？', '通勤，预算 600 元', '出差还缺什么鞋'],
  旅行: ['只带一双鞋', '第二天有雨', '第三天走路多'],
  我的: ['以后出差优先考虑走路舒适', '以后通勤优先机洗', '以后休闲喜欢宽松'],
}
export function Chat() {
  const state = useStore()
  const { messages, setMessages, canUndo, undo, update, look, ctx, page, purchase, trip } = state
  const [text, type] = useState('')
  const [web, enable] = useState(false)
  const [busy, wait] = useState(false)
  const caps = useCapabilities()
  const active = useRef<AbortController | null>(null)
  const last = useRef<HTMLDivElement>(null)
  useEffect(() => () => active.current?.abort(), [])
  const length = messages.length
  useEffect(() => {
    if (length) last.current?.scrollIntoView({ block: 'nearest' })
  }, [length])
  async function send(value: string) {
    const input = value.trim()
    if (!input || busy) return
    const pending = new AbortController()
    active.current = pending
    wait(true)
    type('')
    let result: ChangeSet = command(input, state)
    const localFit = page === '买不买' && purchase.item.name && fitQuestion(input)
    if (
      web &&
      caps?.assistant &&
      !blocked(input) &&
      !result.undo &&
      !localFit &&
      !lastingRequest(input) &&
      !temporaryWish(input)
    ) {
      try {
        const response = await request(
          'assistant',
          instructionSchema,
          {
            input,
            page,
            scene: page === '买不买' ? purchase.use || ctx.scene : ctx.scene,
            pieces: (page === '买不买' || page === '旅行' ? [] : look.pieces).map((i) => ({
              category: i.category,
              name: i.name,
              color: i.color,
              locked: look.locks.includes(i.id),
            })),
          },
          AbortSignal.any([pending.signal, AbortSignal.timeout(30000)]),
        )
        if (pending.signal.aborted) return
        if (
          response.instruction &&
          !blocked(response.instruction) &&
          !lastingRequest(response.instruction)
        ) {
          result = command(response.instruction, state)
        } else if (
          response.answer &&
          !result.data &&
          !result.ctx &&
          !result.trip &&
          !result.purchase &&
          !result.look
        ) {
          result = { message: response.answer }
        }
      } catch {
        if (pending.signal.aborted) return
        result = { ...result, message: `在线服务暂不可用，已转到本机处理。${result.message}` }
      }
    }
    const { message, undo: back, ...delta } = result
    if (back) undo()
    else if (Object.keys(delta).length) update(delta, undefined, true)
    const response = back ? (canUndo ? '已撤销上一步。' : '没有可撤销的操作。') : message
    setMessages((previous) => [...previous.slice(-29), { id: Date.now(), user: input, answer: response }])
    wait(false)
  }
  return (
    <Sheet
      title="问衣序"
      footer={
        <form
          className="chat-compose"
          onSubmit={(e) => {
            e.preventDefault()
            send(text)
          }}
        >
          <input
            value={text}
            onChange={(e) => type(e.target.value)}
            aria-label="告诉衣序"
            placeholder="说说你想调整的地方…"
            maxLength={500}
          />
          <button className="btn primary" disabled={busy || !text.trim()} type="submit" aria-label="发送">
            <ArrowUp />
          </button>
        </form>
      }
    >
      <div className="stack">
        <div className="split">
          <small>
            {page} · {web ? '在线 AI' : '本机指令'} · 仅本次对话
          </small>
          <button type="button" className="link" disabled={!canUndo || busy} onClick={() => send('撤销')}>
            <RotateCcw />
            撤销
          </button>
        </div>
        {page === '买不买' ? (
          <p className="note">
            {purchase.item.name || '待选商品'} · {purchase.use || ctx.scene}
          </p>
        ) : page === '旅行' ? (
          <p className="note">
            {trip.city || '待定目的地'} · {trip.days.length} 天 · {trip.oneShoe ? '一双鞋' : '鞋履不限'}
          </p>
        ) : (
          <div className="chat-pieces">
            {look.pieces.map((i) => (
              <div key={i.id}>
                <Mini item={i} />
                <small>
                  {look.locks.includes(i.id) ? '锁定 · ' : ''}
                  {i.name}
                </small>
              </div>
            ))}
          </div>
        )}
        {caps?.assistant && (
          <Check
            label={
              '启用在线理解。将本次输入和当前单品名称、颜色、锁定状态交给 ' +
              caps.provider +
              '，服务商按其政策处理。'
            }
            checked={web}
            onChange={enable}
          />
        )}
        <div className="chips">
          {examples[page].map((prompt) => (
            <button type="button" key={prompt} disabled={busy} onClick={() => send(prompt)}>
              {prompt}
            </button>
          ))}
        </div>
        <div aria-live="polite" className="stack">
          {messages.map((m) => (
            <div key={m.id} className="chat-pair">
              <p>{m.user}</p>
              <p>{m.answer}</p>
            </div>
          ))}
          {busy && <p role="status">正在核对当前选择…</p>}
        </div>
        <div ref={last} />
      </div>
    </Sheet>
  )
}
