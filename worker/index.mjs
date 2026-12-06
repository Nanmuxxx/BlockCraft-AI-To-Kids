import { DurableObject } from 'cloudflare:workers'
import { lessonId, lessonVersion } from '../src/learning/first-lesson/contract.ts'
import { Book, approvedGrant } from './ledger.mjs'
import { exact, failure, json, limitedJson, normalize, smallId, uuid } from './protocol.mjs'
import { isPublicClassroom } from './public-classroom.mjs'
import { findGroup, makeCookie, readGroup, workbookScope } from './session.mjs'

const teacherPaths = [
  '/api/teacher/ledger',
  '/api/teacher/provision',
  '/api/teacher/revoke',
  '/api/teacher/provider-status',
  '/api/teacher/correct-pre-dispatch',
]
const status = (mode, available) => json({ lessonId, lessonVersion, mode, available })
export class LessonAccount extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    this.book = new Book(ctx, env)
    if (isPublicClassroom(env)) this.book.initializePublicAccount()
    if (env.ACCOUNT_KIND === 'simulation' && env.MODE === 'simulation' && !this.book.configured()) {
      this.book.provision({
        receipt: '0'.repeat(64),
        priorCalls: 0,
        priorNano: 0,
        maxCalls: Number(env.SIM_CALLS),
        maxNano: 5e9,
      })
    }
  }
  async fetch(request) {
    const { pathname: path } = new URL(request.url)
    const { env, book } = this
    const cls = env.CLASS_ID
    book.gc()
    if (path === '/api/lesson/status' && request.method === 'GET') {
      return status(
        env.MODE,
        book.available && (isPublicClassroom(env) || !!env.GROUP_HASHES) && env.SESSION_SECRET?.length >= 32 && smallId.test(cls || ''),
      )
    }
    if (
      request.method === 'POST' &&
      !/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') || '')
    )
      return failure('invalid-request', 400)
    const getBody = async () => {
      try {
        return await limitedJson(request, 4096)
      } catch {
        return null
      }
    }
    if (teacherPaths.includes(path)) {
      if (
        !env.TEACHER_SECRET ||
        env.TEACHER_SECRET.length < 24 ||
        request.headers.get('Authorization') !== 'Bearer ' + env.TEACHER_SECRET
      )
        return failure('session-required', 401)
      if (path.endsWith('/provider-status') && request.method === 'GET') {
        if (env.MODE !== 'offline' || env.GRANT_KIND !== 'independent' || !env.MOONSHOT_API_KEY)
          return failure('unavailable', 503)
        try {
          let acceptsErrorRedirect = true
          try {
            new Request('https://api.moonshot.cn/v1/chat/completions', { method: 'POST', redirect: 'error' })
          } catch (error) {
            if (!(error instanceof TypeError)) throw error
            acceptsErrorRedirect = false
          }
          const res = await fetch('https://api.moonshot.cn/v1/models', {
            redirect: 'manual',
            signal: AbortSignal.timeout(12000),
            headers: { Authorization: 'Bearer ' + env.MOONSHOT_API_KEY },
          })
          const body = await limitedJson(res, 65536).catch(() => null)
          return json({
            acceptsErrorRedirect,
            upstreamStatus: res.status,
            kimiModelListed: Array.isArray(body?.data) && body.data.some((m) => m?.id === 'kimi-k3.1-pro'),
            errorType: res.ok ? null : 'model-list-unavailable',
          })
        } catch (error) {
          return json({
            upstreamStatus: null,
            transport: error?.name === 'TimeoutError' ? 'timeout' : 'unavailable',
          })
        }
      }
      if (path.endsWith('/ledger') && request.method === 'GET') return book.audit()
      const body = request.method === 'POST' ? await getBody() : null
      if (path.endsWith('/correct-pre-dispatch') && body) return book.correctPreDispatch(body)
      if (path.endsWith('/provision') && body && env.MODE === 'live') {
        const approved = approvedGrant(env, body)
        return approved
          ? this.ctx.storage.transactionSync(() => book.provision(approved))
          : failure('unavailable', 403)
      }
      if (
        path.endsWith('/revoke') &&
        exact(body, ['groupId']) &&
        typeof body.groupId === 'string' &&
        smallId.test(body.groupId)
      ) {
        book.sql.exec('INSERT OR IGNORE INTO revoked(classId,groupId) VALUES(?,?)', cls, body.groupId)
        return json({ ok: true })
      }
      return failure('invalid-request', 400)
    }
    if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32 || !smallId.test(cls || ''))
      return failure('unavailable', 503)
    if (path === '/api/class/session' && request.method === 'POST') {
      const group = await findGroup(env, await getBody())
      if (!group) return failure('session-required', 401)
      if (book.isRevoked(cls, group)) return failure('revoked', 403)
      return json({ ok: true, scope: await workbookScope(cls, group) }, 200, {
        'Set-Cookie': await makeCookie(env, group),
      })
    }
    const group = await readGroup(env, request)
    if (path === '/api/class/session' && request.method === 'GET' && isPublicClassroom(env)) {
      if (group && book.isRevoked(cls, group)) return failure('revoked',403)
      const visitor = group ?? 'visitor-' + crypto.randomUUID()
      return json({joined:true, publicClassroom:true, guest:visitor.startsWith('visitor-'), scope:await workbookScope(cls,visitor)}, 200,
        group ? {} : {'Set-Cookie':await makeCookie(env,visitor)})
    }
    if (path === '/api/class/session' && request.method === 'GET')
      return json(
        group && !book.isRevoked(cls, group)
          ? { joined: true, scope: await workbookScope(cls, group) }
          : { joined: false },
      )
    if (!group) return failure('session-required', 401)
    if (book.isRevoked(cls, group)) return failure('revoked', 403)
    // Another tab may have changed this origin's cookie between editing and dispatch.
    const expectedScope = request.headers.get('X-Lesson-Scope')
    if (expectedScope !== null && expectedScope !== (await workbookScope(cls, group)))
      return failure('session-required', 403)
    if (path === '/api/mochi/coach' && request.method === 'POST') {
      const r = normalize(await getBody())
      return r ? book.coach(cls, group, r) : failure('invalid-request', 400)
    }
    const id = path.slice('/api/mochi/requests/'.length)
    if (path.startsWith('/api/mochi/requests/') && request.method === 'GET' && uuid.test(id)) {
      const row = book.entry(cls, group, id)
      if (row) return book.replay(row)
    }
    return failure('invalid-request', 404)
  }
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    const { pathname, origin } = url
    const htmlNavigation =
      request.method === 'GET' &&
      (request.mode === 'navigate' || request.headers.get('Accept')?.includes('text/html'))
    if (
      htmlNavigation &&
      ['/', '/demo', '/app-renderer'].includes(pathname) &&
      (pathname !== '/' || url.searchParams.get('edition') !== 'learn')
    ) {
      const target = new URL('/?edition=learn', origin)
      const lesson = url.searchParams.get('lesson')
      if ([lessonId, 'pocket-money-v1'].includes(lesson)) target.searchParams.set('lesson', lesson)
      return Response.redirect(target.toString(), 302)
    }
    if (!pathname.startsWith('/api/')) return env.ASSETS.fetch(request)
    const known =
      ['/api/lesson/status', '/api/class/session', '/api/mochi/coach', ...teacherPaths].includes(pathname) ||
      (pathname.startsWith('/api/mochi/requests/') &&
        uuid.test(pathname.slice('/api/mochi/requests/'.length)))
    if (!known) return failure('invalid-request', 404)
    if (
      request.method === 'POST' &&
      request.headers.has('Origin') &&
      request.headers.get('Origin') !== origin
    )
      return failure('invalid-request', 403)
    // One fixed account per environment. No request data selects an object or a budget.
    const mode = env.MODE
    const accountKind = env.ACCOUNT_KIND
    const readyMode =
      (accountKind === 'live' || accountKind === 'simulation') && (mode === accountKind || mode === 'offline')
    if (!readyMode || !env.LESSON_ACCOUNT)
      return pathname === '/api/lesson/status' ? status('offline', false) : failure('unavailable', 503)
    let accountName = 'authorized-lesson-account'
    if (accountKind === 'simulation') {
      // A separately published load-test version must not consume a teacher's trial slots.
      accountName = 'simulation-only'
      if (env.SIMULATION_RUN) {
        if (!smallId.test(env.SIMULATION_RUN)) return failure('unavailable', 503)
        accountName += '/' + env.SIMULATION_RUN
      }
    }
    const account = env.LESSON_ACCOUNT.idFromName(accountName)
    try {
      return await env.LESSON_ACCOUNT.get(account).fetch(request)
    } catch {
      return failure('unavailable', 503)
    }
  },
}
