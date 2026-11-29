import { ReactNode, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { logout, useMe, useModules } from '../lib/auth';
import { Avatar, Icon, Mascot, Modal, Toast } from './ui';

type NavItem = { to: string; icon: string; label: string; end?: boolean; badge?: number; badgeTone?: 'red' | 'amber' | 'green' };
type NavGroup = { title?: string; items: NavItem[] };

/**
 * 统一响应式工作台壳层：
 * - TECH：单一完整控制台（彻底取消「进入门店后台 / 回技术后台」双壳切换与 .rootbar）
 * - ADMIN（周老师）& TEACHER：共用同一套门店工作台，各自实名账号登录精确归因，周老师多见店长管理 Tab
 * - 所有可选模块按 TECH 后台 `modules` 开关实时动态显隐
 */
export function ConsoleShell({ children, practice = false }: { children: ReactNode; practice?: boolean }) {
  const me = useMe();
  const modules = useModules();
  const loc = useLocation();
  const [quickInterestOpen, setQuickInterestOpen] = useState(false);
  const [toast, setToast] = useState<{ m: string; ok: boolean } | null>(null);

  const isTech = me.role === 'TECH';
  const isAdmin = me.role === 'ADMIN';
  const isStoreAdmin = isAdmin || isTech;

  const todayQ = useQuery({
    queryKey: ['today'],
    queryFn: () => api<any>('/admin/today'),
    refetchInterval: 30_000,
    enabled: !practice && isStoreAdmin,
  });
  const ordersQ = useQuery({
    queryKey: ['orders', 'counts'],
    queryFn: () => api<{ counts: Record<string, number> }>('/tech/orders?tab=new'),
    refetchInterval: 30_000,
    enabled: !practice && isTech,
  });
  const readyTasksQ = useQuery({
    queryKey: ['tasks', 'ready-count'],
    queryFn: () => api<{ items: any[] }>('/tasks?status=COMPLETED&limit=50'),
    refetchInterval: 30_000,
    enabled: !practice && !isStoreAdmin,
  });

  if (practice) {
    return (
      <div className="ty adminshell">
        <main className="adminmain" style={{ maxWidth: 1200, width: '100%', margin: '0 auto' }}>{children}</main>
      </div>
    );
  }

  const orderCounts = ordersQ.data?.counts ?? {};
  const orderBadge = (orderCounts.new ?? 0) + (orderCounts.problem ?? 0);
  const pickupBadge = isStoreAdmin ? (todayQ.data?.todo?.pickup ?? 0) : (readyTasksQ.data?.items?.length ?? 0);

  const groups: NavGroup[] = [];

  if (isTech) {
    // TECH 统一单壳分组导航
    groups.push({
      title: '生产与交付',
      items: [
        { to: '/tech/orders', icon: 'list', label: '打印订单', badge: orderBadge, badgeTone: orderCounts.problem ? 'red' : 'amber' },
        ...(modules.autoPrint ? [
          { to: '/tech/print', icon: 'printer', label: '自动打印调度' },
          { to: '/tech/printers', icon: 'wrench', label: '打印机和网关' },
        ] : []),
        { to: '/tech/settings', icon: 'gear', label: '打印设置' },
      ],
    });
    groups.push({
      title: '实验与数据',
      items: [
        { to: '/tech/experiment-logs', icon: 'chart', label: '实验数据记录' },
        { to: '/tech/posters', icon: 'upload', label: '海报素材库' },
        { to: '/a/data', icon: 'chart', label: '数据看板' },
        ...(modules.classroomExperiment ? [{ to: '/tech/experiments', icon: 'chart', label: '课堂排版实验' }] : []),
      ],
    });
    groups.push({
      title: '门店工作台',
      items: [
        { to: '/store/redeem', icon: 'cube', label: '选品下单' },
        { to: '/store/delivery', icon: 'gift', label: '订单与发放', badge: pickupBadge, badgeTone: 'green' },
        ...(modules.points ? [{ to: '/store/points', icon: 'coins', label: '给学生登分' }] : []),
        { to: '/a/students', icon: 'user', label: '班级与学生' },
        { to: '/a/catalog', icon: 'cube', label: '商品与图鉴' },
        ...(modules.points ? [{ to: '/a/points', icon: 'coins', label: '积分流水' }] : []),
        ...(modules.schedule ? [{ to: '/a/schedule', icon: 'clock', label: '排课' }] : []),
        ...(modules.coursePackages ? [{ to: '/a/courses', icon: 'list', label: '课包' }] : []),
        ...(modules.followups ? [{ to: '/a/followups', icon: 'alert', label: '跟进' }] : []),
        { to: '/a', icon: 'home', label: '门店今天', end: true },
      ],
    });
    groups.push({
      title: '平台治理',
      items: [
        { to: '/tech/modules', icon: 'gear', label: '功能开关' },
        { to: '/a/accounts', icon: 'users', label: '账号与设置' },
        { to: '/tech/accounts', icon: 'users', label: '技术员账号' },
      ],
    });
  } else {
    // 门店统一工作台：周老师（ADMIN）与任课老师（TEACHER）共用同一套核心工作流（登分排首位）
    groups.push({
      title: '日常操作',
      items: [
        ...(modules.points ? [{ to: '/store/points', icon: 'coins', label: '给学生登分' }] : []),
        { to: '/store/redeem', icon: 'cube', label: '选品下单' },
        { to: '/store/delivery', icon: 'gift', label: '订单与发放', badge: pickupBadge, badgeTone: 'green' },
        { to: isAdmin ? '/a/students' : '/t/students', icon: 'user', label: '班级与学生' },
        ...(modules.schedule && !isAdmin ? [{ to: '/t/classroom', icon: 'clock', label: '今天上课' }] : []),
      ],
    });
    if (isAdmin) {
      const storeManage: NavItem[] = [
        { to: '/a/catalog', icon: 'cube', label: '商品与定价' },
        ...(modules.points ? [{ to: '/a/points', icon: 'coins', label: '积分流水' }] : []),
        ...(modules.schedule ? [{ to: '/a/schedule', icon: 'clock', label: '排课' }] : []),
        ...(modules.coursePackages ? [{ to: '/a/courses', icon: 'list', label: '课包' }] : []),
        ...(modules.followups ? [{ to: '/a/followups', icon: 'alert', label: '跟进' }] : []),
        ...(modules.storeAnalytics ? [{ to: '/a/data', icon: 'chart', label: '经营数据' }] : []),
        { to: '/a/accounts', icon: 'users', label: '人员与设置' },
        ...(modules.onboarding ? [{ to: '/a/help', icon: 'help', label: '帮助' }] : []),
      ];
      groups.push({ title: '店长管理', items: storeManage });
    }
  }

  // 移动端底部快捷 Tab（登分首位，最多 4 个业务入口 + 我的）
  const mobileTabs: NavItem[] = isTech
    ? [
        { to: '/tech/orders', icon: 'list', label: '订单', badge: orderBadge },
        { to: '/tech/experiment-logs', icon: 'chart', label: '实验' },
        { to: '/store/points', icon: 'coins', label: '登分' },
        { to: '/tech/modules', icon: 'gear', label: '开关' },
      ]
    : [
        ...(modules.points ? [{ to: '/store/points', icon: 'coins', label: '登分' }] : []),
        { to: '/store/redeem', icon: 'cube', label: '选品' },
        { to: '/store/delivery', icon: 'gift', label: '发放', badge: pickupBadge },
        { to: isAdmin ? '/a/students' : '/t/students', icon: 'user', label: '学生' },
      ];

  const roleBadge = isTech ? 'TECH' : isAdmin ? '店长' : '老师';
  const profilePath = isTech ? '/tech/me' : '/me';

  return (
    <div className="ty shell-root">
      <aside className="side" aria-label="主导航">
        <div className="side-brand">
          <div className="row" style={{ gap: 10 }}>
            <Mascot s={34} />
            <div className="col" style={{ gap: 1 }}>
              <b className="brand-title">太悦印坊</b>
              <span className="brand-sub">{isTech ? '技术与运营控制台' : '3D 印章工作台'}</span>
            </div>
          </div>
          <span className={`pill ${isTech ? 'p-cinnabar' : isAdmin ? 'p-amber' : 'p-gray'}`} style={{ height: 24, fontSize: 11.5 }}>{roleBadge}</span>
        </div>

        <div className="side-scroll">
          {groups.map((g, gi) => (
            <div key={gi} className="navgroup">
              {g.title && <div className="navgroup-t">{g.title}</div>}
              {g.items.map((n) => (
                <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => `nav${isActive ? ' on' : ''}`}>
                  <Icon n={n.icon} s={19} />
                  <span style={{ flex: 1 }}>{n.label}</span>
                  {n.badge ? (
                    <span className={`pill ${n.badgeTone === 'red' ? 'p-red' : n.badgeTone === 'green' ? 'p-bam' : 'p-amber'}`} style={{ height: 22, padding: '0 8px', fontSize: 12 }}>
                      {n.badge}
                    </span>
                  ) : null}
                </NavLink>
              ))}
            </div>
          ))}
        </div>

        <div className="side-footer">
          <Link to={profilePath} className="actor-chip" title="查看个人账号与修改密码">
            <Avatar name={me.displayName} s={32} />
            <div className="col" style={{ flex: 1, minWidth: 0, gap: 1 }}>
              <b style={{ fontSize: 13.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{me.displayName}</b>
              <span className="note" style={{ fontSize: 11.5 }}>当前操作人 · {me.login}</span>
            </div>
          </Link>
          <button className="iconbtn" title="切换账号 / 退出登录" aria-label="退出登录" onClick={logout}>
            <Icon n="logout" s={18} />
          </button>
        </div>
      </aside>

      <div className="shell-main">
        {/* 顶栏：明确展示当前实名操作老师，防止公用设备串人；支持 1 秒记兴趣快捷入口 */}
        <header className="shell-topbar">
          <div className="row" style={{ gap: 8 }}>
            <span className="mobile-brand"><Mascot s={26} /><b>太悦印坊</b></span>
            {!modules.points && <span className="pill p-amber" style={{ fontSize: 12 }}>线下贴纸核销模式</span>}
          </div>
          <div className="row" style={{ gap: 8, marginLeft: 'auto' }}>
            {!isTech && modules.teacherQuickInterest && (
              <button className="btn btn-w btn-sm topbar-quick-btn" onClick={() => setQuickInterestOpen(true)}>
                <span className="hide-xs">+ 1 秒记兴趣</span>
                <span className="show-xs">+ 兴趣</span>
              </button>
            )}
            <div className="operator-pill" title="所有操作与数据均归因于当前登录账号">
              <span className="dot-live" />
              <span className="hide-xs">当前操作：</span>
              <b>{me.displayName}</b>
              <button className="link" style={{ fontSize: 12.5, marginLeft: 4 }} onClick={logout}>切号</button>
            </div>
          </div>
        </header>

        <main className="adminmain">
          {isTech && modules.autoPrint && todayQ.data && !todayQ.data.gatewayOnline && (
            <div className="callout callout-red" role="alert">
              <Icon n="wifi" s={18} />
              <span>自动打印模式下门店网关未在线，打印指令暂无法下发，请检查门店主机与网络。</span>
            </div>
          )}
          <div className="page-in" key={loc.pathname}>{children}</div>
        </main>
      </div>

      {/* 移动端极简底栏 */}
      <nav className="mobile-tabbar" aria-label="移动端主导航">
        {mobileTabs.map((t) => (
          <NavLink key={t.to} to={t.to} className={({ isActive }) => `mtab${isActive ? ' on' : ''}`}>
            <Icon n={t.icon} s={21} />
            <span>{t.label}</span>
            {t.badge ? <i className="mtab-badge">{t.badge}</i> : null}
          </NavLink>
        ))}
        <NavLink to={profilePath} className={({ isActive }) => `mtab${isActive ? ' on' : ''}`}>
          <Icon n="user" s={21} />
          <span>我的</span>
        </NavLink>
      </nav>

      {quickInterestOpen && (
        <QuickInterestModal
          onClose={() => setQuickInterestOpen(false)}
          onSaved={() => { setQuickInterestOpen(false); setToast({ m: '已记入实验兴趣台账', ok: true }); }}
        />
      )}
      {toast && <Toast msg={toast.m} ok={toast.ok} onDone={() => setToast(null)} />}
    </div>
  );
}

/** 老师端 1 秒记兴趣快捷弹窗（仅当 TECH 开启 teacherQuickInterest 时显示） */
function QuickInterestModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['teacher-interest-active'], queryFn: () => api<any>('/teacher/interest-logs/active') });
  const [cohortId, setCohortId] = useState('');
  const [studentName, setStudentName] = useState('');
  const [studentId, setStudentId] = useState<string | null>(null);
  const [eventType, setEventType] = useState('interest_express');
  const [source, setSource] = useState('UNKNOWN');
  const [keyword, setKeyword] = useState('');
  const [err, setErr] = useState('');

  const cohorts = q.data?.cohorts ?? [];
  const activeCohortId = cohortId || cohorts[0]?.id || '';
  const students = (q.data?.participants ?? []).filter((p: any) => !activeCohortId || p.cohortId === activeCohortId);

  const save = useMutation({
    mutationFn: () => api('/teacher/interest-logs', {
      body: { cohortId: activeCohortId, studentId, studentName, eventType, attributionSource: source, interestKeyword: keyword },
    }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['field-experiment'] }); onSaved(); },
    onError: (e: any) => setErr(e.message || '保存失败'),
  });

  return (
    <Modal label="1 秒记学生兴趣" onClose={onClose}>
      <h2 className="sec">1 秒记学生兴趣</h2>
      {q.isLoading ? <p className="note">加载实验中…</p> : !q.data?.experiment ? (
        <p className="note">当前没有进行中的海报实验。</p>
      ) : (
        <div className="col" style={{ gap: 12 }}>
          <select className="input" value={activeCohortId} onChange={(e) => { setCohortId(e.target.value); setStudentName(''); setStudentId(null); }}>
            {cohorts.map((c: any) => <option key={c.id} value={c.id}>{c.className}</option>)}
          </select>
          <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
            {students.map((s: any) => (
              <button key={s.id} type="button" className={`chip${studentName === s.studentName ? ' on' : ''}`} onClick={() => { setStudentName(s.studentName); setStudentId(s.studentId ?? null); }}>
                {s.studentName}
              </button>
            ))}
          </div>
          <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
            {[['poster_view', '看海报'], ['poster_ask', '因海报提问'], ['interest_express', '表达兴趣'], ['goal_set', '定下目标']].map(([k, l]) => (
              <button key={k} type="button" className={`chip${eventType === k ? ' on' : ''}`} onClick={() => setEventType(k)}>{l}</button>
            ))}
          </div>
          <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
            {[['UNKNOWN', '来源未知(默认)'], ['POSTER', '海报引发'], ['PEER', '同学带动'], ['TEACHER_MENTION', '老师提及']].map(([k, l]) => (
              <button key={k} type="button" className={`chip${source === k ? ' on' : ''}`} onClick={() => setSource(k)}>{l}</button>
            ))}
          </div>
          <input className="input" placeholder="想换什么造型？（选填，如：坦克）" value={keyword} onChange={(e) => setKeyword(e.target.value)} />
          {err && <p className="err">{err}</p>}
          <button className="btn btn-primary" disabled={!activeCohortId || !studentName || save.isPending} onClick={() => save.mutate()}>
            {save.isPending ? '保存中…' : '记下来'}
          </button>
        </div>
      )}
    </Modal>
  );
}
