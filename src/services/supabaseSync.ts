import { INITIAL_APP_STATE, LEGACY_KID_PIN_MIGRATIONS } from '../data/initialData';
import type { CloudUser } from '../lib/supabaseAuth';
import { isSupabaseConfigured, supabase } from '../lib/supabaseClient';
import {
  Announcement,
  AppSettings,
  AppState,
  CustomQuickCommand,
  DeedRedemption,
  DutyRoundSnapshot,
  DutyTeam,
  FriendVisitRequest,
  GoldenPoolLog,
  KindnessCard,
  KitchenVerificationLog,
  LinkedKidSession,
  LostFoundItem,
  Member,
  MysteryBoardEvent,
  OutingTrip,
  PrivateCareMessage,
  ReturnHomePhoto,
  SecretPoll,
  ShopItem,
  SickReport,
  SnackBill,
  StaffLeaveRecord,
  SupplyRequest,
  WeeklyActivityLog,
} from '../types/barnhem';
import { pruneWeeklyActivityLogs } from '../utils/activityLogRetention';
import { sanitizeSaturdayLatePenaltyPoll } from '../utils/expressKiosk';
import {
  migrateFreeDayFridayToSaturday,
  migrateHolidayAfternoonPhoneCommand,
  migrateMorningSchoolYoungerCommand,
} from '../utils/loginCommandsPreset';

export const MASTER_ADMIN_EMAIL = 'chali6939p@gmail.com';
export const DEFAULT_ORG_ID = 'barnhem_main';

type RecordType =
  | 'announcement'
  | 'poll'
  | 'trip'
  | 'private_message'
  | 'sick_report'
  | 'snack_bill'
  | 'kitchen_log'
  | 'lost_found'
  | 'supply_request'
  | 'kindness_card'
  | 'deed_redemption'
  | 'shop_item'
  | 'friend_visit'
  | 'golden_pool_log'
  | 'staff_leave'
  | 'weekly_activity_log'
  | 'return_home_photo'
  | 'mystery_board_event'
  | 'duty_team'
  | 'duty_round_snapshot';

const KID_SAFE_RECORD_TYPES = new Set<RecordType>([
  'shop_item',
  'announcement',
  'poll',
  'trip',
]);

function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      return value;
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return value;
}

function normalizeEmail(email: string | undefined | null): string {
  return (email ?? '').trim().toLowerCase();
}

export function isMasterAdminEmail(email: string | undefined | null): boolean {
  return normalizeEmail(email) === MASTER_ADMIN_EMAIL.toLowerCase();
}

function collectMemberLinkedEmails(members: Member[]): string[] {
  const set = new Set<string>();
  for (const m of members) {
    const clean = normalizeEmail(m.linkedEmail);
    if (clean && clean.includes('@')) {
      set.add(clean);
    }
  }
  return Array.from(set).sort();
}

function makeSharedMeta(
  user: CloudUser,
  orgId: string = DEFAULT_ORG_ID,
  extraEmails: string[] = []
) {
  const emails = new Set<string>();
  if (orgId === DEFAULT_ORG_ID) {
    emails.add(MASTER_ADMIN_EMAIL.toLowerCase());
  }
  const userEmail = normalizeEmail(user.email);
  if (userEmail) emails.add(userEmail);
  for (const raw of extraEmails) {
    const clean = normalizeEmail(raw);
    if (clean && clean.includes('@')) emails.add(clean);
  }
  return {
    owner_uid: user.uid,
    shared_emails: Array.from(emails).slice(0, 80),
    updated_at: new Date().toISOString(),
  };
}

function toScopedId(orgId: string, rawId: string): string {
  const cleanRaw = rawId.replace(/[^a-zA-Z0-9_-]/g, '_');
  if (orgId === DEFAULT_ORG_ID) return cleanRaw.slice(0, 128);
  return `${orgId}__${cleanRaw}`.slice(0, 128);
}

function fromScopedId(orgId: string, scopedId: string): string {
  if (orgId === DEFAULT_ORG_ID) return scopedId;
  const prefix = `${orgId}__`;
  return scopedId.startsWith(prefix) ? scopedId.slice(prefix.length) : scopedId;
}

function belongsToOrg(orgId: string, docId: string): boolean {
  if (orgId === DEFAULT_ORG_ID) {
    return !docId.startsWith('org_');
  }
  return docId.startsWith(`${orgId}__`);
}

function buildRecordId(type: RecordType, rawId: string, orgId: string = DEFAULT_ORG_ID): string {
  const safe = rawId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  if (orgId === DEFAULT_ORG_ID) {
    return `${type}__${safe}`.slice(0, 128);
  }
  return `${orgId}__${type}__${safe}`.slice(0, 128);
}

function formatSupabaseError(err: unknown, context: string): Error {
  if (err instanceof Error) return err;
  if (err && typeof err === 'object' && 'message' in err) {
    const msg = String((err as { message: unknown }).message);
    return new Error(`${context}: ${msg}`);
  }
  return new Error(`${context}: ${String(err)}`);
}

function isTransientFetchOrTableError(err: unknown): boolean {
  const msg =
    err instanceof Error
      ? err.message
      : err && typeof err === 'object' && 'message' in err
      ? String((err as { message: unknown }).message)
      : String(err ?? '');
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code: unknown }).code)
      : '';
  return (
    msg.includes('Failed to fetch') ||
    msg.includes('NetworkError') ||
    msg.includes('Load failed') ||
    code === 'PGRST205' ||
    msg.includes('Could not find the table')
  );
}

function serializeMemberRow(
  member: Member,
  user: CloudUser,
  orgId: string = DEFAULT_ORG_ID,
  preserveMeta?: { ownerUid: string; sharedEmails: string[] }
) {
  const scopedId = toScopedId(orgId, member.id);
  const cleanEmail = normalizeEmail(member.linkedEmail).slice(0, 200) || null;
  const safePersonalDrive =
    typeof member.personalDriveUrl === 'string'
      ? member.personalDriveUrl.slice(0, 500)
      : null;
  const safeRestrictedDocs =
    typeof member.restrictedDocsUrl === 'string'
      ? member.restrictedDocsUrl.slice(0, 500)
      : null;
  const safeStage =
    typeof member.activeCoverStage === 'number'
      ? Math.min(7, Math.max(1, Math.round(member.activeCoverStage)))
      : 1;
  const safeGroup =
    member.group === 1 || member.group === 2 || member.group === 3 ? member.group : null;

  const allowancePayload = member.allowance
    ? stripUndefined({
        ...member.allowance,
        ...(Array.isArray(member.allowance.awayWeekdays)
          ? {
              awayWeekdays: Array.from(
                new Set(
                  member.allowance.awayWeekdays.filter(
                    (d) => typeof d === 'number' && Number.isInteger(d) && d >= 0 && d <= 6
                  )
                )
              ).slice(0, 7),
            }
          : {}),
      })
    : null;

  const row = {
    id: scopedId,
    org_id: orgId,
    role: member.role,
    group_no: safeGroup,
    nickname: (member.nickname || member.id).slice(0, 64),
    full_name: (member.fullName || member.nickname || member.id).slice(0, 140),
    gender: member.gender === 'F' ? 'F' : 'M',
    pin: String(member.pin || '0000').slice(0, 8),
    emoji: (member.emoji || '🌟').slice(0, 16),
    stars: Math.max(0, Number(member.stars) || 0),
    personal_drive_url: safePersonalDrive,
    restricted_docs_url: safeRestrictedDocs,
    active_cover_stage: safeStage,
    unlocked_cover_stages: Array.isArray(member.unlockedCoverStages)
      ? member.unlockedCoverStages.slice(0, 7)
      : [1],
    collected_scene_items: Array.isArray(member.collectedSceneItems)
      ? member.collectedSceneItems.slice(0, 100)
      : [],
    owned_shop_item_ids: Array.isArray(member.ownedShopItemIds)
      ? member.ownedShopItemIds.slice(0, 200)
      : [],
    avatar: stripUndefined(member.avatar ?? {}),
    pet: member.pet ? stripUndefined(member.pet) : null,
    my_space: stripUndefined(member.mySpace ?? {}),
    health_profile: stripUndefined(member.healthProfile ?? {}),
    streak: stripUndefined(member.streak ?? {}),
    custom_house_chore:
      typeof member.customHouseChore === 'string'
        ? member.customHouseChore.slice(0, 160)
        : null,
    allowance: allowancePayload,
    penalty: stripUndefined(member.penalty ?? {}),
    kitchen_duty: stripUndefined(member.kitchenDuty ?? {}),
    daily: stripUndefined(member.daily ?? {}),
    star_history: stripUndefined((member.starHistory ?? []).slice(0, 60)),
    linked_email: cleanEmail,
    email_login_bonus_claimed: Boolean(member.emailLoginBonusClaimed),
  };

  if (preserveMeta) {
    return {
      ...row,
      owner_uid: preserveMeta.ownerUid,
      shared_emails: preserveMeta.sharedEmails,
      updated_at: new Date().toISOString(),
    };
  }
  return {
    ...row,
    ...makeSharedMeta(user, orgId, cleanEmail ? [cleanEmail] : []),
  };
}

