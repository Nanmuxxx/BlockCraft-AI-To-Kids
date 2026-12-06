import { createProjectJson, serializeProjectJson, parseProjectJsonText } from '../integrations/project-json/format'
import { assertNoPackageSecrets } from '../integrations/project-package/security'
import type { AppRuntime } from '../model/appRuntime'
export const PROJECT_KEY = 'blockcraft-learn:project:v1'
export const PROGRESS_KEY = 'blockcraft-learn:progress:v1'

/** Only the most recent snapshot may publish. A slow older artifact validation
 * must never overwrite edits or a newly imported project. */
export function createLatestSaver(onState: (state: 'pending' | 'saved' | 'error') => void, storage: Pick<Storage, 'setItem'> = localStorage) {
  let ticket = 0, dirty = false
  return {
    async save(runtime: AppRuntime) {
      const own = ++ticket
      dirty = true; onState('pending')
      try {
        const document = await createProjectJson(runtime.customProject.getSnapshot(), runtime.customProject.registry)
        assertNoPackageSecrets(document)
        const text = serializeProjectJson(document)
        if (own !== ticket) return
        storage.setItem(PROJECT_KEY, text)
        dirty = false; onState('saved')
      } catch { if (own === ticket) { dirty = true; onState('error') } }
    },
    invalidate() { ++ticket },
    isDirty: () => dirty,
  }
}
export async function restoreLearningProject(storage: Pick<Storage, 'getItem'> = localStorage) {
  const text = storage.getItem(PROJECT_KEY)
  return text === null ? null : parseProjectJsonText(text)
}

/** One editing tab per origin. Holding a Web Lock covers both the project and
 * learning notes; closing/reloading the tab releases it without stale leases. */
export async function acquireLearningEditor(locks: Pick<LockManager, 'request'> | undefined = navigator.locks): Promise<(() => void) | null> {
  if (!locks) throw new Error('LEARNING_LOCK_UNSUPPORTED')
  let deliver!: (release: (() => void) | null) => void
  let reject!: (error: unknown) => void
  const acquired = new Promise<(() => void) | null>((resolve, fail) => { deliver = resolve; reject = fail })
  void locks.request('blockcraft-learn:editor:v1', { mode: 'exclusive', ifAvailable: true }, async lock => {
    if (!lock) { deliver(null); return }
    await new Promise<void>(release => { deliver(release) })
  }).catch(reject)
  return acquired
}
