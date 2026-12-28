import { useState } from 'react'
import { z } from 'zod'
import { dataSchema, withoutSignals, type Data } from '../domain/schema'
import { request, useCapabilities } from '../services/api'
import { useStore } from '../state'
import { Check, Segment, Sheet, Text } from './controls'

const response = z.object({ updated: z.string(), data: dataSchema.optional() })
const actions = { 创建: 'create', 更新: 'save', 恢复: 'load', 删除: 'delete' } as const
export function Account() {
  const { data, replace, notify, close } = useStore()
  const caps = useCapabilities()
  const [mode, setMode] = useState<keyof typeof actions>('创建')
  const [user, account] = useState('')
  const [password, key] = useState('')
  const [consent, ack] = useState(false)
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  const [restored, setRestored] = useState<Data>()
  const writing = mode === '创建' || mode === '更新'
  async function submit() {
    if (!consent || busy) return
    if (!/^[A-Za-z0-9_-]{3,40}$/.test(user.trim()) || password.length < 12) {
      fail('请填写有效账号，以及至少 12 位的口令。')
      return
    }
    wait(true)
    fail('')
    try {
      const result = await request(
        'backup',
        response,
        {
          action: actions[mode],
          user: user.trim(),
          password,
          data: writing ? withoutSignals(data) : undefined,
        },
        AbortSignal.timeout(60000),
      )
      key('')
      if (result.data) {
        setRestored(withoutSignals(result.data))
        return
      }
      notify(
        mode === '删除' ? '已删除远端备份' : `备份已保存 · ${new Date(result.updated).toLocaleString()}`,
      )
      close()
    } catch (e) {
      fail(e instanceof Error ? e.message : '无法连接备份服务')
    } finally {
      wait(false)
    }
  }
  return (
    <Sheet title="跨设备资料">
      {restored ? (
        <div className="stack">
          <h3>已找到 {restored.items.length} 件单品</h3>
          <p>继续将用远端档案、天气、衣橱和行程替换当前设备的资料。</p>
          <button type="button" className="btn primary" onClick={() => replace(restored)}>
            确认恢复到本机
          </button>
          <button type="button" className="btn" onClick={close}>
            取消
          </button>
        </div>
      ) : (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
        >
          <p>
            用备份账号在其他设备手动恢复。只有主动保存时才发送个人档案、衣橱和已保留的照片、天气与行程。服务端使用口令派生的密钥加密备份，口令无法找回。
          </p>
          {caps?.sync ? (
            <>
              <Segment
                options={['创建', '更新', '恢复', '删除'] as const}
                label="备份操作"
                value={mode}
                onChange={(v) => {
                  setMode(v)
                  ack(false)
                  fail('')
                }}
              />
              <Text
                label="备份账号"
                value={user}
                onChange={account}
                limit={40}
                placeholder="3–40 位字母、数字、下划线或短横线"
                required
              />
              <Text
                label="备份口令"
                value={password}
                onChange={key}
                type="password"
                limit={128}
                placeholder="至少 12 位"
                required
              />
              <Check
                label={
                  mode === '删除'
                    ? '确认删除此账号和远端备份，本机保留'
                    : writing
                      ? `同意将上述资料发送至本站并${mode === '创建' ? '创建新备份' : '覆盖旧备份'}`
                      : '同意登录并读取备份，稍后确认是否替换本机资料'
                }
                checked={consent}
                onChange={ack}
              />
              <button
                className={`btn ${mode === '删除' ? 'danger' : 'primary'}`}
                type="submit"
                disabled={!consent || busy}
              >
                {busy ? '处理中…' : mode === '创建' ? '创建账号并备份' : `验证口令并${mode}`}
              </button>
            </>
          ) : (
            <p className="note">
              {caps ? '当前站点暂未启用跨设备备份。资料仍在本机。' : '正在检查备份服务…'}
            </p>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </form>
      )}
    </Sheet>
  )
}