function deserializeMemberRow(row: Record<string, unknown>, orgId: string): Member {
  const rowId = typeof row.id === 'string' ? row.id : '';
  const localId = fromScopedId(orgId, rowId);
  const rawNickname = typeof row.nickname === 'string' ? row.nickname : '';
  const rawPin = typeof row.pin === 'string' ? row.pin : '';
  const pinMig = orgId === DEFAULT_ORG_ID ? LEGACY_KID_PIN_MIGRATIONS[localId] : undefined;
  const migratedPin = pinMig && rawPin === pinMig.oldPin ? pinMig.newPin : rawPin;
  const migratedNickname =
    localId === 's7' && (rawPin === '2965' || migratedPin === '2279') && rawNickname === 'ฟา'
      ? 'ฟ้า'
      : rawNickname;

  return {
    id: localId,
    role: row.role as Member['role'],
    group:
      row.group_no === 1 || row.group_no === 2 || row.group_no === 3
        ? (row.group_no as Member['group'])
        : undefined,
    nickname: migratedNickname,
    fullName: typeof row.full_name === 'string' ? row.full_name : migratedNickname,
    gender: row.gender === 'F' ? 'F' : 'M',
    pin: migratedPin,
    emoji: typeof row.emoji === 'string' ? row.emoji : '🌟',
    stars: Math.max(0, Number(row.stars) || 0),
    personalDriveUrl:
      typeof row.personal_drive_url === 'string' ? row.personal_drive_url : '',
    restrictedDocsUrl:
      typeof row.restricted_docs_url === 'string' ? row.restricted_docs_url : '',
    activeCoverStage:
      typeof row.active_cover_stage === 'number' ? row.active_cover_stage : 1,
    unlockedCoverStages: Array.isArray(row.unlocked_cover_stages)
      ? (row.unlocked_cover_stages as number[])
      : [1],
    collectedSceneItems: Array.isArray(row.collected_scene_items)
      ? (row.collected_scene_items as string[])
      : [],
    ownedShopItemIds: Array.isArray(row.owned_shop_item_ids)
      ? (row.owned_shop_item_ids as string[])
      : [],
    avatar: (row.avatar ?? {}) as Member['avatar'],
    pet: row.pet === null || row.pet === undefined ? undefined : (row.pet as Member['pet']),
    mySpace: (row.my_space ?? {}) as Member['mySpace'],
    healthProfile: (row.health_profile ?? {}) as Member['healthProfile'],
    streak: (row.streak ?? {}) as Member['streak'],
    customHouseChore:
      typeof row.custom_house_chore === 'string' ? row.custom_house_chore : undefined,
    allowance:
      row.allowance === null || row.allowance === undefined
        ? undefined
        : (row.allowance as Member['allowance']),
    penalty: (row.penalty ?? {}) as Member['penalty'],
    kitchenDuty: (row.kitchen_duty ?? {}) as Member['kitchenDuty'],
    daily: (row.daily ?? {}) as Member['daily'],
    starHistory: Array.isArray(row.star_history)
      ? (row.star_history as Member['starHistory'])
      : [],
    linkedEmail:
      typeof row.linked_email === 'string' && row.linked_email.trim()
        ? row.linked_email.trim().toLowerCase()
        : undefined,
    emailLoginBonusClaimed: Boolean(row.email_login_bonus_claimed),
  };
}

function serializeConfigRow(
  settings: AppSettings,
  user: CloudUser,
  orgId: string = DEFAULT_ORG_ID,
  extraEmails: string[] = []
) {
  const configDocId = toScopedId(orgId, 'settings');
  return {
    id: configDocId,
    org_id: orgId,
    sync_webhook_url: settings.syncWebhookUrl || '',
    return_home_drive_url: settings.returnHomeDriveUrl || '',
    creator_pins: settings.creatorPins ?? [],
    is_public_holiday_today: Boolean(settings.isPublicHolidayToday),
    simulated_time_iso: settings.simulatedTimeIso ?? null,
    tutor_max_stars_per_kid_per_day: Math.min(
      10,
      Math.max(0, Number(settings.tutorMaxStarsPerKidPerDay ?? 10))
    ),
    active_festival_override: settings.activeFestivalOverride ?? 'auto',
    daily_allowance_thb: Math.min(
      500,
      Math.max(10, Math.round(Number(settings.dailyAllowanceThb ?? 70)))
    ),
    school_days_per_week: Math.min(
      7,
      Math.max(1, Math.round(Number(settings.schoolDaysPerWeek ?? 5)))
    ),
    early_15min_bonus_stars: Math.min(
      20,
      Math.max(0, Math.round(Number(settings.early15MinBonusStars ?? 1)))
    ),
    star_to_coin_stars: Math.min(
      500,
      Math.max(1, Math.round(Number(settings.starToCoinStars ?? 30)))
    ),
    star_to_coin_thb: Math.min(
      200,
      Math.max(1, Math.round(Number(settings.starToCoinThb ?? 5)))
    ),
    last_weekly_cleared_at: settings.lastWeeklyClearedAt ?? null,
    use_own_storage_only: Boolean(settings.useOwnStorageOnly),
    enable_coins_and_piggy_bank: Boolean(settings.enableCoinsAndPiggyBank),
    show_home_announcement_box: settings.showHomeAnnouncementBox !== false,
    enable_selfie_check_in_0008: Boolean(settings.enableSelfieCheckIn0008),
    organization_preset: settings.organizationPreset ?? null,
    automation_addons: Array.isArray(settings.automationAddons)
      ? settings.automationAddons.slice(0, 10)
      : [],
    custom_quick_commands: Array.isArray(settings.customQuickCommands)
      ? stripUndefined(settings.customQuickCommands.slice(0, 20))
      : [],
    timed_command_schedule:
      settings.timedCommandSchedule && typeof settings.timedCommandSchedule === 'object'
        ? stripUndefined(settings.timedCommandSchedule)
        : {},
    homework_curfew_mins:
      typeof settings.homeworkCurfewMins === 'number'
        ? Math.min(1439, Math.max(0, Math.round(settings.homeworkCurfewMins)))
        : null,
    kids_without_phone_ids: Array.isArray(settings.kidsWithoutPhoneIds)
      ? settings.kidsWithoutPhoneIds
          .filter((x): x is string => typeof x === 'string')
          .slice(0, 100)
      : [],
    command_permissions:
      settings.commandPermissions && typeof settings.commandPermissions === 'object'
        ? stripUndefined(settings.commandPermissions)
        : {},
    custom_penalty_presets: Array.isArray(settings.customPenaltyPresets)
      ? settings.customPenaltyPresets
          .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
          .map((x) => x.trim().slice(0, 120))
          .slice(0, 30)
      : [],
    kid_away_secret_code:
      typeof settings.kidAwaySecretCode === 'string'
        ? settings.kidAwaySecretCode.trim().slice(0, 8)
        : null,
    kid_away_secret_date_key:
      settings.kidAwaySecretDateKey !== undefined
        ? settings.kidAwaySecretDateKey
          ? String(settings.kidAwaySecretDateKey).slice(0, 16)
          : null
        : null,
    weekend_late_penalty_preset: settings.weekendLatePenaltyPreset ?? null,
    enable_pink_snow: settings.enablePinkSnow !== false,
    duty_round_star_ceiling: Math.min(
      100,
      Math.max(1, Number(settings.dutyRoundStarCeiling ?? 10))
    ),
    ...makeSharedMeta(user, orgId, extraEmails),
  };
}

