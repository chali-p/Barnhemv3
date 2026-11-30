import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Language,
  Member,
  ModalAlertPayload,
  MysteryBoardCard,
  MysteryBoardEvent,
  MysteryBoardMode,
  MysteryBoardModeCItem,
  MysteryBoardPlayer,
} from '../types/barnhem';
import {
  addLatePlayerToBoard,
  buildModeACards,
  buildModeBCards,
  buildModeCCards,
  DEFAULT_MODE_B_CONSOLATION_POOL,
  DEFAULT_MODE_C_PRESETS,
  ensureNoSelfMatchForOpener,
  playMysteryFlipSound,
  playMysteryRevealSound,
} from '../utils/mysteryBoard';
import { formatPinAttemptsHint, formatPinLockoutMessage, usePinGuard } from '../utils/pinGuard';
import { getDateKey } from '../utils/timeRules';

interface MysteryBoardViewProps {
  orgName: string;
  members: Member[];
  mysteryBoards: MysteryBoardEvent[];
  creatorPins: string[];
  loggedInAdminName?: string | null;
  now: Date;
  lang: Language;
  onSaveBoard: (board: MysteryBoardEvent) => void;
  onDeleteBoard: (boardId: string) => void;
  onAwardModeCStars: (params: {
    boardId: string;
    cardId: string;
    kidId: string;
    stars: number;
    eventTitle: string;
    actorName: string;
  }) => void;
  onShowAlert: (payload: ModalAlertPayload) => void;
  onBackHome: () => void;
}

type MysteryTab = 'play' | 'create' | 'history';

interface ConfettiPiece {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  color: string;
  rotation: number;
  vRot: number;
  opacity: number;
}

const CONFETTI_COLORS = [
  '#F472B6',
  '#FBBF24',
  '#34D399',
  '#60A5FA',
  '#A78BFA',
  '#FB7185',
  '#FDE047',
];

const ConfettiCanvasOverlay: React.FC<{ triggerKey: number }> = ({ triggerKey }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (triggerKey <= 0) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = (canvas.width = window.innerWidth);
    const height = (canvas.height = window.innerHeight);

    const pieces: ConfettiPiece[] = Array.from({ length: 130 }, (_, idx) => {
      const fromLeft = idx % 2 === 0;
      const startX = fromLeft ? width * 0.25 : width * 0.75;
      const startY = height * 0.45;
      const angle = (fromLeft ? -Math.PI / 3 : (-2 * Math.PI) / 3) + (Math.random() - 0.5) * 1.1;
      const speed = 7 + Math.random() * 11;
      return {
        x: startX + (Math.random() - 0.5) * 80,
        y: startY + (Math.random() - 0.5) * 40,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 3,
        w: 8 + Math.random() * 8,
        h: 5 + Math.random() * 6,
        color: CONFETTI_COLORS[idx % CONFETTI_COLORS.length],
        rotation: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.25,
        opacity: 1,
      };
    });

    let rafId = 0;
    let frame = 0;
    const maxFrames = 170;

    const tick = () => {
      frame += 1;
      ctx.clearRect(0, 0, width, height);
      for (const p of pieces) {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.28; // gravity
        p.vx *= 0.99;
        p.rotation += p.vRot;
        if (frame > 110) {
          p.opacity = Math.max(0, 1 - (frame - 110) / 60);
        }
        ctx.save();
        ctx.globalAlpha = p.opacity;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }
      if (frame < maxFrames) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        ctx.clearRect(0, 0, width, height);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      ctx.clearRect(0, 0, width, height);
    };
  }, [triggerKey]);

  if (triggerKey <= 0) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[80]"
    />
  );
};

