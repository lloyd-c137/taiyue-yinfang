import { Hono } from 'hono';
import { ZodError } from 'zod';
import { Env, Actor, ApiError, id, now, sameOriginRequest, writeDiagnosticLog } from './lib/core';
import { auth } from './routes/auth';
import { people } from './routes/people';
import { catalog } from './routes/catalog';
import { tasks } from './routes/tasks';
import { admin } from './routes/admin';
import { analytics } from './routes/analytics';
import { courses } from './routes/courses';
import { schedule } from './routes/schedule';
import { profiles } from './routes/profiles';
import { followups } from './routes/followups';
import { wishlists } from './routes/wishlists';
import { recommendationBehavior } from './routes/recommendation-behavior';
import { onboarding } from './routes/onboarding';
import { experiments } from './routes/experiments';
import { gateway, realtime } from './routes/gateway';
import { orders } from './routes/orders';
import { experimentLogs, teacherInterestLogs } from './routes/experiment-logs';
import { everyMinute, nightly } from './services/housekeeping';
import { idempotencyMiddleware } from './lib/idempotency';
export { StoreHub } from './do/StoreHub';

type H = { Bindings: Env; Variables: { actor: Actor; requestId: string } };
const app = new Hono<H>();

app.use('*', async (c, next) => {
  c.set('requestId', id());
  const startedAt = performance.now();
  await next();
  c.header('x-request-id', c.get('requestId'));
  c.header('x-content-type-options', 'nosniff');
  c.header('referrer-policy', 'same-origin');
  if (c.req.path.startsWith('/api/') || c.req.path.startsWith('/gateway/')) c.header('cache-control', 'no-store');
  if (c.req.path.startsWith('/api/')) {
    let errorCode: string | null = null;
    if (c.res.status >= 400) {
      try { errorCode = (await c.res.clone().json() as { code?: string }).code ?? null; } catch { /* non-JSON error */ }
    }
    const level = c.res.status >= 500 ? 'ERROR' : c.res.status >= 400 ? 'WARN' : 'INFO';
    const actor = (c.get('actor') as { id?: string } | undefined)?.id ?? null;
    await writeDiagnosticLog(c.env.DB, {
      level, service: 'api', storeId: c.env.STORE_ID, event: c.res.status >= 400 ? 'request.failed' : 'request.completed',
      requestId: c.get('requestId'), actorId: actor, method: c.req.method,
      path: c.req.path, status: c.res.status, durationMs: Math.round(performance.now() - startedAt),
      errorCode, context: { cfRay: c.req.header('cf-ray') ?? null },
    });
  }
});

// CSRF：写请求必须带自定义头，且来源一致
app.use('/api/*', async (c, next) => {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method) && c.req.path !== '/api/v1/auth/setup') {
    if (c.req.header('x-requested-with') !== 'taiyue') throw new ApiError(403, 'CSRF', '请求来源不对');
    const miniProgram = c.req.header('x-taiyue-client') === 'miniprogram';
    if (!miniProgram && c.req.header('origin') && !sameOriginRequest(c.req.raw, c.env.APP_ENV)) throw new ApiError(403, 'CSRF', '请求来源不对');
  }
  await next();
});

// 幂等：同一用户 + Idempotency-Key 的写请求只执行一次
app.use('/api/v1/*', idempotencyMiddleware());

app.get('/api/v1/health', (c) => c.json({ ok: true, env: c.env.APP_ENV }));
app.route('/api/v1/auth', auth);
app.route('/api/v1/realtime', realtime);
app.route('/api/v1/experiments', experiments);
app.route('/api/v1/onboarding', onboarding);
// Mount authenticated TECH order & experiment-log routes before analytics' API-wide middleware.
app.route('/api/v1/tech/experiment-logs', experimentLogs);
app.route('/api/v1/tech', orders);
app.route('/api/v1/teacher/interest-logs', teacherInterestLogs);
app.route('/api/v1', analytics);
app.route('/api/v1/admin/profiles', profiles);
app.route('/api/v1/admin/followups', followups);
app.route('/api/v1/wishlist', wishlists);
app.route('/api/v1/recommendation/behavior', recommendationBehavior);
app.route('/api/v1/admin', admin);
app.route('/api/v1/admin/courses', courses);
app.route('/api/v1', schedule);
app.route('/api/v1', people);
app.route('/api/v1', catalog);
app.route('/api/v1', tasks);
app.route('/gateway', gateway);

app.onError((e, c) => {
  if (e instanceof ApiError) return c.json({ code: e.code, message: e.message, details: e.details }, e.status as any);
  if (e instanceof ZodError) return c.json({ code: 'VALIDATION', message: e.issues.find((i) => i.code === 'custom')?.message ?? '填写的内容不对，请检查一下', details: e.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) }, 400);
  console.error('unhandled', c.get('requestId'), e);
  return c.json({ code: 'INTERNAL', message: '服务出了点问题，请稍后再试', requestId: c.get('requestId') }, 500);
});
app.notFound((c) => c.req.path.startsWith('/api/') ? c.json({ code: 'NOT_FOUND', message: '找不到' }, 404) : (c.env.ASSETS ? c.env.ASSETS.fetch(c.req.raw) : c.text('not found', 404)));

export default {
  fetch: app.fetch,
  async scheduled(ev: ScheduledController, env: Env, ctx: ExecutionContext) {
    if (ev.cron === '0 19 * * *') ctx.waitUntil(nightly(env));
    else ctx.waitUntil(everyMinute(env));
  },
} satisfies ExportedHandler<Env>;
