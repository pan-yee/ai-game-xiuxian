import type {
  BossSpriteId,
  MirrorSkinId,
  PayloadHit,
  StageConfig,
} from '../types';
import { MIRROR_SKINS } from '../data/traits';
import { ELEMENT_LABELS } from '../data/items';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  color: string;
  alpha: number;
}

interface Shockwave {
  x: number;
  y: number;
  r: number;
  maxR: number;
  color: string;
  life: number;
  maxLife: number;
}

interface FloatingText {
  x: number;
  y: number;
  vy: number;
  text: string;
  subText?: string;
  color: string;
  scale: number;
  life: number;
  maxLife: number;
}

interface Projectile {
  x: number;
  y: number;
  tx: number;
  ty: number;
  sx: number;
  sy: number;
  progress: number;
  speed: number;
  color: string;
  kind: 'SWORD' | 'ARROW' | 'PAPER' | 'THUNDER' | 'KARMA' | 'ORB';
  damage: number;
  label: string;
  showNumber: boolean;
  onImpactDone: boolean;
}

interface LightningBolt {
  points: [number, number][];
  life: number;
  maxLife: number;
  color: string;
  width: number;
}

interface SlashLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  life: number;
  maxLife: number;
  width: number;
}

interface BaguaSummon {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  color: string;
  life: number;
  maxLife: number;
  spin: number;
}

interface CutInBanner {
  title: string;
  subtitle: string;
  color: string;
  isBossIntro: boolean;
  life: number;
  maxLife: number;
}

interface FallingTalisman {
  x: number;
  y: number;
  vy: number;
  vx: number;
  rot: number;
  vrot: number;
}

const TRIGRAM_GLYPHS = ['☰', '☱', '☲', '☳', '☴', '☵', '☶', '☷'];

export interface DualRealmCallbacks {
  onHotspotScanned: (hotspotId: string) => boolean;
  onMirrorBlendChange: (blend: number) => void;
  onProjectileImpact?: (heavy: boolean, isThunder: boolean) => void;
}

export class DualRealmCanvas {
  private ctx: CanvasRenderingContext2D;
  private rafId = 0;
  private lastTs = 0;
  private elapsed = 0;

  private width = 960;
  private height = 540;

  // Image cache
  private images = new Map<string, HTMLImageElement>();

  // Mirror state
  private pointerActive = false;
  private hasPointerInteracted = false;
  private mirrorLockedFull = false;
  private targetMx = 480;
  private targetMy = 250;
  private mx = 480;
  private my = 250;
  private mirrorRadius = 118;

  // Scan progress per hotspot
  private scanProgress = new Map<string, number>();

  // Juice / Grand Scene VFX state
  private hitstopMs = 0;
  private shakeTime = 0;
  private shakeIntensity = 0;
  private bossHitFlash = 0;
  private playerHitFlash = 0;
  private screenFlashAlpha = 0;
  private screenFlashColor = '#ffffff';
  private shieldDomeTime = 0;
  private bossIntroScale = 0; // 0..1 entrance zoom

  // Dynamic Character Combat Animations (no static wooden statues!)
  private bossOffsetX = 0.085; // Shift boss slightly right so Player Cultivator commands left foreground!
  private bossAttackTime = 0; // >0 when Boss lunges forward to strike player
  private bossRecoilTime = 0; // >0 when Boss is knocked back & tilted by player hit
  private playerCastTime = 0; // >0 when Player lunges forward casting sword seal
  private playerRecoilTime = 0; // >0 when Player is struck by Boss

  private particles: Particle[] = [];
  private shockwaves: Shockwave[] = [];
  private floats: FloatingText[] = [];
  private projectiles: Projectile[] = [];
  private lightnings: LightningBolt[] = [];
  private slashes: SlashLine[] = [];
  private summons: BaguaSummon[] = [];
  private cutIns: CutInBanner[] = [];
  private talismans: FallingTalisman[] = [];

  // External reactive state snapshot fed by controller
  private stage: StageConfig | null = null;
  private revealedIds = new Set<string>();
  private skinId: MirrorSkinId = 'bronze';
  private corruption = 12;

