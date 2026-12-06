import { useCallback, useEffect, useRef, useState } from 'react'
import { archiveKey } from './contract'
import { storageKey } from './workbook'

type Choice = { scope: string | null; epoch: string; localOnly: boolean }
export type LessonSession = Choice & { publicClassroom?: boolean; aiScope?: string; joined: boolean; verified: boolean; external?: boolean }
const choiceKey = archiveKey('selected-workspace')
const scopePattern = /^[a-f0-9]{64}$/
const local: Choice = { scope: null, epoch: 'legacy', localOnly: false }
function saved(): Choice {
  const raw = localStorage.getItem(choiceKey)
  if (!raw) return local
  const v = JSON.parse(raw)
  if (
    !v ||
    (v.scope !== null && (typeof v.scope !== 'string' || !scopePattern.test(v.scope))) ||
    typeof v.epoch !== 'string' ||
    typeof v.localOnly !== 'boolean'
  )
    throw Error('本机小组索引无效。')
  return v
}
export const ownsChoice = (c: Choice) => saved().epoch === c.epoch
function choose(scope: string | null, localOnly = false): Choice {
  const prior = saved()
  if (prior.scope === scope && prior.localOnly === localOnly) return prior
  const next = { scope, localOnly, epoch: crypto.randomUUID() }
  localStorage.setItem(choiceKey, JSON.stringify(next))
  return next
}
async function serialize<T>(fn: () => Promise<T>): Promise<T> {
  return navigator.locks ? navigator.locks.request(archiveKey('class-session-change'), fn) : fn()
}
export function useLessonSession() {
  const [session, setSession] = useState<LessonSession | null>(null)
  const [issue, setIssue] = useState('')
  const mounted = useRef(true)
  useEffect(() => {
    let alive = true
    mounted.current = true
    async function verify() {
      await serialize(async () => {
        if (!alive) return
        const prior = saved()
        try {
          const r = await fetch('/api/class/session', {
            credentials: 'same-origin',
            cache: 'no-store',
            signal: AbortSignal.timeout(4000),
          })
          const reply = r.ok ? await r.json() : [401, 403].includes(r.status) ? { joined: false } : null
          if (!alive || !ownsChoice(prior)) return
          if (
            reply?.joined === true &&
            typeof reply.scope === 'string' &&
            scopePattern.test(reply.scope) &&
            (reply.publicClassroom === true || !prior.localOnly)
          ) {
            setSession({
              ...choose(reply.guest === true ? null : reply.scope),
              aiScope: reply.scope, publicClassroom: reply.publicClassroom === true,
              joined: true, verified: true,
            })
          } else if (reply?.joined === false) {
            // A confirmed expired/revoked cookie must not reveal the previous group's saved work.
            setSession({ ...choose(null, prior.localOnly), joined: false, verified: true })
          } else {
            setSession({ ...prior, joined: false, verified: prior.localOnly })
          }
        } catch {
          if (alive && ownsChoice(prior)) setSession({ ...prior, joined: false, verified: false })
        }
      })
    }
    const changed = (e: StorageEvent) => {
      if (e.key !== choiceKey && e.key !== null) return
      // Never show another group's notes just because a different tab changed its cookie.
      if (alive) setSession({ ...saved(), joined: false, verified: false, external: true })
    }
    window.addEventListener('storage', changed)
    void verify().catch(() => {
      if (alive) setIssue('无法读取本机小组索引。')
    })
    return () => {
      alive = false
      mounted.current = false
      window.removeEventListener('storage', changed)
    }
  }, [])
  const join = useCallback(async (code: string) => {
    const expected = saved()
    await serialize(async () => {
      if (!mounted.current || !ownsChoice(expected)) throw Error('未能确认当前作品，请刷新后重试。')
      const r = await fetch('/api/class/session', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
        signal: AbortSignal.timeout(10000),
      })
      if (!r.ok) throw Error('入场失败，请核对老师提供的组码。')
      const reply = await r.json()
      if (reply?.ok !== true || typeof reply.scope !== 'string' || !scopePattern.test(reply.scope))
        throw Error('未能确认小组身份，请重新入场。')
      if (mounted.current && ownsChoice(expected))
        setSession({ ...choose(reply.scope), joined: true, verified: true })
    })
  }, [])
  const openLocal = useCallback(async () => {
    const expected = saved()
    await serialize(async () => {
      if (mounted.current && ownsChoice(expected))
        setSession({ ...choose(null, true), joined: false, verified: true })
    })
  }, [])
  return { session, issue, join, openLocal, hasLocal: () => !!localStorage.getItem(storageKey(null, 'active')) }
}
export type SessionControls = ReturnType<typeof useLessonSession>