function parseConfigRow(
  d: Record<string, unknown>,
  orgId: string,
  patchedLegacyConfigDocs?: Set<string>
): AppSettings {
  const rawSettings: AppSettings = {
    syncWebhookUrl:
      typeof d.sync_webhook_url === 'string'
        ? d.sync_webhook_url
        : INITIAL_APP_STATE.settings.syncWebhookUrl,
    returnHomeDriveUrl:
      typeof d.return_home_drive_url === 'string'
        ? d.return_home_drive_url
        : INITIAL_APP_STATE.settings.returnHomeDriveUrl,
    creatorPins: Array.isArray(d.creator_pins)
      ? (d.creator_pins as string[])
      : INITIAL_APP_STATE.settings.creatorPins,
    isPublicHolidayToday: Boolean(d.is_public_holiday_today),
    simulatedTimeIso:
      typeof d.simulated_time_iso === 'string' ? d.simulated_time_iso : null,
    tutorMaxStarsPerKidPerDay:
      typeof d.tutor_max_stars_per_kid_per_day === 'number'
        ? Math.min(10, Math.max(0, d.tutor_max_stars_per_kid_per_day))
        : 10,
    activeFestivalOverride:
      typeof d.active_festival_override === 'string'
        ? (d.active_festival_override as AppSettings['activeFestivalOverride'])
        : 'auto',
    dailyAllowanceThb:
      typeof d.daily_allowance_thb === 'number' ? d.daily_allowance_thb : 70,
    schoolDaysPerWeek:
      typeof d.school_days_per_week === 'number' ? d.school_days_per_week : 5,
    early15MinBonusStars:
      typeof d.early_15min_bonus_stars === 'number' ? d.early_15min_bonus_stars : 1,
    starToCoinStars:
      typeof d.star_to_coin_stars === 'number' ? d.star_to_coin_stars : 30,
    starToCoinThb:
      typeof d.star_to_coin_thb === 'number' ? d.star_to_coin_thb : 5,
    lastWeeklyClearedAt:
      typeof d.last_weekly_cleared_at === 'string' ? d.last_weekly_cleared_at : null,
    useOwnStorageOnly: Boolean(d.use_own_storage_only),
    enableCoinsAndPiggyBank: Boolean(d.enable_coins_and_piggy_bank),
    showHomeAnnouncementBox:
      d.show_home_announcement_box === undefined
        ? true
        : Boolean(d.show_home_announcement_box),
    enableSelfieCheckIn0008: Boolean(d.enable_selfie_check_in_0008),
    organizationPreset:
      typeof d.organization_preset === 'string'
        ? (d.organization_preset as AppSettings['organizationPreset'])
        : undefined,
    automationAddons: Array.isArray(d.automation_addons)
      ? (d.automation_addons.filter(
          (x): x is NonNullable<AppSettings['automationAddons']>[number] =>
            typeof x === 'string'
        ) as AppSettings['automationAddons'])
      : undefined,
    customQuickCommands: Array.isArray(d.custom_quick_commands)
      ? (d.custom_quick_commands.slice(0, 20) as CustomQuickCommand[])
      : undefined,
    timedCommandSchedule:
      d.timed_command_schedule &&
      typeof d.timed_command_schedule === 'object' &&
      !Array.isArray(d.timed_command_schedule)
        ? (d.timed_command_schedule as AppSettings['timedCommandSchedule'])
        : undefined,
    homeworkCurfewMins:
      typeof d.homework_curfew_mins === 'number'
        ? Math.min(1439, Math.max(0, Math.round(d.homework_curfew_mins)))
        : undefined,
    kidsWithoutPhoneIds: Array.isArray(d.kids_without_phone_ids)
      ? d.kids_without_phone_ids
          .filter((x): x is string => typeof x === 'string')
          .slice(0, 100)
      : undefined,
    commandPermissions:
      d.command_permissions &&
      typeof d.command_permissions === 'object' &&
      !Array.isArray(d.command_permissions)
        ? (d.command_permissions as AppSettings['commandPermissions'])
        : undefined,
    customPenaltyPresets: Array.isArray(d.custom_penalty_presets)
      ? d.custom_penalty_presets
          .filter((x): x is string => typeof x === 'string')
          .slice(0, 30)
      : undefined,
    weekendLatePenaltyPreset:
      d.weekend_late_penalty_preset === 'weekend_late_no_freeday_no_711'
        ? 'weekend_late_no_freeday_no_711'
        : d.weekend_late_penalty_preset === 'weekend_late_no_phone_no_711'
        ? 'weekend_late_no_phone_no_711'
        : undefined,
    kidAwaySecretCode:
      typeof d.kid_away_secret_code === 'string'
        ? d.kid_away_secret_code.slice(0, 8)
        : undefined,
    kidAwaySecretDateKey:
      typeof d.kid_away_secret_date_key === 'string'
        ? d.kid_away_secret_date_key.slice(0, 16)
        : null,
    enablePinkSnow:
      d.enable_pink_snow === undefined ? true : Boolean(d.enable_pink_snow),
    dutyRoundStarCeiling:
      typeof d.duty_round_star_ceiling === 'number'
        ? Math.min(100, Math.max(1, d.duty_round_star_ceiling))
        : 10,
  };

  const { settings: storePhoneMigrated, changed: changedStorePhone } =
    migrateHolidayAfternoonPhoneCommand(rawSettings, INITIAL_APP_STATE.members);
  const { settings: freeDayMigrated, changed: changedFreeDay } =
    migrateFreeDayFridayToSaturday(storePhoneMigrated);
  const { settings: migratedSettings, changed: changedMorningSchool } =
    migrateMorningSchoolYoungerCommand(freeDayMigrated, INITIAL_APP_STATE.members);

  const rowId = typeof d.id === 'string' ? d.id : toScopedId(orgId, 'settings');
  if (
    (changedStorePhone || changedFreeDay || changedMorningSchool) &&
    patchedLegacyConfigDocs &&
    !patchedLegacyConfigDocs.has(rowId)
  ) {
    patchedLegacyConfigDocs.add(rowId);
    void supabase
      .from('config')
      .update({
        timed_command_schedule: stripUndefined(migratedSettings.timedCommandSchedule ?? {}),
        custom_quick_commands: stripUndefined(
          (migratedSettings.customQuickCommands ?? []).slice(0, 20)
        ),
        command_permissions: stripUndefined(migratedSettings.commandPermissions ?? {}),
        custom_penalty_presets: (migratedSettings.customPenaltyPresets ?? [])
          .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
          .map((x) => x.trim().slice(0, 120))
          .slice(0, 30),
        updated_at: new Date().toISOString(),
      })
      .eq('id', rowId)
      .then(({ error }) => {
        if (error) console.warn('Config schedule migration patch skipped:', error);
      });
  }
  return migratedSettings;
}

