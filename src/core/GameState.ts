import type {
  AncestorOrigin,
  ClanPatriarch,
  CombatLogEntry,
  DaoFruitTrait,
  EnemyIntent,
  GenerationChronicle,
  GridSlot,
  MadnessDilemma,
  MarketOffer,
  MetaProgress,
  MirrorSkinId,
  ModalKind,
  PlaytestSnapshot,
  PulseEvaluation,
  ScreenMode,
  StageConfig,
} from '../types';
import { BAGUA_ITEMS, getItemById } from '../data/items';
import { STAGES } from '../data/stages';
import {
  ANCESTOR_ORIGINS,
  DAO_FRUIT_TRAITS,
  LOAN_RISK_HEADLINES,
  MADNESS_DILEMMAS,
  PATRIARCH_NAMES,
  REALM_NAMES,
} from '../data/traits';
import {
  computeMadnessProbability,
  createInitialGrid,
  evaluateBaguaBoard,
} from './BaguaEngine';
import type { IPlatformBridge } from '../platform/PlatformAdapter';

const META_STORAGE_KEY = 'jianxianlu_meta_v1';

// Mulberry32 deterministic PRNG so playtests and runs can be seeded reproducibly
export class SeededRNG {
  private state: number;
  constructor(seed: number) {
    this.state = seed >>> 0;
  }
  public next(): number {
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  public pick<T>(arr: readonly T[]): T {
    return arr[Math.floor(this.next() * arr.length)];
  }
  public shuffle<T>(arr: readonly T[]): T[] {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }
}

export interface BattleEventCallback {
  onPulseAnimated?: (evalResult: PulseEvaluation) => void;
  onTruthRevealed?: (hotspotId: string, allRevealed: boolean) => void;
  onTrickTriggered?: (stage: StageConfig, dmg: number) => void;
  onEnemyAttack?: (intent: EnemyIntent, hpLoss: number, blocked: number, reflected: number) => void;
  onLoanDefaulted?: (amount: number, headline: string) => void;
  onStateChanged?: () => void;
}

export class GameState {
  public screen: ScreenMode = 'TITLE';
  public modal: ModalKind = 'NONE';
  public seed = 20261203;
  private rng = new SeededRNG(20261203);

  public selectedOriginId = ANCESTOR_ORIGINS[0].id;
  public stageIndex = 0; // 0..14 (and 15+ in Endless Mode)
  public endlessCycle = 0;
  public turn = 1;

  public patriarch!: ClanPatriarch;
  public incense = 100;
  public maxIncense = 140;
  public spiritStones = 90;

  public slots: GridSlot[] = createInitialGrid();
  public inventory: string[] = []; // unplaced items in Artifact Bag
  public selectedBagIndex: number | null = null;

  public traits: string[] = [];
  public chronicles: GenerationChronicle[] = [];
  private currentGenStages: string[] = [];
  private currentGenTruths = 0;
  private currentGenPeakDmg = 0;
  private currentGenStartAge = 46;
  private currentGenTurns = 0;
  public totalDebtsDefaultedRun = 0;
  public defaultedCountRun = 0;
  public totalTruthsPiercedRun = 0;
  public highestDamageRun = 0;

  // Stage combat state
  public enemyHp = 240;
  public enemyMaxHp = 240;
  public enemyShield = 0;
  public revealedHotspotIds = new Set<string>();
  public trickUsed = false;
  public stageBonusMult = 1.0;
  public enemyIntentIndex = 0;
  public reviveUsedThisStage = false;
  public mirrorWipeUsedThisStage = false;
  public extraAscensionPickAvailable = false;
  public ascensionPicksRemaining = 1;

  // Active modals payloads
  public draftChoices: string[] = [];
  public draftRerollUsed = false;
  public marketOffers: MarketOffer[] = [];
  public activeMadness: MadnessDilemma | null = null;
  public ascensionTraitChoices: DaoFruitTrait[] = [];
  public ascensionReason: 'GEN_CLEAR' | 'LIFESPAN_END' | 'HEROIC_FALL' = 'GEN_CLEAR';
  public lastLoanHeadline = '';

  public logs: CombatLogEntry[] = [];
  private logSeq = 1;

  public meta: MetaProgress;
  public callbacks: BattleEventCallback = {};

  constructor(private platform: IPlatformBridge) {
    this.meta = this.loadMeta();
    this.resetToTitle();
  }

  private loadMeta(): MetaProgress {
    const saved = this.platform.loadMeta<MetaProgress>(META_STORAGE_KEY);
    if (saved) return saved;
    return {
      bestStageCleared: 0,
      totalRuns: 0,
      totalVictories: 0,
      totalDebtsDefaulted: 0,
      highestPulseDamage: 0,
      discoveredTruths: [],
      discoveredItems: ['wood_stone', 'lihuo_array', 'mojia_crossbow', 'paper_effigy', 'jiantian_core'],
      unlockedSkins: ['bronze'],
      selectedSkin: 'bronze',
      endlessUnlocked: false,
    };
  }

  public persistMeta(): void {
    // Check automatic skin unlocks
    if (this.meta.discoveredTruths.length >= 5 && !this.meta.unlockedSkins.includes('cinnabar')) {
      this.meta.unlockedSkins.push('cinnabar');
    }
    if (
      (this.meta.totalVictories >= 1 || this.meta.highestPulseDamage >= 2000) &&
      !this.meta.unlockedSkins.includes('thunder')
    ) {
      this.meta.unlockedSkins.push('thunder');
    }
    this.platform.saveMeta(META_STORAGE_KEY, this.meta);
  }

  public setSeed(seed: number): void {
    this.seed = seed >>> 0;
    this.rng = new SeededRNG(this.seed);
  }

  public selectSkin(skin: MirrorSkinId): void {
    if (!this.meta.unlockedSkins.includes(skin)) return;
    this.meta.selectedSkin = skin;
    this.persistMeta();
    this.notify();
  }

  public resetToTitle(): void {
    this.screen = 'TITLE';
    this.modal = 'NONE';
    this.notify();
  }

