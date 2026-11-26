import { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './lib/auth';
import { connectRealtime } from './lib/api';
import { Loading } from './components/ui';
import { Login, ChangePassword } from './pages/Auth';
import { Mall, MyTasks, MyPoints, Account } from './pages/student';
import { TaskDetail } from './pages/shared/TaskDetail';
import { TeacherHome, TeacherPoints, TeacherPrint, Handout, Reviews, TeacherTasks } from './pages/teacher';
import { AdminShell, Today, Data, Print, Pickup, Points, Catalog, Printers, Accounts } from './pages/admin';
import { TechApp } from './pages/tech/TechApp';

export function App() {
  const { me, loading } = useAuth();
  const loc = useLocation();
  useEffect(() => { if (!loc.pathname.startsWith('/tech') && me && !me.mustChangePassword) return connectRealtime(); }, [me?.id, me?.mustChangePassword, loc.pathname]);
  useEffect(() => { window.scrollTo(0, 0); }, [loc.pathname]);
  if (loc.pathname.startsWith('/tech')) return <TechApp />;
  if (loading) return <div className="ty phone"><Loading /></div>;
  if (!me) return <Login />;
  if (me.mustChangePassword) return <ChangePassword />;
  const home = me.role === 'STUDENT' ? '/s' : me.role === 'TEACHER' ? '/t' : '/a';
  return (
    <Routes>
      {me.role === 'STUDENT' && <>
        <Route path="/s" element={<Navigate to="/s/mall" replace />} />
        <Route path="/s/mall" element={<Mall />} />
        <Route path="/s/tasks" element={<MyTasks />} />
        <Route path="/s/tasks/:id" element={<TaskDetail />} />
        <Route path="/s/points" element={<MyPoints />} />
        <Route path="/s/me" element={<Account home="/s" />} />
        <Route path="/s/me/password" element={<ChangePassword first={false} onDone={() => history.back()} />} />
      </>}
      {me.role === 'TEACHER' && <>
        <Route path="/t" element={<TeacherHome />} />
        <Route path="/t/points" element={<TeacherPoints />} />
        <Route path="/t/print" element={<TeacherPrint />} />
        <Route path="/t/handout" element={<Handout />} />
        <Route path="/t/reviews" element={<Reviews />} />
        <Route path="/t/tasks" element={<TeacherTasks />} />
        <Route path="/t/tasks/:id" element={<TaskDetail />} />
        <Route path="/t/me" element={<Account home="/t" />} />
        <Route path="/t/me/password" element={<ChangePassword first={false} onDone={() => history.back()} />} />
      </>}
      {me.role === 'ADMIN' && <>
        <Route path="/a" element={<AdminShell><Today /></AdminShell>} />
        <Route path="/a/data" element={<AdminShell><Data /></AdminShell>} />
        <Route path="/a/print" element={<AdminShell><Print /></AdminShell>} />
        <Route path="/a/pickup" element={<AdminShell><Pickup /></AdminShell>} />
        <Route path="/a/points" element={<AdminShell><Points /></AdminShell>} />
        <Route path="/a/points/grant" element={<AdminShell><TeacherPoints embedded /></AdminShell>} />
        <Route path="/a/catalog" element={<AdminShell><Catalog /></AdminShell>} />
        <Route path="/a/printers" element={<AdminShell><Printers /></AdminShell>} />
        <Route path="/a/accounts" element={<AdminShell><Accounts /></AdminShell>} />
        <Route path="/a/tasks/:id" element={<TaskDetail />} />
      </>}
      <Route path="*" element={<Navigate to={home} replace />} />
    </Routes>
  );
}
