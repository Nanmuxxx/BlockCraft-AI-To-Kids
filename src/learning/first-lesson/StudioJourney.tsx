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
        <h3>听听同伴试用后的想法</h3>
        <p className="studio-journal-hint">刚才他在哪道题停了一下？记下他的原话，等会儿我们挑一处改改。</p>
        {field('studioPeer', '同伴的原话或卡住的地方', '比如：我不知道“款式”是什么意思，停了一会儿才选')}
        <button
          className="lf-primary"
          disabled={!ready || !notes.studioPeer.trim()}
          onClick={() => {
            if (patch({ studioBefore: snapshot() })) advance('revise')
          }}
        >
          保存建议，去改进作品 →
        </button>
      </section>
    )
  if (phase === 'revise')
    return (
      <section className="studio-journal">
        <h3>改完后，再请同伴试一次</h3>
        <div className="studio-first-feedback"><strong>刚才同伴说</strong><p>{notes.studioPeer}</p><small>{notes.studioBefore}</small></div>
        {field('studioRevisionAdvice', '改过以后，同伴觉得顺手了吗？还有什么建议？', '比如：改成“怎么打开？”后，他一下子就选对了。')}
        {!ready ? (
          retry ? (
            <p className="studio-journal-hint">
              在上面改好积木后，点右上角「交给同伴再试一次」，看看改动有没有起作用。
            </p>
          ) : (
            <p>先往拼搭板放一块积木，就能请同伴试用。</p>
          )
        ) : (
          <button
            className="lf-primary"
            onClick={() => {
              if (patch({ studioAfter: snapshot() })) advance('blind')
            }}
          >
            保存建议，去帮小满找杯子 →
          </button>
        )}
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