function isWithinRecentDays(isoOrDateKey: string | undefined, maxDays = 8): boolean {
  if (!isoOrDateKey) return true;
  const parsed = Date.parse(isoOrDateKey.length === 10 ? `${isoOrDateKey}T00:00:00Z` : isoOrDateKey);
  if (Number.isNaN(parsed)) return true;
  const cutoffMs = Date.now() - maxDays * 24 * 60 * 60 * 1000;
  return parsed >= cutoffMs;
}

function extractRecordsMap(
  state: AppState,
  orgId: string = DEFAULT_ORG_ID
): Map<string, { recordType: RecordType; payload: Record<string, unknown> }> {
  const map = new Map<string, { recordType: RecordType; payload: Record<string, unknown> }>();
  const addList = <T extends { id: string }>(type: RecordType, list: T[]) => {
    for (const item of list) {
      const docId = buildRecordId(type, item.id, orgId);
      map.set(docId, {
        recordType: type,
        payload: stripUndefined(item as unknown as Record<string, unknown>),
      });
    }
  };

  addList('announcement', state.announcements);
  addList('poll', state.polls);
  addList('trip', state.trips);
  addList('private_message', state.privateMessages.filter((m) => isWithinRecentDays(m.createdAt, 14)));
  addList('sick_report', state.sickReports.filter((r) => !r.resolved || isWithinRecentDays(r.reportedAt, 8)));
  addList('snack_bill', state.snackBills.filter((b) => isWithinRecentDays(b.createdAt, 8)));
  addList('kitchen_log', state.kitchenLogs.filter((k) => isWithinRecentDays(k.verifiedAt, 8)));
  addList('lost_found', state.lostFoundItems.filter((i) => i.status !== 'claimed' || isWithinRecentDays(i.createdAt, 14)));
  addList(
    'supply_request',
    state.supplyRequests.filter((s) =>
      s.entryType === 'receipt'
        ? isWithinRecentDays(s.createdAt, 60)
        : s.status !== 'delivered' || isWithinRecentDays(s.createdAt, 14)
    )
  );
  addList('kindness_card', state.kindnessCards.filter((c) => isWithinRecentDays(c.createdAt, 14)));
  addList('deed_redemption', state.deedRedemptions.filter((d) => d.status !== 'approved' || isWithinRecentDays(d.createdAt, 14)));
  addList('shop_item', state.shopItems);
  addList('friend_visit', (state.friendVisits ?? []).filter((f) => isWithinRecentDays(f.createdAt, 8)));
  addList('golden_pool_log', (state.goldenPoolLogs ?? []).filter((g) => isWithinRecentDays(g.createdAt, 14)));
  addList('staff_leave', (state.staffLeaves ?? []).filter((l) => isWithinRecentDays(l.dateKey, 14)));
  addList('weekly_activity_log', (state.weeklyActivityLogs ?? []).filter((w) => isWithinRecentDays(w.createdAt, 7)));
  addList(
    'return_home_photo',
    (state.returnHomePhotos ?? []).filter((p) => isWithinRecentDays(p.capturedAt, 3)).slice(0, 30)
  );
  addList('mystery_board_event', state.mysteryBoards ?? []);
  addList('duty_team', state.dutyTeams ?? []);
  addList(
    'duty_round_snapshot',
    (state.dutyRoundSnapshots ?? []).filter((s) => s.closed || isWithinRecentDays(s.updatedAt, 3))
  );

  return map;
}

function extractAllRecordDocIds(
  state: AppState,
  orgId: string = DEFAULT_ORG_ID
): Set<string> {
  const ids = new Set<string>();
  const addIds = <T extends { id: string }>(type: RecordType, list: T[] | undefined) => {
    for (const item of list ?? []) {
      ids.add(buildRecordId(type, item.id, orgId));
    }
  };
  addIds('announcement', state.announcements);
  addIds('poll', state.polls);
  addIds('trip', state.trips);
  addIds('private_message', state.privateMessages);
  addIds('sick_report', state.sickReports);
  addIds('snack_bill', state.snackBills);
  addIds('kitchen_log', state.kitchenLogs);
  addIds('lost_found', state.lostFoundItems);
  addIds('supply_request', state.supplyRequests);
  addIds('kindness_card', state.kindnessCards);
  addIds('deed_redemption', state.deedRedemptions);
  addIds('shop_item', state.shopItems);
  addIds('friend_visit', state.friendVisits);
  addIds('golden_pool_log', state.goldenPoolLogs);
  addIds('staff_leave', state.staffLeaves);
  addIds('weekly_activity_log', state.weeklyActivityLogs);
  addIds('return_home_photo', state.returnHomePhotos);
  addIds('mystery_board_event', state.mysteryBoards);
  addIds('duty_team', state.dutyTeams);
  addIds('duty_round_snapshot', state.dutyRoundSnapshots);
  return ids;
}

function serializePublicKioskBoard(
  state: AppState,
  user: CloudUser,
  orgId: string = DEFAULT_ORG_ID,
  extraEmails: string[] = []
) {
  const publicPolls = (state.polls ?? []).slice(0, 50).map((p) => {
    const clean = sanitizeSaturdayLatePenaltyPoll(p).poll;
    return stripUndefined({
      id: clean.id,
      question: clean.question,
      ...(clean.isUrgent ? { isUrgent: true } : {}),
      ...(clean.agreementRules ? { agreementRules: clean.agreementRules } : {}),
      authorName: clean.authorName,
      createdAt: clean.createdAt,
      closed: Boolean(clean.closed),
      options: (clean.options ?? []).map((o) => ({
        id: o.id,
        label: o.label,
        votes: Number(o.votes) || 0,
      })),
      votedKidIds: Array.isArray(clean.votedKidIds) ? clean.votedKidIds : [],
    });
  });

  const publicAnnouncements = (state.announcements ?? [])
    .filter(
      (a) =>
        a?.id !== 'ann_welcome' &&
        !a?.id?.startsWith('ann_welcome_') &&
        a?.audience !== 'staff_only'
    )
    .slice(0, 50)
    .map((a) =>
      stripUndefined({
        id: a.id,
        title: a.title,
        body: a.body,
        priority: a.priority ?? 'normal',
        pinned: Boolean(a.pinned),
        authorName: a.authorName,
        authorRole: a.authorRole ?? '',
        createdAt: a.createdAt,
        updatedAt: a.updatedAt,
        startAt: a.startAt,
        endAt: a.endAt,
        audience: a.audience,
        assignedTo: a.assignedTo,
        taskCompleted: a.taskCompleted,
        taskCompletedBy: a.taskCompletedBy,
        taskCompletedAt: a.taskCompletedAt,
      })
    );

  return {
    id: orgId,
    polls: publicPolls,
    announcements: publicAnnouncements,
    ...makeSharedMeta(user, orgId, extraEmails),
  };
}

