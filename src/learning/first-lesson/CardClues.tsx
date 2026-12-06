import { useState } from 'react'
import type { AppRuntime } from '../../model/appRuntime'
import type { EntityRecord, FieldSpec } from '../../model/appSpec'
import { fieldIds, type CaseId, type FieldId } from './contract'
import { cards, incompleteRecords, missingClues, type Clues } from './clues'
import { items } from './data'
import type { Notes } from './workbook'
import type { BlindCheck } from './clues'

export function describeClues(clues: Clues, fields: FieldSpec[]): string {
  return (
    fieldIds
      .filter((key) => clues[key])
      .map((key) => (fields.find((f) => f.id === key)?.name || key) + '：' + clues[key])
      .join('、') || '无'
  )
}

function Supplement({
  runtime,
  row,
  missing,
  onSave,
}: {
  runtime: AppRuntime
  row: EntityRecord
  missing: FieldSpec[]
  onSave: () => void
}) {
  const [draft, setDraft] = useState<Record<string, string>>({}),
    [error, setError] = useState('')
  const card = items.find((i) => i.id === row.id)
  return (
    <form
      className="lf-supplement"
      onSubmit={(e) => {
        e.preventDefault()
        const record = runtime.getSnapshot().records.lostItems.find((r) => r.id === row.id)
        if (!record || !card) return
        const values = { ...record.values }
        for (const f of missing) {
          if (values[f.id] !== undefined && values[f.id] !== '') continue
          if (draft[f.id] !== card.values[f.id as FieldId]) {
            setError('请再对照物品卡，选出卡上实际写的特征。')
            return
          }
          values[f.id] = draft[f.id]
        }
        const result = runtime.updateRecords({
          type: 'update',
          entityId: 'lostItems',
          recordId: record.id,
          values,
        })
        if (result.ok) onSave()
        else setError(result.error.message)
      }}
    >
      <strong>
        {row.id} 号{String(row.values.name)} · 待补录
      </strong>
      {card ? (
        <>
          <p>原物品卡写着「{missing.map((f) => card.values[f.id as FieldId]).join('、')}」。请对照后填写。</p>
          <div className="lf-filters">
            {missing.map(
              (f) =>
                f.type === 'select' && (
                  <label key={f.id}>
                    {row.id} 号 · {f.name}
                    <select
                      required
                      value={draft[f.id] || ''}
                      onChange={(e) => setDraft({ ...draft, [f.id]: e.target.value })}
                    >
                      <option value="">尚未登记</option>
                      {f.options.map((v) => (
                        <option key={v}>{v}</option>
                      ))}
                    </select>
                  </label>
                ),
            )}
          </div>
          <button>保存 {row.id} 号补录</button>
        </>
      ) : (
        <p>本课没有这件物品的原卡，请暂时保留空白。</p>
      )}
      {error && <p role="alert">{error}</p>}
    </form>
  )
}

