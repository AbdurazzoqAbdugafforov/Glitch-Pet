import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { applyPlatformDefaults } from './common/platform-env';
import { assertSafeProductionConfig } from './common/production-check';
import { mountStaticSites } from './static-sites';

async function bootstrap() {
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
