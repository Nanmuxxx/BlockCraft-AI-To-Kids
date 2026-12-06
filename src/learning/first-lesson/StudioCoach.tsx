import { useRef, useState } from 'react'
import { MochiCat } from '../../components/MochiCat'
import type { ProjectState } from '../../model/appSpec'
import { coachFetch, errorLabels, sourceLabels } from './coach'
import {
  fieldIds,
  lessonId,
  lessonVersion,
  type CoachRequest,
  type CoachResponse,
  type LessonStatus,
} from './contract'
import type { Notes } from './workbook'

export function StudioCoach({
  state,
  scope,
  status,
  mission,
  projectId,
}: {
  state: ProjectState
  projectId?: string
  mission: Notes['studioMission'] | 'campus'
  scope: string | null
  status: LessonStatus | null
}) {
  const [busy, setBusy] = useState(false),
    [answer, setAnswer] = useState<CoachResponse | null>(null)
  const lock = useRef(false),
    last = useRef<CoachRequest | null>(null)
  async function ask() {
    if (lock.current || !scope) return
    lock.current = true
    setBusy(true)
    try {
      const form = state.spec.blocks.find((b) => b.type === 'form')
      const used = new Set(state.spec.blocks.flatMap((b) => ('fieldIds' in b ? b.fieldIds : [])))
      const r: CoachRequest = {
        lessonId,
        lessonVersion,
        projectId: projectId ?? state.spec.id.slice(7),
        revision: state.revision,
        requestId: crypto.randomUUID(),
        kind: 'review',
        caseId: 'cup',
        stage: 'review',
        selectedFields: fieldIds.filter((f) => used.has(f)),
        design: {
          mission,
          clues: fieldIds.filter((k) =>
            state.spec.blocks.some(
              (b) =>
                b.type === 'filter' &&
                b.fieldIds.includes(k) &&
                b.targetBlockIds.some((id) =>
                  state.spec.blocks.some((t) => t.type === 'list' && t.id === id),
                ),
            ),
          ),
          blocks: [...new Set(state.spec.blocks.map((b) => b.type))].filter(
            (x): x is 'form' | 'list' | 'filter' | 'metric' =>
              ['form', 'list', 'filter', 'metric'].includes(x),
          ),
          customFields: Math.min(
            50,
            state.spec.entities[0].fields.filter((f) => f.id.startsWith('field-')).length,
          ),
          formSize: Math.min(50, form && 'fieldIds' in form ? form.fieldIds.length : 0),
        },
      }
      const lookup =
        !!last.current &&
        last.current.revision === state.revision &&
        (answer?.status === 'pending' || answer?.status === 'degraded')
      const request = lookup ? last.current! : r
      last.current = request
      setAnswer(await coachFetch(request, lookup, scope))
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  return (
    <aside className="studio-coach">
      <MochiCat className="lf-coach-cat" />
      <div>
        <h3>问 Mochi 怎么搭</h3>
        <p>
          {scope
            ? '想试哪一步？我会看你手上的积木，给你一个点子。'
            : '用老师的小组码入场，我就能看看你的搭法。'}
        </p>
        <button disabled={busy || !scope || !status?.available} onClick={() => void ask()}>
          {busy
            ? 'Mochi 正在看作品…'
            : answer?.status === 'degraded' || answer?.status === 'pending'
              ? '查询这次建议'
              : status?.mode === 'live'
                ? '请 Kimi 看我的作品'
                : '请模拟 Mochi 看作品'}
        </button>
        {answer && (
          <div
            role="status"
            data-source={'source' in answer ? answer.source : undefined}
            data-request-id={answer.requestId}
          >
            {answer.status === 'ready' ? (
              <>
                <strong>Mochi 老师</strong>
                <p>{answer.suggestion.reason}</p>
                <small>{sourceLabels[answer.source]}</small>
              </>
            ) : answer.status === 'degraded' ? (
              <>
                <p>我们可以先自己试一遍。把设备交给同伴，请他指出第一步想点哪里。</p>
                <small>{errorLabels[answer.error]}</small>
              </>
            ) : answer.status === 'pending' ? (
              '正在等待这次建议。'
            ) : (
              '这条建议对应上一个版本。'
            )}
            {answer.revision !== state.revision && <small>作品已改动，这条建议来自改动前。</small>}
          </div>
        )}
      </div>
    </aside>
  )
}
