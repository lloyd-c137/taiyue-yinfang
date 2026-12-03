import { z } from 'zod';
import { MODEL_CATEGORIES } from './domain';

export const LoginReq = z.object({ login: z.string().trim().min(1).max(64), password: z.string().min(1).max(200) });
export const ChangePasswordReq = z.object({ oldPassword: z.string().min(1), newPassword: z.string().min(8).max(200) });

export const GrantReq = z.object({
  studentIds: z.array(z.string().min(1)).min(1).max(200),
  direction: z.enum(['ADD', 'DEDUCT']),
  amount: z.number().int().min(1).max(500),
  reason: z.string().trim().min(1).max(60),
  note: z.string().trim().max(200).optional(),
});

export const SealLayerZ = z.object({
  text: z.string().min(1).max(20), x: z.number().min(0).max(1), y: z.number().min(0).max(1),
  size: z.number().min(0.05).max(0.9), angle: z.number().min(-180).max(180), font_id: z.string().min(1),
});
export const SealDesignZ = z.object({
  version: z.literal(1),
  shape: z.enum(['方形', '圆角方形', '圆形', '椭圆形', '长方形']),
  width: z.number().min(22).max(60), height: z.number().min(22).max(60),
  base: z.number().min(2).max(20), relief: z.number().min(0.5).max(4), border: z.number().min(0).max(4),
  engraving: z.enum(['yang', 'yin']), connector: z.literal('qd18-v1'),
  fit_clearance: z.number().min(0.15).max(0.6), square_glyphs: z.boolean(), style: z.string().max(32),
  layers: z.array(SealLayerZ).min(1).max(12),
});
export const DesignSaveReq = z.object({ name: z.string().trim().min(1).max(20), design: SealDesignZ, studentId: z.string().min(1) });

export const TaskCreateReq = z.object({
  studentId: z.string().min(1, '请选学生'), // 学生不登录，老师/管理员代为兑换
  handleModelId: z.string().min(1),
  handleColor: z.string().min(1),
  baseDesignId: z.string().nullable().optional(),
  baseColor: z.string().nullable().optional(),
  quantity: z.number().int().min(1).max(8),
  expectedTotal: z.number().int().min(0), // 前端报价，服务端不一致则 409，避免「看到的价」和「扣的分」不同
});

export const CancelReq = z.object({ reason: z.string().trim().max(200).optional() });
export const ReviewReq = z.object({ decision: z.enum(['approve', 'reject']), reason: z.string().trim().max(200).optional() });
export const IssueReq = z.object({ type: z.enum(['BAD_PRINT', 'BROKEN', 'WRONG_TEXT', 'OTHER']), description: z.string().trim().max(500).optional() });
export const ResolveReq = z.object({ action: z.enum(['reprint', 'refund', 'close']), note: z.string().trim().max(200).optional() });
export const PickupLookupReq = z.object({ code: z.string().regex(/^\d{6}$/) });
export const PickupConfirmReq = z.object({ taskIds: z.array(z.string()).min(1).max(50) });
export const DispatchStartReq = z.object({ taskId: z.string(), printerId: z.string(), bedClearConfirmed: z.literal(true) });

export const AccountCreateReq = z.object({
  login: z.string().trim().min(2).max(32).regex(/^[A-Za-z0-9_.-]+$/),
  displayName: z.string().trim().min(1).max(20),
  role: z.enum(['STUDENT', 'TEACHER', 'ADMIN']),
  classIds: z.array(z.string()).max(20).default([]),
});
export const AccountPatchReq = z.object({
  displayName: z.string().trim().min(1).max(20).optional(),
  role: z.enum(['STUDENT', 'TEACHER', 'ADMIN']).optional(),
  status: z.enum(['ACTIVE', 'DISABLED']).optional(),
  classIds: z.array(z.string()).max(20).optional(),
});
export const PrinterUpsertReq = z.object({
  name: z.string().trim().min(1).max(20), serial: z.string().trim().min(4).max(40),
  lanIp: z.string().trim().regex(/^\d{1,3}(\.\d{1,3}){3}$/), accessCode: z.string().trim().max(32).optional(),
  gatewayId: z.string().min(1),
  driver: z.enum(['LAN', 'SIMULATED']).default('LAN'),
});
export const PricingSaveReq = z.object({
  handle: z.object({ basePoints: z.number().int().min(0).max(1000) }),
  base: z.object({ basePoints: z.number().int().min(0).max(1000), sizeSurcharge: z.array(z.object({ maxSideMm: z.number(), points: z.number().int().min(0) })).min(1) }),
  materialPointsPerGram: z.record(z.number().min(0).max(100)),
});
export const ModelPatchReq = z.object({
  title: z.string().trim().min(1).max(80).optional(),
  category: z.enum(MODEL_CATEGORIES).optional(),
  gradeBand: z.enum(['LOW', 'HIGH', 'BOTH']).optional(),
  points: z.number().int().min(1).max(5000).nullable().optional(),
  licenseNote: z.string().trim().min(1).max(100).optional(),
});
export const BulkPriceReq = z.object({
  ids: z.array(z.string().min(1)).min(1).max(1000),
  mode: z.enum(['set', 'percent', 'rule']),
  value: z.number().finite().default(0),
  commit: z.boolean().optional(),
}).superRefine((b, ctx) => {
  if (b.mode === 'set' && (!Number.isInteger(b.value) || b.value < 1 || b.value > 5000)) ctx.addIssue({ code: 'custom', message: '积分要是 1 到 5000 的整数', path: ['value'] });
  if (b.mode === 'percent' && (b.value < -90 || b.value > 500)) ctx.addIssue({ code: 'custom', message: '涨跌幅度要在 -90% 到 +500% 之间', path: ['value'] });
});
export const SettingsReq = z.object({
  printMode: z.enum(['MANUAL', 'AUTO']).optional(),
  reviewMode: z.enum(['NONE', 'ALL', 'THRESHOLD']).optional(),
  reviewThresholdPoints: z.number().int().min(0).max(100000).optional(),
  teacherDailyGrantLimit: z.number().int().min(0).max(100000).optional(),
  pickupLocation: z.string().max(40).optional(),
  pickupHours: z.string().max(40).optional(),
  printStartFrom: z.string().regex(/^\d\d:\d\d$/).optional(),
  printStartTo: z.string().regex(/^\d\d:\d\d$/).optional(),
  absentAlertDays: z.number().int().min(3).max(120).optional(),
  chargeMakeupLessonCredits: z.boolean().optional(),
  chargeExcusedLessonCredits: z.boolean().optional(),
  chargeAbsentLessonCredits: z.boolean().optional(),
});

