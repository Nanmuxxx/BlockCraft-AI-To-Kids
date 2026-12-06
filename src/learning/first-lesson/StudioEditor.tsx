import type { AppCommand, ProjectState } from '../../model/appSpec'
import { StudioBoard } from './StudioBoard'
import { StudioInspector } from './StudioInspector'
import { moved } from './studioModel'

type Props = {
  state: ProjectState
  selected: string
  select: (id: string) => void
  commit: (commands: AppCommand[]) => boolean
  tell: (text: string) => void
  message: string
}

export function StudioEditor({ state, selected, select, commit, tell, message }: Props) {
  const blocks = state.spec.blocks
  const ids = blocks.map((b) => b.id)
  const active = blocks.find((b) => b.id === selected)
  function step(id: string, by: number) {
    const i = ids.indexOf(id),
      other = ids[i + by]
    if (!other) return
    const group = (key: string) =>
      ids.filter(
        (k) =>
          k === key ||
          (state.blockPositions[key] &&
            state.blockPositions[k]?.x === state.blockPositions[key].x &&
            state.blockPositions[k]?.y === state.blockPositions[key].y),
      )
    const moving = group(id),
      neighbor = group(other)
    let order: string[]
    if (moving.includes(other)) order = moved(ids, id, by < 0 ? other : ids[i + 2])
    else {
      order = ids.filter((k) => !moving.includes(k))
      const anchor = by < 0 ? neighbor[0] : neighbor[neighbor.length - 1]
      order.splice(order.indexOf(anchor) + (by < 0 ? 0 : 1), 0, ...moving)
    }
    if (commit([{ type: 'reorderBlocks', blockIds: order }])) tell('同伴试用时会按这个顺序看到积木。')
  }
  return (
    <>
      <StudioBoard state={state} selected={selected} select={select} commit={commit} tell={tell} />
      {message && (
        <p className="studio-feedback" role="status">
          {message}
        </p>
      )}
      {active && (
        <section className={'studio-selected brick-' + active.type} aria-label="选中积木的工具">
          <div className="studio-controls">
            <b>{active.name}</b>
            <button disabled={ids[0] === active.id} onClick={() => step(active.id, -1)}>
              顺序提前
            </button>
            <button disabled={ids[ids.length - 1] === active.id} onClick={() => step(active.id, 1)}>
              顺序推后
            </button>
            <button
              onClick={() => {
                if (blocks.some((b) => b.type === 'filter' && b.targetBlockIds.includes(active.id))) {
                  tell('先把筛选接到别的积木，或移走筛选，再取下这一块。')
                  return
                }
                if (commit([{ type: 'removeBlock', blockId: active.id }])) select('')
              }}
            >
              取下积木
            </button>
          </div>
          <StudioInspector key={active.id} block={active} state={state} commit={commit} />
        </section>
      )}
    </>
  )
}
