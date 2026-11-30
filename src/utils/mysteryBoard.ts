import {
  MysteryBoardCard,
  MysteryBoardEvent,
  MysteryBoardModeCItem,
  MysteryBoardPlayer,
} from '../types/barnhem';

export const DEFAULT_MODE_B_CONSOLATION_POOL: string[] = [
  'คำอวยพร: ขอให้มีความสุข สุขภาพแข็งแรง ตลอดปีนะคะ 🌟',
  'คำอวยพร: ขอให้เรียนเก่ง สนุกกับการเรียนรู้ทุกวัน 📚',
  'รางวัลปลอบใจ: ขนมอร่อยพิเศษ 1 ชิ้น 🍪',
  'คำอวยพร: ขอให้มีรอยยิ้มสดใสในทุกๆ วัน 🌈',
  'รางวัลปลอบใจ: สติ๊กเกอร์แห่งความโชคดี 1 ดวง ✨',
  'คำอวยพร: ขอให้เพื่อนรักและครอบครัวอบอุ่นเสมอ 💖',
  'รางวัลปลอบใจ: กอดอุ่นๆ และคำชมจากพี่เลี้ยง 🤗',
  'คำอวยพร: ขอให้ความฝันของหนูเป็นจริงในเร็ววัน 🚀',
];

export const DEFAULT_MODE_C_PRESETS: Omit<MysteryBoardModeCItem, 'id'>[] = [
  {
    label: '+1 ดาว',
    rewardType: 'stars',
    starsAmount: 1,
    hint: 'มีแสงดาวดวงเล็กๆ ส่องประกายอยู่หลังป้ายนี้ ⭐',
    emoji: '⭐',
    count: 5,
  },
  {
    label: '+3 ดาว',
    rewardType: 'stars',
    starsAmount: 3,
    hint: 'ดาวความดีรวมตัวกัน 3 ดวง รอเข้ากระเป๋าดาวของหนูอยู่! 🌟',
    emoji: '🌟',
    count: 3,
  },
  {
    label: '+5 ดาว',
    rewardType: 'stars',
    starsAmount: 5,
    hint: 'ว้าว! พลังดาวใหญ่พิเศษกำลังส่องแสงจ้ามาก ✨',
    emoji: '💫',
    count: 2,
  },
  {
    label: 'สิทธิ์พิเศษเลือกเมนูอาหาร',
    rewardType: 'bonus',
    hint: 'มีกลิ่นอาหารจานโปรดลอยออกมาจากหลังป้ายนี้! 🍽️',
    emoji: '🍽️',
    count: 2,
  },
];

export function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Generates a strict derangement of players so that target[i].id !== players[i].id
 * for every index i (when players.length >= 2).
 */
export function generateModeADerangement(players: MysteryBoardPlayer[]): MysteryBoardPlayer[] {
  if (players.length <= 1) return [...players];
  if (players.length === 2) {
    return [players[1], players[0]];
  }
  let shuffled = shuffleArray(players);
  // Fix any fixed points deterministically by swapping with another index
  for (let i = 0; i < players.length; i++) {
    if (shuffled[i].id === players[i].id) {
      const swapIdx = (i + 1) % players.length;
      if (shuffled[swapIdx].id !== players[i].id && shuffled[i].id !== players[swapIdx].id) {
        [shuffled[i], shuffled[swapIdx]] = [shuffled[swapIdx], shuffled[i]];
      } else {
        const altIdx = players.findIndex(
          (_, k) =>
            k !== i &&
            shuffled[k].id !== players[i].id &&
            shuffled[i].id !== players[k].id
        );
        if (altIdx !== -1) {
          [shuffled[i], shuffled[altIdx]] = [shuffled[altIdx], shuffled[i]];
        }
      }
    }
  }
  // Safety check in rare edge case
  const hasSelf = shuffled.some((p, idx) => p.id === players[idx].id);
  if (hasSelf) {
    shuffled = [...players.slice(1), players[0]];
  }
  return shuffled;
}

