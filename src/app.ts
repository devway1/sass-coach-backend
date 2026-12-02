import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { config } from './config/env';
import { errorHandler, notFoundHandler } from './middlewares/error';
import { openApiSpec } from './openapi';
import authRoutes from './routes/auth.routes';
import billingRoutes from './routes/billing.routes';
import contentRoutes from './routes/content.routes';
import libraryRoutes from './routes/library.routes';
import plansRoutes from './routes/plans.routes';
import planChangesRoutes from './routes/plan-changes.routes';
import uploadsRoutes from './routes/uploads.routes';
import usersRoutes from './routes/users.routes';
import { uploadDir } from './utils/upload';
import { getBoolSetting } from './utils/settings';
import { verifyAccessToken } from './utils/crypto';

/** «وضع الصيانة» (admin settings → general tab): while ON, the API refuses
 *  everyone except admins — public visitors and signed-in non-admin users
 *  alike. Login + the public settings stay reachable so the owner can get
 *  in and switch it back off. */
const MAINTENANCE_OPEN_PATHS = ['/api/health', '/api/settings/public', '/api/auth/login', '/api/auth/verify-otp', '/api/docs', '/api/openapi.json'];
async function maintenanceGate(req: express.Request, res: express.Response, next: express.NextFunction) {
  try {
    if (req.path.startsWith('/uploads') || MAINTENANCE_OPEN_PATHS.some((p) => req.path.startsWith(p))) return next();
    if (!(await getBoolSetting('maintenanceMode', false))) return next();
    const header = req.headers.authorization;
    if (header?.startsWith('Bearer ')) {
      try {
        const payload = verifyAccessToken(header.slice(7));
        if (payload.role === 'ADMIN' || payload.role === 'SUPER_ADMIN') return next();
      } catch { /* fall through to 503 */ }
    }
    return res.status(503).json({ success: false, error: 'المنصة في وضع الصيانة حالياً — نعمل على تحسينها، حاول مرة أخرى قريباً' });
  } catch {
    return next();
  }
}

export function createApp() {
  const app = express();

  // Behind Vercel's proxy: required so express-rate-limit accepts
  // X-Forwarded-For instead of throwing ERR_ERL_UNEXPECTED_X_FORWARDED_FOR.
  app.set('trust proxy', 1);

  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin) return cb(null, true);
        // '*' must be honoured explicitly: a bare includes() check treats it
        // as a literal origin string and silently rejects every browser
        // origin (no Access-Control-Allow-Origin header → preflight fails).
        if (config.corsOrigins.includes('*') || config.corsOrigins.includes(origin)) {
          return cb(null, true);
        }
        return cb(null, false);
      },
      credentials: true,
    })
  );
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true }));
  app.use(cookieParser());
  app.use(
    rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 600,
      standardHeaders: true,
      legacyHeaders: false,
      message: { success: false, error: 'محاولات كثيرة جداً، حاول لاحقاً' },
    })
  );

  // Local uploads (used when Cloudinary is not configured)
  app.use('/uploads', express.static(uploadDir));

  // Root: friendly service info (also avoids an unhandled fall-through on "/")
  app.get('/', (_req, res) =>
    res.json({
      success: true,
      data: {
        service: 'sass-coach-api',
        status: 'ok',
        docs: '/api/docs',
        health: '/api/health',
        openapi: '/api/openapi.json',
      },
    })
  );
  app.get('/favicon.ico', (_req, res) => res.status(204).end());

  app.get('/api/health', (_req, res) =>
    res.json({ success: true, data: { status: 'ok', service: 'sass-coach-api', time: new Date().toISOString() } })
  );

  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec as any));
  app.get('/api/openapi.json', (_req, res) => res.json(openApiSpec));

  app.use(maintenanceGate);

  app.use('/api/auth', authRoutes);
  app.use('/api', usersRoutes);
  app.use('/api', billingRoutes);
  app.use('/api', plansRoutes);
  app.use('/api', planChangesRoutes);
  app.use('/api/uploads', uploadsRoutes);
  app.use('/api', libraryRoutes);
  app.use('/api', contentRoutes);

  app.use('/api', notFoundHandler);
  app.use(errorHandler);
  return app;
}

// Default export: Vercel's Express framework preset detects src/app.ts as a
// server entry point and requires the default export to be the app/server
// itself ("The default export must be a function or server"). Without this,
// preset-routed paths (e.g. GET /) crash with FUNCTION_INVOCATION_FAILED.
const app = createApp();
export default app;
