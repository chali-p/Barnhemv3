import type { CloudUser } from '../lib/supabaseAuth';
import { isSupabaseConfigured, supabase } from '../lib/supabaseClient';
import {
  AutomationAddonId,
  OrganizationPresetId,
  PlatformRegistration,
  RegistrationApplicationType,
  RegistrationStatus,
} from '../types/barnhem';

function clampStr(val: string, maxLen: number): string {
  return val.trim().slice(0, maxLen);
}

function mapRowToRegistration(raw: Record<string, unknown>): PlatformRegistration {
  const uid = typeof raw.uid === 'string' ? raw.uid : '';
  return {
    uid,
    email: typeof raw.email === 'string' ? raw.email : '',
    applicantName: typeof raw.applicant_name === 'string' ? raw.applicant_name : '',
    nickname: typeof raw.nickname === 'string' ? raw.nickname : '',
    organizationName:
      typeof raw.organization_name === 'string' ? raw.organization_name : '',
    applicationType:
      raw.application_type === 'apply_staff' ? 'apply_staff' : 'open_organization',
    organizationPreset:
      raw.organization_preset === 'foundation_care' ? 'foundation_care' : undefined,
    automationAddons: Array.isArray(raw.automation_addons)
      ? (raw.automation_addons.filter(
          (x): x is AutomationAddonId => typeof x === 'string'
        ) as AutomationAddonId[])
      : undefined,
    contactInfo: typeof raw.contact_info === 'string' ? raw.contact_info : '',
    experienceOrSize:
      typeof raw.experience_or_size === 'string' ? raw.experience_or_size : '',
    notes: typeof raw.notes === 'string' ? raw.notes : '',
    status:
      raw.status === 'interview' ||
      raw.status === 'approved' ||
      raw.status === 'rejected'
        ? raw.status
        : 'pending',
    assignedOrgId:
      typeof raw.assigned_org_id === 'string' ? raw.assigned_org_id : `org_${uid}`,
    adminNote: typeof raw.admin_note === 'string' ? raw.admin_note : '',
    createdAt:
      typeof raw.created_at === 'string' ? raw.created_at : new Date().toISOString(),
    updatedAt:
      typeof raw.updated_at === 'string' ? raw.updated_at : new Date().toISOString(),
  };
}

export function subscribeMyRegistration(
  uid: string,
  onUpdate: (reg: PlatformRegistration | null) => void
): () => void {
  if (!isSupabaseConfigured) {
    onUpdate(null);
    return () => {};
  }
  let cancelled = false;

  const fetchMine = async () => {
    try {
      const { data, error } = await supabase
        .from('registrations')
        .select('*')
        .eq('uid', uid)
        .maybeSingle();
      if (cancelled) return;
      if (error) {
        console.warn('Supabase registration fetch warning:', error.message);
        onUpdate(null);
        return;
      }
      onUpdate(data ? mapRowToRegistration(data as Record<string, unknown>) : null);
    } catch (err) {
      if (!cancelled) {
        console.warn('Supabase registration fetch skipped:', err);
        onUpdate(null);
      }
    }
  };

  void fetchMine();

  const channel = supabase
    .channel(`my_reg_${uid}_${Date.now()}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'registrations', filter: `uid=eq.${uid}` },
      () => {
        void fetchMine();
      }
    )
    .subscribe();

  return () => {
    cancelled = true;
    void supabase.removeChannel(channel);
  };
}

export function subscribeAllRegistrationsForAdmin(
  onUpdate: (regs: PlatformRegistration[]) => void
): () => void {
  if (!isSupabaseConfigured) {
    onUpdate([]);
    return () => {};
  }
  let cancelled = false;

  const fetchAll = async () => {
    try {
      const { data, error } = await supabase
        .from('registrations')
        .select('*')
        .order('updated_at', { ascending: false });
      if (cancelled) return;
      if (error) {
        console.warn('Supabase admin registrations fetch warning:', error.message);
        return;
      }
      const list = ((data ?? []) as Array<Record<string, unknown>>).map(
        mapRowToRegistration
      );
      onUpdate(list);
    } catch (err) {
      if (!cancelled) {
        console.warn('Supabase admin registrations fetch skipped:', err);
      }
    }
  };

  void fetchAll();

  const channel = supabase
    .channel(`all_regs_${Date.now()}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'registrations' },
      () => {
        void fetchAll();
      }
    )
    .subscribe();

  return () => {
    cancelled = true;
    void supabase.removeChannel(channel);
  };
}

