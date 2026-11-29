// 太悦印坊 · 模块功能开关与依赖治理（前后端唯一来源）
import { z } from 'zod';

export const MODULE_KEYS = [
  'points',
  'sealBase',
  'wishlist',
  'schedule',
  'coursePackages',
  'followups',
  'storeAnalytics',
  'onboarding',
  'teacherQuickInterest',
  'classroomExperiment',
  'autoPrint',
] as const;

export type ModuleKey = (typeof MODULE_KEYS)[number];
export type StoreModules = Record<ModuleKey, boolean>;

export const DEFAULT_MODULES: StoreModules = {
  points: true,
  sealBase: true,
  wishlist: true,
  schedule: false,
  coursePackages: false,
  followups: false,
  storeAnalytics: false,
  onboarding: false,
  teacherQuickInterest: false,
  classroomExperiment: false,
  autoPrint: false,
};

export interface ModuleMeta {
  key: ModuleKey;
  name: string;
  group: 'core_optional' | 'store_experience' | 'experiment_print';
  description: string;
  offEffect: string;
  hardRequires: ModuleKey[];
  softDepends: ModuleKey[];
}

export const MODULE_META: ModuleMeta[] = [
  {
    key: 'points',
    name: '系统内积分与登分',
    group: 'core_optional',
    description: '老师在系统内给学生登分、记账本，兑换时按系统余额校验并扣除兑换积分。',
    offEffect: '隐藏门店登分/积分入口，下单自动切为「线下贴纸核销模式」（仅示标价、不校验系统余额）；历史账本保留。',
    hardRequires: [],
    softDepends: [],
  },
  {
    key: 'sealBase',
    name: '印章底座定制（刻字与字体）',
    group: 'core_optional',
    description: '兑换玩具把手时可定制专属姓名印章底座，支持朱文/白文与实时盖印预览。',
    offEffect: '兑换抽屉跳过印章底座定制，仅兑换玩具把手，并隐藏字体管理。',
    hardRequires: [],
    softDepends: [],
  },
  {
    key: 'wishlist',
    name: '学生收藏与心愿目标',
    group: 'core_optional',
    description: '在选品图鉴中为学生收藏喜欢的造型并设为兑换目标（对应实验「形成兑换目标」）。',
    offEffect: '商城隐藏收藏和设目标按钮；若系统积分关闭则仅记心愿造型、不显示「还差 N 分」。',
    hardRequires: [],
    softDepends: ['points'],
  },
  {
    key: 'schedule',
    name: '排课与课堂点名',
    group: 'core_optional',
    description: '门店排课规则、单节课次生成以及老师端「上课」点名考勤流程。',
    offEffect: '隐藏排课/上课入口与首页「今天的课」；自动联动关闭「旧版课堂排版实验」；课包不再自动结课扣课。',
    hardRequires: [],
    softDepends: [],
  },
  {
    key: 'coursePackages',
    name: '课包与课时账本',
    group: 'core_optional',
    description: '学生报名、课包购买/赠送与独立不可变课时流水账本。',
    offEffect: '隐藏课包入口与学生课时余额；若排课开启则结课仅记到课不扣课；实验消课率改为人工台账录入。',
    hardRequires: [],
    softDepends: ['schedule'],
  },
  {
    key: 'followups',
    name: '学生跟进与预警',
    group: 'core_optional',
    description: '缺课预警、课包即将到期提醒与门店跟进工单台账。',
    offEffect: '隐藏跟进入口与首页预警卡片；开启时只按已启用的数据源计算预警。',
    hardRequires: [],
    softDepends: ['schedule', 'coursePackages', 'points'],
  },
  {
    key: 'storeAnalytics',
    name: '门店经营数据看板',
    group: 'store_experience',
    description: '对周老师（店长）开放门店经营统计与报表导出页。',
    offEffect: '仅对门店隐藏数据看板页，不影响前端自动埋点与 TECH 后台数据及实验分析。',
    hardRequires: [],
    softDepends: ['schedule', 'points'],
  },
  {
    key: 'onboarding',
    name: '新手教程与隔离练习模式',
    group: 'store_experience',
    description: '欢迎弹窗、分步操作引导与虚构沙盒练习环境（/practice/*）。',
    offEffect: '隐藏帮助教程与隔离练习入口，不再弹出欢迎遮罩，保持工作台极简纯粹。',
    hardRequires: [],
    softDepends: [],
  },
  {
    key: 'teacherQuickInterest',
    name: '老师端「1 秒记兴趣」快捷入口',
    group: 'experiment_print',
    description: '在门店工作台开放 1 秒记录学生线下对海报/印章产生兴趣的轻量入口，直通实验事件表。',
    offEffect: '门店端零埋点录入按钮，线下观察全部由团队在 TECH 后台「实验数据记录」统一录入。',
    hardRequires: [],
    softDepends: [],
  },
  {
    key: 'classroomExperiment',
    name: '旧版课堂名单排版实验',
    group: 'experiment_print',
    description: '针对老师「上课」点名页的常规/紧凑名单排版 A/B 实验（compact-roster-v1）。',
    offEffect: '隐藏旧排版实验入口，避免与海报消课 A/B 实验混淆。',
    hardRequires: ['schedule'],
    softDepends: [],
  },
  {
    key: 'autoPrint',
    name: '自动连打印机模式（P2S 网关）',
    group: 'experiment_print',
    description: '开启门店网关自动切片与 P2S 直连下发（同步切换 printMode 为 AUTO）。',
    offEffect: '保持手动打印模式（MANUAL）：老师下单后技术员在「打印订单」下载模型手动打印。',
    hardRequires: [],
    softDepends: [],
  },
];

