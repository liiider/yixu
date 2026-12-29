import { useState } from 'react'
import { Cloud, CloudCheck, CloudOff, RefreshCw } from 'lucide-react'
import { useStore } from '../state'
import type { Status } from '../services/device'
import { Field, Segment, Sheet } from './controls'

function summary(status: Status) {
  switch (status.phase) {
    case 'saved':
      return '衣橱已同步'
    case 'offline':
      return '已存本机，联网后继续'
    case 'expired':
      return '重新登录后继续同步'
    case 'error':
      return '同步已暂停'
    case 'working':
      return status.progress ? `正在同步照片 ${status.progress}` : '正在同步衣橱'
    case 'pending':
      return '等待同步'
    default:
      return '登录同步'
  }
}
function StatusIcon({ status }: { status: Status }) {
  const Icon =
    status.phase === 'saved'
      ? CloudCheck
      : ['offline', 'error', 'expired'].includes(status.phase)
        ? CloudOff
        : status.phase === 'working'
          ? RefreshCw
          : Cloud
  return <Icon size={17} aria-hidden="true" />
}
export function SyncEntry({ compact = false }: { compact?: boolean }) {
  const { cloud, open } = useStore()
  const title = cloud.owner ? summary(cloud) : '登录同步'
  return (
    <button
      type="button"
      className={compact ? 'link cloud-link' : 'btn cloud-link'}
      aria-label={cloud.owner ? '衣橱同步' : title}
      aria-haspopup="dialog"
      onClick={() => open({ type: 'account', cloud: true })}
    >
      <StatusIcon status={cloud} />
      {title}
    </button>
  )
}
export function SyncSheet() {
  const { device, cloud, data, close, warning, persistent, saving } = useStore()
  const [mode, select] = useState<'登录' | '创建账号'>('登录')
  const [user, change] = useState(cloud.owner?.user ?? '')
  const [password, key] = useState('')
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  const creating = mode === '创建账号'
  const expired = cloud.phase === 'expired'
  const photos = data.items.filter((row) => row.photo)
  const unavailable = !!warning || !persistent
  async function perform(action: () => Promise<void>) {
    if (busy) return
    fail('')
    wait(true)
    try {
      await action()
      key('')
    } catch (e) {
      fail(e instanceof Error ? e.message : '暂时无法连接，请稍后再试。')
    } finally {
      wait(false)
    }
  }
  return (
    <Sheet
      title="衣橱同步"
      onDismiss={() => {
        if (!busy) close()
      }}
    >
      <div className="stack cloud-sheet">
        <div className="stack tight" aria-live="polite">
          {cloud.owner ? (
            <h3 className="row">
              <StatusIcon status={cloud} />
              {summary(cloud)}
            </h3>
          ) : (
            <h3>换了设备，衣橱也跟着你。</h3>
          )}
          <p className="muted">
            {cloud.owner ? `${cloud.owner.user} · ` : '本机有 '}
            {data.items.length} 件单品 · {photos.length} 张照片
          </p>
          {photos.length > 0 && (
            <div aria-hidden="true" className="cloud-thumbs">
              {photos.slice(0, 4).map((item) => (
                <img key={item.id} alt="" src={item.photo} />
              ))}
              {photos.length > 4 && <small>+{photos.length - 4}</small>}
            </div>
          )}
          {cloud.owner && cloud.synced && (
            <small>上次同步 {new Date(cloud.synced).toLocaleString('zh-CN', { hour12: false })}</small>
          )}
          {!!cloud.conflicts && (
            <p className="note">
              有 {cloud.conflicts} 件衣服同时改过，两版都留下了。可以在衣橱里挑一版保留。
            </p>
          )}
        </div>
        {!cloud.owner || expired ? (
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault()
              void perform(() => device.login(creating ? 'register' : 'login', user, password))
            }}
          >
            {!expired && (
              <Segment
                label="账号操作"
                options={['登录', '创建账号'] as const}
                value={mode}
                onChange={(value) => {
                  if (!busy) {
                    select(value)
                    key('')
                    fail('')
                  }
                }}
              />
            )}
            <Field label="衣序账号">
              <input
                name="username"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                required
                placeholder="3–40 位字母、数字、短横线或下划线"
                maxLength={40}
                value={user}
                disabled={busy || expired}
                onChange={(e) => change(e.target.value)}
              />
            </Field>
            <Field
              label="密码"
              tip={creating ? '请让密码管理器记住它。忘记密码后暂时无法找回衣橱。' : undefined}
            >
              <input
                name="password"
                type="password"
                required
                autoComplete={creating ? 'new-password' : 'current-password'}
                placeholder="至少 12 位"
                maxLength={128}
                disabled={busy}
                value={password}
                onChange={(e) => key(e.target.value)}
              />
            </Field>
            <small>
              {expired
                ? '在本机改过的衣服会自动补传。'
                : '登录后自动合并两边的衣橱。已保存的单品资料和照片会加密存入云端，之后的修改和移除也会同步。'}
              身体档案、行程和 AI 设置留在本机。
            </small>
            {unavailable && <p className="note">本机资料还没存好，请先在页面上重试。</p>}
            <button type="submit" className="btn primary" disabled={busy || unavailable}>
              {busy ? '正在连接…' : creating ? '创建并同步' : '登录并同步'}
            </button>
          </form>
        ) : (
          <>
            <p className="note">
              {cloud.phase === 'offline'
                ? '照常整理就好。网络恢复后，改动会自动补上。'
                : '用同一账号登录其他设备，就能接着用这份衣橱。'}
              仅同步单品资料和已保留的照片。身体档案、行程和 AI 设置不随账号同步。
            </p>
            <button
              type="button"
              className="btn primary"
              disabled={busy || saving || unavailable || cloud.phase === 'working'}
              onClick={() => void perform(() => device.sync())}
            >
              <RefreshCw size={16} />
              立即同步
            </button>
          </>
        )}
        {(error || cloud.message) && (
          <p className="error" role="alert">
            {error || cloud.message}
          </p>
        )}
        {cloud.owner && (
          <div className="stack tight">
            <button
              type="button"
              className="btn"
              disabled={busy || saving || unavailable}
              onClick={() => void perform(() => device.logout())}
            >
              退出登录
            </button>
            <small>
              退出后回到空白访客衣橱。未上传的改动和个人档案会留在此浏览器，用原账号登录后可继续。
            </small>
          </div>
        )}
      </div>
    </Sheet>
  )
}