export interface RegistrationFormInput {
  applicantName: string;
  nickname: string;
  organizationName: string;
  applicationType: RegistrationApplicationType;
  organizationPreset?: OrganizationPresetId;
  automationAddons?: AutomationAddonId[];
  contactInfo: string;
  experienceOrSize: string;
  notes: string;
}

export async function submitPlatformRegistration(
  user: CloudUser,
  input: RegistrationFormInput
): Promise<void> {
  if (!isSupabaseConfigured) {
    throw new Error('ยังไม่ได้ตั้งค่าการเชื่อมต่อ Supabase');
  }
  if (!user.email) {
    throw new Error('Verified email address is required.');
  }
  const nowIso = new Date().toISOString();
  const payload = {
    uid: user.uid,
    email: clampStr(user.email.toLowerCase(), 200),
    applicant_name: clampStr(input.applicantName, 120),
    nickname: clampStr(input.nickname, 64),
    organization_name: clampStr(input.organizationName, 140),
    application_type: input.applicationType,
    organization_preset: input.organizationPreset ?? null,
    automation_addons: Array.isArray(input.automationAddons)
      ? input.automationAddons.slice(0, 10)
      : [],
    contact_info: clampStr(input.contactInfo, 160),
    experience_or_size: clampStr(input.experienceOrSize, 240),
    notes: clampStr(input.notes, 600),
    status: 'pending' as const,
    assigned_org_id: `org_${user.uid}`.slice(0, 128),
    admin_note: '',
    created_at: nowIso,
    updated_at: nowIso,
  };

  const { error } = await supabase
    .from('registrations')
    .upsert(payload, { onConflict: 'uid' });
  if (error) {
    throw new Error(error.message);
  }
}

export async function updateMyRegistrationDetails(
  uid: string,
  input: RegistrationFormInput
): Promise<void> {
  if (!isSupabaseConfigured) {
    throw new Error('ยังไม่ได้ตั้งค่าการเชื่อมต่อ Supabase');
  }
  const { error } = await supabase
    .from('registrations')
    .update({
      applicant_name: clampStr(input.applicantName, 120),
      nickname: clampStr(input.nickname, 64),
      organization_name: clampStr(input.organizationName, 140),
      application_type: input.applicationType,
      organization_preset: input.organizationPreset ?? null,
      automation_addons: Array.isArray(input.automationAddons)
        ? input.automationAddons.slice(0, 10)
        : [],
      contact_info: clampStr(input.contactInfo, 160),
      experience_or_size: clampStr(input.experienceOrSize, 240),
      notes: clampStr(input.notes, 600),
      updated_at: new Date().toISOString(),
    })
    .eq('uid', uid);
  if (error) {
    throw new Error(error.message);
  }
}

export async function reviewRegistrationByAdmin(
  uid: string,
  params: {
    status: RegistrationStatus;
    assignedOrgId: string;
    adminNote: string;
  }
): Promise<void> {
  if (!isSupabaseConfigured) {
    throw new Error('ยังไม่ได้ตั้งค่าการเชื่อมต่อ Supabase');
  }
  const { error } = await supabase
    .from('registrations')
    .update({
      status: params.status,
      assigned_org_id: clampStr(params.assignedOrgId || `org_${uid}`, 128),
      admin_note: clampStr(params.adminNote, 500),
      updated_at: new Date().toISOString(),
    })
    .eq('uid', uid);
  if (error) {
    throw new Error(error.message);
  }
}

export async function deleteRegistrationByAdmin(uid: string): Promise<void> {
  if (!isSupabaseConfigured) {
    throw new Error('ยังไม่ได้ตั้งค่าการเชื่อมต่อ Supabase');
  }
  const { error } = await supabase.from('registrations').delete().eq('uid', uid);
  if (error) {
    throw new Error(error.message);
  }
}
