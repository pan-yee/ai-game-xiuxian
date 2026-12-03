import type {
  Direction,
  ElementType,
  GridSlot,
  PayloadHit,
  PulseEvaluation,
  PulseLink,
} from '../types';
import { getItemById } from '../data/items';

export const BAGUA_LAYOUT: { name: string; symbol: string; element: ElementType }[] = [
  { name: '巽·木', symbol: '☴', element: 'WOOD' },
  { name: '离·火', symbol: '☲', element: 'FIRE' },
  { name: '坤·土', symbol: '☷', element: 'EARTH' },
  { name: '震·雷', symbol: '☳', element: 'WOOD' },
  { name: '中宫·镜枢', symbol: '☯', element: 'VOID' },
  { name: '兑·金', symbol: '☱', element: 'METAL' },
  { name: '艮·山', symbol: '☶', element: 'EARTH' },
  { name: '坎·水', symbol: '☵', element: 'WATER' },
  { name: '乾·天', symbol: '☰', element: 'METAL' },
];

// 五行相生: 木生火 火生土 土生金 金生水 水生木
export const ELEMENT_GENERATES: Record<ElementType, ElementType | null> = {
  WOOD: 'FIRE',
  FIRE: 'EARTH',
  EARTH: 'METAL',
  METAL: 'WATER',
  WATER: 'WOOD',
  VOID: null,
};

// 五行相克: 木克土 土克水 水克火 火克金 金克木
export const ELEMENT_CLASHES: Record<ElementType, ElementType | null> = {
  WOOD: 'EARTH',
  EARTH: 'WATER',
  WATER: 'FIRE',
  FIRE: 'METAL',
  METAL: 'WOOD',
  VOID: null,
};

const DIR_ORDER: Direction[] = ['TOP', 'RIGHT', 'BOTTOM', 'LEFT'];

export function rotateDirection(dir: Direction, rotationDeg: number): Direction {
  const steps = ((Math.round(rotationDeg / 90) % 4) + 4) % 4;
  return DIR_ORDER[(DIR_ORDER.indexOf(dir) + steps) % 4];
}

export function stepGrid(row: number, col: number, dir: Direction): [number, number] {
  if (dir === 'TOP') return [row - 1, col];
  if (dir === 'RIGHT') return [row, col + 1];
  if (dir === 'BOTTOM') return [row + 1, col];
  return [row, col - 1];
}

export function createInitialGrid(): GridSlot[] {
  return BAGUA_LAYOUT.map((cell, index) => ({
    index,
    row: Math.floor(index / 3),
    col: index % 3,
    trigramName: cell.name,
    trigramSymbol: cell.symbol,
    slotElement: cell.element,
    itemId: index === 4 ? 'jiantian_core' : null,
    rotation: 0,
    locked: index === 4,
  }));
}

export interface EvalContext {
  corruption: number;
  truthRevealed: boolean;
  generation: number;
  debtAmount: number;
  traits: string[];
  stageBonusMult: number; // from trick actions or madness boosts
  defaultedCount: number;
}

export function computeSlotSynergy(
  itemElem: ElementType,
  slotElem: ElementType,
  hasFireSurge: boolean
): { mult: number; label: string; kind: 'gen' | 'same' | 'void' | 'clash' | 'neutral' } {
  if (itemElem === 'VOID' || slotElem === 'VOID') {
    return { mult: 1.35, label: '镜枢×1.35', kind: 'void' };
  }
  if (ELEMENT_GENERATES[slotElem] === itemElem || ELEMENT_GENERATES[itemElem] === slotElem) {
    const bonus = hasFireSurge && (itemElem === 'FIRE' || itemElem === 'WOOD' || slotElem === 'FIRE') ? 0.25 : 0;
    const mult = Number((1.5 + bonus).toFixed(2));
    return { mult, label: `相生×${mult}`, kind: 'gen' };
  }
  if (itemElem === slotElem) {
    return { mult: 1.25, label: '同气×1.25', kind: 'same' };
  }
  if (ELEMENT_CLASHES[slotElem] === itemElem) {
    return { mult: 0.75, label: '相克×0.75', kind: 'clash' };
  }
  return { mult: 1.0, label: '', kind: 'neutral' };
}

