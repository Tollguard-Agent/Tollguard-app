import type { MiddlewareHandler } from 'hono'
import { paymentHeaders } from '@tollguard/sdk'

// Apply after the handler to preserve other Vary dimensions.
export const paymentCache: MiddlewareHandler = async (c, next) => {
  await next()
  const headers = paymentHeaders(c.res.headers.get('Vary') ?? '')
  for (const [name, value] of Object.entries(headers)) c.header(name, value)
}
