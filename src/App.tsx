import { BriefcaseBusiness, NotebookText, Shirt, ShoppingBag, UserRound } from 'lucide-react'
import { useEffect, useState } from 'react'
import { initialData, localDate } from './domain/defaults'
import { pages } from './domain/schema'
import { Provider, useController, useStore } from './state'
import { Account } from './ui/Account'
import { Chat } from './ui/Chat'
import { Sheet } from './ui/controls'
import { Inspiration, StylePicker } from './ui/Inspiration'
import { Basics, ItemSheet, Overview } from './ui/Items'
import { ProfilePage } from './ui/Profile'
import { GapSheet, Shopping } from './ui/Shopping'
import { Today } from './ui/Today'
import { Travel } from './ui/Travel'
import { ItemEditor, Wardrobe } from './ui/Wardrobe'
import { WeatherSheet } from './ui/Weather'

const tabs = {
  今日: NotebookText,
  衣橱: Shirt,
  买不买: ShoppingBag,
  旅行: BriefcaseBusiness,
  我的: UserRound,
}
const sections = { 今日: Today, 衣橱: Wardrobe, 买不买: Shopping, 旅行: Travel, 我的: ProfilePage }

function Overlay() {
  const { panel, close, replace } = useStore()
  if (!panel) return null
  switch (panel.type) {
    case 'chat':
      return <Chat />
    case 'weather':
      return <WeatherSheet />
    case 'item':
      return <ItemSheet key={panel.item.id} item={panel.item} detail={panel.detail} />
    case 'edit':
      return <ItemEditor key={panel.item.id} {...panel} />
    case 'gap':
      return <GapSheet />
    case 'basics':
      return <Basics />
    case 'overview':
      return <Overview />
    case 'style':
      return <StylePicker />
    case 'inspiration':
      return <Inspiration brand={panel.brand} />
    case 'account':
      return <Account />
    case 'reset':
      return (
        <Sheet
          title="清除本机资料"
          footer={
            <>
              <button className="btn" type="button" onClick={close}>
                取消
              </button>
              <button className="btn danger" type="button" onClick={() => replace(initialData())}>
                清除本机资料
              </button>
            </>
          }
        >
          <p>确认清除当前浏览器内的衣物、图片、个人资料与行程？此操作无法撤销。跨设备备份需另外删除。</p>
        </Sheet>
      )
    case 'confirm':
      return (
        <Sheet
          title={panel.title}
          footer={
            <>
              <button className="btn" type="button" onClick={close}>
                取消
              </button>
              <button
                className="btn primary"
                type="button"
                onClick={() => {
                  close()
                  panel.confirm()
                }}
              >
                {panel.action}
              </button>
            </>
          }
        >
          <p>{panel.body}</p>
        </Sheet>
      )
  }
}
export function App() {
  const store = useController()
  const { page, go, ready, ctx, open, warning, toast, panel, undo, canUndo } = store
  const Section = sections[page]
  const [offline, setOffline] = useState(() => navigator.onLine === false)
  useEffect(() => {
    const lost = () => setOffline(true)
    const restored = () => setOffline(false)
    window.addEventListener('offline', lost)
    window.addEventListener('online', restored)
    return () => {
      window.removeEventListener('offline', lost)
      window.removeEventListener('online', restored)
    }
  }, [])
  useEffect(() => {
    if (!canUndo || panel || !ready) return
    function shortcut(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.repeat ||
        e.isComposing ||
        e.altKey ||
        e.shiftKey ||
        !(e.ctrlKey || e.metaKey) ||
        e.key.toLowerCase() !== 'z'
      )
        return
      if (
        e.target instanceof Element &&
        e.target.closest('input, textarea, select, [contenteditable],dialog')
      )
        return
      e.preventDefault()
      undo()
    }
    document.addEventListener('keydown', shortcut)
    return () => document.removeEventListener('keydown', shortcut)
  }, [canUndo, panel, ready, undo])
  return (
    <Provider value={store}>
      <div className="sr">
        <h1>衣序 Yixu</h1>
      </div>
      <div aria-busy={!ready} inert={!ready} key={store.revision} data-saving={store.saving}>
        <header className="topbar">
          <button className="brand" type="button" onClick={() => go('今日')}>
            衣序
            {offline && (
              <small className="offline" title="断网时仍可查看和编辑本机衣橱" aria-live="polite">
                离线
              </small>
            )}
          </button>
          <button
            className="weather"
            type="button"
            title={`${ctx.source}天气 · 点此查看或修改`}
            aria-label={`天气与场合，${ctx.city} ${ctx.temp}°C，${ctx.source}`}
            onClick={() => open({ type: 'weather' })}
          >
            {ctx.date !== localDate() ? '明天 · ' : ''}
            {ctx.city}
            <span>{ctx.temp}°C</span>
            {(ctx.source === '示例' || ctx.source === '待更新') && (
              <small>{ctx.restricted ? '待确认' : ctx.source}</small>
            )}
          </button>
        </header>
        <nav aria-label="主要导航">
          {pages.map((name) => {
            const Icon = tabs[name]
            return (
              <button
                key={name}
                type="button"
                aria-current={name === page ? 'page' : undefined}
                onClick={() => go(name)}
              >
                <Icon />
                {name}
              </button>
            )
          })}
        </nav>
        {warning && (
          <div className="warning" role="alert">
            {warning}
            <button
              className="link"
              type="button"
              disabled={store.saving || !ready}
              onClick={store.retryStorage}
            >
              {store.persistent ? '重试保存' : '重试读取'}
            </button>
          </div>
        )}
        <Section />
        <Overlay />
        {toast && !panel && (
          <div role="status" className="toast">
            {store.saving ? '正在保存到本机…' : warning ? '当前修改仅本次有效' : toast.text}
            {toast.undo && canUndo && (
              <button type="button" onClick={undo}>
                撤销
              </button>
            )}
          </div>
        )}
      </div>
    </Provider>
  )
}
