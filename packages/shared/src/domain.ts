// 太悦印坊 · 领域常量与状态机（前后端共用，唯一来源）

/** TECH：平台开发者 / 技术员，只用「技术员后台」接订单、调试；不归门店管理员管 */
export const ROLES = ['STUDENT', 'TEACHER', 'ADMIN', 'TECH'] as const;
export type Role = (typeof ROLES)[number];

export const TASK_STATUSES = [
  'PENDING_REVIEW', 'QUEUED', 'PREPARING', 'READY', 'STARTING', 'PRINTING', 'PAUSED',
  'COMPLETED', 'PICKED_UP', 'EXCEPTION', 'CANCELLED', 'REJECTED', 'CLOSED',
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export type TaskEvent =
  | 'approve' | 'reject' | 'cancel' | 'prepare' | 'prepared' | 'prepare_failed'
  | 'start' | 'started' | 'start_failed' | 'pause' | 'resume' | 'finish' | 'fail'
  | 'pickup' | 'resolve'
  /** 人工打印：技术员在后台点「开始打印」（不连打印机） */
  | 'manual_start';

/** 显式迁移表：任何接口只能通过事件改变状态。 */
export const TASK_TRANSITIONS: Record<TaskStatus, Partial<Record<TaskEvent, TaskStatus>>> = {
  PENDING_REVIEW: { approve: 'QUEUED', reject: 'REJECTED', cancel: 'CANCELLED' },
  QUEUED: { prepare: 'PREPARING', cancel: 'CANCELLED', manual_start: 'PRINTING' },
  PREPARING: { prepared: 'READY', prepare_failed: 'EXCEPTION', cancel: 'CANCELLED', manual_start: 'PRINTING' },
  READY: { start: 'STARTING', cancel: 'CANCELLED', prepare: 'PREPARING', manual_start: 'PRINTING' },
  STARTING: { started: 'PRINTING', start_failed: 'EXCEPTION' },
  PRINTING: { pause: 'PAUSED', finish: 'COMPLETED', fail: 'EXCEPTION' },
  PAUSED: { resume: 'PRINTING', fail: 'EXCEPTION' },
  COMPLETED: { pickup: 'PICKED_UP' },
  PICKED_UP: {},
  EXCEPTION: { resolve: 'CLOSED' },
  CANCELLED: {}, REJECTED: {}, CLOSED: {},
};

export function nextStatus(from: TaskStatus, ev: TaskEvent): TaskStatus | null {
  return TASK_TRANSITIONS[from]?.[ev] ?? null;
}

/** 已冻结积分但尚未扣除的状态（取消即释放）。 */
export const HELD_STATUSES: TaskStatus[] = ['PENDING_REVIEW', 'QUEUED', 'PREPARING', 'READY', 'STARTING'];
/** 打印机上正在占用的状态。 */
export const ACTIVE_ON_PRINTER: TaskStatus[] = ['STARTING', 'PRINTING', 'PAUSED'];

/** 老师看到的 5 种状态（+问题、取消）。学生不登录。 */
export type FriendlyStatus = 'wait' | 'queue' | 'print' | 'ready' | 'gone' | 'oops' | 'cancelled';
export function friendlyStatus(s: TaskStatus): FriendlyStatus {
  switch (s) {
    case 'PENDING_REVIEW': return 'wait';
    case 'QUEUED': case 'PREPARING': case 'READY': return 'queue';
    case 'STARTING': case 'PRINTING': case 'PAUSED': return 'print';
    case 'COMPLETED': return 'ready';
    case 'PICKED_UP': return 'gone';
    case 'EXCEPTION': return 'oops';
    default: return 'cancelled';
  }
}
export const FRIENDLY_LABEL: Record<FriendlyStatus, string> = {
  wait: '等老师同意', queue: '等着做', print: '正在做', ready: '做好了', gone: '已交给学生',
  oops: '出了点问题，管理员在处理', cancelled: '已取消',
};
export const ADMIN_STATUS_LABEL: Record<TaskStatus, string> = {
  PENDING_REVIEW: '待审核', QUEUED: '排队中', PREPARING: '准备中', READY: '待开始', STARTING: '启动中',
  PRINTING: '打印中', PAUSED: '已暂停', COMPLETED: '待交给学生', PICKED_UP: '已交给学生', EXCEPTION: '有问题',
  CANCELLED: '已取消', REJECTED: '已驳回', CLOSED: '已结束',
};

export const PRINTER_STATUSES = ['OFFLINE', 'IDLE', 'RESERVED', 'PRINTING', 'PAUSED', 'NEEDS_BED_CLEAR', 'ERROR', 'MAINTENANCE'] as const;
export type PrinterStatus = (typeof PRINTER_STATUSES)[number];
export const PRINTER_LABEL: Record<PrinterStatus, string> = {
  OFFLINE: '连不上', IDLE: '空着', RESERVED: '准备开始', PRINTING: '正在打印', PAUSED: '暂停了',
  NEEDS_BED_CLEAR: '等着清理', ERROR: '出故障了', MAINTENANCE: '在修',
};

export const LEDGER_KINDS = ['GRANT', 'DEDUCT', 'HOLD', 'RELEASE', 'CAPTURE', 'REFUND', 'REVERSAL'] as const;
export type LedgerKind = (typeof LEDGER_KINDS)[number];

export const COLORS: { id: string; name: string; hex: string; material: 'PLA' | 'PETG' }[] = [
  { id: 'red', name: '红色', hex: '#D23B32', material: 'PLA' },
  { id: 'orange', name: '橙色', hex: '#F29A1F', material: 'PLA' },
  { id: 'black', name: '黑色', hex: '#2A2A2A', material: 'PLA' },
  { id: 'white', name: '白色', hex: '#F4EEDF', material: 'PLA' },
  { id: 'green', name: '绿色', hex: '#3E9F2B', material: 'PLA' },
  { id: 'blue', name: '蓝色', hex: '#1A8FD6', material: 'PLA' },
];
export const colorById = (id: string) => COLORS.find((c) => c.id === id);

export const ISSUE_TYPES = [
  { id: 'BAD_PRINT', label: '没做好' },
  { id: 'BROKEN', label: '断了 / 坏了' },
  { id: 'WRONG_TEXT', label: '字不对' },
  { id: 'OTHER', label: '其他' },
] as const;

/** 打印机故障/失败原因 → 人话 */
export function humanFailure(code: string | null | undefined): string {
  if (!code) return '原因未知';
  const map: Record<string, string> = {
    PREPARE_FAILED: '生成模型或切片失败',
    PREPARE_TIMEOUT: '准备太久没有完成',
    START_TIMEOUT: '发出开始指令后打印机没有回应',
    START_REJECTED: '打印机拒绝开始',
    PRINT_FAILED: '打印到一半失败了',
    STOPPED_BY_ADMIN: '管理员停止了打印',
    ISSUE_REPORTED: '老师反馈了问题',
    NOZZLE_CLOG: '喷头堵了',
    FILAMENT_RUNOUT: '料用完了',
    MISSING_GLYPH: '字体里缺字',
    TEXT_CLIPPED: '有字超出印面',
  };
  return map[code] ?? code;
}

// ---------- 把手库（MakerWorld 清单导入）----------
/** 把手分类：导入时按名称关键词自动归类，管理员可改 */
export const MODEL_CATEGORIES = ['动物', '恐龙和龙', '交通和太空', '机关玩具', '摆件'] as const;
export type ModelCategory = (typeof MODEL_CATEGORIES)[number];
/** 适合的年级档（来自清单「年级档」列） */
export const GRADE_BANDS = [
  { id: 'LOW', label: '1-2年级' },
  { id: 'HIGH', label: '4-6年级' },
  { id: 'BOTH', label: '两档都适合' },
] as const;
export type GradeBand = (typeof GRADE_BANDS)[number]['id'];
export const gradeLabel = (g: string | null | undefined) => GRADE_BANDS.find((b) => b.id === g)?.label ?? '两档都适合';
/** 老师按年级筛：选 1-2 年级时也包含「两档都适合」 */
export const gradeMatches = (band: string | null | undefined, want: 'LOW' | 'HIGH' | 'ALL') => want === 'ALL' || band === want || band === 'BOTH' || !band;

// ---------- 给老师、门店看的模型名：去掉 MakerWorld 标题里的打印说明 ----------
const PRINT_NOTES = [
  /3d\s*打印/gi, /一体成型/g, /[可已]?(一体|分件|拆件|多色|单色|分色)(打印)?版?/g, /可打印/g, /打印版?/g, /多部件/g,
  /(无需|免|no)\s*ams/gi, /\bams\b/gi, /无(需)?支撑/g, /无需胶水(组装)?/g, /层纹消失术/g, /(双)?配置/g, /\d+(\.\d+)?\s*(h|g|小时|克)\b/gi,
];
/** 「瞅你鸭 小黄鸭 无需AMS 分件打印」→「瞅你鸭 小黄鸭」。只给技术员看原名。 */
export function displayTitle(t: string): string {
  let s = t.split(/[|｜]/)[0].replace(/[（(【\[][^）)】\]]*[）)】\]]/g, ' ').split(/\s*[-—–]+\s*/)[0];
  s = s.split(/[，,：:！!~～]/)[0];
  for (const r of PRINT_NOTES) s = s.replace(r, ' ');
  s = s.replace(/[&、/+]+/g, ' ').split(/\s+/).filter((w) => w && !['可', '已', '版', '的'].includes(w)).join(' ');
  return s.length >= 2 ? s : (t.split(/[|｜（(【\[]/)[0].trim() || t);
}
