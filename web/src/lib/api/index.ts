import { localProvider } from './localProvider';
import { isSupabaseConfigured, supabaseProvider } from './supabaseProvider';

export const api = isSupabaseConfigured ? supabaseProvider : localProvider;
export const isLocalMode = !isSupabaseConfigured;
export * from './types';