  public startNewRun(originId = this.selectedOriginId, customSeed?: number): void {
    this.selectedOriginId = originId;
    const origin = ANCESTOR_ORIGINS.find((o) => o.id === originId) ?? ANCESTOR_ORIGINS[0];
    this.setSeed(customSeed ?? (Date.now() & 0x7fffffff));

    this.meta.totalRuns++;
    this.screen = 'PLAYING';
    this.modal = 'NONE';
    this.stageIndex = 0;
    this.endlessCycle = 0;
    this.turn = 1;
    this.currentGenTurns = 0;

    this.incense = origin.startingIncense;
    this.spiritStones = origin.startingStones;
    this.traits = [origin.startingTraitId];
    this.chronicles = [];
    this.totalDebtsDefaultedRun = 0;
    this.defaultedCountRun = 0;
    this.totalTruthsPiercedRun = 0;
    this.highestDamageRun = 0;
    this.lastLoanHeadline = '';
    this.logs = [];

    this.slots = createInitialGrid();
    this.inventory = [];
    this.selectedBagIndex = null;

    // Auto-place starter build in optimal beginner layout so first 3 minutes feel IMMEDIATELY awesome!
    this.placeStarterFormation(origin);

    const maxHp = 140 + (this.traits.includes('mortal_reflect') ? 35 : 0);
    this.patriarch = {
      generation: 1,
      name: origin.title.split(' · ')[0],
      realmName: REALM_NAMES[0],
      hp: maxHp,
      maxHp,
      shield: this.traits.includes('iron_shield') ? 35 : 0,
      age: origin.startingAge,
      maxLifespan: origin.startingMaxLifespan,
      corruption: origin.id === 'mad_paper_crafter' ? 22 : 12,
      debtAmount: 0,
      loanCountThisGen: 0,
      madnessBoost: 1.0,
      reflectRatio: this.traits.includes('mortal_reflect') ? 0.28 : 0.08,
    };
    this.currentGenStartAge = origin.startingAge;
    this.currentGenStages = [];
    this.currentGenTruths = 0;
    this.currentGenPeakDmg = 0;

    origin.startingItems.forEach((id) => this.recordItemDiscovery(id));
    this.loadStage(0);
    this.addLog(
      '鉴天镜灵',
      `第一世开启！拖动左侧【鉴天铜镜】照穿赵执事与金丹真相，点击右侧九宫格旋转/摆放法器连成灵气回路！`,
      'truth'
    );
    this.persistMeta();
    this.notify();
  }

  private placeStarterFormation(origin: AncestorOrigin): void {
    // Default layout: (0,0) Source -> (0,1) Conduit -> (0,2) Payload, and (1,0) Secondary Payload/Conduit
    const items = origin.startingItems;
    if (items[0]) {
      this.slots[0].itemId = items[0];
      this.slots[0].rotation = 0; // wood_stone RIGHT & BOTTOM, fire_stone TOP/RIGHT/LEFT -> feeds (0,1)!
    }
    if (items[1]) {
      this.slots[1].itemId = items[1];
      this.slots[1].rotation = 0; // lihuo RIGHT/BOTTOM, loan_abacus RIGHT/LEFT, karma_nail BOTTOM/RIGHT
    }
    if (items[2]) {
      this.slots[2].itemId = items[2];
      this.slots[2].rotation = 0;
    }
    if (items[3]) {
      this.slots[3].itemId = items[3];
      this.slots[3].rotation = 0;
    }
  }

  public getCurrentStage(): StageConfig {
    const base = STAGES[this.stageIndex % STAGES.length];
    if (this.endlessCycle === 0) return base;
    const scale = Math.pow(1.65, this.endlessCycle);
    return {
      ...base,
      stageId: `E${this.endlessCycle}_${base.stageId}`,
      genTitle: `无尽百世 · 第 ${this.patriarch.generation} 世（轮回+${this.endlessCycle}）`,
      enemyHp: Math.round(base.enemyHp * scale),
      enemyShieldStart: Math.round((base.enemyShieldStart ?? 0) * scale),
      enemyAtk: Math.round(base.enemyAtk * Math.pow(1.25, this.endlessCycle)),
      rewardStones: Math.round(base.rewardStones * 1.3),
      intentCycle: base.intentCycle.map((it) => ({
        ...it,
        damage: Math.round(it.damage * Math.pow(1.25, this.endlessCycle)),
        shieldGain: it.shieldGain ? Math.round(it.shieldGain * scale * 0.7) : undefined,
      })),
    };
  }

  public getCurrentIntent(): EnemyIntent {
    const stage = this.getCurrentStage();
    const raw = stage.intentCycle[this.enemyIntentIndex % stage.intentCycle.length];
    if (raw.type === 'DEBT_COLLECT' && this.patriarch.debtAmount > 0) {
      const penalty = Math.min(85, Math.round(this.patriarch.debtAmount / 45));
      return {
        ...raw,
        damage: raw.damage + penalty,
        desc: `${raw.desc}（含负债惩罚 +${penalty}）`,
      };
    }
    return raw;
  }

  public loadStage(index: number): void {
    this.stageIndex = index;
    const stage = this.getCurrentStage();
    this.enemyMaxHp = stage.enemyHp;
    this.enemyHp = stage.enemyHp;
    this.enemyShield = stage.enemyShieldStart ?? 0;
    this.revealedHotspotIds = new Set<string>();
    this.trickUsed = false;
    this.stageBonusMult = 1.0;
    this.enemyIntentIndex = 0;
    this.reviveUsedThisStage = false;
    this.mirrorWipeUsedThisStage = false;
    this.patriarch.shield = this.traits.includes('iron_shield') ? 35 : 0;

    this.generateMarketOffers();
    this.addLog(
      `第${this.stageIndex + 1}关`,
      `抵达【${stage.sceneName}】！强敌「${stage.enemyName}」现身：${stage.surfacePrompt}`,
      'normal'
    );
    this.notify();
  }

  public isAllTruthRevealed(): boolean {
    const stage = this.getCurrentStage();
    return stage.hotspots.every((h) => this.revealedHotspotIds.has(h.id));
  }

  public getPreviewPulse(): PulseEvaluation {
    return evaluateBaguaBoard(this.slots, {
      corruption: this.patriarch.corruption,
      truthRevealed: this.isAllTruthRevealed(),
      generation: this.patriarch.generation,
      debtAmount: this.patriarch.debtAmount,
      traits: this.traits,
      stageBonusMult: this.stageBonusMult * this.patriarch.madnessBoost,
      defaultedCount: this.defaultedCountRun,
    });
  }

  // --- Mirror Investigation ---

  public revealHotspot(hotspotId: string): boolean {
    if (this.screen !== 'PLAYING' || this.modal !== 'NONE') return false;
    const stage = this.getCurrentStage();
    const hs = stage.hotspots.find((h) => h.id === hotspotId);
    if (!hs || this.revealedHotspotIds.has(hotspotId)) return false;

    const cost = this.traits.includes('incense_spring')
      ? Math.max(4, Math.floor(hs.incenseCost * 0.5))
      : hs.incenseCost;

    if (this.incense < cost) {
      this.addLog('香火不足', `需 ${cost} 点香火清明方可照穿「${hs.label}」，可点击【擦镜补香火】！`, 'danger');
      this.notify();
      return false;
    }

    this.incense = Math.max(0, this.incense - cost);
    this.revealedHotspotIds.add(hotspotId);
    this.totalTruthsPiercedRun++;
    this.currentGenTruths++;

    if (!this.meta.discoveredTruths.includes(hotspotId)) {
      this.meta.discoveredTruths.push(hotspotId);
      this.persistMeta();
    }

    if (this.traits.includes('incense_spring')) {
      this.spiritStones += 45;
      this.enemyShield = Math.max(0, Math.round(this.enemyShield * 0.85));
    }

    const allDone = this.isAllTruthRevealed();
    this.addLog('铜镜照妖', `${hs.innerRevealTitle} ${hs.innerRevealDetail}`, 'truth');
    if (allDone) {
      this.addLog(
        '真相大白',
        `全盘看穿！全阵伤害永久 +30%，中宫镜枢觉醒，已解锁破局绝技【${stage.trickActionName}】！`,
        'gold'
      );
    }

    this.callbacks.onTruthRevealed?.(hotspotId, allDone);
    this.notify();
    return true;
  }

