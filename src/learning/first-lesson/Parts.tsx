import { useEffect, useRef, useState } from 'react'
import { Logo } from '../../components/Logo'
import type { AppRuntime } from '../../model/appRuntime'
import type { EntityRecord, FieldSpec } from '../../model/appSpec'
import type { CoachRequest, FieldId, LessonStatus } from './contract'
import { fieldIds } from './contract'
import { errorLabels, sourceLabels } from './coach'
import type { CoachEntry, Notes } from './workbook'
import type { SessionControls } from './groupSession'
import { fieldLabels, items } from './data'
import { MochiCat } from '../../components/MochiCat'
import { CupCounter } from './CupCounter'

export const steps = [
  ['初判', '00–08', '两只一模一样的水杯'],
  ['比较', '08–20', '再问哪一句，才能分清？'],
  ['审阅', '20–35', '哪些线索值得再问？'],
  ['搭建', '35–55', '搭一座失物招领台'],
  ['休息', '55–65', '保存作品，交换角色'],
  ['试用', '65–82', '请同伴试用笔袋卡'],
  ['改进', '82–98', '只改一处，再试一次'],
  ['盲卡', '98–110', '线索不足时怎么办？'],
  ['分享', '110–120', '展示你的招领台'],
] as const
export function CourseTop({route}: {route?: import('react').ReactNode} = {}) {
  return (
    <header className="lf-top nav"><div className="lf-nav-inner wrap">
      <a className="lf-brand-home" href="/" aria-label="BlockCraft AI 首页"><Logo /></a>
      <span>学习工坊</span>
      <a href="/?edition=learn">课程目录</a>
    </div>{route && <div className="studio-route-head wrap">{route}</div>}</header>
  )
}
export function Library() {
  return (
    <div className="lf">
      <a className="lf-skip" href="#course-list">
        跳到课程
      </a>
      <CourseTop />
      <main id="course-list" className="lf-library">
        <p className="lf-kicker">BLOCKCRAFT · 学习工坊</p>
        <h1>今天想搭什么？</h1>
        <article className="lf-feature">
          <div>
            <p className="lf-kicker">正式体验课 · 120 分钟</p>
            <h2>两只一模一样的水杯</h2>
            <p>和同伴一起帮小满找回水杯，亲手搭出一座能登记、能筛选、还能不断改进的失物招领台。</p>
            <div className="lf-feature-actions">
              <a className="lf-primary" href="/?edition=learn&lesson=lost-found-v1">
                进入水杯课堂 →
              </a>
              <a className="lf-secondary-link" href="/?edition=learn&lesson=lost-found-v1&mode=studio">
                直接打开自由搭建台
              </a>
            </div>
          </div>
          <CupCounter />
        </article>
        <article className="lf-campus-card">
          <div>
            <p className="lf-kicker">课后迁移练习 · 自由搭建</p>
            <h2>开一家校园失物招领处</h2>
            <p>把水杯换成黑伞、笔袋或钥匙串，自己设计新问题，看看同一座招领台能不能帮到更多同学。</p>
          </div>
          <a className="lf-secondary-link" href="/?edition=learn&lesson=lost-found-v1&practice=choose">
            去搭校园招领处 →
          </a>
        </article>
        <article className="lf-old">
          <div>
            <small>45 分钟 · 入门体验</small>
            <h2>我的零花钱记录 App</h2>
            <p className="lf-old-desc">用表单、清单和统计积木，记下每一笔零花钱。</p>
          </div>
          <a className="lf-secondary-link" href="/?edition=learn&lesson=pocket-money-v1">
            打开零花钱课 →
          </a>
        </article>
      </main>
    </div>
  )
}
export function Note({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string
  value: string
  onChange: (s: string) => void
  placeholder?: string
}) {
  return (
    <label className="lf-note">
      {label}
      <textarea
        rows={2}
        value={value}
        maxLength={500}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  )
}
export function GroupSession({
  status,
  firstStage,
  controls,
}: {
  status: LessonStatus | null
  firstStage: boolean
  controls: SessionControls
}) {
  const [code, setCode] = useState(''),
    [editing, setEditing] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const { session } = controls
  if (session?.publicClassroom) return <section className="lf-session lf-session--public" aria-label="课堂状态">
    <strong>公开课堂</strong><span>免组号 · 可直接请 Mochi 帮忙</span>
  </section>
  const joined = !!session?.joined
  const showForm = editing || (firstStage && !joined)
  function openEntry() {
    setEditing(true)
    requestAnimationFrame(() => input.current?.focus())
  }
  return (
    <section
      className="lf-session"
      aria-label="课堂入场"
      data-joined={joined}
      data-scope={session?.scope || 'local'}
    >
      <div className="lf-session-head">
        <strong>课堂入场</strong>
        {joined && !editing ? (
          <>
            <span role="status" className="lf-joined">
              已进入本组课堂。
            </span>
            <button type="button" onClick={openEntry}>
              切换小组
            </button>
          </>
        ) : (
          <>
            <span className="lf-session-mode">
              {session?.scope
                ? session.verified
                  ? '本组存档 · 请重新入场'
                  : '本组存档 · 会话待确认'
                : status?.available
                  ? status.mode === 'live'
                    ? '实时服务'
                    : '模拟演练'
                  : '离线可用'}
            </span>
            {!showForm && (
              <button type="button" onClick={openEntry}>
                输入组码
              </button>
            )}
          </>
        )}
      </div>
      {session?.scope && <small>小组作品编号 {session.scope.slice(0, 8)}</small>}
      {showForm && (
        <form
          noValidate
          onSubmit={async (e) => {
            e.preventDefault()
            if (busy) return
            if (!code.trim()) {
              setError('先填写老师提供的小组入场码。')
              input.current?.focus()
              return
            }
            setBusy(true)
            setError('')
            try {
              await controls.join(code.trim())
              setEditing(false)
              setCode('')
            } catch (e) {
              setError(
                e instanceof Error && /^入场失败|^未能确认/.test(e.message)
                  ? e.message
                  : '暂时无法连接课堂服务，当前作品已保留。',
              )
            } finally {
              setBusy(false)
            }
          }}
        >
          <label htmlFor="lesson-group-code">小组入场码</label>
          <div className="lf-entry-line">
            <input
              id="lesson-group-code"
              ref={input}
              value={code}
              maxLength={128}
              placeholder="老师提供的组码"
              autoComplete="off"
              spellCheck={false}
              aria-invalid={!!error}
              aria-describedby="lf-entry-help"
              onChange={(e) => {
                setCode(e.target.value)
                setError('')
              }}
            />
            <button className="lf-entry-submit" disabled={busy}>
              {busy ? '入场中…' : '进入课堂'}
            </button>
          </div>
          <p id="lf-entry-help" role={error ? 'alert' : undefined}>
            {error || '也可以直接开始下方任务。'}
          </p>
          {joined && editing && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setEditing(false)
                setCode('')
                setError('')
              }}
            >
              继续原小组
            </button>
          )}
        </form>
      )}
      {session?.scope && controls.hasLocal() && (editing || !joined) && (
        <button type="button" disabled={busy} onClick={() => void controls.openLocal()}>
          打开本机无组作品
        </button>
      )}
    </section>
  )
}

