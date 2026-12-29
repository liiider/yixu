import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronRight, SlidersHorizontal } from 'lucide-react'
import { connectAI, disconnectAI, useAIConnection, useSiteCapabilities } from '../services/api'
import { aiActions, defaultAI, type AIOptions } from '../services/ai-options'
import { Check, Field, Sheet, Text } from './controls'

const labels = { recognize: '衣物识别', assistant: '问衣序', itinerary: '旅行安排', render: '模特示意图' }
export function AIEntry({ compact = false, disabled = false }: { compact?: boolean; disabled?: boolean }) {
  const [open, show] = useState(false)
  const connection = useAIConnection()
  const personal = typeof connection === 'object'
  return (
    <>
      <button
        type="button"
        className={compact ? 'link ai-link' : 'split feed-row ai-entry'}
        aria-label="AI 设置"
        aria-haspopup="dialog"
        disabled={disabled}
        onClick={() => show(true)}
      >
        {compact ? (
          <>
            <SlidersHorizontal size={15} />
            AI 设置
          </>
        ) : (
          <>
            <span>
              <strong>AI 设置</strong>
              <small>
                {personal
                  ? connection.options.model
                  : connection === 'off'
                    ? '本次仅用本机识别'
                    : connection === 'expired'
                      ? '个人连接已过期'
                      : '密钥、模型与提示词'}
              </small>
            </span>
            <ChevronRight size={17} />
          </>
        )}
      </button>
      {open && createPortal(<AISettings dismiss={() => show(false)} />, document.body)}
    </>
  )
}

