import React, { useMemo, useState } from 'react';
import { AppSettings, KidGroup, Language, Member, ModalAlertPayload } from '../types/barnhem';
import {
  ensureCurrentWeekAllowance,
  formatKidAwayWeekdays,
  getKidAwaySummary,
  isKidAwayOnDate,
  JS_WEEKDAYS_ORDERED,
  normalizeAwayWeekdays,
} from '../utils/piggyBank';
import { getDateKey } from '../utils/timeRules';

interface KidAwaySchedulePanelProps {
  kids: Member[];
  settings: AppSettings;
  now: Date;
  lang: Language;
  onUpdateKid: (kidId: string, updater: (prev: Member) => Member, eventLabel: string) => void;
  onShowAlert?: (payload: ModalAlertPayload) => void;
  collapsibleToggle?: React.ReactNode;
  collapsed?: boolean;
}

const QUICK_REASONS_TH = [
  'กลับบ้านประจำสัปดาห์',
  'เรียนพิเศษข้างนอก',
  'อยู่บ้านญาติ / พักผ่อน',
  'ไปค่าย / กิจกรรมนอกบ้าน',
];

const QUICK_REASONS_EN = [
  'Weekly Home Leave',
  'External Tutoring',
  'Family Visit',
  'Camp / Outside Activity',
];

