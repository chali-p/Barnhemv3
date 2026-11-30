import React, { useMemo, useState } from 'react';
import {
  AppSettings,
  DutyRoundSnapshot,
  DutyTeam,
  Language,
  Member,
  ModalAlertPayload,
} from '../types/barnhem';
import {
  buildDefaultDutyTeams,
  buildDutySnapshotId,
  buildLockedDutySnapshot,
  computeOpenRoundPreview,
  computeTaskWeight,
  formatStarNum,
  getDutyRoundStarCeiling,
  isManualMentorBonusTx,
  isSnapshotLocked,
} from '../utils/dutyWeightedStars';
import { getDateKey } from '../utils/timeRules';

interface DutyWeightedStarsPanelProps {
  kids: Member[];
  settings: AppSettings;
  dutyTeams: DutyTeam[];
  dutyRoundSnapshots: DutyRoundSnapshot[];
  actorName: string;
  now: Date;
  lang: Language;
  canEditCeiling?: boolean;
  onUpdateCeiling: (ceiling: number) => void;
  onSaveTeams: (nextTeams: DutyTeam[]) => void;
  onSaveRoundDraft: (snapshot: DutyRoundSnapshot) => void;
  onCommitAndLockRound: (snapshot: DutyRoundSnapshot, kidId: string) => void;
  onGrantManualMentorBonus: (
    kidId: string,
    amount: number,
    reason: string,
    mentorName: string
  ) => void;
  onShowAlert: (payload: ModalAlertPayload) => void;
}

const BONUS_REASON_TEMPLATES = [
  'ช่วยเหลืองานบ้านส่วนรวมด้วยความตั้งใจ',
  'มีน้ำใจช่วยดูแลน้องๆ / เพื่อนร่วมบ้าน',
  'พูดจาไพเราะและเก็บของเรียบร้อยเป็นพิเศษ',
  'อาสาช่วยพี่เลี้ยงจัดเตรียมกิจกรรม',
];

