import { useState } from 'react'
import { ArrowUpRight, ChevronRight, Plus } from 'lucide-react'
import { localDate, newItem, preferences } from '../domain/defaults'
import { colorKey } from '../domain/identity'
import { resetScene } from '../domain/personalization'
import { categories, cuts, scenes, styles, type Preferences, type Profile } from '../domain/schema'
import { useStore } from '../state'
import { ItemLine, LookPhoto } from './art'
import { AIEntry } from './AISettings'
import { SyncEntry } from './Sync'
import { useSiteCapabilities } from '../services/api'
import { Check, Choice, NumberField, PageHead, Tags, Text } from './controls'

const fields = {
  height: '身高',
  weight: '体重',
  shoulder: '肩宽',
  chest: '胸围',
  waist: '腰围',
  hip: '臀围',
  leg: '腿长',
  foot: '脚长',
}
export function ProfilePage() {
  const { data, open, update, cloud } = useStore()
  const site = useSiteCapabilities()
  const available = !!(cloud.owner || site?.cloud)
  const p = data.profile
  const [scene, change] = useState<keyof Profile['preferences']>('通勤')
  const pref = preferences(data, scene, true)
  const hints = p.learnColors ? (p.colorHints?.[scene] ?? []) : []
  const palette = new Map<string, string>()
  for (const item of data.items) {
    const key = colorKey(item.color)
    if (
      item.status === '可穿' &&
      key &&
      key.length <= 16 &&
      !/[、，,]/.test(item.color) &&
      !palette.has(key)
    )
      palette.set(key, item.color)
    if (palette.size >= 8) break
  }
  const colors = pref.colors.split(/[、，,\s]+/).filter(Boolean)
  function forget(tone: string) {
    const colorHints = { ...p.colorHints, [scene]: hints.filter((v) => v.tone !== tone) }
    if (!colorHints[scene]?.length) delete colorHints[scene]
    update({ data: { ...data, profile: { ...p, colorHints } } }, `已忘记${scene}时对${tone}的倾向`, true)
  }
  const refs = data.items.filter((i) => i.reference)
  function patch(delta: Partial<Profile>) {
    update({ data: { ...data, profile: { ...p, ...delta } } })
  }
  function revise(delta: Partial<Preferences>) {
    patch({ preferences: { ...p.preferences, [scene]: { ...pref, ...delta } } })
  }
  return (
    <main className="page">
      <PageHead kicker="04 / Profile" title="我的">
        {available ? (
          <SyncEntry />
        ) : (
          <button className="btn" type="button" onClick={() => open({ type: 'account' })}>
            跨设备资料
          </button>
        )}
      </PageHead>
      <div className="columns">
        <div className="stack profile-blocks">
          <div className="split">
            <h3>个人档案</h3>
            <small>仅保存在本机 · 自动保存</small>
          </div>
          <Text
            label="称呼"
            limit={24}
            value={p.name}
            onChange={(name) => patch({ name })}
            placeholder="选填"
          />
          <AIEntry />
          <details>
            <summary>身体净尺寸</summary>
            <div className="stack">
              <p className="muted">本人填写 · 使用厘米和千克。所有数据可跳过，仅在授权后用于合身分析。</p>
              <Check
                label="允许用我的净尺寸估算衣物松量"
                checked={p.consent}
                onChange={(consent) => patch({ consent })}
              />
              <div className="pair">
                {Object.entries(fields).map(([key, title]) => (
                  <NumberField
                    key={key}
                    label={title + (key === 'weight' ? ' kg' : ' cm')}
                    min={0.1}
                    max={key === 'weight' ? 650 : 400}
                    value={p.body[key as keyof typeof fields]}
                    onChange={(v) => {
                      if (v === undefined || (v > 0 && v <= (key === 'weight' ? 650 : 400)))
                        patch({ body: { ...p.body, [key]: v, measured: p.body.measured ?? localDate() } })
                    }}
                  />
                ))}
              </div>
              <Text
                label="测量日期"
                type="date"
                value={p.body.measured ?? ''}
                onChange={(v) => {
                  if (!v || v <= localDate()) patch({ body: { ...p.body, measured: v || undefined } })
                }}
                max={localDate()}
              />
              <button
                className="link"
                type="button"
                onClick={() =>
                  open({
                    type: 'confirm',
                    title: '删除净尺寸',
                    body: '清除本机身体净尺寸和测量日期，并停止用它们进行分析。',
                    action: '确认清除',
                    confirm: () => patch({ body: {}, consent: false }),
                  })
                }
              >
                清除身体数据
              </button>
            </div>
          </details>
          <details>
            <summary>合身参照 · {refs.length}</summary>
            <div className="stack tight">
              <small>选一件穿着最自在的旧衣。下次看新衣，就能从你熟悉的感觉开始比。</small>
              {refs.map((i) => (
                <ItemLine
                  key={i.id}
                  item={i}
                  onClick={() => open({ type: 'edit', item: i, reference: true })}
                />
              ))}
              <button
                className="btn"
                type="button"
                onClick={() =>
                  open({ type: 'edit', item: { ...newItem(), reference: true }, reference: true })
                }
              >
                <Plus />
                添加最合身的一件
              </button>
              {data.items
                .filter((i) => i.status === '可穿' && !i.reference)
                .map((i) => (
                  <ItemLine
                    key={i.id}
                    item={i}
                    note={`选为${i.category}参照`}
                    onClick={() => open({ type: 'edit', item: { ...i, reference: true }, reference: true })}
                  />
                ))}
            </div>
          </details>
          <details>
            <summary>体感与版型</summary>
            <div className="stack">
              <Choice
                label="温度偏好"
                value={p.thermal}
                options={['正常', '怕热', '怕冷']}
                onChange={(thermal) => patch({ thermal })}
              />
              <div className="pair">
                <Text
                  label="肩部松量"
                  placeholder="偏好自然落肩"
                  value={p.shoulderEase}
                  onChange={(shoulderEase) => patch({ shoulderEase })}
                />
                <Text
                  label="腰腹松量"
                  placeholder="坐下不紧"
                  value={p.waistEase}
                  onChange={(waistEase) => patch({ waistEase })}
                />
                <Text
                  label="裤长"
                  placeholder="刚好盖过鞋面"
                  value={p.length}
                  onChange={(length) => patch({ length })}
                />
                <Text
                  label="袖长"
                  placeholder="齐腕骨"
                  value={p.sleeve}
                  onChange={(sleeve) => patch({ sleeve })}
                />
              </div>
              <Text
                label="活动空间"
                value={p.space}
                onChange={(space) => patch({ space })}
                placeholder="抬手时下摆不紧"
              />
              <Tags
                label="不参与搭配的品类"
                values={p.excluded}
                options={categories}
                onChange={(excluded) => {
                  if (excluded.length < categories.length) patch({ excluded })
                }}
              />
            </div>
          </details>
          <details>
            <summary>隐私与数据</summary>
            <div className="stack">
              <Check
                label="使用我明确设置的个性化偏好"
                checked={p.personalized}
                onChange={(personalized) => patch({ personalized })}
              />
              <Check
                label="允许从主动选择中学习常用色"
                checked={p.learnColors === true}
                onChange={(learnColors) =>
                  patch({ learnColors, colorHints: learnColors ? p.colorHints : undefined })
                }
              />
              <small>
                只在本机记下你主动锁定或点选替换的颜色。相同场合选两次后，搭配时会稍微优先。可在「场景偏好」查看，关掉学习就会清空。
                {!p.personalized && '个性化已关闭，学习已暂停。'}
              </small>
              <p className="muted">
                {available
                  ? '衣橱先存在此浏览器。登录后，单品和保留的照片会自动同步，身体档案和行程仅存本机。'
                  : '衣物和身体资料保存在此浏览器。跨设备备份由你主动发起。'}
                在线识别由你确认。城市天气仅在你选择后自动更新，可在顶栏关闭。网络图册和已指定的官网上身图会在浏览时复核，外部图片从原站加载。
              </p>
              <button
                type="button"
                className="btn"
                onClick={() => open({ type: 'account', cloud: available })}
              >
                {available ? '管理跨设备同步' : '跨设备保存或删除备份'}
              </button>
              <button type="button" className="link" onClick={() => open({ type: 'reset' })}>
                清除本机全部资料
              </button>
            </div>
          </details>
        </div>
        <div className="stack">
          <button className="style-banner" type="button" onClick={() => open({ type: 'style' })}>
            <span>
              <LookPhoto index={0} />
              <LookPhoto index={1} />
              <LookPhoto index={2} />
            </span>
            <strong>
              了解适合我的风格 <ArrowUpRight size={18} />
            </strong>
          </button>
          <button className="split feed-row" type="button" onClick={() => open({ type: 'inspiration' })}>
            <strong>时尚图册与素材来源</strong>
            <ChevronRight size={17} />
          </button>
          <details>
            <summary>场景偏好</summary>
            <div className="stack">
              <small>{p.personalized ? '只改你在意的地方，下次搭配时会用到。' : '个性化已关闭'}</small>
              <Choice label="分别设置" value={scene} options={[...scenes, '旅行']} onChange={change} />
              <Tags
                label="偏好风格"
                values={pref.styles}
                options={styles}
                onChange={(styles) => revise({ styles })}
              />
              {palette.size > 0 && (
                <div className="stack tight">
                  <small>从衣橱挑几个常用色</small>
                  <div className="chips">
                    {Array.from(palette, ([key, color]) => {
                      const chosen = colors.some((c) => colorKey(c) === key)
                      const replacement = (
                        chosen ? colors.filter((c) => colorKey(c) !== key) : [...colors, color]
                      ).join('、')
                      return (
                        <button
                          type="button"
                          key={key}
                          aria-label={`常用色选${color}`}
                          aria-pressed={chosen}
                          disabled={replacement.length > 100}
                          onClick={() => revise({ colors: replacement })}
                        >
                          {color}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}
              {hints.length > 0 && (
                <div className="stack tight">
                  <small>
                    {scene}时你选过的颜色 · {pref.colors ? '以你的常用色为准' : '仅保存在本机'}
                  </small>
                  {hints.map(({ tone, count }) => (
                    <div key={tone} className="split">
                      <span>
                        {tone} · {count} 次{count === 3 ? '及以上' : ''}
                      </span>
                      <button
                        type="button"
                        className="link"
                        aria-label={`忘记${tone}`}
                        onClick={() => forget(tone)}
                      >
                        忘记
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <div className="pair">
                <Text
                  label="常用色"
                  value={pref.colors}
                  onChange={(colors) => revise({ colors })}
                  placeholder="蓝、白、灰"
                />
                <Choice label="剪裁" value={pref.cut} options={cuts} onChange={(cut) => revise({ cut })} />
                <Text
                  label="触感偏好"
                  value={pref.sensitivity}
                  onChange={(sensitivity) => revise({ sensitivity })}
                  placeholder="例如 贴肤柔软"
                />
                <NumberField
                  label="预算 ¥"
                  value={pref.budget}
                  onChange={(budget) => {
                    if (budget === undefined || (budget >= 0 && budget <= 1e7)) revise({ budget })
                  }}
                />
              </div>
              <div className="row">
                <Check label="优先久走" checked={pref.walk} onChange={(walk) => revise({ walk })} />
                <Check
                  label="喜欢叠穿"
                  checked={pref.layering}
                  onChange={(layering) => revise({ layering })}
                />
                <Check
                  label="偏好机洗"
                  checked={pref.easyCare}
                  onChange={(easyCare) => revise({ easyCare })}
                />
              </div>
              {(p.preferences[scene] || hints.length > 0) && (
                <button
                  type="button"
                  className="link"
                  onClick={() =>
                    update({ data: { ...data, profile: resetScene(p, scene) } }, `已重置${scene}偏好`, true)
                  }
                >
                  仅重置{scene}偏好
                </button>
              )}
            </div>
          </details>
        </div>
      </div>
    </main>
  )
}