export function buildModeACards(players: MysteryBoardPlayer[]): MysteryBoardCard[] {
  const targets = generateModeADerangement(players);
  return targets.map((target, index) => ({
    id: `mbc_${Date.now()}_${index + 1}_${Math.random().toString(36).slice(2, 6)}`,
    cardNumber: index + 1,
    hint:
      target.hint.trim() ||
      `คำใบ้ลับ: เป็นคนน่ารักในบ้านของเรา (ขึ้นต้นด้วย "${target.name.slice(0, 1)}")`,
    rewardType: 'person_match',
    rewardLabel: target.name,
    rewardEmoji: target.emoji || '🎁',
    targetPlayerId: target.id,
    opened: false,
  }));
}

export function buildModeBCards(params: {
  totalCards: number;
  grandPrizeCount: number;
  grandPrizeTitle: string;
  grandPrizeEmoji: string;
  grandPrizeHint: string;
  consolationPool: string[];
}): MysteryBoardCard[] {
  const total = Math.max(1, Math.min(100, Math.round(params.totalCards)));
  const grandCount = Math.max(0, Math.min(total, Math.round(params.grandPrizeCount)));
  const pool =
    params.consolationPool.filter((s) => s.trim().length > 0).length > 0
      ? params.consolationPool.filter((s) => s.trim().length > 0)
      : DEFAULT_MODE_B_CONSOLATION_POOL;

  const rawItems: Omit<MysteryBoardCard, 'id' | 'cardNumber' | 'opened'>[] = [];

  for (let i = 0; i < grandCount; i++) {
    rawItems.push({
      hint:
        params.grandPrizeHint.trim() ||
        '✨ มีประกายสีทองพิเศษซ่อนอยู่หลังแผ่นป้ายนี้ ลุ้นมาก!',
      rewardType: 'grand_prize',
      rewardLabel: params.grandPrizeTitle.trim() || 'ของขวัญใหญ่ประจำกิจกรรม',
      rewardEmoji: params.grandPrizeEmoji.trim() || '🏆',
      isGrandPrize: true,
    });
  }

  for (let i = 0; i < total - grandCount; i++) {
    const msg = pool[i % pool.length];
    const isSnackOrGift = msg.includes('ปลอบใจ') || msg.includes('ขนม') || msg.includes('สติ๊กเกอร์');
    rawItems.push({
      hint: isSnackOrGift
        ? '🎁 มีของขวัญเล็กๆ หรือความใจดีซ่อนอยู่หลังป้ายนี้!'
        : '💌 มีข้อความอบอุ่นและกำลังใจดีๆ ซ่อนอยู่หลังป้ายนี้!',
      rewardType: 'consolation',
      rewardLabel: msg,
      rewardEmoji: isSnackOrGift ? '🎀' : '💌',
      isGrandPrize: false,
    });
  }

  return shuffleArray(rawItems).map((item, idx) => ({
    ...item,
    id: `mbc_${Date.now()}_${idx + 1}_${Math.random().toString(36).slice(2, 6)}`,
    cardNumber: idx + 1,
    opened: false,
  }));
}

