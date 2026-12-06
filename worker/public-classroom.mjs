// The production switch is set by the operator, never by request data.
export const isPublicClassroom = env => env.PUBLIC_CLASSROOM === '1'

// Parse integer yuan and up to two decimal places without rounding a spending limit up.
export function budgetNano(value) {
  if (typeof value !== 'string' || !/^(?:0|[1-9]\d{0,6})(?:\.\d{1,2})?$/.test(value)) return null
  const [yuan, fraction = ''] = value.split('.')
  const amount = (Number(yuan) * 100 + Number(fraction.padEnd(2, '0'))) * 10000000
  return Number.isSafeInteger(amount) ? amount : null
}
