import type { AncestorOrigin, DaoFruitTrait, MadnessDilemma, MirrorSkinId } from '../types';

export const ANCESTOR_ORIGINS: AncestorOrigin[] = [
  {
    id: 'mortal_smith',
    name: '凡骨打铁老祖',
    title: '李铁柱 · 炼气二层',
    desc: '毫无灵根的铁匠出身，靠一口气护住残破鉴天镜。开局自带墨家机关件与反伤体魄，稳健扎实。',
    startingItems: ['wood_stone', 'lihuo_array', 'mojia_crossbow', 'paper_effigy'],
    startingStones: 90,
    startingIncense: 100,
    startingTraitId: 'mortal_reflect',
    startingAge: 46,
    startingMaxLifespan: 72,
  },
  {
    id: 'bankrupt_accountant',
    name: '破产仙贷账房',
    title: '李算盘 · 炼气三层',
    desc: '曾被万宝楼坑光家产的老会计，深谙仙门金融漏洞。开局自带聚财算盘与充裕灵石，越欠债越猛！',
    startingItems: ['wood_stone', 'loan_abacus', 'split_sword', 'turtle_talisman'],
    startingStones: 160,
    startingIncense: 90,
    startingTraitId: 'debt_master',
    startingAge: 52,
    startingMaxLifespan: 74,
  },
  {
    id: 'mad_paper_crafter',
    name: '大傩扎纸疯道',
    title: '李半仙 · 炼气四层',
    desc: '早年偷看过一眼里界真相的疯癫扎纸匠。开局即带诡道嫁祸钉，善控心素走钢丝打出爆炸伤害！',
    startingItems: ['fire_stone', 'blood_karma_nail', 'paper_effigy', 'turtle_talisman'],
    startingStones: 75,
    startingIncense: 115,
    startingTraitId: 'karma_crit',
    startingAge: 42,
    startingMaxLifespan: 70,
  },
];

export const DAO_FRUIT_TRAITS: DaoFruitTrait[] = [
  {
    id: 'mortal_reflect',
    name: '凡铁铸仙躯',
    subtitle: '以凡躯撼大道',
    desc: '全族气血上限 +35，每次受击将 28% 伤害化作凡铁罡气反震敌身。',
    rarity: 'COMMON',
    icon: './assets/icons/mortal_bone_seal.png',
    effectKey: 'MORTAL_REFLECT',
  },
  {
    id: 'debt_master',
    name: '人死债消·赖账祖师',
    subtitle: '仙盟风控噩梦',
    desc: '仙门借贷额度翻倍且不增心魔；每次坐化销账后，后世永久获得 +14% 全阵威力。',
    rarity: 'EPIC',
    icon: './assets/icons/loan_abacus.png',
    effectKey: 'DEBT_MASTER',
  },
  {
    id: 'paper_poison',
    name: '稳健纸人道',
    subtitle: '九十九具替身喝茶发育',
    desc: '所有护盾法器产盾 +35%，每点护盾被击破时对敌反溅等额因果毒伤。',
    rarity: 'RARE',
    icon: './assets/icons/paper_effigy.png',
    effectKey: 'PAPER_POISON',
  },
  {
    id: 'fire_surge',
    name: '离火焚天脉',
    subtitle: '五行生克倍增',
    desc: '八卦盘中木/火系相生连携的伤害系数额外 +0.25，仙工火力流必抢道果。',
    rarity: 'RARE',
    icon: './assets/icons/lihuo_array.png',
    effectKey: 'FIRE_SURGE',
  },
  {
    id: 'mirror_calm',
    name: '镜心清明诀',
    subtitle: '观诡而不疯魔',
    desc: '心魔反噬判定抗性 +25%，每回合自动净化 4% 心素并回复 8 点香火清明。',
    rarity: 'COMMON',
    icon: './assets/icons/turtle_talisman.png',
    effectKey: 'MIRROR_CALM',
  },
  {
    id: 'karma_crit',
    name: '诡道嫁祸印',
    subtitle: '越疯越狠',
    desc: '心素异化超过 45% 时，全阵法器触发【心素暴击】额外增伤 +28%。',
    rarity: 'EPIC',
    icon: './assets/icons/blood_karma_nail.png',
    effectKey: 'KARMA_CRIT',
  },
  {
    id: 'thunder_bone',
    name: '紫霄引雷骨',
    subtitle: '天劫为我充能',
    desc: '金系与雷系法器基础威力 +30%，击穿敌盾时追加天雷真伤。',
    rarity: 'EPIC',
    icon: './assets/icons/thunder_rod.png',
    effectKey: 'THUNDER_BONE',
  },
  {
    id: 'elder_longevity',
    name: '龟龄延寿谱',
    subtitle: '苟活三朝看仇家老死',
    desc: '后世每位家主寿元上限 +18 年，过关休整气血回复提升至 55%。',
    rarity: 'COMMON',
    icon: './assets/icons/frost_stone.png',
    effectKey: 'ELDER_LONGEVITY',
  },
  {
    id: 'incense_spring',
    name: '祖祠长明香',
    subtitle: '香火不绝天机自显',
    desc: '铜镜照妖消耗香火减半，每次照穿真相额外获赠 45 灵石与 15% 破甲。',
    rarity: 'RARE',
    icon: './assets/icons/jiantian_core.png',
    effectKey: 'INCENSE_SPRING',
  },
  {
    id: 'void_resonance',
    name: '先天镜枢共鸣',
    subtitle: '中宫贯通八方',
    desc: '经过中宫【鉴天镜本源枢】的灵气链路倍率额外 +0.35。',
    rarity: 'EPIC',
    icon: './assets/icons/celestial_compass.png',
    effectKey: 'VOID_RESONANCE',
  },
  {
    id: 'iron_shield',
    name: '玄武厚土壁',
    subtitle: '不动如山',
    desc: '每场斗法开局自动获得 35 点玄武护盾，免疫首回合心素侵蚀。',
    rarity: 'COMMON',
    icon: './assets/icons/tortoise_shield.png',
    effectKey: 'IRON_SHIELD',
  },
  {
    id: 'black_market_vip',
    name: '鬼市黑卡贵宾',
    subtitle: '专薅万宝楼羊毛',
    desc: '坊市所有真品法器七五折，且进入坊市自动看穿一件假丹陷阱。',
    rarity: 'RARE',
    icon: './assets/icons/corpse_furnace.png',
    effectKey: 'BLACK_MARKET_VIP',
  },
];

