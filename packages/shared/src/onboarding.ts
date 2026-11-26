export type OnboardingStep = {
  id: string;
  chapter: string;
  title: string;
  detail: string;
  path: string;
  kind: 'read' | 'action';
  target?: string;
};

export const ONBOARDING_VERSION = 2;
export type OnboardingRole = 'TEACHER' | 'ADMIN';

export const TEACHER_GUIDE: OnboardingStep[] = [
  { id: 'teacher-workbench', chapter: '工作台与课堂', title: '认识老师工作台', detail: '工作台集中显示课堂入口、登分、帮兑换和待交付成品。学生不登录平台，由老师协助操作。', path: '/t', kind: 'read', target: 'teacher-workbench' },
  { id: 'teacher-classes', chapter: '工作台与课堂', title: '找到班级和学生', detail: '在课堂页查看你负责班级的学生名单；只能访问已分配给你的班级。', path: '/t/classroom', kind: 'read', target: 'teacher-classroom' },
  { id: 'teacher-schedule', chapter: '工作台与课堂', title: '查看课程安排', detail: '从课堂页按日期查看已安排的课堂。名单来自课程实例和当时的班级关系。', path: '/t/classroom', kind: 'read', target: 'teacher-classroom' },
  { id: 'teacher-attendance', chapter: '工作台与课堂', title: '进入课堂并记录到课', detail: '进入课堂加载应到名单，再按实际情况标记到课、请假、缺课或补课；修正已结束课堂时保留原因和历史。', path: '/t/classroom', kind: 'action', target: 'teacher-attendance' },
  { id: 'teacher-batch-points', chapter: '积分与纠错', title: '按课堂表现批量登分', detail: '只选择实际参与奖励的学生，可统一设置分值和原因。登分不替代到课或消课。', path: '/t/points', kind: 'action', target: 'teacher-points' },
  { id: 'teacher-extra-points', chapter: '积分与纠错', title: '给个别学生额外奖励', detail: '重新选择对应学生并记录真实奖励原因；积分流水会记录操作老师。', path: '/t/points', kind: 'action', target: 'teacher-points' },
  { id: 'teacher-single-points', chapter: '积分与纠错', title: '单独为学生登分', detail: '名单中可以只选一位学生完成奖励。额度受门店规则限制。', path: '/t/points', kind: 'action', target: 'teacher-points' },
  { id: 'teacher-points-history', chapter: '积分与纠错', title: '了解积分记录与纠错', detail: '老师端会显示本次发放结果；完整积分流水由管理员查看。发现错误时反馈课堂和学生，由管理员按流程冲正，不要重复提交来抵消错误。', path: '/t/points', kind: 'read', target: 'teacher-points' },
  { id: 'teacher-shop', chapter: '心愿与兑换', title: '浏览作品商城', detail: '按年级、分类和搜索结果帮学生挑选作品；价格和可兑换状态以页面实时显示为准。', path: '/t/print', kind: 'read', target: 'teacher-catalog' },
  { id: 'teacher-favorite', chapter: '心愿与兑换', title: '保存学生喜欢的作品', detail: '先选择学生，再收藏其主动挑选的作品。收藏不会扣积分或生成订单。', path: '/t/print', kind: 'action', target: 'teacher-catalog' },
  { id: 'teacher-goal', chapter: '心愿与兑换', title: '设置或更换心愿目标', detail: '心愿可以随时更换或取消；页面显示真实积分、商品价格和差额。', path: '/t/print', kind: 'action', target: 'teacher-catalog' },
  { id: 'teacher-redemption', chapter: '心愿与兑换', title: '协助学生提交兑换', detail: '确认学生、作品、定制内容和积分后提交；系统会预留积分并生成可追溯订单。', path: '/t/print', kind: 'action', target: 'teacher-catalog' },
  { id: 'teacher-seal-design', chapter: '心愿与兑换', title: '定制印章样式', detail: '根据学生选择调整文字、字体、边框和颜色，并在提交前检查预览。', path: '/t/print', kind: 'action', target: 'teacher-catalog' },
  { id: 'teacher-order-review', chapter: '生产与交付', title: '核对兑换订单', detail: '订单保留作品、价格版本和操作老师，可从任务列表查看当前状态。', path: '/t/tasks', kind: 'read', target: 'teacher-tasks' },
  { id: 'teacher-print-status', chapter: '生产与交付', title: '查看打印进度', detail: '识别排队、准备、打印、完成和异常状态；不确定设备状态时先检查，不要重复启动。', path: '/t/tasks', kind: 'read', target: 'teacher-tasks' },
  { id: 'teacher-cancel-issue', chapter: '生产与交付', title: '反馈问题或申请取消', detail: '打开对应订单详情提交问题或取消申请；正式退款由管理员按权限处理。', path: '/t/tasks', kind: 'action', target: 'teacher-tasks' },
  { id: 'teacher-handoff', chapter: '生产与交付', title: '登记成品交付', detail: '确认成品交到正确学生手中后再登记交付，避免把打印完成误记为已交付。', path: '/t/handout', kind: 'action', target: 'teacher-handoff' },
  { id: 'teacher-help', chapter: '生产与交付', title: '使用帮助和新手引导', detail: '按任务分段学习；在学习中心查看所有章节、恢复进度或重新学习。', path: '/t/help', kind: 'read', target: 'teacher-help-center' },
];

