import 'reflect-metadata';
import fs from 'node:fs';
import path from 'node:path';
import { NestFactory } from '@nestjs/core';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { applyPlatformDefaults } from './common/platform-env';
import { assertSafeProductionConfig } from './common/production-check';
import { mountStaticSites } from './static-sites';

function loadLocalEnv() {
  for (const candidate of [
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), '../../.env'),
  ]) {
    if (!fs.existsSync(candidate)) continue;
    const raw = fs.readFileSync(candidate, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
    break;
  }
}

async function bootstrap() {
  loadLocalEnv();
  applyPlatformDefaults();
  assertSafeProductionConfig();
  const app = await NestFactory.create(AppModule, {
    logger: ['log', 'warn', 'error'],
  });

  // Security headers for API responses (static pages get their own, see static-sites.ts)
  const apiHelmet = helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } });
  const servesStatic = !!process.env.STATIC_ROOT;
  app.use((req: any, res: any, next: () => void) => {
    const p: string = req.path || req.url || '';
    const isApi = p === '/health' || p.startsWith('/v1');
    return !servesStatic || isApi ? apiHelmet(req, res, next) : next();
  });
  if (mountStaticSites(app)) console.log(`[GLITCH PET] Serving Mini App at / and admin at /admin/ from ${process.env.STATIC_ROOT}`);

  // Restricted CORS origins
  const allowedOrigins = (
    process.env.CORS_ORIGINS || 'http://localhost:5173,http://localhost:5174'
  )
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.enableCors({
    origin: allowedOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  });

  app.enableShutdownHooks();

  const port = Number(process.env.PORT || 4000);
  await app.listen(port);
  console.log(
    `[GLITCH PET API] Running on http://localhost:${port} (SANDBOX_MODE=${process.env.SANDBOX_MODE === 'true'})`,
  );
}

bootstrap();
