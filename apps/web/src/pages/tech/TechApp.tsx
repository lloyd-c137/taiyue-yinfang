import { FormEvent, ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { LanguageSwitcher } from '../../components/LanguageSwitcher';
import { syncLocaleForAccount } from '../../i18n';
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
  const [runtimeEnv, setRuntimeEnv] = useState('Loading');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({ operations: true, platform: false, recent: false });
  const [recentPaths, setRecentPaths] = useState<string[]>([]);
  const navigate = useNavigate();

  const refreshSession = useCallback(async () => {
    try { const res = await request<{ user: any }>('/auth/me'); setUser(res.user); if (res.user) await syncLocaleForAccount(res.user.preferredLocale, 'tech'); }
    catch { setUser(null); }
    finally { setAuthLoading(false); }
  }, []);
  useEffect(() => { void refreshSession(); }, [refreshSession]);
  useEffect(() => { fetch('/api/v1/health', { credentials: 'same-origin' }).then((r) => r.json()).then((x) => setRuntimeEnv(({ production: 'Production', staging: 'Staging', dev: 'Development' } as Record<string, string>)[x.env] ?? 'Unavailable')).catch(() => setRuntimeEnv('Unavailable')); }, []);
  useEffect(() => { if (location.pathname.startsWith('/tech')) setRecentPaths((items) => [location.pathname, ...items.filter((path) => path !== location.pathname)].slice(0, 5)); setNavOpen(false); }, [location.pathname]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); setSearchOpen((value) => !value); } if (event.key === 'Escape') { setSearchOpen(false); setMenuOpen(false); setNavOpen(false); } };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, []);

  async function submitLogin(e: FormEvent) {
    e.preventDefault(); setLoginBusy(true); setAuthError('');
    try { const result = await request<{ user: any }>('/auth/login', { method: 'POST', body: JSON.stringify({ login, password }) }); setUser(result.user); await syncLocaleForAccount(result.user.preferredLocale, 'tech'); setPassword(''); }
    catch (error) { setAuthError(error instanceof Error ? error.message : t('signIn')); }
    finally { setLoginBusy(false); }
  }
  async function logout() {
    try { await request('/auth/logout', { method: 'POST', body: '{}' }); } finally { setUser(null); navigate('/tech', { replace: true }); }
  }
  if (authLoading) return <div className="tech-root tc-auth-wait">{t('technicalConsole')}…</div>;
  if (!user) return <div className="tech-root tc-login-wrap"><form className="tc-login" onSubmit={submitLogin}>
    <div className="tc-brand-mark"><TechLogo /><b>TAIYUE CONSOLE</b></div>
    <div style={{ display: 'flex', justifyContent: 'flex-end' }}><LanguageSwitcher /></div>
    <div className="tc-login-copy"><h1>{t('signIn')}</h1><p>{t('technicalConsole')}</p></div>
    <label>{t('username')}<input autoComplete="username" value={login} onChange={(e) => setLogin(e.target.value)} required autoFocus /></label>
    <label>{t('password')}<input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
    {authError && <div className="tc-auth-error" role="alert">{authError}</div>}
    <button className="tc-button primary tc-login-submit" disabled={loginBusy}>{loginBusy ? '…' : t('signIn')} <Icon name="arrow" size={16} /></button>
    <p className="tc-login-note"><Icon name="lock" size={14} /> {t('authorizedOnly')}</p>
  </form></div>;

  return <div className="tech-root"><div className="tc-layout">
    <aside className="tc-sidebar">
      <Link to="/tech" className="tc-brand"><TechLogo /><span><b>TAIYUE CONSOLE</b><small><i /> {runtimeEnv}</small></span></Link>
      <nav className="tc-nav">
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
      </nav>
      <div className="tc-sidebar-bottom"><div className="tc-env-row"><span className="tc-green-dot" />{runtimeEnv}</div><div className="tc-privacy"><Icon name="lock" size={14} /> {t('readOnly')}</div></div>
    </aside>
    <div className="tc-main"><header className="tc-topbar"><button className="tc-mobile-menu" aria-label="Open navigation" aria-expanded={navOpen} onClick={() => setNavOpen(!navOpen)}><Icon name="menu" /></button><button className="tc-search-trigger" onClick={() => setSearchOpen(true)}><Icon name="search" /><span>{t('searchPlaceholder')}</span><kbd>⌘ K</kbd></button><div className="tc-topbar-right"><span className="tc-production"><i />{runtimeEnv}<Icon name="chevron" size={14} /></span><div className="tc-user-wrap"><button className="tc-user-button" onClick={() => setMenuOpen(!menuOpen)}><span className="tc-avatar">T</span><b>TECH_OWNER</b><Icon name="chevron" size={14} /></button>{menuOpen && <div className="tc-user-menu"><div className="tc-menu-user">{user.displayName || user.login}<small>{t('owner')}</small></div><LanguageSwitcher account="tech" /><button onClick={() => void logout()}>{t('signOut')}</button></div>}</div></div></header>
      {navOpen && <button className="tc-mobile-scrim" aria-label="Close navigation" onClick={() => setNavOpen(false)} />}
      <main className="tc-content">{location.pathname.startsWith('/tech/data') ? <DataExplorer /> : location.pathname === '/tech/devices/new' ? <AddPrinter /> : location.pathname.startsWith('/tech/devices/') ? <DeviceDetail /> : location.pathname === '/tech/devices' ? <DevicesPage /> : location.pathname === '/tech' || location.pathname === '/tech/' ? <Overview /> : <NotConfigured title={location.pathname.split('/').pop()?.replace(/^[a-z]/, (x) => x.toUpperCase()) || 'Page'} />}</main>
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
function NavLink({ label, href, icon, current }: { label: string; href: string; icon: string; current: string }) { return <Link to={href} className={cls('tc-nav-item', current === href ? 'active' : '')}><Icon name={icon} /><span>{label}</span></Link>; }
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
function Glance({ label, value, icon }: { label: string; value: any; icon: string }) { return <div className="tc-glance-row"><Icon name={icon} /><span>{label}</span><b>{value ?? '—'}</b></div>; }

