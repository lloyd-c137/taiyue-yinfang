import { FormEvent, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiErr, api, inPracticeMode } from '../../lib/api';
import { Icon, Loading, Toast } from '../../components/ui';

type Student = { id: string; name: string; login: string; classes: string | null };
type Enrollment = { id: string; courseType: string; enrolledAt: string; status: string; note: string | null };
type CoursePackage = { id: string; enrollmentId: string | null; name: string; purchasedCredits: number; giftedCredits: number; paidAmountCents: number | null; purchasedAt: string; validFrom: string; expiresAt: string | null; status: string; note: string | null; balance: number };
type CreditEntry = { id: string; packageId: string; kind: string; creditsDelta: number; reason: string | null; actorId: string; createdAt: string; reversesId: string | null };
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date());
const localDate = (value: string) => `${value}T00:00:00+08:00`;
const dateLabel = (value: string) => new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', year: 'numeric', month: 'long', day: 'numeric' }).format(new Date(value));

export function CoursePackages() {
  const practice = inPracticeMode();
  const scope = practice ? 'practice' : 'live';
  const [studentId, setStudentId] = useState(''), [search, setSearch] = useState(''), [notice, setNotice] = useState('');
  const [courseType, setCourseType] = useState('书法课'), [enrolledAt, setEnrolledAt] = useState(today()), [enrollmentNote, setEnrollmentNote] = useState('');
  const [packageName, setPackageName] = useState(''), [purchasedCredits, setPurchasedCredits] = useState('10'), [giftedCredits, setGiftedCredits] = useState('0'), [paidYuan, setPaidYuan] = useState(''), [purchasedAt, setPurchasedAt] = useState(today()), [validFrom, setValidFrom] = useState(today()), [expiresAt, setExpiresAt] = useState(''), [packageNote, setPackageNote] = useState('');
  const [adjustDelta, setAdjustDelta] = useState(''), [adjustReason, setAdjustReason] = useState('');
  const [refundCredits, setRefundCredits] = useState(''), [refundYuan, setRefundYuan] = useState(''), [refundReason, setRefundReason] = useState('');
  const packageRequest = useRef({ fingerprint: '', key: crypto.randomUUID() });
  const client = useQueryClient();
  const studentsKey = ['course-student-search', scope, search];
  const profileKey = ['course-profile', scope, studentId];
  const students = useQuery({ queryKey: studentsKey, queryFn: () => api<{ items: Student[] }>(`/students?q=${encodeURIComponent(search)}`) });
  const profile = useQuery({ queryKey: profileKey, enabled: !!studentId, queryFn: () => api<{ enrollments: Enrollment[]; packages: CoursePackage[]; ledger: CreditEntry[] }>(`/admin/courses/students/${encodeURIComponent(studentId)}`) });
  const selectedStudent = useMemo(() => students.data?.items.find((item) => item.id === studentId), [students.data, studentId]);
  const refresh = async () => { await Promise.all([client.invalidateQueries({ queryKey: profileKey }), client.invalidateQueries({ queryKey: ['course-student-search', scope] })]); };
  const enroll = useMutation({ mutationFn: (body: unknown) => api('/admin/courses/enrollments', { body }), onSuccess: async () => { setNotice('报名记录已保存'); setEnrollmentNote(''); await refresh(); }, onError: (error) => setNotice(error instanceof Error ? error.message : '保存失败') });
  const createPackage = useMutation({ mutationFn: ({ body, key }: { body: unknown; key: string }) => api('/admin/courses/packages', { body, idempotencyKey: key }), onSuccess: async () => { setNotice('课包和课时流水已保存'); packageRequest.current = { fingerprint: '', key: crypto.randomUUID() }; setPackageName(''); setPackageNote(''); await refresh(); }, onError: (error) => setNotice(error instanceof Error ? error.message : '保存失败') });
  const adjust = useMutation({ mutationFn: ({ packageId, body, key }: { packageId: string; body: unknown; key: string }) => api(`/admin/courses/packages/${encodeURIComponent(packageId)}/entries`, { body, idempotencyKey: key }), onSuccess: async () => { setNotice('课时纠正已记入流水'); setAdjustDelta(''); setAdjustReason(''); await refresh(); }, onError: (error) => setNotice(error instanceof Error ? error.message : '保存失败') });
  const refund = useMutation({ mutationFn: ({ packageId, body, key }: { packageId: string; body: unknown; key: string }) => api(`/admin/courses/packages/${encodeURIComponent(packageId)}/entries`, { body, idempotencyKey: key }), onSuccess: async () => { setNotice('退款和课时变化已记入流水'); setRefundCredits(''); setRefundYuan(''); setRefundReason(''); await refresh(); }, onError: (error) => setNotice(error instanceof Error ? error.message : '退款记录失败') });
  const changeStatus = useMutation({ mutationFn: ({ packageId, status }: { packageId: string; status: string }) => api(`/admin/courses/packages/${encodeURIComponent(packageId)}/status`, { body: { status } }), onSuccess: async () => { setNotice('课包状态已更新'); await refresh(); }, onError: (error) => setNotice(error instanceof Error ? error.message : '更新失败') });

  function submitEnrollment(event: FormEvent) {
    event.preventDefault();
    if (!studentId) return setNotice('请先选择学生');
    enroll.mutate({ studentId, courseType, enrolledAt: localDate(enrolledAt), note: enrollmentNote.trim() || undefined });
  }
  function submitPackage(event: FormEvent) {
    event.preventDefault();
    if (!studentId) return setNotice('请先选择学生');
    const price = paidYuan.trim() === '' ? null : Math.round(Number(paidYuan) * 100);
    if (price != null && (!Number.isSafeInteger(price) || price < 0)) return setNotice('实付金额格式不正确');
    const body = { studentId, enrollmentId: profile.data?.enrollments.find((item) => item.status === 'ACTIVE')?.id, name: packageName.trim(), purchasedCredits: Number(purchasedCredits), giftedCredits: Number(giftedCredits), paidAmountCents: price, purchasedAt: localDate(purchasedAt), validFrom: localDate(validFrom), expiresAt: expiresAt ? localDate(expiresAt) : null, note: packageNote.trim() || undefined };
    const fingerprint = JSON.stringify(body);
    if (packageRequest.current.fingerprint !== fingerprint) packageRequest.current = { fingerprint, key: crypto.randomUUID() };
    createPackage.mutate({ body, key: packageRequest.current.key });
  }

  return <div className="col" style={{ gap: 18 }} data-tour="admin-packages">
    {practice && <section className="card col" aria-label="隔离练习环境" style={{ gap: 8, padding: 14, border: '2px solid #3280a8', background: '#eef8fc' }}><b>练习模式 · 虚构学生与课包</b><p className="note" style={{ margin: 0 }}>报名、课包和流水只保存在当前浏览器内存，不会写入正式档案、课时账本或经营统计。刷新页面会重新开始。</p><Link to="/a/courses" className="note">退出练习</Link></section>}
    <div className="spread" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}><div><h1 style={{ fontSize: 32, fontWeight: 900 }}>报名与课包</h1><p className="note">记录报名和付款事实；课时余额根据独立流水计算，积分不会自动变成课时。</p></div></div>
    <section className="card student-picker-panel">
      <div className="col student-picker-panel-content">
        <h2 style={{ fontSize: 20, fontWeight: 800 }}>选择学生</h2>
        <input className="input student-picker-search" aria-label="搜索学生" placeholder="输入姓名、账号或拼音首字母" value={search} onChange={(event) => { setSearch(event.target.value); setStudentId(''); }} />
        <div className="row student-picker-options">
          {students.isLoading ? <Loading /> : students.data?.items.slice(0, 12).map((student) => <button type="button" key={student.id} aria-pressed={studentId === student.id} className={`chip student-picker-option${studentId === student.id ? ' on' : ''}`} onClick={() => setStudentId(student.id)}>{student.name}{student.classes ? ` · ${student.classes}` : ''}</button>)}
          {!students.isLoading && !students.data?.items.length && <span className="note">没有匹配的学生</span>}
        </div>
        {students.isError && <p className="note" role="alert">{students.error instanceof ApiErr ? students.error.message : '学生列表加载失败'}</p>}
      </div>
    </section>

    {selectedStudent && <>
      <div className="card row" style={{ padding: 16, gap: 10 }}><Icon n="users" /><b>{selectedStudent.name}</b><span className="note">{selectedStudent.classes || '暂未加入班级'}</span></div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(390px, 100%), 1fr))', gap: 16 }}>
        <form className="card col" style={{ padding: 18, gap: 12 }} onSubmit={submitEnrollment}>
          <h2 style={{ fontSize: 21, fontWeight: 850 }}>记录报名</h2>
          <label className="col">课程类型<input className="input" required maxLength={80} value={courseType} onChange={(event) => setCourseType(event.target.value)} /></label>
          <label className="col">报名日期<input className="input" type="date" required value={enrolledAt} onChange={(event) => setEnrolledAt(event.target.value)} /></label>
          <label className="col">备注（可选）<textarea className="input" rows={2} maxLength={1000} value={enrollmentNote} onChange={(event) => setEnrollmentNote(event.target.value)} /></label>
          <button className="btn btn-b" disabled={enroll.isPending}>保存报名</button>
        </form>
        <form className="card col" style={{ padding: 18, gap: 12 }} onSubmit={submitPackage}>
          <h2 style={{ fontSize: 21, fontWeight: 850 }}>新建课包</h2>
          <label className="col">课包名称<input className="input" required maxLength={100} placeholder="例如：周末书法 10 次课" value={packageName} onChange={(event) => setPackageName(event.target.value)} /></label>
          <div className="row" style={{ flexWrap: 'wrap' }}><label className="col" style={{ flex: 1 }}>购买课时<input className="input" type="number" min="0" max="10000" required value={purchasedCredits} onChange={(event) => setPurchasedCredits(event.target.value)} /></label><label className="col" style={{ flex: 1 }}>赠送课时<input className="input" type="number" min="0" max="10000" required value={giftedCredits} onChange={(event) => setGiftedCredits(event.target.value)} /></label></div>
          <label className="col">实付金额（元，可不填）<input className="input" type="number" min="0" step="0.01" value={paidYuan} onChange={(event) => setPaidYuan(event.target.value)} /></label>
          <div className="row" style={{ flexWrap: 'wrap' }}><label className="col" style={{ flex: 1 }}>购买日期<input className="input" type="date" required value={purchasedAt} onChange={(event) => setPurchasedAt(event.target.value)} /></label><label className="col" style={{ flex: 1 }}>生效日期<input className="input" type="date" required value={validFrom} onChange={(event) => setValidFrom(event.target.value)} /></label></div>
          <label className="col">有效期至（可不填）<input className="input" type="date" value={expiresAt} onChange={(event) => setExpiresAt(event.target.value)} /></label>
          <label className="col">管理员备注<textarea className="input" rows={2} maxLength={1000} value={packageNote} onChange={(event) => setPackageNote(event.target.value)} /></label>
          <button className="btn btn-b" disabled={createPackage.isPending}>保存课包</button>
        </form>
      </div>

      <section className="card col" style={{ padding: 18, gap: 12 }}>
        <h2 style={{ fontSize: 21, fontWeight: 850 }}>报名与课包记录</h2>
        {profile.isLoading ? <Loading /> : profile.isError ? <p className="note" role="alert">{profile.error instanceof ApiErr ? profile.error.message : '档案加载失败'}</p> : <>
          <h3 className="sec">报名记录</h3>
          {!profile.data?.enrollments.length ? <p className="note">未记录报名信息</p> : profile.data.enrollments.map((enrollment) => <div className="row spread" style={{ flexWrap: 'wrap', gap: 8 }} key={enrollment.id}><b>{enrollment.courseType}</b><span>{dateLabel(enrollment.enrolledAt)}</span><span className="note">{enrollment.status === 'ACTIVE' ? '在读' : enrollment.status}</span></div>)}
          <h3 className="sec">课包余额</h3>
          {!profile.data?.packages.length ? <p className="note">还没有课包记录</p> : profile.data.packages.map((item) => <div className="card col" style={{ gap: 8, padding: 14 }} key={item.id}>
            <div className="spread" style={{ flexWrap: 'wrap' }}><b>{item.name}</b><b>{item.balance} / {item.purchasedCredits + item.giftedCredits} 课时</b><span className="pill p-gray">{{ ACTIVE: '有效', PAUSED: '已暂停', COMPLETED: '已结课', REFUNDED: '已退款' }[item.status] ?? item.status}</span></div>
            <div className="row" style={{ flexWrap: 'wrap' }}><span className="note">购买 {dateLabel(item.purchasedAt)}</span><span className="note">{item.expiresAt ? `有效期至 ${dateLabel(item.expiresAt)}` : '未记录到期日'}</span><span className="note">{item.paidAmountCents == null ? '未记录实付金额' : `实付 ¥${(item.paidAmountCents / 100).toFixed(2)}`}</span></div>
            {(item.status === 'ACTIVE' || item.status === 'PAUSED') && <div className="row"><button className="btn btn-sm" disabled={changeStatus.isPending} onClick={() => changeStatus.mutate({ packageId: item.id, status: item.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE' })}>{item.status === 'ACTIVE' ? '暂停课包' : '恢复课包'}</button><button className="btn btn-sm" disabled={changeStatus.isPending} onClick={() => changeStatus.mutate({ packageId: item.id, status: 'COMPLETED' })}>标记结课</button></div>}
            {(item.status === 'ACTIVE' || item.status === 'PAUSED') && item.balance > 0 && <form className="row" style={{ flexWrap: 'wrap' }} onSubmit={(event) => { event.preventDefault(); const credits = Number(refundCredits), cents = Math.round(Number(refundYuan) * 100); if (!Number.isSafeInteger(credits) || credits <= 0 || credits > item.balance || !Number.isSafeInteger(cents) || cents < 0 || !refundReason.trim()) return setNotice('请核对退款课时、金额和原因'); refund.mutate({ packageId: item.id, key: crypto.randomUUID(), body: { kind: 'REFUND', creditsDelta: -credits, amountCents: cents, reason: refundReason.trim() } }); }}>
              <label className="row">退款课时<input className="input" style={{ width: 120 }} type="number" min="1" max={item.balance} step="1" value={refundCredits} onChange={(event) => setRefundCredits(event.target.value)} /></label>
              <label className="row">退款金额（元）<input className="input" style={{ width: 150 }} type="number" min="0" step="0.01" value={refundYuan} onChange={(event) => setRefundYuan(event.target.value)} /></label>
              <label className="row" style={{ flex: 1 }}>退款原因<input className="input" value={refundReason} onChange={(event) => setRefundReason(event.target.value)} maxLength={500} /></label>
              <button className="btn btn-sm" disabled={refund.isPending}>记录退款</button>
            </form>}
            {(item.status === 'ACTIVE' || item.status === 'PAUSED') && <form className="row" style={{ flexWrap: 'wrap' }} onSubmit={(event) => { event.preventDefault(); const value = Number(adjustDelta); if (!Number.isSafeInteger(value) || value === 0 || !adjustReason.trim()) return setNotice('请填写非零整数课时和纠正原因'); adjust.mutate({ packageId: item.id, key: crypto.randomUUID(), body: { kind: 'ADJUSTMENT', creditsDelta: value, reason: adjustReason.trim() } }); }}>
              <label className="row">纠正课时<input className="input" style={{ width: 130 }} type="number" step="1" value={adjustDelta} onChange={(event) => setAdjustDelta(event.target.value)} placeholder="例如 -1" /></label>
              <label className="row" style={{ flex: 1 }}>原因<input className="input" value={adjustReason} onChange={(event) => setAdjustReason(event.target.value)} placeholder="必须说明纠正依据" maxLength={500} /></label>
              <button className="btn btn-sm" disabled={adjust.isPending}>记入纠正流水</button>
            </form>}
            <details><summary className="note" style={{ cursor: 'pointer' }}>查看课时流水</summary><div className="col" style={{ gap: 6, paddingTop: 8 }}>{(profile.data?.ledger ?? []).filter((entry) => entry.packageId === item.id).map((entry) => <div className="spread" key={entry.id} style={{ flexWrap: 'wrap' }}><span>{entry.kind === 'PURCHASE' ? '购买' : entry.kind === 'GIFT' ? '赠送' : entry.kind === 'CONSUME' ? '消课' : entry.kind === 'REFUND' ? '退款' : entry.kind === 'EXPIRE' ? '过期' : entry.kind === 'REVERSAL' ? '冲正' : '纠正'}：{entry.creditsDelta > 0 ? '+' : ''}{entry.creditsDelta} 课时</span><span className="note">{dateLabel(entry.createdAt)} · {entry.reason || '未填写原因'}</span></div>)}</div></details>
          </div>)}
        </>}
      </section>
    </>}
    {notice && <Toast msg={notice} onDone={() => setNotice('')} />}
  </div>;
}
