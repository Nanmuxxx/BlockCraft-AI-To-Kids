import { useRef, useState, type PointerEvent as ReactPointer } from 'react'
import { ClipboardList, ListFilter, List, Hash } from 'lucide-react'
import type { AppCommand, ProjectState } from '../../model/appSpec'
import { newBrick, toolbox, type Brick } from './studioModel'

const icons = { form: ClipboardList, list: List, filter: ListFilter, metric: Hash }
type Point = { x: number; y: number }
type Grab = {
  brick: Brick
  id?: string
  ids: string[]
  pointer: number
  start: Point
  offset: Point
  width: number
  height: number
  locked: Drop | null
}
type Drop = { target: string; before: boolean }
type Props = {
  state: ProjectState
  selected: string
  select: (id: string) => void
  commit: (cmd: AppCommand[]) => boolean
  tell: (message: string) => void
}
const bounded = (value: number) => Math.max(0, Math.min(1, value))

// A joined stack shares one canvas origin. Its children follow the project's preview order.
// Both pieces of information travel with ordinary project exports and undo transactions.
function stacksFor(state: ProjectState) {
  const stacks = new Map<string, string[]>()
  for (const b of state.spec.blocks) {
    const p = state.blockPositions[b.id]
    const key = p ? p.x + '/' + p.y : b.id
    stacks.set(key, [...(stacks.get(key) ?? []), b.id])
  }
  return [...stacks.values()]
}
function Face({ kind, name }: { kind: Brick; name?: string }) {
  const Icon = icons[kind]
  return (
    <>
      <span className="studio-studs" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      <Icon size={19} aria-hidden="true" />
      <b>{name ?? toolbox[kind][0]}</b>
    </>
  )
}