function parseKioskBoardRow(
  data: Record<string, unknown> | null | undefined
): { polls: SecretPoll[]; announcements: Announcement[] } | null {
  if (!data) return null;
  const rawPolls = Array.isArray(data.polls) ? (data.polls as SecretPoll[]) : [];
  const rawAnnouncements = Array.isArray(data.announcements)
    ? (data.announcements as Announcement[])
    : [];
  const byNewest = (a: { createdAt?: string }, b: { createdAt?: string }) =>
    (b.createdAt || '').localeCompare(a.createdAt || '');

  const polls = rawPolls
    .filter((p) => p && p.id !== 'poll_weekend_activity')
    .map((p) => sanitizeSaturdayLatePenaltyPoll(p).poll)
    .sort(byNewest);
  const announcements = rawAnnouncements
    .filter((a) => a && a.id !== 'ann_welcome' && !a.id.startsWith('ann_welcome_'))
    .sort(byNewest);

  return { polls, announcements };
}

function parseMembersRows(
  rows: Array<Record<string, unknown>>,
  orgId: string,
  patchedLegacyPinDocs?: Set<string>
): Member[] | null {
  if (!rows || rows.length === 0) return null;
  const list: Member[] = [];
  for (const d of rows) {
    const rowId = typeof d.id === 'string' ? d.id : '';
    if (!rowId || !belongsToOrg(orgId, rowId)) continue;
    const rawPin = typeof d.pin === 'string' ? d.pin : '';
    const member = deserializeMemberRow(d, orgId);
    const pinMig = orgId === DEFAULT_ORG_ID ? LEGACY_KID_PIN_MIGRATIONS[member.id] : undefined;
    if (
      patchedLegacyPinDocs &&
      pinMig &&
      rawPin === pinMig.oldPin &&
      !patchedLegacyPinDocs.has(rowId)
    ) {
      patchedLegacyPinDocs.add(rowId);
      void supabase
        .from('members')
        .update({ pin: member.pin, updated_at: new Date().toISOString() })
        .eq('id', rowId)
        .then(({ error }) => {
          if (error) console.error('Legacy PIN patch failed:', error);
        });
    }
    list.push(member);
  }
  if (list.length === 0) return null;
  if (orgId === DEFAULT_ORG_ID) {
    const initialOrder = new Map(
      INITIAL_APP_STATE.members.map((m, idx) => [m.id, idx])
    );
    list.sort(
      (a, b) =>
        (initialOrder.get(a.id) ?? 999) - (initialOrder.get(b.id) ?? 999)
    );
  }
  return list;
}

function parseRecordsRows(
  rows: Array<Record<string, unknown>>,
  orgId: string,
  patchedLegacyPollDocs?: Set<string>
): Partial<AppState> | null {
  if (!rows || rows.length === 0) return null;
  const announcements: Announcement[] = [];
  const polls: SecretPoll[] = [];
  const trips: OutingTrip[] = [];
  const privateMessages: PrivateCareMessage[] = [];
  const sickReports: SickReport[] = [];
  const snackBills: SnackBill[] = [];
  const kitchenLogs: KitchenVerificationLog[] = [];
  const lostFoundItems: LostFoundItem[] = [];
  const supplyRequests: SupplyRequest[] = [];
  const kindnessCards: KindnessCard[] = [];
  const deedRedemptions: DeedRedemption[] = [];
  const shopItems: ShopItem[] = [];
  const friendVisits: FriendVisitRequest[] = [];
  const goldenPoolLogs: GoldenPoolLog[] = [];
  const staffLeaves: StaffLeaveRecord[] = [];
  const weeklyActivityLogs: WeeklyActivityLog[] = [];
  const returnHomePhotos: ReturnHomePhoto[] = [];
  const mysteryBoards: MysteryBoardEvent[] = [];
  const dutyTeams: DutyTeam[] = [];
  const dutyRoundSnapshots: DutyRoundSnapshot[] = [];

  let matchedAny = false;
  for (const row of rows) {
    const rowId = typeof row.id === 'string' ? row.id : '';
    if (!rowId || !belongsToOrg(orgId, rowId)) continue;
    matchedAny = true;
    const recordType = row.record_type as RecordType;
    const payload = row.payload as Record<string, unknown>;
    if (!payload) continue;

    switch (recordType) {
      case 'announcement': {
        const ann = payload as unknown as Announcement;
        if (ann?.id !== 'ann_welcome' && !ann?.id?.startsWith('ann_welcome_')) {
          announcements.push(ann);
        }
        break;
      }
      case 'poll': {
        const rawPoll = payload as unknown as SecretPoll;
        if (rawPoll?.id !== 'poll_weekend_activity') {
          const { poll: cleanPoll, changed } = sanitizeSaturdayLatePenaltyPoll(rawPoll);
          if (
            changed &&
            patchedLegacyPollDocs &&
            !patchedLegacyPollDocs.has(rowId)
          ) {
            patchedLegacyPollDocs.add(rowId);
            void supabase
              .from('records')
              .update({
                payload: stripUndefined(cleanPoll as unknown as Record<string, unknown>),
                updated_at: new Date().toISOString(),
              })
              .eq('id', rowId)
              .then(({ error }) => {
                if (error) console.error('Saturday poll 2-option patch failed:', error);
              });
          }
          polls.push(cleanPoll);
        }
        break;
      }
      case 'trip': {
        const trip = payload as unknown as OutingTrip;
        if (trip?.id !== 'trip_weekend_park') {
          trips.push(trip);
        }
        break;
      }
      case 'private_message':
        privateMessages.push(payload as unknown as PrivateCareMessage);
        break;
      case 'sick_report':
        sickReports.push(payload as unknown as SickReport);
        break;
      case 'snack_bill':
        snackBills.push(payload as unknown as SnackBill);
        break;
      case 'kitchen_log':
        kitchenLogs.push(payload as unknown as KitchenVerificationLog);
        break;
      case 'lost_found': {
        const lf = payload as unknown as LostFoundItem;
        if (lf?.id !== 'lf_bottle_demo') {
          lostFoundItems.push(lf);
        }
        break;
      }
      case 'supply_request':
        supplyRequests.push(payload as unknown as SupplyRequest);
        break;
      case 'kindness_card': {
        const card = payload as unknown as KindnessCard;
        if (card?.id !== 'kind_welcome_1') {
          kindnessCards.push(card);
        }
        break;
      }
      case 'deed_redemption':
        deedRedemptions.push(payload as unknown as DeedRedemption);
        break;
      case 'shop_item':
        shopItems.push(payload as unknown as ShopItem);
        break;
      case 'friend_visit':
        friendVisits.push(payload as unknown as FriendVisitRequest);
        break;
      case 'golden_pool_log':
        goldenPoolLogs.push(payload as unknown as GoldenPoolLog);
        break;
      case 'staff_leave':
        staffLeaves.push(payload as unknown as StaffLeaveRecord);
        break;
      case 'weekly_activity_log':
        weeklyActivityLogs.push(payload as unknown as WeeklyActivityLog);
        break;
      case 'return_home_photo':
        returnHomePhotos.push(payload as unknown as ReturnHomePhoto);
        break;
      case 'mystery_board_event':
        mysteryBoards.push(payload as unknown as MysteryBoardEvent);
        break;
      case 'duty_team':
        dutyTeams.push(payload as unknown as DutyTeam);
        break;
      case 'duty_round_snapshot':
        dutyRoundSnapshots.push(payload as unknown as DutyRoundSnapshot);
        break;
    }
  }

  if (!matchedAny) return null;
  const byNewest = (a: { createdAt?: string }, b: { createdAt?: string }) =>
    (b.createdAt || '').localeCompare(a.createdAt || '');

  announcements.sort(byNewest);
  polls.sort(byNewest);
  trips.sort(byNewest);
  privateMessages.sort(byNewest);
  lostFoundItems.sort(byNewest);
  supplyRequests.sort(byNewest);
  kindnessCards.sort(byNewest);
  deedRedemptions.sort(byNewest);
  friendVisits.sort(byNewest);
  goldenPoolLogs.sort(byNewest);
  staffLeaves.sort(byNewest);
  weeklyActivityLogs.sort(byNewest);
  snackBills.sort(byNewest);
  sickReports.sort((a, b) => b.reportedAt.localeCompare(a.reportedAt));
  kitchenLogs.sort((a, b) => b.verifiedAt.localeCompare(a.verifiedAt));
  returnHomePhotos.sort((a, b) => b.capturedAt.localeCompare(a.capturedAt));
  mysteryBoards.sort((a, b) => {
    const dateDiff = (b.eventDate || '').localeCompare(a.eventDate || '');
    if (dateDiff !== 0) return dateDiff;
    return (b.createdAt || '').localeCompare(a.createdAt || '');
  });

  const shopOrder = new Map(INITIAL_APP_STATE.shopItems.map((item, idx) => [item.id, idx]));
  const hasAnyMinimart = shopItems.some((item) => item.id.startsWith('minimart_'));
  const effectiveShopItems = hasAnyMinimart
    ? shopItems
    : [
        ...INITIAL_APP_STATE.shopItems.filter((item) => item.id.startsWith('minimart_')),
        ...shopItems,
      ];
  effectiveShopItems.sort(
    (a, b) => (shopOrder.get(a.id) ?? -1) - (shopOrder.get(b.id) ?? -1)
  );

  return {
    announcements,
    polls,
    trips,
    privateMessages,
    sickReports,
    snackBills,
    kitchenLogs,
    lostFoundItems,
    supplyRequests,
    kindnessCards,
    deedRedemptions,
    friendVisits,
    goldenPoolLogs,
    staffLeaves,
    weeklyActivityLogs: pruneWeeklyActivityLogs(weeklyActivityLogs, new Date()),
    returnHomePhotos,
    mysteryBoards,
    dutyTeams,
    dutyRoundSnapshots: dutyRoundSnapshots.sort((a, b) =>
      (b.updatedAt || '').localeCompare(a.updatedAt || '')
    ),
    ...(effectiveShopItems.length > 0 ? { shopItems: effectiveShopItems } : {}),
  };
}

