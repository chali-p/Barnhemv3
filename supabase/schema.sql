-- =========================================================
-- Barnhem Super App - Complete Idempotent Supabase Schema
-- =========================================================

-- 1. Helper Functions สำหรับ Trigger และ RLS
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.current_user_email()
RETURNS TEXT
LANGUAGE sql
STABLE
AS $$
  SELECT lower(coalesce(auth.jwt() ->> 'email', ''));
$$;

-- 2. ตาราง admins (ผู้ดูแลระบบหลัก)
CREATE TABLE IF NOT EXISTS public.admins (
  uid TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.is_master_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL
    AND public.current_user_email() = 'chali6939p@gmail.com';
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_master_admin()
    OR (
      auth.uid() IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.admins a
        WHERE a.uid = auth.uid()::text
      )
    );
$$;

-- 3. ตาราง registrations (คำขอเปิดองค์กรใหม่ / สมัครพี่เลี้ยง)
CREATE TABLE IF NOT EXISTS public.registrations (
  uid TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  applicant_name TEXT NOT NULL,
  nickname TEXT NOT NULL,
  organization_name TEXT NOT NULL,
  application_type TEXT NOT NULL CHECK (application_type IN ('open_organization', 'apply_staff')),
  organization_preset TEXT CHECK (organization_preset IS NULL OR organization_preset IN ('foundation_care')),
  automation_addons JSONB NOT NULL DEFAULT '[]'::jsonb,
  contact_info TEXT NOT NULL,
  experience_or_size TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'interview', 'approved', 'rejected')),
  assigned_org_id TEXT NOT NULL,
  admin_note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.guard_registration_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_master_admin() THEN
    NEW.status := OLD.status;
    NEW.assigned_org_id := OLD.assigned_org_id;
    NEW.admin_note := OLD.admin_note;
    NEW.email := OLD.email;
    NEW.created_at := OLD.created_at;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_registrations_guard ON public.registrations;
CREATE TRIGGER trg_registrations_guard
BEFORE UPDATE ON public.registrations
FOR EACH ROW EXECUTE FUNCTION public.guard_registration_update();

