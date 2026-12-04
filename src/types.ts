export type ElementType = 'METAL' | 'WOOD' | 'WATER' | 'FIRE' | 'EARTH' | 'VOID';
export type Direction = 'TOP' | 'RIGHT' | 'BOTTOM' | 'LEFT';
export type ItemCategory = 'SOURCE' | 'CONDUIT' | 'PAYLOAD' | 'FORBIDDEN';
export type ItemRarity = 'COMMON' | 'RARE' | 'EPIC' | 'FORBIDDEN';
export type BossSpriteId = 'elder' | 'merchant' | 'patriarch' | 'roushan' | 'taisui';
export type MirrorSkinId = 'bronze' | 'cinnabar' | 'thunder';

export interface BaguaItemConfig {
  id: string;
  name: string;
  shortName: string;
  icon: string;
  category: ItemCategory;
  rarity: ItemRarity;
  element: ElementType;
  outPorts: Direction[];
  basePower: number;
  shieldPower?: number;
  corruptionCost: number;
  shopCost: number;
  surfaceDesc: string;
  innerTruthDesc: string;
  flavorTag: string;
  /** Optional special keyword triggered during combat */
  specialTag?: 'PIERCE' | 'SPLIT_FORWARD' | 'POISON_SHIELD' | 'THUNDER_STRIKE' | 'LOAN_BONUS' | 'LIFE_BURN' | 'REFLECT_KARMA' | 'MIRROR_CORE';
}

export interface GridSlot {
  index: number;
  row: number;
  col: number;
  trigramName: string;
  trigramSymbol: string;
  slotElement: ElementType;
  itemId: string | null;
  rotation: number; // 0, 90, 180, 270
  locked?: boolean;
}

export interface PulseLink {
  fromRow: number;
  fromCol: number;
  toRow: number;
  toCol: number;
  element: ElementType;
  energy: number;
  hop: number;
  synergyLabel?: string;
}

export interface PayloadHit {
  row: number;
  col: number;
  itemId: string;
  itemName: string;
  element: ElementType;
  damage: number;
  shield: number;
  synergyMult: number;
  specialTag?: BaguaItemConfig['specialTag'];
  isForbiddenBoosted: boolean;
}

export interface PulseEvaluation {
  totalDamage: number;
  totalShield: number;
  deltaCorruption: number;
  lifeBurnYears: number;
  bonusStones: number;
  activeSources: number;
  synergyCount: number;
  corruptionMultiplier: number;
  truthMultiplier: number;
  clanMultiplier: number;
  links: PulseLink[];
  hits: PayloadHit[];
}

export interface TruthHotspot {
  id: string;
  label: string;
  /** Normalized 0..1 coordinates on the 16:9 dual-realm canvas */
  nx: number;
  ny: number;
  radius: number;
  surfaceHint: string;
  innerRevealTitle: string;
  innerRevealDetail: string;
  incenseCost: number;
}

export type EnemyIntentType = 'ATTACK' | 'CORRUPT' | 'LIFESPAN_DRAIN' | 'SHIELD_BASH' | 'DEBT_COLLECT' | 'TRIBULATION';

export interface EnemyIntent {
  type: EnemyIntentType;
  label: string;
  damage: number;
  corruption?: number;
  ageDrain?: number;
  shieldGain?: number;
  desc: string;
}

export interface StageConfig {
  stageIndex: number; // 0..14
  stageId: string;
  generation: number; // 1..5
  stageInGen: number; // 1..3
  isGenBoss: boolean;
  genTitle: string;
  sceneName: string;
  bgSurface: string;
  bgInner: string;
  bossSprite: BossSpriteId;
  /** Optional tint or scale modifier for enemy variety within a generation */
  bossScale?: number;
  enemyName: string;
  enemyTitle: string;
  enemyHp: number;
  enemyShieldStart?: number;
  enemyAtk: number;
  surfacePrompt: string;
  innerTruth: string;
  trickActionName: string;
  trickActionDesc: string;
  trickEffectType: 'SHATTER_PILL' | 'DISMANTLE_CORE' | 'ANCESTOR_SACRIFICE' | 'LOAN_DEFAULT' | 'EXPLOIT_LEDGER' | 'PURIFY_CURSE' | 'PAPER_POSSESSION' | 'TOXIC_AMBUSH' | 'BURN_STOMACH' | 'HARVEST_LIGHTNING' | 'REFRACT_TRIBULATION' | 'REFLECT_SKY_EYE' | 'BREACH_GATE' | 'DRAIN_BLOOD_POOL' | 'REFORGE_HEAVEN';
  rewardStones: number;
  rewardIncense: number;
  hotspots: TruthHotspot[];
  intentCycle: EnemyIntent[];
}

