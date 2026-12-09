import fs from 'fs'
import os from 'os'
import path from 'path'
import express from 'express'
import helmet from 'helmet'
import type { AddressInfo } from 'net'
import { helmetOptions, mountStaticSite } from '../lib/staticSite'
import { schedulerOptions } from '../lib/schedulerOptions'
import { createLoginLimiter } from '../lib/loginLimiter'

async function serve(staticDir: string | undefined) {
  const app = express()
  app.use(helmet(helmetOptions(staticDir)))
  app.get('/health', (_req, res) => { res.json({ status: 'ok' }) })
  app.get('/api/ping', (_req, res) => { res.json({ pong: true }) })
  mountStaticSite(app, staticDir)
  const server = app.listen(0)
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return { base, close: () => server.close() }
}

describe('serving the web app from the API process', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'site-'))
  fs.mkdirSync(path.join(dir, 'assets'))
  fs.writeFileSync(path.join(dir, 'index.html'), '<!DOCTYPE html><div id="root"></div>')
  fs.writeFileSync(path.join(dir, 'assets', 'app-abc123.js'), 'console.log(1)')
  let site: Awaited<ReturnType<typeof serve>>

  beforeAll(async () => { site = await serve(dir) })
  afterAll(() => { site.close(); fs.rmSync(dir, { recursive: true, force: true }) })

  it('returns the app page for the root and for a deep link', async () => {
    for (const url of ['/', '/jobs/special']) {
      const res = await fetch(site.base + url)
      expect(res.status).toBe(200)
      expect(await res.text()).toContain('id="root"')
      expect(res.headers.get('cache-control')).toBe('no-cache')
    }
  })

  it('serves hashed assets with a long cache', async () => {
    const res = await fetch(`${site.base}/assets/app-abc123.js`)
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toContain('immutable')
  })

  it('answers 404, not the app page, for a missing asset or API path', async () => {
    for (const url of ['/assets/old-build.js', '/api/nope']) {
      const res = await fetch(site.base + url)
      expect(res.status).toBe(404)
      expect(await res.text()).not.toContain('id="root"')
    }
  })

  it('leaves the API and health routes alone', async () => {
    expect(await (await fetch(`${site.base}/health`)).json()).toEqual({ status: 'ok' })
    expect(await (await fetch(`${site.base}/api/ping`)).json()).toEqual({ pong: true })
  })

  it('allows hosted and generated images but only own scripts', async () => {
    const csp = (await fetch(site.base)).headers.get('content-security-policy') ?? ''
    expect(csp).toContain("img-src 'self' data: blob: https:")
    expect(csp).toContain("script-src 'self'")
  })

  it('serves nothing extra when no web folder is configured', async () => {
    const api = await serve(undefined)
    expect((await fetch(api.base)).status).toBe(404)
    api.close()
  })
})

describe('sign-in limit for an office behind one address', () => {
  async function loginServer() {
    const app = express()
    app.use(express.json())
    app.post('/login', createLoginLimiter(3), (req, res) => { res.status(req.body.ok ? 200 : 401).json({}) })
    const server = app.listen(0)
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/login`
    const signIn = async (ok: boolean) => (await fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ok }),
    })).status
    return { signIn, close: () => server.close() }
  }

  it('does not count successful sign-ins', async () => {
    const s = await loginServer()
    for (let i = 0; i < 8; i++) expect(await s.signIn(true)).toBe(200)
    s.close()
  })

  it('still blocks repeated wrong passwords', async () => {
    const s = await loginServer()
    for (let i = 0; i < 3; i++) expect(await s.signIn(false)).toBe(401)
    expect(await s.signIn(false)).toBe(429)
    s.close()
  })
})

describe('scheduler timezone', () => {
  it('uses the configured timezone', () => {
    expect(schedulerOptions({ SCHEDULER_TIMEZONE: 'Asia/Colombo' })).toEqual({ timezone: 'Asia/Colombo' })
  })

  it('keeps the server time when none is configured', () => {
    expect(schedulerOptions({})).toEqual({})
  })
})
