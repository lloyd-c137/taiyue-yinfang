import { Hono } from 'hono';
import { ModelPatchReq, BulkPriceReq, PricingSaveReq, DesignSaveReq, validateDesign, handlePointsFor, basePointsFor, quote, PricingRule, SealDesign, MODEL_CATEGORIES, gradeMatches } from '@taiyue/shared';
import { Env, Actor, one, all, stmt, now, id, bad, forbidden, notFound, unprocessable, auditStmt, getSettings } from '../lib/core';
import { requireAuth, requireRole, assertCanActOnStudent } from '../lib/auth';
import { sha256Hex } from '../lib/crypto';
import { currentRule, price } from '../services/tasks';
import { enqueueStmt } from '../services/gateway';
import { kick, invalidate } from '../lib/hub';

type H = { Bindings: Env; Variables: { actor: Actor; requestId: string } };
export const catalog = new Hono<H>();
catalog.use('*', requireAuth());

const MAX_MODEL = 100 * 1024 * 1024, MAX_IMG = 5 * 1024 * 1024, MAX_FONT = 40 * 1024 * 1024;

async function putFile(env: Env, key: string, kind: string, file: File, actorId: string, allowed: RegExp, max: number) {
  if (!allowed.test(file.name.toLowerCase())) throw bad('文件类型不对');
  if (file.size > max) throw bad(`文件太大（最大 ${Math.round(max / 1024 / 1024)} MB）`);
  const buf = await file.arrayBuffer();
  const sha = await sha256Hex(buf);
  const ct = file.type || 'application/octet-stream';
  await env.FILES.put(key, buf, { httpMetadata: { contentType: ct } });
  await env.DB.prepare('INSERT OR REPLACE INTO files (key, kind, content_type, size, sha256, created_by, created_at) VALUES (?,?,?,?,?,?,?)').bind(key, kind, ct, file.size, sha, actorId, now()).run();
  return { key, sha };
}
const ext = (name: string) => (name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? 'bin');