-- 4. ตาราง members (สมาชิก: ผู้จัดการ พี่เลี้ยง แม่ครัว ครูอาสา เด็ก)
CREATE TABLE IF NOT EXISTS public.members (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL DEFAULT 'barnhem_main',
  role TEXT NOT NULL CHECK (role IN ('manager', 'staff', 'chef', 'tutor', 'kid')),
  group_no SMALLINT CHECK (group_no IS NULL OR group_no IN (1, 2, 3)),
  nickname TEXT NOT NULL,
  full_name TEXT NOT NULL,
  gender TEXT NOT NULL CHECK (gender IN ('M', 'F')),
  pin TEXT NOT NULL DEFAULT '0000',
  emoji TEXT NOT NULL DEFAULT '🌟',
  stars NUMERIC NOT NULL DEFAULT 0 CHECK (stars >= 0),
  personal_drive_url TEXT,
  restricted_docs_url TEXT,
  active_cover_stage SMALLINT NOT NULL DEFAULT 1 CHECK (active_cover_stage BETWEEN 1 AND 7),
  unlocked_cover_stages JSONB NOT NULL DEFAULT '[1]'::jsonb,
  collected_scene_items JSONB NOT NULL DEFAULT '[]'::jsonb,
  owned_shop_item_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  avatar JSONB NOT NULL DEFAULT '{}'::jsonb,
  pet JSONB,
  my_space JSONB NOT NULL DEFAULT '{}'::jsonb,
  health_profile JSONB NOT NULL DEFAULT '{}'::jsonb,
  streak JSONB NOT NULL DEFAULT '{}'::jsonb,
  custom_house_chore TEXT,
  allowance JSONB,
  penalty JSONB NOT NULL DEFAULT '{}'::jsonb,
  kitchen_duty JSONB NOT NULL DEFAULT '{}'::jsonb,
  daily JSONB NOT NULL DEFAULT '{}'::jsonb,
  star_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  linked_email TEXT,
  email_login_bonus_claimed BOOLEAN NOT NULL DEFAULT false,
  owner_uid TEXT NOT NULL,
  shared_emails TEXT[] NOT NULL DEFAULT '{}',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. ตาราง records (ข้อมูลปฏิบัติการรายวันทุกประเภท)
CREATE TABLE IF NOT EXISTS public.records (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL DEFAULT 'barnhem_main',
  record_type TEXT NOT NULL CHECK (record_type IN (
    'announcement', 'poll', 'trip', 'private_message', 'sick_report',
    'snack_bill', 'kitchen_log', 'lost_found', 'supply_request',
    'kindness_card', 'deed_redemption', 'shop_item', 'friend_visit',
    'golden_pool_log', 'staff_leave', 'weekly_activity_log',
    'return_home_photo', 'mystery_board_event', 'duty_team', 'duty_round_snapshot'
  )),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  owner_uid TEXT NOT NULL,
  shared_emails TEXT[] NOT NULL DEFAULT '{}',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 6. ตาราง config (การตั้งค่าระบบของแต่ละองค์กร)
CREATE TABLE IF NOT EXISTS public.config (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL DEFAULT 'barnhem_main',
  sync_webhook_url TEXT NOT NULL DEFAULT '',
  return_home_drive_url TEXT NOT NULL DEFAULT '',
  creator_pins JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_public_holiday_today BOOLEAN NOT NULL DEFAULT false,
  simulated_time_iso TEXT,
  tutor_max_stars_per_kid_per_day NUMERIC NOT NULL DEFAULT 10,
  active_festival_override TEXT NOT NULL DEFAULT 'auto',
  daily_allowance_thb INTEGER NOT NULL DEFAULT 70,
  school_days_per_week INTEGER NOT NULL DEFAULT 5,
  early_15min_bonus_stars INTEGER NOT NULL DEFAULT 1,
  star_to_coin_stars INTEGER NOT NULL DEFAULT 30,
  star_to_coin_thb INTEGER NOT NULL DEFAULT 5,
  last_weekly_cleared_at TEXT,
  use_own_storage_only BOOLEAN NOT NULL DEFAULT false,
  enable_coins_and_piggy_bank BOOLEAN NOT NULL DEFAULT false,
  show_home_announcement_box BOOLEAN NOT NULL DEFAULT true,
  enable_selfie_check_in_0008 BOOLEAN NOT NULL DEFAULT false,
  organization_preset TEXT,
  automation_addons JSONB NOT NULL DEFAULT '[]'::jsonb,
  custom_quick_commands JSONB NOT NULL DEFAULT '[]'::jsonb,
  timed_command_schedule JSONB NOT NULL DEFAULT '{}'::jsonb,
  homework_curfew_mins INTEGER,
  kids_without_phone_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  command_permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
  custom_penalty_presets JSONB NOT NULL DEFAULT '[]'::jsonb,
  kid_away_secret_code TEXT,
  kid_away_secret_date_key TEXT,
  weekend_late_penalty_preset TEXT,
  enable_pink_snow BOOLEAN NOT NULL DEFAULT true,
  duty_round_star_ceiling NUMERIC NOT NULL DEFAULT 10,
  owner_uid TEXT NOT NULL,
  shared_emails TEXT[] NOT NULL DEFAULT '{}',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 7. ตาราง kiosk_board (กระดานโหวตลับ & ประกาศสาธารณะสำหรับแท็บเล็ตบ้าน)
CREATE TABLE IF NOT EXISTS public.kiosk_board (
  id TEXT PRIMARY KEY,
  polls JSONB NOT NULL DEFAULT '[]'::jsonb,
  announcements JSONB NOT NULL DEFAULT '[]'::jsonb,
  owner_uid TEXT NOT NULL,
  shared_emails TEXT[] NOT NULL DEFAULT '{}',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Indexes สำหรับการค้นหาและการซิงค์
CREATE INDEX IF NOT EXISTS idx_members_org_id ON public.members (org_id);
CREATE INDEX IF NOT EXISTS idx_members_owner_uid ON public.members (owner_uid);
CREATE INDEX IF NOT EXISTS idx_members_shared_emails ON public.members USING GIN (shared_emails);
CREATE INDEX IF NOT EXISTS idx_members_linked_email ON public.members (linked_email);

CREATE INDEX IF NOT EXISTS idx_records_org_type ON public.records (org_id, record_type);
CREATE INDEX IF NOT EXISTS idx_records_owner_uid ON public.records (owner_uid);
CREATE INDEX IF NOT EXISTS idx_records_shared_emails ON public.records USING GIN (shared_emails);

CREATE INDEX IF NOT EXISTS idx_config_org_id ON public.config (org_id);
CREATE INDEX IF NOT EXISTS idx_config_shared_emails ON public.config USING GIN (shared_emails);

-- Triggers อัปเดต updated_at อัตโนมัติ
DROP TRIGGER IF EXISTS trg_admins_updated_at ON public.admins;
CREATE TRIGGER trg_admins_updated_at BEFORE UPDATE ON public.admins
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_registrations_updated_at ON public.registrations;
CREATE TRIGGER trg_registrations_updated_at BEFORE UPDATE ON public.registrations
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_members_updated_at ON public.members;
CREATE TRIGGER trg_members_updated_at BEFORE UPDATE ON public.members
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_records_updated_at ON public.records;
CREATE TRIGGER trg_records_updated_at BEFORE UPDATE ON public.records
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_config_updated_at ON public.config;
CREATE TRIGGER trg_config_updated_at BEFORE UPDATE ON public.config
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_kiosk_board_updated_at ON public.kiosk_board;
CREATE TRIGGER trg_kiosk_board_updated_at BEFORE UPDATE ON public.kiosk_board
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- =========================================================
-- Row Level Security (RLS) & Policies
-- =========================================================
ALTER TABLE public.admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kiosk_board ENABLE ROW LEVEL SECURITY;

-- admins policies
DROP POLICY IF EXISTS admins_select ON public.admins;
CREATE POLICY admins_select ON public.admins
FOR SELECT TO authenticated
USING (public.is_master_admin() OR uid = auth.uid()::text);

DROP POLICY IF EXISTS admins_write_master ON public.admins;
CREATE POLICY admins_write_master ON public.admins
FOR ALL TO authenticated
USING (public.is_master_admin())
WITH CHECK (public.is_master_admin());

-- registrations policies
DROP POLICY IF EXISTS registrations_select ON public.registrations;
CREATE POLICY registrations_select ON public.registrations
FOR SELECT TO authenticated
USING (public.is_master_admin() OR uid = auth.uid()::text);

DROP POLICY IF EXISTS registrations_insert ON public.registrations;
CREATE POLICY registrations_insert ON public.registrations
FOR INSERT TO authenticated
WITH CHECK (
  uid = auth.uid()::text
  AND lower(email) = public.current_user_email()
  AND status = 'pending'
  AND admin_note = ''
  AND assigned_org_id = 'org_' || auth.uid()::text
);

DROP POLICY IF EXISTS registrations_update ON public.registrations;
CREATE POLICY registrations_update ON public.registrations
FOR UPDATE TO authenticated
USING (public.is_master_admin() OR (uid = auth.uid()::text AND status IN ('pending', 'interview')))
WITH CHECK (
  public.is_master_admin()
  OR (
    uid = auth.uid()::text
    AND lower(email) = public.current_user_email()
    AND status IN ('pending', 'interview')
  )
);

DROP POLICY IF EXISTS registrations_delete ON public.registrations;
CREATE POLICY registrations_delete ON public.registrations
FOR DELETE TO authenticated
USING (public.is_master_admin());

-- members policies
DROP POLICY IF EXISTS members_select ON public.members;
CREATE POLICY members_select ON public.members
FOR SELECT TO authenticated
USING (
  (id NOT LIKE 'org_%' AND public.is_admin())
  OR owner_uid = auth.uid()::text
  OR public.current_user_email() = ANY(shared_emails)
);

DROP POLICY IF EXISTS members_insert ON public.members;
CREATE POLICY members_insert ON public.members
FOR INSERT TO authenticated
WITH CHECK (
  (id NOT LIKE 'org_%' AND public.is_admin())
  OR owner_uid = auth.uid()::text
);

DROP POLICY IF EXISTS members_update ON public.members;
CREATE POLICY members_update ON public.members
FOR UPDATE TO authenticated
USING (
  (id NOT LIKE 'org_%' AND public.is_admin())
  OR owner_uid = auth.uid()::text
  OR public.current_user_email() = ANY(shared_emails)
)
WITH CHECK (
  (id NOT LIKE 'org_%' AND public.is_admin())
  OR owner_uid = auth.uid()::text
  OR public.current_user_email() = ANY(shared_emails)
);

DROP POLICY IF EXISTS members_delete ON public.members;
CREATE POLICY members_delete ON public.members
FOR DELETE TO authenticated
USING (
  (id NOT LIKE 'org_%' AND public.is_admin())
  OR owner_uid = auth.uid()::text
);

-- records policies
DROP POLICY IF EXISTS records_select ON public.records;
CREATE POLICY records_select ON public.records
FOR SELECT TO authenticated
USING (
  (id NOT LIKE 'org_%' AND public.is_admin())
  OR owner_uid = auth.uid()::text
  OR public.current_user_email() = ANY(shared_emails)
);

DROP POLICY IF EXISTS records_insert ON public.records;
CREATE POLICY records_insert ON public.records
FOR INSERT TO authenticated
WITH CHECK (
  (id NOT LIKE 'org_%' AND public.is_admin())
  OR owner_uid = auth.uid()::text
);

DROP POLICY IF EXISTS records_update ON public.records;
CREATE POLICY records_update ON public.records
FOR UPDATE TO authenticated
USING (
  (id NOT LIKE 'org_%' AND public.is_admin())
  OR owner_uid = auth.uid()::text
  OR public.current_user_email() = ANY(shared_emails)
)
WITH CHECK (
  (id NOT LIKE 'org_%' AND public.is_admin())
  OR owner_uid = auth.uid()::text
  OR public.current_user_email() = ANY(shared_emails)
);

DROP POLICY IF EXISTS records_delete ON public.records;
CREATE POLICY records_delete ON public.records
FOR DELETE TO authenticated
USING (
  (id NOT LIKE 'org_%' AND public.is_admin())
  OR owner_uid = auth.uid()::text
  OR public.current_user_email() = ANY(shared_emails)
);

-- config policies
DROP POLICY IF EXISTS config_select ON public.config;
CREATE POLICY config_select ON public.config
FOR SELECT TO authenticated
USING (
  (id NOT LIKE 'org_%' AND public.is_admin())
  OR owner_uid = auth.uid()::text
  OR public.current_user_email() = ANY(shared_emails)
);

DROP POLICY IF EXISTS config_insert ON public.config;
CREATE POLICY config_insert ON public.config
FOR INSERT TO authenticated
WITH CHECK (
  (id NOT LIKE 'org_%' AND public.is_admin())
  OR owner_uid = auth.uid()::text
);

DROP POLICY IF EXISTS config_update ON public.config;
CREATE POLICY config_update ON public.config
FOR UPDATE TO authenticated
USING (
  (id NOT LIKE 'org_%' AND public.is_admin())
  OR owner_uid = auth.uid()::text
  OR public.current_user_email() = ANY(shared_emails)
)
WITH CHECK (
  (id NOT LIKE 'org_%' AND public.is_admin())
  OR owner_uid = auth.uid()::text
  OR public.current_user_email() = ANY(shared_emails)
);

DROP POLICY IF EXISTS config_delete ON public.config;
CREATE POLICY config_delete ON public.config
FOR DELETE TO authenticated
USING (id NOT LIKE 'org_%' AND public.is_master_admin());

-- kiosk_board policies (เปิดให้แท็บเล็ตสาธารณะอ่านประกาศ/โพลได้โดยไม่เปิด PII)
DROP POLICY IF EXISTS kiosk_board_select_public ON public.kiosk_board;
CREATE POLICY kiosk_board_select_public ON public.kiosk_board
FOR SELECT TO anon, authenticated
USING (true);

DROP POLICY IF EXISTS kiosk_board_write ON public.kiosk_board;
CREATE POLICY kiosk_board_write ON public.kiosk_board
FOR ALL TO authenticated
USING (
  (id NOT LIKE 'org_%' AND public.is_admin())
  OR owner_uid = auth.uid()::text
  OR public.current_user_email() = ANY(shared_emails)
)
WITH CHECK (
  (id NOT LIKE 'org_%' AND public.is_admin())
  OR owner_uid = auth.uid()::text
  OR public.current_user_email() = ANY(shared_emails)
);
