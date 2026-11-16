import { createContext, ReactNode, useContext, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';
import { syncLocaleForAccount } from '../i18n';

export interface Me {
  id: string; login: string; role: 'STUDENT' | 'TEACHER' | 'ADMIN'; displayName: string; mustChangePassword: boolean; mfa: 'verify' | 'setup' | null;
  preferredLocale: 'zh-CN' | 'en-US';
  classes: { id: string; name: string; role: string }[]; wallet: { balance: number; held: number; available: number } | null; unread: number;
}

const Ctx = createContext<{ me: Me | null; loading: boolean; refresh: () => void }>({ me: null, loading: true, refresh: () => {} });

export function AuthProvider({ children }: { children: ReactNode }) {
  const q = useQuery({ queryKey: ['me'], queryFn: () => api<{ user: Me | null }>('/auth/me'), staleTime: 30_000 });
  const client = useQueryClient();
  useEffect(() => { if (q.data?.user) void syncLocaleForAccount(q.data.user.preferredLocale, 'user'); }, [q.data?.user?.id, q.data?.user?.preferredLocale]);
  useEffect(() => {
    const h = () => client.invalidateQueries({ queryKey: ['me'] });
    window.addEventListener('taiyue:auth', h);
    return () => window.removeEventListener('taiyue:auth', h);
  }, [client]);
  return <Ctx.Provider value={{ me: q.data?.user ?? null, loading: q.isLoading, refresh: () => client.invalidateQueries({ queryKey: ['me'] }) }}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
export function useMe(): Me {
  const { me } = useAuth();
  if (!me) throw new Error('not logged in');
  return me;
}

export async function logout() {
  await api('/auth/logout', { method: 'POST', idem: false }).catch(() => undefined);
  location.href = '/';
}