  public triggerTrickAction(): boolean {
    if (this.screen !== 'PLAYING' || this.modal !== 'NONE') return false;
    if (!this.isAllTruthRevealed() || this.trickUsed) return false;

    const stage = this.getCurrentStage();
    this.trickUsed = true;
    let dmg = 0;

    switch (stage.trickEffectType) {
      case 'SHATTER_PILL':
        this.enemyShield = 0;
        dmg = Math.round(this.enemyMaxHp * 0.35);
        this.stageBonusMult *= 1.25;
        break;
      case 'DISMANTLE_CORE':
        this.enemyShield = 0;
        dmg = Math.round(this.enemyMaxHp * 0.3);
        this.spiritStones += 70;
        break;
      case 'ANCESTOR_SACRIFICE':
        dmg = Math.round(this.enemyMaxHp * 0.32);
        this.patriarch.reflectRatio = Math.min(0.85, this.patriarch.reflectRatio * 2);
        this.patriarch.shield += 50;
        break;
      case 'LOAN_DEFAULT':
        dmg = Math.round(this.enemyMaxHp * 0.34);
        this.spiritStones += 400;
        this.patriarch.debtAmount += 50000;
        this.lastLoanHeadline = LOAN_RISK_HEADLINES[0];
        break;
      case 'EXPLOIT_LEDGER':
        this.enemyShield = 0;
        dmg = Math.round(this.enemyMaxHp * 0.28);
        this.spiritStones += 140;
        break;
      case 'PURIFY_CURSE':
        this.enemyShield = 0;
        dmg = Math.round(this.enemyMaxHp * 0.29);
        this.patriarch.corruption = Math.max(0, this.patriarch.corruption - 30);
        break;
      case 'PAPER_POSSESSION':
        dmg = Math.round(this.enemyMaxHp * 0.33);
        this.patriarch.shield += 85;
        break;
      case 'TOXIC_AMBUSH':
        this.enemyShield = 0;
        dmg = Math.round(this.enemyMaxHp * 0.31);
        break;
      case 'BURN_STOMACH':
        dmg = Math.round(this.enemyMaxHp * 0.32);
        this.patriarch.corruption = Math.min(100, this.patriarch.corruption + 10);
        this.stageBonusMult *= 1.35;
        break;
      case 'HARVEST_LIGHTNING':
        dmg = Math.round(this.enemyMaxHp * 0.31);
        this.stageBonusMult *= 1.35;
        break;
      case 'REFRACT_TRIBULATION':
        this.enemyShield = 0;
        dmg = Math.round(this.enemyMaxHp * 0.34);
        break;
      case 'REFLECT_SKY_EYE':
        dmg = Math.round(this.enemyMaxHp * 0.32);
        this.patriarch.hp = Math.min(this.patriarch.maxHp, this.patriarch.hp + 120);
        this.patriarch.corruption = Math.max(0, this.patriarch.corruption - 25);
        break;
      case 'BREACH_GATE':
        this.enemyShield = 0;
        dmg = Math.round(this.enemyMaxHp * 0.31);
        break;
      case 'DRAIN_BLOOD_POOL':
        dmg = Math.round(this.enemyMaxHp * 0.32);
        this.patriarch.shield += 220;
        break;
      case 'REFORGE_HEAVEN':
        this.enemyShield = 0;
        dmg = Math.round(this.enemyMaxHp * 0.34);
        this.patriarch.corruption = 0;
        this.patriarch.shield += 260;
        break;
    }

    this.enemyHp = Math.max(0, this.enemyHp - dmg);
    this.addLog('高能破局', `发动【${stage.trickActionName}】！重创强敌 ${dmg} 点气血！`, 'crit');
    this.callbacks.onTrickTriggered?.(stage, dmg);

    if (this.enemyHp <= 0) {
      this.handleStageCleared();
    } else {
      this.notify();
    }
    return true;
  }

  // --- Bagua Grid Manipulation ---

  public selectBagItem(bagIndex: number | null): void {
    this.selectedBagIndex = bagIndex === this.selectedBagIndex ? null : bagIndex;
    this.notify();
  }

  public clickGridSlot(slotIndex: number): 'PLACED' | 'ROTATED' | 'SWAPPED' | 'REMOVED' | 'LOCKED' {
    const slot = this.slots[slotIndex];
    if (!slot || slot.locked) return 'LOCKED';

    if (this.selectedBagIndex !== null && this.selectedBagIndex < this.inventory.length) {
      const incomingId = this.inventory[this.selectedBagIndex];
      const existingId = slot.itemId;
      this.inventory.splice(this.selectedBagIndex, 1);
      if (existingId) {
        this.inventory.push(existingId);
      }
      slot.itemId = incomingId;
      slot.rotation = 0;
      this.selectedBagIndex = null;
      this.notify();
      return existingId ? 'SWAPPED' : 'PLACED';
    }

    if (slot.itemId) {
      slot.rotation = (slot.rotation + 90) % 360;
      this.notify();
      return 'ROTATED';
    }
    return 'LOCKED';
  }

  public rotateGridSlot(slotIndex: number): boolean {
    const slot = this.slots[slotIndex];
    if (!slot || slot.locked || !slot.itemId) return false;
    slot.rotation = (slot.rotation + 90) % 360;
    this.notify();
    return true;
  }

  public removeGridSlot(slotIndex: number): boolean {
    const slot = this.slots[slotIndex];
    if (!slot || slot.locked || !slot.itemId) return false;
    this.inventory.push(slot.itemId);
    slot.itemId = null;
    slot.rotation = 0;
    this.notify();
    return true;
  }

  public dropBagItemOnSlot(bagIndex: number, slotIndex: number): boolean {
    const slot = this.slots[slotIndex];
    if (!slot || slot.locked || bagIndex < 0 || bagIndex >= this.inventory.length) return false;
    const incomingId = this.inventory[bagIndex];
    const existing = slot.itemId;
    this.inventory.splice(bagIndex, 1);
    if (existing) this.inventory.push(existing);
    slot.itemId = incomingId;
    slot.rotation = 0;
    this.selectedBagIndex = null;
    this.notify();
    return true;
  }

  public moveSlotToSlot(fromIdx: number, toIdx: number): boolean {
    if (fromIdx === toIdx) return false;
    const from = this.slots[fromIdx];
    const to = this.slots[toIdx];
    if (!from || !to || from.locked || to.locked || !from.itemId) return false;
    const tmpId = to.itemId;
    const tmpRot = to.rotation;
    to.itemId = from.itemId;
    to.rotation = from.rotation;
    from.itemId = tmpId;
    from.rotation = tmpRot;
    this.notify();
    return true;
  }

