import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import dotenv from 'dotenv';
import apiRoutes from './routes/index';
import { startScheduler } from './scheduler';
import { helmetOptions, mountStaticSite } from './lib/staticSite';

dotenv.config();

// H4: Fail fast if critical env vars are missing
const REQUIRED_ENV = ['JWT_SECRET', 'SA_JWT_SECRET', 'DB_PASSWORD'];
const missing = REQUIRED_ENV.filter(k => !process.env[k]);
if (missing.length > 0) {
  console.error(`[FATAL] Missing required environment variables: ${missing.join(', ')}`);
  process.exit(1);
}

const app  = express();
const PORT = process.env.PORT || 4000;

// A rejected promise inside an async Express 4 handler is never routed to an error handler.
// Log it instead of letting Node terminate the single process that serves every tenant.
process.on('unhandledRejection', (reason) => {
  console.error('[unhandledRejection]', reason);
});

// Trust the nginx proxy (needed for rate-limiter IP detection behind reverse proxy).
// TRUST_PROXY_HOPS must equal the number of proxies in front of the backend (default 1;
// e.g. 2 for shared nginx -> web nginx -> backend). A wrong value makes
// req.ip the proxy address, which collapses every per-IP rate limit into one bucket.
const trustProxyHops = Number.parseInt(process.env.TRUST_PROXY_HOPS || '1', 10);
app.set('trust proxy', Number.isInteger(trustProxyHops) && trustProxyHops >= 0 ? trustProxyHops : 1);

// H3: Security headers
const staticDir = process.env.STATIC_DIR;
app.use(helmet(helmetOptions(staticDir)));

// C2: CORS — allow static origins from CORS_ORIGIN env var plus any subdomain of
// CORS_BASE_DOMAIN (e.g. "crmstack.site") so tenant subdomains don't need to be
// enumerated individually.
const staticOrigins = (process.env.CORS_ORIGIN || '')
  .split(',').map(s => s.trim()).filter(Boolean);

const baseDomain = process.env.TENANT_BASE_DOMAIN || process.env.CORS_BASE_DOMAIN || '';
const tenantSubdomainRe = baseDomain
  ? new RegExp(`^https://[a-z0-9-]+\\.${baseDomain.replace(/\./g, '\\.')}$`)
  : null;

const isProd = process.env.NODE_ENV === 'production';

const corsOrigin: cors.CorsOptions['origin'] = (origin, callback) => {
  if (!origin) return callback(null, true); // server-to-server / curl
  if (staticOrigins.includes(origin)) return callback(null, true);
  if (tenantSubdomainRe?.test(origin)) return callback(null, true);
  // Allow localhost origins for local development only — never in production.
  if (!isProd && /^https?:\/\/([a-z0-9-]+\.)?localhost(:\d+)?$/.test(origin)) {
    return callback(null, true);
  }
  callback(new Error('Not allowed by CORS'));
};

app.use(cors({ origin: corsOrigin, credentials: true }));

// M7: Parse cookies for httpOnly JWT auth
app.use(cookieParser());

app.use(express.json({ limit: '1mb' }));

app.get('/health', (_req, res) => res.json({ status: 'ok', db: 'postgresql' }));
app.use('/api', apiRoutes);
mountStaticSite(app, staticDir);

// Final error handler for synchronous errors and errors passed to next().
// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err && err.message === 'Not allowed by CORS') {
    res.status(403).json({ error: 'Origin not allowed' });
    return;
  }
  console.error('[unhandled route error]', err);
  if (!res.headersSent) res.status(500).json({ error: 'Server error' });
});

startScheduler();

app.listen(PORT, () => {
  console.log(`\n  CRM STACK Backend running on port ${PORT}`);
  console.log(`  Health: http://localhost:${PORT}/health\n`);
});
