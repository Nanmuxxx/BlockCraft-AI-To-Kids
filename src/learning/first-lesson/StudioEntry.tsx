import { useEffect, useRef, type ReactNode } from 'react'
import { ArrowDown } from 'lucide-react'
import { CupCounter } from './CupCounter'
import { MochiCat } from '../../components/MochiCat'
import type { Notes } from './workbook'

const tasks = {
  cup: [
    '分清两只水杯',
    '小满丢了一个蓝色猫咪杯。桌上竟然有两只！她记得杯盖按一下会弹开。你想用哪条线索帮她找？',
  ],
  intake: ['接待新失主', '小禾捡到一架纸飞机。做一个登记台，请她记下飞机的模样，再让同伴从清单里找到它。'],
  unknown: [
    '线索不够怎么办',
    '小满只记得杯子是蓝色的，还有猫贴纸。做一个招领台，留下所有可能的杯子，等她带来新线索。',
  ],
} as const

export function StudioEntry({
  mission,
  chooseMission,
  entry,
  hasWork,
}: {
  mission: Notes['studioMission']
  chooseMission: (value: Notes['studioMission']) => void
  entry: ReactNode
  hasWork: boolean
}) {
  const scene = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const host = scene.current
    if (!host) return
    let detached = false
    let dispose: (() => void) | undefined
    const path = '/assets/moments/moments.js'
    void import(/* @vite-ignore */ path)
      .then(async ({ mountAll }) => {
        if (detached) return
        await mountAll(host.parentElement)
        const api = (host as HTMLDivElement & { __moment?: { destroy?: () => void } }).__moment
        dispose = () => api?.destroy?.()
        if (detached) dispose()
      })
      .catch(() => {
        /* The illustrated case works without pointer lighting. */
      })
    return () => {
      detached = true
      dispose?.()
    }
  }, [])
  return (
    <section className="studio-entry hero" data-enter aria-labelledby="studio-title">
      <div className="wrap">
        <div className="studio-entry-grid hero-text">
          <div className="studio-intro">
            <p className="lf-kicker">儿童 AI 体验课 · 120 分钟</p>
            <h1 id="studio-title">
              搭一座自己的
              <br />
              招领台
            </h1>
            <div className="studio-missions" role="group" aria-label="选择招领任务">
              {(Object.keys(tasks) as Notes['studioMission'][]).map((key) => (
                <button key={key} aria-pressed={key === mission} onClick={() => chooseMission(key)}>
                  {tasks[key][0]}
                </button>
              ))}
            </div>
            <p className="studio-story" aria-live="polite">
              {tasks[mission][1]}
            </p>
            <a className="lf-primary" href="#studio-work">
              {hasWork ? '继续搭建' : '开始搭建'}
              <ArrowDown size={18} aria-hidden="true" />
            </a>
          </div>
          <div className="studio-evidence">
            <div
              className="studio-scene"
              ref={scene}
              data-moment="cursor-spotlight"
              data-moment-opts='{"radius":330}'
            >
              <div className="studio-display" data-mission={mission}>
                {mission === 'intake' ? (
                  <div className="studio-plane" role="img" aria-label="小禾捡到的纸飞机">
                    <svg viewBox="0 0 100 64" aria-hidden="true" shapeRendering="crispEdges">
                      <path fill="#674b39" d="M3 31 93 3h5v6L57 61h-6l-9-13-12 10h-5V41L3 35z" />
                      <path fill="#fff5db" d="M9 32 90 8 32 39z" />
                      <path fill="#b7cde3" d="m31 42 54-30-43 30-12 11z" />
                      <path fill="#f9d7ae" d="m45 43 45-31-36 45z" />
                    </svg>
                  </div>
                ) : (
                  <CupCounter tagged />
                )}
                <MochiCat className="studio-host" />
              </div>
            </div>
            {entry}
          </div>
        </div>
      </div>
    </section>
  )
}