export const MODULE_PRESETS: { id: string; name: string; subtitle: string; modules: StoreModules }[] = [
  {
    id: 'poster_mvp',
    name: '海报实验起步版',
    subtitle: '保留系统登分、印章定制与心愿目标；关闭排课/课包/跟进/练习等重模块，零干扰上线。',
    modules: { ...DEFAULT_MODULES },
  },
  {
    id: 'sticker_minimal',
    name: '纯贴纸极简版',
    subtitle: '关闭系统内登分（切线下贴纸核销），门店只做选品定制下单与发成品。',
    modules: { ...DEFAULT_MODULES, points: false },
  },
  {
    id: 'full_v2',
    name: '全功能教务版',
    subtitle: '开启排课、课包、跟进、门店数据与全部核心兑换功能（保留手动打印）。',
    modules: {
      points: true,
      sealBase: true,
      wishlist: true,
      schedule: true,
      coursePackages: true,
      followups: true,
      storeAnalytics: true,
      onboarding: false,
      teacherQuickInterest: false,
      classroomExperiment: false,
      autoPrint: false,
    },
  },
];

/** 强制校正硬依赖并补全缺失字段 */
export function normalizeModules(input?: Partial<StoreModules> | null, printMode?: 'MANUAL' | 'AUTO'): StoreModules {
  const merged: StoreModules = { ...DEFAULT_MODULES };
  if (input && typeof input === 'object') {
    for (const key of MODULE_KEYS) {
      if (typeof input[key] === 'boolean') merged[key] = input[key]!;
    }
  }
  if (printMode && (input == null || typeof input.autoPrint !== 'boolean')) {
    merged.autoPrint = printMode === 'AUTO';
  }
  // 硬依赖：classroomExperiment 强依赖 schedule
  if (!merged.schedule) {
    merged.classroomExperiment = false;
  }
  return merged;
}

/** 计算变更会产生哪些自动级联与提示 */
export function computeModuleImpact(prev: StoreModules, draft: Partial<StoreModules>): {
  resolved: StoreModules;
  cascadedOff: ModuleKey[];
  warnings: string[];
} {
  const candidate: StoreModules = { ...prev, ...draft };
  const cascadedOff: ModuleKey[] = [];
  const warnings: string[] = [];

  if (!candidate.schedule && candidate.classroomExperiment) {
    candidate.classroomExperiment = false;
    cascadedOff.push('classroomExperiment');
    warnings.push('关闭「排课与课堂点名」将自动关闭强依赖它的「旧版课堂名单排版实验」。');
  }
  if (prev.points && !candidate.points) {
    warnings.push('关闭「系统内积分与登分」后，门店下单将自动切换为「线下贴纸核销模式」，不再校验系统余额。');
  }
  if (prev.schedule && !candidate.schedule && candidate.coursePackages) {
    warnings.push('关闭「排课与课堂点名」后，「课包与课时账本」仍可手动售课/核销，但不再触发结课自动扣课。');
  }
  if (prev.coursePackages && !candidate.coursePackages && candidate.schedule) {
    warnings.push('关闭「课包与课时账本」后，老师点名结课将只记录到课状态，不再自动扣减课时。');
  }

  return { resolved: normalizeModules(candidate), cascadedOff, warnings };
}

export const ModulesPatchReq = z.object(
  Object.fromEntries(MODULE_KEYS.map((k) => [k, z.boolean().optional()])) as Record<ModuleKey, z.ZodOptional<z.ZodBoolean>>,
).strict();
