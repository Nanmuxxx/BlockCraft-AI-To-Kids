import { useLayoutEffect, useRef, useState } from 'react'
import { stages, type Stage } from './contract'
import { steps } from './Parts'
import { PracticeLink } from './CampusPractice'
import { StageIcon } from './StageIcon'
import { type Notes, type StudioPhase } from './workbook'

export function StudioMap({
  phase,
  reached,
  onGo,
}: {
  phase: StudioPhase
  reached: number
  onGo: (s: Stage) => void
}) {
  const [expanded, expand] = useState(false)
  const rail = useRef<HTMLOListElement>(null)
  useLayoutEffect(() => {
    const el = rail.current,
      active = el?.querySelector('button[aria-current="step"]')
    if (!el || !active || el.scrollWidth === el.clientWidth) return
    el.scrollLeft +=
      active.getBoundingClientRect().left -
      el.getBoundingClientRect().left -
      (el.clientWidth - active.clientWidth) / 2
  }, [phase])
  return (
    <nav className="studio-map" aria-label="120 分钟课程路线">
      <strong>
        课程路线 <small>120 分钟</small>
      </strong>
      <button
        className="studio-map-trigger"
        aria-expanded={expanded}
        aria-controls="studio-map-steps"
        onClick={() => expand(!expanded)}
      >
        第 {stages.indexOf(phase) + 1} 站 · {phase === 'blind' ? '找杯挑战' : steps[stages.indexOf(phase)][0]} {expanded ? '▴' : '▾'}
      </button>
      <ol ref={rail} id="studio-map-steps" data-expanded={expanded}>
        {stages.map((s, i) => (
          <li key={s}>
            <button
              aria-current={s === phase ? 'step' : undefined}
              disabled={i > reached + 3}
              title={steps[i][1] + ' 分钟'}
              onClick={() => onGo(s)}
            >
              <StageIcon stage={s} />
              {s === 'blind' ? '找杯挑战' : steps[i][0]}
            </button>
          </li>
        ))}
      </ol>
    </nav>
  )
}

export function StudioJournal({
  notes,
  patch,
  advance,
  retry,
  snapshot,
  ready,
  exportWork,
  exportNotes,
}: {
  notes: Notes
  patch: (n: Partial<Notes>) => boolean
  advance: (s: StudioPhase) => void
  retry?: () => void
  ready: boolean
  snapshot: () => string
  exportWork: () => void
  exportNotes: () => void
}) {
  const phase = notes.studioPhase
  const field = (key: 'studioPeer' | 'studioRevisionAdvice', label: string, placeholder?: string) => (
    <label>
      {label}
      <textarea
        rows={2}
        placeholder={placeholder}
        maxLength={200}
        value={notes[key]}
        onChange={(e) => patch({ [key]: e.target.value })}
      />
    </label>
  )
  if (phase === 'peer')
    return (
      <section className="studio-journal">
        <h3>把屏幕交给同伴</h3>
        {field('studioPeer', '试用时，同伴说了哪句话？')}
        <button
          className="lf-primary"
          disabled={!ready || !notes.studioPeer.trim()}
          onClick={() => {
            if (patch({ studioBefore: snapshot() })) advance('revise')
          }}
        >
          记下试用结果，去改进 →
        </button>
      </section>
    )
  if (phase === 'revise')
    return (
      <section className="studio-journal">
        <h3>再请同一位同伴试一次</h3>
        <div className="studio-first-feedback"><strong>第一次试用时，同伴说</strong><p>{notes.studioPeer}</p><small>{notes.studioBefore}</small></div>
        {field('studioRevisionAdvice', '改过以后，你或同伴还有什么建议？', '比如：现在我能选颜色了，还想加一个“记不清”的选项。')}
        {!ready ? (retry ? <button className="lf-primary" onClick={retry}>把招领台交给同伴再试一次</button> : <p>先往拼搭板放一块积木，就能请同伴试用。</p>) : <button
          className="lf-primary"
          onClick={() => {
            if (patch({ studioAfter: snapshot() })) advance('blind')
          }}
        >
          保存记录，去帮小满找杯子 →
        </button>}
      </section>
    )
  if (phase === 'export')
    return (
      <section className="studio-journal">
        <h3>向同伴演示你的招领台</h3>
        <p>请指给大家看，哪一块积木帮你找到了线索？</p>
        <dl>
          {[
            ['第一次的留言', notes.studioPeer],
            ['第一次试用', notes.studioBefore],
            ['改进后的建议', notes.studioRevisionAdvice],
            ['再次试用', notes.studioAfter],
            ['我起初猜', notes.studioPrediction],
            ['找杯挑战', notes.studioBlindResult],
            ['我的发现', notes.studioFinding],
          ].filter(([,v]) => v).map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <button className="lf-primary" onClick={exportWork}>
          下载我的招领台
        </button>{' '}
        <button onClick={exportNotes}>下载我的设计记录</button>
        <div className="campus-continue"><PracticeLink/></div>
      </section>
    )
  return null
}
