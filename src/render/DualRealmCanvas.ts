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
  onImpactDone: boolean;
}

interface LightningBolt {
  points: [number, number][];
  life: number;
  maxLife: number;
  color: string;
}

const TRIGRAM_GLYPHS = ['☰', '☱', '☲', '☳', '☴', '☵', '☶', '☷'];

export interface DualRealmCallbacks {
  onHotspotScanned: (hotspotId: string) => void;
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
  private mirrorLockedFull = false;
  private targetMx = 480;
  private targetMy = 250;
  private mx = 480;
  private my = 250;
  private mirrorRadius = 118;

  // Scan progress per hotspot
  private scanProgress = new Map<string, number>();

  // Juice / VFX state
  private hitstopMs = 0;
  private shakeTime = 0;
  private shakeIntensity = 0;
  private bossHitFlash = 0;
  private playerHitFlash = 0;

  private particles: Particle[] = [];
  private shockwaves: Shockwave[] = [];
  private floats: FloatingText[] = [];
  private projectiles: Projectile[] = [];
  private lightnings: LightningBolt[] = [];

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
    this.startLoop();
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
      './assets/bg/gen4_surface.jpg',
      './assets/bg/gen4_inner.jpg',
      './assets/bosses/elder_surface.png',
      './assets/bosses/elder_inner.png',
      './assets/bosses/merchant_surface.png',
      './assets/bosses/merchant_inner.png',
      './assets/bosses/patriarch_surface.png',
      './assets/bosses/patriarch_inner.png',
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
      this.tryImmediateHotspotClick(x, y);
    };

    this.canvas.addEventListener('pointermove', (e) => {
      onMove(e.clientX, e.clientY);
    });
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
      const hx = hs.nx * this.width;
      const hy = hs.ny * this.height;
      const dist = Math.hypot(x - hx, y - hy);
      if (dist <= this.mirrorRadius + 16) {
        this.triggerTruthBurst(hx, hy, hs.innerRevealTitle);
        this.callbacks.onHotspotScanned(hs.id);
        return;
      }
    }
  }

  // --- Public VFX Triggers ---

  public triggerTruthBurst(x: number, y: number, title: string): void {
    this.hitstopMs = 48;
    this.shakeTime = 0.34;
    this.shakeIntensity = 9;
    this.shockwaves.push({
      x,
      y,
      r: 22,
      maxR: 260,
      color: '#ef4444',
      life: 0,
      maxLife: 0.55,
    });
    this.shockwaves.push({
      x,
      y,
      r: 12,
      maxR: 190,
      color: '#ffd166',
      life: 0,
      maxLife: 0.42,
    });
    for (let i = 0; i < 28; i++) {
      const ang = (Math.PI * 2 * i) / 28 + Math.random() * 0.2;
      const spd = 80 + Math.random() * 210;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: 2.5 + Math.random() * 4,
        life: 0,
        maxLife: 0.5 + Math.random() * 0.4,
        color: i % 2 === 0 ? '#ef4444' : '#ffd166',
        alpha: 1,
      });
    }
    this.floats.push({
      x: Math.max(160, Math.min(this.width - 160, x)),
      y: Math.max(90, y - 24),
      vy: -36,
      text: `【照破真相】`,
      subText: title,
      color: '#ffd166',
      scale: 1.15,
      life: 0,
      maxLife: 1.5,
    });
  }

  public playPulseVolley(hits: PayloadHit[], totalDamage: number, totalShield: number): void {
    const bossX = this.width * 0.5;
    const bossY = this.height * 0.44;

    if (hits.length === 0 && totalDamage > 0) {
      this.spawnProjectile(this.width * 0.85, this.height * 0.85, bossX, bossY, '#34d399', 'ORB', totalDamage, '灵气冲击');
      return;
    }

    hits.forEach((h, idx) => {
      const delay = idx * 85;
      window.setTimeout(() => {
        const sx = this.width * (0.2 + (h.col + 0.5) * 0.24);
        const sy = this.height * 0.92;
        const tx = bossX + (Math.random() - 0.5) * 90;
        const ty = bossY + (Math.random() - 0.5) * 90;
        const elemInfo = ELEMENT_LABELS[h.element];
        let kind: Projectile['kind'] = 'ORB';
        if (h.itemId === 'split_sword') kind = 'SWORD';
        else if (h.itemId === 'mojia_crossbow') kind = 'ARROW';
        else if (h.itemId === 'paper_effigy') kind = 'PAPER';
        else if (h.itemId === 'thunder_rod') kind = 'THUNDER';
        else if (h.isForbiddenBoosted || h.itemId === 'soul_banner') kind = 'KARMA';

        if (kind === 'THUNDER') {
          this.spawnLightning(tx, 0, tx, ty, '#d8b4fe');
          this.bossHitFlash = 0.28;
          this.shakeTime = 0.32;
          this.shakeIntensity = 12;
          this.spawnDamageFloat(tx, ty - 20, h.damage, `${h.itemName} 紫霄雷罚!`, '#e9d5ff', 1.35);
          this.callbacks.onProjectileImpact?.(true, true);
        } else {
          this.spawnProjectile(sx, sy, tx, ty, elemInfo.color, kind, h.damage, h.itemName);
        }
      }, delay);
    });

    if (totalShield > 0) {
      this.floats.push({
        x: this.width * 0.19,
        y: this.height * 0.78,
        vy: -32,
        text: `护盾 +${totalShield}`,
        color: '#38bdf8',
        scale: 1.05,
        life: 0,
        maxLife: 1.25,
      });
    }
  }

  public playTrickVFX(title: string, damage: number): void {
    const bx = this.width * 0.5;
    const by = this.height * 0.44;
    this.hitstopMs = 55;
    this.shakeTime = 0.45;
    this.shakeIntensity = 14;
    this.bossHitFlash = 0.42;
    this.spawnLightning(bx - 40, 0, bx, by, '#fbbf24');
    this.spawnLightning(bx + 50, 0, bx, by, '#ef4444');
    this.shockwaves.push({ x: bx, y: by, r: 18, maxR: 340, color: '#fbbf24', life: 0, maxLife: 0.65 });
    this.spawnDamageFloat(bx, by - 40, damage, `【破局绝技】${title}`, '#ffd166', 1.45);
  }

  public playEnemyAttackVFX(damage: number, blocked: number, reflected: number): void {
    this.playerHitFlash = damage > 0 ? 0.35 : 0.14;
    this.shakeTime = damage > 0 ? 0.28 : 0.14;
    this.shakeIntensity = damage > 0 ? 10 : 4;
    if (damage > 0) {
      this.floats.push({
        x: this.width * 0.22,
        y: this.height * 0.65,
        vy: -38,
        text: `-${damage} 气血`,
        subText: blocked > 0 ? `护盾格挡 ${blocked}` : undefined,
        color: '#ff5964',
        scale: 1.2,
        life: 0,
        maxLife: 1.2,
      });
    } else if (blocked > 0) {
      this.floats.push({
        x: this.width * 0.22,
        y: this.height * 0.65,
        vy: -34,
        text: `完全格挡 (${blocked})`,
        color: '#38bdf8',
        scale: 1.08,
        life: 0,
        maxLife: 1.1,
      });
    }
    if (reflected > 0) {
      this.bossHitFlash = 0.2;
      this.spawnDamageFloat(this.width * 0.56, this.height * 0.38, reflected, '因果反伤!', '#fb923c', 1.1);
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
    label: string
  ): void {
    this.projectiles.push({
      x: sx,
      y: sy,
      sx,
      sy,
      tx,
      ty,
      progress: 0,
      speed: 2.9,
      color,
      kind,
      damage,
      label,
      onImpactDone: false,
    });
  }

  private spawnLightning(x1: number, y1: number, x2: number, y2: number, color: string): void {
    const pts: [number, number][] = [[x1, y1]];
    const segs = 8;
    for (let i = 1; i < segs; i++) {
      const t = i / segs;
      pts.push([
        x1 + (x2 - x1) * t + (Math.random() - 0.5) * 65,
        y1 + (y2 - y1) * t + (Math.random() - 0.5) * 20,
      ]);
    }
    pts.push([x2, y2]);
    this.lightnings.push({ points: pts, life: 0, maxLife: 0.36, color });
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
      vy: -44,
      text: `-${dmg}`,
      subText,
      color,
      scale,
      life: 0,
      maxLife: 1.25,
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

    // Gentle idle patrol when pointer is outside canvas so dual-realm hook is always visually captivating!
    if (!this.pointerActive && !this.mirrorLockedFull) {
      this.targetMx = this.width * 0.5 + Math.sin(this.elapsed * 0.65) * 145;
      this.targetMy = this.height * 0.42 + Math.sin(this.elapsed * 1.3) * 58;
    }

    const lerp = 1 - Math.exp(-15 * dt);
    this.mx += (this.targetMx - this.mx) * lerp;
    this.my += (this.targetMy - this.my) * lerp;

    if (this.shakeTime > 0) this.shakeTime = Math.max(0, this.shakeTime - dt);
    if (this.bossHitFlash > 0) this.bossHitFlash = Math.max(0, this.bossHitFlash - dt);
    if (this.playerHitFlash > 0) this.playerHitFlash = Math.max(0, this.playerHitFlash - dt);

    // Hotspot scanning while user actively hovers the Bronze Mirror over an unrevealed hotspot
    if (this.stage && (this.pointerActive || this.mirrorLockedFull)) {
      for (const hs of this.stage.hotspots) {
        if (this.revealedIds.has(hs.id)) continue;
        const hx = hs.nx * this.width;
        const hy = hs.ny * this.height;
        const inside = this.mirrorLockedFull || Math.hypot(this.mx - hx, this.my - hy) <= this.mirrorRadius * 0.92;
        const cur = this.scanProgress.get(hs.id) ?? 0;
        if (inside && this.pointerActive) {
          const next = cur + dt / 0.48;
          if (next >= 1) {
            this.scanProgress.delete(hs.id);
            this.triggerTruthBurst(hx, hy, hs.innerRevealTitle);
            this.callbacks.onHotspotScanned(hs.id);
          } else {
            this.scanProgress.set(hs.id, next);
          }
        } else if (cur > 0) {
          this.scanProgress.set(hs.id, Math.max(0, cur - dt * 1.4));
        }
      }
    }

    // Update projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.progress += dt * p.speed;
      const t = Math.min(1, p.progress);
      // Slight curved arc
      const midX = (p.sx + p.tx) * 0.5;
      const midY = Math.min(p.sy, p.ty) - 55;
      const inv = 1 - t;
      p.x = inv * inv * p.sx + 2 * inv * t * midX + t * t * p.tx;
      p.y = inv * inv * p.sy + 2 * inv * t * midY + t * t * p.ty;

      // Trail particle
      if (Math.random() < 0.65) {
        this.particles.push({
          x: p.x,
          y: p.y,
          vx: (Math.random() - 0.5) * 35,
          vy: (Math.random() - 0.5) * 35,
          size: 3,
          life: 0,
          maxLife: 0.25,
          color: p.color,
          alpha: 0.85,
        });
      }

      if (t >= 1 && !p.onImpactDone) {
        p.onImpactDone = true;
        this.bossHitFlash = 0.22;
        this.shakeTime = 0.2;
        this.shakeIntensity = p.damage >= 260 ? 9 : 5;
        this.shockwaves.push({
          x: p.tx,
          y: p.ty,
          r: 10,
          maxR: p.damage >= 260 ? 110 : 72,
          color: p.color,
          life: 0,
          maxLife: 0.34,
        });
        for (let k = 0; k < 14; k++) {
          const a = Math.random() * Math.PI * 2;
          const sp = 50 + Math.random() * 140;
          this.particles.push({
            x: p.tx,
            y: p.ty,
            vx: Math.cos(a) * sp,
            vy: Math.sin(a) * sp,
            size: 2.5 + Math.random() * 3.5,
            life: 0,
            maxLife: 0.38,
            color: p.color,
            alpha: 1,
          });
        }
        this.spawnDamageFloat(p.tx, p.ty - 14, p.damage, p.label, p.color, p.damage >= 300 ? 1.3 : 1.08);
        this.callbacks.onProjectileImpact?.(p.damage >= 260, false);
        this.projectiles.splice(i, 1);
      }
    }

    // Update particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life += dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      if (pt.life >= pt.maxLife) this.particles.splice(i, 1);
    }

    // Update shockwaves
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.life += dt;
      const ratio = sw.life / sw.maxLife;
      sw.r = 12 + (sw.maxR - 12) * (1 - Math.pow(1 - ratio, 2));
      if (sw.life >= sw.maxLife) this.shockwaves.splice(i, 1);
    }

    // Update floating text
    for (let i = this.floats.length - 1; i >= 0; i--) {
      const fl = this.floats[i];
      fl.life += dt;
      fl.y += fl.vy * dt;
      fl.vy *= 0.96;
      if (fl.life >= fl.maxLife) this.floats.splice(i, 1);
    }

    // Update lightning bolts
    for (let i = this.lightnings.length - 1; i >= 0; i--) {
      this.lightnings[i].life += dt;
      if (this.lightnings[i].life >= this.lightnings[i].maxLife) this.lightnings.splice(i, 1);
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

  private drawBossSprite(img: HTMLImageElement | undefined, isInner: boolean): void {
    if (!img || !img.complete || img.naturalWidth === 0 || !this.stage) return;
    const baseScale = this.stage.bossScale ?? 1.0;
    const breathe = Math.sin(this.elapsed * 2.1) * 5;
    const hitRecoil = this.bossHitFlash > 0 ? Math.sin(this.elapsed * 60) * 6 : 0;
    const drawH = this.height * 0.86 * baseScale;
    const drawW = drawH * (img.naturalWidth / img.naturalHeight);
    const x = (this.width - drawW) * 0.5 + hitRecoil;
    const y = this.height - drawH + 18 + breathe;

    this.ctx.save();
    if (this.bossHitFlash > 0) {
      this.ctx.filter = isInner ? 'brightness(1.55) contrast(1.2)' : 'brightness(1.45)';
    }
    this.ctx.drawImage(img, x, y, drawW, drawH);
    this.ctx.restore();
  }

  private renderRealmLayer(isInner: boolean): void {
    const ctx = this.ctx;
    if (!this.stage) return;

    const bg = this.images.get(isInner ? this.stage.bgInner : this.stage.bgSurface);
    this.drawCoverImage(bg);

    // Subtle atmospheric vignette so Boss pops crisply
    const vig = ctx.createRadialGradient(
      this.width * 0.5,
      this.height * 0.48,
      this.height * 0.16,
      this.width * 0.5,
      this.height * 0.5,
      this.width * 0.62
    );
    if (isInner) {
      vig.addColorStop(0, 'rgba(30, 4, 12, 0.08)');
      vig.addColorStop(1, 'rgba(18, 2, 8, 0.62)');
    } else {
      vig.addColorStop(0, 'rgba(12, 24, 24, 0.04)');
      vig.addColorStop(1, 'rgba(10, 18, 22, 0.45)');
    }
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, this.width, this.height);

    // Inner realm eerie animated red karma puppet threads descending from sky
    if (isInner) {
      ctx.save();
      ctx.strokeStyle = 'rgba(239, 35, 60, 0.72)';
      ctx.lineWidth = 1.6;
      const anchors = [0.38, 0.44, 0.5, 0.56, 0.62];
      anchors.forEach((ax, i) => {
        const sway = Math.sin(this.elapsed * 1.9 + i * 1.1) * 14;
        ctx.beginPath();
        ctx.moveTo(this.width * ax + sway * 0.4, 0);
        ctx.quadraticCurveTo(
          this.width * ax + sway,
          this.height * 0.22,
          this.width * (0.44 + i * 0.03),
          this.height * 0.46
        );
        ctx.stroke();
      });
      ctx.restore();
    }

    // Draw aligned Boss sprite!
    const [surfBoss, innerBoss] = this.loadBossImages(this.stage.bossSprite);
    this.drawBossSprite(isInner ? innerBoss : surfBoss, isInner);

    // Draw ambient motes
    ctx.save();
    for (let i = 0; i < 12; i++) {
      const px = ((i * 97 + this.elapsed * (isInner ? -16 : 14)) % this.width + this.width) % this.width;
      const py = ((i * 61 + Math.sin(this.elapsed + i) * 28) % this.height + this.height) % this.height;
      ctx.fillStyle = isInner ? 'rgba(255, 75, 92, 0.45)' : 'rgba(255, 224, 140, 0.4)';
      ctx.beginPath();
      ctx.arc(px, py, isInner ? 2.4 : 2.0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Draw hotspots cues appropriate for the layer
    for (const hs of this.stage.hotspots) {
      const hx = hs.nx * this.width;
      const hy = hs.ny * this.height;
      const revealed = this.revealedIds.has(hs.id);
      const prog = this.scanProgress.get(hs.id) ?? 0;

      ctx.save();
      if (!revealed) {
        const pulse = 1 + 0.14 * Math.sin(this.elapsed * 4.2);
        ctx.strokeStyle = isInner ? 'rgba(255, 72, 88, 0.92)' : 'rgba(255, 214, 102, 0.72)';
        ctx.lineWidth = isInner ? 2.8 : 2;
        ctx.setLineDash(isInner ? [] : [5, 5]);
        ctx.beginPath();
        ctx.arc(hx, hy, 22 * pulse, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        if (prog > 0.02) {
          ctx.strokeStyle = '#ffd166';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.arc(hx, hy, 28, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * prog);
          ctx.stroke();
        }

        // Crisp readable pill tag
        const tag = isInner ? `⚡ 点击/悬停照破：${hs.label}` : `🔍 疑点：${hs.label}`;
        ctx.font = 'bold 13px "PingFang SC", "Microsoft YaHei", sans-serif';
        const tw = ctx.measureText(tag).width + 18;
        ctx.fillStyle = isInner ? 'rgba(85, 8, 22, 0.88)' : 'rgba(15, 25, 32, 0.78)';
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
        // Already revealed truth stamp inside mirror
        ctx.fillStyle = 'rgba(127, 29, 29, 0.82)';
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
    // Subtle inner lens glass tint & crimson corruption aura
    const glassGrad = ctx.createRadialGradient(this.mx, this.my, r * 0.55, this.mx, this.my, r);
    glassGrad.addColorStop(0, 'rgba(255,255,255,0)');
    glassGrad.addColorStop(1, `rgba(220, 38, 38, ${0.18 + (this.corruption / 100) * 0.22})`);
    ctx.fillStyle = glassGrad;
    ctx.beginPath();
    ctx.arc(this.mx, this.my, r, 0, Math.PI * 2);
    ctx.fill();

    // Outer drop shadow
    ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
    ctx.shadowBlur = 18;

    // Main antique bronze outer ring
    ctx.strokeStyle = skin.outerColor;
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.arc(this.mx, this.my, r + 5, 0, Math.PI * 2);
    ctx.stroke();

    ctx.shadowBlur = 0;

    // Patinated inner channel
    ctx.strokeStyle = skin.innerColor;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(this.mx, this.my, r + 5, 0, Math.PI * 2);
    ctx.stroke();

    // Crimson cinnabar inner edge ring
    ctx.strokeStyle = skin.accentColor;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(this.mx, this.my, r - 1, 0, Math.PI * 2);
    ctx.stroke();

    // 8 slowly orbiting Bagua trigram studs around rim!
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

    // Specular curved highlight inside glass
    ctx.strokeStyle = 'rgba(255, 250, 235, 0.28)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(this.mx, this.my, r - 11, -Math.PI * 0.82, -Math.PI * 0.42);
    ctx.stroke();
    ctx.restore();
  }

  private renderVFX(): void {
    const ctx = this.ctx;

    // Shockwaves
    for (const sw of this.shockwaves) {
      const alpha = Math.max(0, 1 - sw.life / sw.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = sw.color;
      ctx.lineWidth = 4 * alpha + 1;
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Lightning bolts
    for (const bolt of this.lightnings) {
      const alpha = Math.max(0, 1 - bolt.life / bolt.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.shadowColor = bolt.color;
      ctx.shadowBlur = 22;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      bolt.points.forEach(([x, y], idx) => (idx === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.stroke();
      ctx.strokeStyle = bolt.color;
      ctx.lineWidth = 9;
      ctx.globalAlpha = alpha * 0.55;
      ctx.stroke();
      ctx.restore();
    }

    // Projectiles
    for (const p of this.projectiles) {
      ctx.save();
      ctx.shadowColor = p.color;
      ctx.shadowBlur = 14;
      const ang = Math.atan2(p.ty - p.sy, p.tx - p.sx);
      ctx.translate(p.x, p.y);
      ctx.rotate(ang);
      if (p.kind === 'SWORD' || p.kind === 'ARROW') {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(18, 0);
        ctx.lineTo(-10, -5);
        ctx.lineTo(-4, 0);
        ctx.lineTo(-10, 5);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 2;
        ctx.stroke();
      } else if (p.kind === 'PAPER') {
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(-7, -9, 14, 18);
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 1.8;
        ctx.strokeRect(-7, -9, 14, 18);
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(0, 0, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(0, 0, 4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Particles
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

    // Floating Damage / Synergy Texts
    for (const fl of this.floats) {
      const ratio = fl.life / fl.maxLife;
      const alpha = ratio < 0.7 ? 1 : Math.max(0, (1 - ratio) / 0.3);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${Math.round(28 * fl.scale)}px "PingFang SC", "Microsoft YaHei", serif`;
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(10, 8, 12, 0.92)';
      ctx.strokeText(fl.text, fl.x, fl.y);
      ctx.fillStyle = fl.color;
      ctx.fillText(fl.text, fl.x, fl.y);
      if (fl.subText) {
        ctx.font = 'bold 13px "PingFang SC", "Microsoft YaHei", sans-serif';
        ctx.lineWidth = 3.5;
        ctx.strokeText(fl.subText, fl.x, fl.y + 22);
        ctx.fillStyle = '#fef3c7';
        ctx.fillText(fl.subText, fl.x, fl.y + 22);
      }
      ctx.restore();
    }

    // Player hit crimson edge flash
    if (this.playerHitFlash > 0) {
      ctx.save();
      const alpha = (this.playerHitFlash / 0.35) * 0.42;
      ctx.strokeStyle = `rgba(220, 38, 38, ${alpha})`;
      ctx.lineWidth = 26;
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
      // Full-screen Inner Truth Mode!
      this.renderRealmLayer(true);
      ctx.save();
      ctx.strokeStyle = 'rgba(220, 38, 38, 0.65)';
      ctx.lineWidth = 6;
      ctx.strokeRect(3, 3, this.width - 6, this.height - 6);
      ctx.restore();
    } else {
      // 1. Draw full Surface Realm
      this.renderRealmLayer(false);

      // 2. Clip circular Jiantian Bronze Mirror Lens -> draw Inner Truth Realm seamlessly aligned!
      ctx.save();
      ctx.beginPath();
      ctx.arc(this.mx, this.my, this.mirrorRadius, 0, Math.PI * 2);
      ctx.clip();
      this.renderRealmLayer(true);
      ctx.restore();

      // 3. Draw ornate Bronze Mirror frame & orbiting trigrams
      this.renderMirrorBezel();
    }

    // 4. Draw projectiles, lightning, shockwaves, floating crit numbers
    this.renderVFX();
    ctx.restore();
  }
}