export interface DaoFruitTrait {
  id: string;
  name: string;
  subtitle: string;
  desc: string;
  rarity: 'COMMON' | 'RARE' | 'EPIC';
  icon: string;
  effectKey:
    | 'MORTAL_REFLECT'
    | 'DEBT_MASTER'
    | 'PAPER_POISON'
    | 'FIRE_SURGE'
    | 'MIRROR_CALM'
    | 'KARMA_CRIT'
    | 'THUNDER_BONE'
    | 'ELDER_LONGEVITY'
    | 'INCENSE_SPRING'
    | 'VOID_RESONANCE'
    | 'IRON_SHIELD'
    | 'BLACK_MARKET_VIP';
}

export interface AncestorOrigin {
  id: string;
  name: string;
  title: string;
  desc: string;
  startingItems: string[];
  startingStones: number;
  startingIncense: number;
  startingTraitId: string;
  startingAge: number;
  startingMaxLifespan: number;
}

export interface MadnessDilemma {
  id: string;
  title: string;
  desc: string;
  options: {
    id: string;
    label: string;
    effectDesc: string;
    tag: 'CORRUPT_POWER' | 'PURIFY_INCENSE' | 'SACRIFICE_LIFE' | 'FORGE_MIRROR';
  }[];
}

export interface MarketOffer {
  id: string;
  itemId: string;
  surfaceName: string;
  surfaceDesc: string;
  price: number;
  isFakeTrap: boolean;
  innerTruthWarning: string;
  inspected: boolean;
  purchased: boolean;
}

export interface GenerationChronicle {
  generation: number;
  patriarchName: string;
  realmName: string;
  startAge: number;
  endAge: number;
  stagesCleared: string[];
  truthsPierced: number;
  debtDefaulted: number;
  peakDamage: number;
  engravedTraitName: string;
  epitaph: string;
}

export interface ClanPatriarch {
  generation: number;
  name: string;
  realmName: string;
  hp: number;
  maxHp: number;
  shield: number;
  age: number;
  maxLifespan: number;
  corruption: number; // 0..100
  debtAmount: number;
  loanCountThisGen: number;
  madnessBoost: number; // extra damage mult gained from madness dilemmas
  reflectRatio: number;
}

export interface CombatLogEntry {
  id: number;
  turn: number;
  tag: string;
  text: string;
  tone: 'normal' | 'truth' | 'crit' | 'danger' | 'gold' | 'legacy';
}

export interface MetaProgress {
  bestStageCleared: number;
  totalRuns: number;
  totalVictories: number;
  totalDebtsDefaulted: number;
  highestPulseDamage: number;
  discoveredTruths: string[];
  discoveredItems: string[];
  unlockedSkins: MirrorSkinId[];
  selectedSkin: MirrorSkinId;
  endlessUnlocked: boolean;
}

export type ScreenMode = 'TITLE' | 'PLAYING' | 'VICTORY' | 'DEFEAT';
export type ModalKind = 'NONE' | 'DRAFT' | 'MARKET' | 'MADNESS' | 'ASCENSION' | 'CODEX' | 'GUIDE';

export interface PlaytestSnapshot {
  screen: ScreenMode;
  modal: ModalKind;
  stageIndex: number;
  stageId: string;
  generation: number;
  patriarchName: string;
  hp: number;
  maxHp: number;
  shield: number;
  age: number;
  maxLifespan: number;
  incense: number;
  corruption: number;
  spiritStones: number;
  debtAmount: number;
  enemyHp: number;
  enemyMaxHp: number;
  enemyShield: number;
  revealedHotspots: number;
  totalHotspots: number;
  trickAvailable: boolean;
  trickUsed: boolean;
  previewDamage: number;
  previewShield: number;
  inventoryCount: number;
  placedItems: (string | null)[];
  traitsCount: number;
  turn: number;
  seed: number;
}
