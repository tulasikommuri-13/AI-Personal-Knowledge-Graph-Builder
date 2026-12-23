import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import type { AuthUser, LoginRequest, RegisterRequest } from '../api/assumedTypes';
import {
  getStoredToken,
  setSlowStateHandler,
  setStoredToken,
  setUnauthorizedHandler,
} from '../api/client';
import { api } from '../api/endpoints';

type AuthContextValue = {
  user: AuthUser | null;
  token: string | null;
  loading: boolean;
  isWakingServer: boolean;
  login: (payload: LoginRequest) => Promise<void>;
  register: (payload: RegisterRequest) => Promise<void>;
  logout: () => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const [token, setToken] = useState<string | null>(() => getStoredToken());
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState<boolean>(() => Boolean(getStoredToken()));
  const [isWakingServer, setIsWakingServer] = useState(false);

  const clearSession = useCallback(
    (redirect = true) => {
      setStoredToken(null);
      setToken(null);
      setUser(null);
      if (redirect) {
        navigate('/login', { replace: true });
      }
    },
    [navigate]
  );

  useEffect(() => {
    setUnauthorizedHandler(() => clearSession(true));
    setSlowStateHandler((waking) => setIsWakingServer(waking));
    return () => {
      setUnauthorizedHandler(null);
      setSlowStateHandler(null);
    };
  }, [clearSession]);

  useEffect(() => {
    let active = true;
    const stored = getStoredToken();
    if (!stored) {
      setLoading(false);
      return;
    }

    setLoading(true);
    api
      .me()
      .then((profile) => {
        if (!active) return;
        setUser(profile);
        setToken(stored);
      })
      .catch(() => {
        if (!active) return;
        setStoredToken(null);
        setToken(null);
        setUser(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async (payload: LoginRequest) => {
    const result = await api.login(payload);
    setStoredToken(result.access_token);
    setToken(result.access_token);
    setUser(result.user);
  }, []);

  const register = useCallback(async (payload: RegisterRequest) => {
    const result = await api.register(payload);
    setStoredToken(result.access_token);
    setToken(result.access_token);
    setUser(result.user);
  }, []);

  const logout = useCallback(() => {
    clearSession(true);
  }, [clearSession]);

  const value = useMemo<AuthContextValue>(
    () => ({ user, token, loading, isWakingServer, login, register, logout }),
    [user, token, loading, isWakingServer, login, register, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
