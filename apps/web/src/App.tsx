import { ReactElement, useEffect, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { DEFAULT_MODULES, normalizeModules, type ModuleKey } from '@taiyue/shared';
import { useAuth } from './lib/auth';
import { connectRealtime, resetPracticeDirectory, resetPracticeFollowups, resetPracticePickup, resetPracticePoints, resetPracticePricing, resetPracticeRedemption, resetPracticeSchedule, resetPracticeStudentProfile, resetPracticeTasks, resetPracticeTeacherProfile } from './lib/api';
import { Loading } from './components/ui';
import { ConsoleShell } from './components/ConsoleShell';
import { Login, ChangePassword } from './pages/Auth';
import { Account } from './pages/shared/Account';
import { TaskDetail } from './pages/shared/TaskDetail';
import { TeacherPoints, TeacherPrint, Handout, TeacherTasks, TeacherClassroom, TeacherStudents, TeacherStudent } from './pages/teacher';
import { AdminShell, Today, Data, Print, Pickup, Points, Students, Catalog, Printers, Accounts, Orders, Resolve, StudentTimeline } from './pages/admin';
import { TechShell, TechSettings, TechAccounts, ModuleToggles, ExperimentLogs, PosterLibrary } from './pages/tech';
import { RedeemWorkbench } from './pages/store/RedeemWorkbench';
import { DeliveryWorkbench } from './pages/store/DeliveryWorkbench';
import { PointsWorkbench } from './pages/store/PointsWorkbench';
import { CoursePackages } from './pages/admin/CoursePackages';
import { ScheduleAdmin } from './pages/admin/ScheduleAdmin';
import { Followups } from './pages/admin/Followups';
import { OnboardingGuide } from './components/OnboardingGuide';
import { LearningCenter } from './pages/shared/LearningCenter';
import { Experiments } from './pages/admin/Experiments';

export function App() {
  const { me, loading } = useAuth();
  const loc = useLocation();
  const isPracticePath = loc.pathname.startsWith('/practice/');
  // 修复：TECH 在 /tech/* 路径下也保持 WebSocket 实时推送连接
  useEffect(() => { if (!isPracticePath && me) return connectRealtime(); }, [me?.id, isPracticePath]);
  useEffect(() => { window.scrollTo(0, 0); }, [loc.pathname]);
  if (loading) return <div className="ty phone"><Loading /></div>;
  if (!me) return <Login />;

  const modules = normalizeModules(me.modules ?? DEFAULT_MODULES);
  const storeHome = modules.points ? '/store/points' : '/store/redeem';
  const home = me.role === 'TECH' ? '/tech/orders' : storeHome;
  const canAdmin = me.role === 'ADMIN' || me.role === 'TECH';
  const isTech = me.role === 'TECH';
  const gate = (key: ModuleKey, el: ReactElement, allowTech = true) =>
    (modules[key] || (allowTech && isTech)) ? el : <Navigate to={home} replace />;

  return (
    <><Routes>
      {/* 统一门店工作台核心路由（周老师 ADMIN + 任课老师 TEACHER + TECH 共用） */}
      <Route path="/store/points" element={gate('points', <ConsoleShell><PointsWorkbench /></ConsoleShell>, false)} />
      <Route path="/store/redeem" element={<ConsoleShell><RedeemWorkbench /></ConsoleShell>} />
      <Route path="/store/delivery" element={<ConsoleShell><DeliveryWorkbench /></ConsoleShell>} />
      <Route path="/me" element={<ConsoleShell><Account home={home} /></ConsoleShell>} />
      <Route path="/me/password" element={<ConsoleShell><ChangePassword first={false} onDone={() => history.back()} /></ConsoleShell>} />

      {/* 老师旧路由平滑兼容与保留模块 */}
      {me.role === 'TEACHER' && <>
        <Route path="/t" element={<Navigate to={storeHome} replace />} />
        <Route path="/t/print" element={<Navigate to="/store/redeem" replace />} />
        <Route path="/t/handout" element={<Navigate to="/store/delivery" replace />} />
        <Route path="/t/points" element={<Navigate to="/store/points" replace />} />
        <Route path="/t/help" element={gate('onboarding', <ConsoleShell><LearningCenter /></ConsoleShell>)} />
        <Route path="/t/classroom" element={gate('schedule', <ConsoleShell><TeacherClassroom /></ConsoleShell>)} />
        <Route path="/practice/teacher/classroom" element={gate('onboarding', <TeacherClassroom />)} />
        <Route path="/practice/teacher/points" element={gate('onboarding', <PracticeTeacherPoints />)} />
        <Route path="/practice/teacher/redemption" element={gate('onboarding', <PracticeTeacherRedemption />)} />
        <Route path="/practice/teacher/tasks/*" element={gate('onboarding', <PracticeTeacherTasks />)} />
        <Route path="/practice/teacher/handout" element={gate('onboarding', <PracticeTeacherHandout />)} />
        <Route path="/t/tasks" element={<ConsoleShell><TeacherTasks /></ConsoleShell>} />
        <Route path="/t/students" element={<ConsoleShell><TeacherStudents /></ConsoleShell>} />
        <Route path="/t/students/:id" element={<ConsoleShell><TeacherStudent /></ConsoleShell>} />
        <Route path="/t/tasks/:id" element={<ConsoleShell><TaskDetail /></ConsoleShell>} />
        <Route path="/t/me" element={<Navigate to="/me" replace />} />
        <Route path="/t/me/password" element={<Navigate to="/me/password" replace />} />
      </>}

      {/* 店长管理模块（周老师 ADMIN 与 TECH 均在统一壳层内访问，按功能开关控制） */}
      {canAdmin && <>
        <Route path="/a" element={<AdminShell><Today /></AdminShell>} />
        <Route path="/a/help" element={gate('onboarding', <AdminShell><LearningCenter /></AdminShell>)} />
        <Route path="/a/data" element={gate('storeAnalytics', <AdminShell><Data /></AdminShell>)} />
        <Route path="/a/pickup" element={<AdminShell><Pickup /></AdminShell>} />
        <Route path="/a/students" element={<AdminShell><Students /></AdminShell>} />
        <Route path="/a/points" element={gate('points', <AdminShell><Points /></AdminShell>)} />
        <Route path="/a/courses" element={gate('coursePackages', <AdminShell><CoursePackages /></AdminShell>)} />
        <Route path="/practice/admin/courses" element={gate('onboarding', <AdminShell practice><CoursePackages /></AdminShell>)} />
        <Route path="/practice/admin/classes" element={gate('onboarding', <PracticeAdminDirectory />)} />
        <Route path="/practice/admin/schedule" element={gate('onboarding', <PracticeAdminSchedule />)} />
        <Route path="/practice/admin/followups" element={gate('onboarding', <PracticeAdminFollowups />)} />
        <Route path="/practice/admin/delivery" element={gate('onboarding', <PracticeAdminDelivery />)} />
        <Route path="/practice/admin/catalog" element={gate('onboarding', <PracticeAdminPricing />)} />
        <Route path="/practice/admin/profile" element={gate('onboarding', <PracticeAdminStudentProfile />)} />
        <Route path="/practice/admin/teacher-profile" element={gate('onboarding', <PracticeAdminTeacherProfile />)} />
        <Route path="/a/schedule" element={gate('schedule', <AdminShell><ScheduleAdmin /></AdminShell>)} />
        <Route path="/a/followups" element={gate('followups', <AdminShell><Followups /></AdminShell>)} />
        <Route path="/a/points/grant" element={gate('points', <ConsoleShell><PointsWorkbench /></ConsoleShell>)} />
        <Route path="/a/catalog" element={<AdminShell><Catalog /></AdminShell>} />
        <Route path="/a/accounts" element={<AdminShell><Accounts /></AdminShell>} />
        <Route path="/a/tasks/:id" element={<ConsoleShell><TaskDetail /></ConsoleShell>} />
      </>}

      {/* TECH 平台专属模块（全部挂载在同一个 ConsoleShell 下） */}
      {isTech && <>
        <Route path="/tech" element={<Navigate to="/tech/orders" replace />} />
        <Route path="/tech/orders" element={<TechShell><Orders Resolve={Resolve} /></TechShell>} />
        <Route path="/tech/experiment-logs" element={<TechShell><ExperimentLogs /></TechShell>} />
        <Route path="/tech/posters" element={<TechShell><PosterLibrary /></TechShell>} />
        <Route path="/tech/modules" element={<TechShell><ModuleToggles /></TechShell>} />
        <Route path="/tech/print" element={<TechShell><Print /></TechShell>} />
        <Route path="/tech/printers" element={<TechShell><Printers /></TechShell>} />
        <Route path="/tech/settings" element={<TechShell><TechSettings /></TechShell>} />
        <Route path="/tech/audit" element={<Navigate to="/a/accounts?tab=audit" replace />} />
        <Route path="/tech/accounts" element={<TechShell><TechAccounts /></TechShell>} />
        <Route path="/tech/experiments" element={gate('classroomExperiment', <TechShell><Experiments /></TechShell>, false)} />
        <Route path="/tech/me" element={<TechShell><Account home="/tech/orders" /></TechShell>} />
        <Route path="/tech/me/password" element={<TechShell><ChangePassword first={false} onDone={() => history.back()} /></TechShell>} />
      </>}
      <Route path="*" element={<Navigate to={home} replace />} />
    </Routes>{!isPracticePath && modules.onboarding && <OnboardingGuide me={me} />}</>
  );
}

function PracticeAdminDirectory() {
  const client = useQueryClient();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    resetPracticeDirectory();
    client.removeQueries({ queryKey: ['accounts', 'practice'] });
    client.removeQueries({ queryKey: ['classes', 'practice'] });
    setReady(true);
  }, [client]);
  return <AdminShell practice><section className="card col" aria-label="隔离练习环境" style={{ gap: 8, padding: 14, marginBottom: 16, border: '2px solid #3280a8', background: '#eef8fc' }}>
    <b>练习模式 · 班级、名单与批量导入</b>
    <p className="note" style={{ margin: 0 }}>操作只保存在当前浏览器内存。创建班级、虚构学生和老师，或预览并导入练习 CSV，都不会创建真实账号、登录密码、班级关系或经营数据；刷新页面会清空，练习也不会自动完成新手引导。</p>
    <Link to="/a/accounts?tab=classes" className="note">退出练习</Link>
  </section>{ready ? <Accounts /> : <Loading />}</AdminShell>;
}