export function buildModeCCards(items: MysteryBoardModeCItem[]): MysteryBoardCard[] {
  const expanded: Omit<MysteryBoardCard, 'id' | 'cardNumber' | 'opened'>[] = [];
  for (const item of items) {
    const count = Math.max(1, Math.min(50, Math.round(item.count || 1)));
    for (let i = 0; i < count; i++) {
      expanded.push({
        hint:
          item.hint.trim() ||
          (item.rewardType === 'stars'
            ? '⭐ หลังป้ายนี้มีดาวสะสมความดีซ่อนอยู่!'
            : '🎉 หลังป้ายนี้มีสิทธิ์พิเศษรอคุณอยู่!'),
        rewardType: item.rewardType,
        rewardLabel: item.label.trim() || (item.rewardType === 'stars' ? `+${item.starsAmount ?? 1} ดาว` : 'โบนัสพิเศษ'),
        rewardEmoji: item.emoji.trim() || (item.rewardType === 'stars' ? '⭐' : '🎁'),
        starsAmount: item.rewardType === 'stars' ? Math.max(1, Math.round(item.starsAmount ?? 1)) : undefined,
      });
    }
  }
  return shuffleArray(expanded).map((item, idx) => ({
    ...item,
    id: `mbc_${Date.now()}_${idx + 1}_${Math.random().toString(36).slice(2, 6)}`,
    cardNumber: idx + 1,
    opened: false,
  }));
}

/**
 * Ensures in Mode A that if `openerPlayerId` opens `cardId`, they never get themselves.
 * If the selected card currently holds `openerPlayerId`, swaps its hidden target payload
 * with another unopened card whose target !== `openerPlayerId`.
 */
export function ensureNoSelfMatchForOpener(
  cards: MysteryBoardCard[],
  cardId: string,
  openerPlayerId: string
): MysteryBoardCard[] {
  const targetCardIdx = cards.findIndex((c) => c.id === cardId);
  if (targetCardIdx === -1) return cards;
  const targetCard = cards[targetCardIdx];
  if (targetCard.rewardType !== 'person_match' || targetCard.targetPlayerId !== openerPlayerId) {
    return cards;
  }

  const swapIdx = cards.findIndex(
    (c, idx) =>
      idx !== targetCardIdx &&
      !c.opened &&
      c.rewardType === 'person_match' &&
      c.targetPlayerId !== openerPlayerId
  );
  if (swapIdx === -1) return cards;

  const updated = [...cards];
  const a = updated[targetCardIdx];
  const b = updated[swapIdx];
  updated[targetCardIdx] = {
    ...a,
    hint: b.hint,
    rewardLabel: b.rewardLabel,
    rewardEmoji: b.rewardEmoji,
    targetPlayerId: b.targetPlayerId,
  };
  updated[swapIdx] = {
    ...b,
    hint: a.hint,
    rewardLabel: a.rewardLabel,
    rewardEmoji: a.rewardEmoji,
    targetPlayerId: a.targetPlayerId,
  };
  return updated;
}

/**
 * Adds a late player during an active game:
 * - Appends the player to `players`
 * - Appends 1 new unopened card at the end
 * - Shuffles ONLY the unopened cards' hidden payloads, leaving all opened cards untouched.
 */
