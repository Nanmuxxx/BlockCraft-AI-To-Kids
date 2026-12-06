// One backend serves both editions. The default URL remains the original
// creator experience; the query mode keeps the learning UI on the same origin
// so its AI requests use the existing unified ledger.
export const IS_LEARNING_EDITION = new URLSearchParams(window.location.search).get('edition') === 'learn'
export const LEARNING_URL = '/?edition=learn'
