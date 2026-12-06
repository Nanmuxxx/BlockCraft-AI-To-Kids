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
  const customFields = state.spec.entities[0].fields.filter((f) => f.id.startsWith('field-'))
  const latestCustom = customFields[customFields.length - 1]
  return (
    <aside className="studio-coach">
      <MochiCat className="lf-coach-cat" />
      <div>
        <h3>问问 Mochi 老师</h3>
        <p>
          {scope
            ? '卡住了或想听个点子？我会看看你放了哪些积木，给你一个小建议。'
            : '用老师的小组码入场后，我就能看看你的搭法。'}
        </p>
        {latestCustom && (
          <p className="studio-local-tip">
            本机小提示：你已经把「{latestCustom.name}」放进招领台了。交给同伴填一件失物，看看答案会出现在哪里。
          </p>
        )}
        <button disabled={busy || !scope || !status?.available} onClick={() => void ask()}>
          {busy
            ? 'Mochi 正在看你的积木…'
            : answer?.status === 'degraded' || answer?.status === 'pending'
              ? '再问 Mochi 一次'
              : '请 Mochi 看看我的作品'}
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
                <p>我们先自己动手试一遍：把屏幕交给同伴，看看他第一步想点哪里。</p>
                <small>{errorLabels[answer.error]}</small>
              </>
            ) : answer.status === 'pending' ? (
              'Mochi 正在想建议，稍等一下…'
            ) : (
              '这条建议来自改动前，可以再问一次。'
            )}
            {answer.revision !== state.revision && <small>你刚刚改了积木，这条建议来自改动前。</small>}
          </div>
        )}
      </div>
    </aside>
  )
}
