import type { INestApplication } from '@nestjs/common';
import express, { NextFunction, Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import helmet from 'helmet';

/**
 * One-service hosting (e.g. Render): the API also serves the built Mini App at `/`
 * and the admin console at `/admin/`, from STATIC_ROOT/app and STATIC_ROOT/admin.
 * Same origin for everything, so no CORS and one URL for Telegram.
 * Does nothing unless STATIC_ROOT is set (local dev keeps using the Vite servers).
 */
export function mountStaticSites(app: INestApplication): boolean {
  const root = process.env.STATIC_ROOT;
  if (!root) return false;

  const appDir = path.join(root, 'app');
  const adminDir = path.join(root, 'admin');
  const server = app.getHttpAdapter().getInstance() as express.Express;
  const isApiPath = (p: string) => p === '/health' || p.startsWith('/v1/') || p === '/v1';

  // Admin console: never framed.
  if (fs.existsSync(adminDir)) {
    const adminHeaders = helmet({
      // Only our own scripts run and only our own API is called, so injected code could not send the admin token away.
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com'],
          imgSrc: ["'self'", 'data:', 'https:'],
          connectSrc: ["'self'"],
          objectSrc: ["'none'"],
          baseUri: ["'none'"],
          formAction: ["'self'"],
          frameAncestors: ["'none'"],
        },
      },
      frameguard: { action: 'deny' },
    });
    server.use('/admin', adminHeaders, express.static(adminDir, { index: false, maxAge: '1h' }));
    server.use('/admin', adminHeaders, (req: Request, res: Response, next: NextFunction) => {
      if (req.method !== 'GET') return next();
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(adminDir, 'index.html'));
    });
  }

  // Mini App: Telegram Web (web.telegram.org) shows it inside an iframe.
  if (fs.existsSync(appDir)) {
    const baseHeaders = helmet({
      contentSecurityPolicy: false,
      frameguard: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    });
    const appHeaders = (req: Request, res: Response, next: NextFunction) => {
      res.setHeader(
        'Content-Security-Policy',
        "frame-ancestors 'self' https://web.telegram.org https://*.telegram.org",
      );
      baseHeaders(req, res, next);
    };
    const serveApp = express.static(appDir, { index: false, maxAge: '1h' });
    server.use((req: Request, res: Response, next: NextFunction) => {
      if (isApiPath(req.path) || req.path.startsWith('/admin')) return next();
      appHeaders(req, res, () => serveApp(req, res, next));
    });
    // SPA fallback for page loads.
    server.use((req: Request, res: Response, next: NextFunction) => {
      if (req.method !== 'GET' || isApiPath(req.path) || req.path.startsWith('/admin')) return next();
      if (!(req.headers.accept || '').includes('text/html')) return next();
      appHeaders(req, res, () => {
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(path.join(appDir, 'index.html'));
      });
    });
  }
  return true;
}
