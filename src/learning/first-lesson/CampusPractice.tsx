import { StudioCoach } from './StudioCoach'
import type { LessonStatus } from './contract'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { initializeGeneratedProject } from '../../components/ai-create/generateApp'
import { BuiltinBlockRenderer } from '../../components/app-renderer/AppRenderer'
import { createAppRuntime, type AppRuntime } from '../../model/appRuntime'
import { visibleRecords } from '../../model/appInteractions'
import type { AppCommand } from '../../model/appSpec'
import { createProjectJson, serializeProjectJson } from '../../integrations/project-json/format'
import { CourseTop } from './Parts'
import { StudioEditor } from './StudioEditor'
import { storageKey, download } from './workbook'
import { verifyStudio } from './studioModel'
import './campus.css'

const items = {
  umbrella: {
    name: '雨伞',
    clue: '两把伞都是黑色的，只写“黑伞”还分不清。你会多问哪一句？',
    demo: '先试着登记两把相似的黑伞，再自己想一道能把它们分开的问题。',
    inspiration: '比如：伞柄是什么形状？（弯柄 / 直柄）',
  },
  pouch: {
    name: '笔袋',
    clue: '两只笔袋颜色差不多，怎么让失主一眼认出自己的？',
    demo: '试着用同一座招领台登记一只笔袋；不适合笔袋的问题可以留空。',
    inspiration: '比如：拉链上挂着什么？（星星 / 铃铛）',
  },
  keys: {
    name: '钥匙串',
    clue: '两串钥匙看起来很像，记下什么细节才不会拿错？',
    demo: '试试登记两串不同的钥匙，看看哪条线索最容易帮失主认出来。',
    inspiration: '比如：钥匙扣是什么样的？（小鱼 / 叶子）',
  },
  own: {
    name: '自选失物',
    clue: '看看教室，选一件你愿意帮同学找回的东西。',
    demo: '想两件看起来相似的东西，自己设计一道能区分它们的问题。',
    inspiration: '比如：它有什么特别的记号？',
  },
} as const
type Item = keyof typeof items
const recommended = ['umbrella', 'pouch', 'keys'] as const

function href(item?: Item | 'choose') {
  const url = new URL(window.location.href)
  if (item) url.searchParams.set('practice', item)
  else url.searchParams.delete('practice')
  url.hash = ''
  return url.pathname + url.search
}
export function PracticeLink() {
  return (
    <a className="lf-primary campus-link" href={href('choose')}>
      课后搭建 · 开一家校园招领处 →
    </a>
  )
}

function Sprite({ item }: { item: Item }) {
  const ink = '#48372f'
  return (
    <svg aria-hidden="true" viewBox="0 0 48 40" shapeRendering="crispEdges" className="campus-sprite">
      <path fill="#836954" opacity=".16" d="M10 35h27v2H10z" />
      {item === 'umbrella' ? (
        <>
          <path
            fill={ink}
            d="M23 3h3v3h6v3h5v4h4v5h3v6h-8v-2h-6v2h-4v9h-2v3h-7v-2h-3v-6h4v4h4V24h-6v-2h-6v2H4v-6h3v-5h4V9h5V6h7z"
          />
          <path fill="#3a4252" d="M7 19h3v-5h4v-3h5V9h13v3h5v5h4v4h-6v-2h-7v2h-9v-2h-7v2H7z" />
          <path fill="#5a657b" d="M16 18v-4h4v-4h5v3h-2v6h-7z" />
          <path fill="#8e9bb2" d="M12 15h4v3h-4z" />
        </>
      ) : item === 'pouch' ? (
        <>
          <path fill={ink} d="M6 13h4v-3h27v3h4v3h3v13h-3v4H7v-3H4V17h2z" />
          <path fill="#80b9a3" d="M8 18h32v10h-3v2H9v-3H7v-9z" />
          <path fill="#bde3c9" d="M11 13h24v3H11z" />
          <path fill="#457967" d="M9 18h30v3H9z" />
          <path fill="#ffd787" d="M32 19h3v4h-3zM19 22h5v2h2v3h-9v-3h2z" />
        </>
      ) : item === 'keys' ? (
        <>
          <path fill={ink} d="M18 4h10v3h4v4h3v7h-3v4h-3l7 7v3h-3v3h-4l-9-10-5 8H9v-4l6-10h-2v-8h2V7h3z" />
          <path fill="#ebbd62" d="M18 9h3V7h6v3h3v6h-3v3h-5v-3h4v-5h-6v5h-3v-5h1zM17 20h5l-8 11h-3z" />
          <path fill="#93aada" d="M23 22l4-2 7 10-4 3z" />
          <path fill="#dfe9fa" d="M25 22h3v3h-3z" />
        </>
      ) : (
        <path fill="#e18b50" d="M7 15h6v-5h6v5h7v-5h6v5h7v16H7z" />
      )}
    </svg>
  )
}

