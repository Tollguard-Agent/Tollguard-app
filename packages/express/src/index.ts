import type { RequestHandler } from 'express'
import { paymentHeader, paymentHeaders } from '@tollguard/sdk'

// Cache policy only. Mount before payment verification on each protected route.
export const paymentCache: RequestHandler = (_req, res, next) => {
  res.set('Cache-Control', paymentHeaders()['Cache-Control'])
  res.vary(paymentHeader)
  next()
}