function formatThaiDateLabel(dateKey: string, lang: Language): string {
  if (!dateKey) return '—';
  const parsed = new Date(`${dateKey}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return dateKey;
  return parsed.toLocaleDateString(lang === 'th' ? 'th-TH' : 'en-US', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function getModeMeta(mode: MysteryBoardMode, lang: Language) {
  if (mode === 'A') {
    return {
      code: 'A',
      emoji: '🎁',
      title: lang === 'th' ? 'โหมด A: จับคู่แลกของขวัญ' : 'Mode A: Secret Gift Exchange',
      badgeCls: 'bg-[#FCE7F3] border-[#F472B6] text-[#831843]',
    };
  }
  if (mode === 'B') {
    return {
      code: 'B',
      emoji: '🏆',
      title: lang === 'th' ? 'โหมด B: ลุ้นรางวัลจำนวนจำกัด' : 'Mode B: Limited Grand Prize',
      badgeCls: 'bg-[#FEF3C7] border-[#F59E0B] text-[#78350F]',
    };
  }
  return {
    code: 'C',
    emoji: '⭐',
    title: lang === 'th' ? 'โหมด C: เปิดป้ายรับดาวและโบนัส' : 'Mode C: Stars & Bonus Rewards',
    badgeCls: 'bg-[#D1FAE5] border-[#34D399] text-[#064E3B]',
  };
}

export const MysteryBoardView: React.FC<MysteryBoardViewProps> = ({
  orgName,
  members,
  mysteryBoards,
  creatorPins,
  loggedInAdminName = null,
  now,
  lang,
  onSaveBoard,
  onDeleteBoard,
  onAwardModeCStars,
  onShowAlert,
  onBackHome,
}) => {
  const todayKey = getDateKey(now);
  const kids = useMemo(() => members.filter((m) => m.role === 'kid'), [members]);
  const staffAndCaregivers = useMemo(
    () => members.filter((m) => m.role !== 'kid'),
    [members]
  );

  // Admin PIN unlock state (auto-unlocked if entering from Staff / Manager / Creator mode)
  const [unlockedAdminName, setUnlockedAdminName] = useState<string | null>(
    loggedInAdminName ?? null
  );
  useEffect(() => {
    if (loggedInAdminName) {
      setUnlockedAdminName(loggedInAdminName);
    }
  }, [loggedInAdminName]);

  const isAdminUnlocked = Boolean(unlockedAdminName);
  const [adminPinModalOpen, setAdminPinModalOpen] = useState(false);
  const [adminPinInput, setAdminPinInput] = useState('');
  const [pendingAdminAction, setPendingAdminAction] = useState<(() => void) | null>(null);
  const pinGuard = usePinGuard('mystery_admin');

  const [activeTab, setActiveTab] = useState<MysteryTab>(() =>
    mysteryBoards.length > 0 ? 'play' : 'create'
  );
  const [selectedBoardId, setSelectedBoardId] = useState<string | null>(
    () => mysteryBoards[0]?.id ?? null
  );
  const [soundMuted, setSoundMuted] = useState(false);
  const [tvLargeMode, setTvLargeMode] = useState(false);
  const [confettiTrigger, setConfettiTrigger] = useState(0);

  // Keep selectedBoardId valid when boards update
  useEffect(() => {
    if (mysteryBoards.length === 0) {
      setSelectedBoardId(null);
      return;
    }
    if (!selectedBoardId || !mysteryBoards.some((b) => b.id === selectedBoardId)) {
      setSelectedBoardId(mysteryBoards[0].id);
    }
  }, [mysteryBoards, selectedBoardId]);

  const activeBoard = useMemo(
    () => mysteryBoards.find((b) => b.id === selectedBoardId) ?? null,
    [mysteryBoards, selectedBoardId]
  );

  // Active Turn Player Selection on the Game Board
  const [selectedOpenerPlayerId, setSelectedOpenerPlayerId] = useState<string>('');

  // Reveal Modal State (3D Flip -> Hint -> Reveal)
  const [activeCardId, setActiveCardId] = useState<string | null>(null);
  const [isCardFlipped, setIsCardFlipped] = useState(false);
  const [modalStep, setModalStep] = useState<'hint' | 'revealed'>('hint');
  const [modalOpenerPlayerId, setModalOpenerPlayerId] = useState<string>('');
  const [modalCustomGuestName, setModalCustomGuestName] = useState('');
  const [modalTargetKidId, setModalTargetKidId] = useState<string>('');

  // Late Player Modal State
  const [latePlayerModalOpen, setLatePlayerModalOpen] = useState(false);
  const [lateDbMemberId, setLateDbMemberId] = useState('');
  const [lateCustomName, setLateCustomName] = useState('');
  const [lateCustomEmoji, setLateCustomEmoji] = useState('🎁');
  const [lateModeAHint, setLateModeAHint] = useState('');
  const [lateModeBKind, setLateModeBKind] = useState<'consolation' | 'grand_prize'>('consolation');
  const [lateModeBLabel, setLateModeBLabel] = useState(DEFAULT_MODE_B_CONSOLATION_POOL[0]);
  const [lateModeBHint, setLateModeBHint] = useState('💌 หลังป้ายใหม่นี้มีเซอร์ไพรส์รออยู่!');
  const [lateModeCKind, setLateModeCKind] = useState<'stars' | 'bonus'>('stars');
  const [lateModeCStars, setLateModeCStars] = useState(3);
  const [lateModeCLabel, setLateModeCLabel] = useState('+3 ดาว');
  const [lateModeCHint, setLateModeCHint] = useState('⭐ ดาวพิเศษสำหรับผู้เล่นมาเพิ่ม!');

  // Create Board State
  const [draftTitle, setDraftTitle] = useState('');
  const [draftDate, setDraftDate] = useState(todayKey);
  const [draftMode, setDraftMode] = useState<MysteryBoardMode>('A');
  const [draftPlayers, setDraftPlayers] = useState<MysteryBoardPlayer[]>(() =>
    kids.map((k) => ({
      id: `mbp_${k.id}`,
      memberId: k.id,
      name: k.nickname,
      emoji: k.emoji,
      roleLabel: 'น้อง',
      isExternal: false,
      hint: '',
    }))
  );
  const [guestNameInput, setGuestNameInput] = useState('');
  const [guestEmojiInput, setGuestEmojiInput] = useState('🎉');
  const [guestHintInput, setGuestHintInput] = useState('');

  // Mode B Setup State
  const [modeBTotalCards, setModeBTotalCards] = useState(15);
  const [modeBGrandCount, setModeBGrandCount] = useState(1);
  const [modeBGrandTitle, setModeBGrandTitle] = useState('ของขวัญใหญ่สุดพิเศษ 🎁');
  const [modeBGrandEmoji, setModeBGrandEmoji] = useState('🏆');
  const [modeBGrandHint, setModeBGrandHint] = useState(
    '✨ มีแสงทองเปล่งประกายอยู่หลังป้ายนี้ ลุ้นมาก!'
  );
  const [modeBConsolationText, setModeBConsolationText] = useState(
    DEFAULT_MODE_B_CONSOLATION_POOL.join('\n')
  );

  // Mode C Setup State
  const [modeCItems, setModeCItems] = useState<MysteryBoardModeCItem[]>(() =>
    DEFAULT_MODE_C_PRESETS.map((p, idx) => ({ ...p, id: `mc_init_${idx + 1}` }))
  );
  const [newModeCType, setNewModeCType] = useState<'stars' | 'bonus'>('stars');
  const [newModeCLabel, setNewModeCLabel] = useState('');
  const [newModeCStars, setNewModeCStars] = useState(2);
  const [newModeCEmoji, setNewModeCEmoji] = useState('⭐');
  const [newModeCHint, setNewModeCHint] = useState('');
  const [newModeCCount, setNewModeCCount] = useState(1);

  // History Date Filter
  const [historyDateFilter, setHistoryDateFilter] = useState<string>('');

  const requireAdmin = (action: () => void) => {
    if (isAdminUnlocked) {
      action();
      return;
    }
    setPendingAdminAction(() => action);
    setAdminPinInput('');
    setAdminPinModalOpen(true);
  };

  const handleVerifyAdminPin = (rawPin: string) => {
    if (pinGuard.isLocked) {
      onShowAlert({
        icon: '🔒',
        title: lang === 'th' ? 'ระบบล็อกชั่วคราว' : 'Temporarily Locked',
        message: formatPinLockoutMessage(pinGuard.remainingSec, lang),
        tone: 'pink',
      });
      return;
    }
    const clean = rawPin.trim();
    if (creatorPins.includes(clean)) {
      pinGuard.recordSuccess();
      setUnlockedAdminName('Creator');
      setAdminPinModalOpen(false);
      setAdminPinInput('');
      const pending = pendingAdminAction;
      setPendingAdminAction(null);
      pending?.();
      return;
    }
    const staffMember = members.find(
      (m) => m.role !== 'kid' && m.pin === clean
    );
    if (staffMember) {
      pinGuard.recordSuccess();
      setUnlockedAdminName(staffMember.nickname);
      setAdminPinModalOpen(false);
      setAdminPinInput('');
      const pending = pendingAdminAction;
      setPendingAdminAction(null);
      pending?.();
      return;
    }
    const res = pinGuard.recordFailure();
    setAdminPinInput('');
    onShowAlert({
      icon: '🔐',
      title: lang === 'th' ? 'รหัส PIN แอดมิน/พี่เลี้ยงไม่ถูกต้อง' : 'Invalid Admin/Staff PIN',
      message: `${
        lang === 'th'
          ? 'กรุณาใช้รหัส PIN 4 หลักของพี่เลี้ยง ผู้จัดการ หรือผู้สร้างค่ะ'
          : 'Please enter a valid 4-digit Staff, Manager, or Creator PIN.'
      }\n${formatPinAttemptsHint(res.attemptsRemaining, lang)}`,
      tone: 'pink',
    });
  };

  const toggleDraftMember = (m: Member) => {
    setDraftPlayers((prev) => {
      const exists = prev.some((p) => p.memberId === m.id);
      if (exists) {
        return prev.filter((p) => p.memberId !== m.id);
      }
      const roleLabel =
        m.role === 'kid'
          ? 'น้อง'
          : m.role === 'staff'
          ? 'พี่เลี้ยง'
          : m.role === 'chef'
          ? 'แม่ครัว'
          : m.role === 'tutor'
          ? 'ครู'
          : 'ผู้จัดการ';
      return [
        ...prev,
        {
          id: `mbp_${m.id}`,
          memberId: m.id,
          name: m.nickname,
          emoji: m.emoji,
          roleLabel,
          isExternal: false,
          hint: '',
        },
      ];
    });
  };

  const addBatchMembersToDraft = (targetList: Member[]) => {
    setDraftPlayers((prev) => {
      const existingIds = new Set(prev.map((p) => p.memberId).filter(Boolean));
      const added: MysteryBoardPlayer[] = [];
      for (const m of targetList) {
        if (existingIds.has(m.id)) continue;
        const roleLabel =
          m.role === 'kid'
            ? 'น้อง'
            : m.role === 'staff'
            ? 'พี่เลี้ยง'
            : m.role === 'chef'
            ? 'แม่ครัว'
            : m.role === 'tutor'
            ? 'ครู'
            : 'ผู้จัดการ';
        added.push({
          id: `mbp_${m.id}`,
          memberId: m.id,
          name: m.nickname,
          emoji: m.emoji,
          roleLabel,
          isExternal: false,
          hint: '',
        });
      }
      return [...prev, ...added];
    });
  };

  const handleAddExternalDraftPlayer = () => {
    const clean = guestNameInput.trim();
    if (!clean) return;
    setDraftPlayers((prev) => [
      ...prev,
      {
        id: `mbp_ext_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        name: clean.slice(0, 40),
        emoji: guestEmojiInput.trim() || '🎉',
        roleLabel: 'คนนอก/แขก',
        isExternal: true,
        hint: guestHintInput.trim().slice(0, 140),
      },
    ]);
    setGuestNameInput('');
    setGuestHintInput('');
  };

  const handleAddModeCItem = () => {
    const label =
      newModeCLabel.trim() ||
      (newModeCType === 'stars' ? `+${newModeCStars} ดาว` : 'สิทธิ์พิเศษ');
    const item: MysteryBoardModeCItem = {
      id: `mc_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      label: label.slice(0, 80),
      rewardType: newModeCType,
      starsAmount: newModeCType === 'stars' ? Math.max(1, Math.min(100, newModeCStars)) : undefined,
      emoji: newModeCEmoji.trim() || (newModeCType === 'stars' ? '⭐' : '🎁'),
      hint: newModeCHint.trim().slice(0, 140),
      count: Math.max(1, Math.min(50, newModeCCount)),
    };
    setModeCItems((prev) => [...prev, item]);
    setNewModeCLabel('');
    setNewModeCHint('');
  };

  const handleCreateMysteryBoard = () => {
    requireAdmin(() => {
      const title =
        draftTitle.trim() ||
        (draftMode === 'A'
          ? 'กิจกรรมจับคู่แลกของขวัญ 🎁'
          : draftMode === 'B'
          ? 'กิจกรรมเปิดป้ายลุ้นรางวัลใหญ่ 🏆'
          : 'กิจกรรมเปิดป้ายรับดาวและโบนัส ⭐');
      const eventDate = draftDate || todayKey;

      if (draftMode === 'A' && draftPlayers.length < 2) {
        onShowAlert({
          icon: '👥',
          title: lang === 'th' ? 'ต้องมีผู้เล่นอย่างน้อย 2 คน' : 'At Least 2 Players Required',
          message:
            lang === 'th'
              ? 'โหมด A (จับคู่แลกของขวัญ) ต้องมีผู้เล่นอย่างน้อย 2 คนขึ้นไปเพื่อไม่ให้เปิดเจอชื่อตัวเองค่ะ'
              : 'Mode A requires at least 2 players to guarantee no self-matches.',
          tone: 'pink',
        });
        return;
      }

      if (draftMode === 'C' && modeCItems.length === 0) {
        onShowAlert({
          icon: '⭐',
          title: lang === 'th' ? 'กรุณาเพิ่มรายการรางวัลหลังป้าย' : 'Add At Least 1 Reward Item',
          message:
            lang === 'th'
              ? 'กรุณากำหนดรายการรางวัลหลังป้ายอย่างน้อย 1 รายการก่อนสร้างกระดานค่ะ'
              : 'Please configure at least 1 Mode C reward item.',
          tone: 'pink',
        });
        return;
      }

      const consolationList = modeBConsolationText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);

      const cards: MysteryBoardCard[] =
        draftMode === 'A'
          ? buildModeACards(draftPlayers)
          : draftMode === 'B'
          ? buildModeBCards({
              totalCards: modeBTotalCards,
              grandPrizeCount: modeBGrandCount,
              grandPrizeTitle: modeBGrandTitle,
              grandPrizeEmoji: modeBGrandEmoji,
              grandPrizeHint: modeBGrandHint,
              consolationPool: consolationList,
            })
          : buildModeCCards(modeCItems);

      const nowIso = new Date().toISOString();
      const newBoard: MysteryBoardEvent = {
        id: `mb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title,
        eventDate,
        mode: draftMode,
        status: 'active',
        players: draftPlayers,
        cards,
        ...(draftMode === 'B'
          ? {
              modeBConfig: {
                totalCards: Math.max(1, Math.min(100, modeBTotalCards)),
                grandPrizeCount: Math.max(0, Math.min(modeBTotalCards, modeBGrandCount)),
                grandPrizeTitle: modeBGrandTitle.trim() || 'ของขวัญใหญ่',
                grandPrizeEmoji: modeBGrandEmoji.trim() || '🏆',
                grandPrizeHint: modeBGrandHint.trim(),
                consolationPool:
                  consolationList.length > 0 ? consolationList : DEFAULT_MODE_B_CONSOLATION_POOL,
              },
            }
          : {}),
        ...(draftMode === 'C' ? { modeCItems } : {}),
        createdBy: unlockedAdminName || 'Admin',
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      onSaveBoard(newBoard);
      setSelectedBoardId(newBoard.id);
      setSelectedOpenerPlayerId(newBoard.players[0]?.id ?? '');
      setActiveTab('play');
      onShowAlert({
        icon: '🎴',
        title: lang === 'th' ? 'สร้างกระดานเกมเปิดแผ่นป้ายแล้ว!' : 'Mystery Board Created!',
        message:
          lang === 'th'
            ? `กิจกรรม "${newBoard.title}" (${newBoard.cards.length} ป้าย) พร้อมเล่นแล้วค่ะ!`
            : `"${newBoard.title}" (${newBoard.cards.length} cards) is ready to play!`,
        tone: 'mint',
      });
    });
  };

  // Active card in the 3D Flip modal
  const activeModalCard = useMemo(() => {
    if (!activeBoard || !activeCardId) return null;
    return activeBoard.cards.find((c) => c.id === activeCardId) ?? null;
  }, [activeBoard, activeCardId]);

  const handleOpenCardInModal = (card: MysteryBoardCard) => {
    if (!activeBoard) return;
    setActiveCardId(card.id);
    if (card.opened) {
      setIsCardFlipped(true);
      setModalStep('revealed');
      setModalOpenerPlayerId(card.openedByPlayerId ?? '');
      setModalCustomGuestName(card.openedByName ?? '');
      setModalTargetKidId(
        card.starsAwardedToKidId ??
          (card.openedByMemberId && kids.some((k) => k.id === card.openedByMemberId)
            ? card.openedByMemberId
            : kids[0]?.id ?? '')
      );
      return;
    }

    // Unopened card -> trigger 3D Flip Animation + Sound + Show Hint before Reveal!
    setIsCardFlipped(false);
    setModalStep('hint');
    const defaultOpener =
      activeBoard.players.find((p) => p.id === selectedOpenerPlayerId) ??
      activeBoard.players.find(
        (p) => !activeBoard.cards.some((c) => c.opened && c.openedByPlayerId === p.id)
      ) ??
      activeBoard.players[0];

    setModalOpenerPlayerId(defaultOpener?.id ?? '');
    setModalCustomGuestName('');
    setModalTargetKidId(
      defaultOpener?.memberId && kids.some((k) => k.id === defaultOpener.memberId)
        ? defaultOpener.memberId
        : kids[0]?.id ?? ''
    );

    // Ensure Mode A self-match guard if opener is already chosen
    if (activeBoard.mode === 'A' && defaultOpener) {
      const guardedCards = ensureNoSelfMatchForOpener(
        activeBoard.cards,
        card.id,
        defaultOpener.id
      );
      if (guardedCards !== activeBoard.cards) {
        onSaveBoard({
          ...activeBoard,
          cards: guardedCards,
          updatedAt: new Date().toISOString(),
        });
      }
    }

    playMysteryFlipSound(soundMuted);
    window.setTimeout(() => {
      setIsCardFlipped(true);
    }, 60);
  };

  // When changing opener in Hint step for Mode A, re-run self-match guard silently!
  const handleSelectModalOpener = (playerId: string) => {
    setModalOpenerPlayerId(playerId);
    if (!activeBoard || !activeModalCard || activeModalCard.opened) return;
    const player = activeBoard.players.find((p) => p.id === playerId);
    if (player?.memberId && kids.some((k) => k.id === player.memberId)) {
      setModalTargetKidId(player.memberId);
    }
    if (activeBoard.mode === 'A' && playerId) {
      const guardedCards = ensureNoSelfMatchForOpener(
        activeBoard.cards,
        activeModalCard.id,
        playerId
      );
      if (guardedCards !== activeBoard.cards) {
        onSaveBoard({
          ...activeBoard,
          cards: guardedCards,
          updatedAt: new Date().toISOString(),
        });
      }
    }
  };

  const handleRevealCardReward = () => {
    if (!activeBoard || !activeModalCard) return;

    const chosenPlayer = activeBoard.players.find((p) => p.id === modalOpenerPlayerId);
    const openerName =
      chosenPlayer?.name ?? (modalCustomGuestName.trim() || (lang === 'th' ? 'ผู้ร่วมสนุก' : 'Guest'));

    let workingCards = activeBoard.cards;
    if (activeBoard.mode === 'A' && chosenPlayer) {
      workingCards = ensureNoSelfMatchForOpener(
        activeBoard.cards,
        activeModalCard.id,
        chosenPlayer.id
      );
    }

    const resolvedCard = workingCards.find((c) => c.id === activeModalCard.id) ?? activeModalCard;
    if (
      activeBoard.mode === 'A' &&
      chosenPlayer &&
      resolvedCard.targetPlayerId === chosenPlayer.id
    ) {
      onShowAlert({
        icon: '🙈',
        title: lang === 'th' ? 'ห้ามเปิดเจอชื่อตัวเอง!' : 'Self-Match Blocked',
        message:
          lang === 'th'
            ? 'ป้ายที่เหลืออยู่ใบสุดท้ายเป็นชื่อของคุณเอง กรุณากด "เพิ่มผู้เล่นระหว่างเกม" หรือเปลี่ยนผู้เปิดป้ายค่ะ'
            : 'The only remaining card belongs to this player. Please add a late player or switch opener.',
        tone: 'pink',
      });
      return;
    }

    const nowIso = new Date().toISOString();
    const updatedCards = workingCards.map((c) =>
      c.id === resolvedCard.id
        ? {
            ...c,
            opened: true,
            openedByPlayerId: chosenPlayer?.id,
            openedByName: openerName,
            openedByMemberId: chosenPlayer?.memberId,
            openedAt: nowIso,
          }
        : c
    );
    const allOpened = updatedCards.every((c) => c.opened);
    const updatedBoard: MysteryBoardEvent = {
      ...activeBoard,
      status: allOpened ? 'completed' : 'active',
      cards: updatedCards,
      updatedAt: nowIso,
    };

    onSaveBoard(updatedBoard);
    setModalStep('revealed');
    if (chosenPlayer?.memberId && kids.some((k) => k.id === chosenPlayer.memberId)) {
      setModalTargetKidId(chosenPlayer.memberId);
    }

    // Advance turn selector to next unplayed player automatically
    const nextWaiting = activeBoard.players.find(
      (p) => !updatedCards.some((c) => c.opened && c.openedByPlayerId === p.id)
    );
    if (nextWaiting) {
      setSelectedOpenerPlayerId(nextWaiting.id);
    }

    const isBigWin =
      resolvedCard.rewardType === 'grand_prize' ||
      resolvedCard.rewardType === 'person_match' ||
      (resolvedCard.starsAmount ?? 0) >= 3 ||
      resolvedCard.rewardType === 'bonus';
    playMysteryRevealSound(isBigWin, soundMuted);
    setConfettiTrigger((n) => n + 1);
  };

  const handleSendModeCStars = (card: MysteryBoardCard, targetKidIdOverride?: string) => {
    if (!activeBoard || card.starsAwarded) return;
    const starsAmt = Math.max(0, Math.round(card.starsAmount ?? 0));
    if (starsAmt <= 0) return;

    const chosenKidId =
      targetKidIdOverride ||
      modalTargetKidId ||
      (card.openedByMemberId && kids.some((k) => k.id === card.openedByMemberId)
        ? card.openedByMemberId
        : '');

    const targetKid = kids.find((k) => k.id === chosenKidId);
    if (!targetKid) {
      onShowAlert({
        icon: '🧒',
        title: lang === 'th' ? 'กรุณาเลือกชื่อน้องที่จะรับดาว' : 'Select a Kid Profile',
        message:
          lang === 'th'
            ? 'กรุณาเลือกรายชื่อน้องในบ้านที่จะบวกดาวพิเศษเข้าโปรไฟล์ค่ะ'
            : 'Please pick a kid profile to credit the bonus stars.',
        tone: 'yellow',
      });
      return;
    }

    requireAdmin(() => {
      const actor = unlockedAdminName || 'Admin';
      onAwardModeCStars({
        boardId: activeBoard.id,
        cardId: card.id,
        kidId: targetKid.id,
        stars: starsAmt,
        eventTitle: activeBoard.title,
        actorName: actor,
      });
      setConfettiTrigger((n) => n + 1);
      playMysteryRevealSound(true, soundMuted);
      onShowAlert({
        icon: '⭐🎉',
        title: lang === 'th' ? 'ส่งดาวเข้าโปรไฟล์น้องเรียบร้อย!' : 'Bonus Stars Credited!',
        message:
          lang === 'th'
            ? `บวก +${starsAmt} ⭐ เข้าช่อง "ดาวพิเศษจากพี่เลี้ยง (Manual Mentor Bonus)" ของน้อง${targetKid.nickname} พร้อมบันทึกชื่อกิจกรรม "${activeBoard.title}" เรียบร้อยค่ะ`
            : `Added +${starsAmt} ⭐ to ${targetKid.nickname}'s Manual Mentor Bonus for "${activeBoard.title}".`,
        tone: 'mint',
      });
    });
  };

  const handleConfirmAddLatePlayer = () => {
    if (!activeBoard) return;
    const dbMember = lateDbMemberId ? members.find((m) => m.id === lateDbMemberId) : null;
    const finalName = dbMember ? dbMember.nickname : lateCustomName.trim();
    if (!finalName) {
      onShowAlert({
        icon: '✍️',
        title: lang === 'th' ? 'กรุณากรอกชื่อผู้เล่นใหม่' : 'Enter Player Name',
        message:
          lang === 'th'
            ? 'เลือกสมาชิกจากรายชื่อ หรือพิมพ์ชื่อผู้เล่นที่มาเพิ่มได้เลยค่ะ'
            : 'Select a member or enter a guest name.',
        tone: 'pink',
      });
      return;
    }

    const newPlayer: MysteryBoardPlayer = dbMember
      ? {
          id: `mbp_${dbMember.id}_${Date.now().toString(36).slice(-4)}`,
          memberId: dbMember.id,
          name: dbMember.nickname,
          emoji: dbMember.emoji,
          roleLabel: dbMember.role === 'kid' ? 'น้อง' : 'พี่เลี้ยง',
          isExternal: false,
          hint: lateModeAHint.trim(),
        }
      : {
          id: `mbp_late_${Date.now().toString(36)}`,
          name: finalName.slice(0, 40),
          emoji: lateCustomEmoji.trim() || '🎁',
          roleLabel: 'มาเพิ่มระหว่างเกม',
          isExternal: true,
          hint: lateModeAHint.trim(),
        };

    const nextBoard = addLatePlayerToBoard(
      activeBoard,
      newPlayer,
      activeBoard.mode === 'B'
        ? {
            rewardType: lateModeBKind,
            rewardLabel:
              lateModeBLabel.trim() ||
              (lateModeBKind === 'grand_prize'
                ? activeBoard.modeBConfig?.grandPrizeTitle || 'ของขวัญใหญ่'
                : DEFAULT_MODE_B_CONSOLATION_POOL[0]),
            rewardEmoji: lateModeBKind === 'grand_prize' ? '🏆' : '🎀',
            hint: lateModeBHint,
            isGrandPrize: lateModeBKind === 'grand_prize',
          }
        : activeBoard.mode === 'C'
        ? {
            rewardType: lateModeCKind,
            rewardLabel:
              lateModeCLabel.trim() ||
              (lateModeCKind === 'stars' ? `+${lateModeCStars} ดาว` : 'สิทธิ์พิเศษ'),
            rewardEmoji: lateModeCKind === 'stars' ? '⭐' : '🎁',
            hint: lateModeCHint,
            starsAmount: lateModeCKind === 'stars' ? Math.max(1, lateModeCStars) : undefined,
          }
        : undefined
    );

    onSaveBoard(nextBoard);
    setLatePlayerModalOpen(false);
    setLateDbMemberId('');
    setLateCustomName('');
    setLateModeAHint('');
    playMysteryFlipSound(soundMuted);
    onShowAlert({
      icon: '🧩',
      title: lang === 'th' ? 'เพิ่มผู้เล่นระหว่างเกมแล้ว!' : 'Late Player Added!',
      message:
        lang === 'th'
          ? `เพิ่ม "${newPlayer.name}" พร้อมสร้างแผ่นป้ายใบใหม่ต่อท้าย และสุ่มสลับเฉพาะป้ายที่ยังไม่เปิดเรียบร้อยค่ะ (ป้ายที่เปิดไปแล้วไม่เปลี่ยนแปลง)`
          : `Added "${newPlayer.name}", appended a new card, and shuffled only unopened cards.`,
      tone: 'mint',
    });
  };

  // History grouped by eventDate
  const historyGroups = useMemo(() => {
    const filtered = mysteryBoards.filter((b) =>
      historyDateFilter ? b.eventDate === historyDateFilter : true
    );
    const map = new Map<string, MysteryBoardEvent[]>();
    for (const b of filtered) {
      const key = b.eventDate || 'unknown';
      const arr = map.get(key) ?? [];
      arr.push(b);
      map.set(key, arr);
    }
    return Array.from(map.entries()).sort(([a], [b]) => b.localeCompare(a));
  }, [mysteryBoards, historyDateFilter]);

  const unaddedMembersForLate = useMemo(() => {
    if (!activeBoard) return members;
    const existingMemberIds = new Set(
      activeBoard.players.map((p) => p.memberId).filter(Boolean)
    );
    return members.filter((m) => !existingMemberIds.has(m.id));
  }, [activeBoard, members]);

  return (
    <div className={`${tvLargeMode ? 'max-w-[1440px]' : 'max-w-6xl'} mx-auto space-y-5`}>
      <ConfettiCanvasOverlay triggerKey={confettiTrigger} />

      {/* Top Header Banner */}
      <section
        className="rounded-[28px] border-2 p-4 sm:p-6 pastel-shadow space-y-4"
        style={{
          backgroundColor: 'var(--theme-frame-bg)',
          borderColor: 'var(--theme-border)',
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="text-xs font-bold text-[#7B695F] flex flex-wrap items-center gap-2">
              <span>{orgName}</span>
              <span aria-hidden="true">·</span>
              <span>{formatThaiDateLabel(todayKey, lang)}</span>
              {unlockedAdminName && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-extrabold text-[#114A42]">
                    🔓 {lang === 'th' ? `แอดมิน: ${unlockedAdminName}` : `Admin: ${unlockedAdminName}`}
                  </span>
                </>
              )}
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[#3D322C] tracking-tight">
              🎴 {lang === 'th' ? 'เกมเปิดแผ่นป้าย (Mystery Board)' : 'Multi-Mode Mystery Board'}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSoundMuted((m) => !m)}
              className="min-h-[40px] rounded-2xl border border-[#EBD8C3] bg-white hover:bg-[#FFF5BA] px-3.5 py-2 text-xs sm:text-sm font-bold text-[#3D322C] cursor-pointer whitespace-nowrap"
            >
              {soundMuted
                ? lang === 'th'
                  ? '🔇 ปิดเสียง'
                  : '🔇 Muted'
                : lang === 'th'
                ? '🔊 เสียงเอฟเฟกต์'
                : '🔊 Sound ON'}
            </button>

            <button
              type="button"
              onClick={() => setTvLargeMode((v) => !v)}
              className={`min-h-[40px] rounded-2xl border px-3.5 py-2 text-xs sm:text-sm font-bold cursor-pointer whitespace-nowrap transition-colors ${
                tvLargeMode
                  ? 'border-[#3D322C] bg-[#3D322C] text-white'
                  : 'border-[#EBD8C3] bg-white hover:bg-[#FAF1E6] text-[#3D322C]'
              }`}
            >
              📺 {lang === 'th' ? (tvLargeMode ? 'โหมดจอทีวี: เปิด' : 'โหมดจอทีวี') : 'TV Mode'}
            </button>

            {isAdminUnlocked ? (
              <button
                type="button"
                onClick={() => setUnlockedAdminName(null)}
                className="min-h-[40px] rounded-2xl border border-[#8FD4C6] bg-[#E8FAF6] hover:bg-[#D4F0F0] px-3.5 py-2 text-xs sm:text-sm font-bold text-[#114A42] cursor-pointer whitespace-nowrap"
              >
                🔓 {lang === 'th' ? 'ล็อกสิทธิ์แอดมิน' : 'Lock Admin'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setPendingAdminAction(null);
                  setAdminPinInput('');
                  setAdminPinModalOpen(true);
                }}
                className="min-h-[40px] rounded-2xl border border-[#EEB5C2] bg-[#FADADD] hover:bg-[#F5C0CB] px-3.5 py-2 text-xs sm:text-sm font-bold text-[#6E1F3A] cursor-pointer whitespace-nowrap"
              >
                🔑 {lang === 'th' ? 'ปลดล็อกโหมดแอดมิน' : 'Unlock Admin'}
              </button>
            )}

            <button
              type="button"
              onClick={onBackHome}
              className="min-h-[40px] rounded-2xl border border-[#EBD8C3] bg-white hover:bg-[#FAF5EF] px-4 py-2 text-xs sm:text-sm font-bold text-[#3D322C] cursor-pointer whitespace-nowrap"
            >
              ← {lang === 'th' ? 'กลับหน้าแรก' : 'Home'}
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {[
            {
              id: 'play' as const,
              labelTh: `🎮 กระดานเล่นเกม (${mysteryBoards.length})`,
              labelEn: `🎮 Game Board (${mysteryBoards.length})`,
            },
            {
              id: 'create' as const,
              labelTh: '⚙️ สร้างกระดาน & ตั้งค่า 3 โหมด',
              labelEn: '⚙️ Create & Setup (A/B/C)',
            },
            {
              id: 'history' as const,
              labelTh: `📅 ประวัติการเล่นตามวันที่ (${mysteryBoards.length})`,
              labelEn: `📅 History by Date (${mysteryBoards.length})`,
            },
          ].map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[44px] rounded-2xl border px-4 py-2 text-sm font-extrabold cursor-pointer transition-all whitespace-nowrap ${
                  active
                    ? 'border-[#3D322C] bg-[#3D322C] text-white shadow-xs'
                    : 'border-[#EBD8C3] bg-white/90 hover:bg-white text-[#5E4E45]'
                }`}
              >
                {lang === 'th' ? tab.labelTh : tab.labelEn}
              </button>
            );
          })}
        </div>
      </section>

      {/* ===================================================================== */}
      {/* TAB 1: GAME BOARD UI                                                  */}
      {/* ===================================================================== */}
      {activeTab === 'play' && (
        <div className="space-y-5">
          {!activeBoard ? (
            <section className="rounded-[28px] border-2 border-dashed border-[#DFD2C3] bg-[#FFFDF9] p-8 sm:p-12 text-center space-y-4">
              <div className="text-5xl">🎴</div>
              <h2 className="text-xl sm:text-2xl font-extrabold text-[#3D322C]">
                {lang === 'th' ? 'ยังไม่มีกระดานกิจกรรมเกมเปิดแผ่นป้าย' : 'No Mystery Board Created Yet'}
              </h2>
              <p className="text-sm sm:text-base text-[#6E5C52] max-w-lg mx-auto">
                {lang === 'th'
                  ? 'แอดมินหรือพี่เลี้ยงสามารถสร้างกระดานใหม่ เลือกวันที่จัดกิจกรรม และตั้งค่ารางวัลได้ทั้ง 3 โหมด (จับคู่ของขวัญ / ลุ้นรางวัลใหญ่ / รับดาวโบนัส)'
                  : 'Admins can create a new Mystery Board with Event Date Picker and 3 exciting reward modes.'}
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('create')}
                className="min-h-[48px] rounded-2xl bg-[#3D322C] hover:bg-[#2A221E] text-white px-6 py-3 text-base font-extrabold cursor-pointer"
              >
                ⚙️ {lang === 'th' ? 'สร้างกระดานกิจกรรมแรกเลย!' : 'Create First Mystery Board'}
              </button>
            </section>
          ) : (
            <>
              {/* Active Event Info & Controls */}
              <section className="rounded-[28px] border-2 border-[#EBD8C3] bg-[#FFFDF9] p-4 sm:p-6 pastel-shadow space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm font-bold text-[#6E5C52]">
                      <span
                        className={`rounded-xl border px-3 py-1 text-xs font-extrabold ${
                          getModeMeta(activeBoard.mode, lang).badgeCls
                        }`}
                      >
                        {getModeMeta(activeBoard.mode, lang).emoji}{' '}
                        {getModeMeta(activeBoard.mode, lang).title}
                      </span>
                      <span>·</span>
                      <span>📅 {formatThaiDateLabel(activeBoard.eventDate, lang)}</span>
                      <span>·</span>
                      <span className="tabular-nums font-extrabold text-[#114A42]">
                        เปิดแล้ว {activeBoard.cards.filter((c) => c.opened).length}/
                        {activeBoard.cards.length} ป้าย
                      </span>
                    </div>
                    <h2
                      className={`${
                        tvLargeMode ? 'text-2xl sm:text-4xl' : 'text-xl sm:text-2xl'
                      } font-extrabold text-[#3D322C]`}
                    >
                      {activeBoard.title}
                    </h2>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {mysteryBoards.length > 1 && (
                      <select
                        value={activeBoard.id}
                        onChange={(e) => setSelectedBoardId(e.target.value)}
                        className="min-h-[42px] rounded-2xl border border-[#EBD8C3] bg-white px-3.5 py-2 text-xs sm:text-sm font-bold text-[#3D322C]"
                      >
                        {mysteryBoards.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.eventDate} · {b.title} ({b.cards.filter((c) => c.opened).length}/{b.cards.length})
                          </option>
                        ))}
                      </select>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        requireAdmin(() => {
                          setLateDbMemberId('');
                          setLateCustomName('');
                          setLateModeAHint('');
                          setLatePlayerModalOpen(true);
                        })
                      }
                      className="min-h-[44px] rounded-2xl border-2 border-[#7CC6B8] bg-[#E8FAF6] hover:bg-[#D4F0F0] px-4 py-2 text-xs sm:text-sm font-extrabold text-[#114A42] cursor-pointer whitespace-nowrap"
                    >
                      ➕ {lang === 'th' ? 'เพิ่มผู้เล่นระหว่างเกม (Add Late Player)' : 'Add Late Player'}
                    </button>
                  </div>
                </div>

                {/* Player Roster Turn Selector */}
                {activeBoard.players.length > 0 && (
                  <div className="rounded-2xl border border-[#EFE6DC] bg-white p-3.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-extrabold text-[#5E4E45]">
                      <span>
                        🎯{' '}
                        {lang === 'th'
                          ? `รายชื่อผู้เล่นในรอบนี้ (${activeBoard.players.length} คน) — แตะเลือกชื่อผู้เปิดป้ายคนถัดไปได้เลย`
                          : `Players (${activeBoard.players.length}) — Tap to select next card opener`}
                      </span>
                      <span className="text-[11px] font-semibold text-[#7B695F]">
                        {lang === 'th'
                          ? '✅ = เปิดแล้ว · ⏳ = รอเปิด'
                          : '✅ = Opened · ⏳ = Waiting'}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {activeBoard.players.map((player) => {
                        const openedCard = activeBoard.cards.find(
                          (c) => c.opened && c.openedByPlayerId === player.id
                        );
                        const isSelected = selectedOpenerPlayerId === player.id;
                        return (
                          <button
                            key={player.id}
                            type="button"
                            onClick={() => setSelectedOpenerPlayerId(player.id)}
                            className={`rounded-2xl border-2 px-3 py-1.5 text-xs sm:text-sm font-bold flex items-center gap-1.5 cursor-pointer transition-all ${
                              isSelected
                                ? 'border-[#3D322C] bg-[#FFF5BA] text-[#3D322C] scale-[1.03] shadow-2xs'
                                : openedCard
                                ? 'border-[#B9E8DF] bg-[#F1FBF8] text-[#114A42]'
                                : 'border-[#EBD8C3] bg-[#FFFDF9] hover:bg-[#FAF1E6] text-[#3D322C]'
                            }`}
                          >
                            <span>{player.emoji}</span>
                            <span>{player.name}</span>
                            <span className="text-[11px] opacity-80">
                              {openedCard ? `✅ #${openedCard.cardNumber}` : '⏳'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </section>

              {/* Mystery Cards Grid */}
              <section
                className={`grid gap-3.5 sm:gap-4 ${
                  tvLargeMode
                    ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5'
                    : 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5'
                }`}
              >
                {activeBoard.cards.map((card) => {
                  const isStars = card.rewardType === 'stars' && (card.starsAmount ?? 0) > 0;
                  const canSendModeCStars =
                    activeBoard.mode === 'C' && isStars && card.opened && !card.starsAwarded;

                  return (
                    <div
                      key={card.id}
                      className={`rounded-[24px] border-2 transition-all flex flex-col justify-between overflow-hidden ${
                        card.opened
                          ? card.isGrandPrize
                            ? 'border-[#F59E0B] bg-gradient-to-br from-[#FFFBEB] via-[#FEF3C7] to-[#FDE68A] shadow-md'
                            : 'border-[#8FD4C6] bg-white shadow-sm'
                          : 'border-[#EBB5C2] bg-gradient-to-br from-[#FFF5F7] via-[#FFF9E8] to-[#EEF8F6] hover:border-[#D9779B] hover:-translate-y-1 hover:shadow-lg cursor-pointer'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleOpenCardInModal(card)}
                        className="w-full flex-1 p-4 sm:p-5 text-center flex flex-col items-center justify-between gap-2.5 cursor-pointer"
                      >
                        {/* Top Card Number + Status */}
                        <div className="w-full flex items-center justify-between gap-2">
                          <span
                            className={`rounded-xl px-2.5 py-1 font-extrabold tabular-nums ${
                              tvLargeMode ? 'text-base sm:text-lg' : 'text-sm sm:text-base'
                            } ${
                              card.opened
                                ? 'bg-[#3D322C] text-white'
                                : 'bg-[#FADADD] text-[#8A2945]'
                            }`}
                          >
                            #{card.cardNumber}
                          </span>
                          <span
                            className={`text-xs font-extrabold ${
                              card.opened ? 'text-[#114A42]' : 'text-[#8A2945]'
                            }`}
                          >
                            {card.opened
                              ? lang === 'th'
                                ? 'เปิดแล้ว ✅'
                                : 'Opened ✅'
                              : lang === 'th'
                              ? 'ยังไม่เปิด'
                              : 'Mystery'}
                          </span>
                        </div>

                        {!card.opened ? (
                          <div className="py-4 sm:py-6 flex flex-col items-center justify-center gap-2">
                            <div
                              className={`font-black leading-none text-[#8A2945] tabular-nums ${
                                tvLargeMode ? 'text-5xl sm:text-6xl' : 'text-4xl sm:text-5xl'
                              }`}
                            >
                              {card.cardNumber}
                            </div>
                            <div className="text-2xl sm:text-3xl">🎁</div>
                            <div className="text-xs sm:text-sm font-bold text-[#6E5C52]">
                              {lang === 'th' ? 'แตะเพื่อเปิดป้าย' : 'Tap to Flip'}
                            </div>
                          </div>
                        ) : (
                          <div className="py-2 flex flex-col items-center justify-center gap-2 w-full">
                            <div className={tvLargeMode ? 'text-4xl sm:text-5xl' : 'text-3xl sm:text-4xl'}>
                              {card.rewardEmoji}
                            </div>
                            <div
                              className={`font-extrabold text-[#3D322C] leading-snug break-words w-full ${
                                tvLargeMode ? 'text-lg sm:text-xl' : 'text-sm sm:text-base'
                              }`}
                            >
                              {card.rewardLabel}
                            </div>
                            <div className="w-full rounded-xl bg-[#F7F3EE] border border-[#EBD8C3] px-2.5 py-1.5 text-xs font-bold text-[#5E4E45] truncate">
                              👤 {lang === 'th' ? 'เปิดโดย:' : 'By:'} {card.openedByName || '—'}
                            </div>
                          </div>
                        )}
                      </button>

                      {/* Mode C Star Transfer Quick Action on Card */}
                      {activeBoard.mode === 'C' && isStars && card.opened && (
                        <div className="px-3 pb-3">
                          {canSendModeCStars ? (
                            <button
                              type="button"
                              onClick={() => handleOpenCardInModal(card)}
                              className="w-full min-h-[40px] rounded-xl bg-[#059669] hover:bg-[#047857] text-white px-3 py-2 text-xs font-extrabold cursor-pointer transition-colors"
                            >
                              ⭐ {lang === 'th' ? `กดส่ง +${card.starsAmount} ดาวเข้าโปรไฟล์` : `Send +${card.starsAmount} ⭐`}
                            </button>
                          ) : (
                            <div className="w-full rounded-xl bg-[#E8FAF6] border border-[#8FD4C6] px-2.5 py-1.5 text-[11px] font-extrabold text-[#114A42] text-center">
                              ✅ {lang === 'th' ? `ส่ง +${card.starsAmount} ⭐ ให้น้อง${card.starsAwardedToKidName} แล้ว` : `Sent +${card.starsAmount} ⭐`}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </section>
            </>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: CREATE EVENT & 3-MODE REWARD SETUP                             */}
      {/* ===================================================================== */}
      {activeTab === 'create' && (
        <div className="space-y-5">
          {/* Step 1: Event Name & Date Picker + Mode Selection */}
          <section className="rounded-[28px] border-2 border-[#EBD8C3] bg-[#FFFDF9] p-5 sm:p-6 pastel-shadow space-y-4">
            <h2 className="text-lg sm:text-xl font-extrabold text-[#3D322C]">
              1. {lang === 'th' ? 'ตั้งชื่อกิจกรรม & เลือกวันที่จัดกิจกรรม' : 'Event Name & Date Picker'}
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="md:col-span-2 space-y-1.5">
                <label className="block text-xs sm:text-sm font-bold text-[#5E4E45]">
                  {lang === 'th' ? 'ชื่อกระดานกิจกรรม' : 'Event Title'}
                </label>
                <input
                  type="text"
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  placeholder={
                    lang === 'th'
                      ? 'เช่น จับฉลากปีใหม่บ้านบาร์นเฮม / เปิดป้ายลุ้นดาววันเสาร์'
                      : 'e.g. Saturday Mystery Star Board'
                  }
                  className="w-full min-h-[46px] rounded-2xl border-2 border-[#EBD8C3] bg-white px-4 py-2.5 text-sm sm:text-base font-bold text-[#3D322C]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs sm:text-sm font-bold text-[#5E4E45]">
                  📅 {lang === 'th' ? 'เลือกวันที่จัดกิจกรรม (Date Picker)' : 'Event Date'}
                </label>
                <input
                  type="date"
                  value={draftDate}
                  onChange={(e) => setDraftDate(e.target.value)}
                  className="w-full min-h-[46px] rounded-2xl border-2 border-[#EBD8C3] bg-white px-4 py-2.5 text-sm sm:text-base font-bold text-[#3D322C]"
                />
              </div>
            </div>

            <div className="space-y-2 pt-2">
              <div className="text-xs sm:text-sm font-bold text-[#5E4E45]">
                2. {lang === 'th' ? 'เลือกโหมดการเล่น (3 โหมด)' : 'Choose Game Mode'}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {[
                  {
                    id: 'A' as const,
                    emoji: '🎁',
                    titleTh: 'โหมด A: จับคู่แลกของขวัญ',
                    descTh:
                      'ดึงรายชื่อน้องและพี่เลี้ยงจากฐานข้อมูล + เพิ่มคนนอกได้ สุ่มจับคู่ลับห้ามเปิดเจอตัวเอง พร้อมคำใบ้!',
                    activeCls: 'border-[#EC4899] bg-[#FDF2F8]',
                  },
                  {
                    id: 'B' as const,
                    emoji: '🏆',
                    titleTh: 'โหมด B: ลุ้นรางวัลจำนวนจำกัด',
                    descTh:
                      'กำหนดจำนวนแผ่นป้าย (เช่น 15 ป้าย) และจำนวนของขวัญใหญ่ (เช่น 1 ชิ้น) ป้ายที่เหลือเป็นคำอวยพร/ปลอบใจ',
                    activeCls: 'border-[#F59E0B] bg-[#FFFBEB]',
                  },
                  {
                    id: 'C' as const,
                    emoji: '⭐',
                    titleTh: 'โหมด C: เปิดป้ายรับดาวและโบนัส',
                    descTh:
                      'กำหนด +1/+3/+5 ดาว หรือสิทธิ์พิเศษเองอิสระ พร้อมปุ่มกดส่งดาวเข้าช่อง Manual Mentor Bonus ทันที!',
                    activeCls: 'border-[#10B981] bg-[#ECFDF5]',
                  },
                ].map((m) => {
                  const active = draftMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setDraftMode(m.id)}
                      className={`rounded-2xl border-2 p-4 text-left space-y-1.5 cursor-pointer transition-all ${
                        active
                          ? `${m.activeCls} shadow-sm`
                          : 'border-[#EBD8C3] bg-white hover:bg-[#FAF6F0]'
                      }`}
                    >
                      <div className="text-2xl">{m.emoji}</div>
                      <div className="text-sm sm:text-base font-extrabold text-[#3D322C]">
                        {m.titleTh}
                      </div>
                      <p className="text-xs text-[#6E5C52] leading-relaxed">{m.descTh}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Mode-Specific Setup */}
          {draftMode === 'B' && (
            <section className="rounded-[28px] border-2 border-[#FCD34D] bg-[#FFFDF5] p-5 sm:p-6 pastel-shadow space-y-4">
              <h3 className="text-lg font-extrabold text-[#78350F]">
                🏆 {lang === 'th' ? 'ตั้งค่าโหมด B: ลุ้นรางวัลจำนวนจำกัด' : 'Mode B Configuration'}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-[#5E4E45]">
                    {lang === 'th' ? 'จำนวนแผ่นป้ายทั้งหมด' : 'Total Cards'}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={modeBTotalCards}
                    onChange={(e) =>
                      setModeBTotalCards(Math.max(1, Math.min(100, Number(e.target.value) || 1)))
                    }
                    className="w-full min-h-[44px] rounded-xl border border-[#F59E0B] bg-white px-3 py-2 text-base font-extrabold text-[#3D322C] tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold text-[#5E4E45]">
                    {lang === 'th' ? 'จำนวนของขวัญใหญ่ (ชิ้น)' : 'Grand Prize Count'}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={modeBTotalCards}
                    value={modeBGrandCount}
                    onChange={(e) =>
                      setModeBGrandCount(
                        Math.max(0, Math.min(modeBTotalCards, Number(e.target.value) || 0))
                      )
                    }
                    className="w-full min-h-[44px] rounded-xl border border-[#F59E0B] bg-white px-3 py-2 text-base font-extrabold text-[#3D322C] tabular-nums"
                  />
                </div>
                <div className="sm:col-span-2 space-y-1">
                  <label className="text-xs font-bold text-[#5E4E45]">
                    {lang === 'th' ? 'ชื่อของขวัญใหญ่' : 'Grand Prize Name'}
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={modeBGrandEmoji}
                      onChange={(e) => setModeBGrandEmoji(e.target.value)}
                      className="w-16 min-h-[44px] rounded-xl border border-[#F59E0B] bg-white px-2 text-center text-xl"
                    />
                    <input
                      type="text"
                      value={modeBGrandTitle}
                      onChange={(e) => setModeBGrandTitle(e.target.value)}
                      className="flex-1 min-h-[44px] rounded-xl border border-[#F59E0B] bg-white px-3 py-2 text-sm font-bold text-[#3D322C]"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-[#5E4E45]">
                    {lang === 'th' ? 'คำใบ้ของขวัญใหญ่ (แสดงก่อนเฉลย)' : 'Grand Prize Hint'}
                  </label>
                  <input
                    type="text"
                    value={modeBGrandHint}
                    onChange={(e) => setModeBGrandHint(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-[#EBD8C3] bg-white px-3 py-2 text-sm font-semibold"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold text-[#5E4E45]">
                    {lang === 'th'
                      ? `ข้อความคำอวยพร / รางวัลปลอบใจ (สำหรับ ${Math.max(
                          0,
                          modeBTotalCards - modeBGrandCount
                        )} ป้ายที่เหลือ — บรรทัดละ 1 ข้อความ)`
                      : 'Blessings / Consolation Pool (one per line)'}
                  </label>
                  <textarea
                    rows={4}
                    value={modeBConsolationText}
                    onChange={(e) => setModeBConsolationText(e.target.value)}
                    className="w-full rounded-xl border border-[#EBD8C3] bg-white px-3 py-2 text-xs sm:text-sm font-medium"
                  />
                </div>
              </div>
            </section>
          )}

          {draftMode === 'C' && (
            <section className="rounded-[28px] border-2 border-[#6EE7B7] bg-[#F4FCF9] p-5 sm:p-6 pastel-shadow space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-lg font-extrabold text-[#064E3B]">
                  ⭐ {lang === 'th' ? 'ตั้งค่าโหมด C: รายการดาวและโบนัสหลังป้าย' : 'Mode C Reward Items'}
                </h3>
                <span className="text-sm font-extrabold text-[#064E3B] tabular-nums">
                  {lang === 'th'
                    ? `รวมทั้งหมด ${modeCItems.reduce((s, i) => s + i.count, 0)} แผ่นป้าย`
                    : `Total ${modeCItems.reduce((s, i) => s + i.count, 0)} Cards`}
                </span>
              </div>

              {/* Existing Mode C Items */}
              <div className="space-y-2">
                {modeCItems.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-2xl border border-[#A7F3D0] bg-white p-3 flex flex-wrap items-center gap-2.5"
                  >
                    <span className="text-2xl">{item.emoji}</span>
                    <div className="flex-1 min-w-[180px]">
                      <div className="text-sm font-extrabold text-[#3D322C]">
                        {item.label}{' '}
                        {item.rewardType === 'stars' && (
                          <span className="text-xs font-extrabold text-[#047857]">
                            (เชื่อมต่อดาว: +{item.starsAmount} ⭐)
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[#6E5C52] truncate">
                        💡 {item.hint || '—'}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <label className="text-xs font-bold text-[#5E4E45]">จำนวนป้าย:</label>
                      <input
                        type="number"
                        min={1}
                        max={50}
                        value={item.count}
                        onChange={(e) => {
                          const cnt = Math.max(1, Math.min(50, Number(e.target.value) || 1));
                          setModeCItems((prev) =>
                            prev.map((x) => (x.id === item.id ? { ...x, count: cnt } : x))
                          );
                        }}
                        className="w-16 rounded-xl border border-[#A7F3D0] px-2 py-1 text-center text-sm font-extrabold tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setModeCItems((prev) => prev.filter((x) => x.id !== item.id))
                        }
                        className="rounded-xl bg-[#FFE4E6] hover:bg-[#FECDD3] px-2.5 py-1.5 text-xs font-bold text-[#9F1239] cursor-pointer"
                      >
                        ลบ
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Add Custom Mode C Item */}
              <div className="rounded-2xl border border-[#A7F3D0] bg-white/90 p-4 space-y-3">
                <div className="text-xs font-extrabold text-[#064E3B]">
                  ➕ {lang === 'th' ? 'เพิ่มรายการหลังป้ายเอง' : 'Add Custom Reward Item'}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                  <select
                    value={newModeCType}
                    onChange={(e) => {
                      const t = e.target.value as 'stars' | 'bonus';
                      setNewModeCType(t);
                      setNewModeCEmoji(t === 'stars' ? '⭐' : '🎁');
                    }}
                    className="min-h-[42px] rounded-xl border border-[#D1FAE5] bg-white px-3 text-xs sm:text-sm font-bold"
                  >
                    <option value="stars">⭐ รางวัลดาว (ส่งเข้าโปรไฟล์)</option>
                    <option value="bonus">🎁 โบนัส / สิทธิ์พิเศษ</option>
                  </select>
                  <input
                    type="text"
                    value={newModeCLabel}
                    onChange={(e) => setNewModeCLabel(e.target.value)}
                    placeholder={
                      newModeCType === 'stars'
                        ? 'เช่น +3 ดาว หรือ แจ็คพอต +10 ดาว'
                        : 'เช่น สิทธิ์พิเศษเลือกเมนูอาหาร'
                    }
                    className="lg:col-span-2 min-h-[42px] rounded-xl border border-[#D1FAE5] bg-white px-3 text-xs sm:text-sm font-bold"
                  />
                  {newModeCType === 'stars' ? (
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={newModeCStars}
                      onChange={(e) => setNewModeCStars(Math.max(1, Number(e.target.value) || 1))}
                      placeholder="จำนวนดาว"
                      className="min-h-[42px] rounded-xl border border-[#D1FAE5] bg-white px-3 text-sm font-extrabold tabular-nums"
                    />
                  ) : (
                    <input
                      type="text"
                      value={newModeCEmoji}
                      onChange={(e) => setNewModeCEmoji(e.target.value)}
                      placeholder="อีโมจิ 🎁"
                      className="min-h-[42px] rounded-xl border border-[#D1FAE5] bg-white px-3 text-center text-lg"
                    />
                  )}
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={newModeCCount}
                      onChange={(e) => setNewModeCCount(Math.max(1, Number(e.target.value) || 1))}
                      title="จำนวนป้าย"
                      className="w-16 min-h-[42px] rounded-xl border border-[#D1FAE5] bg-white px-2 text-center text-sm font-extrabold tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={handleAddModeCItem}
                      className="flex-1 min-h-[42px] rounded-xl bg-[#059669] hover:bg-[#047857] text-white px-3 text-xs sm:text-sm font-extrabold cursor-pointer"
                    >
                      + เพิ่ม
                    </button>
                  </div>
                </div>
                <input
                  type="text"
                  value={newModeCHint}
                  onChange={(e) => setNewModeCHint(e.target.value)}
                  placeholder="คำใบ้ก่อนเฉลย (ไม่บังคับ)"
                  className="w-full min-h-[40px] rounded-xl border border-[#D1FAE5] bg-white px-3 text-xs font-medium"
                />
              </div>
            </section>
          )}

          {/* Player Roster Management (All modes, mandatory for Mode A with Hints) */}
          <section className="rounded-[28px] border-2 border-[#EBD8C3] bg-[#FFFDF9] p-5 sm:p-6 pastel-shadow space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-lg font-extrabold text-[#3D322C]">
                  3. {lang === 'th' ? `รายชื่อผู้เล่น (${draftPlayers.length} คน)` : `Player Roster (${draftPlayers.length})`}
                </h3>
                <p className="text-xs text-[#6E5C52]">
                  {draftMode === 'A'
                    ? 'ดึงรายชื่อน้องและพี่เลี้ยงจากฐานข้อมูล + เพิ่มคนนอกได้ไม่จำกัด และพิมพ์ "คำใบ้" ประจำตัวแต่ละคน'
                    : 'เลือกน้องๆ / พี่เลี้ยง หรือเพิ่มคนนอกที่ร่วมเล่นในรอบนี้ (โหมด C จะเชื่อมชื่อน้องเข้าโปรไฟล์ดาวให้อัตโนมัติ)'}
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => addBatchMembersToDraft(kids)}
                  className="rounded-xl border border-[#8FD4C6] bg-[#E8FAF6] hover:bg-[#D4F0F0] px-3 py-1.5 text-xs font-extrabold text-[#114A42] cursor-pointer"
                >
                  + ดึงน้องทุกคน ({kids.length})
                </button>
                <button
                  type="button"
                  onClick={() => addBatchMembersToDraft(staffAndCaregivers)}
                  className="rounded-xl border border-[#C8B7EB] bg-[#F5F0FF] hover:bg-[#EAE4F2] px-3 py-1.5 text-xs font-extrabold text-[#3E2B63] cursor-pointer"
                >
                  + ดึงพี่เลี้ยง/แม่ครัว/ครู ({staffAndCaregivers.length})
                </button>
                <button
                  type="button"
                  onClick={() => setDraftPlayers([])}
                  className="rounded-xl border border-[#EE9CAF] bg-[#FFF1F4] hover:bg-[#FFE0E7] px-3 py-1.5 text-xs font-bold text-[#8B1D36] cursor-pointer"
                >
                  ล้างรายชื่อ
                </button>
              </div>
            </div>

            {/* Toggle Individual DB Members */}
            <div className="flex flex-wrap gap-1.5">
              {members.map((m) => {
                const selected = draftPlayers.some((p) => p.memberId === m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => toggleDraftMember(m)}
                    className={`rounded-xl border px-2.5 py-1 text-xs font-bold cursor-pointer transition-colors ${
                      selected
                        ? 'border-[#3D322C] bg-[#3D322C] text-white'
                        : 'border-[#EBD8C3] bg-white hover:bg-[#FAF1E6] text-[#5E4E45]'
                    }`}
                  >
                    {m.emoji} {m.nickname} {selected ? '✓' : '+'}
                  </button>
                );
              })}
            </div>

            {/* Add External Player */}
            <div className="rounded-2xl border border-[#EBD8C3] bg-white p-3.5 flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={guestEmojiInput}
                onChange={(e) => setGuestEmojiInput(e.target.value)}
                className="w-12 min-h-[40px] rounded-xl border border-[#EBD8C3] px-2 text-center text-lg"
                aria-label="Emoji"
              />
              <input
                type="text"
                value={guestNameInput}
                onChange={(e) => setGuestNameInput(e.target.value)}
                placeholder="เพิ่มชื่อคนนอก / แขกรับเชิญ..."
                className="flex-1 min-w-[160px] min-h-[40px] rounded-xl border border-[#EBD8C3] px-3 text-sm font-bold"
              />
              {draftMode === 'A' && (
                <input
                  type="text"
                  value={guestHintInput}
                  onChange={(e) => setGuestHintInput(e.target.value)}
                  placeholder="คำใบ้ประจำตัว (โชว์ก่อนเฉลยชื่อ)"
                  className="flex-1 min-w-[180px] min-h-[40px] rounded-xl border border-[#EBD8C3] px-3 text-xs font-medium"
                />
              )}
              <button
                type="button"
                onClick={handleAddExternalDraftPlayer}
                className="min-h-[40px] rounded-xl bg-[#FADADD] hover:bg-[#F5C0CB] border border-[#EEB5C2] px-4 text-xs sm:text-sm font-extrabold text-[#6E1F3A] cursor-pointer"
              >
                + เพิ่มชื่อคนนอก
              </button>
            </div>

            {/* Selected Players List (with Mode A Hints) */}
            {draftPlayers.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-80 overflow-y-auto pr-1">
                {draftPlayers.map((p, idx) => (
                  <div
                    key={p.id}
                    className="rounded-2xl border border-[#EFE6DC] bg-white p-3 flex items-center gap-2.5"
                  >
                    <span className="text-xs font-extrabold text-[#7B695F] w-6 tabular-nums">
                      {idx + 1}.
                    </span>
                    <span className="text-xl shrink-0">{p.emoji}</span>
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-extrabold text-[#3D322C] truncate">
                          {p.name}{' '}
                          <span className="text-[11px] font-semibold text-[#7B695F]">
                            ({p.roleLabel || 'ผู้เล่น'})
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setDraftPlayers((prev) => prev.filter((x) => x.id !== p.id))
                          }
                          className="text-xs font-bold text-[#B84A39] hover:underline cursor-pointer shrink-0"
                        >
                          ลบ
                        </button>
                      </div>
                      {draftMode === 'A' && (
                        <input
                          type="text"
                          value={p.hint}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDraftPlayers((prev) =>
                              prev.map((x) => (x.id === p.id ? { ...x, hint: val } : x))
                            );
                          }}
                          placeholder={`คำใบ้ของ ${p.name} (เช่น ชอบกินชานม / ผมยาว...)`}
                          className="w-full rounded-xl border border-[#EBD8C3] bg-[#FFFDF9] px-2.5 py-1.5 text-xs font-medium text-[#3D322C]"
                        />
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={handleCreateMysteryBoard}
                className="min-h-[52px] rounded-2xl bg-[#3D322C] hover:bg-[#241D19] text-white px-7 py-3 text-base font-extrabold cursor-pointer shadow-md transition-transform active:scale-[0.98]"
              >
                🎴 {lang === 'th' ? 'สร้างและเริ่มเกมเปิดแผ่นป้ายเลย!' : 'Create & Start Mystery Board!'}
              </button>
            </div>
          </section>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 3: DATE-GROUPED EVENT HISTORY                                     */}
      {/* ===================================================================== */}
      {activeTab === 'history' && (
        <section className="rounded-[28px] border-2 border-[#EBD8C3] bg-[#FFFDF9] p-5 sm:p-6 pastel-shadow space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-extrabold text-[#3D322C]">
                📅 {lang === 'th' ? 'ประวัติการเล่นย้อนหลังแยกตามวันที่จัดกิจกรรม' : 'Mystery Board History by Date'}
              </h2>
              <p className="text-xs sm:text-sm text-[#6E5C52]">
                {lang === 'th'
                  ? 'เลือกดูบันทึกผู้เปิดป้ายและรางวัลที่ได้รับแยกตามวัน หรือกดเปิดกระดานเพื่อเล่นต่อได้ทันที'
                  : 'Inspect past boards, winners, and star awards grouped by event date.'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="date"
                value={historyDateFilter}
                onChange={(e) => setHistoryDateFilter(e.target.value)}
                className="min-h-[40px] rounded-xl border border-[#EBD8C3] bg-white px-3 py-1.5 text-xs sm:text-sm font-bold text-[#3D322C]"
              />
              {historyDateFilter && (
                <button
                  type="button"
                  onClick={() => setHistoryDateFilter('')}
                  className="min-h-[40px] rounded-xl border border-[#EBD8C3] bg-white hover:bg-[#FAF1E6] px-3 py-1.5 text-xs font-bold text-[#5E4E45] cursor-pointer"
                >
                  {lang === 'th' ? 'แสดงทุกวัน' : 'All Dates'}
                </button>
              )}
            </div>
          </div>

          {historyGroups.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#DFD2C3] bg-white p-10 text-center text-sm font-semibold text-[#7B695F]">
              {lang === 'th'
                ? 'ยังไม่มีประวัติกิจกรรมในวันที่เลือกค่ะ'
                : 'No Mystery Board history found for this date.'}
            </div>
          ) : (
            <div className="space-y-6">
              {historyGroups.map(([dateKey, boards]) => (
                <div key={dateKey} className="space-y-3">
                  <div className="flex items-center gap-2 text-sm sm:text-base font-extrabold text-[#3D322C] border-b border-[#EFE6DC] pb-2">
                    <span>🗓️ {formatThaiDateLabel(dateKey, lang)}</span>
                    <span className="text-xs font-semibold text-[#7B695F]">
                      ({boards.length} {lang === 'th' ? 'กิจกรรม' : 'event(s)'})
                    </span>
                  </div>

                  <div className="space-y-3">
                    {boards.map((board) => {
                      const openedCards = board.cards.filter((c) => c.opened);
                      const modeMeta = getModeMeta(board.mode, lang);
                      return (
                        <div
                          key={board.id}
                          className="rounded-2xl border border-[#EBD8C3] bg-white p-4 space-y-3"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                                <span className={`rounded-lg border px-2 py-0.5 ${modeMeta.badgeCls}`}>
                                  {modeMeta.emoji} {modeMeta.title}
                                </span>
                                <span className="text-[#6E5C52] tabular-nums">
                                  เปิดแล้ว {openedCards.length}/{board.cards.length} ป้าย
                                </span>
                              </div>
                              <h3 className="text-base sm:text-lg font-extrabold text-[#3D322C]">
                                {board.title}
                              </h3>
                            </div>

                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedBoardId(board.id);
                                  setActiveTab('play');
                                }}
                                className="min-h-[38px] rounded-xl bg-[#D4F0F0] hover:bg-[#BBE5E1] px-3.5 py-1.5 text-xs font-extrabold text-[#114A42] cursor-pointer"
                              >
                                🎮 {lang === 'th' ? 'เปิดกระดานนี้' : 'Open Board'}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  requireAdmin(() => {
                                    onDeleteBoard(board.id);
                                  })
                                }
                                className="min-h-[38px] rounded-xl bg-[#FFE4E6] hover:bg-[#FECDD3] px-3 py-1.5 text-xs font-bold text-[#9F1239] cursor-pointer"
                              >
                                🗑️ ลบ
                              </button>
                            </div>
                          </div>

                          {openedCards.length > 0 && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                              {openedCards.map((c) => (
                                <div
                                  key={c.id}
                                  className="rounded-xl border border-[#EFE6DC] bg-[#FFFDF9] px-3 py-2 text-xs space-y-0.5"
                                >
                                  <div className="flex items-center justify-between font-extrabold text-[#3D322C]">
                                    <span>
                                      #{c.cardNumber} · {c.openedByName}
                                    </span>
                                    <span>{c.rewardEmoji}</span>
                                  </div>
                                  <div className="font-semibold text-[#5E4E45] truncate">
                                    {c.rewardLabel}
                                  </div>
                                  {board.mode === 'C' && (c.starsAmount ?? 0) > 0 && (
                                    <div className="text-[11px] font-bold text-[#114A42]">
                                      {c.starsAwarded
                                        ? `✅ ส่ง +${c.starsAmount} ⭐ เข้าโปรไฟล์น้อง${c.starsAwardedToKidName}`
                                        : '⏳ รอกดส่งดาวเข้าโปรไฟล์'}
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* ===================================================================== */}
      {/* MODAL: 3D CARD FLIP -> HINT -> REVEAL -> CONFETTI -> MODE C STARS     */}
      {/* ===================================================================== */}
      {activeBoard && activeModalCard && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-[#241D19]/65 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl max-h-[92dvh] overflow-y-auto rounded-[32px] border-4 border-[#F2BAC7] bg-[#FFFDF9] p-5 sm:p-7 pastel-shadow space-y-5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-extrabold text-[#8A2945]">
                🎴 {activeBoard.title} · ป้ายหมายเลข #{activeModalCard.cardNumber}
              </div>
              <button
                type="button"
                onClick={() => setActiveCardId(null)}
                className="min-h-[38px] min-w-[38px] rounded-full bg-[#FADADD] hover:bg-[#F5C0CB] text-[#3D322C] font-extrabold cursor-pointer"
                aria-label="Close"
              >
                ✕
              </button>
            </div>

            {/* 3D Flip Card Stage */}
            <div className="mystery-perspective w-full">
              <div
                className={`mystery-preserve-3d relative w-full min-h-[240px] sm:min-h-[270px] ${
                  isCardFlipped ? 'mystery-rotate-y-180' : ''
                }`}
              >
                {/* Card Front (Before Flip) */}
                <div className="mystery-backface-hidden absolute inset-0 rounded-[26px] border-4 border-[#F2BAC7] bg-gradient-to-br from-[#FADADD] via-[#FFF5BA] to-[#D4F0F0] flex flex-col items-center justify-center p-6 text-center shadow-md">
                  <div className="text-6xl font-black text-[#8A2945] tabular-nums">
                    #{activeModalCard.cardNumber}
                  </div>
                  <div className="text-lg font-extrabold text-[#3D322C] mt-2">
                    กำลังพลิกแผ่นป้าย...
                  </div>
                </div>

                {/* Card Back (Flipped: Hint or Revealed Reward) */}
                <div
                  className={`mystery-backface-hidden mystery-rotate-y-180 w-full min-h-[240px] sm:min-h-[270px] rounded-[26px] border-4 p-6 flex flex-col items-center justify-center text-center gap-3 shadow-md ${
                    modalStep === 'revealed'
                      ? activeModalCard.isGrandPrize
                        ? 'border-[#F59E0B] bg-gradient-to-br from-[#FFFBEB] via-[#FEF3C7] to-[#FDE68A]'
                        : 'border-[#7CC6B8] bg-gradient-to-br from-[#F0FAF8] via-[#FFFDF9] to-[#FFF5BA]'
                      : 'border-[#C8B7EB] bg-gradient-to-br from-[#F6F2FC] via-[#FFFDF9] to-[#FFF5F7]'
                  }`}
                >
                  {modalStep === 'hint' ? (
                    <>
                      <div className="text-xs sm:text-sm font-extrabold text-[#5B4782]">
                        💡 คำใบ้ประจำป้ายหมายเลข #{activeModalCard.cardNumber}
                      </div>
                      <div className="text-xl sm:text-3xl font-extrabold text-[#3D322C] leading-snug max-w-lg">
                        “{activeModalCard.hint}”
                      </div>
                      <div className="text-xs font-semibold text-[#7B695F]">
                        เลือกชื่อผู้เปิดป้ายด้านล่าง แล้วกดปุ่ม “เฉลยรางวัล” เพื่อลุ้นผลพร้อมกัน!
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="text-5xl sm:text-6xl">{activeModalCard.rewardEmoji}</div>
                      <div className="text-xs sm:text-sm font-extrabold text-[#114A42]">
                        🎉 เฉลยรางวัลป้าย #{activeModalCard.cardNumber}
                      </div>
                      <div className="text-2xl sm:text-4xl font-black text-[#3D322C] leading-tight">
                        {activeModalCard.rewardLabel}
                      </div>
                      <div className="rounded-2xl bg-white/90 border border-[#EBD8C3] px-4 py-1.5 text-sm font-extrabold text-[#5E4E45]">
                        👤 เปิดโดย: {activeModalCard.openedByName || 'ผู้ร่วมสนุก'}
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Action Area Below Card */}
            {modalStep === 'hint' ? (
              <div className="space-y-4">
                <div className="rounded-2xl border border-[#EBD8C3] bg-white p-4 space-y-2.5">
                  <label className="block text-xs sm:text-sm font-extrabold text-[#3D322C]">
                    👤 {lang === 'th' ? 'ใครเป็นผู้เปิดแผ่นป้ายนี้?' : 'Who is opening this card?'}
                  </label>

                  {activeBoard.players.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
                      {activeBoard.players.map((p) => {
                        const alreadyOpened = activeBoard.cards.some(
                          (c) => c.opened && c.openedByPlayerId === p.id
                        );
                        const active = modalOpenerPlayerId === p.id;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => handleSelectModalOpener(p.id)}
                            className={`rounded-xl border-2 px-3 py-1.5 text-xs sm:text-sm font-bold cursor-pointer transition-colors ${
                              active
                                ? 'border-[#3D322C] bg-[#FFF5BA] text-[#3D322C]'
                                : alreadyOpened
                                ? 'border-[#EBD8C3] bg-[#F5F1EC] text-[#7B695F] opacity-75'
                                : 'border-[#EBD8C3] bg-white hover:bg-[#FAF1E6] text-[#3D322C]'
                            }`}
                          >
                            {p.emoji} {p.name} {alreadyOpened ? '(เปิดแล้ว)' : ''}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {activeBoard.mode !== 'A' && (
                    <input
                      type="text"
                      value={modalCustomGuestName}
                      onChange={(e) => {
                        setModalCustomGuestName(e.target.value);
                        if (e.target.value.trim()) setModalOpenerPlayerId('');
                      }}
                      placeholder="หรือพิมพ์ชื่อผู้เปิดป้าย (กรณีไม่ได้อยู่ในรายชื่อ)..."
                      className="w-full min-h-[40px] rounded-xl border border-[#EBD8C3] px-3 text-sm font-semibold"
                    />
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleRevealCardReward}
                  className="w-full min-h-[54px] rounded-2xl bg-[#3D322C] hover:bg-[#241D19] text-white text-lg font-extrabold cursor-pointer shadow-md transition-transform active:scale-[0.98]"
                >
                  ✨ {lang === 'th' ? 'เฉลยรางวัล!' : 'Reveal Reward!'}
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {/* Mode C Automatic Star Transfer Box */}
                {activeBoard.mode === 'C' &&
                  activeModalCard.rewardType === 'stars' &&
                  (activeModalCard.starsAmount ?? 0) > 0 && (
                    <div className="rounded-2xl border-2 border-[#34D399] bg-[#ECFDF5] p-4 space-y-3">
                      <div className="text-sm sm:text-base font-extrabold text-[#064E3B]">
                        ⭐ เชื่อมต่อระบบดาวสะสมความดี (โหมด C)
                      </div>
                      {activeModalCard.starsAwarded ? (
                        <div className="rounded-xl bg-white border border-[#A7F3D0] p-3 text-sm font-extrabold text-[#047857]">
                          ✅ ส่ง +{activeModalCard.starsAmount} ⭐ เข้าช่อง “ดาวพิเศษจากพี่เลี้ยง (Manual Mentor Bonus)” ให้น้อง{activeModalCard.starsAwardedToKidName} เรียบร้อยแล้ว!
                        </div>
                      ) : (
                        <>
                          <div className="space-y-1.5">
                            <label className="block text-xs font-bold text-[#065F46]">
                              เลือกโปรไฟล์น้องที่จะรับ +{activeModalCard.starsAmount} ดาว เข้าช่อง Manual Mentor Bonus:
                            </label>
                            <select
                              value={modalTargetKidId}
                              onChange={(e) => setModalTargetKidId(e.target.value)}
                              className="w-full min-h-[44px] rounded-xl border border-[#6EE7B7] bg-white px-3 text-sm font-bold text-[#3D322C]"
                            >
                              <option value="">-- เลือกชื่อน้องในฐานข้อมูล --</option>
                              {kids.map((k) => (
                                <option key={k.id} value={k.id}>
                                  {k.emoji} น้อง{k.nickname} ({k.fullName}) · ปัจจุบัน {k.stars} ⭐
                                </option>
                              ))}
                            </select>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleSendModeCStars(activeModalCard, modalTargetKidId)}
                            className="w-full min-h-[48px] rounded-2xl bg-[#059669] hover:bg-[#047857] text-white text-sm sm:text-base font-extrabold cursor-pointer shadow-sm"
                          >
                            ⭐ กดส่งดาวเข้าโปรไฟล์น้อง (+{activeModalCard.starsAmount} ⭐)
                          </button>
                        </>
                      )}
                    </div>
                  )}

                <button
                  type="button"
                  onClick={() => setActiveCardId(null)}
                  className="w-full min-h-[46px] rounded-2xl border border-[#EBD8C3] bg-white hover:bg-[#FAF1E6] text-sm sm:text-base font-extrabold text-[#3D322C] cursor-pointer"
                >
                  {lang === 'th' ? 'กลับไปหน้ากระดาน' : 'Back to Board'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: ADD LATE PLAYER DURING GAME                                    */}
      {/* ===================================================================== */}
      {latePlayerModalOpen && activeBoard && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-[#241D19]/55 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-[28px] border-4 border-[#8FD4C6] bg-[#FFFDF9] p-5 sm:p-6 pastel-shadow space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-lg font-extrabold text-[#114A42]">
                  ➕ เพิ่มผู้เล่นระหว่างเกม (Add Late Player)
                </h3>
                <p className="text-xs text-[#6E5C52] mt-0.5">
                  ระบบจะสร้างแผ่นป้ายใบใหม่ต่อท้าย และสุ่มสลับเฉพาะป้ายที่ยังไม่ถูกเปิด (ไม่กระทบป้ายที่เปิดไปแล้ว)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLatePlayerModalOpen(false)}
                className="min-h-[34px] min-w-[34px] rounded-full bg-[#FADADD] font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="space-y-3">
              {unaddedMembersForLate.length > 0 && (
                <div className="space-y-1">
                  <label className="text-xs font-bold text-[#5E4E45]">
                    เลือกจากรายชื่อในฐานข้อมูล (ที่ยังไม่ได้ลงเล่น):
                  </label>
                  <select
                    value={lateDbMemberId}
                    onChange={(e) => {
                      setLateDbMemberId(e.target.value);
                      if (e.target.value) setLateCustomName('');
                    }}
                    className="w-full min-h-[42px] rounded-xl border border-[#EBD8C3] bg-white px-3 text-sm font-bold"
                  >
                    <option value="">-- หรือพิมพ์ชื่อคนนอกด้านล่าง --</option>
                    {unaddedMembersForLate.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.emoji} {m.nickname} ({m.role})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {!lateDbMemberId && (
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={lateCustomEmoji}
                    onChange={(e) => setLateCustomEmoji(e.target.value)}
                    className="w-14 min-h-[42px] rounded-xl border border-[#EBD8C3] bg-white text-center text-lg"
                  />
                  <input
                    type="text"
                    value={lateCustomName}
                    onChange={(e) => setLateCustomName(e.target.value)}
                    placeholder="พิมพ์ชื่อผู้เล่นที่มาเพิ่ม..."
                    className="flex-1 min-h-[42px] rounded-xl border border-[#EBD8C3] bg-white px-3 text-sm font-bold"
                  />
                </div>
              )}

              {activeBoard.mode === 'A' && (
                <div className="space-y-1">
                  <label className="text-xs font-bold text-[#5E4E45]">
                    คำใบ้ประจำตัวผู้เล่นใหม่ (โชว์ก่อนเฉลยชื่อ):
                  </label>
                  <input
                    type="text"
                    value={lateModeAHint}
                    onChange={(e) => setLateModeAHint(e.target.value)}
                    placeholder="เช่น มาช้าแต่มานะ ใส่เสื้อสีฟ้า..."
                    className="w-full min-h-[42px] rounded-xl border border-[#EBD8C3] bg-white px-3 text-sm font-medium"
                  />
                </div>
              )}

              {activeBoard.mode === 'B' && (
                <div className="rounded-2xl border border-[#FDE68A] bg-[#FFFDF5] p-3 space-y-2">
                  <label className="text-xs font-bold text-[#78350F]">
                    ข้อความ/รางวัลสำหรับแผ่นป้ายใบใหม่ (โหมด B):
                  </label>
                  <select
                    value={lateModeBKind}
                    onChange={(e) =>
                      setLateModeBKind(e.target.value as 'consolation' | 'grand_prize')
                    }
                    className="w-full min-h-[38px] rounded-xl border border-[#FCD34D] bg-white px-3 text-xs font-bold"
                  >
                    <option value="consolation">💌 คำอวยพร / รางวัลปลอบใจ</option>
                    <option value="grand_prize">🏆 ของขวัญใหญ่เพิ่ม</option>
                  </select>
                  <input
                    type="text"
                    value={lateModeBLabel}
                    onChange={(e) => setLateModeBLabel(e.target.value)}
                    className="w-full min-h-[38px] rounded-xl border border-[#FCD34D] bg-white px-3 text-xs font-bold"
                  />
                  <input
                    type="text"
                    value={lateModeBHint}
                    onChange={(e) => setLateModeBHint(e.target.value)}
                    placeholder="คำใบ้ก่อนเฉลย..."
                    className="w-full min-h-[38px] rounded-xl border border-[#FCD34D] bg-white px-3 text-xs"
                  />
                </div>
              )}

              {activeBoard.mode === 'C' && (
                <div className="rounded-2xl border border-[#A7F3D0] bg-[#F4FCF9] p-3 space-y-2">
                  <label className="text-xs font-bold text-[#064E3B]">
                    รางวัลสำหรับแผ่นป้ายใบใหม่ (โหมด C):
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={lateModeCKind}
                      onChange={(e) => {
                        const k = e.target.value as 'stars' | 'bonus';
                        setLateModeCKind(k);
                        setLateModeCLabel(k === 'stars' ? `+${lateModeCStars} ดาว` : 'สิทธิ์พิเศษ');
                      }}
                      className="min-h-[38px] rounded-xl border border-[#6EE7B7] bg-white px-2.5 text-xs font-bold"
                    >
                      <option value="stars">⭐ รางวัลดาว</option>
                      <option value="bonus">🎁 โบนัสพิเศษ</option>
                    </select>
                    {lateModeCKind === 'stars' ? (
                      <input
                        type="number"
                        min={1}
                        max={50}
                        value={lateModeCStars}
                        onChange={(e) => {
                          const s = Math.max(1, Number(e.target.value) || 1);
                          setLateModeCStars(s);
                          setLateModeCLabel(`+${s} ดาว`);
                        }}
                        className="min-h-[38px] rounded-xl border border-[#6EE7B7] bg-white px-2.5 text-sm font-extrabold tabular-nums"
                      />
                    ) : (
                      <input
                        type="text"
                        value={lateModeCLabel}
                        onChange={(e) => setLateModeCLabel(e.target.value)}
                        placeholder="ชื่อโบนัส..."
                        className="min-h-[38px] rounded-xl border border-[#6EE7B7] bg-white px-2.5 text-xs font-bold"
                      />
                    )}
                  </div>
                  <input
                    type="text"
                    value={lateModeCHint}
                    onChange={(e) => setLateModeCHint(e.target.value)}
                    placeholder="คำใบ้ก่อนเฉลย..."
                    className="w-full min-h-[38px] rounded-xl border border-[#6EE7B7] bg-white px-3 text-xs"
                  />
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setLatePlayerModalOpen(false)}
                className="min-h-[42px] rounded-xl border border-[#EBD8C3] bg-white px-4 text-xs font-bold text-[#5E4E45] cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={handleConfirmAddLatePlayer}
                className="min-h-[42px] rounded-xl bg-[#114A42] hover:bg-[#0D3A34] text-white px-5 text-xs sm:text-sm font-extrabold cursor-pointer"
              >
                ➕ เพิ่มป้ายใหม่ & สุ่มสลับป้ายที่ยังไม่เปิด
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: ADMIN PIN UNLOCK                                               */}
      {/* ===================================================================== */}
      {adminPinModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#241D19]/55 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleVerifyAdminPin(adminPinInput);
            }}
            className="w-full max-w-sm rounded-[28px] border-4 border-[#F2BAC7] bg-[#FFFDF9] p-6 pastel-shadow space-y-4 text-center"
          >
            <div className="text-3xl">🔑</div>
            <h3 className="text-lg font-extrabold text-[#3D322C]">
              {lang === 'th' ? 'ยืนยันรหัส PIN แอดมิน / พี่เลี้ยง' : 'Admin / Staff PIN Required'}
            </h3>
            <p className="text-xs text-[#6E5C52]">
              {lang === 'th'
                ? 'กรอกรหัส PIN 4 หลักของพี่เลี้ยง ผู้จัดการ หรือผู้สร้าง เพื่อสร้างกระดาน เพิ่มผู้เล่น หรือกดส่งดาวเข้าโปรไฟล์น้อง'
                : 'Enter a 4-digit Staff, Manager, or Creator PIN.'}
            </p>
            <input
              type="password"
              inputMode="numeric"
              maxLength={4}
              autoFocus
              disabled={pinGuard.isLocked}
              value={adminPinInput}
              onChange={(e) => {
                const digits = e.target.value.replace(/\D/g, '').slice(0, 4);
                setAdminPinInput(digits);
                if (digits.length === 4) {
                  handleVerifyAdminPin(digits);
                }
              }}
              placeholder="••••"
              className="w-full rounded-2xl border-2 border-[#EBD8C3] bg-white py-3 text-center text-2xl tracking-[0.4em] font-extrabold"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setAdminPinModalOpen(false);
                  setPendingAdminAction(null);
                }}
                className="flex-1 min-h-[42px] rounded-xl border border-[#EBD8C3] bg-white text-xs font-bold text-[#5E4E45] cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                className="flex-1 min-h-[42px] rounded-xl bg-[#3D322C] text-white text-xs font-extrabold cursor-pointer"
              >
                ยืนยัน
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