function PracticeAdminSchedule() {
  const client = useQueryClient();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    resetPracticeSchedule();
    for (const key of ['classes', 'students', 'schedule-rules', 'completed-sessions', 'upcoming-sessions']) {
      client.removeQueries({ queryKey: [key, 'practice'] });
      if (key === 'students') client.removeQueries({ queryKey: [key, 'schedule', 'practice'] });
    }
    setReady(true);
  }, [client]);
  return <AdminShell practice>{ready ? <ScheduleAdmin practice /> : <Loading />}</AdminShell>;
}

function PracticeAdminFollowups() {
  const client = useQueryClient();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    resetPracticeFollowups();
    for (const key of ['followup-insights', 'followups', 'followup-metrics']) client.removeQueries({ queryKey: [key, 'practice'] });
    setReady(true);
  }, [client]);
  return <AdminShell practice>{ready ? <><section className="card col" aria-label="隔离练习环境" style={{ gap: 8, padding: 14, marginBottom: 16, border: '2px solid #3280a8', background: '#eef8fc' }}><b>练习模式 · 虚构学生跟进</b><p className="note" style={{ margin: 0 }}>下面的缺课记录和跟进操作只保存在当前页面内存，不会写入学生档案、审计记录或经营统计。刷新页面会重新开始。</p><Link to="/a/followups" className="note">退出练习</Link></section><Followups /></> : <Loading />}</AdminShell>;
}

