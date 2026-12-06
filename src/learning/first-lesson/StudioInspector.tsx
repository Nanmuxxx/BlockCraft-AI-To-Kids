import { useState } from 'react'
import type { AppCommand, BlockSpec, FieldSpec, ProjectState } from '../../model/appSpec'
import { moved, studioEntity } from './studioModel'

export function StudioInspector({
  block,
  state,
  commit,
}: {
  block: BlockSpec
  state: ProjectState
  commit: (commands: AppCommand[]) => boolean
}) {
  const [label, setLabel] = useState(''),
    [type, setType] = useState<FieldSpec['type']>(block.type === 'filter' ? 'select' : 'text'),
    [options, setOptions] = useState('')
  const [error, setError] = useState('')
  const [showInList, setShowInList] = useState(true)
  const fields = state.spec.entities[0].fields
  const ordered = 'fieldIds' in block ? block.fieldIds : []
  function configure(fieldIds: string[]) {
    if (!fieldIds.length) {
      setError('留一项给同伴看，再试试。')
      return false
    }
    let command: AppCommand
    if (block.type === 'filter')
      command = { type: 'configureView', blockId: block.id, block: { ...block, fieldIds } }
    else if (block.type === 'form' || block.type === 'list')
      command = { type: 'configureBlockFields', blockId: block.id, fieldIds }
    else return false
    setError('')
    return commit([command])
  }
  function addField() {
    const name = label.trim()
    if (!name || fields.some((f) => f.name === name)) {
      setError('给新字段起一个不同的名字。')
      return
    }
    const choices = options
      .split(/[，,、\n]/)
      .map((x) => x.trim())
      .filter(Boolean)
    if (type === 'select' && (!choices.length || new Set(choices).size !== choices.length)) {
      setError('写下可选答案，用逗号隔开，每项只写一次。')
      return
    }
    const field: FieldSpec = {
      id: 'field-' + crypto.randomUUID(),
      name,
      required: false,
      ...(type === 'select' ? { type, options: choices } : { type }),
    }
    const fieldIds = [...ordered, field.id]
    const cmd: AppCommand =
      block.type === 'filter'
        ? { type: 'configureView', blockId: block.id, block: { ...block, fieldIds } }
        : { type: 'configureBlockFields', blockId: block.id, fieldIds }
    const commands: AppCommand[] = [{ type: 'addField', entityId: studioEntity, field }, cmd]
    if (block.type === 'form' && showInList) {
      for (const list of state.spec.blocks)
        if (list.type === 'list')
          commands.push({
            type: 'configureBlockFields',
            blockId: list.id,
            fieldIds: [...list.fieldIds, field.id],
          })
    }
    if (block.type === 'form' && type === 'select') {
      for (const filterBlock of state.spec.blocks)
        if (filterBlock.type === 'filter' && !filterBlock.fieldIds.includes(field.id))
          commands.push({
            type: 'configureView',
            blockId: filterBlock.id,
            block: { ...filterBlock, fieldIds: [...filterBlock.fieldIds, field.id] },
          })
    }
    if (commit(commands)) {
      setLabel('')
      setOptions('')
      setError('')
    }
  }
  return (
    <section className="studio-inspector" aria-label="积木设置">
      <h3>设置{block.name}</h3>
      {block.type === 'metric' ? (
        <p>它会数这份招领册里的物品。给筛选积木接上计数器，就能数出剩余候选。</p>
      ) : (
        <>
          {block.type === 'filter' && (
            <fieldset>
              <legend>把筛选结果送到</legend>
              {state.spec.blocks
                .filter((b) => b.type === 'list' || b.type === 'metric')
                .map((b) => (
                  <label key={b.id}>
                    <input
                      type="checkbox"
                      checked={block.targetBlockIds.includes(b.id)}
                      onChange={(e) => {
                        const targetBlockIds = e.target.checked
                          ? [...block.targetBlockIds, b.id]
                          : block.targetBlockIds.filter((id) => id !== b.id)
                        if (!targetBlockIds.length) {
                          setError('筛选结果至少要送到一块清单或计数器。')
                          return
                        }
                        setError('')
                        commit([
                          { type: 'configureView', blockId: block.id, block: { ...block, targetBlockIds } },
                        ])
                      }}
                    />
                    {b.name}
                  </label>
                ))}
            </fieldset>
          )}
          <fieldset>
            <legend>{block.type === 'form' ? '表单从上到下问什么？' : '显示哪些字段？'}</legend>
            {ordered.map((id, i) => {
              const f = fields.find((x) => x.id === id)!
              return (
                <div
                  className="studio-field"
                  key={id}
                  draggable
                  onDragStart={(e) => e.dataTransfer.setData('application/x-class-field', id)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    const from = e.dataTransfer.getData('application/x-class-field')
                    if (ordered.includes(from)) {
                      e.preventDefault()
                      e.stopPropagation()
                      const rect = e.currentTarget.getBoundingClientRect()
                      const after = e.clientY >= rect.top + rect.height / 2
                      configure(moved(ordered, from, after ? ordered[i + 1] : id))
                    }
                  }}
                >
                  <span>{f.name}</span>
                  <button
                    aria-label={'上移' + f.name}
                    disabled={!i}
                    onClick={() => configure(moved(ordered, id, ordered[i - 1]))}
                  >
                    ↑
                  </button>
                  <button
                    aria-label={'下移' + f.name}
                    disabled={i === ordered.length - 1}
                    onClick={() => configure(moved(ordered, id, ordered[i + 2]))}
                  >
                    ↓
                  </button>
                  <button
                    aria-label={'从积木移除' + f.name}
                    disabled={ordered.length === 1 || (block.type === 'form' && f.required)}
                    onClick={() => configure(ordered.filter((x) => x !== id))}
                  >
                    移出
                  </button>
                </div>
              )
            })}
            {fields
              .filter((f) => !ordered.includes(f.id) && (block.type !== 'filter' || f.type === 'select'))
              .map((f) => (
                <button key={f.id} onClick={() => configure([...ordered, f.id])}>
                  ＋ {f.name}
                </button>
              ))}
          </fieldset>
          <form
            aria-label="设计新字段"
            onSubmit={(e) => {
              e.preventDefault()
              addField()
            }}
          >
            <h4>{block.type === 'form' ? '你还想问拾到失物的同学什么？' : '设计一个新字段'}</h4>
            <label>
              字段名称
              <input
                maxLength={36}
                value={label}
                placeholder="例如：它有什么特别的记号？"
                onChange={(e) => setLabel(e.target.value)}
              />
            </label>
            {block.type === 'filter' ? (
              <p className="studio-field-hint">筛选题会做成选项，方便同伴直接点选。</p>
            ) : (
              <label>
                怎么回答
                <select
                  value={type}
                  onChange={(e) => setType(e.target.value as FieldSpec['type'])}
                >
                  <option value="text">写一句话</option>
                  <option value="select">从选项中选</option>
                  <option value="number">填数字</option>
                  <option value="boolean">是或否</option>
                  <option value="date">选日期</option>
                </select>
              </label>
            )}
            {(type === 'select' || block.type === 'filter') && (
              <label>
                可选答案
                <input
                  value={options}
                  maxLength={220}
                  onChange={(e) => setOptions(e.target.value)}
                  placeholder="例如：星星，叶子，小鱼"
                />
              </label>
            )}
            {block.type === 'form' && state.spec.blocks.some((b) => b.type === 'list') && (
              <label>
                <input
                  type="checkbox"
                  checked={showInList}
                  onChange={(e) => setShowInList(e.target.checked)}
                />
                也在物品清单显示这个答案
              </label>
            )}
            <button type="submit">添加到{block.name}</button>
          </form>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  )
}
