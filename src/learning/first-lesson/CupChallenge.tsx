import { useEffect, useRef, useState } from 'react'
import { MochiCat } from '../../components/MochiCat'
import { visibleRecords, type InteractionState } from '../../model/appInteractions'
import type { ProjectState } from '../../model/appSpec'
import { CupSprite } from './CupCounter'
import { items } from './data'
import type { Notes } from './workbook'

const cups = items.filter((cup) => cup.id === 'A' || cup.id === 'B')
const steps = {
  look: ['先看一看', '哪只杯子符合小满说的两条线索？'],
  ask: ['再问一句', '问小满哪一句，能把两只杯子分开？'],
  choose: ['把杯子还给她', '听完新线索，你会递给她哪一只？'],
  found: ['找到啦', '你帮小满找到了她的杯子！'],
} as const

function checkOwnList(state: ProjectState) {
  const view: InteractionState = { filters: {}, records: {}, chartSelections: {} }
  const lidFilters = state.spec.blocks.filter((b) => b.type === 'filter' && b.fieldIds.includes('opening'))
  const list = state.spec.blocks.find(
    (b) =>
      b.type === 'list' && lidFilters.some((f) => f.type === 'filter' && f.targetBlockIds.includes(b.id)),
  )
  if (!list) return '想让你的招领台也会找杯子？给线索筛选加上杯盖的打开方式，再把它接到清单。'
  for (const f of lidFilters) {
    if (f.type !== 'filter' || !f.targetBlockIds.includes(list.id)) continue
    const clues = Object.entries({ color: '蓝', pattern: '猫', opening: '按扣' }).filter(([key]) =>
      f.fieldIds.includes(key),
    )
    view.filters[f.id] = { query: '', values: Object.fromEntries(clues) }
  }
  const count = visibleRecords(state, view, list.id).length
  return '用你的「' + list.name + '」试了它能筛的线索，留下 ' + count + ' 件。'
}

export function CupChallenge({
  notes,
  patch,
  state,
  share,
}: {
  notes: Notes
  patch: (updates: Partial<Notes>) => boolean
  state: ProjectState
  share: () => void
}) {
  const step = notes.studioCupStep
  const [hint, setHint] = useState('')
  const question = useRef<HTMLHeadingElement>(null)
  const last = useRef(step)
  useEffect(() => {
    if (last.current !== step) question.current?.focus({ preventScroll: true })
    last.current = step
  }, [step])
  function go(next: Notes['studioCupStep'], updates: Partial<Notes> = {}) {
    if (patch({ ...updates, studioCupStep: next })) setHint('')
  }
  function chooseCup(id: string) {
    if (step === 'look') {
      const studioPrediction = notes.studioPrediction || (id === 'both' ? '两只都符合' : '只有 ' + id + ' 号杯')
      if (id === 'both') go('ask', { studioPrediction })
      else {
        if (!notes.studioPrediction) patch({ studioPrediction })
        setHint('看看另一只杯子：它也是蓝色，也贴着猫。再选一次，哪些杯子要先留下？')
      }
    } else if (step === 'choose') {
      if (id === 'B')
        go('found', { studioBlindResult: '蓝色、猫贴纸 → A 和 B 都可能；按一下弹开 → B 号杯。' })
      else setHint('A 号要拧开。小满说她只要按一下，再看看另一张杯子卡。')
    }
  }
  return (
    <section className="studio studio-later studio-workspace cup-challenge" aria-labelledby="cup-task">
      <div className="wrap studio-work-inner">
        <h1 id="cup-task">帮小满找回水杯</h1>
        <div className="cup-case-note">
          <MochiCat className="lf-coach-cat" />
          <div>
            <strong>小满说</strong>
            <p>“我的杯子是蓝色的，上面贴着一只猫。”</p>
          </div>
        </div>
        <div className="cup-pair" aria-label="招领处的两只杯子">
          {cups.map((cup) => (
            <figure key={cup.id} className={step === 'found' && cup.id === 'B' ? 'cup-found' : ''}>
              <CupSprite buttonLid={cup.id === 'B'} tagged />
              <figcaption>
                <strong>{cup.id} 号杯</strong>
                <span>蓝色 · 猫贴纸</span>
                <b>{cup.values.opening === '按扣' ? '按一下弹开' : '拧一拧打开'}</b>
              </figcaption>
            </figure>
          ))}
        </div>
        <section className="cup-decision" aria-labelledby="cup-question">
          {step === 'choose' && (
            <p className="cup-reply">
              <strong>小满回答</strong>“我想起来了！按一下按钮，盖子就弹开。”
            </p>
          )}
          <small>{steps[step][0]}</small>
          <h2 id="cup-question" ref={question} tabIndex={-1}>
            {steps[step][1]}
          </h2>
          {step === 'look' && (
            <div className="cup-options">
              {[
                ['A', '只有 A'],
                ['B', '只有 B'],
                ['both', '两只都符合'],
              ].map(([id, name]) => (
                <button key={id} onClick={() => chooseCup(id)}>
                  {name}
                </button>
              ))}
            </div>
          )}
          {step === 'ask' && (
            <>
              <p>两只都是蓝色，也都有猫贴纸。你来选一个新问题。</p>
              <div className="cup-options">
                <button onClick={() => setHint('小满说：“是蓝色的。”两只都是蓝色。换个问题试试。')}>
                  是什么颜色？
                </button>
                <button onClick={() => go('choose')}>杯盖怎么打开？</button>
                <button
                  onClick={() => setHint('小满说：“贴的是猫。”两只都有猫贴纸。看看杯子还有哪里不一样。')}
                >
                  贴的是什么？
                </button>
              </div>
            </>
          )}
          {step === 'choose' && (
            <div className="cup-options">
              {cups.map((c) => (
                <button key={c.id} onClick={() => chooseCup(c.id)}>
                  递给她 {c.id} 号杯
                </button>
              ))}
            </div>
          )}
          {hint && (
            <p className="cup-feedback" role="status">
              {hint}
            </p>
          )}
          {step === 'found' && (
            <>
              <p>两只杯子的颜色和贴纸都一样，只有 B 号杯的盖子能按开。</p>
              <p className="cup-tool-result">{checkOwnList(state)}</p>
              <label>
                我还想记下什么？（选填）
                <textarea
                  rows={2}
                  maxLength={200}
                  value={notes.studioFinding}
                  onChange={(e) => patch({ studioFinding: e.target.value })}
                />
              </label>
              <button className="lf-primary" onClick={share}>
                带着发现去分享 →
              </button>
            </>
          )}
        </section>
      </div>
    </section>
  )
}
