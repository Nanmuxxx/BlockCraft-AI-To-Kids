import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir, homedir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { parseArgs } from 'node:util'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const { values } = parseArgs({
  options: {
    public: { type: 'boolean', default: false },
    'live-kimi': { type: 'boolean', default: false },
    budget: { type: 'string', default: '5' },
    port: { type: 'string', default: '8791' },
    fault: { type: 'string', default: '' },
    assets: { type: 'string' },
    state: { type: 'string' },
    'account-limit': { type: 'string', default: '24' },
    'group-limit': { type: 'string', default: '2' },
  },
})
const port = Number(values.port)
if (
  !Number.isSafeInteger(port) ||
  port < 1024 ||
  port > 65535 ||
  !['', 'timeout', 'rate-limit', 'invalid-output', 'provider-error'].includes(values.fault)
)
  throw Error('Invalid port or fault')
for (const key of ['account-limit', 'group-limit']) {
  if (!/^(?:[1-9][0-9]?|100)$/.test(values[key])) throw Error('Expected a limit between 1 and 100')
}
const homeCache = join(homedir(), '.npm', '_npx')
const candidates = [
  join(root, 'worker', 'node_modules', 'wrangler'),
  join(root, 'node_modules', 'wrangler'),
  ...(existsSync(homeCache)
    ? readdirSync(homeCache).map((d) => join(homeCache, d, 'node_modules', 'wrangler'))
    : []),
]
const pkg = candidates.find(
  (d) =>
    existsSync(join(d, 'package.json')) &&
    JSON.parse(readFileSync(join(d, 'package.json'))).version === '4.169.0',
)
if (!pkg) throw Error('Install the Worker dev dependency with npm install --prefix worker')
const temp = mkdtempSync(join(tmpdir(), 'first-lesson-sim-'))
const groups = {}
for (let i = 1; i <= 12; i++) {
  const id = String(i).padStart(2, '0')
  groups[
    createHash('sha256')
      .update('DEMO-GROUP-' + id)
      .digest('hex')
  ] = 'group-' + id
}
const config = JSON.parse(readFileSync(join(root, 'wrangler.jsonc')))
delete config.env
config.name = 'blockcraft-lesson-local'
config.main = join(root, config.main)
const assets = resolve(values.assets || join(root, 'dist'))
if (existsSync(assets)) config.assets.directory = assets
else if (values.assets) throw Error('Requested assets directory does not exist')
else {
  config.assets.directory = join(temp, 'assets')
  mkdirSync(config.assets.directory)
}
const liveKimi = values['live-kimi']
if (liveKimi && !process.env.MOONSHOT_API_KEY) {
  throw Error('Pass MOONSHOT_API_KEY in the environment when using --live-kimi')
}
Object.assign(config.vars, {
  ...(values.public || liveKimi ? { PUBLIC_CLASSROOM: '1', AI_BUDGET_CNY: liveKimi ? values.budget : '100' } : {}),
  MODE: liveKimi ? 'live' : 'simulation',
  ACCOUNT_KIND: liveKimi ? 'live' : 'simulation',
  CLASS_ID: liveKimi ? 'local-live' : 'rehearsal',
  GROUP_HASHES: JSON.stringify(groups),
  SESSION_SECRET: randomBytes(36).toString('hex'),
  TEACHER_SECRET: liveKimi ? randomBytes(36).toString('hex') : 'classroom-simulation-operator',
  SIM_CALLS: values['account-limit'],
  GROUP_CALLS: values['group-limit'],
  SIM_FAULT: values.fault,
})
const cfg = join(temp, 'wrangler.json')
writeFileSync(cfg, JSON.stringify(config), { mode: 0o600 })
const secrets = join(temp, '.dev.vars')
if (liveKimi) writeFileSync(secrets, 'MOONSHOT_API_KEY=' + JSON.stringify(process.env.MOONSHOT_API_KEY) + '\n', { mode: 0o600 })
const cleanup = () => {
  for (const file of [secrets, cfg]) rmSync(file, { force: true })
}
const child = spawn(
  process.execPath,
  [
    join(pkg, 'bin', 'wrangler.js'),
    'dev',
    '--local',
    '--ip',
    '127.0.0.1',
    '--port',
    String(port),
    '--inspector-port',
    '0',
    '--config',
    cfg,
    '--persist-to',
    resolve(values.state || (liveKimi ? join(root, '.wrangler', 'state', 'local-live') : join(temp, 'state'))),
  ],
  { stdio: 'inherit', env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } },
)
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { cleanup(); child.kill(sig) })
child.on('exit', (code) => { cleanup(); process.exitCode = code ?? 1 })
