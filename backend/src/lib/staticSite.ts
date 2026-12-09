import express, { Express } from 'express'
import path from 'path'
import type { HelmetOptions } from 'helmet'

// Single-container deployments (a dedicated customer stack behind the shared nginx) serve
// the built web app from this process. Without STATIC_DIR nothing here changes the API.

export function helmetOptions(staticDir: string | undefined): HelmetOptions {
  if (!staticDir) return {}
  // Tenant logos may be hosted elsewhere, and exports build images in the browser.
  return {
    contentSecurityPolicy: { directives: { 'img-src': ["'self'", 'data:', 'blob:', 'https:'] } },
  }
}

export function mountStaticSite(app: Express, staticDir: string | undefined): void {
  if (!staticDir) return
  const root = path.resolve(staticDir)

  // Vite puts a content hash in every asset name, so a file never changes under its name.
  app.use('/assets', express.static(path.join(root, 'assets'), { immutable: true, maxAge: '1y', fallthrough: true }))
  app.use(express.static(root, { index: false }))

  app.get('*', (req, res, next) => {
    // A missing API route or asset must stay a 404, not turn into the app page.
    if (req.path.startsWith('/api/') || req.path.startsWith('/assets/')) return next()
    res.setHeader('Cache-Control', 'no-cache')
    res.sendFile(path.join(root, 'index.html'), { cacheControl: false })
  })
}
