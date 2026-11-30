import type { User as SupabaseUser } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from './supabaseClient';

export interface CloudUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  emailVerified: boolean;
}

const NOT_CONFIGURED_MSG =
  'ยังไม่ได้ตั้งค่าการเชื่อมต่อ Supabase (กรุณาเชื่อมต่อ Supabase และตั้งค่า VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY)';

export function mapSupabaseUser(user: SupabaseUser | null | undefined): CloudUser | null {
  if (!user) return null;
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const displayName =
    (typeof meta.full_name === 'string' && meta.full_name) ||
    (typeof meta.name === 'string' && meta.name) ||
    (typeof user.email === 'string' ? user.email.split('@')[0] : null);
  return {
    uid: user.id,
    email: user.email ?? null,
    displayName: displayName ?? null,
    emailVerified: Boolean(user.email_confirmed_at || meta.email_verified),
  };
}

export function onCloudAuthStateChanged(
  callback: (user: CloudUser | null) => void
): () => void {
  if (!isSupabaseConfigured) {
    callback(null);
    return () => {};
  }

  let active = true;

  void supabase.auth
    .getSession()
    .then(({ data }) => {
      if (!active) return;
      callback(mapSupabaseUser(data.session?.user));
    })
    .catch((err) => {
      console.warn('Supabase getSession warning:', err);
      if (active) callback(null);
    });

  const {
    data: { subscription },
  } = supabase.auth.onAuthStateChange((_event, session) => {
    if (!active) return;
    callback(mapSupabaseUser(session?.user));
  });

  return () => {
    active = false;
    subscription.unsubscribe();
  };
}

export async function signInWithGoogleCloud(): Promise<void> {
  if (!isSupabaseConfigured) {
    throw new Error(NOT_CONFIGURED_MSG);
  }
  const redirectTo = `${window.location.origin}${window.location.pathname}`;
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo,
      queryParams: { prompt: 'select_account' },
    },
  });
  if (error) {
    throw error;
  }
}

export async function signInWithEmailCloud(
  email: string,
  password: string
): Promise<CloudUser | null> {
  if (!isSupabaseConfigured) {
    throw new Error(NOT_CONFIGURED_MSG);
  }
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  if (error) {
    throw error;
  }
  return mapSupabaseUser(data.user);
}

export async function signUpWithEmailCloud(
  email: string,
  password: string
): Promise<{ user: CloudUser | null; needsEmailConfirmation: boolean }> {
  if (!isSupabaseConfigured) {
    throw new Error(NOT_CONFIGURED_MSG);
  }
  const { data, error } = await supabase.auth.signUp({
    email: email.trim().toLowerCase(),
    password,
    options: {
      emailRedirectTo: `${window.location.origin}${window.location.pathname}`,
    },
  });
  if (error) {
    throw error;
  }
  return {
    user: mapSupabaseUser(data.user),
    needsEmailConfirmation: !data.session,
  };
}

export async function signOutCloud(): Promise<void> {
  if (!isSupabaseConfigured) return;
  const { error } = await supabase.auth.signOut();
  if (error) {
    throw error;
  }
}