  /** Smart Mirror-Spirit Optimizer: fills open slots from bag and optimizes rotations/positions for high BFS synergy */
  public autoOptimizeBoard(): PulseEvaluation {
    // 1. Pull up to open outer slots from inventory (prioritize Sources -> Conduits/Forbidden -> Payloads)
    const openIndices = this.slots.filter((s) => !s.locked && !s.itemId).map((s) => s.index);
    if (openIndices.length > 0 && this.inventory.length > 0) {
      const priority = { SOURCE: 0, CONDUIT: 1, FORBIDDEN: 2, PAYLOAD: 3 } as const;
      const indexed = this.inventory.map((id, i) => ({
        id,
        i,
        p: priority[getItemById(id)?.category ?? 'PAYLOAD'],
      }));
      indexed.sort((a, b) => a.p - b.p);
      const takeCount = Math.min(openIndices.length, indexed.length);
      const takenOriginalIndices = new Set<number>();
      for (let k = 0; k < takeCount; k++) {
        this.slots[openIndices[k]].itemId = indexed[k].id;
        this.slots[openIndices[k]].rotation = 0;
        takenOriginalIndices.add(indexed[k].i);
      }
      this.inventory = this.inventory.filter((_, idx) => !takenOriginalIndices.has(idx));
      this.selectedBagIndex = null;
    }

    const scoreEval = (ev: PulseEvaluation) =>
      ev.totalDamage + ev.totalShield * 1.15 - Math.max(0, ev.deltaCorruption - 18) * 6;

    // 2. Coordinate-ascent optimization over rotations and pairwise swaps (fast <3ms!)
    const outerIndices = [0, 1, 2, 3, 5, 6, 7, 8];
    const optimizeRotations = () => {
      for (let pass = 0; pass < 2; pass++) {
        for (const idx of outerIndices) {
          const sl = this.slots[idx];
          if (!sl.itemId) continue;
          const it = getItemById(sl.itemId);
          if (!it || it.outPorts.length === 0 || it.outPorts.length === 4) continue;
          let bestRot = sl.rotation;
          let bestScore = scoreEval(this.getPreviewPulse());
          for (const rot of [0, 90, 180, 270]) {
            sl.rotation = rot;
            const sc = scoreEval(this.getPreviewPulse());
            if (sc > bestScore) {
              bestScore = sc;
              bestRot = rot;
            }
          }
          sl.rotation = bestRot;
        }
      }
    };

    optimizeRotations();
    let globalBest = scoreEval(this.getPreviewPulse());

    for (let i = 0; i < outerIndices.length; i++) {
      for (let j = i + 1; j < outerIndices.length; j++) {
        const a = this.slots[outerIndices[i]];
        const b = this.slots[outerIndices[j]];
        if (!a.itemId && !b.itemId) continue;
        const prevAId = a.itemId, prevARot = a.rotation;
        const prevBId = b.itemId, prevBRot = b.rotation;
        a.itemId = prevBId; a.rotation = prevBRot;
        b.itemId = prevAId; b.rotation = prevARot;
        optimizeRotations();
        const sc = scoreEval(this.getPreviewPulse());
        if (sc > globalBest) {
          globalBest = sc;
        } else {
          a.itemId = prevAId; a.rotation = prevARot;
          b.itemId = prevBId; b.rotation = prevBRot;
        }
      }
    }
    optimizeRotations();

    const finalEv = this.getPreviewPulse();
    this.addLog(
      '镜灵推演',
      `已自动推演高连携九宫阵型！当前单轮预计伤害 ${finalEv.totalDamage.toLocaleString()} · 护盾 +${finalEv.totalShield}！`,
      'truth'
    );
    this.notify();
    return finalEv;
  }

  // --- Combat Pulse Resolution ---

  public executePulseTurn(): PulseEvaluation | null {
    if (this.screen !== 'PLAYING' || this.modal !== 'NONE') return null;
    if (this.stageIndex === 0 && !this.isAllTruthRevealed() && this.turn <= 1) {
      this.addLog('铜镜未照', '首关请先拖动铜镜照穿 2 处疑点，识破伪装后再激发八卦阵！', 'danger');
      this.notify();
      return null;
    }

    const evalRes = this.getPreviewPulse();
    this.turn++;
    this.currentGenTurns++;

    // Apply shield & bonus resources
    this.patriarch.shield += evalRes.totalShield;
    this.spiritStones += evalRes.bonusStones;

    // Bone incense grants incense
    const hasBoneIncense = this.slots.some((s) => s.itemId === 'bone_incense');
    if (hasBoneIncense) {
      this.incense = Math.min(this.maxIncense, this.incense + 12);
    }
    if (this.traits.includes('mirror_calm')) {
      this.incense = Math.min(this.maxIncense, this.incense + 8);
    }

    // Apply corruption & lifespan burn
    this.patriarch.corruption = Math.max(
      0,
      Math.min(100, this.patriarch.corruption + evalRes.deltaCorruption)
    );
    const yearsPassed = 3 + evalRes.lifeBurnYears;
    this.patriarch.age += yearsPassed;

    // Damage enemy (PIERCE hits bypass 50% of enemy shield strictly per-hit, not for the whole volley)
    const pierceHitSum = evalRes.hits
      .filter((h) => h.specialTag === 'PIERCE')
      .reduce((sum, h) => sum + h.damage, 0);
    const ratioPierce = evalRes.totalDamage > 0 ? Math.min(1, pierceHitSum / Math.max(1, evalRes.hits.reduce((s, h) => s + h.damage, 0) || evalRes.totalDamage)) : 0;
    const piercePartDmg = Math.round(evalRes.totalDamage * ratioPierce);
    const normalPartDmg = evalRes.totalDamage - piercePartDmg;

    let remainingDmg = evalRes.totalDamage;
    if (this.enemyShield > 0 && remainingDmg > 0) {
      const directBypass = Math.round(piercePartDmg * 0.5);
      const shieldFacing = normalPartDmg + (piercePartDmg - directBypass);
      const absorbed = Math.min(this.enemyShield, shieldFacing);
      this.enemyShield -= absorbed;
      remainingDmg = directBypass + (shieldFacing - absorbed);
      if (this.enemyShield === 0 && this.traits.includes('thunder_bone')) {
        const bonusThunder = Math.round(evalRes.totalDamage * 0.18);
        remainingDmg += bonusThunder;
        this.addLog('紫霄引雷骨', `击穿敌盾触发天雷真伤 +${bonusThunder}！`, 'crit');
      }
    }

    this.enemyHp = Math.max(0, this.enemyHp - remainingDmg);

    // Track records
    if (evalRes.totalDamage > this.currentGenPeakDmg) this.currentGenPeakDmg = evalRes.totalDamage;
    if (evalRes.totalDamage > this.highestDamageRun) this.highestDamageRun = evalRes.totalDamage;
    if (evalRes.totalDamage > this.meta.highestPulseDamage) {
      this.meta.highestPulseDamage = evalRes.totalDamage;
      this.persistMeta();
    }

    this.addLog(
      '九宫齐射',
      `八卦阵爆发 ${evalRes.totalDamage} 伤害${evalRes.totalShield > 0 ? ` · 护盾 +${evalRes.totalShield}` : ''}${evalRes.bonusStones > 0 ? ` · 算盘套现 +${evalRes.bonusStones}灵石` : ''}（寿元+${yearsPassed}年）`,
      evalRes.totalDamage >= 400 ? 'crit' : 'normal'
    );

    this.callbacks.onPulseAnimated?.(evalRes);

    // Check stage victory!
    if (this.enemyHp <= 0) {
      this.handleStageCleared();
      return evalRes;
    }

    // Enemy executes telegraphed intent
    this.resolveEnemyIntent();

    // Check enemy died from reflect damage
    if (this.enemyHp <= 0) {
      this.handleStageCleared();
      return evalRes;
    }

    // Check patriarch death or lifespan end
    if (this.patriarch.hp <= 0 || this.patriarch.age >= this.patriarch.maxLifespan) {
      const reason = this.patriarch.age >= this.patriarch.maxLifespan ? 'LIFESPAN_END' : 'HEROIC_FALL';
      this.handlePatriarchFallOrAscend(reason);
      return evalRes;
    }

    // Check Madness 反噬判定 when corruption > 60
    const resist = this.traits.includes('mirror_calm') ? 0.28 : 0.08;
    const pMad = computeMadnessProbability(this.patriarch.corruption, resist);
    if (pMad > 0 && this.rng.next() < pMad) {
      this.activeMadness = this.rng.pick(MADNESS_DILEMMAS);
      this.modal = 'MADNESS';
      this.addLog('心魔反噬', `心素高达 ${this.patriarch.corruption}%，触发【${this.activeMadness.title}】！`, 'danger');
    }

    this.notify();
    return evalRes;
  }

