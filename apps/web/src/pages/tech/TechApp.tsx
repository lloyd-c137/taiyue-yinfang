import { FormEvent, Fragment, ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { sha256 } from '@noble/hashes/sha2.js';
import type { TFunction } from 'i18next';
import i18n from '../../i18n';

const apiRoot = '/api/v1/tech';
async function request<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('x-requested-with', 'taiyue');
  if (init.body && !headers.has('content-type')) headers.set('content-type', 'application/json');
  const response = await fetch(`${apiRoot}${path}`, { ...init, headers, credentials: 'same-origin' });
  const type = response.headers.get('content-type') ?? '';
  const body = type.includes('application/json') ? await response.json() : null;
  if (!response.ok) throw new Error(i18n.t(body?.code ?? 'ERROR', { ns: 'errors', defaultValue: body?.message ?? `Request failed (${response.status})` }));
  return body as T;
}
const fmtDate = (value?: string | null) => value ? new Intl.DateTimeFormat(i18n.language, { month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(new Date(value)) : i18n.t('unavailable', { ns: 'common' });
const compactDate = (value?: string | null) => value ? new Intl.DateTimeFormat(i18n.language, { month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(value)) : '—';
const fmtNumber = (value: number) => new Intl.NumberFormat(i18n.language).format(value);
const ageMs = (value?: string | null) => value ? Date.now() - Date.parse(value) : Number.POSITIVE_INFINITY;
const cls = (...values: (string | false | undefined | null)[]) => values.filter(Boolean).join(' ');

const iconPaths: Record<string, string> = {
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z',
  layers: 'm12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5',
  list: 'M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01',
  db: 'M12 3c5 0 9 1.3 9 3s-4 3-9 3-9-1.3-9-3 4-3 9-3Zm-9 3v6c0 1.7 4 3 9 3s9-1.3 9-3V6m-18 6v6c0 1.7 4 3 9 3s9-1.3 9-3v-6',
  users: 'M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2m6-10a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm6-7.8a4 4 0 0 1 0 7.6m2 4.2a4 4 0 0 1 3 3.8V21',
  pulse: 'M3 12h4l3-8 4 16 3-8h4',
  server: 'M4 4h16v6H4zM4 14h16v6H4zM8 7h.01M8 17h.01M12 7h4M12 17h4',
  shield: 'M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Zm-3-11 2 2 4-4',
  settings: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm0-5v2m0 14v2m9-9h-2M5 12H3m15.4-6.4-1.4 1.4M7 17l-1.4 1.4m12.8 0L17 17M7 7 5.6 5.6',
  search: 'm20 20-4.2-4.2m1.2-5.3a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0Z',
  printer: 'M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v7H6zM18 12h.01',
  refresh: 'M20 7v5h-5M4 17v-5h5m-4.1-3A8 8 0 0 1 18 6l2 1m-16 10 2 1a8 8 0 0 0 13.1-3',
  arrow: 'M5 12h14m-7-7 7 7-7 7',
  chevron: 'm7 10 5 5 5-5',
  lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4',
  copy: 'M8 8V4h12v12h-4M4 8h12v12H4z',
  lamp: 'M9 18h6m-5 3h4m-6-7a7 7 0 1 1 8 0c-.8.6-1 1.3-1 2H9c0-.7-.2-1.4-1-2Z',
  clock: 'M12 8v4l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  warning: 'M12 3 2.5 20h19L12 3Zm0 6v5m0 3h.01',
  file: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Zm0 0v6h6M8 17h8M8 13h2',
  check: 'm5 12 4 4L19 6',
  x: 'm18 6-12 12M6 6l12 12',
  play: 'm8 5 12 7-12 7z',
  box: 'm12 3 9 5v8l-9 5-9-5V8zm0 0v9m9-4-9 5-9-5m9 5v8',
  menu: 'M4 6h16M4 12h16M4 18h16',
  bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0',
  camera: 'M4 7h3l2-3h6l2 3h3a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Zm8 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z',
  expand: 'M8 3H5a2 2 0 0 0-2 2v3m13-5h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m8 0h3a2 2 0 0 0 2-2v-3',
  thermometer: 'M14 14.76V5a3 3 0 0 0-6 0v9.76a5 5 0 1 0 6 0ZM11 11v7',
  fan: 'M12 12c-1-5 1-9 4-8 3 1 1 6-4 8Zm0 0c5-1 9 1 8 4-1 3-6 1-8-4Zm0 0c1 5-1 9-4 8-3-1-1-6 4-8Zm0 0c-5 1-9-1-8-4 1-3 6-1 8 4Zm0 0h.01',
  pause: 'M8 5v14M16 5v14',
  stop: 'M6 6h12v12H6z',
};
function Icon({ name, size = 18 }: { name: string; size?: number }) { return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d={iconPaths[name] ?? iconPaths.grid} /></svg>; }
function TechLogo() { return <svg className="tc-logo" viewBox="0 0 28 28" aria-hidden="true"><path d="M14 2 25 8.2v11.6L14 26 3 19.8V8.2L14 2Z" /><path d="m14 7 6.5 3.7v6.6L14 21l-6.5-3.7v-6.6L14 7Z" /></svg>; }
function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: string }) { return <span className={`tc-badge ${tone}`}>{children}</span>; }
function Panel({ title, subtitle, right, children, className = '' }: { title: string; subtitle?: string; right?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={`tc-panel ${className}`}><header className="tc-panel-head"><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>{right}</header>{children}</section>;
}
function Metric({ item }: { item: any }) {
  const names: Record<string, string> = { api: 'pulse', gateway: 'layers', printers: 'printer', jobs: 'list', d1: 'db', queue: 'layers' };
  return <article className="tc-metric"><div className="tc-metric-title"><Icon name={names[item.id] ?? 'grid'} /><span>{item.label}</span></div><Badge tone={item.state === 'Healthy' || item.state === 'Online' || item.state === 'Active' || item.state === 'Idle' ? 'green' : item.state === 'Warning' ? 'amber' : 'neutral'}>{item.state}</Badge><strong>{item.value ?? '—'}</strong><small>{item.detail}</small><Spark values={item.series ?? []} /></article>;
}
function Spark({ values, area = false }: { values: number[]; area?: boolean }) {
  if (!values?.length) return <div className="tc-spark-empty" />;
  const max = Math.max(...values, 1), min = Math.min(...values, 0), span = Math.max(1, max - min);
  const pts = values.map((v, i) => `${values.length === 1 ? 50 : 4 + i * 92 / (values.length - 1)},${35 - ((v - min) / span) * 28}`).join(' ');
  return <svg className={cls('tc-spark', area && 'area')} viewBox="0 0 100 40" preserveAspectRatio="none"><polyline points={pts} fill="none" stroke="currentColor" strokeWidth="1.7" />{area && <polygon points={`0,39 ${pts} 100,39`} fill="currentColor" opacity=".09" />}</svg>;
}

export function TechApp() {
  const { t } = useTranslation('tech');
  const location = useLocation();
  const [user, setUser] = useState<any | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try { return localStorage.getItem('taiyue.tech.sidebar-collapsed') !== 'false'; } catch { return true; }
  });
  const [runtimeEnv, setRuntimeEnv] = useState('Loading');
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() => {
    try { const saved = localStorage.getItem('taiyue.tech.nav-groups'); return saved ? { operations: true, platform: false, recent: false, ...JSON.parse(saved) } : { operations: true, platform: false, recent: false }; } catch { return { operations: true, platform: false, recent: false }; }
  });
  const [recentPaths, setRecentPaths] = useState<string[]>([]);
  const navigate = useNavigate();

  const refreshSession = useCallback(async () => {
    try { const res = await request<{ user: any }>('/auth/me'); setUser(res.user); }
    catch { setUser(null); }
    finally { setAuthLoading(false); }
  }, []);
  useEffect(() => { void refreshSession(); }, [refreshSession]);
  useEffect(() => {
    if (!user) return;
    const report = (entry: { kind: string; message: string; stack: string; source: string; line?: number; column?: number }) => {
      void fetch(`${apiRoot}/logs/client`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-requested-with': 'taiyue' }, body: JSON.stringify(entry), keepalive: true }).catch(() => undefined);
    };
    const onError = (event: ErrorEvent) => {
      if (!event.message) return;
      let source = '';
      try { source = event.filename ? new URL(event.filename, window.location.href).pathname : location.pathname; } catch { source = location.pathname; }
      report({ kind: 'error', message: event.message.slice(0, 1500), stack: String(event.error?.stack ?? '').slice(0, 5000), source: source.slice(0, 240), line: event.lineno, column: event.colno });
    };
    const onRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason;
      if (!(reason instanceof Error)) return;
      report({ kind: 'rejection', message: reason.message.slice(0, 1500), stack: String(reason.stack ?? '').slice(0, 5000), source: location.pathname });
    };
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => { window.removeEventListener('error', onError); window.removeEventListener('unhandledrejection', onRejection); };
  }, [user]);
  useEffect(() => { fetch('/api/v1/health', { credentials: 'same-origin' }).then((r) => r.json()).then((x) => setRuntimeEnv(({ production: 'Production', staging: 'Staging', dev: 'Development' } as Record<string, string>)[x.env] ?? 'Unavailable')).catch(() => setRuntimeEnv('Unavailable')); }, []);
  useEffect(() => { if (location.pathname.startsWith('/tech')) setRecentPaths((items) => [location.pathname, ...items.filter((path) => path !== location.pathname)].slice(0, 5)); setNavOpen(false); }, [location.pathname]);
  useEffect(() => { try { localStorage.setItem('taiyue.tech.sidebar-collapsed', String(sidebarCollapsed)); } catch { /* keep the current in-memory preference */ } }, [sidebarCollapsed]);
  useEffect(() => { try { localStorage.setItem('taiyue.tech.nav-groups', JSON.stringify(expanded)); } catch { /* keep the current in-memory preference */ } }, [expanded]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); setSearchOpen((value) => !value); } if (event.key === 'Escape') { setSearchOpen(false); setMenuOpen(false); setNavOpen(false); } };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, []);

  async function submitLogin(e: FormEvent) {
    e.preventDefault(); setLoginBusy(true); setAuthError('');
    try { const result = await request<{ user: any }>('/auth/login', { method: 'POST', body: JSON.stringify({ login, password }) }); setUser(result.user); setPassword(''); }
    catch (error) { setAuthError(error instanceof Error ? error.message : t('signIn')); }
    finally { setLoginBusy(false); }
  }
  async function logout() {
    try { await request('/auth/logout', { method: 'POST', body: '{}' }); } finally { setUser(null); navigate('/tech', { replace: true }); }
  }
  if (authLoading) return <div className="tech-root tc-auth-wait">{t('technicalConsole')}…</div>;
  if (!user) return <div className="tech-root tc-login-wrap"><form className="tc-login" onSubmit={submitLogin}>
    <div className="tc-brand-mark"><TechLogo /><b>TAIYUE CONSOLE</b></div>
    <div className="tc-login-copy"><h1>{t('signIn')}</h1><p>{t('technicalConsole')}</p></div>
    <label>{t('username')}<input autoComplete="username" value={login} onChange={(e) => setLogin(e.target.value)} required autoFocus /></label>
    <label>{t('password')}<input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
    {authError && <div className="tc-auth-error" role="alert">{authError}</div>}
    <button className="tc-button primary tc-login-submit" disabled={loginBusy}>{loginBusy ? '…' : t('signIn')} <Icon name="arrow" size={16} /></button>
    <p className="tc-login-note"><Icon name="lock" size={14} /> {t('authorizedOnly')}</p>
  </form></div>;

  return <div className="tech-root"><div className={cls('tc-layout', sidebarCollapsed && 'sidebar-collapsed')}>
    <aside className={cls('tc-sidebar', sidebarCollapsed && 'is-collapsed', navOpen && 'mobile-open')}>
      <Link to="/tech" className="tc-brand" title="Taiyue Console"><TechLogo /><span><b>TAIYUE CONSOLE</b><small><i /> {runtimeEnv}</small></span></Link>
      <nav className="tc-nav" aria-label={t('primaryNavigation')}>
        {sidebarCollapsed ? <>
          <NavLink label={t('overview')} href="/tech" icon="grid" current={location.pathname} collapsed />
          <NavLink label={t('devices')} href="/tech/devices" icon="printer" current={location.pathname} collapsed />
          <NavLink label={t('jobs')} href="/tech/jobs" icon="list" current={location.pathname} collapsed />
          <NavLink label={t('dataExplorer')} href="/tech/data" icon="db" current={location.pathname} collapsed />
          <NavLink label={t('observability')} href="/tech/observability" icon="pulse" current={location.pathname} collapsed />
          <NavLink label={t('infrastructure')} href="/tech/infrastructure" icon="server" current={location.pathname} collapsed />
          <NavLink label={t('settings')} href="/tech/settings" icon="settings" current={location.pathname} collapsed />
        </> : <>
        <div className="tc-nav-section-label">{t('account')}</div><NavLink label={t('overview')} href="/tech" icon="grid" current={location.pathname} />
        <div className="tc-nav-group"><button className="tc-nav-group-toggle" onClick={() => setExpanded((x) => ({ ...x, recent: !x.recent }))}><Icon name="clock" /><span>Recent visits</span><Icon name="chevron" size={15} /></button>{expanded.recent && <div className="tc-nav-children">{recentPaths.filter((path) => path !== location.pathname).map((path) => { const item = navItems.find((x) => x.href === path) ?? { label: path.split('/').pop() || 'Overview', icon: 'grid' }; return <Link key={path} to={path} className="tc-nav-child"><Icon name={item.icon} size={15} /><span>{item.label}</span></Link>; })}{recentPaths.filter((path) => path !== location.pathname).length === 0 && <span className="tc-nav-empty">No other pages visited</span>}</div>}</div>
        <NavGroup title={t('operations')} icon="pulse" open={expanded.operations} onToggle={() => setExpanded((x) => ({ ...x, operations: !x.operations }))} active={['/tech/devices', '/tech/jobs', '/tech/data', '/tech/observability'].some((path) => location.pathname.startsWith(path))} items={[
          { label: t('devices'), href: '/tech/devices', icon: 'printer' }, { label: t('jobs'), href: '/tech/jobs', icon: 'list' },
          { label: t('dataExplorer'), href: '/tech/data', icon: 'db' }, { label: t('observability'), href: '/tech/observability', icon: 'pulse' },
        ]} />
        <NavGroup title={t('platform')} icon="server" open={expanded.platform} onToggle={() => setExpanded((x) => ({ ...x, platform: !x.platform }))} active={['/tech/users', '/tech/infrastructure', '/tech/security', '/tech/settings'].some((path) => location.pathname.startsWith(path))} items={[
          { label: t('users'), href: '/tech/users', icon: 'users' }, { label: t('infrastructure'), href: '/tech/infrastructure', icon: 'server' },
          { label: t('security'), href: '/tech/security', icon: 'shield' }, { label: t('settings'), href: '/tech/settings', icon: 'settings' },
        ]} />
        </>}
      </nav>
      <div className="tc-sidebar-bottom"><div className="tc-env-row"><span className="tc-green-dot" />{runtimeEnv}</div><div className="tc-privacy"><Icon name="lock" size={14} /> {location.pathname === '/tech/settings' ? t('auditedSettings') : t('readOnly')}</div><button className="tc-sidebar-toggle" type="button" aria-label={sidebarCollapsed ? t('expandSidebar') : t('collapseSidebar')} aria-pressed={!sidebarCollapsed} title={sidebarCollapsed ? t('expandSidebar') : t('collapseSidebar')} onClick={() => setSidebarCollapsed((value) => !value)}><Icon name="chevron" size={18} /></button></div>
    </aside>
    <div className="tc-main"><header className="tc-topbar"><button className="tc-mobile-menu" aria-label={t('openNavigation')} aria-expanded={navOpen} onClick={() => setNavOpen(!navOpen)}><Icon name="menu" /></button><div className="tc-console-heading"><b>Taiyue Console</b><span>{t('consoleSubtitle')}</span></div><div className="tc-topbar-right"><button className="tc-notifications" type="button" disabled aria-label={t('notificationsUnavailable')} title={t('notificationsUnavailable')}><Icon name="bell" size={20} /></button><div className="tc-user-wrap"><button className="tc-user-button" onClick={() => setMenuOpen(!menuOpen)} aria-expanded={menuOpen}><span className="tc-avatar">T</span><b>TECH_OWNER</b><Icon name="chevron" size={14} /></button>{menuOpen && <div className="tc-user-menu"><div className="tc-menu-user">{user.displayName || user.login}<small>{t('owner')}</small></div><button onClick={() => void logout()}>{t('signOut')}</button></div>}</div></div></header>
      {navOpen && <button className="tc-mobile-scrim" aria-label="Close navigation" onClick={() => setNavOpen(false)} />}
      <main className="tc-content">{location.pathname.startsWith('/tech/data') ? <DataExplorer /> : location.pathname === '/tech/observability' ? <Observability /> : location.pathname === '/tech/devices/new' ? <AddPrinter /> : location.pathname.startsWith('/tech/devices/') ? <DeviceDetail /> : location.pathname === '/tech/devices' ? <DevicesPage /> : location.pathname === '/tech/settings' ? <RedemptionSettings /> : location.pathname === '/tech' || location.pathname === '/tech/' ? <Overview /> : <NotConfigured title={location.pathname.split('/').pop()?.replace(/^[a-z]/, (x) => x.toUpperCase()) || 'Page'} />}</main>
    </div>
  </div>
  {searchOpen && <div className="tc-search-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) setSearchOpen(false); }}><div className="tc-command-menu"><div className="tc-command-input"><Icon name="search" /><input autoFocus value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search devices, data, jobs…" onKeyDown={(e) => { if (e.key === 'Enter' && search.trim()) { setSearchOpen(false); navigate(`/tech/data?q=${encodeURIComponent(search.trim())}`); } }} /><kbd>ESC</kbd></div><div className="tc-command-label">QUICK NAVIGATION</div><button onClick={() => { navigate('/tech'); setSearchOpen(false); }}><Icon name="grid" />Overview<span>↵</span></button><button onClick={() => { navigate('/tech/devices'); setSearchOpen(false); }}><Icon name="layers" />Devices<span>↵</span></button><button onClick={() => { navigate('/tech/data'); setSearchOpen(false); }}><Icon name="db" />Data Explorer<span>↵</span></button></div></div>}</div>;
}