function makeCampus() {
  return initializeGeneratedProject({
    version: 1,
    id: 'studio-campus',
    name: '我的校园招领处',
    entities: [
      {
        id: 'lostItems',
        name: '校园失物',
        fields: [
          { id: 'name', name: '物品名称', type: 'text', required: true },
          {
            id: 'category',
            name: '物品种类',
            type: 'select',
            options: ['雨伞', '笔袋', '钥匙串', '衣物', '其他'],
            required: true,
          },
          {
            id: 'color',
            name: '颜色',
            type: 'select',
            options: ['黑', '蓝', '红', '黄', '绿', '其他'],
            required: false,
          },
        ],
      },
    ],
    blocks: [],
    relations: [],
  })
}
function loadRuntime(key: string) {
  const saved = localStorage.getItem(key)
  if (!saved) return createAppRuntime(makeCampus())
  const project: unknown = JSON.parse(saved)
  verifyStudio(project)
  if (project.spec.id !== 'studio-campus') throw Error('档案类型不匹配')
  return createAppRuntime(project)
}

type CampusCoachProps = {status: LessonStatus | null; projectId: string; aiScope: string | null}
export function CampusPractice({
  route,
  scope,
  writable,
  ...coaching
}: CampusCoachProps & {
  route: string
  scope: string | null
  writable: () => boolean
}) {
  const key = storageKey(scope, 'campus-workshop-v1')
  const [runtime] = useState(() => {
    try {
      return loadRuntime(key)
    } catch {
      return null
    }
  })
  const topic = Object.prototype.hasOwnProperty.call(items, route) ? (route as Item) : null
  return (
    <>
      <CourseTop />
      <main id="lesson-task" tabIndex={-1} className="studio-page campus-page">
        {!runtime ? (
          <section className="wrap">
            <h1>校园招领处暂时打不开</h1>
            <p role="alert">本机作品读取失败。请检查浏览器存储后刷新重试。</p>
            <a href={href()}>返回水杯课堂</a>
          </section>
        ) : topic ? (
          <CampusWorkshop {...coaching} item={topic} runtime={runtime} archive={key} writable={writable} />
        ) : (
          <section className="wrap campus-picker">
            <a href={href()} className="campus-back">
              ← 返回水杯课堂
            </a>
            <header>
              <h1>开一家校园招领处</h1>
              <p>先挑一件失物，给登记表设计一个问题。再请同伴带另一件来，看你的招领台能不能帮到两个人。</p>
            </header>
            <div className="campus-shelf">
              {recommended.map((id) => (
                <a key={id} className={'campus-item campus-' + id} href={href(id)}>
                  <span className="campus-display">
                    <Sprite item={id} />
                  </span>
                  <h2>{items[id].name}</h2>
                  <p>{items[id].clue}</p>
                  <strong>
                    用{items[id].name}练手 <span aria-hidden="true">→</span>
                  </strong>
                </a>
              ))}
            </div>
            <a className="campus-own" href={href('own')}>
              我想用别的失物搭建 →
            </a>
            {runtime.getSnapshot().spec.blocks.length > 0 && (
              <p className="campus-saved">你的招领处已存入本机。选任意一件，都能接着搭。</p>
            )}
          </section>
        )}
      </main>
    </>
  )
}