// ---------- 文件读取 ----------
const PUBLIC_KINDS = new Set(['cover', 'proof', 'font', 'issue_photo']);
catalog.get('/files/*', async (c) => {
  const key = decodeURIComponent(c.req.path.replace(/^.*?\/files\//, ''));
  const f = await one<{ kind: string; content_type: string }>(c.env.DB, 'SELECT kind, content_type FROM files WHERE key=?', key);
  if (!f) throw notFound();
  if (!PUBLIC_KINDS.has(f.kind) && !['ADMIN', 'TECH'].includes(c.get('actor').role)) throw forbidden();
  const obj = await c.env.FILES.get(key);
  if (!obj) throw notFound();
  // ?name=xxx：作为附件下载，并用好认的文件名（技术员下载模型用）
  const name = (c.req.query('name') ?? '').replace(/[\\/:*?"<>|\r\n]/g, '').slice(0, 80);
  const disp: Record<string, string> = name ? { 'content-disposition': `attachment; filename="model${key.match(/\.[a-z0-9]+$/i)?.[0] ?? ''}"; filename*=UTF-8''${encodeURIComponent(name)}` } : {};
  return new Response(obj.body, { headers: { 'content-type': f.content_type, 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'", ...disp } });
});

// ---------- 把手库（老师帮学生兑换时挑；管理员 all=1 看全部，包括缺文件的）----------
const MODEL_COLS = `id, title, category, status, cover_key AS coverKey, points, est_grams AS estGrams, est_seconds AS estSeconds, size_x_mm AS sx, size_y_mm AS sy, size_z_mm AS sz,
  license_note AS licenseNote, invalid_reason AS invalidReason, grade_band AS gradeBand, source_url AS sourceUrl, source_author AS sourceAuthor,
  source_rating AS sourceRating, source_rank AS sourceRank, auto_list AS autoList, created_at AS createdAt`;
catalog.get('/models', requireRole('TEACHER', 'ADMIN'), async (c) => {
  const a = c.get('actor');
  const { rule } = await currentRule(c.env.DB);
  const admin = a.role === 'ADMIN' && c.req.query('all') === '1';
  const grade = (c.req.query('grade') ?? 'ALL') as 'LOW' | 'HIGH' | 'ALL';
  const rows = await all<any>(c.env.DB, `SELECT ${MODEL_COLS} FROM models WHERE kind='HANDLE' ${admin ? '' : "AND status='LISTED'"}
    ORDER BY CASE grade_band WHEN 'LOW' THEN 0 WHEN 'HIGH' THEN 1 ELSE 2 END, COALESCE(source_rank, 9999), title`);
  // 真实热度（不造假）：近 30 天兑换次数；选了学生时再算「同班几人换过（近 90 天）」和「他自己换过几次」
  const since30 = new Date(Date.now() - 30 * 86400_000).toISOString(), since90 = new Date(Date.now() - 90 * 86400_000).toISOString();
  const pop = new Map((await all<{ m: string; n: number }>(c.env.DB, `SELECT handle_model_id AS m, COUNT(*) AS n FROM print_tasks WHERE created_at >= ? AND status NOT IN ('CANCELLED','REJECTED') GROUP BY 1`, since30)).map((r) => [r.m, r.n]));
  const sid = c.req.query('forStudent');
  let mates = new Map<string, number>(), mine = new Map<string, number>();
  if (sid) {
    await assertCanActOnStudent(c.env.DB, a, sid);
    mates = new Map((await all<{ m: string; n: number }>(c.env.DB, `SELECT t.handle_model_id AS m, COUNT(DISTINCT t.student_id) AS n FROM print_tasks t
      WHERE t.created_at >= ? AND t.status NOT IN ('CANCELLED','REJECTED') AND t.student_id <> ?
        AND t.student_id IN (SELECT user_id FROM class_members WHERE member_role='STUDENT' AND class_id IN (SELECT class_id FROM class_members WHERE user_id=? AND member_role='STUDENT'))
      GROUP BY 1`, since90, sid, sid)).map((r) => [r.m, r.n]));
    mine = new Map((await all<{ m: string; n: number }>(c.env.DB, `SELECT handle_model_id AS m, COUNT(*) AS n FROM print_tasks WHERE student_id=? AND status NOT IN ('CANCELLED','REJECTED') GROUP BY 1`, sid)).map((r) => [r.m, r.n]));
  }
  const items = rows.filter((m) => gradeMatches(m.gradeBand, grade)).map((m) => ({ ...m, autoList: !!m.autoList, price: handlePointsFor(rule, m.estGrams ?? 10, 'PLA', m.points), customPrice: m.points != null,
    popular30: pop.get(m.id) ?? 0, classmates: mates.get(m.id) ?? 0, mine: mine.get(m.id) ?? 0 }));
  // 前 3 名且至少换过 2 次才算「热门」
  const top = [...items].filter((m) => m.popular30 >= 2).sort((x, y) => y.popular30 - x.popular30).slice(0, 3).map((m) => m.id);
  return c.json({ items: items.map((m) => ({ ...m, hotRank: top.includes(m.id) ? top.indexOf(m.id) + 1 : null })) });
});

catalog.post('/admin/models', requireRole('ADMIN'), async (c) => {
  const a = c.get('actor');
  const form = await c.req.formData();
  const file = form.get('file'), cover = form.get('cover');
  const title = String(form.get('title') ?? '').trim(), category = String(form.get('category') ?? '');
  const licenseNote = String(form.get('licenseNote') ?? '').trim();
  const gradeBand = String(form.get('gradeBand') ?? 'BOTH');
  if (!(file instanceof File)) throw bad('请选择模型文件');
  if (!title) throw bad('写个名字');
  if (!(MODEL_CATEGORIES as readonly string[]).includes(category)) throw bad('选一个分类');
  if (!['LOW', 'HIGH', 'BOTH'].includes(gradeBand)) throw bad('选适合的年级');
  if (!licenseNote) throw bad('请写清楚模型从哪来的（防止侵权）');
  const mid = id();
  const src = await putFile(c.env, `models/${mid}/source.${ext(file.name)}`, 'model_source', file, a.id, /\.(stl|3mf)$/, MAX_MODEL);
  let coverKey: string | null = null;
  if (cover instanceof File && cover.size) coverKey = (await putFile(c.env, `covers/${mid}.${ext(cover.name)}`, 'cover', cover, a.id, /\.(png|jpe?g|webp)$/, MAX_IMG)).key;
  const t = now();
  // 人工打印：不经过网关检查，有照片就直接放进把手库（技术员打印时自己处理卡扣）
  const manual = (await getSettings(c.env.DB)).printMode === 'MANUAL';
  const status = manual ? (coverKey ? 'LISTED' : 'READY') : 'VALIDATING';
  await c.env.DB.batch([
    stmt(c.env.DB, `INSERT INTO models (id, title, category, status, source_key, cover_key, license_note, grade_band, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      mid, title, category, status, src.key, coverKey, licenseNote, gradeBand, a.id, t, t),
    ...(manual ? [] : [enqueueStmt(c.env.DB, 'model.validate', { modelId: mid, sourceKey: src.key, sourceSha256: src.sha, uploadPrefix: `models/${mid}/` }, { modelId: mid, dedupe: `validate:${mid}:1` })]),
    auditStmt(c.env.DB, a.id, 'model.create', 'model', mid, { title }),
  ]);
  if (!manual) kick(c.env, a.storeId, c.executionCtx.waitUntil.bind(c.executionCtx));
  invalidate(c.env, a.storeId, { roles: ['ADMIN', 'TEACHER'], keys: ['models'] }, c.executionCtx.waitUntil.bind(c.executionCtx));
  return c.json({ id: mid, status });
});

catalog.post('/admin/models/:id/cover', requireRole('ADMIN'), async (c) => {
  const a = c.get('actor');
  const m = await one<any>(c.env.DB, 'SELECT id FROM models WHERE id=?', c.req.param('id'));
  if (!m) throw notFound();
  const cover = (await c.req.formData()).get('cover');
  if (!(cover instanceof File)) throw bad('请选择照片');
  const k = (await putFile(c.env, `covers/${m.id}-${Date.now()}.${ext(cover.name)}`, 'cover', cover, a.id, /\.(png|jpe?g|webp)$/, MAX_IMG)).key;
  await c.env.DB.prepare('UPDATE models SET cover_key=?, updated_at=? WHERE id=?').bind(k, now(), m.id).run();
  return c.json({ coverKey: k });
});

/** 给清单导入的模型（或没通过检查的模型）补上/换掉造型文件。autoList=1：检查通过且有照片就自动放进把手库 */
catalog.post('/admin/models/:id/file', requireRole('ADMIN'), async (c) => {
  const a = c.get('actor');
  const m = await one<any>(c.env.DB, 'SELECT * FROM models WHERE id=?', c.req.param('id'));
  if (!m) throw notFound();
  if (m.status === 'VALIDATING') throw unprocessable('还在检查上一个文件，请稍等');
  const form = await c.req.formData();
  const file = form.get('file'), cover = form.get('cover');
  if (!(file instanceof File)) throw bad('请选择模型文件');
  const autoList = form.get('autoList') === '1';
  const v = m.version + 1;
  const src = await putFile(c.env, `models/${m.id}/source-v${v}.${ext(file.name)}`, 'model_source', file, a.id, /\.(stl|3mf)$/, MAX_MODEL);
  let coverKey: string | null = m.cover_key;
  if (cover instanceof File && cover.size) coverKey = (await putFile(c.env, `covers/${m.id}-${Date.now()}.${ext(cover.name)}`, 'cover', cover, a.id, /\.(png|jpe?g|webp)$/, MAX_IMG)).key;
  if (autoList && !coverKey) throw bad('要自动上架的话，请同时选一张照片');
  if ((await getSettings(c.env.DB)).printMode === 'MANUAL') {
    const status = autoList ? 'LISTED' : 'READY';
    await c.env.DB.batch([
      stmt(c.env.DB, "UPDATE models SET status=?, source_key=?, cover_key=?, auto_list=?, invalid_reason=NULL, version=?, updated_at=? WHERE id=? AND status<>'VALIDATING'", status, src.key, coverKey, autoList ? 1 : 0, v, now(), m.id),
      auditStmt(c.env.DB, a.id, 'model.file', 'model', m.id, { autoList, manual: true }),
    ]);
    invalidate(c.env, a.storeId, { roles: ['ADMIN', 'TEACHER'], keys: ['models'] }, c.executionCtx.waitUntil.bind(c.executionCtx));
    return c.json({ id: m.id, status });
  }
  await c.env.DB.batch([
    stmt(c.env.DB, "UPDATE models SET status='VALIDATING', source_key=?, cover_key=?, auto_list=?, invalid_reason=NULL, version=?, updated_at=? WHERE id=? AND status<>'VALIDATING'",
      src.key, coverKey, autoList ? 1 : 0, v, now(), m.id),
    enqueueStmt(c.env.DB, 'model.validate', { modelId: m.id, sourceKey: src.key, sourceSha256: src.sha, uploadPrefix: `models/${m.id}/` }, { modelId: m.id, dedupe: `validate:${m.id}:${v}` }),
    auditStmt(c.env.DB, a.id, 'model.file', 'model', m.id, { autoList }),
  ]);
  kick(c.env, a.storeId, c.executionCtx.waitUntil.bind(c.executionCtx));
  invalidate(c.env, a.storeId, { roles: ['ADMIN', 'TEACHER'], keys: ['models'] }, c.executionCtx.waitUntil.bind(c.executionCtx));
  return c.json({ id: m.id, status: 'VALIDATING' });
});

catalog.post('/admin/models/:id/validate', requireRole('ADMIN'), async (c) => {
  const a = c.get('actor');
  const m = await one<any>(c.env.DB, 'SELECT * FROM models WHERE id=?', c.req.param('id'));
  if (!m) throw notFound();
  if (!m.source_key) throw unprocessable('还没有造型文件，先上传文件');
  const f = await one<any>(c.env.DB, 'SELECT sha256 FROM files WHERE key=?', m.source_key);
  await c.env.DB.batch([
    stmt(c.env.DB, "UPDATE models SET status='VALIDATING', invalid_reason=NULL, version=version+1, updated_at=? WHERE id=?", now(), m.id),
    enqueueStmt(c.env.DB, 'model.validate', { modelId: m.id, sourceKey: m.source_key, sourceSha256: f?.sha256, uploadPrefix: `models/${m.id}/` }, { modelId: m.id, dedupe: `validate:${m.id}:${m.version + 1}` }),
  ]);
  kick(c.env, a.storeId, c.executionCtx.waitUntil.bind(c.executionCtx));
  return c.json({ ok: true });
});

catalog.patch('/admin/models/:id', requireRole('ADMIN'), async (c) => {
  const a = c.get('actor');
  const b = ModelPatchReq.parse(await c.req.json());
  const m = await one<any>(c.env.DB, 'SELECT * FROM models WHERE id=?', c.req.param('id'));
  if (!m) throw notFound();
  const stmts = [stmt(c.env.DB, 'UPDATE models SET title=COALESCE(?,title), category=COALESCE(?,category), grade_band=COALESCE(?,grade_band), license_note=COALESCE(?,license_note), updated_at=? WHERE id=?', b.title ?? null, b.category ?? null, b.gradeBand ?? null, b.licenseNote ?? null, now(), m.id)];
  if (b.points !== undefined && b.points !== m.points) {
    stmts.push(stmt(c.env.DB, 'UPDATE models SET points=? WHERE id=?', b.points, m.id),
      stmt(c.env.DB, 'INSERT INTO model_price_changes (id, model_id, from_points, to_points, actor_id, created_at) VALUES (?,?,?,?,?,?)', id(), m.id, m.points, b.points, a.id, now()));
  }
  stmts.push(auditStmt(c.env.DB, a.id, 'model.update', 'model', m.id, b));
  await c.env.DB.batch(stmts);
  invalidate(c.env, a.storeId, { roles: ['ADMIN', 'TEACHER'], keys: ['models'] }, c.executionCtx.waitUntil.bind(c.executionCtx));
  return c.json({ ok: true });
});

catalog.post('/admin/models/:id/:action{list|unlist}', requireRole('ADMIN'), async (c) => {
  const a = c.get('actor');
  const action = c.req.param('action');
  const m = await one<any>(c.env.DB, 'SELECT * FROM models WHERE id=?', c.req.param('id'));
  if (!m) throw notFound();
  if (action === 'list') {
    if (!['READY', 'UNLISTED'].includes(m.status)) throw unprocessable(m.status === 'VALIDATING' ? '还在检查，请稍等' : m.status === 'NEEDS_FILE' ? '还没有造型文件，先补上文件' : '这个模型没通过检查，不能放到把手库');
    if (!m.handle_stl_key && !(m.source_key && (await getSettings(c.env.DB)).printMode === 'MANUAL')) throw unprocessable('还没有检查通过的造型文件');
    if (!m.cover_key) throw unprocessable('先上传一张照片');
  }
  await c.env.DB.batch([stmt(c.env.DB, 'UPDATE models SET status=?, updated_at=? WHERE id=?', action === 'list' ? 'LISTED' : 'UNLISTED', now(), m.id), auditStmt(c.env.DB, a.id, `model.${action}`, 'model', m.id)]);
  invalidate(c.env, a.storeId, { roles: ['ADMIN', 'TEACHER'], keys: ['models'] }, c.executionCtx.waitUntil.bind(c.executionCtx));
  return c.json({ ok: true });
});

catalog.post('/admin/models/bulk-price', requireRole('ADMIN'), async (c) => {
  const a = c.get('actor');
  const b = BulkPriceReq.parse(await c.req.json());
  const { rule } = await currentRule(c.env.DB);
  // D1 单条语句最多绑定 100 个参数：分段查
  const ids = [...new Set(b.ids)], ms: any[] = [];
  for (let i = 0; i < ids.length; i += 90) { const part = ids.slice(i, i + 90); ms.push(...await all<any>(c.env.DB, `SELECT id, title, points, est_grams FROM models WHERE kind='HANDLE' AND id IN (${part.map(() => '?').join(',')})`, ...part)); }
  const rows = ms.map((m) => {
    const from = handlePointsFor(rule, m.est_grams ?? 10, 'PLA', m.points);
    const to = b.mode === 'set' ? Math.round(b.value) : b.mode === 'percent' ? Math.max(1, Math.round(from * (1 + b.value / 100))) : handlePointsFor(rule, m.est_grams ?? 10, 'PLA', null);
    return { id: m.id, title: m.title, from, to, fixed: b.mode === 'rule' ? null : to, oldFixed: m.points };
  });
  if (!b.commit) return c.json({ rows });
  const stmts: D1PreparedStatement[] = [];
  for (const r of rows.filter((x) => x.fixed !== x.oldFixed)) stmts.push(stmt(c.env.DB, 'UPDATE models SET points=?, updated_at=? WHERE id=?', r.fixed, now(), r.id),
    stmt(c.env.DB, 'INSERT INTO model_price_changes (id, model_id, from_points, to_points, actor_id, created_at) VALUES (?,?,?,?,?,?)', id(), r.id, r.oldFixed, r.fixed, a.id, now()));
  stmts.push(auditStmt(c.env.DB, a.id, 'model.bulk_price', 'model', null, b));
  for (let i = 0; i < stmts.length; i += 400) await c.env.DB.batch(stmts.slice(i, i + 400));
  invalidate(c.env, a.storeId, { roles: ['ADMIN', 'TEACHER'], keys: ['models'] }, c.executionCtx.waitUntil.bind(c.executionCtx));
  return c.json({ rows });
});

// ---------- 价格规则（A-04）----------
function examples(rule: PricingRule, models: any[]) {
  const sizes = [{ label: '3 厘米方章底座', w: 32 }, { label: '5 厘米方章底座', w: 50 }];
  return {
    handles: models.slice(0, 5).map((m) => ({ title: m.title, grams: m.est_grams, points: handlePointsFor(rule, m.est_grams ?? 10, 'PLA', m.points), custom: m.points != null })),
    bases: sizes.map((s) => ({ label: s.label, points: basePointsFor(rule, { widthMm: s.w, heightMm: s.w, baseMm: 5, reliefMm: 1.5 }) })),
  };
}
catalog.get('/pricing', async (c) => {
  const r = await currentRule(c.env.DB);
  const ms = await all(c.env.DB, "SELECT title, est_grams, points FROM models WHERE status='LISTED' ORDER BY title LIMIT 5");
  return c.json({ ...r, examples: examples(r.rule, ms) });
});
catalog.post('/admin/pricing/preview', requireRole('ADMIN'), async (c) => {
  const rule = PricingSaveReq.parse(await c.req.json());
  const cur = await currentRule(c.env.DB);
  const ms = await all(c.env.DB, "SELECT title, est_grams, points FROM models WHERE status='LISTED' ORDER BY title LIMIT 5");
  return c.json({ before: examples(cur.rule, ms), after: examples(rule, ms) });
});
catalog.put('/admin/pricing', requireRole('ADMIN'), async (c) => {
  const a = c.get('actor');
  const rule = PricingSaveReq.parse(await c.req.json());
  const cur = await currentRule(c.env.DB);
  await c.env.DB.batch([
    stmt(c.env.DB, 'INSERT INTO pricing_rules (version, rules_json, created_by, created_at) VALUES (?,?,?,?)', cur.version + 1, JSON.stringify(rule), a.id, now()),
    auditStmt(c.env.DB, a.id, 'pricing.save', 'pricing_rules', String(cur.version + 1), rule),
  ]);
  invalidate(c.env, a.storeId, { roles: ['ADMIN', 'TEACHER'], keys: ['models', 'pricing'] }, c.executionCtx.waitUntil.bind(c.executionCtx));
  return c.json({ version: cur.version + 1 });
});

// ---------- 字体 ----------
catalog.get('/fonts', async (c) => c.json({ items: await all(c.env.DB, 'SELECT id, name, style_tag AS styleTag, file_key AS fileKey, license_note AS licenseNote FROM fonts WHERE active=1 ORDER BY style_tag, name') }));
catalog.post('/admin/fonts', requireRole('ADMIN'), async (c) => {
  const a = c.get('actor');
  const form = await c.req.formData();
  const file = form.get('file');
  const name = String(form.get('name') ?? '').trim(), styleTag = String(form.get('styleTag') ?? ''), license = String(form.get('licenseNote') ?? '').trim();
  if (!(file instanceof File)) throw bad('请选择字体文件');
  if (!name || !['篆', '隶', '楷', '行', '宋', '黑'].includes(styleTag)) throw bad('请写字体名字并选字体类型');
  if (!license) throw bad('请写清楚字体授权');
  const fid = id();
  const f = await putFile(c.env, `fonts/${fid}.${ext(file.name)}`, 'font', file, a.id, /\.(ttf|otf|ttc|woff2?)$/, MAX_FONT);
  await c.env.DB.batch([stmt(c.env.DB, 'INSERT INTO fonts (id, name, style_tag, file_key, sha256, license_note, created_at) VALUES (?,?,?,?,?,?,?)', fid, name, styleTag, f.key, f.sha, license, now()),
    auditStmt(c.env.DB, a.id, 'font.create', 'font', fid)]);
  return c.json({ id: fid });
});

// ---------- 印章底座设计（S-08）----------
catalog.get('/designs', requireRole('TEACHER', 'ADMIN'), async (c) => {
  const a = c.get('actor');
  const sid = c.req.query('studentId');
  if (!sid) throw bad('请指定学生');
  await assertCanActOnStudent(c.env.DB, a, sid);
  const rows = await all<any>(c.env.DB, 'SELECT id, name, design_json, updated_at AS updatedAt FROM seal_designs WHERE owner_id=? AND deleted_at IS NULL ORDER BY updated_at DESC', sid);
  return c.json({ items: rows.map((r) => ({ id: r.id, name: r.name, design: JSON.parse(r.design_json), updatedAt: r.updatedAt })) });
});

async function checkDesign(db: D1Database, d: SealDesign) {
  const err = validateDesign(d);
  if (err) throw unprocessable(err, 'BAD_DESIGN');
  const ids = [...new Set(d.layers.map((l) => l.font_id))];
  const n = await one<{ n: number }>(db, `SELECT COUNT(*) AS n FROM fonts WHERE active=1 AND id IN (${ids.map(() => '?').join(',')})`, ...ids);
  if ((n?.n ?? 0) !== ids.length) throw unprocessable('选的字体不能用了，换一种样子试试');
}

catalog.post('/designs', requireRole('TEACHER', 'ADMIN'), async (c) => {
  const a = c.get('actor');
  const b = DesignSaveReq.parse(await c.req.json());
  const sid = b.studentId;
  await assertCanActOnStudent(c.env.DB, a, sid);
  await checkDesign(c.env.DB, b.design as SealDesign);
  const did = id();
  await c.env.DB.prepare('INSERT INTO seal_designs (id, owner_id, name, design_json, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?)').bind(did, sid, b.name, JSON.stringify(b.design), a.id, now(), now()).run();
  return c.json({ id: did });
});

catalog.delete('/designs/:id', requireRole('TEACHER', 'ADMIN'), async (c) => {
  const a = c.get('actor');
  const d = await one<any>(c.env.DB, 'SELECT owner_id FROM seal_designs WHERE id=?', c.req.param('id'));
  if (!d) throw notFound();
  await assertCanActOnStudent(c.env.DB, a, d.owner_id);
  await c.env.DB.prepare('UPDATE seal_designs SET deleted_at=? WHERE id=?').bind(now(), c.req.param('id')).run();
  return c.json({ ok: true });
});

// ---------- 报价 ----------
catalog.post('/quotes', requireRole('TEACHER', 'ADMIN'), async (c) => {
  const a = c.get('actor');
  const b = await c.req.json<{ studentId?: string; handleModelId: string; baseDesignId?: string | null; quantity: number }>();
  const sid = b.studentId;
  if (!sid) throw bad('请指定学生');
  await assertCanActOnStudent(c.env.DB, a, sid);
  const q = Math.max(1, Math.min(8, Math.round(b.quantity || 1)));
  const p = await price(c.env.DB, { studentId: sid, handleModelId: b.handleModelId, baseDesignId: b.baseDesignId ?? null, quantity: q });
  const w = await one<{ balance: number; held: number }>(c.env.DB, 'SELECT balance, held FROM wallets WHERE user_id=?', sid);
  const available = (w?.balance ?? 0) - (w?.held ?? 0);
  return c.json({ ...p.q, available, after: available - p.q.total, enough: available >= p.q.total });
});

export { quote };