function useLoad<T>(url: string, refreshKey = 0) {
  const [data, setData] = useState<T | null>(null), [loading, setLoading] = useState(true), [error, setError] = useState('');
  const reload = useCallback(() => { setLoading(true); setError(''); request<T>(url).then(setData).catch((e) => setError(e.message)).finally(() => setLoading(false)); }, [url, refreshKey]);
  useEffect(() => { reload(); const timer = window.setInterval(reload, 20_000); return () => clearInterval(timer); }, [reload]);
  return { data, loading, error, reload };
}
function PageTitle({ title, subtitle, right }: { title: string; subtitle: string; right?: ReactNode }) { return <div className="tc-page-title"><div><h1>{title}</h1><p>{subtitle}</p></div>{right}</div>; }
const navItems = [
  { label: 'Overview', href: '/tech', icon: 'grid' }, { label: 'Printers', href: '/tech/devices', icon: 'printer' },
  { label: 'Jobs', href: '/tech/jobs', icon: 'list' }, { label: 'Data Explorer', href: '/tech/data', icon: 'db' },
  { label: 'Users', href: '/tech/users', icon: 'users' }, { label: 'Observability', href: '/tech/observability', icon: 'pulse' },
  { label: 'Infrastructure', href: '/tech/infrastructure', icon: 'server' }, { label: 'Settings', href: '/tech/settings', icon: 'settings' },
  { label: 'Security', href: '/tech/security', icon: 'shield' },
];
function NavLink({ label, href, icon, current, collapsed = false }: { label: string; href: string; icon: string; current: string; collapsed?: boolean }) { const active = current === href || (href !== '/tech' && current.startsWith(`${href}/`)); return <Link to={href} className={cls('tc-nav-item', active && 'active', collapsed && 'icon-only')} aria-current={active ? 'page' : undefined} title={collapsed ? label : undefined}><Icon name={icon} /><span>{label}</span></Link>; }
function NavChild({ label, href, icon, current }: { label: string; href: string; icon: string; current: string }) { return <Link to={href} className={cls('tc-nav-child', current === href || (href !== '/tech' && current.startsWith(`${href}/`)) ? 'active' : '')}><Icon name={icon} size={15} /><span>{label}</span></Link>; }
function NavGroup({ title, icon, open, active, onToggle, items }: { title: string; icon: string; open: boolean; active: boolean; onToggle: () => void; items: { label: string; href: string; icon: string }[] }) { return <div className="tc-nav-group"><button className={cls('tc-nav-group-toggle', active && 'active')} aria-expanded={open} onClick={onToggle}><Icon name={icon} /><span>{title}</span><Icon name="chevron" size={15} /></button>{open && <div className="tc-nav-children">{items.map((item) => <NavChild key={item.href} {...item} current={window.location.pathname} />)}</div>}</div>; }
function Overview() {
  const [period, setPeriod] = useState('Last 24 hours'), [trace, setTrace] = useState(''), [traceData, setTraceData] = useState<any>(null), [traceError, setTraceError] = useState('');
  const range = period === 'Last 7 days' ? '7d' : period === 'Last 30 days' ? '30d' : '24h';
  const { data, loading, error, reload } = useLoad<any>(`/overview?period=${range}`);
  const [activityMetric, setActivityMetric] = useState('Requests');
  async function findTrace(e: FormEvent) { e.preventDefault(); setTraceError(''); setTraceData(null); if (!trace.trim()) return; try { setTraceData(await request(`/trace/${encodeURIComponent(trace.trim())}`)); } catch (err) { setTraceError(err instanceof Error ? err.message : 'Unable to load task'); } }
  const rows = activityMetric === 'Jobs' ? (data?.activity?.jobs ?? []) : activityMetric === 'Printing Time' ? (data?.activity?.printingSeconds ?? []) : [];
  const chart = rows.map((x: any) => Number(x.value));
  const totalValue = chart.reduce((a: number, b: number) => a + b, 0);
  const currentValue = activityMetric === 'Requests' || activityMetric === 'Queue Size' ? 'UNAVAILABLE' : activityMetric === 'Printing Time' ? `${fmtNumber(Math.round(totalValue / 60))} min` : fmtNumber(totalValue);
  return <>
    <PageTitle title="Overview" subtitle="Platform health & operations" right={<div className="tc-title-actions"><select value={period} onChange={(e) => setPeriod(e.target.value)} aria-label="Time range"><option>Last 24 hours</option><option>Last 7 days</option><option>Last 30 days</option></select><button className="tc-icon-button" aria-label="Refresh" onClick={reload}><Icon name="refresh" /></button></div>} />
    {error && <div className="tc-inline-alert">Live overview unavailable: {error}</div>}
    <div className="tc-metrics">{(data?.metrics ?? []).map((item: any) => <Metric key={item.id} item={item} />)}{loading && !data && <div className="tc-loading">Loading live platform metrics…</div>}</div>
    <div className="tc-overview-grid"><Panel title="System Activity" right={<div className="tc-segment">{['Requests', 'Jobs', 'Printing Time', 'Queue Size'].map((x) => <button key={x} className={activityMetric === x ? 'selected' : ''} onClick={() => setActivityMetric(x)}>{x}</button>)}</div>} className="tc-activity"><div className="tc-activity-stats"><div><strong>{currentValue}</strong><span>{activityMetric === 'Requests' ? 'Request metrics not configured' : activityMetric === 'Queue Size' ? 'Queue history not available' : activityMetric === 'Jobs' ? 'Jobs started in selected period' : 'Completed print time'}</span></div><div><strong>{data?.activity?.jobs?.reduce((n: number, x: any) => n + Number(x.value), 0)?.toLocaleString(i18n.language) ?? '—'}</strong><span>Jobs started</span></div><div><strong>{data?.generatedAt ? compactDate(data.generatedAt) : '—'}</strong><span>Last refreshed</span></div></div><div className="tc-chart"><Spark values={chart} area /><div className="tc-chart-axis">{rows.length ? <><span>{compactDate(rows[0].hour)}</span><span>{compactDate(rows[Math.floor(rows.length / 2)]?.hour)}</span><span>{compactDate(rows.at(-1)?.hour)}</span></> : <span>{activityMetric === 'Jobs' || activityMetric === 'Printing Time' ? 'No recorded activity in this period' : 'UNAVAILABLE · no historical metric source'}</span>}</div></div></Panel>
      <Panel title="Recent Incidents" right={<Link className="tc-text-link" to="/tech/observability">View all <Icon name="arrow" size={14} /></Link>} className="tc-incidents">{data?.incidents?.length ? data.incidents.map((x: any, i: number) => <div className="tc-incident" key={`${x.source}-${i}`}><span className="tc-incident-icon"><Icon name={x.source === 'task' ? 'warning' : 'pulse'} /></span><div><b>{x.message}</b><small>{x.resource} · {compactDate(x.time)}</small></div><Badge tone="red">{x.type}</Badge></div>) : <div className="tc-empty-small">{loading ? 'Loading incidents…' : 'No unresolved incidents in the available records.'}</div>}</Panel>
      <Panel title="Recent Events" right={<Link className="tc-text-link" to="/tech/data">View all events <Icon name="arrow" size={14} /></Link>} className="tc-events"><div className="tc-table-scroll"><table className="tc-table"><thead><tr><th>Time</th><th>Type</th><th>Resource</th><th>Message</th></tr></thead><tbody>{data?.events?.map((x: any, i: number) => <tr key={`${x.time}-${i}`}><td className="mono">{compactDate(x.time)}</td><td><Badge tone={/FAIL|ERROR|EXCEPTION/i.test(x.type) ? 'red' : 'green'}>{x.type}</Badge></td><td>{x.resource ?? '—'}</td><td>{x.message}</td></tr>)}</tbody></table>{!loading && !data?.events?.length && <div className="tc-empty-small">No event records available.</div>}</div></Panel>
      <Panel title="Platform at a Glance" className="tc-glance"><Glance label="Total Printers" value={data?.glance?.printers} icon="printer" /><Glance label="Total Jobs" value={data?.glance?.tasks} icon="layers" /><Glance label="Users" value={data?.glance?.users} icon="users" /><Glance label="D1 Storage" value={data?.glance?.d1Storage ?? 'Unavailable'} icon="db" /><Glance label="Regions" value={data?.glance?.regions ?? 'Unavailable'} icon="box" /></Panel></div>
    <Panel title="Trace a Print" subtitle="Track a print order across services and devices" className="tc-trace"><form className="tc-trace-search" onSubmit={findTrace}><div><Icon name="search" /><input aria-label="Task ID" placeholder="Enter task ID or task number" value={trace} onChange={(e) => setTrace(e.target.value)} /></div><button className="tc-button primary">Trace</button></form>{traceError && <p className="tc-error-line">{traceError}</p>}{traceData?.task ? <div className="tc-timeline">{traceData.steps.map((step: any, i: number) => <div key={step.label} className={cls('tc-timeline-step', step.done && 'done')}><span><Icon name={step.done ? 'check' : 'clock'} size={15} /></span><b>{step.label}</b><small>{step.done ? compactDate(step.time) : 'Not reached'}</small>{i < traceData.steps.length - 1 && <i />}</div>)}</div> : <div className="tc-trace-empty">{traceData ? 'No matching task.' : 'Enter a real task ID to load its recorded state transitions.'}</div>}</Panel>
  </>;
}
function Observability() {
  const { t } = useTranslation('tech');
  const [level, setLevel] = useState('WARN');
  const [service, setService] = useState('');
  const [query, setQuery] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const load = useCallback(async () => {
    setBusy(true); setError('');
    const params = new URLSearchParams({ level, page: String(page), perPage: '50' });
    if (service) params.set('service', service);
    if (appliedQuery.trim()) params.set('q', appliedQuery.trim());
    try { setData(await request(`/logs?${params}`)); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }, [level, service, appliedQuery, page]);
  useEffect(() => { void load(); }, [load]);

  return <>
    <PageTitle title={t('observabilityTitle')} subtitle={t('observabilitySubtitle')} right={<button className="tc-button" onClick={() => void load()} disabled={busy}><Icon name="refresh" size={15} /> {busy ? t('loading') : t('refreshLogs')}</button>} />
    <Panel title={t('diagnosticLogs')} subtitle={t('diagnosticLogsRetention')}>
      <form className="tc-log-filters" onSubmit={(e) => { e.preventDefault(); setPage(1); setAppliedQuery(query); }}>
        <label>{t('logLevel')}<select value={level} onChange={(e) => { setLevel(e.target.value); setPage(1); }}><option value="WARN">{t('warningsAndErrors')}</option><option value="ERROR">{t('errorsOnly')}</option><option value="INFO">{t('allRequests')}</option><option value="DEBUG">{t('allLevels')}</option><option value="ALL">{t('unfiltered')}</option></select></label>
        <label>{t('logService')}<select value={service} onChange={(e) => { setService(e.target.value); setPage(1); }}><option value="">{t('allServices')}</option><option value="api">API</option><option value="gateway">Gateway</option></select></label>
        <label className="tc-log-search">{t('logSearch')}<input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('logSearchPlaceholder')} /></label>
        <button className="tc-button primary" type="submit">{t('searchLogs')}</button>
      </form>
      {error && <div className="tc-inline-alert">{error}</div>}
      <div className="tc-table-scroll"><table className="tc-table tc-log-table"><thead><tr><th>{t('time')}</th><th>{t('logLevel')}</th><th>{t('logSource')}</th><th>{t('logEvent')}</th><th>{t('logRequest')}</th><th>{t('logStatus')}</th><th>{t('logDuration')}</th></tr></thead><tbody>
        {data?.rows?.map((row: any) => <Fragment key={row.id}><tr className="tc-log-row" onClick={() => setExpanded(expanded === row.id ? null : row.id)}><td className="mono">{fmtDate(row.createdAt)}</td><td><Badge tone={row.level === 'ERROR' ? 'red' : row.level === 'WARN' ? 'amber' : 'green'}>{row.level}</Badge></td><td>{row.service}</td><td><b>{row.event}</b><small className="tc-log-path">{row.method && `${row.method} `}{row.path}{row.errorCode ? ` · ${row.errorCode}` : ''}</small></td><td className="mono">{row.requestId || '—'}</td><td>{row.status ?? '—'}</td><td>{row.durationMs == null ? '—' : `${row.durationMs} ms`}</td></tr>{expanded === row.id && <tr className="tc-log-detail"><td colSpan={7}><pre>{JSON.stringify({ message: row.message, actorId: row.actorId, context: row.context }, null, 2)}</pre></td></tr>}</Fragment>)}
      </tbody></table>{busy && <div className="tc-loading">{t('loading')}</div>}{!busy && !error && !data?.rows?.length && <div className="tc-empty-small">{t('noLogs')}</div>}</div>
      <footer className="tc-pagination"><span>{t('logCount', { count: Number(data?.total ?? 0) })}</span><div><button disabled={page <= 1 || busy} onClick={() => setPage((n) => n - 1)}>‹</button><b>{page}</b><button disabled={!data || page * data.perPage >= data.total || busy} onClick={() => setPage((n) => n + 1)}>›</button></div></footer>
    </Panel>
  </>;
}

