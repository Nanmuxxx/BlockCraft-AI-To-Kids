import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { CupChallenge } from './CupChallenge'
import { StudioJournal } from './StudioJourney'
import { StudioFormAssistant } from './StudioFormAssistant'
import { type StudioPhase } from './workbook'
import { steps } from './Parts'
import { stages } from './contract'
import { StudioEditor } from './StudioEditor'
import { createAppRuntime } from '../../model/appRuntime'
import type { AppCommand, ProjectState } from '../../model/appSpec'
import { BuiltinBlockRenderer } from '../../components/app-renderer/AppRenderer'
import {
  createProjectJson,
  parseProjectJsonText,
  serializeProjectJson,
} from '../../integrations/project-json/format'
import { visibleRecords } from '../../model/appInteractions'
import { StudioEntry } from './StudioEntry'
import { download, type Notes } from './workbook'
import { newStudio, verifyStudio } from './studioModel'
import { StudioCoach } from './StudioCoach'
import type { LessonStatus } from './contract'
import './studio.css'

type Props = {
  entry: ReactNode
  notes: Notes
  patch: (updates: Partial<Notes>) => boolean
  advance: (s: StudioPhase) => void
  exportNotes: () => void
  footer: ReactNode
  mission: Notes['studioMission']
  chooseMission: (m: Notes['studioMission']) => void
  id: string
  initial: ProjectState | null
  save: (s: ProjectState) => boolean
  scope: string | null
  status: LessonStatus | null
}
export function FreeStudio({ id, initial, save, scope, status, mission, chooseMission, entry, footer, notes, patch, advance, exportNotes }: Props) {
  const [runtime, setRuntime] = useState(() => createAppRuntime(initial ?? newStudio(id)))
  const state = useSyncExternalStore(runtime.subscribe, runtime.getSnapshot)
  const [selected, setSelected] = useState(''),
    [run, setRun] = useState(['peer','export'].includes(notes.studioPhase)),
    [message, tell] = useState('')
  const trialRows = useRef(new Set(state.records.lostItems.map(row=>row.id)))
  const phase = notes.studioPhase
  const [incoming, setIncoming] = useState<File | null>(null)
  const latestSave = useRef(save)
  latestSave.current = save
  useEffect(() => runtime.subscribe(() => latestSave.current(runtime.getSnapshot())), [runtime])
  const blocks = state.spec.blocks
  function commit(commands: AppCommand[]) {
    const result = runtime.executeCommand({
      commands,
      baseRevision: runtime.getSnapshot().revision,
      requestId: 'studio-op-' + crypto.randomUUID(),
    })
    tell(result.ok ? '已更新作品。' : result.error.message)
    return result.ok
  }
  const view = useSyncExternalStore(runtime.subscribeInteractions, runtime.getInteractionSnapshot)
  const lists = blocks.filter((b) => b.type === 'list')
  const forms = blocks.filter((b) => b.type === 'form')
  const filters = blocks.filter((b) => b.type === 'filter')
  const connected = (id: string) => filters.filter((f) => f.targetBlockIds.includes(id))
  const goalMet = lists.some((list) => {
    const rows = visibleRecords(state, view, list.id)
    if (mission === 'intake') return forms.length > 0 && rows.some((row) => !trialRows.current.has(row.id))
    const evidence = connected(list.id).map((f) => view.filters[f.id]?.values ?? {})
    if (mission === 'cup')
      return evidence.some((values) => values.opening === '按扣') && rows.length === 1 && rows[0].id === 'B'
    return (
      evidence.some((values) => values.color === '蓝' || values.pattern === '猫') &&
      rows.length === 2 &&
      rows.some((r) => r.id === 'A') &&
      rows.some((r) => r.id === 'B')
    )
  })
  const cue = !lists.length
    ? '先拿一块「物品清单」。同伴打开它，就能看见招领处的两只杯子。'
    : mission === 'intake'
      ? !forms.length
        ? '再拿一块「登记表」。想想小禾拾到飞机时，最容易回答什么问题？'
        : '点登记表可以改问题。准备好后，点「让同伴试用」，登记纸飞机，再找找它出现在哪里。'
      : !lists.some((l) => connected(l.id).length)
        ? '拿一块「线索筛选」，拼到清单前面。同伴先选线索，再看还剩几只杯子。'
        : mission === 'cup' &&
            !filters.some(
              (f) => f.fieldIds.includes('opening') && lists.some((l) => f.targetBlockIds.includes(l.id)),
            )
          ? '点线索筛选，把「款式」加到筛选问题里。小满记得杯盖怎样打开，这条线索可能帮得上忙。'
          : mission === 'unknown' &&
              !filters.some(
                (f) =>
                  f.fieldIds.some((k) => k === 'color' || k === 'pattern') &&
                  lists.some((l) => f.targetBlockIds.includes(l.id)),
              )
            ? '点线索筛选，把「颜色」或「图案」加进去，小满还记得这两件事。'
            : mission === 'cup'
              ? '去「让同伴试用」，先选蓝色，再试试杯盖的打开方式。哪一步让你认出了它？'
              : '去「让同伴试用」，只选蓝色或猫图案。数一数，还有几只杯子可能是小满的？'
  const trialCue =
    mission === 'intake'
      ? forms.length && lists.length
        ? '请小禾在下面的登记表写下“纸飞机”，提交后去清单里找它。'
        : '回到搭建，放好登记表和物品清单，小禾就能留下飞机的信息。'
      : lists.some((l) => connected(l.id).length)
        ? mission === 'cup'
          ? '请同伴先选蓝色。看一眼清单，再选杯盖的打开方式。哪只杯子留了下来？'
          : '请同伴只选蓝色或猫图案。看看两张物品卡：现在有把握把杯子交还吗？'
        : '回到搭建，让线索筛选接到物品清单，再交给同伴试一遍。'
  async function exportWork() {
    try {
      const snapshot = runtime.customProject.getSnapshot()
      download(
        id,
        snapshot.revision,
        'project',
        serializeProjectJson(await createProjectJson(snapshot, runtime.customProject.registry)),
      )
    } catch {
      tell('作品未能导出，请重试。')
    }
  }
  async function importWork() {
    if (!incoming) return
    try {
      if (incoming.size > 4 * 1024 * 1024) throw Error('文件请小于 4 MB。')
      const restored = await parseProjectJsonText(await incoming.text())
      verifyStudio(restored.base)
      if (restored.artifacts.length || restored.project.custom.instances.length)
        throw Error('请选择自由搭建作品。')
      const next = { ...restored.base, spec: { ...restored.base.spec, id: 'studio-' + id } }
      const rt = createAppRuntime(next)
      if (!latestSave.current(next)) return
      setRuntime(rt)
      setSelected('')
      setRun(false)
      setIncoming(null)
      tell('已恢复作品。')
    } catch (e) {
      tell(e instanceof Error ? e.message : '无法打开作品。')
    }
  }
  function toggleTrial() {
    if (!run) {
      trialRows.current = new Set(state.records.lostItems.map(row => row.id))
      filters.forEach(f => runtime.interact({type:'filter',blockId:f.id,query:'',values:{}}))
    }
    setRun(!run)
  }
  function retryFromJournal() {
    if (blocks.length) toggleTrial()
    requestAnimationFrame(() => document.getElementById('studio-work')?.focus())
  }
  function snapshot() {
    return lists.length ? lists.map(l => {
      const rows = visibleRecords(state,view,l.id)
      const clues = connected(l.id).flatMap(f=>Object.values(view.filters[f.id]?.values ?? {})).filter(Boolean)
      return l.name+'（'+(clues.join('、') || '全部物品')+'）'+rows.length+' 件'
    }).join('；').slice(0,450) : '试用了 '+blocks.map(b=>b.name).join('、').slice(0,200)
  }
  if (phase === 'blind') return <CupChallenge notes={notes} patch={patch} state={state} share={()=>advance('export')}/>
  return (
    <>
      {phase==='build' && <StudioEntry mission={mission} chooseMission={chooseMission} entry={entry} hasWork={blocks.length>0}/>}
      <section className={"studio studio-workspace"+(phase==='build' ? '' : ' studio-later')} id="studio-work" tabIndex={-1} aria-label="自由搭建台">
      <div className="wrap studio-work-inner">
      <div className="studio-tools">
        <h2>{phase==='build' ? (run ? '同伴试用' : '我的搭建台') : phase==='peer' ? '请同伴试试你的招领台' : steps[stages.indexOf(phase)][2]}</h2>
        {forms.length>0 && <button className="studio-call" onClick={()=>{
          setRun(false)
          requestAnimationFrame(()=>{const input=document.getElementById('studio-ask-mochi');input?.focus({preventScroll:true});input?.scrollIntoView({block:'center'})})
        }}>喊 Mochi 改表单</button>}
        <button
          className="lf-primary"
          onClick={toggleTrial}
          disabled={!run && !blocks.length}
        >
          {run ? '回到搭建' : '让同伴试用 →'}
        </button>
      </div>
      {!run && <p className="studio-next"><b>下一步</b> {phase==='revise' ? '看看同伴刚才的留言，选一块积木改一处，再让他试一次。' : cue}</p>}
      {run ? (
        <>
          {!blocks.length && <p>这里还是空的。点「回到搭建」，先放一块你想让同伴试的积木。</p>}
          {(phase==='build' || phase==='peer' || phase==='revise') && <p className="studio-trial" role="status">
            {goalMet
              ? mission === 'intake'
                ? '找到了！新登记的失物已经出现在清单里。问问同伴，哪个问题最容易回答？'
                : mission === 'cup'
                  ? '只剩 B 号杯了！请告诉小满，哪条线索帮你把两只分开？'
                  : '两只杯子都留下了。你还想问小满什么，才有把握认出她的杯子？'
              : trialCue}
          </p>}
          <div className="app-renderer studio-preview">
            {blocks.map((b) => {
              if (b.type !== 'list')
                return <BuiltinBlockRenderer key={b.id} runtime={runtime} blockId={b.id} />
              const rows = visibleRecords(state, view, b.id)
              return (
                <section className="renderer-block studio-results" key={b.id} aria-label={b.name}>
                  <h2>{b.name}</h2>
                  <p role="status">清单里有 {rows.length} 件符合线索的失物。</p>
                  {rows.length === 0 && <p>试着清除一条线索，看看哪些失物会回来。</p>}
                  <ul>
                    {rows.map((row) => (
                      <li key={row.id}>
                        <b>{['A', 'B'].includes(row.id) ? row.id + ' 号杯' : '新登记'}</b>
                        <dl>
                          {b.fieldIds.map((key) => {
                            const f = state.spec.entities[0].fields.find((f) => f.id === key)!
                            const v = row.values[key]
                            return (
                              <div key={key}>
                                <dt>{f.name}</dt>
                                <dd>
                                  {v === undefined
                                    ? '未填写'
                                    : typeof v === 'boolean'
                                      ? v
                                        ? '是'
                                        : '否'
                                      : String(v)}
                                </dd>
                              </div>
                            )
                          })}
                        </dl>
                      </li>
                    ))}
                  </ul>
                </section>
              )
            })}
          </div>
        </>
      ) : (
        <>
          <StudioEditor state={state} selected={selected} select={setSelected} commit={commit} tell={tell} message={message} />
        </>
      )}
      <StudioJournal retry={blocks.length ? retryFromJournal : undefined} notes={notes} patch={patch} advance={advance} snapshot={snapshot} ready={run && blocks.length>0} exportWork={()=>void exportWork()} exportNotes={exportNotes}/>
      {!run && <div className="studio-help-grid">{forms.length>0 && <StudioFormAssistant mission={mission} target={selected} state={state} scope={scope} status={status} commit={commit}/>}
      <StudioCoach key={mission} mission={mission} state={state} scope={scope} status={status} /></div>}
      <details className="studio-files">
        <summary>保存和打开自由作品</summary>
        <button onClick={() => void exportWork()}>导出自由作品</button>
        <label>
          打开自由作品文件
          <input type="file" accept=".json" onChange={(e) => setIncoming(e.target.files?.[0] ?? null)} />
        </label>
        {incoming && <button onClick={() => void importWork()}>用所选文件替换当前自由作品</button>}
      </details>
      <footer className="studio-footer">{footer}</footer>
      </div></section>
    </>
  )
}