async function upsertInChunks(
  table: string,
  rows: Array<Record<string, unknown>>,
  chunkSize = 150
) {
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const { error } = await supabase.from(table).upsert(chunk, { onConflict: 'id' });
    if (error) {
      throw formatSupabaseError(error, `upsert ${table}`);
    }
  }
}

async function deleteInChunks(table: string, ids: string[], chunkSize = 150) {
  for (let i = 0; i < ids.length; i += chunkSize) {
    const chunk = ids.slice(i, i + chunkSize);
    const { error } = await supabase.from(table).delete().in('id', chunk);
    if (error) {
      throw formatSupabaseError(error, `delete ${table}`);
    }
  }
}

export async function seedCloudIfEmpty(
  localState: AppState,
  user: CloudUser,
  orgId: string = DEFAULT_ORG_ID
): Promise<boolean> {
  if (!isSupabaseConfigured) {
    throw new Error('ยังไม่ได้ตั้งค่าการเชื่อมต่อ Supabase');
  }
  const { data: existingRows, error } = await supabase
    .from('members')
    .select('id')
    .eq('org_id', orgId)
    .limit(1);

  if (error) {
    throw formatSupabaseError(error, 'seedCloudIfEmpty check members');
  }
  if (existingRows && existingRows.length > 0) {
    return false;
  }

  const linkedEmails = collectMemberLinkedEmails(localState.members);
  const memberRows = localState.members.map((m) => serializeMemberRow(m, user, orgId));
  const recordsMap = extractRecordsMap(localState, orgId);
  const recordRows: Array<Record<string, unknown>> = [];
  for (const [docId, entry] of recordsMap.entries()) {
    const extraEmails = KID_SAFE_RECORD_TYPES.has(entry.recordType) ? linkedEmails : [];
    recordRows.push({
      id: docId,
      org_id: orgId,
      record_type: entry.recordType,
      payload: entry.payload,
      ...makeSharedMeta(user, orgId, extraEmails),
    });
  }

  const configRow = serializeConfigRow(localState.settings, user, orgId, linkedEmails);
  const kioskRow = serializePublicKioskBoard(localState, user, orgId, linkedEmails);

  await upsertInChunks('members', memberRows);
  await upsertInChunks('records', recordRows);
  await upsertInChunks('config', [configRow]);
  await upsertInChunks('kiosk_board', [kioskRow]);

  return true;
}

export async function syncStateDiffToCloud(
  prevState: AppState,
  nextState: AppState,
  user: CloudUser,
  orgId: string = DEFAULT_ORG_ID
): Promise<void> {
  if (!isSupabaseConfigured) return;
  const prevMembersMap = new Map(prevState.members.map((m) => [m.id, m]));
  const nextMembersMap = new Map(nextState.members.map((m) => [m.id, m]));

  const memberUpserts: Array<Record<string, unknown>> = [];
  const memberDeletes: string[] = [];

  for (const nextMember of nextState.members) {
    const prevMember = prevMembersMap.get(nextMember.id);
    if (!prevMember || JSON.stringify(prevMember) !== JSON.stringify(nextMember)) {
      memberUpserts.push(serializeMemberRow(nextMember, user, orgId));
    }
  }
  for (const prevMember of prevState.members) {
    if (!nextMembersMap.has(prevMember.id)) {
      memberDeletes.push(toScopedId(orgId, prevMember.id));
    }
  }

  const prevLinkedEmails = collectMemberLinkedEmails(prevState.members);
  const nextLinkedEmails = collectMemberLinkedEmails(nextState.members);
  const linkedEmailsChanged =
    JSON.stringify(prevLinkedEmails) !== JSON.stringify(nextLinkedEmails);

  const prevRecords = extractRecordsMap(prevState, orgId);
  const nextRecords = extractRecordsMap(nextState, orgId);
  const allPrevRecordIds = extractAllRecordDocIds(prevState, orgId);

  const recordUpserts: Array<Record<string, unknown>> = [];
  const recordDeletes: string[] = [];

  for (const [docId, entry] of nextRecords.entries()) {
    const prevEntry = prevRecords.get(docId);
    const isKidSafe = KID_SAFE_RECORD_TYPES.has(entry.recordType);
    if (
      !prevEntry ||
      JSON.stringify(prevEntry) !== JSON.stringify(entry) ||
      (linkedEmailsChanged && isKidSafe)
    ) {
      const extraEmails = isKidSafe ? nextLinkedEmails : [];
      recordUpserts.push({
        id: docId,
        org_id: orgId,
        record_type: entry.recordType,
        payload: entry.payload,
        ...makeSharedMeta(user, orgId, extraEmails),
      });
    }
  }
  for (const docId of allPrevRecordIds) {
    if (!nextRecords.has(docId)) {
      recordDeletes.push(docId);
    }
  }

  const configUpserts: Array<Record<string, unknown>> = [];
  if (
    JSON.stringify(prevState.settings) !== JSON.stringify(nextState.settings) ||
    linkedEmailsChanged
  ) {
    configUpserts.push(serializeConfigRow(nextState.settings, user, orgId, nextLinkedEmails));
  }

  const kioskUpserts: Array<Record<string, unknown>> = [];
  const pollsChanged = JSON.stringify(prevState.polls) !== JSON.stringify(nextState.polls);
  const announcementsChanged =
    JSON.stringify(prevState.announcements) !== JSON.stringify(nextState.announcements);
  if (pollsChanged || announcementsChanged || linkedEmailsChanged) {
    kioskUpserts.push(serializePublicKioskBoard(nextState, user, orgId, nextLinkedEmails));
  }

  if (memberUpserts.length > 0) await upsertInChunks('members', memberUpserts);
  if (memberDeletes.length > 0) await deleteInChunks('members', memberDeletes);
  if (recordUpserts.length > 0) await upsertInChunks('records', recordUpserts);
  if (recordDeletes.length > 0) await deleteInChunks('records', recordDeletes);
  if (configUpserts.length > 0) await upsertInChunks('config', configUpserts);
  if (kioskUpserts.length > 0) await upsertInChunks('kiosk_board', kioskUpserts);
}

