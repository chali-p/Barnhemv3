import {
  AppSettings,
  DutyRoundSnapshot,
  DutyTeam,
  Member,
  StarTransaction,
} from '../types/barnhem';
import { getDateKey } from './timeRules';

export const DEFAULT_DUTY_ROUND_STAR_CEILING = 10;

export function getDutyRoundStarCeiling(settings?: AppSettings | null): number {
  const raw = Number(settings?.dutyRoundStarCeiling ?? DEFAULT_DUTY_ROUND_STAR_CEILING);
  if (!Number.isFinite(raw) || raw < 1) return DEFAULT_DUTY_ROUND_STAR_CEILING;
  return Math.min(100, Math.round(raw * 100) / 100);
}

export function roundStarNum(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round(val * 100) / 100;
}

export function formatStarNum(val: number): string {
  const rounded = roundStarNum(val);
  return rounded.toLocaleString(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

export function computeTaskWeight(ceiling: number, taskCount: number): number {
  if (taskCount <= 0 || ceiling <= 0) return 0;
  return roundStarNum(ceiling / taskCount);
}

export function computeEarnedForCompletedCount(
  ceiling: number,
  totalTasks: number,
  completedCount: number
): number {
  if (totalTasks <= 0 || completedCount <= 0 || ceiling <= 0) return 0;
  const clampedCompleted = Math.min(totalTasks, Math.max(0, completedCount));
  if (clampedCompleted === totalTasks) {
    return roundStarNum(ceiling);
  }
  return roundStarNum((clampedCompleted * ceiling) / totalTasks);
}

export function isSnapshotLocked(
  snapshot: DutyRoundSnapshot | undefined | null,
  currentRoundKey: string
): boolean {
  if (!snapshot) return false;
  return Boolean(snapshot.closed || snapshot.roundKey < currentRoundKey);
}

export function computeOpenRoundPreview(
  team: DutyTeam,
  ceiling: number,
  completedTaskIds: string[]
): {
  totalTasks: number;
  weightPerTask: number;
  completedCount: number;
  validCompletedIds: string[];
  earnedStars: number;
  completionPct: number;
} {
  const validSet = new Set(team.tasks.map((t) => t.id));
  const validCompletedIds = Array.from(
    new Set(completedTaskIds.filter((id) => validSet.has(id)))
  );
  const totalTasks = team.tasks.length;
  const completedCount = validCompletedIds.length;
  const weightPerTask = computeTaskWeight(ceiling, totalTasks);
  const earnedStars = computeEarnedForCompletedCount(ceiling, totalTasks, completedCount);
  const completionPct =
    totalTasks > 0 ? Math.round((completedCount / totalTasks) * 100) : 0;

  return {
    totalTasks,
    weightPerTask,
    completedCount,
    validCompletedIds,
    earnedStars,
    completionPct,
  };
}

export function buildDefaultDutyTeams(
  members: Member[],
  now: Date = new Date()
): DutyTeam[] {
  const kids = members.filter((m) => m.role === 'kid');
  const g1Ids = kids.filter((k) => k.group === 1).map((k) => k.id);
  const g23Ids = kids.filter((k) => k.group !== 1).map((k) => k.id);
  const iso = now.toISOString();

  return [
    {
      id: 'team_younger_care',
      name: 'ทีมดูแลบ้านโซนน้องเล็ก',
      emoji: '🧸',
      description: 'ภารกิจประจำวันของน้องกลุ่ม 1 — ครบทุกข้อรับเพดานดาวเต็มเท่ากันทุกทีม',
      memberIds: g1Ids,
      tasks: [
        { id: 't_y_bed', emoji: '🛏️', title: 'เก็บที่นอน & พับผ้าห่มเรียบร้อย' },
        { id: 't_y_toys', emoji: '🧸', title: 'เก็บของเล่น & รองเท้าเข้าชั้น' },
        { id: 't_y_table', emoji: '🍽️', title: 'ช่วยเช็ดโต๊ะหลังมื้ออาหาร' },
        { id: 't_y_bath', emoji: '🧼', title: 'ดูแลความสะอาดส่วนตัว & ชุดนักเรียน' },
      ],
      createdAt: iso,
      updatedAt: iso,
    },
    {
      id: 'team_older_house',
      name: 'ทีมงานบ้าน & โซนพี่โต',
      emoji: '🧹',
      description: 'ภารกิจดูแลบ้านและพื้นที่ส่วนกลางของพี่กลุ่ม 2-3',
      memberIds: g23Ids,
      tasks: [
        { id: 't_o_sweep', emoji: '🧹', title: 'กวาดและถูพื้นที่ส่วนกลาง' },
        { id: 't_o_trash', emoji: '🗑️', title: 'แยกขยะและเก็บถุงขยะประจำจุด' },
        { id: 't_o_kitchen', emoji: '🍳', title: 'ล้างจานและจัดระเบียบห้องครัว' },
        { id: 't_o_laundry', emoji: '🧺', title: 'ซัก-ตาก-พับผ้าให้เรียบร้อย' },
        { id: 't_o_lock', emoji: '🔒', title: 'ตรวจความเรียบร้อยไฟ-ประตูบ้านก่อนนอน' },
      ],
      createdAt: iso,
      updatedAt: iso,
    },
  ];
}

export function buildDutySnapshotId(
  roundKey: string,
  teamId: string,
  kidId: string
): string {
  return `snap_${roundKey}_${teamId}_${kidId}`;
}

export function buildLockedDutySnapshot(params: {
  team: DutyTeam;
  kidId: string;
  roundKey: string;
  ceiling: number;
  completedTaskIds: string[];
  recordedBy: string;
  now?: Date;
}): DutyRoundSnapshot {
  const { team, kidId, roundKey, ceiling, completedTaskIds, recordedBy } = params;
  const nowIso = (params.now ?? new Date()).toISOString();
  const preview = computeOpenRoundPreview(team, ceiling, completedTaskIds);
  return {
    id: buildDutySnapshotId(roundKey, team.id, kidId),
    roundKey,
    teamId: team.id,
    teamNameSnapshot: team.name,
    kidId,
    ceilingSnapshot: roundStarNum(ceiling),
    taskCountSnapshot: preview.totalTasks,
    weightPerTaskSnapshot: preview.weightPerTask,
    completedTaskIds: preview.validCompletedIds,
    starsAwardedSnapshot: preview.earnedStars,
    closed: true,
    closedAt: nowIso,
    updatedAt: nowIso,
    recordedBy,
  };
}

export function createManualMentorBonusTx(params: {
  amount: number;
  reason: string;
  mentorName: string;
  now?: Date;
}): StarTransaction {
  const cleanAmt = roundStarNum(Math.max(0.5, params.amount));
  const cleanReason = params.reason.trim() || 'ทำความดี / ช่วยเหลืองานพิเศษ';
  const cleanMentor = params.mentorName.trim() || 'พี่เลี้ยง';
  const nowIso = (params.now ?? new Date()).toISOString();
  return {
    id: `tx_mentor_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: nowIso,
    reason: `🌟 ดาวพิเศษจากพี่เลี้ยง (${cleanMentor}): ${cleanReason}`,
    amount: cleanAmt,
    sourceCategory: 'mentor_bonus',
    roundDateKey: getDateKey(params.now ?? new Date()),
    mentorName: cleanMentor,
  };
}

export function isManualMentorBonusTx(tx: StarTransaction): boolean {
  if (tx.sourceCategory === 'mentor_bonus') return true;
  const r = tx.reason || '';
  return (
    tx.amount > 0 &&
    (r.includes('ดาวพิเศษจากพี่เลี้ยง') ||
      r.includes('Manual Mentor Bonus') ||
      r.includes('ให้ดาวพิเศษ') ||
      r.includes('พี่เลี้ยงให้ดาวพิเศษ'))
  );
}

export function isDutyTaskTx(tx: StarTransaction): boolean {
  if (tx.sourceCategory === 'duty_task') return true;
  const r = tx.reason || '';
  return tx.amount > 0 && (r.includes('ดาวหน้าที่หลัก') || r.includes('Auto-Weighted Duty'));
}

export interface KidStarSourceBreakdown {
  totalStars: number;
  dutyTaskStars: number;
  mentorBonusStars: number;
  routineAndOtherStars: number;
  spentStars: number;
  manualMentorBonuses: StarTransaction[];
}

export function computeKidStarBreakdown(
  kid: Member,
  dutyRoundSnapshots?: DutyRoundSnapshot[]
): KidStarSourceBreakdown {
  const history = Array.isArray(kid.starHistory) ? kid.starHistory : [];
  let dutyFromTx = 0;
  let mentorFromTx = 0;
  let spentFromTx = 0;
  const manualMentorBonuses: StarTransaction[] = [];

  for (const tx of history) {
    if (!tx || typeof tx.amount !== 'number') continue;
    if (tx.amount < 0) {
      spentFromTx += Math.abs(tx.amount);
      continue;
    }
    if (isManualMentorBonusTx(tx)) {
      mentorFromTx += tx.amount;
      manualMentorBonuses.push(tx);
    } else if (isDutyTaskTx(tx)) {
      dutyFromTx += tx.amount;
    }
  }

  // Also verify closed snapshots so even if starHistory was trimmed past 60 items,
  // locked duty snapshots never disappear from total dutyTaskStars unless already counted in tx
  const snapshots = (dutyRoundSnapshots ?? []).filter(
    (s) => s.kidId === kid.id && s.closed && s.starsAwardedSnapshot > 0
  );
  const snapshotTotal = snapshots.reduce((sum, s) => sum + s.starsAwardedSnapshot, 0);
  const dutyTaskStars = roundStarNum(Math.max(dutyFromTx, snapshotTotal));
  const mentorBonusStars = roundStarNum(mentorFromTx);
  const totalStars = roundStarNum(kid.stars ?? 0);
  const routineAndOtherStars = roundStarNum(
    Math.max(0, totalStars - dutyTaskStars - mentorBonusStars)
  );

  return {
    totalStars,
    dutyTaskStars,
    mentorBonusStars,
    routineAndOtherStars,
    spentStars: roundStarNum(spentFromTx),
    manualMentorBonuses: manualMentorBonuses.sort((a, b) =>
      (b.timestamp || '').localeCompare(a.timestamp || '')
    ),
  };
}