  private resolveEnemyIntent(): void {
    const intent = this.getCurrentIntent();
    this.enemyIntentIndex++;

    if (intent.shieldGain) {
      this.enemyShield += intent.shieldGain;
    }

    let incoming = intent.damage;
    const blocked = Math.min(this.patriarch.shield, incoming);
    this.patriarch.shield -= blocked;
    incoming -= blocked;

    // Paper poison reflects blocked shield damage!
    let reflected = 0;
    if (blocked > 0 && this.traits.includes('paper_poison')) {
      reflected += Math.round(blocked * 0.85);
    }

    // Karma nail & Mortal Bone reflect!
    const hasKarmaNail = this.slots.some((s) => s.itemId === 'blood_karma_nail');
    const reflectRate = this.patriarch.reflectRatio + (hasKarmaNail ? 0.25 : 0);
    if (intent.damage > 0 && reflectRate > 0) {
      reflected += Math.round(intent.damage * reflectRate);
    }

    if (incoming > 0) {
      this.patriarch.hp = Math.max(0, this.patriarch.hp - incoming);
    }
    if (reflected > 0) {
      this.enemyHp = Math.max(0, this.enemyHp - reflected);
    }

    if (intent.corruption) {
      const immuneFirst = this.traits.includes('iron_shield') && this.enemyIntentIndex === 1;
      if (!immuneFirst) {
        this.patriarch.corruption = Math.min(100, this.patriarch.corruption + intent.corruption);
      }
    }
    if (intent.ageDrain) {
      this.patriarch.age += intent.ageDrain;
    }

    this.addLog(
      '敌方反击',
      `【${intent.label}】造成 ${incoming} 气血伤害${blocked > 0 ? `（护盾格挡 ${blocked}）` : ''}${reflected > 0 ? ` · 反伤 ${reflected}` : ''}`,
      incoming > 35 ? 'danger' : 'normal'
    );
    this.callbacks.onEnemyAttack?.(intent, incoming, blocked, reflected);
  }

  private handleStageCleared(): void {
    const stage = this.getCurrentStage();
    this.currentGenStages.push(stage.stageId);
    this.spiritStones += stage.rewardStones;
    this.incense = Math.min(this.maxIncense, this.incense + stage.rewardIncense);

    const clearedCount = this.stageIndex + 1;
    if (clearedCount > this.meta.bestStageCleared) {
      this.meta.bestStageCleared = clearedCount;
    }

    // Stage 15 Victory!
    if (this.stageIndex === STAGES.length - 1 && this.endlessCycle === 0) {
      this.recordChronicle('五世合镜，一剑碎天，凡骨李氏重铸新天道！', '鉴仙弑天');
      this.meta.totalVictories++;
      this.meta.endlessUnlocked = true;
      this.persistMeta();
      this.screen = 'VICTORY';
      this.modal = 'NONE';
      this.addLog('弑天封神', `恭喜通关五世十五关！《百年世家史记》已自动撰成！`, 'legacy');
      this.notify();
      return;
    }

    // Partial recovery between non-boss stages
    const healRatio = this.traits.includes('elder_longevity') ? 0.55 : 0.36;
    this.patriarch.hp = Math.min(
      this.patriarch.maxHp,
      this.patriarch.hp + Math.round(this.patriarch.maxHp * healRatio)
    );

    // If Generation Boss (stage 3, 6, 9, 12), trigger Generational Ascension (老祖坐化传灯)!
    if (stage.isGenBoss) {
      this.openAscensionModal('GEN_CLEAR');
    } else {
      // Otherwise open 3-Choose-1 Artifact Draft!
      this.openDraftModal();
    }

    this.persistMeta();
    this.notify();
  }

  private handlePatriarchFallOrAscend(reason: 'LIFESPAN_END' | 'HEROIC_FALL'): void {
    // Allow generational relay up to Gen 7 (5 core gens + 2 emergency heirs!) so deaths feel like epic relay moments!
    if (this.patriarch.generation >= 7 && this.endlessCycle === 0) {
      this.recordChronicle('香火断绝，鉴天镜沉寂青牛崖，待后世有缘人重启。', '饮恨仙途');
      this.persistMeta();
      this.screen = 'DEFEAT';
      this.modal = 'NONE';
      this.notify();
      return;
    }

    this.addLog(
      reason === 'LIFESPAN_END' ? '寿元耗尽' : '老祖陨落',
      `第${this.patriarch.generation}世家主「${this.patriarch.name}」将毕生感悟熔入鉴天镜，准备传灯下一世！`,
      'legacy'
    );
    this.openAscensionModal(reason);
    this.notify();
  }

  // --- Draft Modal ---

  private openDraftModal(): void {
    const pool = BAGUA_ITEMS.filter((it) => it.id !== 'jiantian_core');
    const weighted = pool.filter((it) => {
      if (this.stageIndex < 2 && it.rarity === 'EPIC') return this.rng.next() < 0.3;
      return true;
    });
    const shuffled = this.rng.shuffle(weighted.length >= 3 ? weighted : pool);
    this.draftChoices = shuffled.slice(0, 3).map((x) => x.id);
    this.draftRerollUsed = false;
    this.modal = 'DRAFT';
  }

  public rerollDraft(): boolean {
    if (this.modal !== 'DRAFT') return false;
    if (this.draftRerollUsed && this.spiritStones < 35) return false;
    if (this.draftRerollUsed) this.spiritStones -= 35;
    this.draftRerollUsed = true;
    const pool = BAGUA_ITEMS.filter((it) => it.id !== 'jiantian_core');
    this.draftChoices = this.rng.shuffle(pool).slice(0, 3).map((x) => x.id);
    this.notify();
    return true;
  }