function Glance({ label, value, icon }: { label: string; value: any; icon: string }) { return <div className="tc-glance-row"><Icon name={icon} /><span>{label}</span><b>{value ?? '—'}</b></div>; }

function AddPrinter() {
  const { t } = useTranslation('tech');
  const navigate = useNavigate();
  const [form, setForm] = useState({ lanIp: '172.10.19.69', serial: '22E8BJ680702271', accessCode: '' });
  const [printerId, setPrinterId] = useState(''), [test, setTest] = useState<any>(null), [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  async function runTest(idToTest: string) {
    if (!idToTest) return false;
    let passed = false;
    try {
      const started = await request<any>(`/devices/${encodeURIComponent(idToTest)}/test-connection`, { method: 'POST', headers: { 'idempotency-key': crypto.randomUUID() }, body: '{}' });
      setTest({ id: started.id, status: 'QUEUED' });
      const until = Date.now() + 65_000;
      while (Date.now() < until) {
        await new Promise((resolve) => setTimeout(resolve, 1800));
        const current = await request<any>(`/connection-tests/${encodeURIComponent(started.id)}`); setTest(current);
        if (['PASS', 'FAIL', 'TIMEOUT'].includes(current.status)) {
          passed = current.status === 'PASS';
          setNotice(current.status === 'PASS' ? t('testPassed') : t('testFailed'));
          break;
        }
      }
    } catch (e) { setError(e instanceof Error ? e.message : t('testFailed')); }
    return passed;
  }
  async function connectPrinter() {
    if (busy) return;
    setBusy(true); setError(''); setNotice(''); setTest(null);
    try {
      let local: any;
      try {
        const response = await fetch('http://localhost:8788/bootstrap', { headers: { 'x-taiyue-bootstrap': '1' }, cache: 'no-store', signal: AbortSignal.timeout(2500) });
        if (!response.ok) throw new Error();
        local = await response.json();
      } catch { throw new Error(t('connectorUnavailable')); }
      const { accessCode, ...printerConfig } = form;
      const created = await request<any>('/devices/connect', { method: 'POST', headers: { 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({
        ...printerConfig,
        ...(accessCode ? { accessCode } : {}),
        connectorId: local.connectorId,
        connectorChallenge: local.challenge,
        connectorPublicKey: local.publicKey,
        ...(printerId ? { printerId } : {}),
      }) });
      const activePrinterId = created.printerId, activeGatewayId = created.gatewayId;
      setPrinterId(activePrinterId);
      const delivered = await fetch('http://localhost:8788/bootstrap/complete', { method: 'POST', headers: { 'content-type': 'application/json', 'x-taiyue-bootstrap': '1' }, body: JSON.stringify({ challenge: local.challenge, credentialEnvelope: created.credentialEnvelope }), cache: 'no-store', signal: AbortSignal.timeout(5000) });
      if (!delivered.ok) throw new Error(t('connectorBootstrapFailed'));
      setNotice(t('connectingPrinter'));
      const deadline = Date.now() + 25_000;
      let gatewayReady = false, telemetryReady = false;
      while (Date.now() < deadline) {
        const [gateways, live] = await Promise.all([
          request<any>('/gateways'),
          request<any>(`/devices/${encodeURIComponent(activePrinterId)}/telemetry`),
        ]);
        gatewayReady = gateways.items?.some((g: any) => g.id === activeGatewayId && g.online && g.nodeCompatible);
        telemetryReady = live.online === true && live.stale === false && !!live.lastSeenAt && Date.now() - Date.parse(live.lastSeenAt) <= 15_000;
        if (gatewayReady && telemetryReady) break;
        await new Promise((resolve) => setTimeout(resolve, 700));
      }
      if (!gatewayReady) throw new Error(t('gatewayConnectionTimeout'));
      if (!telemetryReady) throw new Error(t('telemetryTimeout'));
      if (!await runTest(activePrinterId)) return;
      await request(`/devices/${encodeURIComponent(activePrinterId)}/activate`, { method: 'POST', body: '{}' });
      setNotice(t('activationConnected'));
      setForm((x) => ({ ...x, accessCode: '' }));
      navigate(`/tech/devices/${encodeURIComponent(activePrinterId)}`);
    } catch (e) { setError(e instanceof Error ? e.message : t('testFailed')); }
    finally { setBusy(false); }
  }
  const diagnostic = (key: string) => test?.[key] ?? 'NOT TESTED';
  return <>
    <PageTitle title={t('addPrinter')} subtitle={t('p2sOnly')} />
    <Panel title={t('configuration')} subtitle={t('serialHelp')} className="tc-add-printer">
      <div className="tc-printer-form">
        <label>{t('lanIp')}<input inputMode="decimal" value={form.lanIp} placeholder="192.168.1.20" onChange={(e) => setForm({ ...form, lanIp: e.target.value })} disabled={busy} /></label>
        <label>{t('serial')}<input autoCapitalize="characters" value={form.serial} onChange={(e) => setForm({ ...form, serial: e.target.value })} disabled={busy} /></label>
        <label className="tc-form-wide">{t('accessCode')}<input type="password" autoComplete="new-password" value={form.accessCode} onChange={(e) => setForm({ ...form, accessCode: e.target.value })} disabled={busy} /></label>
        <small className="tc-form-wide">{t('accessCodeHint')}</small>
      </div>
      {error && <div className="tc-error-line" role="alert">{error}</div>}{notice && <div className="tc-success-line" role="status">{notice}</div>}
      <div className="tc-command-buttons">
        <button className="tc-button primary" disabled={busy || !form.lanIp || !form.serial} onClick={() => void connectPrinter()}>{busy ? t('connectingPrinter') : t('connectPrinter')}</button>
      </div>
      {(printerId || test) && <div className="tc-probe-results"><b>{test?.status ?? t('notTested')}</b><div className="tc-probe-grid">{[['network_result', t('network')], ['tls_result', t('tlsIdentity')], ['identity_result', t('serial')], ['mqtt_auth_result', t('mqttAuth')], ['subscribe_result', t('subscribe')], ['telemetry_result', t('status')]].map(([key, label]) => <span key={key}>{label}<b>{diagnostic(key)}</b></span>)}</div>{test?.error_code && <code>{test.error_code}</code>}</div>}
    </Panel>
  </>;
}

function DevicesPage() {
  const { t } = useTranslation('tech');
  const { data, loading, error } = useLoad<any>('/devices');
  return <><PageTitle title={t('devices')} subtitle={t('registeredPrinters')} right={<Link to="/tech/devices/new" className="tc-button primary">+ {t('addPrinter')}</Link>} />{error && <div className="tc-inline-alert">{t('statusUnavailable')}: {error}</div>}<Panel title={t('printers')} subtitle={`${data?.total ?? 0} ${t('printers').toLowerCase()}`}><div className="tc-table-scroll"><table className="tc-table"><thead><tr><th>{t('devices')}</th><th>{t('model')}</th><th>{t('state')}</th><th>{t('connection')}</th><th>{t('lastTelemetry')}</th><th /></tr></thead><tbody>{data?.items?.map((p: any) => <tr key={p.id}><td><Link to={`/tech/devices/${encodeURIComponent(p.id)}`} className="tc-table-link">{p.name}</Link><small className="tc-cell-sub mono">{p.serial}</small></td><td>{p.model}</td><td><Badge tone={p.stale ? 'amber' : 'green'}>{p.stale ? t('stale') : p.status}</Badge></td><td>{p.connectionStatus || p.connection}</td><td className="mono">{fmtDate(p.lastTelemetryAt)}</td><td><Link to={`/tech/devices/${encodeURIComponent(p.id)}`} className="tc-icon-button"><Icon name="arrow" size={16} /></Link></td></tr>)}</tbody></table>{loading && !data && <div className="tc-loading">{t('loading')}</div>}{!loading && !data?.items?.length && <div className="tc-empty-small">{t('noPrinterRecords')}</div>}</div></Panel></>;
}

function DeviceDetail() {
  const { t: tx } = useTranslation('tech');
  const location = useLocation();
  const deviceId = decodeURIComponent(location.pathname.split('/').filter(Boolean).at(-1) ?? '');
  const { data, loading, error, reload } = useLoad<any>(`/devices/${encodeURIComponent(deviceId)}`);
  const [tab, setTab] = useState('control');
  const [pending, setPending] = useState(false), [command, setCommand] = useState<any>(null), [commandError, setCommandError] = useState(''), [moreOpen, setMoreOpen] = useState(false);
  const [diagnosticBusy, setDiagnosticBusy] = useState(false), [diagnosticError, setDiagnosticError] = useState('');
  const d = data?.device, rawTelemetry = d?.telemetry, isReal = d?.driver === 'LAN';
  const t = isReal ? rawTelemetry : null;
  const live = !!(isReal && t && !d.stale && d.gatewayOnline && d.connection === 'ONLINE');
  const deviceState = String(t?.deviceState ?? '').toUpperCase();
  // Bambu reports FAILED for a terminal failed job; it is not a transport failure.
  // The platform task lock and fresh online telemetry remain mandatory for light control.
  const printerIdle = live && !d.taskOccupied && ['IDLE', 'FINISH'].includes(deviceState);
  const lightControlSafe = live && !d.taskOccupied && ['IDLE', 'FINISH', 'FAILED'].includes(deviceState);
  const knownLight = t?.chamberLight === 'on' || t?.chamberLight === 'off';
  const currentDiag = t?.connectionDiagnostics ?? {};
  const lastSeenAge = ageMs(d?.lastTelemetryAt);
  const lastSeen = Number.isFinite(lastSeenAge) ? Math.max(0, Math.floor(lastSeenAge / 1000)) : null;
  const tabs: [string, string][] = [['control', tx('control')], ['tasks', tx('tasks')], ['files', tx('files')], ['diagnostics', tx('diagnostics')], ['logs', tx('logs')], ['settings', tx('settings')]];

  async function setLight(value: 'on' | 'off') {
    if (!lightControlSafe || pending || !knownLight) return;
    if (!window.confirm(`${value === 'on' ? tx('lightOn') : tx('lightOff')} · ${tx('controlRequiresFreshIdle')}`)) return;
    setPending(true); setCommandError('');
    try {
      const created = await request<any>(`/devices/${encodeURIComponent(d.id)}/light`, { method: 'POST', headers: { 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ value }) });
      let latest: any = created;
      setCommand(latest);
      const end = Date.now() + 30_000;
      while (Date.now() < end) {
        await new Promise((resolve) => setTimeout(resolve, 1200));
        latest = await request<any>(`/commands/${encodeURIComponent(created.id)}`);
        setCommand(latest);
        if (latest.status === 'FAILED' || latest.telemetryConfirmed) break;
      }
      if (!latest.telemetryConfirmed && latest.status !== 'FAILED') setCommand({ ...latest, confirmationTimedOut: true });
      await reload();
    } catch (err) { setCommandError(err instanceof Error ? err.message : 'Command failed'); }
    finally { setPending(false); }
  }

  async function runDiagnostics() {
    setDiagnosticBusy(true); setDiagnosticError('');
    try {
      const started = await request<any>(`/devices/${encodeURIComponent(deviceId)}/test-connection`, { method: 'POST', headers: { 'idempotency-key': crypto.randomUUID() }, body: '{}' });
      const until = Date.now() + 65_000;
      while (Date.now() < until) {
        await new Promise((resolve) => setTimeout(resolve, 1600));
        const current = await request<any>(`/connection-tests/${encodeURIComponent(started.id)}`);
        if (['PASS', 'FAIL', 'TIMEOUT'].includes(current.status)) break;
      }
      await reload();
    } catch (e) { setDiagnosticError(e instanceof Error ? e.message : tx('testFailed')); }
    finally { setDiagnosticBusy(false); }
  }

  if (loading && !data) return <div className="tc-loading">{tx('loading')}</div>;
  if (!d) return <><PageTitle title={tx('deviceUnavailable')} subtitle={error || tx('noDeviceRecord')} /><Link to="/tech/devices" className="tc-text-link">{tx('backToDevices')}</Link></>;

  const diagnosticItems: [string, any][] = [
    [tx('network'), { ...data.diagnostics.network, status: live && currentDiag.network === 'PASS' ? 'PASS' : d.stale ? 'STALE' : 'NOT TESTED' }],
    [tx('tlsCertificate'), { ...data.diagnostics.tlsIdentity, status: live && currentDiag.tls === 'PASS' && currentDiag.identity === 'PASS' ? 'PASS' : 'NOT TESTED' }],
    [tx('mqttConnection'), { ...data.diagnostics.mqttAuth, status: live && currentDiag.mqttAuth === 'PASS' && currentDiag.subscribe === 'PASS' ? 'PASS' : 'NOT TESTED' }],
    [tx('subscribe'), { ...data.diagnostics.subscribe, status: live && currentDiag.subscribe === 'PASS' ? 'PASS' : 'NOT TESTED' }],
    [tx('heartbeat'), { ...data.diagnostics.heartbeat, status: d.gatewayOnline ? 'PASS' : 'FAIL' }],
    [tx('ftps'), { ...data.diagnostics.ftps, status: ageMs(data.diagnostics.testedAt) <= 5 * 60_000 ? data.diagnostics.ftps.status : data.diagnostics.ftps.status === 'NOT TESTED' ? 'NOT TESTED' : 'STALE' }],
    [tx('telemetry'), { ...data.diagnostics.telemetry, status: live ? 'PASS' : d.stale ? 'STALE' : 'NOT TESTED' }],
  ];
  const taskStates = ['RUNNING', 'PREPARE', 'PAUSE', 'PRINTING', 'PAUSED', 'STARTING'];
  const taskActive = live && (d.taskOccupied || taskStates.includes(deviceState));
  const printerState = (() => {
    switch (deviceState) {
      case 'IDLE': return tx('deviceIdle');
      case 'FINISH': return tx('deviceFinished');
      case 'FAILED': return tx('stateFailed');
      case 'PRINTING': case 'RUNNING': return tx('statePrinting');
      case 'PAUSE': case 'PAUSED': return tx('statePaused');
      case 'PREPARE': return tx('statePreparing');
      case 'STARTING': return tx('stateStarting');
      default: return deviceState || tx('unknown');
    }
  })();
  const stateIsFailed = live && deviceState === 'FAILED';
  const stateIsReady = printerIdle;
  const modelName = isReal ? 'Bambu Lab P2S' : d.model;
  const commandResultLabel = command?.telemetryConfirmed ? tx('commandConfirmed')
    : command?.status === 'FAILED' ? command.error === 'PRINTER_BUSY' ? tx('commandRejectedBusy') : tx('commandFailed')
      : command?.confirmationTimedOut ? tx('resultUnconfirmed') : pending ? tx('commandPending') : tx('resultUnconfirmed');

  return <>
    <div className="tc-device-breadcrumb"><Link to="/tech/devices">{tx('breadcrumbDevices')}</Link><span>/</span><b>{d.name}</b></div>
    <div className="tc-console-device-header">
      <img src="/assets/p2s-product.png" alt="Bambu Lab P2S" />
      <div className="tc-console-device-title"><h1>{modelName}</h1><div><span className={cls('tc-live-indicator', live && 'online')} />{live ? tx('online') : d.stale ? tx('stale') : tx('offline')}<span className="tc-device-id">{d.name} · SN: {d.serial}</span></div></div>
      <div className="tc-device-actions">
        <div className="tc-device-more-wrap"><button className="tc-device-action icon-only-action" aria-label={tx('more')} title={tx('more')} aria-expanded={moreOpen} onClick={() => setMoreOpen((value) => !value)}>···</button>{moreOpen && <div className="tc-device-more-menu"><button onClick={() => { void navigator.clipboard?.writeText(d.serial); setMoreOpen(false); }}>{tx('copySerial')}</button><button onClick={() => { void navigator.clipboard?.writeText(d.lanIp ?? ''); setMoreOpen(false); }}>{tx('copyIp')}</button></div>}</div>
        <button className="tc-device-action" onClick={() => void runDiagnostics()} disabled={diagnosticBusy}><Icon name="play" size={16} />{diagnosticBusy ? tx('testPending') : tx('testConnection')}</button>
        <button className="tc-device-action dark" onClick={() => setTab('settings')}><Icon name="settings" size={17} />{tx('configure')}</button>
      </div>
    </div>
    <div className="tc-console-tabs" role="tablist" aria-label={tx('deviceSections')}>{tabs.map(([key, label]) => <button role="tab" aria-selected={tab === key} key={key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>{label}</button>)}</div>

    {tab === 'control' && <div className="tc-control-layout">
      <div className="tc-control-primary">
        <Panel title={tx('control')} className="tc-console-panel tc-printer-control-panel">
          <div className="tc-core-controls">
            <div className={cls('tc-printer-state-banner', stateIsReady && 'ready', stateIsFailed && 'failed', !live && (d.stale ? 'is-stale' : 'is-offline'))} aria-label={`${tx('printerState')}: ${live ? printerState : tx('unknown')}`}><Icon name={stateIsFailed ? 'warning' : stateIsReady ? 'check' : 'pulse'} size={31} /><div><b>{live ? printerState : tx('unknown')}</b><span>{live ? (stateIsFailed ? tx('connectionLiveAfterPrintFailure') : tx('connectionLive')) : d.stale ? tx('stale') : tx('offline')}</span></div></div>
            <div className="tc-temperature-row"><div><span><Icon name="thermometer" />{tx('nozzleTemp')}</span><b>{typeof t?.nozzle === 'number' ? <>{fmtNumber(t.nozzle)}<small> °C</small></> : '—'}</b></div><div><span><Icon name="thermometer" />{tx('bedTemp')}</span><b>{typeof t?.bed === 'number' ? <>{fmtNumber(t.bed)}<small> °C</small></> : '—'}</b></div></div>
            <div className="tc-switch-row">
              <ControlSwitch label={tx('chamberLight')} icon="lamp" checked={t?.chamberLight === 'on'} known={knownLight} disabled={!lightControlSafe || pending} pending={pending} tx={tx} onChange={(checked) => void setLight(checked ? 'on' : 'off')} />
              <FanReadout label={tx('partFan')} value={t?.partFanSpeed} live={live} stale={!!d.stale} tx={tx} />
              <FanReadout label={tx('auxiliaryFan')} value={t?.auxiliaryFanSpeed} live={live} stale={!!d.stale} tx={tx} />
            </div>
            {!lightControlSafe && <p className="tc-control-hint">{tx('controlRequiresFreshIdle')}</p>}
            {lightControlSafe && !knownLight && <p className="tc-control-hint">{tx('lightUnknown')}</p>}
            {commandError && <div className="tc-control-error" role="alert">{commandError}</div>}
            {command && <div className={cls('tc-command-feedback', command.telemetryConfirmed && 'confirmed', command.status === 'FAILED' && 'failed')} role="status"><span className="tc-live-indicator" /><b>{commandResultLabel}</b><small>{command.id} · {tx('gatewayResponse')} {command.gatewayResponded ? tx('received') : tx('pending')} · {tx('deviceAck')} {command.deviceAcknowledged ? tx('received') : command.deviceRejected ? tx('deviceRejected') : command.error === 'PRINTER_BUSY' ? tx('notSent') : command.gatewayResponded ? tx('notReceived') : tx('pending')} · {tx('telemetry')} {command.telemetryConfirmed ? tx('verified') : tx('pending')}{command.error ? ` · ${command.error}` : ''}</small></div>}
          </div>
        </Panel>
        <CurrentPrintTask deviceId={d.id} active={taskActive} live={live} telemetry={t} occupied={!!d.taskOccupied} tx={tx} />
      </div>
      <div className="tc-control-secondary">
        <AMSPanel ams={t?.ams} devices={t?.amsDevices} externalSpool={t?.externalSpool} live={live} tx={tx} />
        <ConnectionStatus live={live} gatewayOnline={!!d.gatewayOnline} stale={!!d.stale} lastSeen={lastSeen} diagnostics={currentDiag} tx={tx} />
      </div>
    </div>}
    {tab === 'tasks' && <CurrentPrintTask deviceId={d.id} active={taskActive} live={live} telemetry={t} occupied={!!d.taskOccupied} tx={tx} expanded />}
    {tab === 'files' && <PrinterFiles deviceId={d.id} live={live} telemetry={t} tx={tx} />}
    {tab === 'diagnostics' && <Panel title={tx('connectionDiagnostics')} subtitle={tx('diagnosticsCurrentOnly')} right={<button className="tc-text-link" onClick={() => void runDiagnostics()} disabled={diagnosticBusy}><Icon name="play" size={15} /> {diagnosticBusy ? tx('testPending') : tx('testNow')}</button>}>{diagnosticItems.map(([label, item]: any) => <div className="tc-diagnostic-row" key={label}><Icon name={label === tx('network') ? 'pulse' : label === tx('ftps') ? 'file' : label === tx('tlsCertificate') ? 'shield' : 'server'} /><span>{label}</span><Badge tone={item.status === 'PASS' ? 'green' : item.status === 'FAIL' ? 'red' : item.status === 'STALE' ? 'amber' : 'neutral'}>{item.status}</Badge><small>{item.detail}</small></div>)}{data.diagnostics.errorCode && <code className="tc-diagnostic-error">{data.diagnostics.errorCode}</code>}{diagnosticError && <div className="tc-error-line">{diagnosticError}</div>}</Panel>}
    {tab === 'logs' && <Panel title={tx('deviceLogs')} subtitle={tx('deviceLogsSubtitle')}><div className="tc-table-scroll"><table className="tc-table"><thead><tr><th>{tx('time')}</th><th>{tx('ack')}</th><th>{tx('eventType')}</th><th>{tx('message')}</th></tr></thead><tbody>{data.events?.map((x: any, i: number) => <tr key={`${x.time}-${i}`}><td className="mono">{fmtDate(x.time)}</td><td><Badge tone={x.status === 'ACKED' || x.status === 'DONE' ? 'green' : x.status === 'FAILED' ? 'red' : 'amber'}>{x.status}</Badge></td><td>{x.event}</td><td>{x.message}</td></tr>)}</tbody></table>{!data.events?.length && <div className="tc-empty-small">{tx('noDeviceEvents')}</div>}</div></Panel>}
    {tab === 'settings' && <Panel title={tx('printerSettings')} subtitle={tx('settingsReadOnly')}><div className="tc-settings-list"><Meta label={tx('serial')} value={d.serial} mono /><Meta label={tx('lanIp')} value={d.lanIp} mono /><Meta label={tx('gateway')} value={d.gatewayOnline ? tx('connected') : tx('disconnected')} status={!!d.gatewayOnline} /><Meta label={tx('firmware')} value={t?.firmware} /><Meta label={tx('materialProfile')} value={tx('notConfigured')} /><Meta label={tx('nozzleSize')} value={tx('notConfigured')} /></div></Panel>}
  </>;
}

function PrinterFiles({ deviceId, live, telemetry, tx }: { deviceId: string; live: boolean; telemetry: any; tx: TFunction<'tech'> }) {
  const [files, setFiles] = useState<any[]>([]), [busy, setBusy] = useState(false), [error, setError] = useState(''), [uploadSuccess, setUploadSuccess] = useState(false);
  const [uploadPercent, setUploadPercent] = useState<number | null>(null), [operation, setOperation] = useState<any>(null);
  const [selected, setSelected] = useState<any>(null), [plateId, setPlateId] = useState<number | null>(null), [preflight, setPreflight] = useState<any>(null);
  const [sliceProfiles, setSliceProfiles] = useState<any[]>([]), [nozzleId, setNozzleId] = useState(''), [filamentId, setFilamentId] = useState('');
  const [sourceFile, setSourceFile] = useState<File | null>(null), [slicedFile, setSlicedFile] = useState<File | null>(null), [sliceMetadata, setSliceMetadata] = useState<any>(null), [sliceBusy, setSliceBusy] = useState(false), [sliceError, setSliceError] = useState('');
  const [mapping, setMapping] = useState<number[]>([]), [bedCleared, setBedCleared] = useState(false), [onsiteSupervised, setOnsiteSupervised] = useState(false), [testFileConfirmed, setTestFileConfirmed] = useState(false), [reason, setReason] = useState('');
  const [trialCompletionObserved, setTrialCompletionObserved] = useState(false), [acceptanceBusy, setAcceptanceBusy] = useState(false);
  const [nativeOperation, setNativeOperation] = useState<any>(null);
  const operationLock = useRef(false);
  const maxUpload = 90 * 1024 * 1024;

  useEffect(() => {
    let active = true;
    void fetch('http://localhost:8788/slicer/profiles', { headers: { 'x-taiyue-bootstrap': '1' }, cache: 'no-store', signal: AbortSignal.timeout(2500) })
      .then(async (response) => { const result = await response.json(); if (!response.ok) throw new Error(result.code ?? 'LOCAL_SLICER_UNAVAILABLE'); if (active) setSliceProfiles(result.profiles ?? []); })
      .catch(() => { if (active) setSliceProfiles([]); });
    return () => { active = false; };
  }, []);

  async function inspectLocalFile(file: File) {
    const response = await fetch(`${apiRoot}/devices/${encodeURIComponent(deviceId)}/files/inspect`, { method: 'POST', credentials: 'same-origin', headers: { 'x-requested-with': 'taiyue', 'x-file-name': encodeURIComponent(file.name), 'content-type': 'application/octet-stream' }, body: file });
    const result = await response.json();
    if (!response.ok) throw new Error(result.code ?? '3MF_PARSE_FAILED');
    setSliceMetadata(result.metadata);
    setPlateId(result.metadata?.plates?.[0]?.id ?? null);
    setSelected({ name: file.name, size: file.size, type: 'local', printMetadata: result.metadata });
  }

  async function sliceSourceModel() {
    if (!sourceFile || !nozzleId || !filamentId || sliceBusy) return;
    setSliceBusy(true); setSliceError(''); setSlicedFile(null); setSliceMetadata(null);
    try {
      const response = await fetch('http://localhost:8788/slice', { method: 'POST', headers: { 'x-taiyue-bootstrap': '1', 'x-source-name': encodeURIComponent(sourceFile.name), 'x-nozzle': nozzleId, 'x-filament': filamentId }, body: sourceFile, cache: 'no-store', signal: AbortSignal.timeout(10 * 60_000) });
      if (!response.ok) { const result = await response.json().catch(() => ({})); throw new Error(result.code ?? 'SLICING_FAILED'); }
      const filename = decodeURIComponent(response.headers.get('x-sliced-file-name') ?? `${sourceFile.name.replace(/\.(?:stl|3mf)$/i, '')}.gcode.3mf`);
      const output = new File([await response.blob()], filename, { type: 'application/vnd.ms-package.3dmanufacturing-3dmodel+zip' });
      const inspected = await fetch(`${apiRoot}/devices/${encodeURIComponent(deviceId)}/files/inspect`, { method: 'POST', credentials: 'same-origin', headers: { 'x-requested-with': 'taiyue', 'x-file-name': encodeURIComponent(output.name), 'content-type': 'application/octet-stream' }, body: output });
      const result = await inspected.json();
      if (!inspected.ok) throw new Error(result.code ?? '3MF_PARSE_FAILED');
      if (result.metadata?.kind !== 'SLICED' || result.metadata?.printable !== true) throw new Error('SLICED_OUTPUT_INVALID');
      setSlicedFile(output); setSliceMetadata(result.metadata); setPlateId(result.metadata.plates?.[0]?.id ?? null);
      setSelected({ name: output.name, size: output.size, type: 'local', printMetadata: result.metadata });
    } catch (error) { setSliceError(error instanceof Error ? error.message : 'SLICING_FAILED'); }
    finally { setSliceBusy(false); }
  }

  async function watchOperation(id: string) {
    setOperation({ id, status: 'QUEUED', progress_bytes: 0, progress_total: 0 });
    const deadline = Date.now() + 5 * 60_000;
    while (Date.now() < deadline) {
      const current = await request<any>(`/file-operations/${encodeURIComponent(id)}`);
      setOperation(current);
      if (['DONE', 'FAILED', 'UNKNOWN'].includes(current.status)) return current;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    const current = await request<any>(`/file-operations/${encodeURIComponent(id)}`); setOperation(current); return current;
  }

  async function refreshFiles() {
    if (!live || operationLock.current) return;
    operationLock.current = true; setBusy(true); setError('');
    try {
      const started = await request<any>(`/devices/${encodeURIComponent(deviceId)}/files/list`, { method: 'POST', body: '{}' });
      const result = await watchOperation(started.id);
      if (result.status !== 'DONE') throw new Error(result.error_code || (result.status === 'UNKNOWN' ? 'P2S_FILE_RESULT_UNKNOWN' : 'P2S_FTPS_ERROR'));
      setFiles(result.result?.files ?? []);
    } catch (e) { setError(e instanceof Error ? e.message : tx('fileOperationFailed', { code: 'P2S_FTPS_ERROR' })); }
    finally { operationLock.current = false; setBusy(false); }
  }

  async function uploadFile(file?: File) {
    if (!file || !live || operationLock.current) return;
    if (file.size < 1 || file.size > maxUpload) { setError(tx('fileOperationFailed', { code: 'INVALID_FILE_SIZE' })); return; }
    operationLock.current = true; setBusy(true); setError(''); setUploadSuccess(false); setUploadPercent(0); setOperation(null);
    try {
      const digest = sha256.create(), reader = file.stream().getReader();
      while (true) { const chunk = await reader.read(); if (chunk.done) break; digest.update(chunk.value); }
      const fileSha256 = Array.from(digest.digest(), (byte) => byte.toString(16).padStart(2, '0')).join('');
      const started = await new Promise<any>((resolve, reject) => {
        const xhr = new XMLHttpRequest(); xhr.open('POST', `${apiRoot}/devices/${encodeURIComponent(deviceId)}/files/upload`); xhr.withCredentials = true;
        xhr.setRequestHeader('x-requested-with', 'taiyue'); xhr.setRequestHeader('x-file-name', encodeURIComponent(file.name)); xhr.setRequestHeader('x-file-size', String(file.size)); xhr.setRequestHeader('x-file-sha256', fileSha256);
        xhr.upload.onprogress = (event) => { if (event.lengthComputable) setUploadPercent(Math.floor(event.loaded / event.total * 100)); };
        xhr.onerror = () => reject(new Error('UPLOAD_NETWORK_ERROR'));
        xhr.onload = () => { let body: any; try { body = JSON.parse(xhr.responseText); } catch { body = null; } if (xhr.status < 200 || xhr.status >= 300) reject(new Error(body?.code || `HTTP_${xhr.status}`)); else resolve(body); };
        xhr.send(file);
      });
      const result = await watchOperation(started.id);
      if (result.status === 'UNKNOWN') throw new Error('P2S_FILE_RESULT_UNKNOWN');
      if (result.status !== 'DONE') throw new Error(result.error_code || 'P2S_FTPS_ERROR');
      setError(''); setUploadSuccess(true);
    } catch (e) { setError(e instanceof Error ? e.message === 'P2S_FILE_RESULT_UNKNOWN' ? tx('fileResultUnknown') : tx('fileOperationFailed', { code: e.message }) : tx('fileOperationFailed', { code: 'P2S_FTPS_ERROR' })); }
    finally { operationLock.current = false; setBusy(false); setUploadPercent(null); }
  }

  async function inspectForPrint(file: any, nextPlate?: number, nextMapping?: number[]) {
    setSelected(file); setError(''); setNativeOperation(null); setPreflight(null);
    if (file?.printMetadata?.kind !== 'SLICED') return;
    const id = nextPlate ?? file.printMetadata.plates?.[0]?.id;
    if (!Number.isInteger(id)) return;
    setPlateId(id);
    try {
      const result = await request<any>(`/devices/${encodeURIComponent(deviceId)}/print-preflight`, { method: 'POST', body: JSON.stringify({ fileName: file.name, plateId: id, ...(nextMapping ? { amsMapping: nextMapping } : {}) }) });
      setPreflight(result); setMapping(result.mapping ?? []);
    } catch (e) { setError(tx('fileOperationFailed', { code: e instanceof Error ? e.message : 'PRINT_PREFLIGHT_FAILED' })); }
  }

  async function startSupervisedTrial() {
    if (!selected || !preflight?.canStartTrial || !bedCleared || !onsiteSupervised || !testFileConfirmed || reason.trim().length < 8) return;
    setBusy(true); setError('');
    try {
      const started = await request<any>(`/devices/${encodeURIComponent(deviceId)}/trial-start`, { method: 'POST', body: JSON.stringify({ fileName: selected.name, plateId, amsMapping: mapping, bedCleared, onsiteSupervised, testFileConfirmed, reason }), headers: { 'idempotency-key': crypto.randomUUID() } });
      const deadline = Date.now() + 90_000;
      while (Date.now() < deadline) {
        const current = await request<any>(`/devices/${encodeURIComponent(deviceId)}/native-operations`);
        const found = current.items?.find((item: any) => item.id === started.id); setNativeOperation(found ?? { id: started.id, status: 'QUEUED' });
        if (['PRINTING','PAUSED','COMPLETED','FAILED','UNKNOWN'].includes(found?.status)) break;
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
    } catch (e) { setError(tx('fileOperationFailed', { code: e instanceof Error ? e.message : 'PRINT_START_FAILED' })); }
    finally { setBusy(false); }
  }

  async function startProductionPrint() {
    if (!selected || !preflight?.canStartProduction || !bedCleared || !testFileConfirmed || reason.trim().length < 8) return;
    setBusy(true); setError('');
    try {
      const started = await request<any>(`/devices/${encodeURIComponent(deviceId)}/print-start`, { method: 'POST', body: JSON.stringify({ fileName: selected.name, plateId, amsMapping: mapping, bedCleared, reason }), headers: { 'idempotency-key': crypto.randomUUID() } });
      const deadline = Date.now() + 90_000;
      while (Date.now() < deadline) {
        const current = await request<any>(`/devices/${encodeURIComponent(deviceId)}/native-operations`);
        const found = current.items?.find((item: any) => item.id === started.id); setNativeOperation(found ?? { id: started.id, status: 'QUEUED' });
        if (['PRINTING','PAUSED','COMPLETED','FAILED','UNKNOWN'].includes(found?.status)) break;
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
    } catch (e) { setError(tx('fileOperationFailed', { code: e instanceof Error ? e.message : 'PRINT_START_FAILED' })); }
    finally { setBusy(false); }
  }

  async function acceptSupervisedTrial() {
    if (!nativeOperation?.id || nativeOperation.status !== 'COMPLETED' || !trialCompletionObserved || reason.trim().length < 8 || acceptanceBusy) return;
    setAcceptanceBusy(true); setError('');
    try {
      await request<any>(`/devices/${encodeURIComponent(deviceId)}/trial-acceptance`, { method: 'POST', body: JSON.stringify({ operationId: nativeOperation.id, observedOnsite: true, reason }), headers: { 'idempotency-key': crypto.randomUUID() } });
      setTrialCompletionObserved(false);
      if (selected) await inspectForPrint(selected, plateId ?? undefined, mapping);
    } catch (e) { setError(tx('fileOperationFailed', { code: e instanceof Error ? e.message : 'TRIAL_ACCEPTANCE_FAILED' })); }
    finally { setAcceptanceBusy(false); }
  }

  const printerPercent = operation?.progress_total > 0 ? Math.min(100, Math.floor(operation.progress_bytes / operation.progress_total * 100)) : null;
  const sizeLabel = (size: number | null) => size == null ? '—' : `${new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 }).format(size / 1024 / 1024)} MiB`;
  const selectedPlate = preflight?.metadata?.plates?.find((plate: any) => plate.id === plateId);
  const localPlate = sliceMetadata?.plates?.find((plate: any) => plate.id === plateId);
  const activeSliceProfile = sliceProfiles.find((profile) => profile.id === nozzleId);
  const availableSlots = [...(telemetry?.ams?.trays ?? []).filter((tray: any) => tray.loaded), ...(telemetry?.externalSpool?.loaded ? [{ ...telemetry.externalSpool, globalSlot: 254, material: telemetry.externalSpool.material ?? telemetry.externalSpool.tray_type }] : [])];

  return <Panel title={tx('printerFiles')} subtitle={tx('printerFilesHelp')} className="tc-console-panel tc-printer-files" right={<div className="tc-title-actions"><button className="tc-button" onClick={() => void refreshFiles()} disabled={!live || busy}>{tx('refreshFiles')}</button><label className="tc-button primary">{tx('selectModel')}<input type="file" accept=".gcode.3mf,.3mf,.stl" disabled={sliceBusy || busy} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; setSourceFile(file ?? null); setSlicedFile(null); setSliceMetadata(null); setSelected(null); setSliceError(''); if (file?.name.toLowerCase().endsWith('.gcode.3mf')) { setSlicedFile(file); void inspectLocalFile(file).catch((error) => setSliceError(error instanceof Error ? error.message : '3MF_PARSE_FAILED')); } }} /></label></div>}>
    <p className="tc-control-hint">{tx('uploadSlicedOnly')}</p>
    {!live && <p className="tc-control-hint">{tx('deviceOffline')}</p>}
    {sourceFile && !sourceFile.name.toLowerCase().endsWith('.gcode.3mf') && <section className="tc-model-slicer">
      <h3>{tx('sliceModel')}: {sourceFile.name} <small>{sizeLabel(sourceFile.size)}</small></h3>
      {sliceProfiles.length > 0 ? <div className="tc-model-slicer-options">
        <label>{tx('nozzleSize')}<select value={nozzleId} onChange={(event) => { setNozzleId(event.target.value); setFilamentId(''); }}><option value="">{tx('selectNozzle')}</option>{sliceProfiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.label}</option>)}</select></label>
        <label>{tx('filament')}<select value={filamentId} onChange={(event) => setFilamentId(event.target.value)} disabled={!activeSliceProfile}><option value="">{tx('selectFilament')}</option>{activeSliceProfile?.filaments.map((filament: any) => <option key={filament.id} value={filament.id}>{filament.label}</option>)}</select></label>
        <button className="tc-button primary" disabled={sliceBusy || !nozzleId || !filamentId || sourceFile.size > maxUpload} onClick={() => void sliceSourceModel()}>{sliceBusy ? tx('slicingModel') : tx('sliceModel')}</button>
      </div> : <p className="tc-control-hint">{tx('localSlicerUnavailable')}</p>}
      {sliceError && <div className="tc-error-line" role="alert">{sliceError}</div>}
    </section>}
    {slicedFile && sliceMetadata?.kind === 'SLICED' && <section className="tc-model-slicer tc-model-slice-result">
      <h3>{tx('sliceReady')}: {slicedFile.name}</h3>
      {localPlate?.previewDataUrl && <img className="tc-trial-preview" src={localPlate.previewDataUrl} alt={localPlate.name} />}
      <label>{tx('plate')} <select value={plateId ?? ''} onChange={(event) => setPlateId(Number(event.target.value))}>{sliceMetadata.plates.map((plate: any) => <option key={plate.id} value={plate.id}>{plate.name}</option>)}</select></label>
      <p>{tx('estimatedTime')}: {localPlate?.estimatedSeconds ?? '—'} s · {tx('estimatedMaterial')}: {localPlate?.filaments?.reduce((sum: number, item: any) => sum + (item.usedGrams ?? 0), 0) || '—'} g · {tx('projectMaterials')}: {sliceMetadata.projectFilamentCount}</p>
      {!!localPlate?.warnings?.length && <div className="tc-error-line">{localPlate.warnings.join(' · ')}</div>}
      <p className="tc-control-hint">{tx('sliceDoesNotSendToPrinter')}</p>
      <button className="tc-button primary" disabled={!live || busy || uploadSuccess} onClick={() => void uploadFile(slicedFile)}>{tx('sendSlicedToPrinter')}</button>
    </section>}
    {uploadPercent != null && <div className="tc-file-transfer-status"><span>{tx('uploadPercent', { percent: uploadPercent, printerPercent: printerPercent ?? 0 })}</span><div className="tc-progress-track"><i style={{ width: `${uploadPercent}%` }} /></div></div>}
    {busy && operation?.kind === 'UPLOAD' && operation.progress_total > 0 && <div className="tc-file-transfer-status"><span>{tx('uploadingToPrinter')}</span><div className="tc-progress-track"><i style={{ width: `${printerPercent ?? 0}%` }} /></div></div>}
    {uploadSuccess && <div className="tc-success-line">{tx('fileUploadComplete')}</div>}
    {error && <div className="tc-error-line" role="alert">{error}</div>}
    <div className="tc-table-scroll"><table className="tc-table"><thead><tr><th>{tx('fileName')}</th><th>{tx('fileSize')}</th><th>{tx('fileModified')}</th><th>{tx('filePrint')}</th></tr></thead><tbody>{files.map((file) => <tr key={`${file.name}:${file.type}`}><td className="mono">{file.name}</td><td>{sizeLabel(file.size)}</td><td className="mono">{fmtDate(file.modifiedAt)}</td><td>{file.type === 'file' && file.printMetadata?.kind === 'SLICED' ? <button className="tc-text-link" onClick={() => void inspectForPrint(file)}>{tx('filePrint')}</button> : file.name.toLowerCase().endsWith('.stl') || file.name.toLowerCase().endsWith('.3mf') ? tx('fileNotSliced') : tx('printWorkflowUnavailable')}</td></tr>)}</tbody></table>{!files.length && !busy && <div className="tc-empty-small">{live ? tx('fileListEmpty') : tx('deviceOffline')}</div>}</div>
    {selected && preflight && <section className="tc-trial-panel" aria-label={tx('printPreflight')}>
      <h3>{tx('printPreflight')}: {selected.name}</h3>
      {selectedPlate?.previewDataUrl && <img className="tc-trial-preview" src={selectedPlate.previewDataUrl} alt={selectedPlate.name} />}
      <label>{tx('plate')} <select value={plateId ?? ''} onChange={(event) => void inspectForPrint(selected, Number(event.target.value))}>{preflight.metadata.plates.map((plate: any) => <option key={plate.id} value={plate.id}>{plate.name}</option>)}</select></label>
      <p>{tx('estimatedTime')}: {preflight.estimatedSeconds ?? '—'} s · {tx('estimatedMaterial')}: {preflight.estimatedGrams || '—'} g · {tx('printerState')}: {telemetry?.deviceState ?? tx('unknown')} · {tx('nozzleSize')}: {telemetry?.nozzleDiameter ?? '—'} mm</p>
      <div className="tc-trial-mapping">{selectedPlate?.filaments?.filter((f: any) => f.used).map((filament: any) => <label key={filament.id}>{tx('filamentMapping', { id: filament.id + 1, type: filament.type ?? tx('unknown') })}<select value={mapping[filament.id] ?? -1} onChange={(event) => { const next = [...mapping]; next[filament.id] = Number(event.target.value); setMapping(next); void inspectForPrint(selected, plateId ?? undefined, next); }}><option value={-1}>{tx('unmapped')}</option>{availableSlots.map((slot: any) => <option key={slot.globalSlot ?? slot.slot} value={slot.globalSlot ?? slot.slot}>{slot.globalSlot === 254 ? tx('externalSpool') : `${tx('amsUnit', { id: slot.amsId ?? 0 })} · ${Number(slot.globalSlot ?? slot.slot) % 4 + 1}`} · {slot.material ?? tx('unknown')} · {slot.color ?? '—'}</option>)}</select></label>)}</div>
      {preflight.checks.map((check: any) => <div className="tc-diagnostic-row" key={check.id}><span>{tx(`printCheck_${check.id}` as any)}</span><Badge tone={check.ok ? 'green' : 'red'}>{check.ok ? tx('checkPass') : check.code}</Badge></div>)}
      <label className="tc-trial-confirm"><input type="checkbox" checked={testFileConfirmed} onChange={(event) => setTestFileConfirmed(event.target.checked)} />{tx(preflight.productionPrintReady ? 'confirmProductionFile' : 'confirmSafeTestFile')}</label>
      <label className="tc-trial-confirm"><input type="checkbox" checked={bedCleared} onChange={(event) => setBedCleared(event.target.checked)} />{tx('confirmBedCleared')}</label>
      {!preflight.productionPrintReady && <label className="tc-trial-confirm"><input type="checkbox" checked={onsiteSupervised} onChange={(event) => setOnsiteSupervised(event.target.checked)} />{tx('confirmOnsiteSupervision')}</label>}
      <label>{tx('operationReason')}<textarea value={reason} onChange={(event) => setReason(event.target.value)} maxLength={300} /></label>
      {!(nativeOperation?.kind === 'TRIAL_START' && nativeOperation.status === 'COMPLETED' && !preflight.productionPrintReady) && <button className="tc-button primary" disabled={busy || (preflight.productionPrintReady ? !preflight.canStartProduction : !preflight.canStartTrial) || !bedCleared || !testFileConfirmed || (!preflight.productionPrintReady && !onsiteSupervised) || reason.trim().length < 8} onClick={() => void (preflight.productionPrintReady ? startProductionPrint() : startSupervisedTrial())}>{tx(preflight.productionPrintReady ? 'startPrint' : 'startSupervisedTrial')}</button>}
      {nativeOperation && <div className="tc-command-feedback"><b>{tx('nativeOperationStatus', { status: nativeOperation.status })}</b>{nativeOperation.error_code && <small>{nativeOperation.error_code}</small>}</div>}
      {nativeOperation?.kind === 'TRIAL_START' && nativeOperation.status === 'COMPLETED' && !preflight.productionPrintReady && <div className="tc-trial-acceptance">
        <label className="tc-trial-confirm"><input type="checkbox" checked={trialCompletionObserved} onChange={(event) => setTrialCompletionObserved(event.target.checked)} />{tx('confirmTrialCompletionObserved')}</label>
        <button className="tc-button" disabled={acceptanceBusy || !trialCompletionObserved || reason.trim().length < 8} onClick={() => void acceptSupervisedTrial()}>{acceptanceBusy ? tx('savingTrialAcceptance') : tx('acceptTrialForProduction')}</button>
      </div>}
    </section>}
    <small className="tc-control-hint">{tx('fileFeatureUnavailable')}</small>
  </Panel>;
}

function ControlSwitch({ label, icon, checked = false, known = false, disabled = false, pending = false, tx, onChange }: { label: string; icon: string; checked?: boolean; known?: boolean; disabled?: boolean; pending?: boolean; tx: TFunction<'tech'>; onChange?: (checked: boolean) => void }) {
  const stateLabel = known ? (checked ? tx('on') : tx('off')) : tx('unavailable');
  return <label className={cls('tc-control-switch', checked && 'is-on', disabled && 'is-disabled', pending && 'is-pending')}><span className="tc-control-icon"><Icon name={icon} size={20} /></span><span className="tc-control-label">{label}<small>{stateLabel}</small></span><input type="checkbox" role="switch" checked={checked} disabled={disabled || !known || pending} onChange={(event) => onChange?.(event.target.checked)} aria-label={`${label} · ${stateLabel}`} aria-busy={pending} />{pending && <span className="tc-switch-pending" aria-hidden="true" />}</label>;
}

function FanReadout({ label, value, live, stale, tx }: { label: string; value?: number | null; live: boolean; stale: boolean; tx: TFunction<'tech'> }) {
  const reported = live && typeof value === 'number';
  const state = !live ? (stale ? tx('stale') : tx('offline')) : reported ? tx('reportedValue', { value: fmtNumber(value) }) : tx('unavailable');
  return <div className="tc-fan-readout" aria-label={`${label}: ${state}`}>
    <span className="tc-control-icon"><Icon name="fan" size={20} /></span>
    <span className="tc-control-label">{label}<small>{state}</small></span>
    <small className="tc-fan-readout-note">{tx('fanControlUnverified')}</small>
  </div>;
}

function CurrentPrintTask({ deviceId, active, live, telemetry, occupied, tx, expanded = false }: { deviceId: string; active: boolean; live: boolean; telemetry: any; occupied: boolean; tx: TFunction<'tech'>; expanded?: boolean }) {
  const state = String(telemetry?.deviceState ?? '').toUpperCase();
  const progress = typeof telemetry?.progress === 'number' ? Math.min(100, Math.max(0, telemetry.progress)) : null;
  const [operations, setOperations] = useState<any[]>([]), [control, setControl] = useState<any>(null), [controlError, setControlError] = useState('');
  async function refreshOperations() { try { setOperations((await request<any>(`/devices/${encodeURIComponent(deviceId)}/native-operations`)).items ?? []); } catch {} }
  useEffect(() => { void refreshOperations(); const timer = window.setInterval(() => void refreshOperations(), 3000); return () => window.clearInterval(timer); }, [deviceId]);
  const trial = operations.find((item) => item.kind === 'TRIAL_START' && ['PRINTING','PAUSED','UNKNOWN','STOPPED'].includes(item.status));
  const managed = trial && ['PRINTING','PAUSED'].includes(trial.status);
  const pending = control && ['QUEUED','SENT','ACKED','UNKNOWN'].includes(control.status);
  async function issueControl(action: 'pause'|'resume'|'stop'|'speed', level?: number) {
    if (!managed || pending) return;
    if (action === 'stop' && !window.confirm(tx('confirmStopPrint'))) return;
    setControlError('');
    try {
      const started = await request<any>(`/devices/${encodeURIComponent(deviceId)}/native-control`, { method: 'POST', body: JSON.stringify({ action, ...(action === 'speed' ? { level } : {}), ...(action === 'stop' ? { confirmStop: true } : {}) }), headers: { 'idempotency-key': crypto.randomUUID() } });
      setControl({ id: started.id, status: started.status });
      const deadline = Date.now() + 30_000;
      while (Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 1200));
        const items = (await request<any>(`/devices/${encodeURIComponent(deviceId)}/native-operations`)).items ?? [];
        const current = items.find((item: any) => item.id === started.id);
        if (current) { setControl(current); if (!['QUEUED','SENT','ACKED'].includes(current.status)) break; }
      }
      await refreshOperations();
    } catch (e) { setControlError(e instanceof Error ? e.message : 'PRINT_CONTROL_FAILED'); }
  }
  const speedLabels = ['speedSilent','speedStandard','speedSport','speedLudicrous'];
  const speedValues = [1,2,3,4];
  return <Panel title={tx('currentPrintTask')} className={cls('tc-console-panel tc-current-task', expanded && 'expanded-task')}>
    {!live ? <div className="tc-task-empty"><Icon name="file" size={27} /><div><b>{tx('unknown')}</b><span>{tx('offline')} · {tx('telemetry')} {tx('unavailable')}</span></div></div> : !active ? <div className="tc-task-empty"><Icon name="file" size={27} /><div><b>{tx('noPrintTask')}</b><span>{tx('queueEmpty')}</span></div><div className="tc-task-actions"><button disabled title={tx('noPrintTask')}>{tx('pause')}</button><button disabled title={tx('noPrintTask')}>{tx('resume')}</button><button disabled title={tx('noPrintTask')}>{tx('stop')}</button></div></div> : <div className="tc-task-active"><div className="tc-task-summary"><b>{telemetry?.jobName || tx('taskNameUnavailable')}</b><Badge tone={state === 'PAUSE' || state === 'PAUSED' ? 'amber' : state === 'FAILED' ? 'red' : 'green'}>{state || tx('unknown')}</Badge>{occupied && <small>{tx('platformTask')}</small>}</div><div className="tc-task-progress"><div><span>{tx('progress')}</span><b>{progress == null ? '—' : `${progress}%`}</b></div><div className="tc-progress-track"><i style={{ width: progress == null ? '0%' : `${progress}%` }} /></div><span>{telemetry?.remainingMin == null ? `${tx('remainingTime')}: —` : `${tx('remainingTime')}: ${fmtNumber(telemetry.remainingMin)} ${tx('minutes')}`} · {tx('layer')} {telemetry?.layer ?? '—'} / {telemetry?.totalLayers ?? '—'}</span><span>{tx('nozzleTemp')} {telemetry?.nozzle ?? '—'} °C · {tx('bedTemp')} {telemetry?.bed ?? '—'} °C</span></div>
      <div className="tc-task-actions"><button disabled={!managed || pending || state !== 'RUNNING'} title={!managed ? tx('taskControlUnavailable') : tx('pause')} onClick={() => void issueControl('pause')}><Icon name="pause" size={16} />{tx('pause')}</button><button disabled={!managed || pending || state !== 'PAUSE'} title={!managed ? tx('taskControlUnavailable') : tx('resume')} onClick={() => void issueControl('resume')}><Icon name="play" size={16} />{tx('resume')}</button><button disabled={!managed || pending || !['RUNNING','PAUSE'].includes(state)} title={!managed ? tx('taskControlUnavailable') : tx('stop')} onClick={() => void issueControl('stop')}><Icon name="stop" size={16} />{tx('stop')}</button></div>
      <div className="tc-task-actions tc-speed-actions">{speedValues.map((level, index) => <button key={level} disabled={!managed || pending || state !== 'RUNNING'} onClick={() => void issueControl('speed', level)}>{tx(speedLabels[index] as any)}</button>)}</div>
      {!managed && <p className="tc-control-hint">{tx(trial?.status === 'UNKNOWN' ? 'nativeJobUnknown' : 'taskControlUnavailable')}</p>}{control && <div className={cls('tc-command-feedback', control.status === 'FAILED' && 'failed')}><b>{tx('nativeOperationStatus', { status: control.status })}</b>{control.error_code && <small>{control.error_code}</small>}</div>}{controlError && <p className="tc-control-error">{controlError}</p>}
    </div>}
  </Panel>;
}

