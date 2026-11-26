import { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './lib/auth';
import { connectRealtime } from './lib/api';
import { Loading } from './components/ui';
import { Login, Mfa, ChangePassword } from './pages/Auth';
import { Account } from './pages/shared/Account';
import { TaskDetail } from './pages/shared/TaskDetail';
import { TeacherHome, TeacherPoints, TeacherPrint, Handout, TeacherTasks, TeacherStudents, TeacherStudent } from './pages/teacher';
import { AdminShell, Today, Data, Print, Pickup, Points, Students, Catalog, Printers, Accounts, Orders, Resolve, Audit } from './pages/admin';
import { TechShell, TechSettings, TechAccounts } from './pages/tech';

export function App() {
  const { me, loading } = useAuth();
  const loc = useLocation();
  useEffect(() => { if (me && !me.mfa && !me.mustChangePassword) return connectRealtime(); }, [me?.id, me?.mfa, me?.mustChangePassword]);
  useEffect(() => { window.scrollTo(0, 0); }, [loc.pathname]);
  if (loading) return <div className="ty phone"><Loading /></div>;
  if (!me) return <Login />;
  if (me.mfa) return <Mfa mode={me.mfa} />;
  if (me.mustChangePassword) return <ChangePassword />;
  // 学生不登录（后端也会拒绝），这里只有老师和管理员
  const home = me.role === 'ADMIN' ? '/a' : me.role === 'TECH' ? '/tech' : '/t';
  return (
    <Routes>
      {me.role === 'TEACHER' && <>
        <Route path="/t" element={<TeacherHome />} />
        <Route path="/t/points" element={<TeacherPoints />} />
        <Route path="/t/print" element={<TeacherPrint />} />
        <Route path="/t/handout" element={<Handout />} />
        <Route path="/t/tasks" element={<TeacherTasks />} />
        <Route path="/t/students" element={<TeacherStudents />} />
        <Route path="/t/students/:id" element={<TeacherStudent />} />
        <Route path="/t/tasks/:id" element={<TaskDetail />} />
        <Route path="/t/me" element={<Account home="/t" />} />
        <Route path="/t/me/password" element={<ChangePassword first={false} onDone={() => history.back()} />} />
      </>}
      {me.role === 'ADMIN' && <>
        <Route path="/a" element={<AdminShell><Today /></AdminShell>} />
        <Route path="/a/data" element={<AdminShell><Data /></AdminShell>} />

        <Route path="/a/pickup" element={<AdminShell><Pickup /></AdminShell>} />
        <Route path="/a/students" element={<AdminShell><Students /></AdminShell>} />
        <Route path="/a/points" element={<AdminShell><Points /></AdminShell>} />
        <Route path="/a/points/grant" element={<AdminShell><TeacherPoints embedded /></AdminShell>} />
        <Route path="/a/catalog" element={<AdminShell><Catalog /></AdminShell>} />

        <Route path="/a/accounts" element={<AdminShell><Accounts /></AdminShell>} />
        <Route path="/a/tasks/:id" element={<TaskDetail />} />
      </>}
      {me.role === 'TECH' && <>
        <Route path="/tech" element={<TechShell><Orders Resolve={Resolve} /></TechShell>} />
        <Route path="/tech/orders" element={<TechShell><Orders Resolve={Resolve} /></TechShell>} />
        <Route path="/tech/print" element={<TechShell><Print /></TechShell>} />
        <Route path="/tech/printers" element={<TechShell><Printers /></TechShell>} />
        <Route path="/tech/settings" element={<TechShell><TechSettings /></TechShell>} />
        <Route path="/tech/audit" element={<TechShell><h1 style={{ fontSize: 32, fontWeight: 900 }}>操作记录</h1><Audit /></TechShell>} />
        <Route path="/tech/accounts" element={<TechShell><TechAccounts /></TechShell>} />
        <Route path="/tech/me" element={<Account home="/tech" />} />
        <Route path="/tech/me/password" element={<ChangePassword first={false} onDone={() => history.back()} />} />
      </>}
      <Route path="*" element={<Navigate to={home} replace />} />
    </Routes>
  );
}