export const DutyWeightedStarsPanel: React.FC<DutyWeightedStarsPanelProps> = ({
  kids,
  settings,
  dutyTeams,
  dutyRoundSnapshots,
  actorName,
  now,
  lang,
  canEditCeiling = true,
  onUpdateCeiling,
  onSaveTeams,
  onSaveRoundDraft,
  onCommitAndLockRound,
  onGrantManualMentorBonus,
  onShowAlert,
}) => {
  const todayKey = getDateKey(now);
  const ceiling = getDutyRoundStarCeiling(settings);

  const effectiveTeams = useMemo<DutyTeam[]>(() => {
    if (dutyTeams.length > 0) return dutyTeams;
    return buildDefaultDutyTeams(kids, now);
  }, [dutyTeams, kids, now]);

  const [activeTab, setActiveTab] = useState<'duty_teams' | 'mentor_bonus'>('duty_teams');
  const [selectedTeamId, setSelectedTeamId] = useState<string>(() => effectiveTeams[0]?.id ?? '');
  const [roundDateKey, setRoundDateKey] = useState<string>(todayKey);
  const [selectedKidId, setSelectedKidId] = useState<string>(() => kids[0]?.id ?? '');

  // Admin ceiling editor
  const [ceilingDraft, setCeilingDraft] = useState<number>(ceiling);

  // Team & Task management states
  const [showCreateTeam, setShowCreateTeam] = useState(false);
  const [newTeamName, setNewTeamName] = useState('');
  const [newTeamEmoji, setNewTeamEmoji] = useState('🌟');
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskEmoji, setNewTaskEmoji] = useState('✨');

  // Manual Mentor Bonus form state
  const [bonusKidId, setBonusKidId] = useState<string>(() => kids[0]?.id ?? '');
  const [bonusAmount, setBonusAmount] = useState<number>(2);
  const [bonusReason, setBonusReason] = useState<string>('');
  const [bonusFilterKidId, setBonusFilterKidId] = useState<string>('all');

  const selectedTeam =
    effectiveTeams.find((t) => t.id === selectedTeamId) ?? effectiveTeams[0] ?? null;

  const teamKids = useMemo(() => {
    if (!selectedTeam) return kids;
    const assigned = kids.filter((k) => selectedTeam.memberIds.includes(k.id));
    return assigned.length > 0 ? assigned : kids;
  }, [kids, selectedTeam]);

  const activeKid =
    teamKids.find((k) => k.id === selectedKidId) ?? teamKids[0] ?? kids[0] ?? null;

  const currentSnapshotId =
    selectedTeam && activeKid
      ? buildDutySnapshotId(roundDateKey, selectedTeam.id, activeKid.id)
      : '';

  const activeSnapshot = dutyRoundSnapshots.find((s) => s.id === currentSnapshotId) ?? null;
  const locked = isSnapshotLocked(activeSnapshot, todayKey);

  const openPreview = useMemo(() => {
    if (!selectedTeam) {
      return {
        totalTasks: 0,
        weightPerTask: 0,
        completedCount: 0,
        validCompletedIds: [] as string[],
        earnedStars: 0,
        completionPct: 0,
      };
    }
    return computeOpenRoundPreview(
      selectedTeam,
      ceiling,
      activeSnapshot?.completedTaskIds ?? []
    );
  }, [selectedTeam, ceiling, activeSnapshot?.completedTaskIds]);

  const ensurePersistedTeams = (): DutyTeam[] => {
    if (dutyTeams.length > 0) return dutyTeams;
    const starter = buildDefaultDutyTeams(kids, now);
    onSaveTeams(starter);
    return starter;
  };

  const handleCreateTeam = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newTeamName.trim();
    if (!cleanName) {
      onShowAlert({
        icon: '📝',
        title: lang === 'th' ? 'กรุณาใส่ชื่อทีมก่อนนะคะ' : 'Please enter team name',
        message: lang === 'th' ? 'ตั้งชื่อทีมภารกิจ เช่น ทีมห้องครัว' : 'Enter a duty team name.',
        tone: 'yellow',
      });
      return;
    }
    const base = ensurePersistedTeams();
    const created: DutyTeam = {
      id: `team_${Date.now()}`,
      name: cleanName,
      emoji: newTeamEmoji.trim() || '🌟',
      memberIds: [],
      tasks: [
        { id: `task_${Date.now()}_1`, emoji: '✨', title: 'ภารกิจที่ 1 (แก้ไขได้)' },
      ],
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };
    onSaveTeams([...base, created]);
    setSelectedTeamId(created.id);
    setNewTeamName('');
    setShowCreateTeam(false);
  };

  const handleAddTaskToSelectedTeam = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTeam) return;
    const title = newTaskTitle.trim();
    if (!title) return;
    const base = ensurePersistedTeams();
    const nextTeams = base.map((t) =>
      t.id === selectedTeam.id
        ? {
            ...t,
            tasks: [
              ...t.tasks,
              {
                id: `task_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                emoji: newTaskEmoji.trim() || '✨',
                title,
              },
            ],
            updatedAt: now.toISOString(),
          }
        : t
    );
    onSaveTeams(nextTeams);
    setNewTaskTitle('');
  };

  const handleRemoveTask = (taskId: string) => {
    if (!selectedTeam) return;
    const base = ensurePersistedTeams();
    const nextTeams = base.map((t) =>
      t.id === selectedTeam.id
        ? {
            ...t,
            tasks: t.tasks.filter((task) => task.id !== taskId),
            updatedAt: now.toISOString(),
          }
        : t
    );
    onSaveTeams(nextTeams);
  };

  const handleToggleTeamMember = (kidId: string) => {
    if (!selectedTeam) return;
    const base = ensurePersistedTeams();
    const nextTeams = base.map((t) => {
      if (t.id !== selectedTeam.id) return t;
      const exists = t.memberIds.includes(kidId);
      return {
        ...t,
        memberIds: exists ? t.memberIds.filter((id) => id !== kidId) : [...t.memberIds, kidId],
        updatedAt: now.toISOString(),
      };
    });
    onSaveTeams(nextTeams);
  };

  const handleToggleTaskCheck = (taskId: string) => {
    if (!selectedTeam || !activeKid || locked) return;
    const currentCompleted = activeSnapshot?.completedTaskIds ?? [];
    const nextCompleted = currentCompleted.includes(taskId)
      ? currentCompleted.filter((id) => id !== taskId)
      : [...currentCompleted, taskId];
    const preview = computeOpenRoundPreview(selectedTeam, ceiling, nextCompleted);
    onSaveRoundDraft({
      id: buildDutySnapshotId(roundDateKey, selectedTeam.id, activeKid.id),
      roundKey: roundDateKey,
      teamId: selectedTeam.id,
      teamNameSnapshot: selectedTeam.name,
      kidId: activeKid.id,
      ceilingSnapshot: ceiling,
      taskCountSnapshot: preview.totalTasks,
      weightPerTaskSnapshot: preview.weightPerTask,
      completedTaskIds: preview.validCompletedIds,
      starsAwardedSnapshot: preview.earnedStars,
      closed: false,
      updatedAt: now.toISOString(),
      recordedBy: actorName,
    });
  };

  const handleSaveAndLockSnapshot = () => {
    if (!selectedTeam || !activeKid) return;
    if (locked) return;
    const completedIds = activeSnapshot?.completedTaskIds ?? [];
    const snapshot = buildLockedDutySnapshot({
      team: selectedTeam,
      kidId: activeKid.id,
      roundKey: roundDateKey,
      ceiling,
      completedTaskIds: completedIds,
      recordedBy: actorName,
      now,
    });
    onCommitAndLockRound(snapshot, activeKid.id);
    onShowAlert({
      icon: '🔒⭐',
      title:
        lang === 'th'
          ? `บันทึก & ล็อคดาวหน้าที่หลักแล้ว (+${formatStarNum(snapshot.starsAwardedSnapshot)} ⭐)`
          : `Saved & Locked Duty Snapshot (+${formatStarNum(snapshot.starsAwardedSnapshot)} ⭐)`,
      message:
        lang === 'th'
          ? `น้อง${activeKid.nickname} (${snapshot.teamNameSnapshot}) ทำครบ ${snapshot.completedTaskIds.length}/${snapshot.taskCountSnapshot} ภารกิจ (เฉลี่ยข้อละ ${formatStarNum(snapshot.weightPerTaskSnapshot)} ดาว) → บันทึกรับ +${formatStarNum(snapshot.starsAwardedSnapshot)} ดาวเรียบร้อย\nยอดรอบนี้ถูกล็อคเป็น Snapshot แล้ว แม้ปรับจำนวนงานภายหลังดาวรอบนี้จะไม่หายค่ะ`
          : `${activeKid.nickname} completed ${snapshot.completedTaskIds.length}/${snapshot.taskCountSnapshot} tasks and earned +${formatStarNum(snapshot.starsAwardedSnapshot)} stars (Snapshot locked).`,
      tone: 'mint',
    });
  };

  const handleSubmitManualBonus = (e: React.FormEvent) => {
    e.preventDefault();
    const targetKid = kids.find((k) => k.id === bonusKidId) ?? kids[0];
    if (!targetKid) return;
    const cleanAmt = Math.max(1, Math.min(100, Math.round(bonusAmount * 100) / 100));
    const cleanReason = bonusReason.trim() || 'ทำความดี / ช่วยเหลืองานพิเศษ';
    onGrantManualMentorBonus(targetKid.id, cleanAmt, cleanReason, actorName);
    setBonusReason('');
    onShowAlert({
      icon: '🌟✨',
      title:
        lang === 'th'
          ? `ส่งดาวพิเศษจากพี่เลี้ยงให้น้อง${targetKid.nickname} แล้ว (+${formatStarNum(cleanAmt)} ⭐)`
          : `Sent +${formatStarNum(cleanAmt)} Manual Mentor Bonus to ${targetKid.nickname}`,
      message:
        lang === 'th'
          ? `บันทึกความดี: "${cleanReason}"\nดาวส่วนนี้บวกเพิ่มเข้าโปรไฟล์น้องโดยตรง ไม่หักหรือหารรวมกับเพดานหน้าที่หลัก ${formatStarNum(ceiling)} ดวงค่ะ`
          : `Reason: "${cleanReason}" — added directly to kid profile without affecting the ${formatStarNum(ceiling)}-star duty ceiling.`,
      tone: 'yellow',
    });
  };

  // All manual mentor bonus logs across kids (newest first)
  const mentorBonusLogs = useMemo(() => {
    const rows: {
      id: string;
      kidId: string;
      kidNickname: string;
      kidEmoji: string;
      timestamp: string;
      reason: string;
      amount: number;
      mentorName?: string;
    }[] = [];
    for (const kid of kids) {
      if (bonusFilterKidId !== 'all' && kid.id !== bonusFilterKidId) continue;
      for (const tx of kid.starHistory ?? []) {
        if (isManualMentorBonusTx(tx)) {
          rows.push({
            id: `${kid.id}_${tx.id}`,
            kidId: kid.id,
            kidNickname: kid.nickname,
            kidEmoji: kid.emoji,
            timestamp: tx.timestamp,
            reason: tx.reason,
            amount: tx.amount,
            mentorName: tx.mentorName,
          });
        }
      }
    }
    return rows.sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
  }, [kids, bonusFilterKidId]);

  const lockedSnapshots = useMemo(
    () =>
      [...dutyRoundSnapshots]
        .filter((s) => s.closed)
        .sort((a, b) => (b.closedAt ?? b.updatedAt).localeCompare(a.closedAt ?? a.updatedAt)),
    [dutyRoundSnapshots]
  );

  return (
    <section className="rounded-[28px] border-2 border-[#B9E8DF] bg-[#FFFDF9] p-4 sm:p-6 pastel-shadow space-y-4">
      {/* Header & Mode Tabs */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg sm:text-xl font-extrabold text-[#114A42]">
            ⚖️🌟{' '}
            {lang === 'th'
              ? 'ระบบดาวหน้าที่หลัก (หารเฉลี่ยทีม) & ดาวพิเศษจากพี่เลี้ยง'
              : 'Auto-Weighted Duty Stars & Manual Mentor Bonus'}
          </h3>
          <p className="text-xs text-[#54756F] mt-0.5">
            {lang === 'th'
              ? `เพดานดาวเต็มต่อรอบ ${formatStarNum(ceiling)} ดวงเท่ากันทุกทีม (ทำครบ 100% ได้ ${formatStarNum(ceiling)} ดวง) · รอบที่บันทึกแล้วจะถูกล็อคเป็น Snapshot ป้องกันดาวหาย`
              : `Equal ${formatStarNum(ceiling)}-star ceiling per team with immutable saved round snapshots + dedicated Manual Mentor Bonus.`}
          </p>
        </div>

        <div className="flex items-center gap-1.5 rounded-2xl bg-[#EEF8F5] border border-[#C3EAE1] p-1">
          <button
            type="button"
            onClick={() => setActiveTab('duty_teams')}
            className={`rounded-xl px-3.5 py-2 text-xs font-extrabold cursor-pointer transition-colors whitespace-nowrap ${
              activeTab === 'duty_teams'
                ? 'bg-[#114A42] text-white shadow-2xs'
                : 'text-[#114A42] hover:bg-white/80'
            }`}
          >
            ⚖️ {lang === 'th' ? 'ดาวหน้าที่หลัก (หารเฉลี่ยทีม)' : 'Auto-Weighted Teams'}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('mentor_bonus')}
            className={`rounded-xl px-3.5 py-2 text-xs font-extrabold cursor-pointer transition-colors whitespace-nowrap ${
              activeTab === 'mentor_bonus'
                ? 'bg-[#7A5411] text-white shadow-2xs'
                : 'text-[#7A5411] hover:bg-white/80'
            }`}
          >
            🌟 {lang === 'th' ? 'ให้ดาวพิเศษจากพี่เลี้ยง' : 'Manual Mentor Bonus'}
          </button>
        </div>
      </div>

      {activeTab === 'duty_teams' && (
        <div className="space-y-4">
          {/* Configurable Full-Round Star Ceiling Strip */}
          <div className="rounded-2xl border border-[#C5EAE2] bg-[#F2FBF9] p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="text-xs sm:text-sm font-extrabold text-[#114A42]">
                🎯{' '}
                {lang === 'th'
                  ? `เพดานดาวเต็มต่อรอบของทุกทีม: ${formatStarNum(ceiling)} ดวง`
                  : `Full-Round Team Ceiling: ${formatStarNum(ceiling)} Stars`}
              </div>
              <div className="text-[11px] text-[#3B6B63]">
                {lang === 'th'
                  ? 'สูตร: น้ำหนักต่อ 1 ภารกิจ = เพดานดาวเต็ม ÷ จำนวนภารกิจทั้งหมดของทีม (ทำครบ 100% ได้เพดานเต็มเท่ากันทุกทีม)'
                  : 'Formula: Task Weight = Full-Round Ceiling ÷ Total Team Tasks (100% completion earns equal ceiling).'}
              </div>
            </div>

            {canEditCeiling && (
              <div className="flex flex-wrap items-center gap-1.5">
                {[5, 10, 15, 20].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      setCeilingDraft(preset);
                      onUpdateCeiling(preset);
                    }}
                    className={`rounded-xl border px-2.5 py-1.5 text-xs font-extrabold tabular-nums cursor-pointer ${
                      ceiling === preset
                        ? 'border-[#114A42] bg-[#114A42] text-white'
                        : 'border-[#9FD8CE] bg-white text-[#114A42] hover:bg-[#E1F7F2]'
                    }`}
                  >
                    {preset} ⭐
                  </button>
                ))}
                <input
                  type="number"
                  min={1}
                  max={100}
                  step={1}
                  value={ceilingDraft}
                  onChange={(e) => setCeilingDraft(Math.max(1, Math.min(100, Number(e.target.value) || 10)))}
                  aria-label="เพดานดาวเต็มต่อรอบ"
                  className="w-16 rounded-xl border border-[#9FD8CE] bg-white px-2 py-1.5 text-center text-xs font-extrabold tabular-nums text-[#114A42]"
                />
                <button
                  type="button"
                  onClick={() => {
                    const clean = Math.max(1, Math.min(100, Math.round(ceilingDraft)));
                    setCeilingDraft(clean);
                    onUpdateCeiling(clean);
                    onShowAlert({
                      icon: '🎯⭐',
                      title:
                        lang === 'th'
                          ? `อัปเดตเพดานดาวเต็มต่อรอบเป็น ${clean} ดวงแล้ว`
                          : `Updated Full-Round Ceiling to ${clean} Stars`,
                      message:
                        lang === 'th'
                          ? 'ระบบอัปเดตน้ำหนักดาวต่อข้อสำหรับรอบที่ยังไม่ล็อคให้ทุกทีมทันที โดยยอดรอบเก่าที่บันทึก Snapshot แล้วไม่เปลี่ยนแปลงค่ะ'
                          : 'Open round weights updated; locked historical snapshots remain preserved.',
                      tone: 'mint',
                    });
                  }}
                  className="rounded-xl bg-[#114A42] hover:bg-[#0D3A34] text-white px-3 py-1.5 text-xs font-bold cursor-pointer"
                >
                  💾 {lang === 'th' ? 'ตั้งเพดาน' : 'Set'}
                </button>
              </div>
            )}
          </div>

          {/* Team Tabs + Add Team */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {effectiveTeams.map((team) => {
                const isSel = selectedTeam?.id === team.id;
                const w = computeTaskWeight(ceiling, team.tasks.length);
                return (
                  <button
                    key={team.id}
                    type="button"
                    onClick={() => setSelectedTeamId(team.id)}
                    className={`rounded-2xl border-2 px-3.5 py-2 text-left cursor-pointer transition-all ${
                      isSel
                        ? 'border-[#114A42] bg-[#114A42] text-white shadow-xs'
                        : 'border-[#DCEAE6] bg-white hover:bg-[#F3FCFA] text-[#3D322C]'
                    }`}
                  >
                    <div className="text-xs sm:text-sm font-extrabold flex items-center gap-1.5">
                      <span>{team.emoji}</span>
                      <span>{team.name}</span>
                    </div>
                    <div
                      className={`text-[11px] font-bold tabular-nums mt-0.5 ${
                        isSel ? 'text-[#B9F2E8]' : 'text-[#21665B]'
                      }`}
                    >
                      มีทั้งหมด {team.tasks.length} ภารกิจ (เฉลี่ยข้อละ {formatStarNum(w)} ดาว)
                    </div>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setShowCreateTeam((v) => !v)}
              className="rounded-xl border border-[#8FD4C6] bg-[#E8FAF6] hover:bg-[#D5F4EE] text-[#114A42] px-3 py-2 text-xs font-extrabold cursor-pointer"
            >
              {showCreateTeam
                ? '✕ ปิด'
                : lang === 'th'
                ? '➕ เพิ่มทีมภารกิจใหม่'
                : '➕ New Team'}
            </button>
          </div>

          {showCreateTeam && (
            <form
              onSubmit={handleCreateTeam}
              className="rounded-2xl border border-[#8FD4C6] bg-white p-3.5 flex flex-wrap items-center gap-2"
            >
              <input
                type="text"
                maxLength={4}
                value={newTeamEmoji}
                onChange={(e) => setNewTeamEmoji(e.target.value)}
                placeholder="🌟"
                className="w-12 rounded-xl border border-[#D4E7E2] px-2 py-2 text-center text-sm"
              />
              <input
                type="text"
                value={newTeamName}
                onChange={(e) => setNewTeamName(e.target.value)}
                placeholder={lang === 'th' ? 'ชื่อทีมใหม่ เช่น ทีมสวนเกษตร / ทีมครัว' : 'New team name'}
                className="flex-1 min-w-[200px] rounded-xl border border-[#D4E7E2] px-3 py-2 text-xs font-bold"
              />
              <button
                type="submit"
                className="rounded-xl bg-[#114A42] text-white px-4 py-2 text-xs font-extrabold cursor-pointer"
              >
                ✓ สร้างทีม
              </button>
            </form>
          )}

          {selectedTeam && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Left: Dynamic Task & Member Management */}
              <div className="lg:col-span-5 rounded-2xl border border-[#DCEAE6] bg-white p-4 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-extrabold text-[#3D322C]">
                      {selectedTeam.emoji} {selectedTeam.name}
                    </div>
                    <div className="inline-flex items-center gap-1.5 rounded-xl bg-[#E8FAF6] border border-[#9FE2D6] px-2.5 py-1 text-xs font-extrabold text-[#114A42] tabular-nums mt-1">
                      <span>⚖️</span>
                      <span>
                        มีทั้งหมด {selectedTeam.tasks.length} ภารกิจ (เฉลี่ยข้อละ{' '}
                        {formatStarNum(computeTaskWeight(ceiling, selectedTeam.tasks.length))} ดาว)
                      </span>
                    </div>
                  </div>
                </div>

                {/* Task List with Dynamic Add/Remove */}
                <div className="space-y-1.5">
                  <div className="text-xs font-bold text-[#5E4E45]">
                    📋 {lang === 'th' ? 'รายการภารกิจของทีม (เพิ่ม/ลดได้ทันที)' : 'Team Tasks (Dynamic Divisor)'}
                  </div>
                  {selectedTeam.tasks.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[#D8CEBE] p-3 text-xs text-[#7B695F] text-center">
                      ยังไม่มีภารกิจในทีมนี้ กรุณาเพิ่มด้านล่างค่ะ
                    </div>
                  ) : (
                    <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                      {selectedTeam.tasks.map((task, idx) => (
                        <div
                          key={task.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-[#EBE3D8] bg-[#FFFDF9] px-3 py-2 text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-bold text-[#7B695F] tabular-nums">{idx + 1}.</span>
                            <span>{task.emoji || '✨'}</span>
                            <span className="font-bold text-[#3D322C] truncate">{task.title}</span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-[11px] font-extrabold text-[#114A42] tabular-nums bg-[#E8FAF6] px-2 py-0.5 rounded-lg">
                              +{formatStarNum(computeTaskWeight(ceiling, selectedTeam.tasks.length))} ⭐
                            </span>
                            <button
                              type="button"
                              onClick={() => handleRemoveTask(task.id)}
                              title="ลบภารกิจนี้"
                              className="rounded-lg bg-[#FFE8EC] hover:bg-[#F9CED6] px-2 py-1 text-[11px] font-bold text-[#8B1D36] cursor-pointer"
                            >
                              ลบ
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <form onSubmit={handleAddTaskToSelectedTeam} className="flex items-center gap-1.5 pt-1">
                    <input
                      type="text"
                      maxLength={4}
                      value={newTaskEmoji}
                      onChange={(e) => setNewTaskEmoji(e.target.value)}
                      className="w-10 rounded-xl border border-[#D4E7E2] px-1.5 py-1.5 text-center text-xs"
                    />
                    <input
                      type="text"
                      value={newTaskTitle}
                      onChange={(e) => setNewTaskTitle(e.target.value)}
                      placeholder={lang === 'th' ? 'เพิ่มภารกิจใหม่เข้าทีม...' : 'Add task...'}
                      className="flex-1 min-w-0 rounded-xl border border-[#D4E7E2] px-3 py-1.5 text-xs"
                    />
                    <button
                      type="submit"
                      className="rounded-xl bg-[#114A42] hover:bg-[#0D3A34] text-white px-3 py-1.5 text-xs font-bold cursor-pointer shrink-0"
                    >
                      + เพิ่ม
                    </button>
                  </form>
                </div>

                {/* Team Member Assignment */}
                <div className="space-y-1.5 pt-1 border-t border-[#EFE7DC]">
                  <div className="text-xs font-bold text-[#5E4E45]">
                    👧👦 {lang === 'th' ? `สมาชิกในทีม (${teamKids.length} คน)` : 'Team Members'}
                  </div>
                  <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
                    {kids.map((kid) => {
                      const inTeam = selectedTeam.memberIds.includes(kid.id);
                      return (
                        <button
                          key={kid.id}
                          type="button"
                          onClick={() => handleToggleTeamMember(kid.id)}
                          className={`rounded-xl border px-2.5 py-1 text-[11px] font-bold cursor-pointer transition-colors ${
                            inTeam
                              ? 'border-[#64CBB9] bg-[#D4F5EE] text-[#0F423A]'
                              : 'border-[#E8DDD3] bg-[#FAF6F0] text-[#7B695F] hover:bg-white'
                          }`}
                        >
                          {inTeam ? '✓ ' : ''}
                          {kid.emoji} {kid.nickname}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Right: Per-Kid Round Checklist & Snapshot Commit */}
              <div className="lg:col-span-7 rounded-2xl border border-[#DCEAE6] bg-white p-4 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-extrabold text-[#3D322C]">
                      ✅ {lang === 'th' ? 'เช็คภารกิจรายรอบ & บันทึก Snapshot' : 'Round Checklist & Snapshot'}
                    </div>
                    <div className="text-[11px] text-[#6E5C52]">
                      {lang === 'th'
                        ? 'ติ๊กข้อที่น้องทำสำเร็จ แล้วกดบันทึก & ล็อคดาว (Snapshot) เมื่อจบรอบ'
                        : 'Check completed tasks and save & lock the immutable round snapshot.'}
                    </div>
                  </div>
                  <input
                    type="date"
                    value={roundDateKey}
                    onChange={(e) => setRoundDateKey(e.target.value || todayKey)}
                    className="rounded-xl border border-[#D4E7E2] bg-[#FFFDF9] px-2.5 py-1.5 text-xs font-bold text-[#114A42] tabular-nums"
                  />
                </div>

                {/* Kid Selector Strip */}
                <div className="flex flex-wrap gap-1.5">
                  {teamKids.map((kid) => {
                    const snap = dutyRoundSnapshots.find(
                      (s) => s.id === buildDutySnapshotId(roundDateKey, selectedTeam.id, kid.id)
                    );
                    const isKidSel = activeKid?.id === kid.id;
                    const isKidLocked = isSnapshotLocked(snap, todayKey);
                    return (
                      <button
                        key={kid.id}
                        type="button"
                        onClick={() => setSelectedKidId(kid.id)}
                        className={`rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer transition-all ${
                          isKidSel
                            ? 'border-[#114A42] bg-[#114A42] text-white'
                            : isKidLocked
                            ? 'border-[#8AD1BA] bg-[#E8FAF3] text-[#14533D]'
                            : 'border-[#EBD8C3] bg-[#FFFDF9] text-[#3D322C] hover:bg-[#F3FCFA]'
                        }`}
                      >
                        {isKidLocked ? '🔒 ' : ''}
                        {kid.emoji} {kid.nickname}
                        {snap?.closed ? ` (+${formatStarNum(snap.starsAwardedSnapshot)}⭐)` : ''}
                      </button>
                    );
                  })}
                </div>

                {activeKid && (
                  <div className="space-y-3">
                    {/* Status / Live Math Banner */}
                    {locked && activeSnapshot ? (
                      <div className="rounded-2xl border-2 border-[#8AD1BA] bg-[#E8FAF3] p-3.5 space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs sm:text-sm font-extrabold text-[#14533D]">
                            🔒 รอบวันที่ {activeSnapshot.roundKey} ของน้อง{activeKid.nickname} ถูกล็อคเป็น Snapshot แล้ว
                          </span>
                          <span className="rounded-xl bg-white border border-[#8AD1BA] px-2.5 py-1 text-xs font-extrabold text-[#14533D] tabular-nums">
                            +{formatStarNum(activeSnapshot.starsAwardedSnapshot)} ⭐ (บันทึกแล้ว)
                          </span>
                        </div>
                        <div className="text-[11px] text-[#285E4B] tabular-nums">
                          ค่าที่ล็อคไว้: {activeSnapshot.completedTaskIds.length}/
                          {activeSnapshot.taskCountSnapshot} ภารกิจ · เพดาน{' '}
                          {formatStarNum(activeSnapshot.ceilingSnapshot)} ดาว (เฉลี่ยข้อละ{' '}
                          {formatStarNum(activeSnapshot.weightPerTaskSnapshot)} ดาว) · บันทึกโดย{' '}
                          {activeSnapshot.recordedBy}
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-2xl border border-[#F2DA84] bg-[#FFFBEB] p-3 flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs text-[#5A4208]">
                          <span className="font-extrabold">
                            {activeKid.emoji} น้อง{activeKid.nickname}
                          </span>{' '}
                          · รอบ {roundDateKey} · สำเร็จ{' '}
                          <span className="font-extrabold tabular-nums">
                            {openPreview.completedCount}/{openPreview.totalTasks}
                          </span>{' '}
                          ข้อ ({openPreview.completionPct}%)
                        </div>
                        <div className="text-sm font-extrabold text-[#7A5411] tabular-nums">
                          คำนวณได้: +{formatStarNum(openPreview.earnedStars)} / {formatStarNum(ceiling)} ⭐
                        </div>
                      </div>
                    )}

                    {/* Task Checklist */}
                    <div className="space-y-1.5">
                      {selectedTeam.tasks.map((task) => {
                        const checkedIds = locked
                          ? activeSnapshot?.completedTaskIds ?? []
                          : openPreview.validCompletedIds;
                        const isDone = checkedIds.includes(task.id);
                        const displayWeight = locked
                          ? activeSnapshot?.weightPerTaskSnapshot ?? 0
                          : openPreview.weightPerTask;
                        return (
                          <button
                            key={task.id}
                            type="button"
                            disabled={locked}
                            onClick={() => handleToggleTaskCheck(task.id)}
                            className={`w-full rounded-xl border px-3.5 py-2.5 text-left flex items-center justify-between gap-2 text-xs transition-colors ${
                              locked
                                ? isDone
                                  ? 'border-[#9FD8C5] bg-[#EFFAF5] text-[#14533D] cursor-default'
                                  : 'border-[#EAE2D7] bg-[#F8F6F3] text-[#8B7D72] cursor-default'
                                : isDone
                                ? 'border-[#64CBB9] bg-[#DCF7F2] text-[#0F423A] cursor-pointer'
                                : 'border-[#EBD8C3] bg-white hover:bg-[#FFF9ED] text-[#3D322C] cursor-pointer'
                            }`}
                          >
                            <span className="flex items-center gap-2 font-bold min-w-0">
                              <span className="text-base shrink-0">{isDone ? '✅' : '⬜'}</span>
                              <span>{task.emoji || '✨'}</span>
                              <span className="truncate">{task.title}</span>
                            </span>
                            <span className="font-extrabold tabular-nums shrink-0">
                              +{formatStarNum(displayWeight)} ⭐
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {!locked && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <span className="text-[11px] text-[#6E5C52]">
                          {openPreview.completedCount === openPreview.totalTasks && openPreview.totalTasks > 0
                            ? `✨ ครบ 100%! กดบันทึกเพื่อรับเต็มเพดาน ${formatStarNum(ceiling)} ⭐`
                            : '💡 เมื่อกดบันทึก ระบบจะบวกดาวเข้าโปรไฟล์น้องและล็อครอบนี้เป็น Snapshot'}
                        </span>
                        <button
                          type="button"
                          disabled={openPreview.earnedStars <= 0}
                          onClick={handleSaveAndLockSnapshot}
                          className="min-h-[42px] rounded-xl bg-[#114A42] hover:bg-[#0C3731] disabled:bg-[#CBD5D2] disabled:cursor-not-allowed text-white px-4 py-2 text-xs sm:text-sm font-extrabold cursor-pointer tabular-nums"
                        >
                          💾 บันทึก & ล็อคดาวรอบนี้ (+{formatStarNum(openPreview.earnedStars)} ⭐)
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Immutable Saved Snapshot History */}
                {lockedSnapshots.length > 0 && (
                  <div className="pt-3 border-t border-[#EFE7DC] space-y-2">
                    <div className="text-xs font-extrabold text-[#3D322C]">
                      🔒 {lang === 'th' ? `ประวัติ Snapshot ที่ล็อคแล้ว (${lockedSnapshots.length})` : `Locked Snapshots (${lockedSnapshots.length})`}
                    </div>
                    <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                      {lockedSnapshots.slice(0, 15).map((snap) => {
                        const k = kids.find((m) => m.id === snap.kidId);
                        return (
                          <div
                            key={snap.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DCEEE8] bg-[#F7FCFA] px-3 py-1.5 text-[11px]"
                          >
                            <div className="font-bold text-[#3D322C] truncate">
                              🔒 {snap.roundKey} · {k ? `${k.emoji} ${k.nickname}` : snap.kidId} ({snap.teamNameSnapshot})
                            </div>
                            <div className="font-extrabold text-[#114A42] tabular-nums shrink-0">
                              {snap.completedTaskIds.length}/{snap.taskCountSnapshot} ข้อ ×{' '}
                              {formatStarNum(snap.weightPerTaskSnapshot)} ⭐ = +
                              {formatStarNum(snap.starsAwardedSnapshot)} ⭐
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'mentor_bonus' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Manual Mentor Bonus Form */}
          <form
            onSubmit={handleSubmitManualBonus}
            className="lg:col-span-5 rounded-2xl border-2 border-[#F4DB73] bg-[#FFFBEB] p-4 space-y-3"
          >
            <div>
              <div className="text-sm font-extrabold text-[#5A4208]">
                🌟 {lang === 'th' ? 'ให้ดาวพิเศษจากพี่เลี้ยง (Manual Mentor Bonus)' : 'Grant Manual Mentor Bonus'}
              </div>
              <p className="text-[11px] text-[#7A5B14] mt-0.5">
                {lang === 'th'
                  ? 'แยกจากระบบหารเฉลี่ยหน้าที่หลัก ไม่นำมาคำนวณหรือตัดทอนเพดาน 10 ดวง — บวกตรงเข้าโปรไฟล์น้องทันทีค่ะ'
                  : 'Independent from team duty averages — adds directly to the kid star balance.'}
              </p>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-bold text-[#5A4208]">
                👧👦 {lang === 'th' ? 'เลือกน้องที่จะรับดาวพิเศษ' : 'Select Kid'}
              </label>
              <select
                value={bonusKidId}
                onChange={(e) => setBonusKidId(e.target.value)}
                className="w-full rounded-xl border border-[#E7C958] bg-white px-3 py-2 text-xs font-bold text-[#3D322C]"
              >
                {kids.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.emoji} น้อง{k.nickname} (กลุ่ม {k.group} · ปัจจุบัน {formatStarNum(k.stars)} ⭐)
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-[#5A4208]">
                ⭐ {lang === 'th' ? 'จำนวนดาวพิเศษที่มอบให้' : 'Bonus Star Amount'}
              </label>
              <div className="flex flex-wrap items-center gap-1.5">
                {[1, 2, 3, 5, 10].map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setBonusAmount(amt)}
                    className={`rounded-xl border px-3 py-1.5 text-xs font-extrabold tabular-nums cursor-pointer ${
                      bonusAmount === amt
                        ? 'border-[#7A5411] bg-[#7A5411] text-white'
                        : 'border-[#E7C958] bg-white text-[#5A4208] hover:bg-[#FFF3C4]'
                    }`}
                  >
                    +{amt} ⭐
                  </button>
                ))}
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={bonusAmount}
                  onChange={(e) => setBonusAmount(Math.max(1, Math.min(100, Number(e.target.value) || 1)))}
                  className="w-16 rounded-xl border border-[#E7C958] bg-white px-2 py-1.5 text-center text-xs font-extrabold tabular-nums"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-[#5A4208]">
                💬 {lang === 'th' ? 'บันทึกเหตุผล / ความดีที่ทำ' : 'Good Deed / Note'}
              </label>
              <input
                type="text"
                maxLength={120}
                value={bonusReason}
                onChange={(e) => setBonusReason(e.target.value)}
                placeholder={lang === 'th' ? 'เช่น ช่วยพับผ้าส่วนรวม / ดูแลน้องเล็กดีมาก' : 'Enter reason...'}
                className="w-full rounded-xl border border-[#E7C958] bg-white px-3 py-2 text-xs text-[#3D322C]"
              />
              <div className="flex flex-wrap gap-1">
                {BONUS_REASON_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl}
                    type="button"
                    onClick={() => setBonusReason(tpl)}
                    className="rounded-lg border border-[#F0D568] bg-white/90 hover:bg-[#FFF5BA] px-2 py-1 text-[10px] font-semibold text-[#5A4208] cursor-pointer"
                  >
                    + {tpl}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="submit"
              className="w-full min-h-[44px] rounded-2xl bg-[#7A5411] hover:bg-[#5E411D] text-white font-extrabold text-xs sm:text-sm cursor-pointer tabular-nums"
            >
              🌟 ส่งดาวพิเศษจากพี่เลี้ยง (+{formatStarNum(bonusAmount)} ⭐)
            </button>
          </form>

          {/* Manual Mentor Bonus History Log */}
          <div className="lg:col-span-7 rounded-2xl border border-[#EBD8C3] bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-sm font-extrabold text-[#3D322C]">
                  📜 {lang === 'th' ? `ประวัติการให้ดาวพิเศษจากพี่เลี้ยง (${mentorBonusLogs.length})` : `Manual Mentor Bonus Log (${mentorBonusLogs.length})`}
                </div>
                <div className="text-[11px] text-[#7B695F]">
                  {lang === 'th'
                    ? 'แสดงในหน้าโปรไฟล์ของน้องทุกคนเป็นหมวด "ดาวพิเศษจากพี่เลี้ยง"'
                    : 'Synced into each kid profile breakdown and bonus history log.'}
                </div>
              </div>
              <select
                value={bonusFilterKidId}
                onChange={(e) => setBonusFilterKidId(e.target.value)}
                className="rounded-xl border border-[#EBD8C3] bg-[#FFFDF9] px-2.5 py-1.5 text-xs font-bold text-[#3D322C]"
              >
                <option value="all">{lang === 'th' ? 'ดูน้องทุกคน' : 'All Kids'}</option>
                {kids.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.emoji} น้อง{k.nickname}
                  </option>
                ))}
              </select>
            </div>

            {mentorBonusLogs.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#EBD8C3] bg-[#FFFDF9] p-6 text-center text-xs text-[#7B695F]">
                {lang === 'th'
                  ? 'ยังไม่มีประวัติการให้ดาวพิเศษจากพี่เลี้ยง — สามารถมอบดาวพิเศษทางด้านซ้ายได้เลยค่ะ'
                  : 'No manual mentor bonus entries yet.'}
              </div>
            ) : (
              <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                {mentorBonusLogs.slice(0, 40).map((log) => (
                  <div
                    key={log.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-[#F2E5C4] bg-[#FFFDF5] px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-extrabold text-[#3D322C] truncate">
                        {log.kidEmoji} น้อง{log.kidNickname} — {log.reason}
                      </div>
                      <div className="text-[11px] text-[#7B695F] tabular-nums">
                        {new Date(log.timestamp).toLocaleString(lang === 'th' ? 'th-TH' : 'en-US')}
                      </div>
                    </div>
                    <span className="rounded-xl bg-[#FFF5BA] border border-[#E7C958] px-2.5 py-1 font-extrabold text-[#7A5411] tabular-nums shrink-0">
                      +{formatStarNum(log.amount)} ⭐
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