export function CardClues({
  runtime,
  cardId,
  allowed,
  applied,
  onRepair,
  onSave,
  revealSkipped = true,
}: {
  runtime: AppRuntime
  cardId: CaseId
  allowed: FieldId[]
  applied: Clues
  onRepair?: (selected: FieldId[]) => void
  onSave: () => void
  revealSkipped?: boolean
}) {
  const [draft, setDraft] = useState<FieldId[] | null>(null)
  const state = runtime.getSnapshot(),
    fields = state.spec.entities[0].fields
  const missing = missingClues(cardId, allowed),
    card = cards[cardId],
    selected = draft ?? allowed
  const skipped: Clues = Object.fromEntries(
    allowed.filter((k) => card.clues[k] && applied[k] !== card.clues[k]).map((k) => [k, card.clues[k]]),
  )
  const incomplete = incompleteRecords(state, applied)
  const gapRows = state.records.lostItems
    .map((row) => ({
      row,
      missing: fields.filter(
        (f) => allowed.includes(f.id as FieldId) && (row.values[f.id] === undefined || row.values[f.id] === ''),
      ),
    }))
    .filter((r) => r.missing.length)
  return (
    <aside className="lf-clue-detail" aria-label={card.name + '线索核对'}>
      <strong>{card.name} · 线索核对</strong>
      <p>实际采用：{describeClues(applied, fields)}</p>
      {Object.keys(skipped).length > 0 && (
        <p>
          {revealSkipped
            ? `本卡尚未采用：${describeClues(skipped, fields)}。可在筛选区试一试。`
            : '报失卡里还有没试过的线索。试着在上面的筛选框里选一选，看看清单会怎么变。'}
        </p>
      )}
      {Object.keys(missing).length > 0 && (
        <p className="lf-missing">
          未登记的线索：{describeClues(missing, fields)}。目前只能按已经采用的条件缩小范围。
        </p>
      )}
      {cardId === 'unknown' && <p>失主记不清杯盖，打开方式留空。</p>}
      {!!incomplete.length && (
        <p>另有 {incomplete.map((row) => row.id).join('、')} 号记录缺值，暂不能确认是否相符。</p>
      )}
      {onRepair && (
        <>
          <details>
            <summary>调整登记字段，复测本卡</summary>
            <fieldset className="lf-choices">
              <legend>选出这次想核对的线索</legend>
              {fieldIds.map((k) => (
                <label key={k}>
                  <input
                    type="checkbox"
                    checked={selected.includes(k)}
                    onChange={() =>
                      setDraft(selected.includes(k) ? selected.filter((x) => x !== k) : [...selected, k])
                    }
                  />
                  {fields.find((f) => f.id === k)?.name}
                </label>
              ))}
            </fieldset>
            <button
              disabled={!selected.length || !draft || selected.every((k) => allowed.includes(k))}
              onClick={() => {
                onRepair(selected)
                setDraft(null)
              }}
            >
              保存字段并复测本卡
            </button>
          </details>
          {!!gapRows.length && (
            <div className="lf-record-gaps">
              <h3>补登记已有物品</h3>
              <p>新增字段后，空白仍表示未知。可对照原卡逐件补录，再重新核对。</p>
              {gapRows.map(({ row, missing }) => (
                <Supplement
                  key={row.id + missing.map((f) => f.id).join('-')}
                  runtime={runtime}
                  row={row}
                  missing={missing}
                  onSave={onSave}
                />
              ))}
            </div>
          )}
        </>
      )}
    </aside>
  )
}

function CheckDetails({ check, fields }: { check: BlindCheck; fields: FieldSpec[] }) {
  return (
    <>
      <p>
        预测：{check.prediction}。实际采用：{describeClues(check.applied, fields)}。未登记：
        {describeClues(check.missing, fields)}。
      </p>
      <p>
        匹配候选：{check.candidateIds.join('、') || '0 件'}。
        {check.incomplete.length > 0 && '另待补齐：' + check.incomplete.map((r) => r.id).join('、') + '。'}
      </p>
    </>
  )
}
export function RecordedChecks({ notes, fields }: { notes: Notes; fields: FieldSpec[] }) {
  return (
    <>
      {Object.values(notes.blindChecks).map((check) => {
        const previous = notes.previousBlindChecks[check.cardId]
        return (
          <section
            className="lf-check-receipt"
            key={check.cardId}
            aria-label={cards[check.cardId].name + '核对记录'}
          >
            <strong>
              {cards[check.cardId].name}核对记录 · r{check.revision}
            </strong>
            {previous && (
              <p>
                上次 r{previous.revision}：{previous.candidateIds.join('、') || '0 件'} → 本次 r{check.revision}：
                {check.candidateIds.join('、') || '0 件'}
              </p>
            )}
            <CheckDetails check={check} fields={fields} />
            {previous && (
              <details>
                <summary>查看上次核对的线索</summary>
                <CheckDetails check={previous} fields={fields} />
              </details>
            )}
          </section>
        )
      })}
    </>
  )
}
