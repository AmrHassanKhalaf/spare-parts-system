import React, { createContext, useContext, useEffect, useState } from 'react';
import { api, UserProfile } from './api';

interface AuthContextValue {
  user: UserProfile | null;
  loading: boolean;
  isAdmin: boolean;
  canViewPrices: boolean;
  canExport: boolean;
  canViewGaps: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = async () => {
    try {
      const me = await api.getMe();
      setUser(me);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refreshUser();
  }, []);

  const login = async (email: string, password: string) => {
    const profile = await api.login(email, password);
    setUser(profile);
  };

  const logout = async () => {
    await api.logout();
    setUser(null);
  };

  const isAdmin = user?.role === 'admin';
  const canViewPrices = isAdmin || Boolean(user?.permissions?.can_view_prices);
  const canExport = isAdmin || Boolean(user?.permissions?.can_export);
  const canViewGaps = isAdmin || Boolean(user?.permissions?.can_view_gaps);

  return (
    <AuthContext.Provider value={{ user, loading, isAdmin, canViewPrices, canExport, canViewGaps, login, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