function PracticeAdminStudentProfile() {
  const client = useQueryClient();
  const [ready, setReady] = useState(false), [profileOpen, setProfileOpen] = useState(true);
  useEffect(() => {
    resetPracticeStudentProfile();
    client.removeQueries({ queryKey: ['profile-student', 'practice-profile-student'] });
    client.removeQueries({ queryKey: ['profile-student-timeline', 'practice-profile-student'] });
    setReady(true);
  }, [client]);
  return <AdminShell practice>{ready ? <><section className="card col" aria-label="隔离练习环境" style={{ gap: 8, padding: 14, marginBottom: 16, border: '2px solid #3280a8', background: '#eef8fc' }}><b>练习模式 · 虚构学生档案</b><p className="note" style={{ margin: 0 }}>档案、课包、到课、积分和时间线均为虚构数据。修改基础资料只保存在当前页面内存；不会读取或写入真实档案、联系方式、审计或经营数据。</p><div className="row" style={{ flexWrap: 'wrap' }}>{!profileOpen && <button className="btn btn-b btn-sm" onClick={() => setProfileOpen(true)}>重新打开练习档案</button>}<Link to="/a/data?tab=classes" className="note">退出练习</Link></div></section>{profileOpen && <StudentTimeline id="practice-profile-student" onClose={() => setProfileOpen(false)} />}</> : <Loading />}</AdminShell>;
}