export async function pullFoundationCloudOnce(
  _user: CloudUser,
  orgId: string = DEFAULT_ORG_ID
): Promise<{
  members: Member[] | null;
  recordsPatch: Partial<AppState> | null;
  settings: AppSettings | null;
}> {
  if (!isSupabaseConfigured) {
    throw new Error('ยังไม่ได้ตั้งค่าการเชื่อมต่อ Supabase');
  }
  const expectedConfigDocId = toScopedId(orgId, 'settings');
  const [membersRes, recordsRes, configRes] = await Promise.all([
    supabase.from('members').select('*').eq('org_id', orgId),
    supabase.from('records').select('*').eq('org_id', orgId),
    supabase.from('config').select('*').eq('id', expectedConfigDocId).maybeSingle(),
  ]);

  if (membersRes.error) throw formatSupabaseError(membersRes.error, 'list members');
  if (recordsRes.error) throw formatSupabaseError(recordsRes.error, 'list records');
  if (configRes.error) throw formatSupabaseError(configRes.error, 'get config');

  return {
    members: parseMembersRows(
      (membersRes.data ?? []) as Array<Record<string, unknown>>,
      orgId
    ),
    recordsPatch: parseRecordsRows(
      (recordsRes.data ?? []) as Array<Record<string, unknown>>,
      orgId
    ),
    settings: configRes.data
      ? parseConfigRow(configRes.data as Record<string, unknown>, orgId)
      : null,
  };
}