  public pickDraftItem(itemId: string | null): void {
    if (this.modal !== 'DRAFT') return;
    if (itemId) {
      this.inventory.push(itemId);
      this.recordItemDiscovery(itemId);
      const it = getItemById(itemId);
      this.addLog('获宝入囊', `将【${it?.name ?? itemId}】收入灵物囊！`, 'gold');
    } else {
      this.spiritStones += 55;
      this.addLog('折现灵石', '放弃法器，换取 55 灵石充实族库。', 'gold');
    }
    this.modal = 'NONE';
    this.advanceToNextStage();
  }

  private advanceToNextStage(): void {
    const nextIdx = this.stageIndex + 1;
    if (nextIdx >= STAGES.length) {
      this.endlessCycle++;
      this.loadStage(0);
    } else {
      this.loadStage(nextIdx);
    }
  }

  // --- Generational Ascension & Debt Default ("人死债消") ---

  public openAscensionModal(reason: 'GEN_CLEAR' | 'LIFESPAN_END' | 'HEROIC_FALL'): void {
    this.ascensionReason = reason;
    const available = DAO_FRUIT_TRAITS.filter((t) => !this.traits.includes(t.id));
    const pool = available.length >= 3 ? available : DAO_FRUIT_TRAITS;
    this.ascensionTraitChoices = this.rng.shuffle(pool).slice(0, 3);
    this.ascensionPicksRemaining = 1;
    this.extraAscensionPickAvailable = true;
    this.modal = 'ASCENSION';
  }

  public unlockDoubleAscensionPick(): void {
    if (this.modal !== 'ASCENSION' || !this.extraAscensionPickAvailable) return;
    this.extraAscensionPickAvailable = false;
    this.ascensionPicksRemaining += 1;
    this.addLog('仙缘托举', '先祖残魂共鸣，本次坐化可额外再铭刻 1 枚永久道果！', 'legacy');
    this.notify();
  }

  public selectAscensionTrait(traitId: string): void {
    if (this.modal !== 'ASCENSION') return;
    const trait = DAO_FRUIT_TRAITS.find((t) => t.id === traitId);
    if (!trait) return;
    if (!this.traits.includes(trait.id)) {
      this.traits.push(trait.id);
    }
    this.ascensionPicksRemaining--;

    if (this.ascensionPicksRemaining > 0) {
      this.ascensionTraitChoices = this.ascensionTraitChoices.filter((t) => t.id !== trait.id);
      if (this.ascensionTraitChoices.length > 0) {
        this.notify();
        return;
      }
    }

    // Perform actual generational handoff + "人死债消"!
    const clearedDebt = this.patriarch.debtAmount;
    if (clearedDebt > 0) {
      this.totalDebtsDefaultedRun += clearedDebt;
      this.defaultedCountRun++;
      this.meta.totalDebtsDefaulted += clearedDebt;
      const headline =
        LOAN_RISK_HEADLINES[Math.min(LOAN_RISK_HEADLINES.length - 1, this.defaultedCountRun - 1)];
      this.lastLoanHeadline = headline;
      this.addLog(
        '人死债消',
        `老祖坐化，名下 ${clearedDebt.toLocaleString()} 灵石仙盟高利贷随风清零！${headline}`,
        'gold'
      );
      this.callbacks.onLoanDefaulted?.(clearedDebt, headline);
    }

    const epitaph =
      clearedDebt >= 2000
        ? `临终狂贷 ${clearedDebt.toLocaleString()} 灵石买空黑市传予后世，次日含笑坐化令仙盟吐血。`
        : this.ascensionReason === 'GEN_CLEAR'
        ? `血战三关镇压仙门诡祸，圆满坐化铭刻【${trait.name}】荫蔽后人。`
        : `油尽灯枯之际自碎气海护住鉴天镜，临终托举【${trait.name}】传灯不绝。`;

    this.recordChronicle(epitaph, trait.name);

    // Spawn next generation heir!
    const nextGen = this.patriarch.generation + 1;
    const genIdx = Math.min(PATRIARCH_NAMES.length - 1, nextGen - 1);
    const heirName = this.rng.pick(PATRIARCH_NAMES[genIdx]);
    const baseMaxHp = 140 + (nextGen - 1) * 58 + (this.traits.includes('mortal_reflect') ? 35 : 0);
    const maxLife = 68 + nextGen * 12 + (this.traits.includes('elder_longevity') ? 18 : 0);

    this.patriarch = {
      generation: nextGen,
      name: heirName,
      realmName: REALM_NAMES[Math.min(REALM_NAMES.length - 1, nextGen - 1)],
      hp: baseMaxHp,
      maxHp: baseMaxHp,
      shield: this.traits.includes('iron_shield') ? 35 : 0,
      age: 18,
      maxLifespan: maxLife,
      corruption: Math.max(8, Math.round(this.patriarch.corruption * 0.35)),
      debtAmount: 0,
      loanCountThisGen: 0,
      madnessBoost: 1.0,
      reflectRatio: this.traits.includes('mortal_reflect') ? 0.28 : 0.08,
    };
    this.currentGenStartAge = 18;
    this.currentGenStages = [];
    this.currentGenTruths = 0;
    this.currentGenPeakDmg = 0;
    this.currentGenTurns = 0;

    // Give a bonus rare artifact when clearing a Generation Boss!
    if (this.ascensionReason === 'GEN_CLEAR') {
      const rarePool = BAGUA_ITEMS.filter((it) => it.id !== 'jiantian_core' && it.rarity !== 'COMMON');
      const gift = this.rng.pick(rarePool);
      this.inventory.push(gift.id);
      this.recordItemDiscovery(gift.id);
      this.addLog(
        '百世传灯',
        `第${nextGen}世家主「${heirName}」执镜继位！继承道果【${trait.name}】并获传世灵物【${gift.name}】！`,
        'legacy'
      );
      this.modal = 'NONE';
      this.advanceToNextStage();
    } else {
      // Mid-stage relay: heir continues fighting current enemy (enemy keeps its remaining HP!)
      this.addLog(
        '薪火相传',
        `第${nextGen}世家主「${heirName}」挺身而出接掌铜镜，承接先祖【${trait.name}】继续血战！`,
        'legacy'
      );
      this.modal = 'NONE';
      this.notify();
    }
    this.persistMeta();
  }

  public voluntaryAscend(): boolean {
    if (this.screen !== 'PLAYING' || this.modal !== 'NONE') return false;
    if (this.patriarch.generation >= 7 && this.endlessCycle === 0) return false;
    if (this.currentGenTurns < 1) {
      this.addLog('根基未稳', '每世家主至少须出阵斗法 1 回合后，方可坐化传世！', 'danger');
      this.notify();
      return false;
    }
    this.openAscensionModal('LIFESPAN_END');
    this.notify();
    return true;
  }

  // --- Madness Dilemma Resolution ---