function CampusWorkshop({
  item,
  runtime,
  archive,
  writable,
  ...coaching
}: CampusCoachProps & {
  item: Item
  runtime: AppRuntime
  archive: string
  writable: () => boolean
}) {
  const state = useSyncExternalStore(runtime.subscribe, runtime.getSnapshot)
  const view = useSyncExternalStore(runtime.subscribeInteractions, runtime.getInteractionSnapshot)
  const [selected, select] = useState(''),
    [message, tell] = useState(''),
    [run, setRun] = useState(false)
  const [saveError, setSaveError] = useState('')
  const canWrite = useRef(writable)
  canWrite.current = writable
  useEffect(
    () =>
      runtime.subscribe(() => {
        try {
          if (!canWrite.current()) throw Error()
          localStorage.setItem(archive, JSON.stringify(runtime.getSnapshot()))
          setSaveError('')
        } catch {
          setSaveError('这次修改还没有存入本机。请先下载作品备份。')
        }
      }),
    [runtime, archive],
  )
  const { name, demo, inspiration } = items[item]
  const blocks = state.spec.blocks,
    records = state.records.lostItems
  const form = blocks.some((b) => b.type === 'form'),
    lists = blocks.filter((b) => b.type === 'list')
  const ownQuestion = blocks.some(
    (b) => b.type === 'form' && b.fieldIds.some((id) => id.startsWith('field-')),
  )
  const linked = blocks.some((b) => b.type === 'filter' && lists.some((l) => b.targetBlockIds.includes(l.id)))
  const varied = new Set(records.map((r) => r.values.category)).size >= 2
  const candidateCounts = lists.map((list) => visibleRecords(state, view, list.id).length)
  const matched = varied && candidateCounts.includes(1)
  function commit(commands: AppCommand[]) {
    const result = runtime.executeCommand({
      commands,
      baseRevision: state.revision,
      requestId: 'campus-' + crypto.randomUUID(),
    })
    tell(result.ok ? '积木已更新。' : result.error.message)
    return result.ok
  }
  async function exportCampus() {
    try {
      const snapshot = runtime.customProject.getSnapshot()
      download(
        'campus',
        snapshot.revision,
        'project',
        serializeProjectJson(await createProjectJson(snapshot, runtime.customProject.registry)),
      )
    } catch {
      tell('下载失败，请重试。')
    }
  }
  const cue = !form
    ? '先从积木盒放一块「登记表」，让捡到东西的同学有地方写。'
    : !lists.length
      ? '登记表放好啦！再放一块「物品清单」，给登记好的失物找个展示位置。'
      : !linked
        ? '再把「线索筛选」拼到清单上，同伴就能用线索缩小范围。'
        : !ownQuestion
          ? '点一下「登记表」，在「字段名称」写下你自己想问的问题。想按答案筛选，选「从选项中选」。'
          : '招领台搭好啦！点「交给同伴试一试」，先登记两件相似的失物，再用线索筛一筛。'
  const trialCue =
    !form || !linked
      ? '可以先试试现在的积木；回到搭建台补齐登记表、清单和线索筛选，就能完整走通登记和查找。'
      : !records.length
        ? `先扮演捡到东西的同学，登记第一件${item === 'own' ? '失物' : name}，看看它出现在清单的哪里。`
        : records.length === 1
          ? `再登记第二件相似的${item === 'own' ? '失物' : name}，看看你设计的问题能不能把两件分开。`
          : candidateCounts.includes(0)
            ? '清单空了。哪条线索是你最有把握的？先留着它，把另一条拿掉试试。'
            : !varied
              ? '试着用你加的问题筛一筛！接着可以点左上角「换一件失物练手」，用同一座招领台登记另一种失物，看看不适合的问题能不能留空。'
              : matched
                ? '清单里只剩一件了！你的招领台已经能同时服务多种失物。记得请失主再说一个小细节，核对后再交还。'
                : '现在招领台里已经有好几种失物啦！请同伴扮演失主，只给一条线索，试试筛选看剩几件。'
  return (
    <section
      className="wrap studio studio-workspace studio-work-inner campus-workshop"
      data-mode={run ? 'tryout' : 'build'}
    >
      <a className="campus-back" href={href('choose')}>
        ← 换一件失物练手（保留当前招领台）
      </a>
      <header className={'campus-brief campus-' + item}>
        <span className="campus-mini">
          <Sprite item={item} />
        </span>
        <div>
          <h1>{run ? '试用我的校园招领处' : '我的校园招领处'}</h1>
          <p>
            {item === 'own' ? '自选失物' : name + '迁移练习'} · {demo}
          </p>
          <details className="campus-hint">
            <summary>需要一点出题灵感？</summary>
            <p>{inspiration}（你也可以换成自己觉得更好的问法。）</p>
          </details>
        </div>
      </header>
      <div className="studio-mode-banner" data-mode={run ? 'tryout' : 'build'}>
        <span className="studio-mode-pill">{run ? '同伴在试用' : '我在搭建'}</span>
        <span>
          {run
            ? '现在可以像真实同学一样登记失物、按线索筛选，不适合这道题的失物可以留空。'
            : '自由增删积木、设计自己的问题，随时点右侧按钮切换去试用。'}
        </span>
      </div>
      <div className="studio-tools">
        <h2>{run ? '同伴试用招领台' : '搭建校园招领台'}</h2>
        <button
          className={run ? 'studio-back-build' : 'lf-primary'}
          disabled={!blocks.length}
          onClick={() => setRun(!run)}
        >
          {run ? '← 回到搭建台修改' : '交给同伴试一试 →'}
        </button>
      </div>
      <p className="studio-next" role="status">
        <b>{run ? '试用任务' : '眼前任务'}</b> {run ? trialCue : cue}
      </p>
      {run ? (
        <div className="app-renderer studio-preview">
          {blocks.map((b) => (
            <BuiltinBlockRenderer lostAndFound key={b.id} blockId={b.id} runtime={runtime} />
          ))}
        </div>
      ) : (
        <StudioEditor
          state={state}
          selected={selected}
          select={select}
          commit={commit}
          tell={tell}
          message={message}
        />
      )}
      {!run && coaching.aiScope && <StudioCoach state={state} mission="campus" scope={coaching.aiScope} status={coaching.status} projectId={coaching.projectId}/>}
      <footer className="campus-footer">
        {saveError ? (
          <span role="alert">{saveError}</span>
        ) : (
          <span>作品自动保存在这台设备上。换件失物，可以继续用这座招领台。</span>
        )}
        <button onClick={() => void exportCampus()}>下载校园招领台</button>
      </footer>
      {run && message.startsWith('下载失败') && <p role="alert">{message}</p>}
    </section>
  )
}