function AMSPanel({ ams, devices, externalSpool, live, tx }: { ams: any[] | null | undefined; devices?: any[] | null; externalSpool?: any; live: boolean; tx: TFunction<'tech'> }) {
  const trays = Array.isArray(ams) ? ams : [], units = Array.isArray(devices) ? devices : [];
  const observed = live && (units.length > 0 || trays.length > 0);
  return <Panel title={tx('ams')} className="tc-console-panel tc-ams-panel">{observed ? <><div className="tc-ams-units">{units.map((unit) => <section className="tc-ams-unit" key={unit.id}><b>{tx('amsUnit', { id: Number(unit.id) + 1 })}</b>{unit.humidity != null && <small>{tx('amsHumidity', { value: unit.humidity })}</small>}<div className="tc-ams-slots">{(unit.trays ?? []).map((slot: any, index: number) => {
    const tray = trays.find((item) => Number(item.amsId) === Number(unit.id) && Number(item.slot) === Number(unit.id) * 4 + index) ?? trays.find((item) => Number(item.amsId) === Number(unit.id) && Number(item.slot) === index);
    const rawColor = typeof tray?.hex === 'string' ? tray.hex.replace(/^#/, '').slice(0, 6) : '';
    const color = /^[0-9a-fA-F]{6}$/.test(rawColor) ? `#${rawColor}` : null;
    return <div className="tc-ams-slot" key={`${unit.id}:${index}`}><b>A{index + 1}</b><div className={cls('tc-spool', color && 'loaded')}><span style={color ? { '--spool-color': color } as React.CSSProperties : undefined} /></div><span className="tc-ams-material">{tray?.material || tx('unread')}</span><small>{typeof tray?.remain === 'number' && tray.remain >= 0 ? `${fmtNumber(tray.remain)}%` : '—'}</small></div>;
  })}</div></section>)}</div>{externalSpool && <div className="tc-ams-external">{tx('externalSpool')}: {externalSpool.tray_type || externalSpool.trayType || tx('unread')}</div>}</> : <p className="tc-ams-note">{live ? tx('amsNotRead') : tx('deviceOffline')}</p>}</Panel>;
}

function ConnectionStatus({ live, gatewayOnline, stale, lastSeen, diagnostics, tx }: { live: boolean; gatewayOnline: boolean; stale: boolean; lastSeen: number | null; diagnostics: any; tx: TFunction<'tech'> }) {
  const rows = [
    { label: tx('gatewayConnection'), state: gatewayOnline ? 'PASS' : 'FAIL', value: gatewayOnline ? tx('connected') : tx('disconnected') },
    { label: tx('mqttConnection'), state: live && diagnostics?.mqttAuth === 'PASS' && diagnostics?.subscribe === 'PASS' ? 'PASS' : 'FAIL', value: live && diagnostics?.mqttAuth === 'PASS' && diagnostics?.subscribe === 'PASS' ? tx('connected') : tx('disconnected') },
    { label: tx('tlsCertificate'), state: live && diagnostics?.tls === 'PASS' && diagnostics?.identity === 'PASS' ? 'PASS' : 'NOT TESTED', value: live && diagnostics?.tls === 'PASS' && diagnostics?.identity === 'PASS' ? tx('verified') : tx('notTested') },
    { label: tx('telemetry'), state: live ? 'PASS' : stale ? 'STALE' : 'FAIL', value: live ? tx('realtime') : stale ? tx('stale') : tx('unavailable') },
  ];
  return <Panel title={tx('deviceStatus')} className="tc-console-panel tc-connection-panel"><div className="tc-connection-rows">{rows.map((row) => <div className="tc-connection-row" key={row.label}><span className={cls('tc-state-dot', row.state === 'PASS' && 'pass', row.state === 'FAIL' && 'fail', row.state === 'STALE' && 'stale')} /><span>{row.label}</span><b>{row.value}</b></div>)}</div><div className="tc-connection-last-seen"><span>{tx('lastTelemetry')}</span><b>{live && lastSeen != null ? tx('secondsAgo', { count: lastSeen }) : stale ? tx('stale') : tx('unavailable')}</b></div></Panel>;
}

function PrinterIllustration() { return <img src="/assets/p2s-product.png" alt="Bambu Lab P2S printer product illustration" />; }
function DeviceStat({ label, value, icon, badge, progress }: { label: string; value: string; icon?: string; badge?: boolean; progress?: number }) { return <div className="tc-device-stat"><span>{icon && <Icon name={icon} size={14} />}{label}</span>{badge ? <Badge tone="green">{value}</Badge> : <b>{value}</b>}{progress != null && <div className="tc-progress"><i style={{ width: `${Math.max(0, Math.min(100, progress))}%` }} /></div>}{!badge && progress == null && <Spark values={[]} />}</div>; }
function Meta({ label, value, mono, status }: { label: string; value?: string | null; mono?: boolean; status?: boolean }) { return <div className="tc-meta"><span>{label}</span><b className={cls(mono && 'mono', status !== undefined && (status ? 'good-text' : 'muted-text'))}>{value || i18n.t('unavailable', { ns: 'common' })}</b></div>; }
function DeviceCommandTable({ commands }: { commands?: any[] }) { return <div className="tc-table-scroll"><table className="tc-table"><thead><tr><th>Created</th><th>Type</th><th>Status</th><th>Result</th></tr></thead><tbody>{commands?.map((c) => <tr key={c.id}><td className="mono">{fmtDate(c.created_at)}</td><td>{c.type}</td><td><Badge tone={c.status === 'ACKED' ? 'green' : c.status === 'FAILED' ? 'red' : 'amber'}>{c.status}</Badge></td><td>{c.error || c.id}</td></tr>)}</tbody></table>{!commands?.length && <div className="tc-empty-small">No command records available.</div>}</div>; }

const statusValues: Record<string, string[]> = {
  users: ['ACTIVE', 'DISABLED'], print_tasks: ['PENDING_REVIEW', 'QUEUED', 'PREPARING', 'READY', 'STARTING', 'PRINTING', 'PAUSED', 'COMPLETED', 'PICKED_UP', 'EXCEPTION', 'CANCELLED', 'REJECTED', 'CLOSED'],
  printers: ['OFFLINE', 'IDLE', 'RESERVED', 'PRINTING', 'PAUSED', 'NEEDS_BED_CLEAR', 'ERROR', 'MAINTENANCE'], models: ['DRAFT', 'VALIDATING', 'READY', 'LISTED', 'UNLISTED', 'INVALID'],
};
function DataExplorer() {
  const location = useLocation();
  const [schema, setSchema] = useState<any[]>([]), [table, setTable] = useState(''), [q, setQ] = useState(''), [search, setSearch] = useState(''), [page, setPage] = useState(1), [perPage, setPerPage] = useState(10), [statusFilter, setStatusFilter] = useState(''), [selected, setSelected] = useState<any>(null), [view, setView] = useState('Fields'), [sort, setSort] = useState(''), [direction, setDirection] = useState('desc');
  const [records, setRecords] = useState<any>(null), [loading, setLoading] = useState(true), [error, setError] = useState(''), [collectionFilter, setCollectionFilter] = useState(''), [breakglass, setBreakglass] = useState(false), [linked, setLinked] = useState<any[]>([]), [linkedLoading, setLinkedLoading] = useState(false);
  useEffect(() => { request<any>('/data/schema').then((x) => { setSchema(x.items ?? []); setTable((old) => old || x.items?.find((item: any) => item.name === 'print_tasks')?.name || x.items?.[0]?.name || ''); }).catch((e) => setError(e.message)); }, []);
  useEffect(() => { const initial = new URLSearchParams(location.search).get('q') ?? ''; setSearch(initial); setQ(initial); }, [location.search]);
  const load = useCallback(() => { if (!table) return; setLoading(true); setError(''); const params = new URLSearchParams({ page: String(page), perPage: String(perPage) }); if (q) params.set('q', q); if (statusFilter) params.set('status', statusFilter); if (sort) params.set('sort', sort); params.set('direction', direction); request<any>(`/data/${encodeURIComponent(table)}?${params}`).then((x) => { setRecords(x); if (!selected && x.rows?.[0]) setSelected(x.rows[0]); }).catch((e) => setError(e.message)).finally(() => setLoading(false)); }, [table, page, perPage, q, statusFilter, sort, direction]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (view !== 'Linked' || !table || !selected || !columnsFor(selected).length) return;
    const recordId = selected[columnsFor(selected)[0]];
    setLinkedLoading(true); setLinked([]);
    request<any>(`/data/${encodeURIComponent(table)}/${encodeURIComponent(String(recordId))}/linked`).then((x) => setLinked(x.links ?? [])).catch((e) => setError(e.message)).finally(() => setLinkedLoading(false));
  }, [view, selected, table]);
  function columnsFor(_row: any) { return records?.columns ?? []; }
  const list = schema.filter((x) => x.name.toLowerCase().includes(collectionFilter.toLowerCase()));
  const columns: string[] = records?.columns ?? [];
  async function copy(value: string) { try { await navigator.clipboard.writeText(value); } catch { setError('Clipboard permission is unavailable.'); } }
  return <>
    <PageTitle title="Data Explorer" subtitle="Platform-wide records, files, and operational data" right={<div className="tc-title-actions"><Badge><Icon name="lock" size={13} /> Read only</Badge><button className="tc-button danger-soft" onClick={() => setBreakglass((x) => !x)}><Icon name="warning" /> Break-glass / audited changes</button></div>} />
    <div className="tc-mode-banners"><div className="tc-readonly-banner"><Icon name="lock" /><b>Read only (default)</b><span>Safe, no changes allowed. Explore and debug platform data.</span></div><div className="tc-breakglass-banner"><Icon name="warning" /><div><b>Break-glass / audited changes <Badge tone="red">HIGH RISK</Badge></b><small>Emergency write access is not available in this console. No unrestricted SQL endpoint is exposed.</small></div><button className="tc-button" onClick={() => setBreakglass((x) => !x)}>Request access</button></div></div>
    {breakglass && <div className="tc-inline-alert">Break-glass is unavailable: this console is read-only and has no audited repair workflow configured.</div>}
    <div className="tc-explorer"><aside className="tc-collections"><div className="tc-collection-heading"><h2>Collections <span>({schema.length})</span></h2><button className="tc-icon-button" aria-label="Refresh collections" onClick={() => request<any>('/data/schema').then((x) => setSchema(x.items ?? [])).catch((e) => setError(e.message))}>＋</button></div><label className="tc-collection-search"><Icon name="search" /><input placeholder="Filter collections…" value={collectionFilter} onChange={(e) => setCollectionFilter(e.target.value)} /></label><div className="tc-collection-list">{list.map((x) => <button key={x.name} className={table === x.name ? 'selected' : ''} onClick={() => { setTable(x.name); setPage(1); setSelected(null); setStatusFilter(''); }}><Icon name="db" size={16} /><span>{x.label}</span><Badge>{Number(x.count).toLocaleString(i18n.language)}</Badge></button>)}</div></aside>
      <section className="tc-data-table"><div className="tc-data-title"><h2>{table || 'Collections'}</h2><span>{records ? `${Number(records.total).toLocaleString(i18n.language)} records` : 'Loading…'}</span><button className="tc-button compact" disabled><Icon name="layers" size={15} /> Schema</button><button className="tc-icon-button" onClick={load} aria-label="Refresh table"><Icon name="refresh" size={16} /></button></div><form className="tc-data-tools" onSubmit={(e) => { e.preventDefault(); setPage(1); setQ(search); }}><div className="tc-table-search"><Icon name="search" /><input placeholder="Search by id, user_id, model, file…" value={search} onChange={(e) => setSearch(e.target.value)} /></div><button className="tc-button compact">Search</button>{columns.includes('status') && <select aria-label="Filter by status" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}><option value="">All statuses</option>{statusValues[table]?.map((x) => <option key={x} value={x}>{x}</option>)}</select>}<select aria-label="Sort field" value={sort || columns[0] || ''} onChange={(e) => setSort(e.target.value)}>{columns.map((x) => <option key={x} value={x}>{x}</option>)}</select><button className="tc-button compact" type="button" onClick={() => setDirection((x) => x === 'desc' ? 'asc' : 'desc')}>{direction.toUpperCase()}</button></form>{error && <div className="tc-inline-alert">{error}</div>}<div className="tc-data-grid-wrap"><table className="tc-table tc-dense"><thead><tr><th></th>{columns.map((col) => <th key={col}><button onClick={() => { setSort(col); setDirection((v) => sort === col && v === 'desc' ? 'asc' : 'desc'); }}>{col}{sort === col ? direction === 'asc' ? ' ↑' : ' ↓' : ''}</button></th>)}</tr></thead><tbody>{records?.rows?.map((row: any, i: number) => <tr key={`${row[columns[0]]}-${i}`} className={selected === row ? 'selected' : ''} onClick={() => setSelected(row)}><td><span className="tc-row-select">{selected === row && <Icon name="check" size={12} />}</span></td>{columns.map((col) => <td key={col} title={String(row[col] ?? '—')}>{formatCell(row[col])}</td>)}</tr>)}</tbody></table>{loading && <div className="tc-loading">Loading rows…</div>}{!loading && records && !records.rows?.length && <div className="tc-empty-small">No records match this query.</div>}</div><footer className="tc-pagination"><span>{records ? `${(page - 1) * records.perPage + (records.rows?.length ? 1 : 0)}–${Math.min(page * records.perPage, records.total)} of ${records.total}` : '—'}</span><div className="tc-page-size">Rows per page<select aria-label="Rows per page" value={perPage} onChange={(e) => { setPerPage(Number(e.target.value)); setPage(1); }}><option value={10}>10</option><option value={25}>25</option><option value={50}>50</option></select></div><div><button disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>‹</button><b>{page}</b><button disabled={!records || page * records.perPage >= records.total} onClick={() => setPage((p) => p + 1)}>›</button></div></footer></section>
      <aside className="tc-inspector"><div className="tc-inspector-head"><div><span>Record:</span><b>{selected?.[columns[0]] ?? 'Select a record'}</b></div><button className="tc-icon-button" onClick={() => selected && void copy(String(selected[columns[0]] ?? ''))} aria-label="Copy record ID"><Icon name="copy" size={16} /></button></div><div className="tc-inspector-tabs">{['Fields', 'JSON', 'Linked'].map((x) => <button key={x} className={view === x ? 'active' : ''} onClick={() => setView(x)}>{x}{x === 'Linked' && linked.length ? ` (${linked.length})` : ''}</button>)}</div>{!selected ? <div className="tc-empty-small">Select a row to inspect its fields.</div> : view === 'Fields' ? <div className="tc-fields">{Object.entries(selected).map(([key, value]) => <div key={key}><span>{key}</span><b className={/id|_at|serial|ip/i.test(key) ? 'mono' : ''}>{formatCell(value)}</b><button onClick={() => void copy(String(value ?? ''))} aria-label={`Copy ${key}`}><Icon name="copy" size={13} /></button></div>)}</div> : view === 'JSON' ? <pre className="tc-json">{JSON.stringify(selected, null, 2)}</pre> : <div className="tc-linked-list">{linkedLoading ? <div className="tc-empty-small">Loading linked records…</div> : linked.length ? linked.map((item) => <button key={`${item.table}-${item.id}-${item.label}`} onClick={() => { setTable(item.table); setSearch(item.id); setQ(item.id); setPage(1); setSelected(null); setView('Fields'); }}><span><b>{item.label}</b><small>{item.summary}</small></span><Icon name="arrow" size={14} /></button>) : <div className="tc-empty-small">No linked records are available.</div>}</div>}</aside>
    </div>
    <div className="tc-bottom-grid"><Panel title="Object Storage / File Preview" right={<Badge>Read only</Badge>}><FilePreview /></Panel><Panel title="Audit Trail" subtitle="Real audit rows only"><AuditTrail /></Panel></div>
  </>;
}
function formatCell(value: any) { if (value === null || value === undefined || value === '') return '—'; if (typeof value === 'number') return value.toLocaleString(i18n.language); return String(value); }
function FilePreview() {
  const [items, setItems] = useState<any[]>([]), [selected, setSelected] = useState<any>(null), [src, setSrc] = useState(''), [error, setError] = useState('');
  useEffect(() => { request<any>('/data/files?perPage=6').then((x) => { setItems(x.rows ?? []); setSelected(x.rows?.[0] ?? null); }).catch((e) => setError(e.message)); }, []);
  useEffect(() => { let active = true; if (!selected || !['image/png', 'image/jpeg', 'image/webp'].includes(selected.content_type) || selected.size > 12 * 1024 * 1024) { setSrc(''); return; } fetch(`${apiRoot}/files/preview?key=${encodeURIComponent(selected.key)}`, { credentials: 'same-origin' }).then((r) => r.ok ? r.blob() : Promise.reject(new Error('Preview unavailable'))).then((blob) => { if (active) setSrc(URL.createObjectURL(blob)); }).catch((e) => setError(e.message)); return () => { active = false; }; }, [selected]);
  useEffect(() => () => { if (src) URL.revokeObjectURL(src); }, [src]);
  return <div className="tc-file-preview"><div className="tc-file-image">{src ? <img src={src} alt="Selected stored file preview" /> : <Icon name="file" size={36} />}</div><div className="tc-file-info">{selected ? <><b>{selected.key.split('/').pop()}</b><div><span>File ID</span><span className="mono">{selected.key}</span></div><div><span>Bucket / Path</span><span>{selected.key}</span></div><div><span>Size</span><span>{Number(selected.size).toLocaleString(i18n.language)} bytes</span></div><div><span>Hash</span><span className="mono">{selected.sha256 || 'UNAVAILABLE'}</span></div><div><span>Content Type</span><span>{selected.content_type}</span></div><div><span>Created At</span><span>{fmtDate(selected.created_at)}</span></div><select aria-label="Select file" value={selected.key} onChange={(e) => setSelected(items.find((x) => x.key === e.target.value))}>{items.map((x) => <option key={x.key} value={x.key}>{x.key}</option>)}</select></> : <div className="tc-empty-small">{error || 'No file records available.'}</div>}</div></div>;
}
function AuditTrail() {
  const [items, setItems] = useState<any[]>([]), [error, setError] = useState('');
  useEffect(() => { request<any>('/data/audit_logs?perPage=5').then((x) => setItems(x.rows ?? [])).catch((e) => setError(e.message)); }, []);
  return <div className="tc-audit-list">{items.length ? items.map((x) => <div key={x.id}><span className="tc-audit-dot" /><div><b>{x.action}</b><small>{x.entity_type}{x.entity_id ? ` · ${x.entity_id}` : ''}</small></div><span>{compactDate(x.created_at)}</span></div>) : <div className="tc-empty-small">{error || 'No audit records available.'}</div>}</div>;
}
function RedemptionSettings() {
  const { t } = useTranslation('tech');
  const [settings, setSettings] = useState<{ enabled: boolean; extraPoints: number } | null>(null);
  const [loading, setLoading] = useState(true), [saving, setSaving] = useState(false), [error, setError] = useState(''), [saved, setSaved] = useState(false);
  useEffect(() => { let active = true; request<{ enabled: boolean; extraPoints: number }>('/settings/redemption').then((value) => { if (active) setSettings(value); }).catch((e) => { if (active) setError(e.message); }).finally(() => { if (active) setLoading(false); }); return () => { active = false; }; }, []);
  async function save() {
    if (!settings || (settings.enabled && settings.extraPoints < 1)) return;
    setSaving(true); setError(''); setSaved(false);
    try { setSettings(await request('/settings/redemption', { method: 'PUT', body: JSON.stringify(settings) })); setSaved(true); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setSaving(false); }
  }
  return <>
    <PageTitle title={t('redemptionSettingsTitle')} subtitle={t('redemptionSettingsSubtitle')} />
    {error && <div className="tc-inline-alert" role="alert">{error}</div>}
    <Panel title={t('readyStampTitle')} subtitle={t('readyStampSubtitle')}>
      <div style={{ padding: 16, display: 'grid', gap: 18, maxWidth: 680 }}>
        {loading || !settings ? <div className="tc-loading">{t('loading')}</div> : <>
          <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10, cursor: 'pointer' }}>
            <input type="checkbox" checked={settings.enabled} onChange={(e) => setSettings({ ...settings, enabled: e.target.checked })} />
            <span><b>{t('readyStampEnabled')}</b><small style={{ display: 'block', color: 'var(--tc-muted)', marginTop: 4 }}>{t('readyStampToggleHelp')}</small></span>
          </label>
          <label style={{ display: 'grid', gap: 6, maxWidth: 320 }}>
            <span>{t('readyStampExtraPoints')}</span>
            <span className="row" style={{ gap: 8 }}><input type="number" min={1} max={100000} step={1} value={settings.extraPoints} disabled={!settings.enabled} onChange={(e) => setSettings({ ...settings, extraPoints: Number(e.target.value) })} aria-label={t('readyStampExtraPoints')} style={{ height: 35, width: 150, border: '1px solid var(--tc-line)', borderRadius: 6, padding: '0 9px' }} />{t('pointsPerItem')}</span>
            <small style={{ color: 'var(--tc-muted)' }}>{t('readyStampExtraHelp')}</small>
          </label>
          <div className="row" style={{ gap: 12 }}><button className="tc-button primary" disabled={loading || saving || !settings || (settings.enabled && settings.extraPoints < 1)} onClick={() => void save()}>{saving ? t('saving') : t('saveSettings')}</button>{saved && <Badge tone="green">{t('settingsSaved')}</Badge>}</div>
        </>}
      </div>
    </Panel>
  </>;
}
function NotConfigured({ title }: { title: string }) { return <><PageTitle title={title} subtitle="Technical operations" /><Panel title={`${title} is not configured`} subtitle="This route is reserved in the console navigation."><div className="tc-empty-small">No real data source or management action is currently connected to this page.</div></Panel></>; }
