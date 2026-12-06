import { exact, smallId } from './protocol.mjs'
const enc = new TextEncoder()
const hex = (bytes) => Array.from(new Uint8Array(bytes), (x) => x.toString(16).padStart(2, '0')).join('')
const macKey = (secret) =>
  crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
    'verify',
  ])
export async function codeHash(code) {
  return hex(await crypto.subtle.digest('SHA-256', enc.encode(code)))
}
// Public local-workbook namespace. Independent of codes, signing keys, and cookie expiry.
export function workbookScope(classId, groupId) {
  return codeHash(JSON.stringify(['lost-found-group-v1', classId, groupId]))
}
export async function findGroup(env, value) {
  if (
    !exact(value, ['code']) ||
    typeof value.code !== 'string' ||
    value.code.length < 12 ||
    value.code.length > 128
  )
    return null
  const id = JSON.parse(env.GROUP_HASHES || '{}')[await codeHash(value.code)]
  return typeof id === 'string' && smallId.test(id) ? id : null
}
export async function makeCookie(env, group) {
  const seconds = env.PUBLIC_CLASSROOM === '1' && group.startsWith('visitor-') ? 30 * 86400 : 10800
  const payload = [env.CLASS_ID, group, Date.now() + seconds * 1000, crypto.randomUUID()].join('.')
  const sig = hex(await crypto.subtle.sign('HMAC', await macKey(env.SESSION_SECRET), enc.encode(payload)))
  return '__Host-lesson=' + payload + '.' + sig + '; Max-Age=' + seconds + '; Path=/; HttpOnly; Secure; SameSite=Strict'
}
export async function readGroup(env, request) {
  const raw = (request.headers.get('Cookie') || '')
    .split(';')
    .map((x) => x.trim())
    .find((x) => x.startsWith('__Host-lesson='))
    ?.slice(14)
  const parts = raw?.split('.')
  if (!parts || parts.length !== 5) return null
  const [classId, groupId, expiry, , sig] = parts
  if (
    classId !== env.CLASS_ID ||
    !smallId.test(groupId) ||
    !/^\d{13}$/.test(expiry) ||
    Number(expiry) < Date.now() ||
    !/^[0-9a-f]{64}$/.test(sig)
  )
    return null
  const bytes = Uint8Array.from(sig.match(/../g), (x) => parseInt(x, 16))
  return (await crypto.subtle.verify(
    'HMAC',
    await macKey(env.SESSION_SECRET),
    bytes,
    enc.encode(parts.slice(0, 4).join('.')),
  ))
    ? groupId
    : null
}