export const ADMIN_GUIDE: OnboardingStep[] = [
  { id: 'admin-workbench', chapter: '日常管理', title: '使用管理员工作台', detail: '先看今天需要处理的课堂、打印异常和待交付事项，再从待办进入对应页面。', path: '/a', kind: 'read', target: 'admin-workbench' },
  { id: 'admin-settings', chapter: '日常管理', title: '检查门店基础设置', detail: '账号与设置页面维护门店规则。修改前确认积分额度、时区和生产参数适用于本门店。', path: '/a/accounts?tab=settings', kind: 'action', target: 'admin-settings' },
  { id: 'admin-teacher-account', chapter: '学生、老师与班级', title: '创建老师账号', detail: '使用独立账号并按最小需要分配班级；首次登录后由老师设置自己的密码。', path: '/a/accounts?tab=people', kind: 'action', target: 'admin-people' },
  { id: 'admin-student-create', chapter: '学生、老师与班级', title: '创建学生资料', detail: '只记录开展教学所需的信息。学生不登录平台，日常操作由老师协助。', path: '/a/accounts?tab=people', kind: 'action', target: 'admin-people' },
  { id: 'admin-student-import', chapter: '学生、老师与班级', title: '批量导入学生', detail: '先预览列名、必填项和重复项；确认无错误后再导入，并核对新增人数。', path: '/a/accounts?tab=people', kind: 'action', target: 'admin-people' },
  { id: 'admin-classes', chapter: '学生、老师与班级', title: '创建和管理班级', detail: '维护班级、学生成员和负责老师；成员调整保留历史关系。', path: '/a/accounts?tab=classes', kind: 'action', target: 'admin-classes' },
  { id: 'admin-class-schedule', chapter: '课程、课包与消课', title: '设置班级固定排课', detail: '按门店时区设置每周时段和有效日期；修改规则不改写历史课堂。', path: '/a/schedule', kind: 'action', target: 'admin-schedule' },
  { id: 'admin-student-schedule', chapter: '课程、课包与消课', title: '设置学生个人排课', detail: '可为学生设置独立时段或额外课程；检查与班级时段的冲突提示。', path: '/a/schedule', kind: 'action', target: 'admin-schedule' },
  { id: 'admin-schedule-changes', chapter: '课程、课包与消课', title: '处理调课、请假和补课', detail: '让排课规则和实际课堂保持分开；补课应有明确课堂记录。', path: '/a/schedule', kind: 'read', target: 'admin-schedule' },
  { id: 'admin-packages', chapter: '课程、课包与消课', title: '记录报名和课包', detail: '记录真实报名、购买及赠送课时、实付金额和有效期；没有凭据的信息留空。', path: '/a/courses', kind: 'action', target: 'admin-packages' },
  { id: 'admin-credit-correction', chapter: '课程、课包与消课', title: '查看并纠正课时流水', detail: '余额从不可变课时流水计算。修正通过冲正或调整并写明原因。', path: '/a/courses', kind: 'action', target: 'admin-packages' },
  { id: 'admin-student-profile', chapter: '档案与经营', title: '查看学生动态档案', detail: '从上课记录进入学生动态档案，检查课程、课包、到课、积分和订单时间线。', path: '/a/data?tab=classes', kind: 'read', target: 'admin-profiles' },
  { id: 'admin-teacher-profile', chapter: '档案与经营', title: '查看教师动态档案', detail: '核对教师当前和历史负责关系；统计按课堂发生时的关系归属。', path: '/a/accounts?tab=people', kind: 'read', target: 'admin-teacher-profile' },
  { id: 'admin-points-rules', chapter: '学习激励', title: '检查积分规则和额度', detail: '积分激励要基于真实学习表现；不要把积分当成到课或消课事实。', path: '/a/points', kind: 'read', target: 'admin-points' },
  { id: 'admin-catalog', chapter: '学习激励', title: '维护作品和模型', detail: '核对模型来源、授权、文件和可生产状态后再上架。', path: '/a/catalog', kind: 'action', target: 'admin-catalog' },
  { id: 'admin-pricing', chapter: '学习激励', title: '调整商品价格', detail: '定价变更会影响后续兑换，历史订单仍保留当时的价格版本。', path: '/a/catalog?tab=pricing', kind: 'action', target: 'admin-catalog' },
  { id: 'admin-redemption-orders', chapter: '生产与交付', title: '查看兑换订单', detail: '从订单确认学生、作品、操作老师和价格快照。', path: '/a/print', kind: 'read', target: 'admin-print' },
  { id: 'admin-print-tasks', chapter: '生产与交付', title: '管理打印任务', detail: '按任务状态安排生产。未检查设备就绪状态前不要启动真实打印。', path: '/a/print', kind: 'read', target: 'admin-print' },
  { id: 'admin-printers', chapter: '生产与交付', title: '检查打印机和网关', detail: '区分模拟设备与真实设备；技术连接问题交由 TECH_OWNER 处理。', path: '/a/printers', kind: 'action', target: 'admin-printers' },
  { id: 'admin-print-issue', chapter: '生产与交付', title: '处理打印异常', detail: '根据真实设备和任务记录选择重打、退款或关闭，并留下处理原因。', path: '/a/print?tab=problem', kind: 'action', target: 'admin-print' },
  { id: 'admin-delivery', chapter: '生产与交付', title: '登记成品交付', detail: '打印完成和交付是两个状态；确认交给正确学生后再登记。', path: '/a/pickup', kind: 'action', target: 'admin-pickup' },
  { id: 'admin-attendance-analysis', chapter: '数据与跟进', title: '查看到课和消课分析', detail: '指标区分已完成课堂、到课记录和有效课时流水；未来课程不计入缺课。', path: '/a/data?tab=classes', kind: 'read', target: 'admin-data' },
  { id: 'admin-student-followup', chapter: '数据与跟进', title: '跟进需要关注的学生', detail: '查看触发依据，记录实际行动、结果和下次安排；把后续变化作为观察而非因果结论。', path: '/a/followups', kind: 'action', target: 'admin-followups' },
  { id: 'admin-data-export', chapter: '数据与跟进', title: '使用数据中心和导出', detail: '先选合理的日期范围。导出会留审计记录，表格内容需要妥善保存。', path: '/a/data', kind: 'action', target: 'admin-data' },
  { id: 'admin-security', chapter: '账号、安全与帮助', title: '检查账号权限与审计', detail: '老师只能查看授权教学范围；管理员专属档案、财务和经营数据不得通过分享链接外泄。', path: '/a/accounts?tab=audit', kind: 'read', target: 'admin-audit' },
  { id: 'admin-help', chapter: '账号、安全与帮助', title: '继续学习帮助内容', detail: '按当前任务分段学习。学习中心区分已阅读内容与已验证的实际操作。', path: '/a/help', kind: 'read', target: 'admin-help-center' },
];

