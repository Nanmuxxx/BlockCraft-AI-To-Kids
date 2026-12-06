import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { visibleRecords } from '../../model/appInteractions'
import type { AppCommand } from '../../model/appSpec'
import {
  fieldIds,
  lessonId,
  lessonVersion,
  stages,
  type CoachRequest,
  type FieldId,
  type LessonStatus,
  type Stage,
} from './contract'
import { coachFetch } from './coach'
import { activeFields, cards, checkBlindCard, previewRecords, usableClues, type BlindId } from './clues'
import { CardClues, RecordedChecks } from './CardClues'
import {
  Candidates,
  CoachBox,
  CourseTop,
  FieldPicker,
  GroupSession,
  NewItems,
  Note,
  Predictions,
  steps,
} from './Parts'
import {
  download,
  downloadProject,
  guardShare,
  recordBlindCheck,
  hasCurrentCheck,
  importedNotes,
  importedProject,
  learningRecord,
  openLesson,
  persist,
  storageKey,
  type Notes,
  type Workbook,
} from './workbook'
import { ownsChoice, useLessonSession, type LessonSession, type SessionControls } from './groupSession'
import { MochiCat } from '../../components/MochiCat'
import { StudioMap } from './StudioJourney'
import { studioPhases, type StudioPhase } from './workbook'
import { CampusPractice, PracticeLink } from './CampusPractice'
import { FreeStudio } from './FreeStudio'
import { StageIcon } from './StageIcon'
import { CupCounter } from './CupCounter'
import './lesson.css'
import './workshop.css'
import './studio-layout.css'
export { Library } from './Parts'

export function Lesson() {
  const controls = useLessonSession(),
    session = controls.session
  if (!session || session.external)
    return (
      <div className="lf">
        <CourseTop />
        <main id="lesson-task" className="lf-library" role="status">
          {session?.external ? (
            <>
              <p>另一标签页已切换小组。刷新后可打开当前小组作品。</p>
              <button onClick={() => window.location.reload()}>刷新课堂</button>
            </>
          ) : (
            controls.issue || '正在确认课堂存档…'
          )}
        </main>
      </div>
    )
  return <ScopedLesson key={session.epoch} session={session} controls={controls} />
}
function ScopedLesson({ session, controls }: { session: LessonSession; controls: SessionControls }) {
  const lease = useRef(false)
  const writable = () => lease.current && ownsChoice(session)
  const [book, setBook] = useState<Workbook | null>(null),
    [issue, setIssue] = useState(''),
    [generation, setGeneration] = useState(0)
  const [canRestore, setCanRestore] = useState(false),
    [recoveryFile, setRecoveryFile] = useState<File | null>(null)
  useEffect(() => {
    let active = true,
      release = () => {}
    async function start() {
      // React may immediately clean up the first mount in development.
      await Promise.resolve()
      if (!active) return
      if (!navigator.locks) throw new Error('当前浏览器无法锁定存档。请从 localhost 或 HTTPS 打开。')
      await navigator.locks.request(storageKey(session.scope, 'editor'), { ifAvailable: true }, async (lock) => {
        if (!active) return
        if (!lock) throw new Error('此浏览器已在另一标签页编辑水杯课。关闭那一页，再刷新继续。')
        if (!ownsChoice(session)) return
        lease.current = true
        try {
          setBook(openLesson(session.scope))
        } catch (e) {
          setIssue(e instanceof Error ? e.message : '存档读取失败。')
          setCanRestore(true)
        }
        await new Promise<void>((r) => {
          release = r
        })
      })
    }
    void start().catch((e) => {
      if (active) setIssue(e instanceof Error ? e.message : '无法读取本机作品。')
    })
    return () => {
      active = false
      lease.current = false
      release()
    }
  }, [])
  async function recover() {
    if (!canRestore || !recoveryFile) return
    try {
      if (recoveryFile.size > 4 * 1024 * 1024) throw new Error('请选择 4 MB 以内的项目文件。')
      const recovered = await importedProject(await recoveryFile.text())
      if (!writable()) return
      persist(recovered.projectId, recovered.runtime.getSnapshot(), recovered.notes, session.scope)
      setBook(recovered)
    } catch (e) {
      setIssue(e instanceof Error ? e.message : '未能恢复项目。')
    }
  }
  return (
    <div className="lf">
      <a className="lf-skip" href="#lesson-task">
        跳到课堂任务
      </a>
      {!book && <CourseTop />}
      {book ? (
        <Classroom
          key={generation}
          book={book}
          session={session}
          controls={controls}
          writable={writable}
          replace={(b) => {
            if (!writable()) return
            setGeneration((n) => n + 1)
            setBook(b)
          }}
        />
      ) : (
        <main tabIndex={-1} id="lesson-task" className="lf-library" role="status">
          <h1>{issue ? '打开本课作品' : '正在打开本机作品…'}</h1>
          <p>{issue}</p>
          {issue && <GroupSession status={null} controls={controls} firstStage={true} />}
          {canRestore && (
            <>
              <label>
                选择备份项目 JSON
                <input type="file" accept=".json" onChange={(e) => setRecoveryFile(e.target.files?.[0] ?? null)} />
              </label>
              <button disabled={!recoveryFile} onClick={() => void recover()}>
                用备份恢复当前作品
              </button>
            </>
          )}
        </main>
      )}
    </div>
  )
}
type SubRequest =
  | Omit<
      Extract<CoachRequest, { kind: 'review' }>,
      'lessonId' | 'lessonVersion' | 'projectId' | 'requestId' | 'revision'
    >
  | Omit<
      Extract<CoachRequest, { kind: 'rename' }>,
      'lessonId' | 'lessonVersion' | 'projectId' | 'requestId' | 'revision'
    >