export const MADNESS_DILEMMAS: MadnessDilemma[] = [
  {
    id: 'eat_elixir_hallucination',
    title: '【心素反噬】满堂皆丹药',
    desc: '心素异化冲破道心！家主眼中连身边族亲都化作飘香的肉丹，嘶吼着欲炼全族入炉……鉴天镜灵，速作决断！',
    options: [
      {
        id: 'embrace_madness',
        label: '顺应疯魔·口含天宪',
        effectDesc: '本世全阵威力暴涨 +35%，但阳寿立刻燃烧 8 年且心素 +10%',
        tag: 'CORRUPT_POWER',
      },
      {
        id: 'burn_incense',
        label: '急燃祖祠清心香镇压',
        effectDesc: '消耗 28 香火清明，瞬间镇压 38% 心素异化并回复 30 气血',
        tag: 'PURIFY_INCENSE',
      },
      {
        id: 'seal_blood',
        label: '放血铭镜·以痛醒神',
        effectDesc: '损失 28 气血，清空 28% 心素并获得 45 灵石血酬',
        tag: 'SACRIFICE_LIFE',
      },
    ],
  },
  {
    id: 'red_threads_whisper',
    title: '【心素反噬】天穹红线低语',
    desc: '铜镜倒影渗出血泪，无数肉眼看不见的红线正顺着家主天灵盖垂下，仿佛上界古神正饶有兴致地拨弄傀儡！',
    options: [
      {
        id: 'pull_threads',
        label: '反向拽断红线窃取神力',
        effectDesc: '本世全阵威力 +30%、立刻获得 60 灵石，但承受 32 点神念反噬伤害',
        tag: 'FORGE_MIRROR',
      },
      {
        id: 'mirror_cleanse',
        label: '镜光映照·斩断幻听',
        effectDesc: '消耗 25 香火清明，心素 -35% 并获赠 35 点护盾',
        tag: 'PURIFY_INCENSE',
      },
      {
        id: 'burn_years',
        label: '以寿换清醒',
        effectDesc: '折寿 6 年，强行稳住道心（心素 -42%）',
        tag: 'SACRIFICE_LIFE',
      },
    ],
  },
];

export const MIRROR_SKINS: {
  id: MirrorSkinId;
  name: string;
  desc: string;
  unlockHint: string;
  outerColor: string;
  innerColor: string;
  accentColor: string;
}[] = [
  {
    id: 'bronze',
    name: '先天青铜古镜',
    desc: '跌落凡间的原始鉴天镜，铜绿包浆间隐现太极八卦纹。',
    unlockHint: '初始解锁',
    outerColor: '#c9a45c',
    innerColor: '#2d6a5c',
    accentColor: '#e63946',
  },
  {
    id: 'cinnabar',
    name: '大傩朱砂血镜',
    desc: '照穿五桩以上里界真相后沾染诡道朱砂，镜光更具破邪威仪。',
    unlockHint: '累计照穿 5 处里界真相解锁',
    outerColor: '#dc2626',
    innerColor: '#7f1d1d',
    accentColor: '#fbbf24',
  },
  {
    id: 'thunder',
    name: '紫霄弑天雷镜',
    desc: '渡过五世终局弑天之战重铸的先天神器，雷光绕边威压天道。',
    unlockHint: '通关第五世或单轮伤害破 2000 解锁',
    outerColor: '#a855f7',
    innerColor: '#3b0764',
    accentColor: '#38bdf8',
  },
];

export const LOAN_RISK_HEADLINES: string[] = [
  '【仙盟钱庄急报】青牛崖李氏风烛残年老祖狂贷后次日坐化，万宝楼连夜亏损五万灵石！',
  '【修真界金融日报】仙盟紧急出台《高龄散修限贷令》：60岁以上借贷必须先验寿元骨龄！',
  '【黑市风控快讯】万宝楼掌柜气吐三升灵血，悬赏追查“恶意坐化销账”邪修流派！',
  '【仙盟执法堂通告】严打家族“爷借孙花、人死债消”套利漏洞，已派讨债联军封锁山门！',
];

export const PATRIARCH_NAMES: string[][] = [
  ['李铁柱', '李长生', '李青山'],
  ['李明渊', '李二叔', '李守财'],
  ['李清霜', '李问剑', '李玄微'],
  ['李惊雷', '李破劫', '李天枢'],
  ['李鉴仙', '李太初', '李斩道'],
];

export const REALM_NAMES = [
  '炼气三层 · 凡骨微光',
  '筑基初期 · 诡市博弈',
  '金丹中期 · 宗门破局',
  '元婴巅峰 · 逆引紫霄',
  '化神大圆满 · 鉴仙弑天',
];