const predictors = [
  { vote: 'vote', reason: 'reason' },
  { vote: 'partnerVote', reason: 'partnerReason' },
] as const
type PredictionKey = 'vote' | 'reason' | 'partnerVote' | 'partnerReason'
export function Predictions({
  notes,
  onChange,
  onSubmit,
}: {
  notes: Notes
  onChange: (key: PredictionKey, value: string) => void
  onSubmit: () => void
}) {
  const [attempted, setAttempted] = useState(false)
  const missing = predictors.flatMap(({ vote, reason }, i) =>
    [
      { key: vote, label: '同学 ' + (i + 1) + ' 的选择' },
      { key: reason, label: '同学 ' + (i + 1) + ' 的理由' },
    ].filter((f) => !notes[f.key].trim()),
  )
  return (
    <form
      className="lf-predictions"
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        if (!missing.length) {
          onSubmit()
          return
        }
        setAttempted(true)
        const control = e.currentTarget.elements.namedItem(missing[0].key)
        if (control instanceof HTMLElement) control.focus()
      }}
    >
      <div className="lf-prediction-title">
        <h2>两人各自作答</h2>
        <span>每人选一个判断，再写一句理由。</span>
        <strong className="lf-progress-pill" role="status">
          {attempted && missing.length
            ? '还差 ' + missing.length + ' 项'
            : '已填 ' + (4 - missing.length) + ' / 4 项'}
        </strong>
      </div>
      <div className="lf-pair">
        {predictors.map(({ vote, reason }, i) => (
          <fieldset key={vote}>
            <legend>同学 {i + 1}</legend>
            <label htmlFor={vote}>我的选择</label>
            <select
              id={vote}
              name={vote}
              aria-label={'同学 ' + (i + 1) + ' 的初判'}
              required
              value={notes[vote]}
              aria-invalid={attempted && !notes[vote]}
              aria-describedby={attempted && !notes[vote] ? vote + '-missing' : undefined}
              onChange={(e) => onChange(vote, e.target.value)}
            >
              <option value="">请选择</option>
              {['A 号水杯', 'B 号水杯', '两只都要核对'].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
            {attempted && !notes[vote] && (
              <p className="lf-field-error" id={vote + '-missing'}>
                先选一个判断。
              </p>
            )}
            <label htmlFor={reason}>我的理由</label>
            <textarea
              id={reason}
              name={reason}
              rows={2}
              required
              maxLength={500}
              placeholder={i === 0 ? '比如：两只都是蓝色猫咪杯，我还分不清哪只是小满的' : '比如：我觉得只看颜色和贴纸还不够，还要再问一句'}
              value={notes[reason]}
              aria-invalid={attempted && !notes[reason].trim()}
              aria-describedby={attempted && !notes[reason].trim() ? reason + '-missing' : undefined}
              onChange={(e) => onChange(reason, e.target.value)}
            />
            {attempted && !notes[reason].trim() && (
              <p className="lf-field-error" id={reason + '-missing'}>
                写一句你这样选的依据。
              </p>
            )}
          </fieldset>
        ))}
      </div>
      <div className="lf-prediction-submit">
        <button type="submit" className="lf-primary">
          提交两人判断，看 Mochi 怎么猜 →
        </button>
        {attempted && missing.length > 0 && (
          <span role="alert" className="lf-field-error-inline">
            还需填写：{missing.map((f) => f.label).join('、')}
          </span>
        )}
      </div>
    </form>
  )
}
export const questions: Record<FieldId, string> = {
  color: '它是什么颜色？',
  pattern: '上面是什么图案？',
  opening: '它是怎样打开的？',
  place: '在哪里发现的？',
}
function ReadAloud({ text }: { text: string }) {
  const [speaking, setSpeaking] = useState(false),
    [notice, setNotice] = useState('')
  useEffect(
    () => () => {
      window.speechSynthesis?.cancel()
    },
    [text],
  )
  return (
    <>
      <button
        onClick={() => {
          const speech = window.speechSynthesis
          if (!speech) {
            setNotice('当前设备只能阅读文字提示。')
            return
          }
          speech.cancel()
          if (speaking) {
            setSpeaking(false)
            return
          }
          const voice = speech.getVoices().find((v) => v.localService && /^zh/i.test(v.lang))
          if (!voice) {
            setNotice('当前设备没有本地中文语音，可阅读上方文字。')
            return
          }
          const utterance = new SpeechSynthesisUtterance(text)
          utterance.lang = voice.lang
          utterance.voice = voice
          utterance.onend = () => setSpeaking(false)
          utterance.onerror = () => {
            setSpeaking(false)
            setNotice('朗读已停止，可阅读上方文字。')
          }
          setNotice('')
          setSpeaking(true)
          speech.speak(utterance)
        }}
      >
        {speaking ? '停止朗读' : '朗读这条提示'}
      </button>
      {notice && <small role="status">{notice}</small>}
    </>
  )
}
export function CoachBox({
  contextChanged,
  kind,
  entry,
  revision,
  onAsk,
  onLookup,
  onResubmit,
  disabled,
  busy,
  alreadyHasOpening = false,
}: {
  contextChanged: boolean
  kind: CoachRequest['kind']
  entry?: CoachEntry
  revision: number
  onAsk: () => void
  onLookup: () => void
  onResubmit: () => void
  disabled: boolean
  busy: boolean
  alreadyHasOpening?: boolean
}) {
  const result = entry?.result,
    stale = !!entry && (entry.request.revision !== revision || contextChanged)
  const ready = result?.status === 'ready',
    fallback = result?.status === 'degraded',
    pending = !!entry && (!result || result.status === 'pending')
  return (
    <div className="lf-coach">
      <h3 className="lf-coach-label"><MochiCat className="lf-coach-cat" />Mochi 的建议</h3>
      {!entry && (
        <button className="lf-primary" disabled={disabled || busy} onClick={onAsk}>
          {kind === 'review' ? '请 Mochi 看看我选的线索' : '请 Mochi 帮我想个更好懂的名字'}
        </button>
      )}
      {entry && (
        <div
          aria-live="polite"
          data-source={ready || fallback ? result.source : undefined}
          data-request-id={entry.request.requestId}
          data-result-state={stale ? 'stale' : result?.status}
        >
          {ready && (
            <div className="lf-mochi-bubble">
              <p className="lf-coach-lead">
                <strong>
                  {result.suggestion.kind === 'review'
                    ? '可以试着追问：' + questions[result.suggestion.questionId]
                    : '可以试着改成：「' + result.suggestion.proposedLabel + '」'}
                </strong>
              </p>
              <p className="lf-coach-body">{result.suggestion.reason}</p>
              {kind === 'review' && alreadyHasOpening && (
                <p className="lf-coach-local">
                  你已经把「款式」也勾进去啦！待会儿可以试着先只选颜色，再选款式，对比看看清单怎么变化。
                </p>
              )}
            </div>
          )}
          {fallback && (
            <div className="lf-mochi-bubble">
              <p className="lf-coach-body">
                {kind === 'review'
                  ? '两只杯子都是蓝色猫咪。除了颜色和图案，你还想问小满哪一件事？'
                  : '试试把这道题改成一句简短的问句，让同伴一眼就明白怎么选。'}
              </p>
              <small>{errorLabels[result.error]}</small>
            </div>
          )}
          {pending && <p className="lf-coach-thinking">Mochi 正在认真看你选的线索，马上给你一个点子…</p>}
          {stale && (
            <p className="lf-coach-stale" role="status">
              你刚刚调整了选项，可以再请 Mochi 看看现在的新选法。
            </p>
          )}
          <div className="lf-coach-tools">
            {ready && (
              <ReadAloud
                text={
                  (result.suggestion.kind === 'review'
                    ? questions[result.suggestion.questionId]
                    : result.suggestion.proposedLabel) +
                  '。' +
                  result.suggestion.reason
                }
              />
            )}
            {(stale || ready) && !disabled && (
              <button disabled={busy} onClick={onAsk}>
                {busy ? 'Mochi 正在想…' : stale ? '再请 Mochi 看看新选法' : '请 Mochi 再给个思路'}
              </button>
            )}
            {fallback && result.error === 'session-required' && (
              <button disabled={busy} onClick={onResubmit}>
                重新发送给 Mochi
              </button>
            )}
            {fallback && !disabled && (
              <button disabled={busy} onClick={onAsk}>再问一次</button>
            )}
            {(pending || fallback) && (
              <button disabled={busy} onClick={onLookup}>
                查看这次回复
              </button>
            )}
          </div>
          <details className="lf-coach-meta">
            <summary>建议来源与记录（{ready || fallback ? sourceLabels[result.source] : '等待中'}）</summary>
            <code>{entry.request.requestId}</code>
          </details>
        </div>
      )}
    </div>
  )
}
type Filters = Partial<Record<FieldId, string>>
export function Candidates({
  rows,
  fields,
  values,
  onChange,
  keys = fieldIds,
  showValues = true,
  clearOpening = false,
}: {
  rows: EntityRecord[]
  fields: FieldSpec[]
  values: Filters
  onChange: (v: Filters) => void
  keys?: readonly FieldId[]
  showValues?: boolean
  clearOpening?: boolean
}) {
  return (
    <section className="lf-candidates" aria-label="筛选与候选清单">
      <div className="lf-candidate-controls">
        <h3>按线索筛选</h3>
        <div className="lf-filters">
          {keys.map((key) => {
            const field = fields.find((f) => f.id === key)
            return (
              field?.type === 'select' && (
                <label key={key}>
                  {field.name}
                  <select
                    value={values[key] ?? ''}
                    onChange={(e) => {
                      const next = { ...values }
                      if (e.target.value) next[key] = e.target.value
                      else delete next[key]
                      onChange(next)
                    }}
                  >
                    <option value="">记不清 / 跳过</option>
                    {field.options.map((o) => (
                      <option key={o}>{o}</option>
                    ))}
                  </select>
                </label>
              )
            )
          })}
        </div>
      </div>
      <div className="lf-result">
        <div className="lf-result-head">
          <strong aria-live="polite" aria-atomic="true">
            {rows.length} 件待核对
          </strong>
          {clearOpening && (
            <button
              className="lf-clear"
              type="button"
              disabled={!values.opening}
              onClick={() => {
                const next = { ...values }
                delete next.opening
                onChange(next)
              }}
            >
              清除「{fields.find((f) => f.id === 'opening')?.name ?? '款式'}」条件
            </button>
          )}
        </div>
        <ul>
          {rows.map((row) => (
            <li key={row.id}>
              <b>
                {row.id} · {String(row.values.name)}
              </b>
              {showValues && (
                <span>
                  {keys
                    .map((k) => row.values[k])
                    .filter(Boolean)
                    .join(' / ')}
                </span>
              )}
            </li>
          ))}
        </ul>
        {!rows.length && <p>清单空了。哪条线索是你最有把握的？先留着它，把另一条拿掉试试。</p>}
      </div>
    </section>
  )
}
export function NewItems({
  runtime,
  fields,
  selected,
  values,
  onDraft,
  onDone,
}: {
  runtime: AppRuntime
  fields: FieldSpec[]
  selected: FieldId[]
  values: Filters
  onDraft: (v: Filters) => void
  onDone: () => void
}) {
  const [msg, setMsg] = useState('')
  const state = runtime.getSnapshot(),
    item = items.slice(4).find((i) => !state.records.lostItems.some((r) => r.id === i.id))
  if (!item) return <p className="lf-stamp">已登记全部六件失物</p>
  return (
    <form
      className="lf-register"
      onSubmit={(e) => {
        e.preventDefault()
        if (!selected.every((k) => values[k] === item.values[k])) {
          const different = selected.find((k) => values[k] !== item.values[k])!
          setMsg('再看看「' + (fields.find(f => f.id === different)?.name ?? different) + '」这一格，物品卡写的是「' + item.values[different] + '」。')
          return
        }
        const result = runtime.updateRecords({
          type: 'create',
          entityId: 'lostItems',
          record: { id: item.id, values: { name: item.name, ...Object.fromEntries(selected.map(k => [k, item.values[k]])) } },
        })
        setMsg(result.ok ? '登记完成。' : result.error.message)
        if (result.ok) {
          onDone()
        }
      }}
    >
      <h3>
        登记 {item.id} 号{item.name}
      </h3>
      <p>物品卡上写着「{selected.map((k) => item.values[k]).join('，')}」。</p>
      <div className="lf-filters">
        {selected.map((k) => {
          const field = fields.find((f) => f.id === k)
          return (
            field?.type === 'select' && (
              <label key={k}>
                {field.name}
                <select
                  required
                  value={values[k] ?? ''}
                  onChange={(e) => {
                    const draft = {...values}
                    if (e.target.value) draft[k] = e.target.value
                    else delete draft[k]
                    onDraft(draft)
                    setMsg('')
                  }}
                >
                  <option value="">选择特征</option>
                  {field.options.map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                </select>
              </label>
            )
          )
        })}
      </div>
      <button>登记这件失物</button>
      <p role="status">{msg}</p>
    </form>
  )
}
export function FieldPicker({
  selected,
  fields,
  onChange,
}: {
  selected: FieldId[]
  fields: FieldSpec[]
  onChange: (v: FieldId[]) => void
}) {
  return (
    <fieldset className="lf-choices">
      <legend>你想记哪些线索？（至少选一项）</legend>
      {fieldIds.map((id) => (
        <label key={id}>
          <input
            type="checkbox"
            checked={selected.includes(id)}
            onChange={() => onChange(selected.includes(id) ? selected.filter((k) => k !== id) : [...selected, id])}
          />
          {fields.find((f) => f.id === id)?.name || fieldLabels[id]}
        </label>
      ))}
    </fieldset>
  )
}