  public resolveMadnessOption(optionId: string): void {
    if (this.modal !== 'MADNESS' || !this.activeMadness) return;
    const opt = this.activeMadness.options.find((o) => o.id === optionId);
    if (!opt) return;

    switch (opt.tag) {
      case 'CORRUPT_POWER':
        this.patriarch.madnessBoost = Number((this.patriarch.madnessBoost + 0.35).toFixed(2));
        this.patriarch.age += 8;
        this.patriarch.corruption = Math.min(100, this.patriarch.corruption + 10);
        this.addLog('口含天宪', '顺应疯魔！本世全阵威力 +35%，阳寿骤减 8 年！', 'crit');
        break;
      case 'PURIFY_INCENSE':
        if (this.incense >= 25) {
          this.incense -= 25;
          this.patriarch.corruption = Math.max(0, this.patriarch.corruption - 38);
          this.patriarch.hp = Math.min(this.patriarch.maxHp, this.patriarch.hp + 30);
          this.patriarch.shield += 25;
          this.addLog('焚香镇镜', '清心香烟驱散心魔，心素大降 38%！', 'truth');
        } else {
          this.patriarch.corruption = Math.max(0, this.patriarch.corruption - 20);
          this.incense = 0;
          this.addLog('残香镇心', '燃尽余香勉强稳住道心，心素 -20%。', 'normal');
        }
        break;
      case 'SACRIFICE_LIFE':
        if (opt.id === 'burn_years') {
          this.patriarch.age += 6;
          this.patriarch.corruption = Math.max(0, this.patriarch.corruption - 42);
          this.addLog('折寿醒神', '燃烧 6 年阳寿强行压制心素 -42%！', 'normal');
        } else {
          this.patriarch.hp = Math.max(1, this.patriarch.hp - 28);
          this.patriarch.corruption = Math.max(0, this.patriarch.corruption - 28);
          this.spiritStones += 45;
          this.addLog('放血铭镜', '以痛醒神，心素 -28% 并凝得 45 灵石血酬！', 'normal');
        }
        break;
      case 'FORGE_MIRROR':
        this.patriarch.madnessBoost = Number((this.patriarch.madnessBoost + 0.3).toFixed(2));
        this.spiritStones += 60;
        this.patriarch.hp = Math.max(1, this.patriarch.hp - 32);
        this.addLog('逆窃神力', '拽断天穹红线窃得 60 灵石与 +30% 威力！', 'crit');
        break;
    }

    this.activeMadness = null;
    this.modal = 'NONE';
    if (this.patriarch.age >= this.patriarch.maxLifespan) {
      this.handlePatriarchFallOrAscend('LIFESPAN_END');
    } else {
      this.notify();
    }
  }

  // --- Yin-Yang Black Market & Immortal Loan Office ---

  public generateMarketOffers(): void {
    const vip = this.traits.includes('black_market_vip');
    const discount = vip ? 0.75 : 1.0;
    const pool = this.rng.shuffle(BAGUA_ITEMS.filter((it) => it.id !== 'jiantian_core')).slice(0, 4);

    this.marketOffers = pool.map((it, idx) => {
      // 1 of 4 offers is a disguised cursed fake bargain!
      const isFakeTrap = idx === 2;
      return {
        id: `offer_${this.stageIndex}_${idx}`,
        itemId: it.id,
        surfaceName: isFakeTrap ? `特惠·九转极品${it.shortName}` : it.name,
        surfaceDesc: isFakeTrap
          ? '摊主含笑低价甩卖的绝版珍宝，号称买到即赚十倍修为！'
          : it.surfaceDesc,
        price: Math.round((isFakeTrap ? 45 : it.shopCost) * discount),
        isFakeTrap,
        innerTruthWarning: isFakeTrap
          ? '【铜镜照破】黑心假货！内藏尸虫怨毒，买入即心素 +24% 且损血 30！拆穿可白嫖 50 灵石封口费！'
          : `【铜镜验真】真品无假：${it.innerTruthDesc}`,
        inspected: vip && isFakeTrap,
        purchased: false,
      };
    });
  }

  public openMarket(): void {
    if (this.screen !== 'PLAYING' || this.modal !== 'NONE') return;
    this.modal = 'MARKET';
    this.notify();
  }

  public closeModal(): void {
    if (this.modal === 'MARKET' || this.modal === 'CODEX' || this.modal === 'GUIDE') {
      this.modal = 'NONE';
      this.notify();
    }
  }

  public inspectMarketOffer(offerId: string): boolean {
    const offer = this.marketOffers.find((o) => o.id === offerId);
    if (!offer || offer.inspected) return false;
    const cost = this.traits.includes('incense_spring') ? 4 : 8;
    if (this.incense < cost) return false;
    this.incense -= cost;
    offer.inspected = true;
    this.addLog('坊市鉴宝', offer.innerTruthWarning, offer.isFakeTrap ? 'truth' : 'normal');
    this.notify();
    return true;
  }

  public exposeFakeOffer(offerId: string): boolean {
    const offer = this.marketOffers.find((o) => o.id === offerId);
    if (!offer || !offer.inspected || !offer.isFakeTrap || offer.purchased) return false;
    offer.purchased = true;
    this.spiritStones += 55;
    this.addLog('拆穿黑市', `当众砸碎假货摊位！摊主跪赔 55 灵石封口费！`, 'gold');
    this.notify();
    return true;
  }

  public buyMarketOffer(offerId: string): boolean {
    const offer = this.marketOffers.find((o) => o.id === offerId);
    if (!offer || offer.purchased || this.spiritStones < offer.price) return false;
    this.spiritStones -= offer.price;
    offer.purchased = true;

    if (offer.isFakeTrap) {
      this.patriarch.corruption = Math.min(100, this.patriarch.corruption + 24);
      this.patriarch.hp = Math.max(1, this.patriarch.hp - 30);
      this.addLog('买到假货', '大意未照镜！购入尸虫假货，心素 +24%、气血 -30！', 'danger');
    } else {
      this.inventory.push(offer.itemId);
      this.recordItemDiscovery(offer.itemId);
      const it = getItemById(offer.itemId);
      this.addLog('坊市购宝', `耗费 ${offer.price} 灵石购得【${it?.name}】！`, 'gold');
    }
    this.notify();
    return true;
  }

  public buyMarketService(kind: 'HEAL' | 'INCENSE' | 'CLEANSE'): boolean {
    if (kind === 'HEAL' && this.spiritStones >= 50) {
      this.spiritStones -= 50;
      this.patriarch.hp = Math.min(this.patriarch.maxHp, this.patriarch.hp + 70);
      this.addLog('坊市疗伤', '服下真品回春丹，气血回复 +70！', 'normal');
      this.notify();
      return true;
    }
    if (kind === 'INCENSE' && this.spiritStones >= 40) {
      this.spiritStones -= 40;
      this.incense = Math.min(this.maxIncense, this.incense + 45);
      this.addLog('敬献香火', '购入檀香敬镜，香火清明 +45！', 'truth');
      this.notify();
      return true;
    }
    if (kind === 'CLEANSE' && this.spiritStones >= 65) {
      this.spiritStones -= 65;
      this.patriarch.corruption = Math.max(0, this.patriarch.corruption - 32);
      this.addLog('净心法事', '请道观诵经安魂，心素异化 -32%！', 'truth');
      this.notify();
      return true;
    }
    return false;
  }