export function computeMadnessProbability(corruption: number, mirrorResistance: number): number {
  if (corruption <= 60) return 0;
  const raw = Math.pow((corruption - 60) / 40, 1.8);
  return Math.max(0, Math.min(0.92, raw - mirrorResistance));
}

export function evaluateBaguaBoard(slots: GridSlot[], ctx: EvalContext): PulseEvaluation {
  const hasTrait = (id: string) => ctx.traits.includes(id);
  const hasFireSurge = hasTrait('fire_surge');
  const hasPaperPoison = hasTrait('paper_poison');
  const hasKarmaCrit = hasTrait('karma_crit');
  const hasThunderBone = hasTrait('thunder_bone');
  const hasVoidRes = hasTrait('void_resonance');
  const hasDebtMaster = hasTrait('debt_master');

  const corruptionMultiplier = 1 + 1.5 * Math.pow(Math.max(0, Math.min(100, ctx.corruption)) / 100, 2);
  const truthMultiplier = ctx.truthRevealed ? 1.3 : 1.0;

  // Logarithmic ancestor convergence prevents runaway infinite inflation while keeping progression juicy
  const genLogBoost = 1 + 0.36 * Math.log(ctx.generation + 1);
  const debtLegacyBoost = hasDebtMaster ? 1 + ctx.defaultedCount * 0.14 : 1.0;
  const karmaBoost = hasKarmaCrit && ctx.corruption >= 45 ? 1.28 : 1.0;
  const clanMultiplier = genLogBoost * debtLegacyBoost * karmaBoost * ctx.stageBonusMult;

  const links: PulseLink[] = [];
  const hits: PayloadHit[] = [];
  let totalDamage = 0;
  let totalShield = 0;
  let deltaCorruption = 0;
  let lifeBurnYears = 0;
  let bonusStones = 0;
  let activeSources = 0;
  let synergyCount = 0;

  // Track which conduits/forbidden triggered this turn & enforce anti-inflation diminishing resonance
  const triggeredEffectSlots = new Set<number>();
  const conduitPasses = new Map<number, number>();
  const payloadPasses = new Map<number, number>();

  const slotAt = (r: number, c: number): GridSlot | null => {
    if (r < 0 || r >= 3 || c < 0 || c >= 3) return null;
    return slots[r * 3 + c];
  };

  for (const srcSlot of slots) {
    if (!srcSlot.itemId) continue;
    const srcItem = getItemById(srcSlot.itemId);
    if (!srcItem || srcItem.category !== 'SOURCE') continue;

    activeSources++;
    const srcSyn = computeSlotSynergy(srcItem.element, srcSlot.slotElement, hasFireSurge);
    if (srcSyn.kind === 'gen' || srcSyn.kind === 'same') synergyCount++;

    deltaCorruption += srcItem.corruptionCost;
    if (srcItem.shieldPower) {
      totalShield += srcItem.shieldPower * (hasPaperPoison ? 1.35 : 1);
    }

    const startEnergy = srcItem.basePower * srcSyn.mult;

    interface QueueNode {
      row: number;
      col: number;
      energy: number;
      depth: number;
      visited: Set<number>;
      passedForbidden: boolean;
    }

    const queue: QueueNode[] = [
      {
        row: srcSlot.row,
        col: srcSlot.col,
        energy: startEnergy,
        depth: 0,
        visited: new Set([srcSlot.index]),
        passedForbidden: false,
      },
    ];

    while (queue.length > 0) {
      const curr = queue.shift()!;
      if (curr.depth >= 4) continue;

      const currSlot = slotAt(curr.row, curr.col)!;
      if (!currSlot.itemId) continue;
      const currItem = getItemById(currSlot.itemId);
      if (!currItem || currItem.outPorts.length === 0) continue;

      // Pre-compute valid outgoing neighbors so splitting energy follows conservation with mild synergy bonus
      const validTargets: { nr: number; nc: number; nextSlot: GridSlot; nextItem: NonNullable<ReturnType<typeof getItemById>> }[] = [];
      for (const rawPort of currItem.outPorts) {
        const dir = rotateDirection(rawPort, currSlot.rotation);
        const [nr, nc] = stepGrid(curr.row, curr.col, dir);
        const nextSlot = slotAt(nr, nc);
        if (!nextSlot || !nextSlot.itemId) continue;
        if (curr.visited.has(nextSlot.index)) continue;
        const nextItem = getItemById(nextSlot.itemId);
        if (!nextItem || nextItem.category === 'SOURCE') continue;
        validTargets.push({ nr, nc, nextSlot, nextItem });
      }

      if (validTargets.length === 0) continue;
      // Splitting across N branches scales each branch by 1 / N^0.55 (rewards multi-branching without combinatorial explosion)
      const splitFactor = 1 / Math.pow(validTargets.length, 0.55);

      for (const { nr, nc, nextSlot, nextItem } of validTargets) {
        const syn = computeSlotSynergy(nextItem.element, nextSlot.slotElement, hasFireSurge);
        if (syn.kind === 'gen' || syn.kind === 'same' || syn.kind === 'void') {
          synergyCount++;
        }

        // Cross-element flow bonus when previous item generates next item
        const flowBonus = ELEMENT_GENERATES[currItem.element] === nextItem.element ? 1.15 : 1.0;
        const branchEnergy = curr.energy * splitFactor;

        links.push({
          fromRow: curr.row,
          fromCol: curr.col,
          toRow: nr,
          toCol: nc,
          element: currItem.element,
          energy: Math.round(branchEnergy),
          hop: curr.depth + 1,
          synergyLabel: syn.label || (flowBonus > 1 ? '流转相生' : undefined),
        });

        const nextVisited = new Set(curr.visited);
        nextVisited.add(nextSlot.index);

        if (nextItem.category === 'CONDUIT' || nextItem.category === 'FORBIDDEN') {
          const prevPasses = conduitPasses.get(nextSlot.index) ?? 0;
          if (prevPasses >= 2) continue; // Cap conduit re-excitation to 2 passes max
          conduitPasses.set(nextSlot.index, prevPasses + 1);
          const passDamping = prevPasses === 0 ? 1.0 : 0.48;

          let conduitMult = nextItem.basePower;

          if (nextItem.specialTag === 'MIRROR_CORE') {
            conduitMult = ctx.truthRevealed ? 1.85 : 1.5;
            if (hasVoidRes) conduitMult += 0.25;
          }
          if (nextItem.specialTag === 'LOAN_BONUS') {
            conduitMult += Math.min(1.1, (ctx.debtAmount / 10000) * 0.22);
            if (!triggeredEffectSlots.has(nextSlot.index)) {
              bonusStones += 22;
            }
          }
          if (nextItem.category === 'FORBIDDEN' && ctx.truthRevealed) {
            conduitMult *= 1.18;
          }

          if (!triggeredEffectSlots.has(nextSlot.index)) {
            triggeredEffectSlots.add(nextSlot.index);
            deltaCorruption += nextItem.corruptionCost;
            if (nextItem.specialTag === 'LIFE_BURN') {
              lifeBurnYears += 2;
            }
            if (nextItem.shieldPower) {
              totalShield += nextItem.shieldPower * (hasPaperPoison ? 1.35 : 1);
            }
          }

          // Logarithmic soft ceiling keeps Gen 5 high-skill combos punchy (4k–12k) without 1-shot numerical collapse
          const rawNext = branchEnergy * conduitMult * Math.pow(syn.mult, 0.72) * flowBonus * passDamping;
          const nextEnergy = rawNext <= 120 ? rawNext : 120 + Math.log1p(rawNext - 120) * 32;
          queue.push({
            row: nr,
            col: nc,
            energy: Math.min(320, nextEnergy),
            depth: curr.depth + 1,
            visited: nextVisited,
            passedForbidden: curr.passedForbidden || nextItem.category === 'FORBIDDEN',
          });
        } else if (nextItem.category === 'PAYLOAD') {
          const prevHits = payloadPasses.get(nextSlot.index) ?? 0;
          if (prevHits >= 3) continue;
          payloadPasses.set(nextSlot.index, prevHits + 1);
          const hitDamping = prevHits === 0 ? 1.0 : prevHits === 1 ? 0.5 : 0.25;

          if (!triggeredEffectSlots.has(nextSlot.index)) {
            triggeredEffectSlots.add(nextSlot.index);
            deltaCorruption += nextItem.corruptionCost;
          }

          let payloadScale = nextItem.basePower / 10;
          if (hasThunderBone && (nextItem.element === 'METAL' || nextItem.specialTag === 'THUNDER_STRIKE')) {
            payloadScale *= 1.28;
          }
          const extraBannerMult =
            nextItem.id === 'soul_banner'
              ? 1 + 0.75 * (Math.max(0, ctx.corruption) / 100)
              : 1.0;

          const hitDamage = Math.round(
            branchEnergy *
              hitDamping *
              payloadScale *
              syn.mult *
              flowBonus *
              corruptionMultiplier *
              truthMultiplier *
              clanMultiplier *
              extraBannerMult
          );

          let hitShield = 0;
          if (nextItem.shieldPower) {
            const shieldBoost = hasPaperPoison ? 1.35 : 1.0;
            hitShield = Math.round(
              (nextItem.shieldPower * hitDamping + branchEnergy * 0.42 * hitDamping) *
                syn.mult *
                shieldBoost *
                (1 + 0.14 * (ctx.generation - 1))
            );
          }

          totalDamage += hitDamage;
          totalShield += hitShield;

          hits.push({
            row: nr,
            col: nc,
            itemId: nextItem.id,
            itemName: nextItem.shortName,
            element: nextItem.element,
            damage: hitDamage,
            shield: hitShield,
            synergyMult: Number((syn.mult * flowBonus).toFixed(2)),
            specialTag: nextItem.specialTag,
            isForbiddenBoosted: curr.passedForbidden || nextItem.rarity === 'FORBIDDEN',
          });

          // Payloads with forwarding ports relay energy on first hit only
          if (prevHits === 0 && nextItem.outPorts.length > 0 && curr.depth < 3) {
            const relayRatio = nextItem.specialTag === 'SPLIT_FORWARD' ? 0.65 : 0.52;
            queue.push({
              row: nr,
              col: nc,
              energy: branchEnergy * relayRatio * syn.mult,
              depth: curr.depth + 1,
              visited: nextVisited,
              passedForbidden: curr.passedForbidden,
            });
          }
        }
      }
    }
  }

  // Fallback baseline strike if the player has no connected source->payload yet so a turn never feels dead
  if (hits.length === 0 && activeSources > 0) {
    const rawFallback = Math.round(18 * activeSources * truthMultiplier * clanMultiplier);
    totalDamage += rawFallback;
  }

  // Mirror calm passive purification
  if (hasTrait('mirror_calm')) {
    deltaCorruption -= 4;
  }

  return {
    totalDamage: Math.round(totalDamage),
    totalShield: Math.round(totalShield),
    deltaCorruption: Math.round(deltaCorruption),
    lifeBurnYears,
    bonusStones,
    activeSources,
    synergyCount,
    corruptionMultiplier: Number(corruptionMultiplier.toFixed(2)),
    truthMultiplier: Number(truthMultiplier.toFixed(2)),
    clanMultiplier: Number(clanMultiplier.toFixed(2)),
    links,
    hits,
  };
}