function AddPrinter() {
  const { t } = useTranslation('tech');
  const { data: gateways } = useLoad<any>('/gateways');
  const [form, setForm] = useState({ name: '', gatewayId: '', lanIp: '', serial: '', accessCode: '' });
  const [printerId, setPrinterId] = useState(''), [test, setTest] = useState<any>(null), [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  useEffect(() => { if (!form.gatewayId && gateways?.items?.length) setForm((x) => ({ ...x, gatewayId: gateways.items[0].id })); }, [gateways, form.gatewayId]);
  async function save() {
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await request<any>('/devices', { method: 'POST', headers: { 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ ...form, model: 'Bambu Lab P2S' }) });
      setPrinterId(result.id); setForm((x) => ({ ...x, accessCode: '' })); setNotice(t('configSaved'));
    } catch (e) { setError(e instanceof Error ? e.message : t('testFailed')); }
    finally { setBusy(false); }
  }
  async function runTest() {
    if (!printerId) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const started = await request<any>(`/devices/${encodeURIComponent(printerId)}/test-connection`, { method: 'POST', headers: { 'idempotency-key': crypto.randomUUID() }, body: '{}' });
      setTest({ id: started.id, status: 'QUEUED' });
      const until = Date.now() + 65_000;
      while (Date.now() < until) {
        await new Promise((resolve) => setTimeout(resolve, 1800));
        const current = await request<any>(`/connection-tests/${encodeURIComponent(started.id)}`); setTest(current);
        if (['PASS', 'FAIL', 'TIMEOUT'].includes(current.status)) {
          setNotice(current.status === 'PASS' ? t('testPassed') : t('testFailed'));
          break;
        }
      }
    } catch (e) { setError(e instanceof Error ? e.message : t('testFailed')); }
    finally { setBusy(false); }
  }
  async function activate() {
    if (!printerId || test?.status !== 'PASS') return;
    setBusy(true); setError('');
    try { await request(`/devices/${encodeURIComponent(printerId)}/activate`, { method: 'POST', body: '{}' }); setNotice(t('activationConnected')); }
    catch (e) { setError(e instanceof Error ? e.message : t('testFailed')); }
    finally { setBusy(false); }
  }
  return <>
    <PageTitle title={t('addPrinter')} subtitle={t('p2sOnly')} />
    <Panel title={t('configuration')} subtitle={t('serialHelp')} className="tc-add-printer">
      <div className="tc-printer-form">
        <label>{t('name')}<input value={form.name} placeholder={t('enterName')} onChange={(e) => setForm({ ...form, name: e.target.value })} disabled={!!printerId} /></label>
        <label>{t('model')}<input value="Bambu Lab P2S" readOnly /></label>
        <label>{t('store')}<input value="main" readOnly /></label>
        <label>{t('gateway')}<select value={form.gatewayId} onChange={(e) => setForm({ ...form, gatewayId: e.target.value })} disabled={!!printerId}><option value="">{t('noGateway')}</option>{gateways?.items?.map((g: any) => <option key={g.id} value={g.id}>{g.name} · {g.id}</option>)}</select></label>
        <label>{t('lanIp')}<input inputMode="decimal" value={form.lanIp} placeholder="192.168.1.20" onChange={(e) => setForm({ ...form, lanIp: e.target.value })} disabled={!!printerId} /></label>
        <label>{t('serial')}<input autoCapitalize="characters" value={form.serial} onChange={(e) => setForm({ ...form, serial: e.target.value })} disabled={!!printerId} /></label>
        <label className="tc-form-wide">{t('accessCode')}<input type="password" autoComplete="new-password" value={form.accessCode} onChange={(e) => setForm({ ...form, accessCode: e.target.value })} disabled={!!printerId} /></label>
        <small className="tc-form-wide">{t('accessCodeHint')}</small>
      </div>
      {error && <div className="tc-error-line" role="alert">{error}</div>}{notice && <div className="tc-success-line" role="status">{notice}</div>}
      <div className="tc-command-buttons">
        {!printerId ? <button className="tc-button primary" disabled={busy || !form.name || !form.gatewayId || !form.lanIp || !form.serial || !form.accessCode} onClick={() => void save()}>{t('saveConfiguration')}</button> : <><button className="tc-button" disabled={busy} onClick={() => void runTest()}>{t('testConnection')}</button><button className="tc-button primary" disabled={busy || test?.status !== 'PASS'} onClick={() => void activate()}>{t('activateDevice')}</button></>}
        <Link className="tc-button" to="/tech/devices">{t('cancel')}</Link>
      </div>
      {printerId && <div className="tc-probe-results"><b>{test?.status === 'PASS' ? t('connected') : test?.status || t('notTested')}</b>{test && <div className="tc-probe-grid">{[['network_result', t('network')], ['tls_result', t('tlsIdentity')], ['identity_result', t('serial')], ['mqtt_auth_result', t('mqttAuth')], ['subscribe_result', t('subscribe')], ['telemetry_result', t('status')], ['ftps_result', t('ftps')]].map(([key, label]) => <span key={key}>{label}<b>{test[key] ?? 'NOT TESTED'}</b></span>)}</div>}{test?.error_code && <code>{test.error_code}</code>}</div>}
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
  const { data, loading, error, reload } = useLoad<any>(`/devices/${encodeURIComponent(deviceId ?? '')}`);
  const [tab, setTab] = useState('Overview'), [pending, setPending] = useState(false), [command, setCommand] = useState<any>(null), [commandError, setCommandError] = useState(''), [notice, setNotice] = useState('');
  const [diagnosticBusy, setDiagnosticBusy] = useState(false), [diagnosticError, setDiagnosticError] = useState('');
  const d = data?.device, t = d?.telemetry, fresh = d && !d.stale, live = !!(fresh && d.gatewayOnline && d.connection === 'ONLINE' && d.driver === 'LAN'), idle = live && !d.taskOccupied && ['IDLE', 'FINISH'].includes(String(t?.deviceState ?? '').toUpperCase());
  async function setLight(value: 'on' | 'off') {
    if (!idle || pending) return;
    if (!window.confirm(`Send ${value.toUpperCase()} to ${d.name}? The printer must remain idle.`)) return;
    setPending(true); setCommandError(''); setNotice('');
    try {
      const result = await request(`/devices/${encodeURIComponent(d.id)}/light`, { method: 'POST', headers: { 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ value }) });
      setCommand(result);
      if (result.id) {
        const end = Date.now() + 30_000;
        while (Date.now() < end) {
          await new Promise((resolve) => setTimeout(resolve, 1500));
          const current = await request<any>(`/commands/${encodeURIComponent(result.id)}`); setCommand(current);
          if (current.status === 'FAILED' || current.telemetryConfirmed) break;
        }
      }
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
        await new Promise((resolve) => setTimeout(resolve, 1800));
        const current = await request<any>(`/connection-tests/${encodeURIComponent(started.id)}`);
        if (['PASS', 'FAIL', 'TIMEOUT'].includes(current.status)) break;
      }
      await reload();
    } catch (e) { setDiagnosticError(e instanceof Error ? e.message : tx('testFailed')); }
    finally { setDiagnosticBusy(false); }
  }
  const tabs = ['Overview', 'Diagnostics', 'Commands', 'Logs', 'Settings'];
  if (loading && !data) return <div className="tc-loading">Loading device record…</div>;
  if (!d) return <><PageTitle title="Device unavailable" subtitle={error || 'No device record was returned.'} /><Link to="/tech/devices" className="tc-text-link">Back to devices</Link></>;
  const diagnosticItems: [string, any][] = [[tx('network'), data.diagnostics.network], [tx('tlsIdentity'), { ...data.diagnostics.tlsIdentity, status: data.diagnostics.tlsIdentity.status === 'PASS' && data.diagnostics.tlsIdentity.identity !== 'PASS' ? data.diagnostics.tlsIdentity.identity : data.diagnostics.tlsIdentity.status }], [tx('mqttAuth'), data.diagnostics.mqttAuth], [tx('subscribe'), data.diagnostics.subscribe], [tx('heartbeat'), data.diagnostics.heartbeat], [tx('ftps'), data.diagnostics.ftps], [tx('status'), data.diagnostics.telemetry]];
  const title = `${d.model} · ${d.name}`;
  return <>
    <div className="tc-device-heading"><Link className="tc-back" to="/tech/devices" aria-label="Back"><span>←</span></Link><h1>{title}</h1><Badge tone={live ? 'green' : 'amber'}>{live ? 'Online' : d.stale ? 'Stale / Offline' : 'Gateway Offline'}</Badge><Badge>{d.driver === 'LAN' ? 'MQTTs' : 'SIMULATED'}</Badge><Badge>{d.driver === 'LAN' ? 'LAN Only' : 'Local Fixture'}</Badge><Badge>Store: {d.storeId ?? '—'}</Badge></div>
    <div className="tc-tabs">{tabs.map((x) => <button key={x} className={tab === x ? 'active' : ''} onClick={() => setTab(x)}>{x}</button>)}</div>
    {tab === 'Overview' && <>
      <div className="tc-device-grid"><Panel title="Printer Overview" right={<span className={cls('tc-last-seen', live ? 'online' : '')}><i />Last Telemetry: {fmtDate(d.lastTelemetryAt)}{!fresh && ' · STALE'}</span>} className="tc-printer-overview"><div className="tc-printer-overview-body"><div className="tc-printer-illustration"><PrinterIllustration /></div><div className="tc-printer-data"><div className="tc-printer-stats"><DeviceStat label="Nozzle Temp" value={t?.nozzle == null ? 'UNAVAILABLE' : `${t.nozzle}°C`} icon="pulse" /><DeviceStat label="Bed Temp" value={t?.bed == null ? 'UNAVAILABLE' : `${t.bed}°C`} icon="pulse" /><DeviceStat label="Status" value={d.driver === 'LAN' ? fresh ? t?.deviceState ?? 'UNAVAILABLE' : 'STALE' : `SIMULATED · ${t?.deviceState ?? 'UNAVAILABLE'}`} badge /><DeviceStat label="Progress" value={t?.progress == null ? 'UNAVAILABLE' : `${t.progress}%`} progress={t?.progress} /></div><div className="tc-device-meta"><Meta label="Serial Number" value={d.serial} mono /><Meta label="Model" value={d.model} /><Meta label="IP Address" value={d.lanIp} mono /><Meta label="Device ID" value={d.id} mono /><Meta label="Gateway" value={d.gatewayOnline ? 'Connected' : 'Offline'} status={d.gatewayOnline} /><Meta label="Connection" value={d.connection === 'ONLINE' ? 'MQTTs (LAN)' : 'Offline'} /><Meta label="Remaining" value={t?.remainingMin == null ? 'UNAVAILABLE' : `${t.remainingMin} min`} /><Meta label="Error Code" value={t?.hms ? (t.hms.length ? t.hms.map((x: any) => x.code).join(', ') : '0') : 'UNAVAILABLE'} mono /></div></div></div></Panel>
        <Panel title={tx('diagnostics')} right={<button className="tc-text-link" onClick={() => void runDiagnostics()} disabled={diagnosticBusy}><Icon name="play" size={15} /> {diagnosticBusy ? tx('testPending') : tx('testNow')}</button>} className="tc-diagnostics">{diagnosticItems.map(([label, item]: any) => <div className="tc-diagnostic-row" key={label}><Icon name={label === tx('network') ? 'pulse' : label === tx('ftps') ? 'file' : label === tx('tlsIdentity') ? 'shield' : 'server'} /><span>{label}</span><Badge tone={item.status === 'PASS' ? 'green' : item.status === 'FAIL' ? 'red' : 'neutral'}>{item.status}</Badge><small>{item.detail}</small></div>)}{data.diagnostics.errorCode && <code>{data.diagnostics.errorCode}</code>}{diagnosticError && <div className="tc-error-line">{diagnosticError}</div>}</Panel>
      </div>
      <div className="tc-device-lower"><Panel title="Command Center" subtitle="Verified low-risk commands over the store Gateway." className="tc-command-center"><div className="tc-command-buttons"><button className="tc-button" disabled={!idle || pending} onClick={() => void setLight('on')}><Icon name="lamp" /> Light On</button><button className="tc-button" disabled={!idle || pending} onClick={() => void setLight('off')}><Icon name="lamp" /> Light Off</button><button className="tc-button" onClick={reload} disabled={pending}><Icon name="refresh" /> Refresh</button></div>{(!idle) && <p className="tc-disabled-note">Light commands require fresh telemetry and an idle printer.</p>}<div className="tc-disabled-command"><button disabled><Icon name="play" /> Start Print <Icon name="lock" size={14} /></button><span>Disabled · not available in the technical console</span></div><div className="tc-disabled-command"><button disabled>Move Axis <Icon name="lock" size={14} /></button><span>Disabled · motion control is not implemented</span></div>{commandError && <div className="tc-error-line">{commandError}</div>}{command && <div className="tc-command-result"><b>Latest command</b><Badge tone={command.telemetryConfirmed ? 'green' : command.status === 'FAILED' ? 'red' : 'amber'}>{command.telemetryConfirmed ? 'Telemetry confirmed' : command.status}</Badge><small>{command.id} · Publish ACK: {command.acked_at ? 'received' : 'pending'} · Telemetry: {command.telemetryConfirmed ? 'confirmed' : 'pending'}</small></div>}{notice && <div>{notice}</div>}</Panel>
        <Panel title="Printer Configuration" className="tc-config"><Meta label="Material Profile" value="Not configured" /><Meta label="Nozzle Size" value="Not configured" /><Meta label="Last Maintenance" value="Unavailable" /><Meta label="Firmware Version" value={t?.firmware ?? 'Unavailable'} /><div className="tc-safety-note"><Icon name="warning" /> Safety notes are not configured for this printer.</div></Panel></div>
      <Panel title="Live Event Log" subtitle="Gateway commands, ACK status, and real telemetry updates."><div className="tc-table-scroll"><table className="tc-table"><thead><tr><th>Time</th><th>ACK</th><th>Event Type</th><th>Message</th></tr></thead><tbody>{data.events?.map((x: any, i: number) => <tr key={`${x.time}-${i}`}><td className="mono">{fmtDate(x.time)}</td><td><Badge tone={x.status === 'ACKED' ? 'green' : x.status === 'FAILED' ? 'red' : 'amber'}>{x.status}</Badge></td><td>{x.event}</td><td>{x.message}</td></tr>)}</tbody></table>{!data.events?.length && <div className="tc-empty-small">No recent device events.</div>}</div></Panel>
    </>}
    {tab === 'Diagnostics' && <Panel title="Connection Diagnostics" subtitle="Only checks backed by the currently reported Gateway/device data are marked PASS.">{diagnosticItems.map(([label, item]: any) => <div className="tc-diagnostic-row" key={label}><Icon name="pulse" /><span>{label}</span><Badge tone={item.status === 'PASS' ? 'green' : 'neutral'}>{item.status}</Badge><small>{item.detail}</small></div>)}</Panel>}
    {tab === 'Commands' && <Panel title="Command History" subtitle="Only the verified chamber light command is available."><DeviceCommandTable commands={data.commands} /></Panel>}
    {tab === 'Logs' && <Panel title="Device Logs" subtitle="Recent Gateway command records and telemetry reports."><DeviceCommandTable commands={data.commands} /></Panel>}
    {tab === 'Settings' && <Panel title="Printer Settings" subtitle="Read-only device configuration."><div className="tc-empty-small">Device configuration changes are not supported in this console.</div></Panel>}
  </>;
}
function PrinterIllustration() { return <img src="/assets/p2s-product.png" alt="Bambu Lab P2S printer product illustration" />; }
function DeviceStat({ label, value, icon, badge, progress }: { label: string; value: string; icon?: string; badge?: boolean; progress?: number }) { return <div className="tc-device-stat"><span>{icon && <Icon name={icon} size={14} />}{label}</span>{badge ? <Badge tone="green">{value}</Badge> : <b>{value}</b>}{progress != null && <div className="tc-progress"><i style={{ width: `${Math.max(0, Math.min(100, progress))}%` }} /></div>}{!badge && progress == null && <Spark values={[]} />}</div>; }
function Meta({ label, value, mono, status }: { label: string; value?: string | null; mono?: boolean; status?: boolean }) { return <div className="tc-meta"><span>{label}</span><b className={cls(mono && 'mono', status !== undefined && (status ? 'good-text' : 'muted-text'))}>{value || 'UNAVAILABLE'}</b></div>; }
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
function NotConfigured({ title }: { title: string }) { return <><PageTitle title={title} subtitle="Technical operations" /><Panel title={`${title} is not configured`} subtitle="This route is reserved in the console navigation."><div className="tc-empty-small">No real data source or management action is currently connected to this page.</div></Panel></>; }
