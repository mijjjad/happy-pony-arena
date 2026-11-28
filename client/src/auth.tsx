import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { api } from './api';
import type { MeResponse } from './api';
import { deviceId } from './device';

type AuthState = MeResponse & {
  loading: boolean;
  refresh: () => Promise<void>;
  login: (identifier: string, password: string) => Promise<MeResponse>;
  register: (username: string, email: string, password: string) => Promise<MeResponse>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthState | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<MeResponse>({ user: null, rating: null, season: null });
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const data = await api.get<MeResponse>('/api/auth/me');
      setMe(data);
    } catch {
      setMe({ user: null, rating: null, season: null });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const login = useCallback(async (identifier: string, password: string) => {
    // 设备指纹随登录一起发。没有绑定设备的账号完全不受影响；
    // 绑定过开发者账号的机器换了，服务端会明确拒绝并说明原因。
    const data = await api.post<MeResponse>('/api/auth/login', {
      identifier,
      password,
      deviceId: deviceId()
    });
    setMe(data);
    return data;
  }, []);

  const register = useCallback(async (username: string, email: string, password: string) => {
    const data = await api.post<MeResponse>('/api/auth/register', {
      username,
      email,
      password,
      deviceId: deviceId()
    });
    setMe(data);
    return data;
  }, []);

  const logout = useCallback(async () => {
    await api.post('/api/auth/logout');
    setMe({ user: null, rating: null, season: null });
  }, []);

  const value = useMemo(
    () => ({ ...me, loading, refresh, login, register, logout }),
    [me, loading, refresh, login, register, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth outside provider');
  return context;
}
