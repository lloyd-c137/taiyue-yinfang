import { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './lib/auth';
import { connectRealtime } from './lib/api';
import { Loading } from './components/ui';
import { Login, ChangePassword } from './pages/Auth';
import { Account } from './pages/shared/Account';
import { TaskDetail } from './pages/shared/TaskDetail';
import { TeacherHome, TeacherPoints, TeacherPrint, Handout, TeacherTasks, TeacherClassroom } from './pages/teacher';
import { AdminShell, Today, Data, Print, Pickup, Points, Catalog, Printers, Accounts } from './pages/admin';
import { TechApp } from './pages/tech/TechApp';
import { CoursePackages } from './pages/admin/CoursePackages';
import { ScheduleAdmin } from './pages/admin/ScheduleAdmin';
import { Followups } from './pages/admin/Followups';
import { OnboardingGuide } from './components/OnboardingGuide';

export function App() {
  const { me, loading } = useAuth();
  const loc = useLocation();
  const isTechPath = loc.pathname.startsWith('/tech');
  const isPracticePath = loc.pathname.startsWith('/practice/');
  useEffect(() => { if (!isTechPath && !isPracticePath && me && !me.mustChangePassword) return connectRealtime(); }, [me?.id, me?.mustChangePassword, isTechPath, isPracticePath]);
  useEffect(() => { window.scrollTo(0, 0); }, [loc.pathname]);
  if (loc.pathname.startsWith('/tech')) return <TechApp />;
  if (loading) return <div className="ty phone"><Loading /></div>;
  if (!me) return <Login />;
  if (me.mustChangePassword) return <ChangePassword />;
  // 学生不登录（后端也会拒绝），这里只有老师和管理员
  const home = me.role === 'ADMIN' ? '/a' : '/t';
  return (
    <><Routes>
      {me.role === 'TEACHER' && <>
        <Route path="/t" element={<TeacherHome />} />
        <Route path="/t/classroom" element={<TeacherClassroom />} />
        <Route path="/practice/teacher/classroom" element={<TeacherClassroom />} />
        <Route path="/t/points" element={<TeacherPoints />} />
        <Route path="/t/print" element={<TeacherPrint />} />
        <Route path="/t/handout" element={<Handout />} />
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
        <Route path="/a/courses" element={<AdminShell><CoursePackages /></AdminShell>} />
        <Route path="/practice/admin/courses" element={<AdminShell practice><CoursePackages /></AdminShell>} />
        <Route path="/a/schedule" element={<AdminShell><ScheduleAdmin /></AdminShell>} />
        <Route path="/a/followups" element={<AdminShell><Followups /></AdminShell>} />
        <Route path="/a/points/grant" element={<AdminShell><TeacherPoints embedded /></AdminShell>} />
        <Route path="/a/catalog" element={<AdminShell><Catalog /></AdminShell>} />
        <Route path="/a/printers" element={<AdminShell><Printers /></AdminShell>} />
        <Route path="/a/accounts" element={<AdminShell><Accounts /></AdminShell>} />
        <Route path="/a/tasks/:id" element={<TaskDetail />} />
      </>}
      <Route path="*" element={<Navigate to={home} replace />} />
    </Routes>{!isPracticePath && <OnboardingGuide me={me} />}</>
  );
}
