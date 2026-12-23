import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from './api';
import type { AppSettings } from './api/types';

export const DEFAULT_APP_SETTINGS: AppSettings = {
  branch_title_en: 'Minya Branch — Spare Parts & Exploded View System',
  branch_title_ar: 'نظام قطع الغيار والرسومات التفكيكية — فرع المنيا',
  admin_lead_name: 'Tarek Hassan Khalaf',
  supervisor_name: '',
  support_whatsapp: '01005502597',
  show_team_banner: false,
  team_banner_caption: 'فريق الإدارة والتشغيل والمخزن — فرع المنيا',
  team_banner_url: null,
};

export interface SupportContextItem {
  type: 'part' | 'model';
  code: string;
  label?: string;
}

export function buildWhatsAppUrl(phone: string, ctx?: SupportContextItem | null): string {
  const digits = (phone || DEFAULT_APP_SETTINGS.support_whatsapp).replace(/\D/g, '');
  let normalized = digits;
  if (digits.length === 11 && digits.startsWith('01')) {
    normalized = `2${digits}`;
  } else if (digits.length === 10 && digits.startsWith('1')) {
    normalized = `20${digits}`;
  }

  let message = 'السلام عليكم، استفسار دعم فني — نظام قطع الغيار فرع المنيا';
  if (ctx?.type === 'part') {
    message = `السلام عليكم، استفسار دعم فني بخصوص كود القطعة: ${ctx.code}${ctx.label ? ` (${ctx.label})` : ''} — فرع المنيا`;
  } else if (ctx?.type === 'model') {
    message = `السلام عليكم، استفسار دعم فني بخصوص الموديل: ${ctx.code} — فرع المنيا`;
  }

  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

interface SettingsContextValue {
  settings: AppSettings;
  loaded: boolean;
  refreshSettings: () => Promise<void>;
  supportContext: SupportContextItem | null;
  setSupportContext: (ctx: SupportContextItem | null) => void;
}

const SettingsContext = createContext<SettingsContextValue>({
  settings: DEFAULT_APP_SETTINGS,
  loaded: false,
  refreshSettings: async () => {},
  supportContext: null,
  setSupportContext: () => {},
});

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  const [supportContext, setSupportContext] = useState<SupportContextItem | null>(null);

  const refreshSettings = useCallback(async () => {
    try {
      const data = await api.getAppSettings();
      if (data) {
        setSettings({
          ...DEFAULT_APP_SETTINGS,
          ...data,
        });
      }
    } catch {
      // Keep default Minya Branch settings if backend migration hasn't run yet
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void refreshSettings();
  }, [refreshSettings]);

  return (
    <SettingsContext.Provider
      value={{
        settings,
        loaded,
        refreshSettings,
        supportContext,
        setSupportContext,
      }}
    >
      {children}
    </SettingsContext.Provider>
  );
}

export function useAppSettings() {
  return useContext(SettingsContext);
}
