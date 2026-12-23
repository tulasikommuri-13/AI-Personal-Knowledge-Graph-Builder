import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import type { AuthUser, LoginRequest, RegisterRequest } from '../api/assumedTypes';
import {
  DEMO_USER_STORAGE_KEY,
  getStoredToken,
  isDemoMode,
  setSlowStateHandler,
  setStoredToken,
  setUnauthorizedHandler,
} from '../api/client';
import { api } from '../api/endpoints';
import { DEMO_USER } from '../mocks/data';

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

function getStoredDemoUser(): AuthUser | null {
  try {
    const raw = window.localStorage.getItem(DEMO_USER_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as AuthUser) : null;
  } catch {
    return null;
  }
}

function setStoredDemoUser(user: AuthUser | null): void {
  try {
    if (user) {
      window.localStorage.setItem(DEMO_USER_STORAGE_KEY, JSON.stringify(user));
    } else {
      window.localStorage.removeItem(DEMO_USER_STORAGE_KEY);
    }
  } catch {
    // Ignore storage write failures in restricted environments
  }
}

function buildDemoUser(email: string, explicitName?: string): AuthUser {
  const trimmedEmail = email.trim();
  const rawName = explicitName?.trim() || trimmedEmail.split('@')[0]?.replace(/[._-]+/g, ' ').trim();
  const name = rawName
    ? rawName.replace(/\b\w/g, (char) => char.toUpperCase())
    : DEMO_USER.name;

  return {
    id: DEMO_USER.id,
    name,
    email: trimmedEmail,
    created_at: new Date().toISOString(),
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const [token, setToken] = useState<string | null>(() => getStoredToken());
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState<boolean>(() => Boolean(getStoredToken()));
  const [isWakingServer, setIsWakingServer] = useState(false);

  const clearSession = useCallback(
    (redirect = true) => {
      setStoredToken(null);
      setStoredDemoUser(null);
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

    if (isDemoMode()) {
      setUser(getStoredDemoUser() ?? DEMO_USER);
      setToken(stored);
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
    if (isDemoMode()) {
      const demoToken = 'demo-mode-token';
      const demoUser = buildDemoUser(payload.email);
      setStoredToken(demoToken);
      setStoredDemoUser(demoUser);
      setToken(demoToken);
      setUser(demoUser);
      return;
    }

    const result = await api.login(payload);
    setStoredToken(result.access_token);
    setToken(result.access_token);
    setUser(result.user);
  }, []);

  const register = useCallback(async (payload: RegisterRequest) => {
    if (isDemoMode()) {
      const demoToken = 'demo-mode-token';
      const demoUser = buildDemoUser(payload.email, payload.name);
      setStoredToken(demoToken);
      setStoredDemoUser(demoUser);
      setToken(demoToken);
      setUser(demoUser);
      return;
    }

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
