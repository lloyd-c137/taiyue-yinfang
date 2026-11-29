import { createContext, ReactNode, useContext, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, setApiActorRole } from './api';
import { DEFAULT_MODULES, normalizeModules, type StoreModules } from '@taiyue/shared';

export interface Me {
  id: string; login: string; role: 'STUDENT' | 'TEACHER' | 'ADMIN' | 'TECH'; displayName: string; mustChangePassword: boolean;
  classes: { id: string; name: string; role: string }[]; wallet: { balance: number; held: number; available: number } | null; unread: number;
  /** 看过的新手教程：key → 时间 */
  onboarding?: Record<string, string>;
  /** 门店功能模块开关 */
  modules?: StoreModules;
}

const Ctx = createContext<{ me: Me | null; loading: boolean; refresh: () => void }>({ me: null, loading: true, refresh: () => {} });

export function AuthProvider({ children }: { children: ReactNode }) {
  const q = useQuery({ queryKey: ['me'], queryFn: () => api<{ user: Me | null }>('/auth/me'), staleTime: 30_000 });
  const client = useQueryClient();
  useEffect(() => { setApiActorRole(q.data?.user?.role === 'TEACHER' ? 'TEACHER' : q.data?.user ? 'ADMIN' : null); }, [q.data?.user?.id, q.data?.user?.role]);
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
export function useModules(): StoreModules {
  const { me } = useAuth();
  return normalizeModules(me?.modules ?? DEFAULT_MODULES);
}

export async function logout() {
  await api('/auth/logout', { method: 'POST', idem: false }).catch(() => undefined);
  location.href = '/';
}