/** Match a successful business request to the lesson it demonstrates. The API
 * still verifies the actual persisted evidence and the actor's role. */
export function onboardingStepsForOperation(role: OnboardingRole | null, method: string, path: string, body?: unknown, result?: any): string[] {
  if (!role) return [];
  const verb = method.toUpperCase(), route = path.split('?')[0].replace(/\/$/, ''), payload = body && typeof body === 'object' ? body as Record<string, any> : {};
  if (role === 'TEACHER') {
    if (verb === 'POST' && /^\/teacher\/sessions\/[^/]+\/attendance$/.test(route)) return ['teacher-attendance'];
    if (verb === 'POST' && route === '/points/grants') {
      const count = Array.isArray(payload.studentIds) ? payload.studentIds.length : 0;
      return count > 1 ? ['teacher-batch-points'] : count === 1 ? ['teacher-extra-points', 'teacher-single-points'] : [];
    }
    if (verb === 'POST' && route === '/wishlist') return ['teacher-favorite'];
    if (verb === 'POST' && /^\/wishlist\/[^/]+\/goal$/.test(route)) return ['teacher-goal'];
    if (verb === 'POST' && route === '/tasks') return payload.baseDesignId ? ['teacher-redemption', 'teacher-seal-design'] : ['teacher-redemption'];
    if (verb === 'POST' && /^\/tasks\/[^/]+\/issues$/.test(route)) return ['teacher-cancel-issue'];
    if (verb === 'POST' && /^\/tasks\/[^/]+\/cancel$/.test(route)) return ['teacher-cancel-issue'];
    if (verb === 'POST' && route === '/tasks/pickups/confirm') return ['teacher-handoff'];
    return [];
  }
  if (verb === 'PUT' && route === '/admin/settings') return ['admin-settings'];
  if (verb === 'POST' && route === '/admin/accounts') {
    return payload.role === 'TEACHER' ? ['admin-teacher-account'] : payload.role === 'STUDENT' ? ['admin-student-create'] : [];
  }
  if (verb === 'POST' && route === '/admin/accounts/import') return Array.isArray(result?.created) && result.created.length ? ['admin-student-import'] : [];
  if (verb === 'POST' && route === '/admin/classes') return ['admin-classes'];
  if (verb === 'POST' && route === '/admin/schedule-rules') return payload.classId ? ['admin-class-schedule'] : payload.studentId ? ['admin-student-schedule'] : [];
  if (verb === 'POST' && route === '/admin/courses/packages') return ['admin-packages'];
  if (verb === 'POST' && /^\/admin\/courses\/packages\/[^/]+\/entries$/.test(route) && ['ADJUSTMENT', 'REVERSAL', 'REFUND'].includes(String(payload.kind))) return ['admin-credit-correction'];
  if (verb === 'POST' && route === '/points/grants') return ['admin-points-rules'];
  if ((verb === 'POST' && /^\/admin\/models(?:\/[^/]+(?:\/file|\/list|\/unlist|\/validate|\/cover)?)?$/.test(route)) || (verb === 'PATCH' && /^\/admin\/models\/[^/]+$/.test(route))) return ['admin-catalog'];
  if (verb === 'PUT' && route === '/admin/pricing') return ['admin-pricing'];
  if ((verb === 'POST' || verb === 'PATCH') && /^\/admin\/printers(?:\/[^/]+(?:\/[^/]+)?)?$/.test(route)) return ['admin-printers'];
  if (verb === 'POST' && /^\/admin\/tasks\/[^/]+\/resolve$/.test(route)) return ['admin-print-issue'];
  if (verb === 'POST' && route === '/tasks/pickups/confirm') return ['admin-delivery'];
  if (verb === 'POST' && route === '/admin/followups') return ['admin-student-followup'];
  if (verb === 'GET' && (route === '/admin/analytics/export' || route === '/admin/reports/export')) return ['admin-data-export'];
  return [];
}