export const KidAwaySchedulePanel: React.FC<KidAwaySchedulePanelProps> = ({
  kids,
  settings,
  now,
  lang,
  onUpdateKid,
  onShowAlert,
  collapsibleToggle,
  collapsed = false,
}) => {
  const [search, setSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState<0 | KidGroup | 'away_only'>(0);
  const [reasonDrafts, setReasonDrafts] = useState<Record<string, string>>({});
  const [dateDrafts, setDateDrafts] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<string | null>(null);

  const todayKey = getDateKey(now);

  const kidsAwayToday = useMemo(
    () => kids.filter((k) => isKidAwayOnDate(k, todayKey)),
    [kids, todayKey]
  );

  const kidsWithAwayConfig = useMemo(
    () =>
      kids.filter((k) => {
        const hasWeekdays = normalizeAwayWeekdays(k.allowance?.awayWeekdays).length > 0;
        const until = k.allowance?.awayUntilDateKey;
        const hasActiveDate = typeof until === 'string' && until.length > 0 && todayKey <= until;
        return hasWeekdays || hasActiveDate;
      }),
    [kids, todayKey]
  );

  const filteredKids = useMemo(() => {
    const q = search.trim().toLowerCase();
    return kids.filter((k) => {
      if (groupFilter === 'away_only') {
        const hasWeekdays = normalizeAwayWeekdays(k.allowance?.awayWeekdays).length > 0;
        const until = k.allowance?.awayUntilDateKey;
        const hasActiveDate = typeof until === 'string' && until.length > 0 && todayKey <= until;
        if (!hasWeekdays && !hasActiveDate) return false;
      } else if (groupFilter !== 0 && k.group !== groupFilter) {
        return false;
      }
      if (!q) return true;
      return (
        k.nickname.toLowerCase().includes(q) ||
        k.fullName.toLowerCase().includes(q) ||
        k.id.toLowerCase().includes(q) ||
        (k.allowance?.awayReason ?? '').toLowerCase().includes(q)
      );
    });
  }, [kids, groupFilter, search, todayKey]);

  const toggleKidWeekday = (kid: Member, weekday: number) => {
    const current = normalizeAwayWeekdays(kid.allowance?.awayWeekdays);
    const exists = current.includes(weekday);
    const nextDays = normalizeAwayWeekdays(
      exists ? current.filter((d) => d !== weekday) : [...current, weekday]
    );
    const weeklyText = formatKidAwayWeekdays(nextDays, lang);

    onUpdateKid(
      kid.id,
      (prev) => {
        const { allowance } = ensureCurrentWeekAllowance(prev, now, settings);
        return {
          ...prev,
          allowance: {
            ...allowance,
            awayWeekdays: nextDays,
          },
        };
      },
      nextDays.length > 0
        ? `Set Weekly Away (${kid.nickname}: ${formatKidAwayWeekdays(nextDays, 'th')})`
        : `Clear Weekly Away (${kid.nickname})`
    );

    setFeedback(
      nextDays.length > 0
        ? lang === 'th'
          ? `🏡 ตั้งค่าให้น้อง${kid.nickname} ไม่อยู่มูลนิธิ ${weeklyText} เรียบร้อยค่ะ`
          : `🏡 Set ${kid.nickname} away ${weeklyText}.`
        : lang === 'th'
        ? `🏠 ยกเลิกวันไม่อยู่มูลนิธิประจำสัปดาห์ของน้อง${kid.nickname} แล้วค่ะ`
        : `🏠 Cleared recurring weekly away days for ${kid.nickname}.`
    );
  };

  const saveKidAwayReason = (kid: Member, reasonValue: string) => {
    const clean = reasonValue.trim().slice(0, 120);
    onUpdateKid(
      kid.id,
      (prev) => {
        const { allowance } = ensureCurrentWeekAllowance(prev, now, settings);
        return {
          ...prev,
          allowance: {
            ...allowance,
            awayReason: clean,
          },
        };
      },
      `Update Away Reason (${kid.nickname})`
    );
    setReasonDrafts((prev) => {
      const next = { ...prev };
      delete next[kid.id];
      return next;
    });
    setFeedback(
      lang === 'th'
        ? `📝 บันทึกเหตุผลการไม่อยู่ของน้อง${kid.nickname} แล้วค่ะ`
        : `📝 Saved away reason for ${kid.nickname}.`
    );
  };

  const setKidAwayUntilDate = (kid: Member, untilDateKey: string | null, reasonOverride?: string) => {
    const cleanDate = untilDateKey && untilDateKey.trim() ? untilDateKey.trim() : null;
    onUpdateKid(
      kid.id,
      (prev) => {
        const { allowance } = ensureCurrentWeekAllowance(prev, now, settings);
        return {
          ...prev,
          allowance: {
            ...allowance,
            awayUntilDateKey: cleanDate,
            ...(reasonOverride !== undefined ? { awayReason: reasonOverride } : {}),
          },
        };
      },
      cleanDate
        ? `Set Away Date (${kid.nickname} until ${cleanDate})`
        : `Clear Away Date (${kid.nickname})`
    );
    setDateDrafts((prev) => {
      const next = { ...prev };
      delete next[kid.id];
      return next;
    });
    setFeedback(
      cleanDate
        ? lang === 'th'
          ? `📅 ตั้งค่าให้น้อง${kid.nickname} ลาพักถึงวันที่ ${cleanDate} แล้วค่ะ`
          : `📅 Set ${kid.nickname} away until ${cleanDate}.`
        : lang === 'th'
        ? `📅 ล้างวันที่ลาชั่วคราวของน้อง${kid.nickname} แล้วค่ะ`
        : `📅 Cleared temporary away date for ${kid.nickname}.`
    );
  };

  const clearAllKidAway = (kid: Member) => {
    onUpdateKid(
      kid.id,
      (prev) => {
        const { allowance } = ensureCurrentWeekAllowance(prev, now, settings);
        return {
          ...prev,
          allowance: {
            ...allowance,
            awayUntilDateKey: null,
            awayWeekdays: [],
            awayReason: '',
          },
        };
      },
      `Clear All Away (${kid.nickname})`
    );
    setReasonDrafts((prev) => {
      const next = { ...prev };
      delete next[kid.id];
      return next;
    });
    setDateDrafts((prev) => {
      const next = { ...prev };
      delete next[kid.id];
      return next;
    });
    setFeedback(
      lang === 'th'
        ? `🏠 รีเซ็ตสถานะไม่อยู่มูลนิธิทั้งหมดของน้อง${kid.nickname} เป็นอยู่บ้านปกติแล้วค่ะ`
        : `🏠 Reset all away schedules for ${kid.nickname}.`
    );
    onShowAlert?.({
      icon: '🏠',
      title: lang === 'th' ? 'กลับมาอยู่บ้านตามปกติแล้ว' : 'Away Schedule Cleared',
      message:
        lang === 'th'
          ? `ยกเลิกวันไม่อยู่มูลนิธิทั้งหมดของน้อง${kid.nickname} แล้วค่ะ`
          : `Cleared all away settings for ${kid.nickname}.`,
      tone: 'mint',
    });
  };

  return (
    <section className="no-print rounded-[28px] border-2 border-[#C8B7EB] bg-gradient-to-br from-[#FBF8FF] to-[#FFFDF9] p-5 pastel-shadow space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base sm:text-lg font-extrabold text-[#3E2B63]">
              🏡{' '}
              {lang === 'th'
                ? 'ตั้งค่าเด็กไม่อยู่มูลนิธิ (ประจำทุกสัปดาห์ & ลาชั่วคราว)'
                : 'Kids Away From Foundation Schedule (Weekly & Date Leave)'}
            </h3>
            <span className="rounded-full border border-[#C8B7EB] bg-[#EFE8FC] px-2.5 py-0.5 text-xs font-extrabold text-[#3E2B63] tabular-nums">
              {lang === 'th'
                ? `วันนี้ไม่อยู่ ${kidsAwayToday.length} คน`
                : `${kidsAwayToday.length} Away Today`}
            </span>
            {kidsWithAwayConfig.length > 0 && (
              <span className="rounded-full border border-[#8FD4C6] bg-[#E8FAF6] px-2.5 py-0.5 text-xs font-extrabold text-[#114A42] tabular-nums">
                {lang === 'th'
                  ? `ตั้งตารางไว้ ${kidsWithAwayConfig.length} คน`
                  : `${kidsWithAwayConfig.length} Configured`}
              </span>
            )}
          </div>
          <p className="text-xs text-[#5B4782] mt-1">
            {lang === 'th'
              ? 'กำหนดวันประจำสัปดาห์ที่น้องไม่อยู่ (เช่น กวางไม่อยู่ทุกวันอาทิตย์ · เสือไม่อยู่ทุกวันเสาร์) หรือระบุวันที่ลาชั่วคราว — วันที่ไม่อยู่ระบบจะงดหักค่าไปโรงเรียนและงดแจ้งเตือน/หักสายให้อัตโนมัติค่ะ'
              : 'Configure recurring weekly off-days (e.g., Sunday or Saturday) or temporary leave dates. Daily allowance deductions and late penalties are automatically waived when away.'}
          </p>
        </div>
        {collapsibleToggle}
      </div>

      {!collapsed && (
        <>
          {/* Live Overview Chips */}
          {kidsWithAwayConfig.length > 0 && (
            <div className="rounded-2xl border border-[#DFD2F6] bg-white px-4 py-3 space-y-2">
              <div className="text-xs font-extrabold text-[#3E2B63]">
                📋{' '}
                {lang === 'th'
                  ? `สรุปรายชื่อน้องที่ตั้งค่าไม่อยู่มูลนิธิไว้ (${kidsWithAwayConfig.length} คน):`
                  : `Configured Away Summary (${kidsWithAwayConfig.length}):`}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {kidsWithAwayConfig.map((kid) => {
                  const awayNow = isKidAwayOnDate(kid, todayKey);
                  const summary = getKidAwaySummary(kid, todayKey, lang);
                  return (
                    <span
                      key={kid.id}
                      className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 text-xs font-bold ${
                        awayNow
                          ? 'border-[#B69AE8] bg-[#EFE8FC] text-[#3E2B63]'
                          : 'border-[#E2D6F6] bg-[#FAF7FF] text-[#5B4782]'
                      }`}
                    >
                      <span>{kid.emoji}</span>
                      <span className="font-extrabold">{kid.nickname}:</span>
                      <span>{summary}</span>
                      {kid.allowance?.awayReason ? (
                        <span className="opacity-80">({kid.allowance.awayReason})</span>
                      ) : null}
                      {awayNow && (
                        <span className="rounded-md bg-[#3E2B63] px-1.5 py-0.2 text-[10px] font-extrabold text-white">
                          {lang === 'th' ? 'วันนี้' : 'Today'}
                        </span>
                      )}
                    </span>
                  );
                })}
              </div>
            </div>
          )}

          {feedback && (
            <div className="rounded-2xl border border-[#8FD4C6] bg-[#E8FAF6] px-4 py-2.5 text-xs font-extrabold text-[#114A42] flex items-center justify-between gap-2">
              <span>{feedback}</span>
              <button
                type="button"
                onClick={() => setFeedback(null)}
                className="text-[#114A42] hover:opacity-70 cursor-pointer font-bold"
              >
                ✕
              </button>
            </div>
          )}

          {/* Search & Group Filter */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                lang === 'th'
                  ? '🔍 ค้นหาชื่อน้อง หรือเหตุผล (เช่น กวาง, เสือ)...'
                  : '🔍 Search kid name or reason...'
              }
              className="w-full sm:w-64 rounded-xl border border-[#D4C5EE] bg-white px-3 py-2 text-xs font-semibold text-[#3D322C] focus:outline-none focus:ring-2 focus:ring-[#9E82D9]"
            />

            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: 0 as const, labelTh: `ทั้งหมด (${kids.length})`, labelEn: `All (${kids.length})` },
                { id: 1 as const, labelTh: 'กลุ่ม 1 ประถม', labelEn: 'G1' },
                { id: 2 as const, labelTh: 'กลุ่ม 2 มัธยม', labelEn: 'G2' },
                { id: 3 as const, labelTh: 'กลุ่ม 3 วิทยาลัย', labelEn: 'G3' },
                {
                  id: 'away_only' as const,
                  labelTh: `🏡 เฉพาะคนไม่อยู่ (${kidsWithAwayConfig.length})`,
                  labelEn: `🏡 Away Only (${kidsWithAwayConfig.length})`,
                },
              ].map((tab) => {
                const active = groupFilter === tab.id;
                return (
                  <button
                    key={String(tab.id)}
                    type="button"
                    onClick={() => setGroupFilter(tab.id)}
                    className={`rounded-xl border px-2.5 py-1.5 text-xs font-bold cursor-pointer transition-colors ${
                      active
                        ? 'border-[#3E2B63] bg-[#3E2B63] text-white'
                        : 'border-[#DFD2F6] bg-white text-[#5B4782] hover:bg-[#F5F0FF]'
                    }`}
                  >
                    {lang === 'th' ? tab.labelTh : tab.labelEn}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Per-Kid Away Schedule Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 max-h-[560px] overflow-y-auto pr-1">
            {filteredKids.map((kid) => {
              const awayWeekdays = normalizeAwayWeekdays(kid.allowance?.awayWeekdays);
              const awayUntil = kid.allowance?.awayUntilDateKey ?? '';
              const hasActiveDate = Boolean(awayUntil && todayKey <= awayUntil);
              const awayToday = isKidAwayOnDate(kid, todayKey);
              const hasAnyRule = awayWeekdays.length > 0 || hasActiveDate;
              const reasonVal = reasonDrafts[kid.id] ?? kid.allowance?.awayReason ?? '';
              const dateVal = dateDrafts[kid.id] ?? awayUntil;
              const weeklySummary = formatKidAwayWeekdays(awayWeekdays, lang);

              return (
                <div
                  key={kid.id}
                  className={`rounded-2xl border-2 p-3.5 space-y-2.5 transition-colors ${
                    awayToday
                      ? 'border-[#9F82D9] bg-[#F7F2FF]'
                      : hasAnyRule
                      ? 'border-[#D5C3F3] bg-white'
                      : 'border-[#EAE2D9] bg-white'
                  }`}
                >
                  {/* Kid Header */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-2xl leading-none shrink-0">{kid.emoji}</span>
                      <div className="min-w-0">
                        <div className="text-sm font-extrabold text-[#3D322C] truncate">
                          {kid.nickname}{' '}
                          <span className="text-[11px] font-semibold text-[#7B695F]">
                            ({lang === 'th' ? `กลุ่ม ${kid.group}` : `G${kid.group}`})
                          </span>
                        </div>
                        <div className="text-[11px] font-bold text-[#5B4782] truncate">
                          {hasAnyRule
                            ? getKidAwaySummary(kid, todayKey, lang)
                            : lang === 'th'
                            ? 'อยู่บ้านปกติทุกวัน'
                            : 'Present at foundation daily'}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {awayToday ? (
                        <span className="rounded-lg bg-[#3E2B63] px-2.5 py-1 text-[11px] font-extrabold text-white">
                          🏡 {lang === 'th' ? 'ไม่อยู่วันนี้' : 'Away Today'}
                        </span>
                      ) : hasAnyRule ? (
                        <span className="rounded-lg bg-[#EFE8FC] border border-[#C8B7EB] px-2.5 py-1 text-[11px] font-extrabold text-[#3E2B63]">
                          📅 {lang === 'th' ? 'มีวันหยุดประจำ' : 'Scheduled'}
                        </span>
                      ) : (
                        <span className="rounded-lg bg-[#F5F2EE] px-2.5 py-1 text-[11px] font-bold text-[#7B695F]">
                          🏠 {lang === 'th' ? 'อยู่ปกติ' : 'Present'}
                        </span>
                      )}
                      {hasAnyRule && (
                        <button
                          type="button"
                          onClick={() => clearAllKidAway(kid)}
                          title={lang === 'th' ? 'ล้างการตั้งค่าไม่อยู่ทั้งหมด' : 'Clear all'}
                          className="rounded-lg border border-[#F3B7C0] bg-[#FFF0F3] hover:bg-[#FADADD] px-2 py-1 text-[11px] font-bold text-[#8B1D36] cursor-pointer"
                        >
                          ↺ {lang === 'th' ? 'ล้าง' : 'Reset'}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* 7-Day Recurring Weekly Selector */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-[#5B4782]">
                      <span>
                        🗓️{' '}
                        {lang === 'th'
                          ? 'เลือกวันที่ไม่อยู่ประจำทุกสัปดาห์ (แตะเพื่อเปิด/ปิด):'
                          : 'Recurring Weekly Off-Days:'}
                      </span>
                      {weeklySummary && (
                        <span className="text-[#3E2B63] font-extrabold">{weeklySummary}</span>
                      )}
                    </div>
                    <div className="grid grid-cols-7 gap-1">
                      {JS_WEEKDAYS_ORDERED.map((w) => {
                        const active = awayWeekdays.includes(w.day);
                        return (
                          <button
                            key={w.day}
                            type="button"
                            onClick={() => toggleKidWeekday(kid, w.day)}
                            title={lang === 'th' ? `ไม่อยู่ทุก${w.fullTh}` : `Off every ${w.fullEn}`}
                            className={`min-h-[34px] rounded-xl border text-xs font-extrabold cursor-pointer transition-all ${
                              active
                                ? 'border-[#3E2B63] bg-[#3E2B63] text-white shadow-2xs scale-[1.02]'
                                : 'border-[#DFD2F6] bg-[#FAF7FF] hover:bg-[#EFE8FC] text-[#4C3975]'
                            }`}
                          >
                            {lang === 'th' ? w.shortTh : w.shortEn}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Reason + Optional Temporary Date */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 border-t border-[#F0EAE3]">
                    <div className="space-y-1">
                      <label className="block text-[10px] font-bold text-[#6E5C52]">
                        💬 {lang === 'th' ? 'หมายเหตุ/เหตุผล (ไม่บังคับ)' : 'Reason (optional)'}
                      </label>
                      <div className="flex items-center gap-1">
                        <input
                          type="text"
                          value={reasonVal}
                          onChange={(e) =>
                            setReasonDrafts((prev) => ({ ...prev, [kid.id]: e.target.value }))
                          }
                          placeholder={
                            lang === 'th' ? 'เช่น กลับบ้านทุกวันอาทิตย์' : 'e.g. Home every Sunday'
                          }
                          className="min-w-0 flex-1 rounded-lg border border-[#DED4E8] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#3D322C]"
                        />
                        <button
                          type="button"
                          onClick={() => saveKidAwayReason(kid, reasonVal)}
                          className="rounded-lg bg-[#5B4782] hover:bg-[#3E2B63] text-white px-2.5 py-1.5 text-[11px] font-bold cursor-pointer shrink-0"
                        >
                          {lang === 'th' ? 'บันทึก' : 'Save'}
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {(lang === 'th' ? QUICK_REASONS_TH : QUICK_REASONS_EN).map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => saveKidAwayReason(kid, preset)}
                            className="rounded-md border border-[#E6DCF5] bg-[#FAF7FF] hover:bg-[#EFE8FC] px-1.5 py-0.5 text-[10px] font-semibold text-[#5B4782] cursor-pointer"
                          >
                            +{preset}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="block text-[10px] font-bold text-[#6E5C52]">
                        📅 {lang === 'th' ? 'หรือลาชั่วคราวถึงวันที่' : 'Or Temporary Leave Until'}
                      </label>
                      <div className="flex items-center gap-1">
                        <input
                          type="date"
                          value={dateVal}
                          onChange={(e) => {
                            const nextDate = e.target.value;
                            setDateDrafts((prev) => ({ ...prev, [kid.id]: nextDate }));
                            setKidAwayUntilDate(kid, nextDate || null);
                          }}
                          className="min-w-0 flex-1 rounded-lg border border-[#DED4E8] bg-white px-2 py-1.5 text-xs font-bold text-[#3D322C] tabular-nums"
                        />
                        {hasActiveDate && (
                          <button
                            type="button"
                            onClick={() => setKidAwayUntilDate(kid, null)}
                            className="rounded-lg border border-[#F3B7C0] bg-[#FFF0F3] hover:bg-[#FADADD] px-2 py-1.5 text-[11px] font-bold text-[#8B1D36] cursor-pointer shrink-0"
                          >
                            ✕
                          </button>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1">
                        <button
                          type="button"
                          onClick={() => setKidAwayUntilDate(kid, todayKey)}
                          className="rounded-md border border-[#E6DCF5] bg-[#FAF7FF] hover:bg-[#EFE8FC] px-1.5 py-0.5 text-[10px] font-bold text-[#5B4782] cursor-pointer"
                        >
                          {lang === 'th' ? 'วันนี้' : 'Today'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const d = new Date(
                              now.getFullYear(),
                              now.getMonth(),
                              now.getDate() + 2
                            );
                            setKidAwayUntilDate(kid, getDateKey(d));
                          }}
                          className="rounded-md border border-[#E6DCF5] bg-[#FAF7FF] hover:bg-[#EFE8FC] px-1.5 py-0.5 text-[10px] font-bold text-[#5B4782] cursor-pointer"
                        >
                          {lang === 'th' ? '3 วัน' : '3 Days'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const d = new Date(
                              now.getFullYear(),
                              now.getMonth(),
                              now.getDate() + 6
                            );
                            setKidAwayUntilDate(kid, getDateKey(d));
                          }}
                          className="rounded-md border border-[#E6DCF5] bg-[#FAF7FF] hover:bg-[#EFE8FC] px-1.5 py-0.5 text-[10px] font-bold text-[#5B4782] cursor-pointer"
                        >
                          {lang === 'th' ? '7 วัน' : '7 Days'}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {filteredKids.length === 0 && (
            <div className="rounded-2xl border border-dashed border-[#DFD2F6] bg-white p-6 text-center text-xs font-bold text-[#6E5C52]">
              {lang === 'th'
                ? 'ไม่พบรายชื่อน้องในเงื่อนไขที่เลือกค่ะ'
                : 'No kids matched your filter.'}
            </div>
          )}
        </>
      )}
    </section>
  );
};
