import rateLimit from 'express-rate-limit'

// Counts failed sign-ins only. A whole office shares one internet address, so counting
// successful ones would lock people out simply because their colleagues signed in first.
export function createLoginLimiter(max: number) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    max,
    skipSuccessfulRequests: true,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many login attempts, please try again later' },
  })
}