function PracticeAdminTeacherProfile() {
  const client = useQueryClient();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    resetPracticeTeacherProfile();
    client.removeQueries({ queryKey: ['accounts', 'practice'] });
    client.removeQueries({ queryKey: ['classes', 'practice'] });
    client.removeQueries({ queryKey: ['profile-teacher', 'practice'] });
    setReady(true);
  }, [client]);
  return <AdminShell practice>{ready ? <><section className="card col" aria-label="隔离练习环境" style={{ gap: 8, padding: 14, marginBottom: 16, border: '2px solid #3280a8', background: '#eef8fc' }}><b>练习模式 · 虚构教师档案</b><p className="note" style={{ margin: 0 }}>教师、班级历史、课堂、积分和交付记录都是虚构数据，只保存在当前浏览器内存；不会读取或写入真实账号、教学记录或经营数据。刷新页面会重新开始。</p><Link to="/a/accounts?tab=people" className="note">退出练习</Link></section><Accounts /></> : <Loading />}</AdminShell>;
}

function PracticeAdminDelivery() {
  const client = useQueryClient();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    resetPracticePickup();
    client.removeQueries({ queryKey: ['tasks', 'ready', 'practice'] });
    setReady(true);
  }, [client]);
  return <AdminShell practice>{ready ? <><section className="card col" aria-label="隔离练习环境" style={{ gap: 8, padding: 14, marginBottom: 16, border: '2px solid #3280a8', background: '#eef8fc' }}><b>练习模式 · 虚构成品交付</b><p className="note" style={{ margin: 0 }}>成品、学生和交付操作只存在当前浏览器内存。不会调用真实交付接口、修改订单或写入审计数据；刷新页面会重新开始。</p><Link to="/a/pickup" className="note">退出练习</Link></section><Pickup /></> : <Loading />}</AdminShell>;
}

function PracticeAdminPricing() {
  const client = useQueryClient();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    resetPracticePricing();
    client.removeQueries({ queryKey: ['models', 'practice'] });
    client.removeQueries({ queryKey: ['pricing', 'practice'] });
    client.removeQueries({ queryKey: ['pricing-preview', 'practice'] });
    setReady(true);
  }, [client]);
  return <AdminShell practice>{ready ? <><section className="card col" aria-label="隔离练习环境" style={{ gap: 8, padding: 14, marginBottom: 16, border: '2px solid #3280a8', background: '#eef8fc' }}><b>练习模式 · 虚构作品与定价</b><p className="note" style={{ margin: 0 }}>模型、状态、积分报价和保存操作只存在当前浏览器内存。可以练习编辑虚构模型、上架或下架及调价；不会上传文件、修改正式商品或价格，也不会写入审计记录。刷新页面会恢复初始示例。</p><Link to="/a/catalog?tab=price" className="note">退出练习</Link></section><Catalog /></> : <Loading />}</AdminShell>;
}

function PracticeTeacherPoints() {
  const client = useQueryClient();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    resetPracticePoints();
    for (const key of ['classes', 'students', 'reasons', 'quota']) client.removeQueries({ queryKey: [key, 'practice'] });
    setReady(true);
  }, [client]);
  return ready ? <TeacherPoints practice /> : <div className="ty phone"><Loading /></div>;
}

function PracticeTeacherTasks() {
  const client = useQueryClient();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    resetPracticeTasks();
    client.removeQueries({ queryKey: ['tasks', 'practice'] });
    client.removeQueries({ queryKey: ['task', 'practice'] });
    setReady(true);
  }, [client]);
  return ready ? <Routes><Route index element={<TeacherTasks practice />} /><Route path=":id" element={<TaskDetail practice />} /></Routes> : <div className="ty phone"><Loading /></div>;
}

function PracticeTeacherHandout() {
  const client = useQueryClient();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    resetPracticePickup();
    client.removeQueries({ queryKey: ['tasks', 'ready', 'practice'] });
    setReady(true);
  }, [client]);
  return ready ? <Handout practice /> : <div className="ty phone"><Loading /></div>;
}

function PracticeTeacherRedemption() {
  const client = useQueryClient();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    resetPracticeRedemption();
    for (const key of ['classes', 'students', 'models', 'fonts', 'designs', 'wishlist', 'quote']) client.removeQueries({ queryKey: [key, 'practice'] });
    setReady(true);
  }, [client]);
  return ready ? <TeacherPrint /> : <div className="ty phone"><Loading /></div>;
}