export function addLatePlayerToBoard(
  event: MysteryBoardEvent,
  newPlayer: MysteryBoardPlayer,
  newCardPayload?: {
    rewardType: MysteryBoardCard['rewardType'];
    rewardLabel: string;
    rewardEmoji: string;
    hint: string;
    starsAmount?: number;
    isGrandPrize?: boolean;
  }
): MysteryBoardEvent {
  const nextPlayers = [...event.players, newPlayer];
  const nextCardNumber =
    event.cards.reduce((max, c) => Math.max(max, c.cardNumber), 0) + 1;

  const appendedCard: MysteryBoardCard =
    event.mode === 'A'
      ? {
          id: `mbc_${Date.now()}_${nextCardNumber}_${Math.random().toString(36).slice(2, 6)}`,
          cardNumber: nextCardNumber,
          hint:
            newPlayer.hint.trim() ||
            `คำใบ้ลับ: ผู้เล่นใหม่ที่เพิ่งเข้าร่วม (ขึ้นต้นด้วย "${newPlayer.name.slice(0, 1)}")`,
          rewardType: 'person_match',
          rewardLabel: newPlayer.name,
          rewardEmoji: newPlayer.emoji || '🎁',
          targetPlayerId: newPlayer.id,
          opened: false,
        }
      : {
          id: `mbc_${Date.now()}_${nextCardNumber}_${Math.random().toString(36).slice(2, 6)}`,
          cardNumber: nextCardNumber,
          hint:
            newCardPayload?.hint.trim() ||
            (event.mode === 'C'
              ? '⭐ หลังป้ายนี้มีรางวัลพิเศษรออยู่!'
              : '💌 หลังป้ายนี้มีข้อความดีๆ รอคุณอยู่!'),
          rewardType:
            newCardPayload?.rewardType ??
            (event.mode === 'C' ? 'stars' : 'consolation'),
          rewardLabel:
            newCardPayload?.rewardLabel.trim() ||
            (event.mode === 'C' ? '+1 ดาว' : DEFAULT_MODE_B_CONSOLATION_POOL[0]),
          rewardEmoji:
            newCardPayload?.rewardEmoji.trim() ||
            (event.mode === 'C' ? '⭐' : '🎀'),
          starsAmount:
            newCardPayload?.rewardType === 'stars'
              ? Math.max(1, Math.round(newCardPayload.starsAmount ?? 1))
              : undefined,
          isGrandPrize: Boolean(newCardPayload?.isGrandPrize),
          opened: false,
        };

  const combinedCards = [...event.cards, appendedCard];
  const unopenedIndices: number[] = [];
  const unopenedPayloads: Array<
    Pick<
      MysteryBoardCard,
      'hint' | 'rewardType' | 'rewardLabel' | 'rewardEmoji' | 'targetPlayerId' | 'starsAmount' | 'isGrandPrize'
    >
  > = [];

  combinedCards.forEach((c, idx) => {
    if (!c.opened) {
      unopenedIndices.push(idx);
      unopenedPayloads.push({
        hint: c.hint,
        rewardType: c.rewardType,
        rewardLabel: c.rewardLabel,
        rewardEmoji: c.rewardEmoji,
        targetPlayerId: c.targetPlayerId,
        starsAmount: c.starsAmount,
        isGrandPrize: c.isGrandPrize,
      });
    }
  });

  const shuffledPayloads = shuffleArray(unopenedPayloads);
  const nextCards = [...combinedCards];
  unopenedIndices.forEach((cardIdx, pos) => {
    const p = shuffledPayloads[pos];
    nextCards[cardIdx] = {
      ...nextCards[cardIdx],
      hint: p.hint,
      rewardType: p.rewardType,
      rewardLabel: p.rewardLabel,
      rewardEmoji: p.rewardEmoji,
      targetPlayerId: p.targetPlayerId,
      starsAmount: p.starsAmount,
      isGrandPrize: p.isGrandPrize,
    };
  });

  return {
    ...event,
    status: 'active',
    players: nextPlayers,
    cards: nextCards,
    updatedAt: new Date().toISOString(),
  };
}

let sharedAudioCtx: AudioContext | null = null;
function getAudioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctor();
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume();
  }
  return sharedAudioCtx;
}

export function playMysteryFlipSound(muted = false): void {
  if (muted) return;
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [392, 523.25, 659.25]; // G4 -> C5 -> E5 soft suspense chime
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.065);
      gain.gain.setValueAtTime(0.001, now + idx * 0.065);
      gain.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.065 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.065 + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.065);
      osc.stop(now + idx * 0.065 + 0.25);
    });
  } catch {
    // Ignore audio errors
  }
}

export function playMysteryRevealSound(isBigPrize = true, muted = false): void {
  if (muted) return;
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const freqs = isBigPrize
      ? [523.25, 659.25, 783.99, 1046.5, 1318.5] // C5 E5 G5 C6 E6 fanfare
      : [440, 554.37, 659.25, 880]; // A major warm chime
    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = isBigPrize ? 'sine' : 'triangle';
      const start = now + idx * 0.07;
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.18, start + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.48);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.5);
    });
  } catch {
    // Ignore audio errors
  }
}