/** 埋点（前端批量上报） */
export const TRACK_EVENTS = ['shop_open', 'shop_filter', 'shop_search', 'shop_more', 'model_pick', 'base_step', 'base_choice', 'confirm_view', 'redeem_submit', 'redeem_fail', 'flow_back', 'classroom_open', 'classroom_attendance_saved', 'classroom_completed', 'classroom_failed', 'shop_close', 'model_view_open', 'model_view_close', 'model_card_view', 'shop_touch_swipe', 'shop_browse_depth', 'model_wishlist_action', 'model_customize'] as const;
export const EVENT_SCHEMA_VERSION = 2 as const;
const EVENT_PROP_ALLOWLIST: Record<typeof TRACK_EVENTS[number], readonly string[]> = {
  shop_open: [], shop_close: ['durationSeconds'], shop_filter: ['kind', 'value'], shop_search: ['q', 'results'], shop_more: ['shown'],
  model_pick: ['position', 'tag', 'sort', 'price', 'affordable', 'classmates', 'popular30'],
  base_step: [], base_choice: ['choice'], confirm_view: ['withBase'], redeem_submit: ['total', 'withBase', 'qty'],
  redeem_fail: ['code'], flow_back: ['fromStep'], classroom_open: ['rosterSize'],
  classroom_attendance_saved: ['rosterSize'], classroom_completed: ['durationSeconds', 'rosterSize', 'consumedCredits', 'noValidCredits'],
  classroom_failed: ['rosterSize', 'stage'],
  model_view_open: ['visitNumber'], model_view_close: ['visitNumber', 'durationSeconds'], model_card_view: ['durationSeconds', 'position', 'sort', 'filtered'],
  shop_browse_depth: ['position', 'results', 'sort', 'filtered'],
  model_wishlist_action: ['choice', 'position', 'sort'], model_customize: ['kind', 'value'],
  shop_touch_swipe: ['direction', 'angleDegrees', 'distancePixels', 'speedPixelsPerSecond'],
};
const EVENT_PROP_TYPES: Record<string, 'string' | 'number' | 'boolean'> = {
  direction: 'string', kind: 'string', value: 'string', q: 'string', tag: 'string', sort: 'string', choice: 'string', code: 'string', stage: 'string',
  results: 'number', shown: 'number', position: 'number', price: 'number', classmates: 'number', popular30: 'number', total: 'number', qty: 'number',
  visitNumber: 'number', angleDegrees: 'number', distancePixels: 'number', speedPixelsPerSecond: 'number',
  fromStep: 'number', rosterSize: 'number', durationSeconds: 'number', consumedCredits: 'number', noValidCredits: 'number',
  affordable: 'boolean', withBase: 'boolean', filtered: 'boolean',
};
const directContactLike = /(?:[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}|(?:\+?86[- ]?)?1[3-9]\d{9})/u;
const piiLikeSearch = /(?:[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}|(?:\+?86[- ]?)?1[3-9]\d{9}|(?:\d[\s-]*){8,})/u;
const eventInput = z.object({
  schemaVersion: z.union([z.literal(1), z.literal(2)]).optional(),
  name: z.enum(TRACK_EVENTS),
  sessionId: z.string().refine((value) => /^\d{13}-[A-Za-z0-9_-]{4,20}$/.test(value) || (/^[A-Za-z0-9_-]{8,40}$/.test(value) && !directContactLike.test(value))).optional(),
  modelId: z.string().max(40).optional(),
  // studentId and clientTs from older clients are intentionally ignored.
  studentId: z.string().max(40).optional(),
  ts: z.string().max(40).optional(),
  props: z.record(z.string().max(40), z.union([z.string().max(200), z.number().finite(), z.boolean(), z.null()])).optional(),
}).transform((event) => {
  const props: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(event.props ?? {})) {
    if (!EVENT_PROP_ALLOWLIST[event.name].includes(key) || value == null || typeof value !== EVENT_PROP_TYPES[key]) continue;
    if (typeof value === 'string') {
      if (key === 'q' && piiLikeSearch.test(value)) continue;
      props[key] = value.slice(0, key === 'q' ? 40 : key === 'tag' ? 80 : 60);
    } else props[key] = value;
  }
  return { schemaVersion: event.schemaVersion ?? 1, name: event.name, sessionId: event.sessionId, modelId: event.modelId, props };
});
export const EventsReq = z.object({ events: z.array(eventInput).min(1).max(50) });