  constructor(
    private canvas: HTMLCanvasElement,
    private callbacks: DualRealmCallbacks
  ) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    this.ctx = ctx;
    this.setupResolution();
    this.bindEvents();
    this.preloadCoreImages();
    this.initAmbientTalismans();
    this.startLoop();
  }

  private initAmbientTalismans(): void {
    for (let i = 0; i < 12; i++) {
      this.talismans.push({
        x: Math.random() * this.width,
        y: Math.random() * this.height,
        vy: 18 + Math.random() * 26,
        vx: (Math.random() - 0.5) * 18,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 1.8,
      });
    }
  }

  private setupResolution(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(this.width * dpr);
    this.canvas.height = Math.round(this.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  private loadImage(src: string): HTMLImageElement {
    let img = this.images.get(src);
    if (!img) {
      img = new Image();
      img.src = src;
      this.images.set(src, img);
    }
    return img;
  }

  private preloadCoreImages(): void {
    const urls = [
      './assets/bg/gen1_surface.jpg',
      './assets/bg/gen1_inner.jpg',
      './assets/bg/gen2_surface.jpg',
      './assets/bg/gen2_inner.jpg',
      './assets/bg/gen3_surface.jpg',
      './assets/bg/gen3_inner.jpg',
      './assets/bg/gen4_surface.jpg',
      './assets/bg/gen4_inner.jpg',
      './assets/bg/gen5_surface.jpg',
      './assets/bg/gen5_inner.jpg',
      './assets/ui/player_cultivator.png',
      './assets/bosses/elder_surface.png',
      './assets/bosses/elder_inner.png',
      './assets/bosses/merchant_surface.png',
      './assets/bosses/merchant_inner.png',
      './assets/bosses/patriarch_surface.png',
      './assets/bosses/patriarch_inner.png',
      './assets/bosses/roushan_surface.png',
      './assets/bosses/roushan_inner.png',
      './assets/bosses/taisui_surface.png',
      './assets/bosses/taisui_inner.png',
    ];
    urls.forEach((u) => this.loadImage(u));
  }

  public syncState(
    stage: StageConfig,
    revealedIds: Set<string>,
    skinId: MirrorSkinId,
    corruption: number
  ): void {
    const stageChanged = !this.stage || this.stage.stageId !== stage.stageId;
    this.stage = stage;
    this.revealedIds = new Set(revealedIds);
    this.skinId = skinId;
    this.corruption = corruption;

    this.loadImage(stage.bgSurface);
    this.loadImage(stage.bgInner);
    this.loadBossImages(stage.bossSprite);

    if (stageChanged) {
      this.scanProgress.clear();
      this.mirrorLockedFull = false;
      this.hasPointerInteracted = false;
      if (stage.stageIndex === 0 && stage.hotspots[0]) {
        const hs = stage.hotspots[0];
        this.targetMx = (hs.nx + this.bossOffsetX - 0.04) * this.width;
        this.targetMy = hs.ny * this.height;
        this.mx = this.targetMx;
        this.my = this.targetMy;
      }
      this.playBossEntrance(stage);
    }
  }

  private loadBossImages(id: BossSpriteId): [HTMLImageElement, HTMLImageElement] {
    return [
      this.loadImage(`./assets/bosses/${id}_surface.png`),
      this.loadImage(`./assets/bosses/${id}_inner.png`),
    ];
  }

  public toggleFullInnerView(): boolean {
    this.mirrorLockedFull = !this.mirrorLockedFull;
    this.callbacks.onMirrorBlendChange(this.mirrorLockedFull ? 1 : this.pointerActive ? 0.85 : 0);
    return this.mirrorLockedFull;
  }

  public isFullInnerView(): boolean {
    return this.mirrorLockedFull;
  }

  private getCanvasCoords(clientX: number, clientY: number): [number, number] {
    const rect = this.canvas.getBoundingClientRect();
    const x = ((clientX - rect.left) / Math.max(1, rect.width)) * this.width;
    const y = ((clientY - rect.top) / Math.max(1, rect.height)) * this.height;
    return [x, y];
  }

  private bindEvents(): void {
    const onMove = (clientX: number, clientY: number) => {
      const [x, y] = this.getCanvasCoords(clientX, clientY);
      this.pointerActive = true;
      this.hasPointerInteracted = true;
      this.targetMx = Math.max(30, Math.min(this.width - 30, x));
      this.targetMy = Math.max(30, Math.min(this.height - 30, y));
      this.callbacks.onMirrorBlendChange(this.mirrorLockedFull ? 1 : 0.88);
    };

    const onClick = (clientX: number, clientY: number) => {
      const [x, y] = this.getCanvasCoords(clientX, clientY);
      this.targetMx = x;
      this.targetMy = y;
      this.mx = x;
      this.my = y;
      this.pointerActive = true;
      this.hasPointerInteracted = true;
      this.tryImmediateHotspotClick(x, y);
    };

    this.canvas.addEventListener('pointermove', (e) => onMove(e.clientX, e.clientY));
    this.canvas.addEventListener('pointerdown', (e) => {
      onMove(e.clientX, e.clientY);
      onClick(e.clientX, e.clientY);
    });
    this.canvas.addEventListener('pointerleave', () => {
      this.pointerActive = false;
      this.callbacks.onMirrorBlendChange(this.mirrorLockedFull ? 1 : 0);
    });
  }

  private tryImmediateHotspotClick(x: number, y: number): void {
    if (!this.stage) return;
    for (const hs of this.stage.hotspots) {
      if (this.revealedIds.has(hs.id)) continue;
      const hx = (hs.nx + this.bossOffsetX) * this.width;
      const hy = hs.ny * this.height;
      const dist = Math.hypot(x - hx, y - hy);
      if (dist <= this.mirrorRadius + 16) {
        if (this.callbacks.onHotspotScanned(hs.id)) {
          this.triggerTruthBurst(hx, hy, hs.innerRevealTitle);
        }
        return;
      }
    }
  }

  // --- Grand Scene VFX Triggers ---

  public playBossEntrance(stage: StageConfig): void {
    this.bossIntroScale = 0.01;
    this.shakeTime = stage.isGenBoss ? 0.42 : 0.22;
    this.shakeIntensity = stage.isGenBoss ? 10 : 5;
    this.shockwaves.push({
      x: this.width * 0.5,
      y: this.height * 0.45,
      r: 30,
      maxR: stage.isGenBoss ? 360 : 220,
      color: stage.isGenBoss ? '#ef4444' : '#ffd166',
      life: 0,
      maxLife: 0.7,
    });
    this.cutIns.push({
      title: stage.isGenBoss ? `⚠ 镇关大敌降临 · ${stage.enemyName}` : `${stage.sceneName} · ${stage.enemyName}`,
      subtitle: stage.isGenBoss ? stage.genTitle : stage.enemyTitle,
      color: stage.isGenBoss ? '#ff5964' : '#ffd166',
      isBossIntro: true,
      life: 0,
      maxLife: stage.isGenBoss ? 1.85 : 1.35,
    });
  }

  public triggerTruthBurst(x: number, y: number, title: string): void {
    this.hitstopMs = 55;
    this.shakeTime = 0.38;
    this.shakeIntensity = 11;
    this.screenFlashColor = '#ffe4e6';
    this.screenFlashAlpha = 0.28;
    this.slashes.push({ x1: x - 110, y1: y - 90, x2: x + 110, y2: y + 90, color: '#ffd166', life: 0, maxLife: 0.35, width: 6 });
    this.slashes.push({ x1: x + 110, y1: y - 90, x2: x - 110, y2: y + 90, color: '#ef4444', life: 0, maxLife: 0.35, width: 5 });
    this.shockwaves.push({ x, y, r: 22, maxR: 320, color: '#ef4444', life: 0, maxLife: 0.6 });
    this.shockwaves.push({ x, y, r: 12, maxR: 220, color: '#ffd166', life: 0, maxLife: 0.48 });

    for (let i = 0; i < 42; i++) {
      const ang = (Math.PI * 2 * i) / 42 + Math.random() * 0.2;
      const spd = 90 + Math.random() * 260;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: 2.5 + Math.random() * 4.5,
        life: 0,
        maxLife: 0.55 + Math.random() * 0.45,
        color: i % 2 === 0 ? '#ef4444' : '#ffd166',
        alpha: 1,
      });
    }
    this.floats.push({
      x: Math.max(180, Math.min(this.width - 180, x)),
      y: Math.max(90, y - 28),
      vy: -36,
      text: `【破妄照妖！】`,
      subText: title,
      color: '#ffd166',
      scale: 1.24,
      life: 0,
      maxLife: 1.65,
    });
  }

  public playPulseVolley(hits: PayloadHit[], totalDamage: number, totalShield: number): void {
    const bossX = this.width * (0.5 + this.bossOffsetX);
    const bossY = this.height * 0.44;
    const playerHandX = this.width * 0.25;
    const playerHandY = this.height * 0.62;
    this.playerCastTime = 0.55;

    // 1. Summon Giant Spinning Nine-Palace Bagua Array at center!
    this.summons.push({
      x: bossX,
      y: bossY + 12,
      radius: 40,
      maxRadius: 235,
      color: totalDamage >= 1200 ? '#c084fc' : '#ffd166',
      life: 0,
      maxLife: 1.15,
      spin: 0,
    });

    if (totalShield > 0) {
      this.shieldDomeTime = 1.4;
      this.floats.push({
        x: this.width * 0.18,
        y: this.height * 0.62,
        vy: -32,
        text: `护体玄盾 +${totalShield}`,
        color: '#38bdf8',
        scale: 1.12,
        life: 0,
        maxLife: 1.35,
      });
    }

    if (hits.length === 0 && totalDamage > 0) {
      this.spawnProjectile(playerHandX, playerHandY, bossX, bossY, '#34d399', 'ORB', totalDamage, '灵气冲击', true);
      return;
    }

    hits.forEach((h, idx) => {
      const delay = idx * 110;
      window.setTimeout(() => {
        const sx = playerHandX + (Math.random() - 0.5) * 40;
        const sy = playerHandY + (Math.random() - 0.5) * 40;
        const tx = bossX + (Math.random() - 0.5) * 85;
        const ty = bossY + (Math.random() - 0.5) * 85;
        const elemInfo = ELEMENT_LABELS[h.element];
        let kind: Projectile['kind'] = 'ORB';
        if (h.itemId === 'split_sword') kind = 'SWORD';
        else if (h.itemId === 'mojia_crossbow') kind = 'ARROW';
        else if (h.itemId === 'paper_effigy') kind = 'PAPER';
        else if (h.itemId === 'thunder_rod') kind = 'THUNDER';
        else if (h.isForbiddenBoosted || h.itemId === 'soul_banner') kind = 'KARMA';

        if (kind === 'THUNDER') {
          this.screenFlashColor = '#e9d5ff';
          this.screenFlashAlpha = 0.42;
          for (let b = 0; b < 3; b++) {
            const ox = (b - 1) * 58;
            this.spawnLightning(tx + ox * 0.4, 0, tx + ox * 0.6, ty + 20, b === 1 ? '#ffffff' : '#c084fc', b === 1 ? 7 : 4.5);
          }
          this.bossHitFlash = 0.35;
          this.bossRecoilTime = 0.38;
          this.shakeTime = 0.38;
          this.shakeIntensity = 14;
          this.shockwaves.push({ x: tx, y: ty, r: 20, maxR: 260, color: '#c084fc', life: 0, maxLife: 0.55 });
          this.spawnDamageFloat(tx, ty - 24, h.damage, `⚡ ${h.itemName} 紫霄神雷!`, '#e9d5ff', 1.42);
          this.callbacks.onProjectileImpact?.(true, true);
        } else if (kind === 'SWORD') {
          for (let k = 0; k < 6; k++) {
            const angle = -Math.PI * 0.95 + k * 0.24;
            const rsx = sx + Math.cos(angle) * 70;
            const rsy = sy + Math.sin(angle) * 70 - 40;
            this.spawnProjectile(
              rsx,
              rsy,
              bossX + (Math.random() - 0.5) * 70,
              bossY + (Math.random() - 0.5) * 70,
              '#38bdf8',
              'SWORD',
              h.damage,
              h.itemName,
              k === 0
            );
          }
        } else if (kind === 'ARROW') {
          for (let k = 0; k < 7; k++) {
            this.spawnProjectile(
              sx + (k - 3) * 14,
              sy + (k - 3) * 8,
              bossX + (k - 3) * 16,
              ty + (Math.random() - 0.5) * 40,
              '#60a5fa',
              'ARROW',
              h.damage,
              h.itemName,
              k === 3
            );
          }
        } else if (kind === 'KARMA') {
          this.slashes.push({ x1: tx - 140, y1: ty - 80, x2: tx + 140, y2: ty + 80, color: '#ef4444', life: 0, maxLife: 0.42, width: 7 });
          this.slashes.push({ x1: tx + 140, y1: ty - 80, x2: tx - 140, y2: ty + 80, color: '#fbbf24', life: 0, maxLife: 0.42, width: 6 });
          for (let k = 0; k < 4; k++) {
            this.spawnProjectile(
              sx + (k - 1.5) * 20,
              sy,
              tx + (Math.random() - 0.5) * 60,
              ty + (Math.random() - 0.5) * 60,
              '#ef4444',
              'KARMA',
              h.damage,
              h.itemName,
              k === 0
            );
          }
        } else if (kind === 'PAPER') {
          for (let k = 0; k < 5; k++) {
            this.spawnProjectile(
              sx + (k - 2) * 18,
              sy,
              tx + (Math.random() - 0.5) * 70,
              ty + (Math.random() - 0.5) * 70,
              '#34d399',
              'PAPER',
              h.damage,
              h.itemName,
              k === 2
            );
          }
        } else {
          this.spawnProjectile(sx, sy, tx, ty, elemInfo.color, kind, h.damage, h.itemName, true);
        }
      }, delay);
    });
  }

  public playTrickVFX(title: string, damage: number): void {
    const bx = this.width * (0.5 + this.bossOffsetX);
    const by = this.height * 0.44;
    this.hitstopMs = 75;
    this.shakeTime = 0.65;
    this.shakeIntensity = 18;
    this.bossHitFlash = 0.55;
    this.bossRecoilTime = 0.52;
    this.playerCastTime = 0.65;
    this.screenFlashColor = '#fef08a';
    this.screenFlashAlpha = 0.55;

    // Cinematic Cut-in Banner!
    this.cutIns.push({
      title: `⚡ 破局绝技 · ${title}`,
      subtitle: '以鉴天镜照破虚妄，一击定乾坤！',
      color: '#ffd166',
      isBossIntro: false,
      life: 0,
      maxLife: 1.55,
    });

    // Huge spinning Bagua + 4 Lightning bolts + Crossed screen slashes!
    this.summons.push({ x: bx, y: by, radius: 50, maxRadius: 310, color: '#fbbf24', life: 0, maxLife: 1.3, spin: 0 });
    this.spawnLightning(bx - 90, 0, bx - 15, by, '#fbbf24', 7);
    this.spawnLightning(bx + 90, 0, bx + 15, by, '#ef4444', 7);
    this.spawnLightning(bx, 0, bx, by - 20, '#ffffff', 9);
    this.slashes.push({ x1: 60, y1: 60, x2: this.width - 60, y2: this.height - 60, color: '#ffd166', life: 0, maxLife: 0.5, width: 10 });
    this.slashes.push({ x1: this.width - 60, y1: 60, x2: 60, y2: this.height - 60, color: '#ef4444', life: 0, maxLife: 0.5, width: 9 });
    this.shockwaves.push({ x: bx, y: by, r: 24, maxR: 420, color: '#fbbf24', life: 0, maxLife: 0.75 });

    for (let i = 0; i < 60; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 90 + Math.random() * 340;
      this.particles.push({
        x: bx,
        y: by,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        size: 3 + Math.random() * 5,
        life: 0,
        maxLife: 0.65 + Math.random() * 0.4,
        color: i % 3 === 0 ? '#ffffff' : i % 2 === 0 ? '#fbbf24' : '#ef4444',
        alpha: 1,
      });
    }
    this.spawnDamageFloat(bx, by - 45, damage, `【破局重创】${title}`, '#ffd166', 1.55);
  }

  public playEnemyAttackVFX(damage: number, blocked: number, reflected: number): void {
    this.bossAttackTime = 0.48;
    this.playerRecoilTime = 0.36;
    this.playerHitFlash = damage > 0 ? 0.42 : 0.16;
    this.shakeTime = damage > 0 ? 0.34 : 0.16;
    this.shakeIntensity = damage > 0 ? 12 : 4;

    // Boss fires a menacing crimson/purple orb toward Player Cultivator!
    const bx = this.width * (0.5 + this.bossOffsetX);
    const by = this.height * 0.44;
    const px = this.width * 0.19;
    const py = this.height * 0.72;
    this.spawnProjectile(bx, by, px, py, '#ef4444', 'KARMA', 0, '', false);

    if (damage > 0) {
      this.slashes.push({ x1: px - 55, y1: py - 55, x2: px + 65, y2: py + 65, color: '#ef4444', life: 0, maxLife: 0.35, width: 6 });
      this.floats.push({
        x: px + 20,
        y: py - 45,
        vy: -38,
        text: `-${damage} 气血`,
        subText: blocked > 0 ? `护盾格挡 ${blocked}` : undefined,
        color: '#ff5964',
        scale: 1.24,
        life: 0,
        maxLife: 1.25,
      });
    } else if (blocked > 0) {
      this.shieldDomeTime = 0.85;
      this.floats.push({
        x: px + 20,
        y: py - 45,
        vy: -34,
        text: `玄盾全挡 (${blocked})`,
        color: '#38bdf8',
        scale: 1.12,
        life: 0,
        maxLife: 1.15,
      });
    }
    if (reflected > 0) {
      this.bossHitFlash = 0.24;
      this.bossRecoilTime = 0.3;
      this.spawnDamageFloat(bx, by - 35, reflected, '因果反伤!', '#fb923c', 1.15);
    }
  }

  private spawnProjectile(
    sx: number,
    sy: number,
    tx: number,
    ty: number,
    color: string,
    kind: Projectile['kind'],
    damage: number,
    label: string,
    showNumber: boolean
  ): void {
    this.projectiles.push({
      x: sx,
      y: sy,
      sx,
      sy,
      tx,
      ty,
      progress: 0,
      speed: kind === 'SWORD' || kind === 'ARROW' ? 3.5 : 2.8,
      color,
      kind,
      damage,
      label,
      showNumber,
      onImpactDone: false,
    });
  }

  private spawnLightning(x1: number, y1: number, x2: number, y2: number, color: string, width = 5): void {
    const pts: [number, number][] = [[x1, y1]];
    const segs = 9;
    for (let i = 1; i < segs; i++) {
      const t = i / segs;
      pts.push([
        x1 + (x2 - x1) * t + (Math.random() - 0.5) * 75,
        y1 + (y2 - y1) * t + (Math.random() - 0.5) * 24,
      ]);
    }
    pts.push([x2, y2]);
    this.lightnings.push({ points: pts, life: 0, maxLife: 0.42, color, width });
  }

  private spawnDamageFloat(
    x: number,
    y: number,
    dmg: number,
    subText: string,
    color: string,
    scale = 1.15
  ): void {
    this.floats.push({
      x,
      y,
      vy: -46,
      text: `-${dmg.toLocaleString()}`,
      subText,
      color,
      scale,
      life: 0,
      maxLife: 1.3,
    });
  }

  // --- Main Loop ---

  private startLoop(): void {
    const tick = (ts: number) => {
      if (!this.lastTs) this.lastTs = ts;
      const rawDt = Math.min(0.05, (ts - this.lastTs) / 1000);
      this.lastTs = ts;

      if (this.hitstopMs > 0) {
        this.hitstopMs -= rawDt * 1000;
      } else {
        this.update(rawDt);
      }
      this.render();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public destroy(): void {
    cancelAnimationFrame(this.rafId);
  }

  private update(dt: number): void {
    this.elapsed += dt;

    if (!this.pointerActive && !this.mirrorLockedFull) {
      if (!this.hasPointerInteracted && this.stage && this.stage.stageIndex === 0 && this.stage.hotspots[0]) {
        const hs = this.stage.hotspots[0];
        this.targetMx = (hs.nx + this.bossOffsetX - 0.03) * this.width + Math.sin(this.elapsed * 1.4) * 20;
        this.targetMy = hs.ny * this.height + Math.cos(this.elapsed * 1.1) * 14;
      } else {
        this.targetMx = this.width * 0.5 + Math.sin(this.elapsed * 0.65) * 145;
        this.targetMy = this.height * 0.42 + Math.sin(this.elapsed * 1.3) * 58;
      }
    }

    const lerp = 1 - Math.exp(-15 * dt);
    this.mx += (this.targetMx - this.mx) * lerp;
    this.my += (this.targetMy - this.my) * lerp;

    if (this.shakeTime > 0) this.shakeTime = Math.max(0, this.shakeTime - dt);
    if (this.bossHitFlash > 0) this.bossHitFlash = Math.max(0, this.bossHitFlash - dt);
    if (this.playerHitFlash > 0) this.playerHitFlash = Math.max(0, this.playerHitFlash - dt);
    if (this.screenFlashAlpha > 0) this.screenFlashAlpha = Math.max(0, this.screenFlashAlpha - dt * 1.6);
    if (this.shieldDomeTime > 0) this.shieldDomeTime = Math.max(0, this.shieldDomeTime - dt);
    if (this.bossIntroScale < 1) this.bossIntroScale = Math.min(1, this.bossIntroScale + dt * 2.4);
    if (this.bossAttackTime > 0) this.bossAttackTime = Math.max(0, this.bossAttackTime - dt);
    if (this.bossRecoilTime > 0) this.bossRecoilTime = Math.max(0, this.bossRecoilTime - dt);
    if (this.playerCastTime > 0) this.playerCastTime = Math.max(0, this.playerCastTime - dt);
    if (this.playerRecoilTime > 0) this.playerRecoilTime = Math.max(0, this.playerRecoilTime - dt);

    // Ambient falling talismans
    for (const tal of this.talismans) {
      tal.y += tal.vy * dt;
      tal.x += (tal.vx + Math.sin(this.elapsed + tal.rot) * 12) * dt;
      tal.rot += tal.vrot * dt;
      if (tal.y > this.height + 24) {
        tal.y = -20;
        tal.x = Math.random() * this.width;
      }
    }

    // Hotspot scanning
    if (this.stage && (this.pointerActive || this.mirrorLockedFull)) {
      for (const hs of this.stage.hotspots) {
        if (this.revealedIds.has(hs.id)) continue;
        const hx = (hs.nx + this.bossOffsetX) * this.width;
        const hy = hs.ny * this.height;
        const inside = this.mirrorLockedFull || Math.hypot(this.mx - hx, this.my - hy) <= this.mirrorRadius * 0.92;
        const cur = this.scanProgress.get(hs.id) ?? 0;
        if (inside && this.pointerActive) {
          const next = cur + dt / 0.46;
          if (next >= 1) {
            this.scanProgress.delete(hs.id);
            if (this.callbacks.onHotspotScanned(hs.id)) {
              this.triggerTruthBurst(hx, hy, hs.innerRevealTitle);
            }
          } else {
            this.scanProgress.set(hs.id, next);
          }
        } else if (cur > 0) {
          this.scanProgress.set(hs.id, Math.max(0, cur - dt * 1.4));
        }
      }
    }

    // Projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.progress += dt * p.speed;
      const t = Math.min(1, p.progress);
      const midX = (p.sx + p.tx) * 0.5;
      const midY = Math.min(p.sy, p.ty) - 55;
      const inv = 1 - t;
      p.x = inv * inv * p.sx + 2 * inv * t * midX + t * t * p.tx;
      p.y = inv * inv * p.sy + 2 * inv * t * midY + t * t * p.ty;

      if (Math.random() < 0.78) {
        this.particles.push({
          x: p.x,
          y: p.y,
          vx: (Math.random() - 0.5) * 40,
          vy: (Math.random() - 0.5) * 40,
          size: 2.5 + Math.random() * 2,
          life: 0,
          maxLife: 0.25,
          color: p.color,
          alpha: 0.9,
        });
      }

      if (t >= 1 && !p.onImpactDone) {
        p.onImpactDone = true;
        if (p.damage > 0) {
          this.bossHitFlash = 0.24;
          this.bossRecoilTime = Math.max(this.bossRecoilTime, 0.28);
        }
        this.shakeTime = Math.max(this.shakeTime, 0.22);
        this.shakeIntensity = Math.max(this.shakeIntensity, p.damage >= 260 ? 10 : 6);
        if (p.kind === 'SWORD') {
          const ang = Math.atan2(p.ty - p.sy, p.tx - p.sx);
          this.slashes.push({
            x1: p.tx - Math.cos(ang) * 58,
            y1: p.ty - Math.sin(ang) * 58,
            x2: p.tx + Math.cos(ang) * 58,
            y2: p.ty + Math.sin(ang) * 58,
            color: '#e0f2fe',
            life: 0,
            maxLife: 0.28,
            width: 4,
          });
        }
        this.shockwaves.push({
          x: p.tx,
          y: p.ty,
          r: 10,
          maxR: p.showNumber ? (p.damage >= 260 ? 140 : 85) : 45,
          color: p.color,
          life: 0,
          maxLife: 0.36,
        });
        const burstCount = p.showNumber ? 16 : 6;
        for (let k = 0; k < burstCount; k++) {
          const a = Math.random() * Math.PI * 2;
          const sp = 60 + Math.random() * 170;
          this.particles.push({
            x: p.tx,
            y: p.ty,
            vx: Math.cos(a) * sp,
            vy: Math.sin(a) * sp,
            size: 2.5 + Math.random() * 3.5,
            life: 0,
            maxLife: 0.42,
            color: p.color,
            alpha: 1,
          });
        }
        if (p.showNumber) {
          this.spawnDamageFloat(p.tx, p.ty - 14, p.damage, p.label, p.color, p.damage >= 300 ? 1.34 : 1.12);
          this.callbacks.onProjectileImpact?.(p.damage >= 260, false);
        }
        this.projectiles.splice(i, 1);
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life += dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      if (pt.life >= pt.maxLife) this.particles.splice(i, 1);
    }

    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.life += dt;
      const ratio = sw.life / sw.maxLife;
      sw.r = 12 + (sw.maxR - 12) * (1 - Math.pow(1 - ratio, 2));
      if (sw.life >= sw.maxLife) this.shockwaves.splice(i, 1);
    }

    for (let i = this.floats.length - 1; i >= 0; i--) {
      const fl = this.floats[i];
      fl.life += dt;
      fl.y += fl.vy * dt;
      fl.vy *= 0.96;
      if (fl.life >= fl.maxLife) this.floats.splice(i, 1);
    }

    for (let i = this.lightnings.length - 1; i >= 0; i--) {
      this.lightnings[i].life += dt;
      if (this.lightnings[i].life >= this.lightnings[i].maxLife) this.lightnings.splice(i, 1);
    }

    for (let i = this.slashes.length - 1; i >= 0; i--) {
      this.slashes[i].life += dt;
      if (this.slashes[i].life >= this.slashes[i].maxLife) this.slashes.splice(i, 1);
    }

    for (let i = this.summons.length - 1; i >= 0; i--) {
      const sm = this.summons[i];
      sm.life += dt;
      sm.spin += dt * 2.2;
      const r = Math.min(1, sm.life / 0.28);
      sm.radius = 40 + (sm.maxRadius - 40) * (1 - Math.pow(1 - r, 3));
      if (sm.life >= sm.maxLife) this.summons.splice(i, 1);
    }

    for (let i = this.cutIns.length - 1; i >= 0; i--) {
      this.cutIns[i].life += dt;
      if (this.cutIns[i].life >= this.cutIns[i].maxLife) this.cutIns.splice(i, 1);
    }
  }

  private drawCoverImage(img: HTMLImageElement | undefined): void {
    if (!img || !img.complete || img.naturalWidth === 0) return;
    const scale = Math.max(this.width / img.naturalWidth, this.height / img.naturalHeight);
    const dw = img.naturalWidth * scale;
    const dh = img.naturalHeight * scale;
    const dx = (this.width - dw) * 0.5;
    const dy = (this.height - dh) * 0.5;
    this.ctx.drawImage(img, dx, dy, dw, dh);
  }

  private drawBossAura(isInner: boolean): void {
    const ctx = this.ctx;
    const cx = this.width * (0.5 + this.bossOffsetX);
    const cy = this.height * 0.44;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(this.elapsed * (isInner ? -0.45 : 0.28));
    ctx.globalAlpha = isInner ? 0.42 : 0.32;
    ctx.strokeStyle = isInner ? '#ef4444' : '#ffd166';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(0, 0, 175, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 148, 0, Math.PI * 2);
    ctx.stroke();

    ctx.font = 'bold 16px serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = isInner ? '#fca5a5' : '#fef08a';
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      ctx.fillText(TRIGRAM_GLYPHS[i], Math.cos(a) * 161, Math.sin(a) * 161);
    }
    ctx.restore();
  }

  private drawBossSprite(img: HTMLImageElement | undefined, isInner: boolean): void {
    if (!img || !img.complete || img.naturalWidth === 0 || !this.stage) return;
    const baseScale = (this.stage.bossScale ?? 1.0) * (0.7 + 0.3 * this.bossIntroScale);

    // Living idle float, sway & subtle breathing squash-stretch!
    const floatY = Math.sin(this.elapsed * 2.3) * 8;
    const swayX = Math.sin(this.elapsed * 1.15) * 6;
    const breatheScaleY = 1 + Math.sin(this.elapsed * 2.6) * 0.016;
    const breatheScaleX = 1 - Math.sin(this.elapsed * 2.6) * 0.008;

    // Boss Attack Lunge (lunges toward player left-bottom!)
    const atkPhase = this.bossAttackTime > 0 ? Math.sin((this.bossAttackTime / 0.48) * Math.PI) : 0;
    const lungeX = -atkPhase * 72;
    const lungeY = atkPhase * 22;
    const lungeScale = 1 + atkPhase * 0.12;

    // Boss Hit Recoil (tilts back & shifts right when struck!)
    const recPhase = this.bossRecoilTime > 0 ? Math.sin((this.bossRecoilTime / 0.35) * Math.PI) : 0;
    const recoilX = recPhase * 28 + (this.bossHitFlash > 0 ? Math.sin(this.elapsed * 65) * 6 : 0);
    const recoilTilt = recPhase * 0.08 + (isInner ? Math.sin(this.elapsed * 18) * 0.007 : 0);

    const drawH = this.height * 0.85 * baseScale * lungeScale * breatheScaleY;
    const drawW = drawH * (img.naturalWidth / img.naturalHeight) * breatheScaleX;
    const centerX = this.width * (0.5 + this.bossOffsetX) + swayX + lungeX + recoilX;
    const bottomY = this.height + 16 + floatY + lungeY;

    this.ctx.save();
    this.ctx.globalAlpha = Math.min(1, this.bossIntroScale * 1.4);
    this.ctx.translate(centerX, bottomY - drawH * 0.5);
    this.ctx.rotate(recoilTilt);
    if (this.bossHitFlash > 0) {
      this.ctx.filter = isInner ? 'brightness(1.75) contrast(1.25)' : 'brightness(1.6)';
    }
    this.ctx.drawImage(img, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
    this.ctx.restore();
  }

  /** Renders Our Mortal-Turned-Immortal Cultivator & Orbiting Flying Swords on Left Foreground! */
  private drawPlayerCultivator(): void {
    const ctx = this.ctx;
    const img = this.images.get('./assets/ui/player_cultivator.png');
    const floatY = Math.sin(this.elapsed * 2.5 + 1.0) * 6;
    const castPhase = this.playerCastTime > 0 ? Math.sin((this.playerCastTime / 0.55) * Math.PI) : 0;
    const recPhase = this.playerRecoilTime > 0 ? Math.sin((this.playerRecoilTime / 0.36) * Math.PI) : 0;

    const px = this.width * 0.165 + castPhase * 34 - recPhase * 22;
    const py = this.height * 0.72 + floatY - castPhase * 12;

    // 1. Glowing Celadon Sword-Immortal Array Pad beneath Player's feet!
    ctx.save();
    ctx.translate(px, this.height * 0.93);
    ctx.scale(1, 0.32);
    ctx.rotate(this.elapsed * 0.8);
    ctx.strokeStyle = castPhase > 0 ? '#ffd166' : '#5eead4';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, 110, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 78, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // 2. Player Cultivator Sprite
    if (img && img.complete && img.naturalWidth > 0) {
      const drawH = this.height * 0.56 * (1 + castPhase * 0.05);
      const drawW = drawH * (img.naturalWidth / img.naturalHeight);
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(-recPhase * 0.07 + castPhase * 0.04);
      if (this.playerHitFlash > 0) {
        ctx.filter = 'brightness(1.4) drop-shadow(0 0 12px #ef4444)';
      } else if (castPhase > 0) {
        ctx.filter = 'drop-shadow(0 0 16px #ffd166)';
      }
      ctx.drawImage(img, -drawW * 0.5, -drawH * 0.48, drawW, drawH);
      ctx.restore();
    }

    // 3. Orbiting Flying Spirit Swords circling around Player Cultivator!
    const swordCount = 4;
    for (let i = 0; i < swordCount; i++) {
      const ang = this.elapsed * (1.8 + castPhase * 2.5) + (i * Math.PI * 2) / swordCount;
      const sx = px + Math.cos(ang) * 92;
      const sy = py - 24 + Math.sin(ang) * 32;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(-Math.PI * 0.25 + Math.sin(this.elapsed * 3 + i) * 0.15);
      ctx.shadowColor = castPhase > 0 ? '#ffd166' : '#38bdf8';
      ctx.shadowBlur = 10;
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.moveTo(16, 0);
      ctx.lineTo(-10, -3.5);
      ctx.lineTo(-6, 0);
      ctx.lineTo(-10, 3.5);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = castPhase > 0 ? '#ffd166' : '#38bdf8';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    }
  }

  private renderRealmLayer(isInner: boolean): void {
    const ctx = this.ctx;
    if (!this.stage) return;

    const bg = this.images.get(isInner ? this.stage.bgInner : this.stage.bgSurface);
    this.drawCoverImage(bg);

    // Atmospheric vignette + celestial sunbeams OR blood moon aura
    const vig = ctx.createRadialGradient(
      this.width * 0.5,
      this.height * 0.44,
      this.height * 0.14,
      this.width * 0.5,
      this.height * 0.5,
      this.width * 0.65
    );
    if (isInner) {
      const pulse = 0.08 + 0.06 * Math.sin(this.elapsed * 3.5);
      vig.addColorStop(0, `rgba(60, 4, 16, ${pulse})`);
      vig.addColorStop(1, 'rgba(14, 2, 6, 0.7)');
    } else {
      vig.addColorStop(0, 'rgba(255, 240, 180, 0.08)');
      vig.addColorStop(1, 'rgba(8, 16, 20, 0.45)');
    }
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, this.width, this.height);

    // Rotating Bagua Halo behind Boss!
    this.drawBossAura(isInner);

    if (isInner) {
      // Crimson karma puppet strings swaying in sky
      ctx.save();
      ctx.strokeStyle = 'rgba(239, 35, 60, 0.78)';
      ctx.lineWidth = 1.8;
      [0.34, 0.41, 0.48, 0.54, 0.6, 0.66].forEach((ax, i) => {
        const sway = Math.sin(this.elapsed * 2.1 + i * 1.1) * 16;
        ctx.beginPath();
        ctx.moveTo(this.width * ax + sway * 0.4, 0);
        ctx.quadraticCurveTo(
          this.width * ax + sway,
          this.height * 0.24,
          this.width * (0.43 + i * 0.025),
          this.height * 0.46
        );
        ctx.stroke();
      });

      // Falling eerie yellow Daoist seal talismans in Inner Realm!
      for (const tal of this.talismans) {
        ctx.save();
        ctx.translate(tal.x, tal.y);
        ctx.rotate(tal.rot);
        ctx.fillStyle = 'rgba(253, 224, 71, 0.72)';
        ctx.fillRect(-5, -11, 10, 22);
        ctx.strokeStyle = '#dc2626';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(0, -7);
        ctx.lineTo(-2, 0);
        ctx.lineTo(2, 4);
        ctx.lineTo(-1, 8);
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    } else {
      // Surface Realm: golden sunbeam rays & drifting auspicious clouds
      ctx.save();
      ctx.fillStyle = 'rgba(255, 235, 165, 0.05)';
      for (let i = 0; i < 4; i++) {
        const rx = this.width * (0.15 + i * 0.22) + Math.sin(this.elapsed * 0.4 + i) * 20;
        ctx.beginPath();
        ctx.moveTo(rx, 0);
        ctx.lineTo(rx + 95, 0);
        ctx.lineTo(rx - 40, this.height);
        ctx.lineTo(rx - 140, this.height);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    // Draw aligned Boss sprite
    const [surfBoss, innerBoss] = this.loadBossImages(this.stage.bossSprite);
    this.drawBossSprite(isInner ? innerBoss : surfBoss, isInner);

    // Draw Our Cultivator & Orbiting Spirit Swords on Left Foreground!
    this.drawPlayerCultivator();

    // Ambient glowing spirit motes / ghost flames
    ctx.save();
    for (let i = 0; i < 16; i++) {
      const px = ((i * 97 + this.elapsed * (isInner ? -22 : 16)) % this.width + this.width) % this.width;
      const py = ((i * 61 + Math.sin(this.elapsed * 1.4 + i) * 32) % this.height + this.height) % this.height;
      ctx.fillStyle = isInner
        ? i % 3 === 0 ? 'rgba(45, 212, 191, 0.6)' : 'rgba(255, 75, 92, 0.55)'
        : 'rgba(255, 224, 140, 0.45)';
      ctx.beginPath();
      ctx.arc(px, py, isInner ? 2.8 : 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Hotspots
    for (const hs of this.stage.hotspots) {
      const hx = (hs.nx + this.bossOffsetX) * this.width;
      const hy = hs.ny * this.height;
      const revealed = this.revealedIds.has(hs.id);
      const prog = this.scanProgress.get(hs.id) ?? 0;

      ctx.save();
      if (!revealed) {
        const pulse = 1 + 0.16 * Math.sin(this.elapsed * 4.5);
        ctx.strokeStyle = isInner ? 'rgba(255, 72, 88, 0.95)' : 'rgba(255, 214, 102, 0.78)';
        ctx.lineWidth = isInner ? 3 : 2.2;
        ctx.setLineDash(isInner ? [] : [5, 5]);
        ctx.beginPath();
        ctx.arc(hx, hy, 22 * pulse, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        if (prog > 0.02) {
          ctx.strokeStyle = '#ffd166';
          ctx.lineWidth = 4.5;
          ctx.beginPath();
          ctx.arc(hx, hy, 29, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * prog);
          ctx.stroke();
        }

        const tag = isInner ? `⚡ 照破真相：${hs.label}` : `🔍 疑点：${hs.label}`;
        ctx.font = 'bold 13px "PingFang SC", "Microsoft YaHei", sans-serif';
        const tw = ctx.measureText(tag).width + 18;
        ctx.fillStyle = isInner ? 'rgba(85, 8, 22, 0.9)' : 'rgba(15, 25, 32, 0.8)';
        ctx.beginPath();
        ctx.roundRect(hx - tw / 2, hy + 28, tw, 24, 12);
        ctx.fill();
        ctx.strokeStyle = isInner ? '#ff5964' : '#d4a373';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.fillStyle = isInner ? '#ffe4e6' : '#fef3c7';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(tag, hx, hy + 40);
      } else if (isInner) {
        ctx.fillStyle = 'rgba(127, 29, 29, 0.84)';
        ctx.font = 'bold 12px "PingFang SC", "Microsoft YaHei", sans-serif';
        const tag = `✓ ${hs.innerRevealTitle}`;
        const tw = ctx.measureText(tag).width + 16;
        ctx.beginPath();
        ctx.roundRect(hx - tw / 2, hy + 20, tw, 22, 10);
        ctx.fill();
        ctx.strokeStyle = '#ffd166';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = '#fde68a';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(tag, hx, hy + 31);
      }
      ctx.restore();
    }
  }

  private renderMirrorBezel(): void {
    const ctx = this.ctx;
    const skin = MIRROR_SKINS.find((s) => s.id === this.skinId) ?? MIRROR_SKINS[0];
    const r = this.mirrorRadius;

    ctx.save();
    const glassGrad = ctx.createRadialGradient(this.mx, this.my, r * 0.55, this.mx, this.my, r);
    glassGrad.addColorStop(0, 'rgba(255,255,255,0)');
    glassGrad.addColorStop(1, `rgba(220, 38, 38, ${0.2 + (this.corruption / 100) * 0.24})`);
    ctx.fillStyle = glassGrad;
    ctx.beginPath();
    ctx.arc(this.mx, this.my, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowColor = 'rgba(0, 0, 0, 0.78)';
    ctx.shadowBlur = 20;
    ctx.strokeStyle = skin.outerColor;
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.arc(this.mx, this.my, r + 5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.shadowBlur = 0;

    ctx.strokeStyle = skin.innerColor;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(this.mx, this.my, r + 5, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = skin.accentColor;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(this.mx, this.my, r - 1, 0, Math.PI * 2);
    ctx.stroke();

    const spin = this.elapsed * 0.25;
    ctx.font = 'bold 12px serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < 8; i++) {
      const a = spin + (i * Math.PI) / 4;
      const sx = this.mx + Math.cos(a) * (r + 5);
      const sy = this.my + Math.sin(a) * (r + 5);
      ctx.fillStyle = '#181410';
      ctx.beginPath();
      ctx.arc(sx, sy, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = skin.outerColor;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = '#fef3c7';
      ctx.fillText(TRIGRAM_GLYPHS[i], sx, sy + 0.5);
    }

    ctx.strokeStyle = 'rgba(255, 250, 235, 0.3)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(this.mx, this.my, r - 11, -Math.PI * 0.82, -Math.PI * 0.42);
    ctx.stroke();
    ctx.restore();
  }

  private renderVFX(): void {
    const ctx = this.ctx;

    // 1. Giant Summoned Bagua Array Rings
    for (const sm of this.summons) {
      const ratio = sm.life / sm.maxLife;
      const alpha = ratio < 0.2 ? ratio / 0.2 : Math.max(0, 1 - (ratio - 0.2) / 0.8);
      ctx.save();
      ctx.globalAlpha = alpha * 0.85;
      ctx.translate(sm.x, sm.y);
      ctx.rotate(sm.spin);
      ctx.shadowColor = sm.color;
      ctx.shadowBlur = 24;
      ctx.strokeStyle = sm.color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, sm.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, sm.radius * 0.72, 0, Math.PI * 2);
      ctx.stroke();
      // Octagon Bagua star inside
      ctx.beginPath();
      for (let i = 0; i <= 8; i++) {
        const a = (i * Math.PI) / 4;
        const px = Math.cos(a) * sm.radius * 0.92;
        const py = Math.sin(a) * sm.radius * 0.92;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.font = `bold ${Math.round(sm.radius * 0.14)}px serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#fef08a';
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4 + Math.PI / 8;
        ctx.fillText(TRIGRAM_GLYPHS[i], Math.cos(a) * sm.radius * 0.84, Math.sin(a) * sm.radius * 0.84);
      }
      ctx.restore();
    }

    // 2. Golden Shield Dome
    if (this.shieldDomeTime > 0) {
      const alpha = Math.min(1, this.shieldDomeTime / 0.5) * 0.55;
      ctx.save();
      ctx.globalAlpha = alpha;
      const g = ctx.createRadialGradient(this.width * 0.22, this.height, 20, this.width * 0.22, this.height, 220);
      g.addColorStop(0, 'rgba(56, 189, 248, 0.05)');
      g.addColorStop(0.8, 'rgba(56, 189, 248, 0.35)');
      g.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(this.width * 0.22, this.height, 220, Math.PI, 0);
      ctx.fill();
      ctx.strokeStyle = '#7dd3fc';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(this.width * 0.22, this.height, 195, Math.PI, 0);
      ctx.stroke();
      ctx.restore();
    }

    // 3. Shockwaves
    for (const sw of this.shockwaves) {
      const alpha = Math.max(0, 1 - sw.life / sw.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = sw.color;
      ctx.lineWidth = 4.5 * alpha + 1;
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 4. Sword / Karma Slash Lines
    for (const sl of this.slashes) {
      const alpha = Math.max(0, 1 - sl.life / sl.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.shadowColor = sl.color;
      ctx.shadowBlur = 18;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = sl.width * alpha;
      ctx.beginPath();
      ctx.moveTo(sl.x1, sl.y1);
      ctx.lineTo(sl.x2, sl.y2);
      ctx.stroke();
      ctx.strokeStyle = sl.color;
      ctx.lineWidth = sl.width * 1.9 * alpha;
      ctx.globalAlpha = alpha * 0.55;
      ctx.stroke();
      ctx.restore();
    }

    // 5. Lightning Bolts
    for (const bolt of this.lightnings) {
      const alpha = Math.max(0, 1 - bolt.life / bolt.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.shadowColor = bolt.color;
      ctx.shadowBlur = 24;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = bolt.width * alpha;
      ctx.beginPath();
      bolt.points.forEach(([x, y], idx) => (idx === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.stroke();
      ctx.strokeStyle = bolt.color;
      ctx.lineWidth = bolt.width * 2.2 * alpha;
      ctx.globalAlpha = alpha * 0.6;
      ctx.stroke();
      ctx.restore();
    }

    // 6. Projectiles
    for (const p of this.projectiles) {
      ctx.save();
      ctx.shadowColor = p.color;
      ctx.shadowBlur = 16;
      const ang = Math.atan2(p.ty - p.sy, p.tx - p.sx);
      ctx.translate(p.x, p.y);
      ctx.rotate(ang);
      if (p.kind === 'SWORD' || p.kind === 'ARROW') {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(24, 0);
        ctx.lineTo(-14, -6);
        ctx.lineTo(-6, 0);
        ctx.lineTo(-14, 6);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 2.5;
        ctx.stroke();
      } else if (p.kind === 'PAPER') {
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(-8, -10, 16, 20);
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 2;
        ctx.strokeRect(-8, -10, 16, 20);
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(0, 0, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 7. Particles
    for (const pt of this.particles) {
      const alpha = Math.max(0, (1 - pt.life / pt.maxLife) * pt.alpha);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 8. Floating Damage / Truth Texts
    for (const fl of this.floats) {
      const ratio = fl.life / fl.maxLife;
      const alpha = ratio < 0.7 ? 1 : Math.max(0, (1 - ratio) / 0.3);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${Math.round(30 * fl.scale)}px "PingFang SC", "Microsoft YaHei", serif`;
      ctx.lineWidth = 5.5;
      ctx.strokeStyle = 'rgba(10, 8, 12, 0.94)';
      ctx.strokeText(fl.text, fl.x, fl.y);
      ctx.fillStyle = fl.color;
      ctx.fillText(fl.text, fl.x, fl.y);
      if (fl.subText) {
        ctx.font = 'bold 14px "PingFang SC", "Microsoft YaHei", sans-serif';
        ctx.lineWidth = 3.5;
        ctx.strokeText(fl.subText, fl.x, fl.y + 24);
        ctx.fillStyle = '#fef3c7';
        ctx.fillText(fl.subText, fl.x, fl.y + 24);
      }
      ctx.restore();
    }

    // 9. Cinematic Cut-In Banners & Letterbox Bars (Boss Entrance & Trick Breakthrough!)
    for (const ci of this.cutIns) {
      const t = ci.life / ci.maxLife;
      const alpha = t < 0.15 ? t / 0.15 : t > 0.78 ? Math.max(0, (1 - t) / 0.22) : 1;
      ctx.save();
      ctx.globalAlpha = alpha;

      // Top & bottom cinema letterbox bars
      const barH = ci.isBossIntro ? 32 : 42;
      ctx.fillStyle = 'rgba(6, 8, 12, 0.88)';
      ctx.fillRect(0, 0, this.width, barH);
      ctx.fillRect(0, this.height - barH, this.width, barH);

      // Center dramatic scroll ribbon
      const bandY = ci.isBossIntro ? this.height * 0.72 : this.height * 0.44;
      const grad = ctx.createLinearGradient(0, bandY - 40, this.width, bandY + 40);
      grad.addColorStop(0, 'rgba(12, 10, 14, 0)');
      grad.addColorStop(0.2, ci.isBossIntro ? 'rgba(32, 10, 14, 0.92)' : 'rgba(65, 16, 10, 0.94)');
      grad.addColorStop(0.8, ci.isBossIntro ? 'rgba(32, 10, 14, 0.92)' : 'rgba(65, 16, 10, 0.94)');
      grad.addColorStop(1, 'rgba(12, 10, 14, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, bandY - 38, this.width, 76);

      ctx.strokeStyle = ci.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(80, bandY - 38);
      ctx.lineTo(this.width - 80, bandY - 38);
      ctx.moveTo(80, bandY + 38);
      ctx.lineTo(this.width - 80, bandY + 38);
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${ci.isBossIntro ? 26 : 30}px "Songti SC", "SimSun", serif`;
      ctx.fillStyle = ci.color;
      ctx.fillText(ci.title, this.width * 0.5, bandY - 9);

      ctx.font = 'bold 13.5px "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.fillStyle = '#fef3c7';
      ctx.fillText(ci.subtitle, this.width * 0.5, bandY + 18);
      ctx.restore();
    }

    // 10. Full-Screen Thunder / Trick Impact Flash & Player Hit Edge
    if (this.screenFlashAlpha > 0) {
      ctx.save();
      ctx.globalAlpha = this.screenFlashAlpha;
      ctx.fillStyle = this.screenFlashColor;
      ctx.fillRect(0, 0, this.width, this.height);
      ctx.restore();
    }

    if (this.playerHitFlash > 0) {
      ctx.save();
      const alpha = (this.playerHitFlash / 0.42) * 0.48;
      ctx.strokeStyle = `rgba(220, 38, 38, ${alpha})`;
      ctx.lineWidth = 28;
      ctx.strokeRect(0, 0, this.width, this.height);
      ctx.restore();
    }
  }

  private render(): void {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.width, this.height);

    ctx.save();
    if (this.shakeTime > 0) {
      const dx = (Math.random() - 0.5) * 2 * this.shakeIntensity;
      const dy = (Math.random() - 0.5) * 2 * this.shakeIntensity;
      ctx.translate(dx, dy);
    }

    if (this.mirrorLockedFull) {
      this.renderRealmLayer(true);
      ctx.save();
      ctx.strokeStyle = 'rgba(220, 38, 38, 0.65)';
      ctx.lineWidth = 6;
      ctx.strokeRect(3, 3, this.width - 6, this.height - 6);
      ctx.restore();
    } else {
      this.renderRealmLayer(false);
      ctx.save();
      ctx.beginPath();
      ctx.arc(this.mx, this.my, this.mirrorRadius, 0, Math.PI * 2);
      ctx.clip();
      this.renderRealmLayer(true);
      ctx.restore();
      this.renderMirrorBezel();
    }

    this.renderVFX();
    ctx.restore();
  }
}