export function subscribeFoundationCloud(
  _user: CloudUser,
  onMembersUpdate: (members: Member[]) => void,
  onRecordsUpdate: (patch: Partial<AppState>) => void,
  onSettingsUpdate: (settings: AppSettings) => void,
  orgId: string = DEFAULT_ORG_ID,
  onSyncError?: (err: unknown) => void
): () => void {
  if (!isSupabaseConfigured) {
    return () => {};
  }
  let cancelled = false;
  const patchedLegacyPinDocs = new Set<string>();
  const patchedLegacyPollDocs = new Set<string>();
  const patchedLegacyConfigDocs = new Set<string>();
  const expectedConfigDocId = toScopedId(orgId, 'settings');

  const fetchMembers = async () => {
    try {
      const { data, error } = await supabase.from('members').select('*').eq('org_id', orgId);
      if (cancelled) return;
      if (error) {
        if (isTransientFetchOrTableError(error)) {
          console.warn('Supabase members fetch deferred:', error.message);
        } else {
          console.error('Supabase members fetch error:', error);
        }
        onSyncError?.(error);
        return;
      }
      const list = parseMembersRows(
        (data ?? []) as Array<Record<string, unknown>>,
        orgId,
        patchedLegacyPinDocs
      );
      if (list) onMembersUpdate(list);
    } catch (err) {
      if (!cancelled) {
        console.warn('Supabase members fetch exception:', err);
        onSyncError?.(err);
      }
    }
  };

  const fetchRecords = async () => {
    try {
      const { data, error } = await supabase.from('records').select('*').eq('org_id', orgId);
      if (cancelled) return;
      if (error) {
        if (isTransientFetchOrTableError(error)) {
          console.warn('Supabase records fetch deferred:', error.message);
        } else {
          console.error('Supabase records fetch error:', error);
        }
        onSyncError?.(error);
        return;
      }
      const patch = parseRecordsRows(
        (data ?? []) as Array<Record<string, unknown>>,
        orgId,
        patchedLegacyPollDocs
      );
      if (patch) onRecordsUpdate(patch);
    } catch (err) {
      if (!cancelled) {
        console.warn('Supabase records fetch exception:', err);
        onSyncError?.(err);
      }
    }
  };

  const fetchConfig = async () => {
    try {
      const { data, error } = await supabase
        .from('config')
        .select('*')
        .eq('id', expectedConfigDocId)
        .maybeSingle();
      if (cancelled) return;
      if (error) {
        if (isTransientFetchOrTableError(error)) {
          console.warn('Supabase config fetch deferred:', error.message);
        } else {
          console.error('Supabase config fetch error:', error);
        }
        onSyncError?.(error);
        return;
      }
      if (data) {
        onSettingsUpdate(
          parseConfigRow(data as Record<string, unknown>, orgId, patchedLegacyConfigDocs)
        );
      }
    } catch (err) {
      if (!cancelled) {
        console.warn('Supabase config fetch exception:', err);
        onSyncError?.(err);
      }
    }
  };

  void fetchMembers();
  void fetchRecords();
  void fetchConfig();

  const channel = supabase
    .channel(`foundation_${orgId}_${Date.now()}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'members', filter: `org_id=eq.${orgId}` },
      () => {
        void fetchMembers();
      }
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'records', filter: `org_id=eq.${orgId}` },
      () => {
        void fetchRecords();
      }
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'config', filter: `org_id=eq.${orgId}` },
      () => {
        void fetchConfig();
      }
    )
    .subscribe((status, err) => {
      if (status === 'CHANNEL_ERROR' && err) {
        console.warn('Supabase foundation realtime channel warning:', err);
      }
    });

  return () => {
    cancelled = true;
    void supabase.removeChannel(channel);
  };
}

export interface LinkedKidCloudUpdate {
  member: Member;
  session: LinkedKidSession;
}

export function subscribeLinkedKidCloud(
  user: CloudUser,
  onKidUpdate: (update: LinkedKidCloudUpdate) => void,
  onNotFound: () => void,
  onSafeRecordsUpdate?: (patch: Partial<AppState>) => void,
  onSettingsUpdate?: (settings: AppSettings) => void
): () => void {
  if (!isSupabaseConfigured) {
    onNotFound();
    return () => {};
  }
  const email = normalizeEmail(user.email);
  if (!email) {
    onNotFound();
    return () => {};
  }

  let cancelled = false;
  let subscribedOrgId: string | null = null;
  let secondaryChannel: ReturnType<typeof supabase.channel> | null = null;

  const cleanupSecondary = () => {
    if (secondaryChannel) {
      void supabase.removeChannel(secondaryChannel);
      secondaryChannel = null;
    }
    subscribedOrgId = null;
  };

  const fetchSafeRecords = async (orgId: string) => {
    if (!onSafeRecordsUpdate) return;
    const { data, error } = await supabase
      .from('records')
      .select('*')
      .eq('org_id', orgId)
      .in('record_type', Array.from(KID_SAFE_RECORD_TYPES));
    if (cancelled || error || !data) return;
    const patch = parseRecordsRows(data as Array<Record<string, unknown>>, orgId);
    if (patch) {
      onSafeRecordsUpdate({
        announcements: patch.announcements ?? [],
        polls: patch.polls ?? [],
        trips: patch.trips ?? [],
        ...(patch.shopItems ? { shopItems: patch.shopItems } : {}),
      });
    }
  };

  const fetchKidSettings = async (orgId: string) => {
    if (!onSettingsUpdate) return;
    const expectedConfigDocId = toScopedId(orgId, 'settings');
    const { data, error } = await supabase
      .from('config')
      .select('*')
      .eq('id', expectedConfigDocId)
      .maybeSingle();
    if (cancelled || error || !data) return;
    const parsed = parseConfigRow(data as Record<string, unknown>, orgId);
    onSettingsUpdate({
      ...parsed,
      syncWebhookUrl: '',
      creatorPins: [],
    });
  };

  const fetchLinkedMember = async () => {
    try {
      const { data, error } = await supabase
        .from('members')
        .select('*')
        .eq('linked_email', email);
      if (cancelled) return;
      if (error) {
        if (isTransientFetchOrTableError(error)) {
          console.warn('Supabase linked kid lookup deferred:', error.message);
        } else {
          console.error('Supabase linked kid lookup error:', error);
        }
        onNotFound();
        return;
      }
    const rows = (data ?? []) as Array<Record<string, unknown>>;
    let matched: Record<string, unknown> | null = null;
    for (const row of rows) {
      if (!matched || row.role === 'kid') {
        matched = row;
      }
    }
    if (!matched) {
      cleanupSecondary();
      onNotFound();
      return;
    }

    const rowId = typeof matched.id === 'string' ? matched.id : '';
    const orgId = typeof matched.org_id === 'string' ? matched.org_id : DEFAULT_ORG_ID;
    const member = deserializeMemberRow(matched, orgId);
    const session: LinkedKidSession = {
      orgId,
      memberDocId: rowId,
      memberId: member.id,
      email,
      ownerUid: typeof matched.owner_uid === 'string' ? matched.owner_uid : '',
      sharedEmails: Array.isArray(matched.shared_emails)
        ? (matched.shared_emails as string[])
        : [email],
    };

    onKidUpdate({ member, session });

    if (subscribedOrgId !== orgId) {
      cleanupSecondary();
      subscribedOrgId = orgId;
      void fetchSafeRecords(orgId);
      void fetchKidSettings(orgId);

      secondaryChannel = supabase
        .channel(`linked_kid_secondary_${orgId}_${Date.now()}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'records', filter: `org_id=eq.${orgId}` },
          () => {
            void fetchSafeRecords(orgId);
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'config', filter: `org_id=eq.${orgId}` },
          () => {
            void fetchKidSettings(orgId);
          }
        )
        .subscribe();
      }
    } catch (err) {
      if (!cancelled) {
        console.warn('Supabase linked kid lookup exception:', err);
        onNotFound();
      }
    }
  };

  void fetchLinkedMember();

  const memberChannel = supabase
    .channel(`linked_kid_member_${Date.now()}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'members', filter: `linked_email=eq.${email}` },
      () => {
        void fetchLinkedMember();
      }
    )
    .subscribe();

  return () => {
    cancelled = true;
    void supabase.removeChannel(memberChannel);
    cleanupSecondary();
  };
}

export async function syncLinkedKidSelfToCloud(
  prevMember: Member,
  nextMember: Member,
  session: LinkedKidSession,
  user: CloudUser
): Promise<void> {
  if (!isSupabaseConfigured) return;
  if (JSON.stringify(prevMember) === JSON.stringify(nextMember)) return;
  const row = serializeMemberRow(nextMember, user, session.orgId, {
    ownerUid: session.ownerUid,
    sharedEmails: session.sharedEmails,
  });
  const { error } = await supabase
    .from('members')
    .upsert(row, { onConflict: 'id' });
  if (error) {
    throw formatSupabaseError(error, 'syncLinkedKidSelfToCloud');
  }
}

export async function syncLinkedKidPollVoteToCloud(
  poll: SecretPoll,
  session: LinkedKidSession,
  user: CloudUser
): Promise<void> {
  if (!isSupabaseConfigured) return;
  const docId = buildRecordId('poll', poll.id, session.orgId);
  const cleanPoll = sanitizeSaturdayLatePenaltyPoll(poll).poll;
  const { error } = await supabase.from('records').upsert(
    {
      id: docId,
      org_id: session.orgId,
      record_type: 'poll',
      payload: stripUndefined(cleanPoll as unknown as Record<string, unknown>),
      owner_uid: session.ownerUid || user.uid,
      shared_emails: session.sharedEmails,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'id' }
  );
  if (error) {
    throw formatSupabaseError(error, 'syncLinkedKidPollVoteToCloud');
  }
}

export async function syncPublicKioskBoardNow(
  state: AppState,
  user: CloudUser,
  orgId: string = DEFAULT_ORG_ID
): Promise<void> {
  if (!isSupabaseConfigured) return;
  const linkedEmails = collectMemberLinkedEmails(state.members);
  const row = serializePublicKioskBoard(state, user, orgId, linkedEmails);
  const { error } = await supabase
    .from('kiosk_board')
    .upsert(row, { onConflict: 'id' });
  if (error) {
    throw formatSupabaseError(error, 'syncPublicKioskBoardNow');
  }
}

export function subscribePublicKioskBoard(
  orgId: string = DEFAULT_ORG_ID,
  onUpdate: (data: { polls: SecretPoll[]; announcements: Announcement[] }) => void,
  onError?: (err: unknown) => void
): () => void {
  if (!isSupabaseConfigured) {
    return () => {};
  }
  let cancelled = false;

  const fetchBoard = async () => {
    try {
      const { data, error } = await supabase
        .from('kiosk_board')
        .select('id, polls, announcements')
        .eq('id', orgId)
        .maybeSingle();
      if (cancelled) return;
      if (error) {
        if (isTransientFetchOrTableError(error)) {
          console.warn('Public kiosk_board sync deferred (offline/unreachable/table pending):', error.message);
        } else {
          console.warn('Public kiosk_board fetch warning:', error.message);
        }
        onError?.(error);
        return;
      }
      const parsed = parseKioskBoardRow(data as Record<string, unknown> | null);
      if (parsed) onUpdate(parsed);
    } catch (err) {
      if (!cancelled) {
        console.warn('Public kiosk_board fetch skipped:', err);
        onError?.(err);
      }
    }
  };

  void fetchBoard();

  const channel = supabase
    .channel(`kiosk_board_${orgId}_${Date.now()}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'kiosk_board', filter: `id=eq.${orgId}` },
      (payload) => {
        if (cancelled) return;
        const parsed = parseKioskBoardRow(
          payload.new as Record<string, unknown> | undefined
        );
        if (parsed) {
          onUpdate(parsed);
        } else {
          void fetchBoard();
        }
      }
    )
    .subscribe();

  return () => {
    cancelled = true;
    void supabase.removeChannel(channel);
  };
}

export async function pullPublicKioskBoardOnce(
  orgId: string = DEFAULT_ORG_ID
): Promise<{ polls: SecretPoll[]; announcements: Announcement[] } | null> {
  if (!isSupabaseConfigured) return null;
  const { data, error } = await supabase
    .from('kiosk_board')
    .select('id, polls, announcements')
    .eq('id', orgId)
    .maybeSingle();
  if (error) {
    throw formatSupabaseError(error, 'pullPublicKioskBoardOnce');
  }
  return parseKioskBoardRow(data as Record<string, unknown> | null);
}
