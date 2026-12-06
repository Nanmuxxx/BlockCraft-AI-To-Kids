import { useEffect, useRef, useState } from 'react'
import type { AppCommand, ProjectState } from '../../model/appSpec'
import { coachFetch, errorLabels, sourceLabels } from './coach'
import { fieldIds, lessonId, lessonVersion, type CoachRequest, type LessonStatus } from './contract'
import { moved, studioEntity } from './studioModel'

type Draft = { revision: number; form: string; title: string; commands: AppCommand[]; source: string }
export function StudioFormAssistant({
  state,
  target,
  scope,
  status,
  commit,
  mission,
}: {
  mission: 'cup' | 'unknown' | 'intake'
  state: ProjectState
  target: string
  scope: string | null
  status: LessonStatus | null
  commit: (cmd: AppCommand[]) => boolean
}) {
  const forms = state.spec.blocks.filter((b) => b.type === 'form')
  const [choice, choose] = useState('')
  const picked = forms.find((b) => b.id === choice) ?? forms.find((b) => b.id === target) ?? forms[0]
  const form = picked?.type === 'form' ? picked : undefined
  const fields = state.spec.entities[0].fields
  const [request, write] = useState(''),
    [draft, preview] = useState<Draft | null>(null)
  const [feedback, say] = useState(''),
    [busy, wait] = useState(false)
  const [undoAt, remember] = useState(-1)
  const pending = useRef<{ key: string; request: CoachRequest } | null>(null)
  const lock = useRef(false)
  const ticket = useRef(0)
  useEffect(
    () => () => {
      ticket.current++
    },
    [],
  )
  function edit(value: string) {
    write(value)
    preview(null)
    say('')
    ticket.current++
  }
  function propose() {
    if (!form) return
    const words = request.trim(),
      names = Array.from(words.matchAll(/[「“"]([^」”"]+)[」”"]/gu), (m) => m[1].trim())
    const mentioned = [...fields]
      .sort((a, b) => b.name.length - a.name.length)
      .find((f) => (names.length ? f.name === names[0] : words.includes(f.name)))
    const cmd = (ids: string[]): AppCommand => ({
      type: 'configureBlockFields',
      blockId: form.id,
      fieldIds: ids,
    })
    const show = (title: string, commands: AppCommand[]) => {
      say('')
      preview({ title, commands, revision: state.revision, form: form.id, source: '按你的指令在本机预览' })
    }
    preview(null)
    if (/改名|改成|改为|换成|改叫/.test(words)) {
      const name =
        names[1] ||
        words
          .split(/改名为|改成|改为|换成|改叫/)
          .pop()
          ?.trim()
      if (
        !mentioned ||
        !form.fieldIds.includes(mentioned.id) ||
        !name ||
        name === words ||
        name.length > 36 ||
        fields.some((f) => f.name === name)
      )
        return say('试试这样说：把「颜色」改成「是什么颜色？」。')
      show('把「' + mentioned.name + '」改成「' + name + '」。用到这个问题的其他积木也会一起更新。', [
        { type: 'updateField', entityId: studioEntity, fieldId: mentioned.id, field: { ...mentioned, name } },
      ])
    } else if (/加|添|新增/.test(words)) {
      const name =
        names[0] ||
        words.replace(/^.*?(?:加上|增加|新增|添加|加)(?:一(?:个|项|道))?(?:问题|字段)?[：: ]*/, '').trim()
      if (!name || name.length > 36) return say('把想加的问题写在「」里，比如“加一个问题「在哪里捡到？」”。')
      const existing = fields.find((f) => f.name === name)
      if (existing && form.fieldIds.includes(existing.id))
        return say('登记表已经有这个问题了。你也可以请我把它移到第一题。')
      const id = existing?.id ?? 'field-' + crypto.randomUUID()
      const commands: AppCommand[] = existing
        ? []
        : [{ type: 'addField', entityId: studioEntity, field: { id, name, type: 'text', required: false } }]
      show('在「' + form.name + '」最后加一道题：' + name, [...commands, cmd([...form.fieldIds, id])])
    } else if (mentioned && form.fieldIds.includes(mentioned.id) && /第一|最前|开头|最后|末尾/.test(words)) {
      const first = /第一|最前|开头/.test(words),
        ids = moved(form.fieldIds, mentioned.id, first ? form.fieldIds[0] : undefined)
      if (ids.every((id, i) => id === form.fieldIds[i])) return say('它已经在这个位置了。')
      show('把「' + mentioned.name + '」移到' + (first ? '第一题。' : '最后一题。'), [cmd(ids)])
    } else say('你可以让我加一道题、给题目改名，或把它移到第一题、最后一题。点下面的例子再改几个字。')
  }
  async function askKimi() {
    if (!scope || !status?.available || !form || lock.current) return
    const named = fields.find((f) => request.includes(f.name) && fieldIds.some((k) => k === f.id))
    const action = /优先|第一|开头|先问|先填|最前/.test(request)
      ? 'first'
      : /最后|末尾|后问/.test(request)
        ? 'last'
        : /加|添|补|多问/.test(request)
          ? 'add'
          : 'rename'
    const candidates = fieldIds.filter(
      (k) =>
        (action === 'add' ? !form.fieldIds.includes(k) : form.fieldIds.includes(k)) &&
        (action !== 'first' || k !== form.fieldIds[0]) &&
        (action !== 'last' || k !== form.fieldIds[form.fieldIds.length - 1]),
    )
    if (!candidates.length || (named && !candidates.some((k) => k === named.id)))
      return say('这个改法没有可用的预设题。你也可以写一个自己的问题，点「预览我的改法」。')
    const allowed = named ? candidates.filter((k) => k === named.id) : candidates
    const version = ++ticket.current
    lock.current = true
    wait(true)
    preview(null)
    say('')
    const meta = {
      lessonId,
      lessonVersion,
      revision: state.revision,
      projectId: state.spec.id.slice(7),
      requestId: crypto.randomUUID(),
    }
    const r: CoachRequest =
      action === 'rename'
        ? {
            ...meta,
            kind: 'rename',
            stage: 'revise',
            caseId: 'pouch',
            fieldId: allowed[0],
            observation: 'unclear-label',
            intent: 'ask-question',
          }
        : {
            ...meta,
            kind: 'review',
            stage: 'review',
            caseId: 'cup',
            selectedFields: fieldIds.filter((k) => form.fieldIds.includes(k)),
            design: {
              mission,
              clues: [],
              blocks: ['form'],
              formSize: Math.min(form.fieldIds.length, 50),
              customFields: Math.min(50, fields.filter((f) => f.id.startsWith('field-')).length),
              formEdit: { action, candidates: allowed },
            },
          }
    try {
      const key = JSON.stringify([scope, form.id, state.revision, action, allowed])
      const lookup = pending.current?.key === key
      const actual = lookup ? pending.current!.request : r
      pending.current = { key, request: actual }
      const result = await coachFetch(actual, lookup, scope)
      if (result.status === 'ready' || result.status === 'stale') pending.current = null
      if (version !== ticket.current) return
      if (result.status !== 'ready')
        return say(
          result.status === 'degraded'
            ? errorLabels[result.error] + '。你可以直接写下想用的新题目。'
            : '这次还没有可用的新题目。',
        )
      const suggestion = result.suggestion
      const base = { revision: state.revision, form: form.id, source: sourceLabels[result.source] }
      if (suggestion.kind === 'rename') {
        const f = fields.find((x) => x.id === suggestion.fieldId)!,
          name = suggestion.proposedLabel
        if (fields.some((x) => x.name === name))
          return say('这个问法在表里已经有啦。可以直接告诉我另一个名字。')
        preview({
          ...base,
          title: '把「' + f.name + '」改成「' + name + '」。' + suggestion.reason,
          commands: [{ type: 'updateField', entityId: studioEntity, fieldId: f.id, field: { ...f, name } }],
        })
      } else {
        const f = fields.find((x) => x.id === suggestion.questionId)!
        const ids =
          action === 'add'
            ? [...form.fieldIds, f.id]
            : moved(form.fieldIds, f.id, action === 'first' ? form.fieldIds[0] : undefined)
        const change =
          action === 'add'
            ? '加一道「' + f.name + '」'
            : '把「' + f.name + '」移到' + (action === 'first' ? '开头' : '最后')
        preview({
          ...base,
          title: change + '。' + suggestion.reason,
          commands: [{ type: 'configureBlockFields', blockId: form.id, fieldIds: ids }],
        })
      }
    } finally {
      lock.current = false
      wait(false)
    }
  }
  const first = fields.find((f) => f.id === form?.fieldIds[0])?.name ?? '物品名称'
  const second = fields.find((f) => f.id === form?.fieldIds[1])?.name ?? first
  return (
    <section className="studio-assistant" aria-label="请 Mochi 改表单">
      <h3>请 Mochi 改表单</h3>
      {!form ? (
        <p>先从积木盒拿一块「登记表」，再告诉我你想改哪道题。</p>
      ) : (
        <>
          {forms.length > 1 && (
            <label>
              要改哪张表
              <select
                value={form.id}
                onChange={(e) => {
                  choose(e.target.value)
                  edit('')
                }}
              >
                {forms.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            对 Mochi 说
            <input
              id="studio-ask-mochi"
              maxLength={120}
              value={request}
              onChange={(e) => edit(e.target.value)}
              placeholder="比如：把「颜色」移到第一题"
            />
          </label>
          <div className="studio-examples">
            {[
              '加一道题「有什么记号？」',
              '把「' + second + '」移到第一题',
              '把「' + first + '」改成「捡到了什么？」',
            ].map((x, i) => (
              <button key={x} onClick={() => edit(x)}>
                {['＋ 加一道题', '↕ 换个顺序', '✎ 换个问法'][i]}
              </button>
            ))}
          </div>
          <div className="studio-assistant-actions">
            <button className="lf-primary" disabled={!request.trim() || busy} onClick={propose}>
              预览我的改法
            </button>
            {scope && status?.available && (
              <button disabled={busy} onClick={() => void askKimi()}>
                {busy
                  ? '正在想新问法…'
                  : status.mode === 'live'
                    ? '让 Kimi 帮我出改法'
                    : '让模拟 Mochi 帮我出改法'}
              </button>
            )}
          </div>
          {scope && status?.available && (
            <small>想听老师的主意？试着写“帮我想想先问什么”，再请 Mochi 出改法。</small>
          )}
          {draft && (
            <div className="studio-proposal" role="status">
              <small>{draft.source}</small>
              <p>{draft.title}</p>
              {draft.revision !== state.revision || draft.form !== form.id ? (
                <p>表单刚刚变了，请重新预览。</p>
              ) : (
                <button
                  className="lf-primary"
                  onClick={() => {
                    if (commit(draft.commands)) {
                      preview(null)
                      remember(state.revision + 1)
                      say('改好了！点「让同伴试用」看看。')
                    }
                  }}
                >
                  应用到{form.name}
                </button>
              )}
              <button onClick={() => preview(null)}>取消</button>
            </div>
          )}
          {feedback && <p role="status">{feedback}</p>}
          {undoAt === state.revision && (
            <button
              onClick={() => {
                if (commit([{ type: 'undo' }])) {
                  remember(-1)
                  say('已恢复上一次的表单。')
                }
              }}
            >
              撤销 Mochi 的改动
            </button>
          )}
        </>
      )}
    </section>
  )
}