export function AISettings({ dismiss }: { dismiss: () => void }) {
  const connection = useAIConnection()
  const site = useSiteCapabilities()
  const active = typeof connection === 'object' ? connection : undefined
  const [options, set] = useState(active?.options ?? defaultAI)
  const [verify, check] = useState(true)
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const [notice, announce] = useState('')
  const password = useRef<HTMLInputElement>(null)
  const pending = useRef<AbortController | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  useEffect(() => () => pending.current?.abort(), [])
  const update = (patch: Partial<AIOptions>) => {
    set({ ...options, ...patch })
    announce('')
    fail('')
  }
  function feedback() {
    scroller.current?.scrollIntoView?.({ block: 'start' })
  }
  async function apply(mode: 'personal' | 'site' | 'off') {
    if (busy) return
    const run = new AbortController()
    pending.current = run
    wait(true)
    fail('')
    announce('')
    try {
      if (mode === 'personal') {
        await connectAI(
          password.current?.value ?? '',
          options,
          verify,
          AbortSignal.any([run.signal, AbortSignal.timeout(21000)]),
        )
        announce(verify ? '模型权限已核对。下次识别会使用你的设置。' : '已应用，尚未核对模型权限。')
      } else {
        await disconnectAI(mode)
        set(defaultAI)
        announce(mode === 'site' ? '已切回本站 AI。' : '已关闭本次在线 AI。仍可在本机读截图。')
      }
      if (password.current) password.current.value = ''
    } catch (e) {
      if (!run.signal.aborted)
        fail(
          mode !== 'personal'
            ? '本页已断开。加密 Cookie 将在一小时内过期。'
            : e instanceof Error
              ? e.message
              : '暂时无法连接，请稍后重试。',
        )
    } finally {
      if (!run.signal.aborted) {
        wait(false)
        feedback()
      }
    }
  }
  const description = active
    ? `个人 OpenAI · ${active.options.model}`
    : connection === 'expired'
      ? '个人连接已过期'
      : connection === 'off'
        ? '仅用本机识别'
        : site?.assistant
          ? `本站 AI · ${site.provider}`
          : site
            ? '仅用本机识别'
            : '正在检查本站服务…'
  return (
    <Sheet
      title="AI 设置"
      onDismiss={dismiss}
      footer={
        <>
          <button className="btn" type="button" onClick={dismiss}>
            {notice ? '完成' : '返回'}
          </button>
          <button
            className="btn primary"
            type="button"
            disabled={busy}
            onClick={() => void apply('personal')}
          >
            {busy ? '正在处理…' : active ? '应用更改' : verify ? '验证并连接' : '连接个人 AI'}
          </button>
        </>
      }
    >
      <div className="stack ai-settings" ref={scroller}>
        <div className="inset stack tight">
          <strong>{description}</strong>
          <small>
            {active
              ? `${active.verified ? '已核对模型权限。' : '尚未核对权限。'}仅当前标签页，最晚 ${new Date(active.expires).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })} 失效。`
              : site?.assistant && connection === 'site'
                ? '可以直接用本站的测试额度。想用自己的模型，再填写下面的资料。'
                : '照片可以先留在本机。连接后，也会等你点头才送去识别。'}
          </small>
          <div className="row">
            {site?.assistant && connection !== 'site' && (
              <button className="link" type="button" disabled={busy} onClick={() => void apply('site')}>
                使用本站 AI
              </button>
            )}
            {(active || (connection === 'site' && (site?.assistant || site?.render))) && (
              <button className="link" type="button" disabled={busy} onClick={() => void apply('off')}>
                {active ? '断开个人 AI' : '本次仅用本机'}
              </button>
            )}
          </div>
        </div>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {notice && <p role="status">{notice}</p>}
        <fieldset className="stack" disabled={busy}>
          <Field
            label="个人 OpenAI 密钥"
            tip="通过本站服务端连接 OpenAI。密钥仅用于本次连接，不进入衣橱和备份。刷新后需重新连接，最长一小时。"
          >
            <input
              ref={password}
              type="password"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={512}
              placeholder={active ? '留空沿用本次密钥' : '粘贴 API Key'}
            />
          </Field>
          <Text
            label="识别与对话模型"
            value={options.model}
            limit={90}
            placeholder={defaultAI.model}
            onChange={(model) => update({ model })}
          />
          <Field
            label="图片精细度"
            tip="读吊牌、尺码表和小字时建议用高清。个人模型的调用按你的 OpenAI 账户计费。"
          >
            <select
              value={options.detail}
              onChange={(e) => update({ detail: e.target.value as AIOptions['detail'] })}
            >
              <option value="high">高清</option>
              <option value="auto">自动</option>
              <option value="low">低清 · 节省用量</option>
            </select>
          </Field>
          <details>
            <summary>自定义提示词</summary>
            <div className="stack">
              <small>按用途调整。识别仍会核对原文，缺少依据的资料先留空。请勿写入隐私或密钥。</small>
              {aiActions
                .filter((id) => id !== 'render' || options.render)
                .map((id) => (
                  <Field key={id} label={`${labels[id]}提示词`}>
                    <textarea
                      rows={4}
                      maxLength={1200}
                      value={options.prompts[id]}
                      onChange={(e) => update({ prompts: { ...options.prompts, [id]: e.target.value } })}
                    />
                  </Field>
                ))}
              <button className="link" type="button" onClick={() => update({ prompts: defaultAI.prompts })}>
                恢复默认提示词
              </button>
            </div>
          </details>
          <details>
            <summary>图像生成与连接选项</summary>
            <div className="stack">
              <Check
                label="允许生成模特示意图，单独计费"
                checked={options.render}
                onChange={(render) => update({ render })}
              />
              {options.render && (
                <Text
                  label="图像生成模型"
                  limit={90}
                  value={options.imageModel}
                  onChange={(imageModel) => update({ imageModel })}
                />
              )}
              <Check label="连接时核对模型访问权限" checked={verify} onChange={check} />
              <small>核对时只查询模型信息，不发送图片。如果密钥没有读取模型列表的权限，可关闭此项。</small>
              <button
                className="link"
                type="button"
                onClick={() => {
                  set(defaultAI)
                  check(true)
                  fail('')
                  announce('已还原默认参数，应用后生效。')
                }}
              >
                还原默认参数
              </button>
            </div>
          </details>
        </fieldset>
      </div>
    </Sheet>
  )
}