  public takeImmortalLoan(tier: 'SMALL' | 'MEGA'): boolean {
    if (this.patriarch.loanCountThisGen >= 3) {
      this.addLog('仙盟风控', '本世已达仙盟借贷上限，老祖坐化清零坏账后再借！', 'danger');
      this.notify();
      return false;
    }
    const master = this.traits.includes('debt_master');
    const stonesGain = (tier === 'MEGA' ? 320 : 140) * (master ? 2 : 1);
    const debtAdded = tier === 'MEGA' ? 30000 : 8000;
    const corrAdded = master ? 0 : tier === 'MEGA' ? 12 : 5;

    this.patriarch.loanCountThisGen++;
    this.spiritStones += stonesGain;
    this.patriarch.debtAmount += debtAdded;
    this.patriarch.corruption = Math.min(100, this.patriarch.corruption + corrAdded);
    // MEGA loan pushes age closer to twilight so the "人死债消" strat feels delightfully intentional!
    if (tier === 'MEGA' && this.patriarch.age < this.patriarch.maxLifespan - 6) {
      this.patriarch.age = Math.min(this.patriarch.maxLifespan - 4, this.patriarch.age + 12);
    }

    this.addLog(
      '仙门狂贷',
      `以「${this.patriarch.name}」个人名义借出 ${stonesGain} 灵石（记账高利贷 ${debtAdded.toLocaleString()}），坐化即可人死债消！`,
      'gold'
    );
    this.notify();
    return true;
  }

  // --- Restrained Non-P2W Commercial Blessings (IAA Hooks) ---

  public async useMirrorWipeBlessing(): Promise<boolean> {
    if (this.mirrorWipeUsedThisStage) return false;
    const ok = await this.platform.showRewardedBlessing('mirror_wipe', '擦拭鉴天铜镜补满香火');
    if (!ok) return false;
    this.mirrorWipeUsedThisStage = true;
    this.incense = Math.min(this.maxIncense, this.incense + 50);
    this.addLog('擦镜补香火', '拭去铜镜尘埃，香火清明 +50！', 'truth');
    this.notify();
    return true;
  }

  public async useLastBreathBlessing(): Promise<boolean> {
    if (this.reviveUsedThisStage) return false;
    const ok = await this.platform.showRewardedBlessing('last_breath', '老祖逆天续命一纪');
    if (!ok) return false;
    this.reviveUsedThisStage = true;
    this.patriarch.maxLifespan += 12;
    this.patriarch.hp = Math.min(this.patriarch.maxHp, this.patriarch.hp + Math.round(this.patriarch.maxHp * 0.45));
    this.patriarch.shield += 45;
    this.addLog('逆天续命', '鉴天镜锁住一口先天阳气！寿元上限 +12 年、气血大回并获护盾！', 'legacy');
    this.notify();
    return true;
  }

  public enterEndlessMode(): void {
    this.endlessCycle = 1;
    this.screen = 'PLAYING';
    this.modal = 'NONE';
    this.loadStage(0);
    this.addLog('无尽百世', '踏入【无尽百世】轮回，见证李氏仙族千秋万代！', 'legacy');
    this.notify();
  }

  // --- Utilities ---

  private recordChronicle(epitaph: string, traitName: string): void {
    this.chronicles.push({
      generation: this.patriarch.generation,
      patriarchName: this.patriarch.name,
      realmName: this.patriarch.realmName,
      startAge: this.currentGenStartAge,
      endAge: this.patriarch.age,
      stagesCleared: [...this.currentGenStages],
      truthsPierced: this.currentGenTruths,
      debtDefaulted: this.patriarch.debtAmount,
      peakDamage: this.currentGenPeakDmg,
      engravedTraitName: traitName,
      epitaph,
    });
  }

  private recordItemDiscovery(itemId: string): void {
    if (!this.meta.discoveredItems.includes(itemId)) {
      this.meta.discoveredItems.push(itemId);
    }
  }

  public addLog(tag: string, text: string, tone: CombatLogEntry['tone'] = 'normal'): void {
    this.logs.unshift({ id: this.logSeq++, turn: this.turn, tag, text, tone });
    if (this.logs.length > 40) this.logs.length = 40;
  }

  public getRunGrade(): { grade: string; title: string; color: string } {
    if (this.screen === 'VICTORY') {
      if (this.totalTruthsPiercedRun >= 20 && this.highestDamageRun >= 2500) {
        return { grade: 'S+', title: '鉴仙弑天 · 诡道绝世仙族', color: '#ffd166' };
      }
      if (this.totalDebtsDefaultedRun >= 50000) {
        return { grade: 'S', title: '仙盟噩梦 · 百世赖账仙尊', color: '#f59e0b' };
      }
      return { grade: 'S', title: '凡骨登顶 · 重铸新天道', color: '#38bdf8' };
    }
    if (this.stageIndex >= 9) return { grade: 'A', title: '元婴名门 · 威震九州', color: '#a855f7' };
    if (this.stageIndex >= 5) return { grade: 'B', title: '筑基世家 · 鬼市扬名', color: '#34d399' };
    return { grade: 'C', title: '青牛凡骨 · 初开仙途', color: '#cbd5e1' };
  }

  public getSnapshot(): PlaytestSnapshot {
    const stage = this.getCurrentStage();
    const preview = this.screen === 'TITLE' ? { totalDamage: 0, totalShield: 0 } : this.getPreviewPulse();
    return {
      screen: this.screen,
      modal: this.modal,
      stageIndex: this.stageIndex,
      stageId: stage.stageId,
      generation: this.patriarch?.generation ?? 1,
      patriarchName: this.patriarch?.name ?? '',
      hp: this.patriarch?.hp ?? 0,
      maxHp: this.patriarch?.maxHp ?? 0,
      shield: this.patriarch?.shield ?? 0,
      age: this.patriarch?.age ?? 0,
      maxLifespan: this.patriarch?.maxLifespan ?? 0,
      incense: this.incense,
      corruption: this.patriarch?.corruption ?? 0,
      spiritStones: this.spiritStones,
      debtAmount: this.patriarch?.debtAmount ?? 0,
      enemyHp: this.enemyHp,
      enemyMaxHp: this.enemyMaxHp,
      enemyShield: this.enemyShield,
      revealedHotspots: this.revealedHotspotIds.size,
      totalHotspots: stage.hotspots.length,
      trickAvailable: this.isAllTruthRevealed() && !this.trickUsed,
      trickUsed: this.trickUsed,
      previewDamage: preview.totalDamage,
      previewShield: preview.totalShield,
      inventoryCount: this.inventory.length,
      placedItems: this.slots.map((s) => s.itemId),
      traitsCount: this.traits.length,
      turn: this.turn,
      seed: this.seed,
    };
  }

  private notify(): void {
    this.callbacks.onStateChanged?.();
  }
}