export function StudioBoard({ state, selected, select, commit, tell }: Props) {
  const blocks = state.spec.blocks
  const ids = blocks.map((b) => b.id)
  const byId = new Map(blocks.map((b) => [b.id, b]))
  const groups = stacksFor(state)
  const groupOf = (id: string) => groups.find((g) => g.includes(id)) ?? [id]
  const board = useRef<HTMLDivElement>(null)
  const grab = useRef<Grab | null>(null)
  const suppress = useRef(false)
  const [held, setHeld] = useState('')
  const [partner, setPartner] = useState('')
  const [flight, setFlight] = useState<{ grab: Grab; point: Point; drop: Drop | null; landing?: Point } | null>(null)
  const locate = (i: number): Point => ({
    x: [0.08, 0.91, 0.48][i % 3],
    y: (Math.floor(i / 3) * 0.29 + (i % 3) * 0.22 + 0.1) % 0.94,
  })
  function add(kind: Brick, position?: Point, target?: Drop) {
    const { commands, id } = newBrick(kind, state, target?.target)
    const added = commands.flatMap((cmd) => (cmd.type === 'addBlock' ? [cmd] : []))
    for (const [i, cmd] of added.entries()) {
      cmd.position = cmd.block.id === id ? (position ?? locate(ids.length + i)) : locate(ids.length + i)
    }
    if (!target && kind === 'filter' && added.length === 1) {
      const order = commands.find((c) => c.type === 'reorderBlocks')
      const filter = added[0].block
      if (order && filter.type === 'filter') {
        const anchor = groupOf(filter.targetBlockIds[0])[0]
        order.blockIds = ids.slice()
        order.blockIds.splice(ids.indexOf(anchor), 0, id)
      }
    }
    if (target) {
      const sink = byId.get(target.target)
      if (sink?.type === 'filter' && (kind === 'list' || kind === 'metric'))
        commands.push({
          type: 'configureView',
          blockId: sink.id,
          block: { ...sink, targetBlockIds: [...sink.targetBlockIds, id] },
        })
      const order = commands.find((c) => c.type === 'reorderBlocks')?.blockIds ?? [
        ...ids,
        ...added.map((c) => c.block.id),
      ]
      const rest = order.filter((x) => x !== id)
      rest.splice(rest.indexOf(target.target) + (target.before ? 0 : 1), 0, id)
      commands.push({ type: 'reorderBlocks', blockIds: rest })
    }
    if (commit(commands)) {
      select(id)
      tell(
        target
          ? '拼好了！试用时会按积木上的号码出现。'
          : added.length > 1
            ? '筛选需要一张清单来显示结果，两块都放好了。'
            : '放好了。点积木可以设置它。',
      )
    }
  }
  function place(moving: string[], pos: Point, drop?: Drop | null) {
    let order = ids
    const commands: AppCommand[] = []
    if (drop) {
      order = ids.filter((id) => !moving.includes(id))
      order.splice(order.indexOf(drop.target) + (drop.before ? 0 : 1), 0, ...moving)
      const a = byId.get(moving[0]),
        b = byId.get(drop.target)
      const filter = a?.type === 'filter' ? a : b?.type === 'filter' ? b : null
      const output = a?.type === 'filter' ? b : a
      if (
        filter &&
        output &&
        ['list', 'metric'].includes(output.type) &&
        !filter.targetBlockIds.includes(output.id)
      )
        commands.push({
          type: 'configureView',
          blockId: filter.id,
          block: { ...filter, targetBlockIds: [...filter.targetBlockIds, output.id] },
        })
    }
    commands.push({
      type: 'reorderBlocks',
      blockIds: order,
      positions: Object.fromEntries(moving.map((id) => [id, pos])),
    })
    if (commit(commands)) tell(drop ? '咔哒，接好了。看一看号码，再去试用。' : '已移动。')
  }
  function detach(id: string) {
    const group = groupOf(id)
    if (group.length < 2) return
    const old = state.blockPositions[id]
    const pos = { x: old.x > 0.55 ? old.x - 0.44 : old.x + 0.44, y: bounded(old.y + 0.18) }
    // Put the detached piece immediately after the remaining stack in preview.
    const rest = ids.filter((k) => k !== id)
    const end = Math.max(...group.filter((k) => k !== id).map((k) => rest.indexOf(k)))
    rest.splice(end + 1, 0, id)
    if (commit([{ type: 'reorderBlocks', blockIds: rest, positions: { [id]: pos } }]))
      tell('拆开了。把它接到另一块的上沿或下沿，就能换个出场顺序。')
  }
  function begin(e: ReactPointer<HTMLButtonElement>, kind: Brick, id?: string) {
    if (e.button !== 0 || grab.current) return
    suppress.current = false
    const rect = e.currentTarget.getBoundingClientRect()
    grab.current = {
      brick: kind,
      id,
      ids: id ? groupOf(id) : [],
      pointer: e.pointerId,
      start: { x: e.clientX, y: e.clientY },
      offset: { x: e.clientX - rect.left, y: e.clientY - rect.top },
      width: rect.width,
      height: rect.height,
      locked: null,
    }
    setHeld(id ?? kind)
    if (id) select(id)
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  function targetAt(g: Grab, x: number, y: number): Drop | null {
    if (!board.current) return null
    const area = board.current.getBoundingClientRect()
    if (x < area.left - 18 || x > area.right + 18 || y < area.top - 20 || y > area.bottom + 20)
      return (g.locked = null)
    const left = x - g.offset.x
    const top = y - g.offset.y - (g.id ? g.ids.indexOf(g.id) * g.height : 0)
    const bottom = top + Math.max(1, g.ids.length) * g.height
    let best = Infinity
    let winner: Drop | null = null
    for (const tile of board.current.querySelectorAll<HTMLElement>('[data-studio-block]')) {
      const target = tile.dataset.studioBlock!
      if (g.ids.includes(target)) continue
      const r = tile.getBoundingClientRect()
      const dx = Math.abs(left + g.width / 2 - (r.left + r.width / 2))
      const inside = x >= r.left && x <= r.right && y >= r.top && y <= r.bottom
      for (const before of [true, false]) {
        const sticky = g.locked?.target === target && g.locked.before === before
        const gap = Math.abs(before ? bottom - r.top : top - r.bottom)
        const direct = inside && before === (y < r.top + r.height / 2)
        if (!direct && (dx > g.width * (sticky ? 0.85 : 0.7) || gap > (sticky ? 50 : 36))) continue
        const score = (direct ? -15 + Math.abs(y - (before ? r.top : r.bottom)) * 0.25 : gap) +
          dx * 0.17 - (sticky ? 7 : 0)
        if (score < best) {
          best = score
          winner = { target, before }
        }
      }
    }
    g.locked = winner
    return winner
  }
  function drag(e: ReactPointer<HTMLButtonElement>) {
    const g = grab.current
    if (
      !g ||
      g.pointer !== e.pointerId ||
      (!suppress.current && Math.hypot(e.clientX - g.start.x, e.clientY - g.start.y) < 4)
    )
      return
    suppress.current = true
    if (e.clientY < 55 && e.clientY < g.start.y) window.scrollBy(0, -18)
    if (e.clientY > innerHeight - 55 && e.clientY > g.start.y) window.scrollBy(0, 18)
    const drop = targetAt(g, e.clientX, e.clientY)
    const tile = drop && board.current?.querySelector<HTMLElement>('[data-studio-block="'+CSS.escape(drop.target)+'"]')
    const rect = tile ? tile.getBoundingClientRect() : undefined
    const landing = rect && drop ? { x: rect.left, y: drop.before ? rect.top - Math.max(1,g.ids.length)*g.height : rect.bottom } : undefined
    setFlight({ grab: g, point: { x: e.clientX, y: e.clientY }, drop, landing })
  }
  function finish(e: ReactPointer<HTMLButtonElement>, cancel = false) {
    const g = grab.current
    if (!g || g.pointer !== e.pointerId) return
    grab.current = null
    setHeld('')
    setFlight(null)
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
    if (cancel || !suppress.current || !board.current) return
    const r = board.current.getBoundingClientRect()
    const drop = targetAt(g, e.clientX, e.clientY)
    if (!drop && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) return
    const pos = drop
      ? (state.blockPositions[drop.target] ?? { x: 0, y: 0 })
      : {
          x: bounded((e.clientX - r.left - g.offset.x - 8) / Math.max(1, r.width - g.width - 16)),
          y: bounded(
            (e.clientY - r.top - g.offset.y - 8 - (g.id ? g.ids.indexOf(g.id) * g.height : 0)) /
              Math.max(1, r.height - Math.max(1, g.ids.length) * g.height - 16),
          ),
        }
    if (g.id) place(g.ids, pos, drop)
    else add(g.brick, pos, drop ?? undefined)
  }
  function handlers(kind: Brick, click: () => void, id?: string) {
    return {
      onPointerDown: (e: ReactPointer<HTMLButtonElement>) => begin(e, kind, id),
      onPointerMove: drag,
      onPointerUp: (e: ReactPointer<HTMLButtonElement>) => finish(e),
      onPointerCancel: (e: ReactPointer<HTMLButtonElement>) => finish(e, true),
      onClick: () => {
        if (!suppress.current) click()
        suppress.current = false
      },
    }
  }
  return (
    <div className="studio-grid">
      <section className="studio-palette">
        <h3>积木盒</h3>
        <p>点一下放上板，或直接拖到拼搭板。</p>
        {(Object.keys(toolbox) as Brick[]).map((k) => (
          <div className="studio-supply" key={k}>
            <button
              className={'studio-brick brick-' + k}
              data-held={held === k}
              aria-label={'添加' + toolbox[k][0]}
              {...handlers(k, () => add(k))}
            >
              <Face kind={k} />
            </button>
            <small>{toolbox[k][1]}</small>
          </div>
        ))}
      </section>
      <section>
        <h3>我的拼搭板</h3>
        <p>靠近另一块，橙色接缝会告诉你松手后拼在哪里。</p>
        <div
          data-snapping={!!flight?.drop}
          ref={board}
          className="studio-board"
          aria-label="积木画布"
          style={{
            height: Math.max(
              ids.length ? 300 : 244,
              Math.ceil(groups.length / 2) * 110 + 100,
              Math.max(0, ...groups.map((g) => g.length)) * 56 + 100,
            ),
          }}
        >
          {!ids.length && <span className="studio-empty">把第一块积木放在这里</span>}
          {groups.map((group, gi) => {
            const pos = state.blockPositions[group[0]] ?? locate(gi)
            return (
              <div
                key={group[0]}
                className="studio-stack"
                style={{
                  left: 'calc(8px + (100% - var(--tile-w) - 16px) * ' + pos.x + ')',
                  top: 'calc(8px + (100% - ' + group.length + ' * var(--tile-h) - 16px) * ' + pos.y + ')',
                }}
              >
                {group.map((id) => {
                  const b = byId.get(id)!,
                    k = b.type as Brick
                  return (
                    <button
                      key={id}
                      data-studio-block={id}
                      data-held={held === id}
                      data-moving={flight?.grab.ids.includes(id)}
                      data-seam={
                        flight?.drop?.target === id ? (flight.drop.before ? 'top' : 'bottom') : undefined
                      }
                      className={'studio-brick studio-tile brick-' + k}
                      aria-pressed={selected === id}
                      aria-label={ids.indexOf(id) + 1 + ' ' + b.name}
                      {...handlers(k, () => select(id), id)}
                    >
                      <Face kind={k} name={b.name} />
                      <small className="studio-number">{ids.indexOf(id) + 1}</small>
                    </button>
                  )
                })}
              </div>
            )
          })}
        </div>
        {flight && (
          <div
            className="studio-flight"
            aria-hidden="true"
            style={{
              left: flight.landing?.x ?? flight.point.x - flight.grab.offset.x,
              top:
                flight.landing?.y ?? flight.point.y -
                flight.grab.offset.y -
                (flight.grab.id ? flight.grab.ids.indexOf(flight.grab.id) * flight.grab.height : 0),
            }}
          >
            {flight.drop && <small className="studio-snap-label">松手接到{byId.get(flight.drop.target)?.name}{flight.drop.before?'前面':'后面'}</small>}
            {(flight.grab.ids.length ? flight.grab.ids : ['']).map((id) => {
              const k = (byId.get(id)?.type ?? flight.grab.brick) as Brick
              return (
                <span
                  key={id}
                  className={'studio-brick brick-' + k}
                  style={{ width: flight.grab.width, height: flight.grab.height }}
                >
                  <Face kind={k} name={byId.get(id)?.name} />
                  {id && <small className="studio-number">{ids.indexOf(id) + 1}</small>}
                </span>
              )
            })}
          </div>
        )}
        {ids.length > 0 && (
          <div className="studio-reading"><b>试用顺序</b><ol>{blocks.map((b,i) =>
            <li key={b.id} className={'brick-' + b.type}><span>{i+1}</span>{b.name}</li>)}</ol></div>
        )}
        {blocks
          .filter((b) => b.type === 'filter')
          .map((f) => (
            <p className="studio-wire" key={f.id}>
              <b>{f.name}</b> → {f.targetBlockIds.map((id) => byId.get(id)?.name).join('、')}
            </p>
          ))}
        {selected && ids.some((id) => !groupOf(selected).includes(id)) && (
          <details className="studio-join">
            <summary>用按钮拼接</summary>
            <label>
              接到哪一块
              <select value={partner} onChange={(e) => setPartner(e.target.value)}>
                <option value="">选一块积木</option>
                {blocks
                  .filter((b) => !groupOf(selected).includes(b.id))
                  .map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
              </select>
            </label>
            {[true, false].map((before) => (
              <button
                key={String(before)}
                disabled={!byId.has(partner) || groupOf(selected).includes(partner)}
                onClick={() =>
                  place(groupOf(selected), state.blockPositions[partner] ?? { x: 0, y: 0 }, {
                    target: partner,
                    before,
                  })
                }
              >
                {before ? '接在前面' : '接在后面'}
              </button>
            ))}
          </details>
        )}
        {selected && groupOf(selected).length > 1 && (
          <button onClick={() => detach(selected)}>拆下这块，保留设置</button>
        )}
      </section>
    </div>
  )
}