function Classroom({
  book,
  replace,
  session,
  controls,
  writable,
}: {
  book: Workbook
  replace: (b: Workbook) => void
  session: LessonSession
  controls: SessionControls
  writable: () => boolean
}) {
  const { runtime, projectId } = book
  const state = useSyncExternalStore(runtime.subscribe, runtime.getSnapshot)
  const view = useSyncExternalStore(runtime.subscribeInteractions, runtime.getInteractionSnapshot)
  const [notes, setNotes] = useState(book.notes),
    current = useRef(notes)
  const [message, setMessage] = useState(''),
    [save, setSave] = useState(''),
    [busy, setBusy] = useState(false),
    inFlight = useRef(false)
  const [status, setStatus] = useState<LessonStatus | null>(null),
    [preview, setPreview] = useState<{ revision: number; fieldId: FieldId; label: string } | null>(null)
  const [newLabel, setNewLabel] = useState(''),
    [undoNotice, setUndoNotice] = useState(''),
    [pickedCard, setPickedCard] = useState(''),
    [importFile, setImportFile] = useState<File | null>(null)
  const isMounted = useRef(true),
    heading = useRef<HTMLHeadingElement>(null)
  const aiScope = session.joined ? session.aiScope ?? session.scope : null
  const fields = state.spec.entities[0].fields
  const rows =
    notes.stage === 'review'
      ? previewRecords(state, notes.selected, notes.filters)
      : visibleRecords(state, view, 'itemList')
  const filter = state.spec.blocks.find((b) => b.type === 'filter')!
  const connected = activeFields(state)
  const allowed = notes.stage === 'review' ? fieldIds.filter((k) => notes.selected.includes(k)) : connected
  const field = (id: FieldId) => fields.find((f) => f.id === id)!
  const idx = stages.indexOf(notes.stage)
  const [stageMenuOpen, setStageMenuOpen] = useState(false)
  function store(draft: Notes) {
    if (!isMounted.current || !writable()) return false
    const next = guardShare(draft, runtime.getSnapshot())
    try {
      persist(projectId, runtime.getSnapshot(), next, session.scope)
      current.current = next
      setNotes(next)
      setSave('已存入本机')
      return true
    } catch {
      setSave('保存失败，请导出作品和设计记录')
      return false
    }
  }
  function patch(updates: Partial<Notes>) {
    return store({ ...current.current, ...updates })
  }
  function applyFilters(values: Notes['filters']) {
    if (current.current.stage === 'review')
      return patch({ filters: usableClues(values, current.current.selected) })
    const cleaned = usableClues(values, activeFields(runtime.getSnapshot()))
    const result = runtime.interact({ type: 'filter', blockId: 'itemFilter', query: '', values: cleaned })
    if (!result.ok) {
      setMessage(result.error.message)
      return false
    }
    return patch({ filters: cleaned })
  }
  async function deliver(request: CoachRequest, lookup = false) {
    if (inFlight.current || !writable()) return
    inFlight.current = true
    setBusy(true)
    try {
      const original = {
        request,
        result: {
          lessonId,
          lessonVersion,
          projectId: request.projectId,
          requestId: request.requestId,
          revision: request.revision,
          status: 'pending' as const,
        },
      }
      if (!lookup && !patch({ coach: { ...current.current.coach, [request.kind]: original } })) return
      const result = await coachFetch(request, lookup, aiScope)
      if (isMounted.current && current.current.coach[request.kind]?.request.requestId === request.requestId)
        patch({ coach: { ...current.current.coach, [request.kind]: { request, result } } })
    } finally {
      inFlight.current = false
      if (isMounted.current) setBusy(false)
    }
  }
  useEffect(() => {
    isMounted.current = true
    applyFilters(book.notes.filters)
    const entry = Object.values(book.notes.coach).find((e) => e && (!e.result || e.result.status === 'pending'))
    if (entry) void deliver(entry.request, true)
    const controller = new AbortController()
    void fetch('/api/lesson/status', { cache: 'no-store', signal: controller.signal })
      .then((r) => r.json())
      .then((s) => {
        if (
          s.lessonId === lessonId &&
          s.lessonVersion === lessonVersion &&
          ['live', 'simulation', 'offline'].includes(s.mode) &&
          isMounted.current
        )
          setStatus(s)
      })
      .catch(() => {})
    return () => {
      isMounted.current = false
      controller.abort()
    }
    // This effect restores a newly opened workbook. Edits persist through store().
  }, [book])
  function go(stage: Stage) {
    if (stage === 'build' && current.current.studioRoute && !current.current.studioOpen) {
      openStudio(true)
      patch({stage, reached:Math.max(current.current.reached,3),studioPhase:'build',studioPaused:false})
      return
    }
    if (
      stage === 'export' &&
      (!hasCurrentCheck(current.current, runtime.getSnapshot()) || !current.current.blindReason.trim())
    )
      return
    setStageMenuOpen(false)
    setMessage('')
    setPreview(null)
    setNewLabel('')
    setUndoNotice('')
    setPickedCard('')
    const leavingReview = current.current.stage === 'review' && stage !== 'review'
    const next = stages.indexOf(stage)
    if (!patch({ stage, reached: Math.max(current.current.reached, next) })) return
    if (stage === 'review') applyFilters({ color: '蓝', pattern: '猫' })
    if (leavingReview && stage !== 'peer' && stage !== 'blind') applyFilters(current.current.filters)
    if (stage === 'peer') applyFilters({ color: '黄', pattern: '叶' })
    if (stage === 'blind' && !current.current.activeBlindCard) applyFilters({})
    window.scrollTo({ top: 0, behavior: 'smooth' })
    requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }))
  }
  function commit(commands: AppCommand[], revision = runtime.getSnapshot().revision) {
    const result = runtime.executeCommand({
      requestId: 'op-' + crypto.randomUUID(),
      baseRevision: revision,
      commands,
    })
    if (!result.ok) {
      setMessage(result.error.message)
      return false
    }
    applyFilters(current.current.filters)
    return true
  }
  function configure(selected = current.current.selected) {
    if (
      selected.length === 0 ||
      !commit([
        { type: 'configureBlockFields', blockId: 'itemForm', fieldIds: ['name', ...selected] },
        { type: 'configureBlockFields', blockId: 'itemList', fieldIds: ['name', ...selected] },
        { type: 'configureView', blockId: 'itemFilter', block: { ...filter, fieldIds: selected } },
      ])
    )
      return false
    patch({
      configured: true,
      selected,
      target: selected.includes(current.current.target) ? current.current.target : selected[0],
    })
    if (current.current.stage === 'build') applyFilters({})
    return true
  }
  function runBlind(cardId: BlindId) {
    const n = current.current
    if (!n.configured || !n.blindPrediction.trim()) return
    const applied = usableClues(cards[cardId].clues, activeFields(runtime.getSnapshot()))
    if (!applyFilters(applied)) return
    const check = checkBlindCard(
      runtime.getSnapshot(),
      cardId,
      n.blindPrediction,
      runtime.getInteractionSnapshot(),
    )
    patch(recordBlindCheck(current.current, check))
    setPickedCard(cardId)
  }
  const blindId = pickedCard === 'unknown' || pickedCard === 'challenge' ? pickedCard : notes.activeBlindCard
  const caseId =
    notes.stage === 'review'
      ? 'cup'
      : notes.stage === 'peer' || notes.stage === 'revise'
        ? 'pouch'
        : notes.stage === 'blind'
          ? blindId
          : null
  function updateSelected(selected: FieldId[]) {
    patch({ selected, configured: false, activeBlindCard: null })
    if (current.current.stage === 'review') applyFilters(current.current.filters)
  }
  function coach(kind: CoachRequest['kind']) {
    const entry = notes.coach[kind]
    const previous = entry?.request
    const contextChanged =
      previous?.kind === 'review'
        ? previous.selectedFields.slice().sort().join(',') !== notes.selected.slice().sort().join(',')
        : previous?.kind === 'rename' &&
          (previous.fieldId !== notes.target ||
            previous.intent !== notes.intent ||
            previous.observation !== notes.obstacle)
    const sub: SubRequest =
      kind === 'review'
        ? { kind, stage: 'review', caseId: 'cup', selectedFields: notes.selected }
        : {
            kind,
            stage: 'revise',
            caseId: 'pouch',
            fieldId: notes.target,
            observation: notes.obstacle,
            intent: notes.intent,
          }
    return (
      <CoachBox
        contextChanged={!!contextChanged}
        kind={kind}
        entry={entry}
        revision={state.revision}
        alreadyHasOpening={kind === 'review' && notes.selected.includes('opening')}
        disabled={
          kind === 'review' ? notes.selected.length === 0 || !notes.compare.trim() : !notes.peerQuote.trim()
        }
        busy={busy}
        onAsk={() => {
          void deliver({
            ...sub,
            lessonId,
            lessonVersion,
            projectId,
            revision: state.revision,
            requestId: crypto.randomUUID(),
          })
        }}
        onLookup={() => {
          if (entry) void deliver(entry.request, true)
        }}
        onResubmit={() => {
          if (entry) void deliver(entry.request)
        }}
      />
    )
  }
  const resultRow = () => rows.map((r) => r.id).join('、') || '零件'
  const matcher = (
    <>
      <Candidates
        rows={rows}
        fields={fields}
        values={notes.filters}
        onChange={(values) => {
          if (current.current.stage === 'blind') {
            if (blindId) setPickedCard(blindId)
            patch({ activeBlindCard: null })
          }
          applyFilters(values)
        }}
        keys={allowed}
        clearOpening={notes.stage === 'review' && allowed.includes('opening')}
      />
      {caseId && (
        <CardClues
          key={caseId}
          runtime={runtime}
          cardId={caseId}
          allowed={allowed}
          applied={notes.filters}
          revealSkipped={notes.stage !== 'review'}
          onSave={() => {
            if (notes.stage === 'blind' && blindId) setPickedCard(blindId)
            patch({ activeBlindCard: null, after: '' })
          }}
          onRepair={
            notes.stage === 'review'
              ? undefined
              : (selected) => {
                  if (!configure(selected)) return
                  if (caseId === 'unknown' || caseId === 'challenge') {
                    runBlind(caseId)
                    return
                  }
                  applyFilters(cards[caseId].clues)
                  patch({ after: '' })
                }
          }
        />
      )}
    </>
  )
  const next = (label: string, ok = true) => (
    <button className="lf-primary" disabled={!ok} onClick={() => go(stages[idx + 1])}>
      {label} →
    </button>
  )
  const note = (
    label: string,
    key:
      | 'reason'
      | 'partnerReason'
      | 'compare'
      | 'reviewReason'
      | 'peerQuote'
      | 'renameReason'
      | 'blindReason'
      | 'exitOne'
      | 'exitTwo',
  ) => <Note label={label} value={notes[key]} onChange={(v) => patch({ [key]: v })} />
  const targetLabel = field(notes.target).name
  const rename = notes.coach.rename?.result
  const originalRename = notes.coach.rename?.request
  const currentSuggestion =
    originalRename?.kind === 'rename' &&
    originalRename.revision === state.revision &&
    originalRename.fieldId === notes.target &&
    originalRename.intent === notes.intent &&
    originalRename.observation === notes.obstacle
  const offered =
    currentSuggestion &&
    rename?.status === 'ready' &&
    rename.suggestion.kind === 'rename' &&
    rename.suggestion.fieldId === notes.target
      ? rename.suggestion.proposedLabel
      : ''
  function exportLearning() {
    download(
      projectId,
      state.revision,
      'learning',
      JSON.stringify(learningRecord(projectId, state.revision, current.current), null, 2),
    )
  }
  async function confirmImport() {
    if (!importFile) return
    try {
      if (importFile.size > 4 * 1024 * 1024) throw new Error('请选择 4 MB 以内的作品文件。')
      const text = await importFile.text(),
        head = JSON.parse(text)
      if (!isMounted.current || !writable()) return
      if (head.lessonId) {
        store(importedNotes(text, book))
        setMessage('设计记录已恢复。')
        applyFilters(current.current.filters)
      } else {
        const imported = await importedProject(text)
        if (!isMounted.current || !writable()) return
        persist(imported.projectId, imported.runtime.getSnapshot(), imported.notes, session.scope)
        replace(imported)
        setMessage('已打开作品，可继续导入配套设计记录。')
      }
      setImportFile(null)
    } catch (e) {
      setMessage(e instanceof Error ? e.message : '无法打开文件。')
    }
  }
  function openStudio(open: boolean) {
    const url = new URL(window.location.href)
    if (open) url.searchParams.set('mode','studio')
    else url.searchParams.delete('mode')
    history.replaceState(null,'',url)
    patch({studioOpen:open,studioRoute:open})
    window.scrollTo(0,0)
  }
  const practice = new URLSearchParams(window.location.search).get('practice')
  if (practice) return <CampusPractice aiScope={aiScope} projectId={projectId} status={status} route={practice} scope={session.scope} writable={writable}/>
  if (notes.studioOpen || new URLSearchParams(window.location.search).get('mode')==='studio') {
    const phase = notes.studioPhase
    const advance = (to: StudioPhase) => {
      if (patch({studioPhase:to, studioReached:Math.max(current.current.studioReached,studioPhases.indexOf(to)),studioPaused:to==='break',studioOpen:true})) {
        window.scrollTo(0,0)
        requestAnimationFrame(()=>document.getElementById(to === 'build' ? 'studio-work' : 'lesson-task')?.focus())
      }
    }
    const map = <StudioMap phase={phase} reached={notes.studioReached} onGo={to=>{
      if (studioPhases.includes(to as StudioPhase)) advance(to as StudioPhase)
      else {openStudio(false);patch({studioRoute:true});go(to)}
    }}/>
    return <><CourseTop route={map}/><main tabIndex={-1} id="lesson-task" className="studio-page">
      {phase === 'break' ? <section className="studio-rest wrap"><div className="studio-break-card"><MochiCat className="lf-coach-cat"/><div><h1>招领台休息中</h1>
        <p>积木和物品已经保存。回来后交换座位，请同伴试试你的招领台。</p>
        <button className="lf-primary" onClick={()=>advance('peer')}>休息结束，交给同伴 →</button>
        <button onClick={()=>advance('build')}>继续搭建招领台</button></div></div>
        <GroupSession status={status} firstStage={true} controls={controls}/></section> :
        <FreeStudio key={phase} id={projectId} initial={notes.studio} mission={notes.studioMission}
          notes={notes} patch={patch} advance={advance} exportNotes={exportLearning}
          chooseMission={studioMission=>patch({studioMission})} save={studio=>patch({studio,studioOpen:true})} scope={aiScope} status={status}
          entry={<GroupSession status={status} firstStage={true} controls={controls}/>}
          footer={<>{phase==='build' && <button className="lf-primary" onClick={()=>advance('break')}>保存并休息 →</button>}<button onClick={()=>openStudio(false)}>回到水杯挑战任务卡</button></>}/>}
      {save.startsWith('保存失败') && <p className="wrap" role="alert">{save}</p>}
    </main></>
  }
  return (
    <><CourseTop/><main tabIndex={-1} id="lesson-task" className="lf-main">
      <div className="lf-meta">
        <span>水杯课 · 120 分钟</span>
        <span role="status">
          {save || '作品自动保存在本机'}
        </span>
      </div>
      <nav className="lf-stage-nav" aria-label="课堂阶段">
        <button
          type="button"
          className="lf-stage-trigger"
          aria-expanded={stageMenuOpen}
          aria-controls="lf-stage-options"
          onClick={() => setStageMenuOpen((open) => !open)}
        >
          <span>
            <StageIcon stage={notes.stage} /> 课堂阶段 <strong>{steps[idx][0]}</strong>
          </span>
          <span>
            {idx + 1} / {stages.length} <span aria-hidden="true">{stageMenuOpen ? '▴' : '▾'}</span>
          </span>
        </button>
        <div className="lf-progress" id="lf-stage-options" data-open={stageMenuOpen}>
          {steps.map(([label], i) => (
            <button
              key={label}
              disabled={i > notes.reached}
              aria-current={idx === i ? 'step' : undefined}
              onClick={() => go(stages[i])}
            >
              <StageIcon stage={stages[i]} />
              {label}
            </button>
          ))}
        </div>
      </nav>
      <div className="lf-title">
        <div>
          <p className="lf-kicker">{steps[idx][1]} 分钟</p>
          <h1 ref={heading} tabIndex={-1}>
            {steps[idx][2]}
          </h1>
        </div>
        <GroupSession status={status} firstStage={idx === 0} controls={controls} />
      </div>
      {notes.stage === 'build' && (
        <section className="lf-studio-switch" aria-label="切换搭建方式">
          <p>
            <strong>想自己拖积木、设计新问题？</strong> 可以切换到自由搭建台，亲手拼出登记表、清单和筛选。
          </p>
          <button className="lf-secondary-btn" onClick={() => openStudio(true)}>
            切换到自由搭建台 →
          </button>
        </section>
      )}
      {notes.stage === 'predict' && (
        <>
          <div className="lf-opening">
            <div className="lf-report">
              <MochiCat className="lf-report-cat" />
              <span className="lf-kicker">失主留言</span>
              <blockquote>“我丢了一只蓝色水杯，上面有猫贴纸。”</blockquote>
              <p>看着 A、B 两件物品，两人各自投一票，写下依据。</p>
            </div>
            <CupCounter />
          </div>
          <Predictions
            notes={notes}
            onChange={(key, value) => patch({ [key]: value })}
            onSubmit={() => go('compare')}
          />
        </>
      )}
      {notes.stage === 'compare' && (
        <>
          <div className="lf-opening">
            <div className="lf-report">
              <MochiCat className="lf-report-cat" />
              <p className="lf-source">课堂示例 · Mochi 的猜测</p>
              <blockquote>“我觉得是左边这只！”</blockquote>
            </div>
            <CupCounter />
          </div>
          <div className="lf-roleplay-card">
            <p>
              <strong>两人演一演：</strong>一位当失主小满，一位当招领员。先问颜色，再试一个你自己想出的问题，看能不能把两只杯子分开。
            </p>
          </div>
          {note('你们想多问小满哪一句话？为什么？', 'compare')}
          {next('选出要登记的线索', !!notes.compare.trim())}
        </>
      )}
      {notes.stage === 'review' && (
        <>
          <FieldPicker fields={fields} selected={notes.selected} onChange={updateSelected} />
          <p>这次 Mochi 看到的是水杯案例和你选的线索。你写的追问只保存在本机。</p>
          {coach('review')}
          {notes.coach.review?.result && (
            <>
              {notes.compare && <p className="lf-own-question">回看你们的追问：“{notes.compare}”</p>}
              <label>
                你们怎样处理建议？
                <select value={notes.reviewDecision} onChange={(e) => patch({ reviewDecision: e.target.value })}>
                  <option value="">请选择</option>
                  <option>采纳</option>
                  <option>改写</option>
                  <option>拒绝</option>
                </select>
              </label>
              {note('我们的追问与取舍理由', 'reviewReason')}
            </>
          )}
          {notes.reviewDecision && (
            <>
              <p>
                失主翻开报失卡：“按一下，盖子就弹开。”{' '}
                {allowed.includes('opening') ? '选择对应条件，再试试清除它。' : '看看你们选的特征能留下哪些候选。'}
              </p>
              {matcher}
            </>
          )}
          {next(
            '开始搭建招领台',
            notes.selected.length > 0 && !!notes.reviewDecision && !!notes.reviewReason.trim(),
          )}
        </>
      )}
      {notes.stage === 'build' && (
        <>
          <h2>给招领台选几条线索</h2>
          <p>想一想：同伴捡到水杯时，你希望他记下什么？选好后连接积木，他填的答案就能用来找东西。</p>
          <div className="lf-blocks" data-connected={notes.configured}>
            {['表单写入失物', '筛选传递线索', '清单读取候选'].map((t) => (
              <strong key={t}>{t}</strong>
            ))}
          </div>
          <FieldPicker fields={fields} selected={notes.selected} onChange={updateSelected} />
          <button className={notes.configured ? '' : 'lf-primary'} disabled={notes.selected.length === 0 || notes.configured} onClick={() => configure()}>
            {notes.configured ? '✓ 登记表、筛选和清单已连好' : '拼好三块积木（登记表 + 筛选 + 清单）'}
          </button>
          {notes.configured && (
            <>
              <h2>试着登记，再试着找</h2>
              <p>先把卡片上的失物登记进清单，再到下面选线索找一找。筛选只会改变看到的物品。</p>
              <NewItems runtime={runtime} fields={fields} selected={notes.selected} values={notes.registrationDraft} onDraft={registrationDraft=>patch({registrationDraft})} onDone={() => patch({registrationDraft:{}})} />
              {matcher}
            </>
          )}
          <p>现在可以保存。还没登记的物品，休息后也能回来补上。</p>
          {next('保存并休息')}
        </>
      )}
      {notes.stage === 'break' && (
        <>
          <blockquote>换一下角色。休息回来，由刚才的记录员操作。</blockquote>
          <p>这份作品已有 {state.records.lostItems.length} 件失物。回到同一浏览器，能从这一阶段继续。</p>
          <button className="lf-primary" onClick={() => go(notes.configured ? 'peer' : 'build')}>{notes.configured ? '休息结束，交给同伴' : '继续搭建招领台'} →</button>
          {notes.configured && <button onClick={() => go('build')}>回去补登记</button>}
        </>
      )}
      {notes.stage === 'peer' && (
        <>
          <div className="lf-peer-task">
            <h2>同伴的笔袋卡</h2>
            <blockquote>“黄色，有叶片图案的笔袋，上面有拉链。”</blockquote>
            <p>把座位交给邻组。请同伴按线索筛选，作者先静看两分钟。</p>
          </div>
          {matcher}
          <div className="lf-action-row">
            <button onClick={() => patch({ before: resultRow() })}>记录本次候选</button>
            {notes.before && <strong role="status">改动前 · {notes.before}</strong>}
          </div>
          {note('同伴原话或花时间的位置（只在本机保存）', 'peerQuote')}
          <label>
            观察到的卡点
            <select
              value={notes.obstacle}
              onChange={(e) => patch({ obstacle: e.target.value as Notes['obstacle'] })}
            >
              <option value="unclear-label">标签难懂</option>
              <option value="slow-choice">寻找选项花时间</option>
            </select>
          </label>
          {next('讨论一次改进', !!notes.before && !!notes.peerQuote.trim())}
        </>
      )}
      {notes.stage === 'revise' && (
        <>
          <div className="lf-peer-task">
            <h2>上次试用</h2>
            <blockquote>“{notes.peerQuote}”</blockquote>
            <p>改动前候选 · {notes.before || '尚未记录'}</p>
          </div>
          <div className="lf-revise-grid">
            <section className="lf-revise-advice">
              <h2>讨论怎样改</h2>
              <div className="lf-filters">
                <label>
                  想改的字段
                  <select
                    value={notes.target}
                    onChange={(e) => {
                      patch({ target: e.target.value as FieldId })
                      setPreview(null)
                      setNewLabel('')
                    }}
                  >
                    {allowed.map((k) => (
                      <option value={k} key={k}>
                        {field(k).name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  想怎样改
                  <select
                    value={notes.intent}
                    onChange={(e) => {
                      patch({ intent: e.target.value as Notes['intent'] })
                      setPreview(null)
                      setNewLabel('')
                    }}
                  >
                    <option value="ask-question">换成问题</option>
                    <option value="simplify">短一点</option>
                  </select>
                </label>
              </div>
              {coach('rename')}
              {originalRename && !currentSuggestion && (
                <p>作品或修改意图已经变化。请根据当前字段填写新名，再重新预览。</p>
              )}
            </section>
            <section className="lf-revise-edit">
              <h2>修改字段名</h2>
              <p>当前字段是「{targetLabel}」。写下想试的名称，也可以保留原名直接复测。</p>
              <label>
                新的字段名
                <input
                  maxLength={12}
                  value={newLabel}
                  placeholder={offered || '例如：怎么打开？'}
                  aria-describedby="lf-name-help"
                  onChange={(e) => {
                    setNewLabel(e.target.value)
                    setPreview(null)
                  }}
                />
              </label>
              <p id="lf-name-help" className="lf-name-help">
                {notes.coach.rename?.result
                  ? '新名限 2–12 字。先预览，再决定是否确认。'
                  : '先请 Mochi 建议新标签，再预览改名。'}
              </p>
              <button
                disabled={
                  !notes.coach.rename?.result ||
                  (newLabel.trim() || offered).length < 2 ||
                  (newLabel.trim() || offered) === targetLabel
                }
                onClick={() =>
                  setPreview({
                    revision: state.revision,
                    fieldId: notes.target,
                    label: newLabel.trim() || offered,
                  })
                }
              >
                预览改名
              </button>
              {preview && (
                <div className="lf-rename-preview" role="group" aria-label="改名预览">
                  <span>改名前后</span>
                  <strong aria-live="polite">
                    {field(preview.fieldId).name} → {preview.label}
                  </strong>
                  <p>记录、选项和物品编号会保留。</p>
                  <button
                    disabled={preview.revision !== state.revision || preview.label.length < 2}
                    onClick={() => {
                      const old = field(preview.fieldId)
                      if (
                        commit(
                          [
                            {
                              type: 'updateField',
                              entityId: 'lostItems',
                              fieldId: old.id,
                              field: { ...old, name: preview.label },
                            },
                          ],
                          preview.revision,
                        )
                      ) {
                        patch({
                          revisionChange: {
                            fieldId: preview.fieldId,
                            old: old.name,
                            label: preview.label,
                            revision: runtime.getSnapshot().revision,
                          },
                          after: '',
                        })
                        setUndoNotice('')
                        setPreview(null)
                        setNewLabel('')
                      }
                    }}
                  >
                    确认改名
                  </button>
                </div>
              )}
              {notes.revisionChange && (
                <div className="lf-applied">
                  <p role="status">
                    已把「{notes.revisionChange.old}」改为「{notes.revisionChange.label}」。
                  </p>
                  <button
                    disabled={notes.revisionChange.revision !== state.revision}
                    onClick={() => {
                      const change = notes.revisionChange!
                      if (
                        commit(
                          runtime.canUndo()
                            ? [{ type: 'undo' }]
                            : [
                                {
                                  type: 'updateField',
                                  entityId: 'lostItems',
                                  fieldId: change.fieldId,
                                  field: { ...field(change.fieldId), name: change.old },
                                },
                              ],
                          change.revision,
                        )
                      ) {
                        patch({ revisionChange: undefined, after: '' })
                        setUndoNotice('已恢复字段名「' + change.old + '」。')
                      }
                    }}
                  >
                    撤销这次改名
                  </button>
                </div>
              )}
              {undoNotice && !notes.revisionChange && (
                <p role="status" className="lf-undo-notice">
                  {undoNotice}
                </p>
              )}
              {note('我们为什么采纳、改写或保留原名？', 'renameReason')}
            </section>
          </div>
          <section className="lf-retest">
            <h2>请原来的同伴复测</h2>
            <p>
              还是同一张报失卡：“黄色，有叶片图案的笔袋，上面有拉链。” 上次记录的候选为{' '}
              {notes.before || '尚未记录'}。
            </p>
            <button
              onClick={() => {
                applyFilters({ color: '黄', pattern: '叶' })
                patch({ after: '' })
                setPickedCard('retest')
              }}
            >
              从头复测同一张笔袋卡
            </button>
            {pickedCard === 'retest' && (
              <>
                {matcher}
                <button onClick={() => patch({ after: resultRow() })}>记录复测结果</button>
              </>
            )}
            {notes.after && (
              <p role="status" className="lf-retest-result">
                改动前 {notes.before} · 复测 {notes.after}
              </p>
            )}
          </section>
          {next('抽取盲卡', !!notes.renameReason.trim() && !!notes.after)}
        </>
      )}
      {notes.stage === 'blind' && (
        <>
          <p>未知卡写着“蓝色，有猫贴纸，记不清杯盖”。挑战卡写着“黄色，旋开”。先预测候选数量。</p>
          <label>
            我的预测
            <input
              value={notes.blindPrediction}
              maxLength={120}
              onChange={(e) => patch({ blindPrediction: e.target.value, activeBlindCard: null })}
            />
          </label>
          <div className="lf-actions">
            {(['unknown', 'challenge'] as const).map((id) => (
              <button
                key={id}
                disabled={!notes.configured || !notes.blindPrediction.trim()}
                onClick={() => runBlind(id)}
              >
                核对{cards[id].name}
              </button>
            ))}
          </div>
          {!notes.configured && <button onClick={() => go('build')}>回到搭建，选取要连接的字段</button>}
          {blindId && matcher}
          <RecordedChecks notes={notes} fields={fields} />
          {!hasCurrentCheck(notes, state) && <p role="status">请先按当前预测和作品核对一张盲卡，再分享结果。</p>}
          {note('结果怎样？下一步还需要核对什么？', 'blindReason')}
          {next('准备分享作品', hasCurrentCheck(notes, state) && !!notes.blindReason.trim())}
        </>
      )}
      {notes.stage === 'export' && (
        <>
          <PracticeLink/>
          <blockquote>用 60 秒演示。哪条线索缩小了候选？同伴的哪句话改变了你的设计？</blockquote>
          <RecordedChecks notes={notes} fields={fields} />
          <p>出口题：两把伞都是黑色，一把自动开合。失主忘记了开合方式，招领台应该显示什么？</p>
          <div className="lf-pair">
            {note('同学 1 的出口题', 'exitOne')}
            {note('同学 2 的出口题', 'exitTwo')}
          </div>
        </>
      )}
      <div className="lf-files">
        <details open={notes.stage === 'export'}>
          <summary>作品与设计记录</summary>
          <div className="lf-actions">
            <button
              onClick={() => {
                void downloadProject(book).catch(() => setMessage('项目导出失败，请重试。'))
              }}
            >
              导出项目 JSON
            </button>
            <button onClick={exportLearning}>导出设计记录</button>
          </div>
          <label>
            打开本课项目或配套设计记录
            <input
              type="file"
              accept=".json,application/json"
              onChange={(e) => setImportFile(e.target.files?.[0] ?? null)}
            />
          </label>
          {importFile && (
            <>
              <p>打开「{importFile.name}」会替换当前视图。同编号作品请先导出留存。</p>
              <button onClick={() => void confirmImport()}>确认打开文件</button>
            </>
          )}
        </details>
      </div>
      {message && <p role="alert">{message}</p>}
    </main></>
  )
}
