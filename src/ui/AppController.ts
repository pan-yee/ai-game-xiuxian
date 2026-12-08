import type { Direction, ModalKind, PlaytestSnapshot, ScreenMode } from '../types';
import { GameState } from '../core/GameState';
import { computeSlotSynergy, rotateDirection } from '../core/BaguaEngine';
import { BAGUA_ITEMS, CATEGORY_LABELS, ELEMENT_LABELS, getItemById } from '../data/items';
import { ANCESTOR_ORIGINS, DAO_FRUIT_TRAITS, MIRROR_SKINS } from '../data/traits';
import { STAGES } from '../data/stages';
import { AudioEngine } from '../audio/AudioEngine';
import { DualRealmCanvas } from '../render/DualRealmCanvas';
import { exportChroniclePoster } from '../render/ChroniclePoster';
import type { IPlatformBridge } from '../platform/PlatformAdapter';

const DIR_ARROW: Record<Direction, string> = {
  TOP: '▲',
  RIGHT: '►',
  BOTTOM: '▼',
  LEFT: '◄',
};

// Slot centers inside 100x100 SVG coordinate space matching .bagua-grid-overlay (top/left 13.6%, size 72.8%, gap 4.5%)
function slotCenterPct(row: number, col: number): [number, number] {
  const origin = 13.6;
  const total = 72.8;
  const gap = total * 0.045;
  const cell = (total - 2 * gap) / 3;
  const cx = origin + col * (cell + gap) + cell * 0.5;
  const cy = origin + row * (cell + gap) + cell * 0.5;
  return [cx, cy];
}

export class AppController {
  private dualCanvas: DualRealmCanvas | null = null;
  private mountedScreen: ScreenMode | null = null;
  private hoveredItemId: string | null = null;
  private dragSource: { kind: 'BAG'; index: number } | { kind: 'SLOT'; index: number } | null = null;
  private pulseLockedUntil = 0;
  private launchSeed: number | null = null;

  constructor(
    private root: HTMLElement,
    public state: GameState,
    private audio: AudioEngine,
    private platform: IPlatformBridge
  ) {
    this.applyLaunchChallengeParams();
    this.wireCallbacks();
    this.bindGlobalKeys();
    this.exposePlaytestBridge();
    this.render();
  }

  private applyLaunchChallengeParams(): void {
    try {
      const q = new URLSearchParams(window.location.search);
      const seedParam = Number(q.get('seed'));
      const originParam = q.get('origin');
      if (Number.isFinite(seedParam) && seedParam > 0) {
        this.launchSeed = seedParam;
        this.state.setSeed(seedParam);
      }
      if (originParam && ANCESTOR_ORIGINS.some((o) => o.id === originParam)) {
        this.state.selectedOriginId = originParam;
      }
    } catch {}
  }

  private wireCallbacks(): void {
    this.state.callbacks = {
      onStateChanged: () => this.render(),
      onTruthRevealed: (_hsId, _allDone) => {
        this.audio.unlock();
        this.audio.playMirrorReveal();
        this.platform.vibrateShort('heavy');
      },
      onTrickTriggered: (stage, dmg) => {
        this.audio.unlock();
        this.audio.playAttackHit(true, true);
        this.audio.playVoice('trick');
        this.platform.vibrateShort('heavy');
        this.dualCanvas?.playTrickVFX(stage.trickActionName, dmg);
        if (this.state.stageIndex === 0) {
          this.platform.recordHighlightClip?.('STOP_AND_SHARE', `鉴仙录首关破局：${stage.trickActionName}！`);
        }
      },
      onPulseAnimated: (evalRes) => {
        this.pulseLockedUntil = Date.now() + 420;
        this.audio.unlock();
        evalRes.links.slice(0, 8).forEach((ln, idx) => {
          window.setTimeout(() => this.audio.playQiHop(ln.hop + idx * 0.2), idx * 55);
        });
        const board = this.root.querySelector('.bagua-board-stage');
        if (board) {
          board.classList.remove('pulse-firing');
          void (board as HTMLElement).offsetWidth;
          board.classList.add('pulse-firing');
          window.setTimeout(() => board.classList.remove('pulse-firing'), 420);
        }
        this.dualCanvas?.playPulseVolley(evalRes.hits, evalRes.totalDamage, evalRes.totalShield);
      },
      onEnemyAttack: (_intent, hpLoss, blocked, reflected) => {
        window.setTimeout(() => {
          this.audio.playEnemyHit();
          this.dualCanvas?.playEnemyAttackVFX(hpLoss, blocked, reflected);
        }, 320);
      },
      onLoanDefaulted: (amount, _headline) => {
        this.audio.playCoinJackpot();
        this.platform.vibrateShort('medium');
        this.platform.recordHighlightClip?.('STOP_AND_SHARE', `鉴仙录名场面：老祖坐化当场销账 ${amount.toLocaleString()} 灵石！`);
      },
    };
  }

  private bindGlobalKeys(): void {
    window.addEventListener('keydown', (e) => {
      if (this.state.screen !== 'PLAYING') return;
      if (e.code === 'Space' && this.state.modal === 'NONE') {
        e.preventDefault();
        if (Date.now() < this.pulseLockedUntil) return;
        if (this.state.stageIndex === 0 && !this.state.isAllTruthRevealed() && this.state.turn <= 1) return;
        this.audio.unlock();
        this.state.executePulseTurn();
      } else if (e.key.toLowerCase() === 'm' && this.state.modal === 'NONE') {
        this.state.openMarket();
      } else if (e.key.toLowerCase() === 'v' && this.state.modal === 'NONE') {
        this.dualCanvas?.toggleFullInnerView();
        this.renderPlayView();
      } else if (e.key === 'Escape' && this.state.modal !== 'NONE') {
        this.state.closeModal();
      }
    });
  }

  private exposePlaytestBridge(): void {
    const ctrl = this;
    (window as any).__OHMYGAME_PLAYTEST__ = {
      snapshot(): PlaytestSnapshot {
        return ctrl.state.getSnapshot();
      },
      reset(): PlaytestSnapshot {
        ctrl.state.startNewRun(ctrl.state.selectedOriginId, ctrl.state.seed);
        return ctrl.state.getSnapshot();
      },
      setSeed(seed: number): PlaytestSnapshot {
        ctrl.state.setSeed(seed);
        return ctrl.state.getSnapshot();
      },
      step(count = 1): PlaytestSnapshot {
        for (let i = 0; i < count; i++) {
          if (ctrl.state.screen === 'TITLE') {
            ctrl.state.startNewRun(ctrl.state.selectedOriginId, ctrl.state.seed);
          } else if (ctrl.state.modal === 'DRAFT' && ctrl.state.draftChoices.length > 0) {
            ctrl.state.pickDraftItem(ctrl.state.draftChoices[0]);
          } else if (ctrl.state.modal === 'ASCENSION' && ctrl.state.ascensionTraitChoices.length > 0) {
            ctrl.state.selectAscensionTrait(ctrl.state.ascensionTraitChoices[0].id);
          } else if (ctrl.state.modal === 'MADNESS' && ctrl.state.activeMadness) {
            ctrl.state.resolveMadnessOption(ctrl.state.activeMadness.options[0].id);
          } else if (ctrl.state.screen === 'PLAYING' && ctrl.state.modal === 'NONE') {
            const st = ctrl.state.getCurrentStage();
            const unrev = st.hotspots.find((h) => !ctrl.state.revealedHotspotIds.has(h.id));
            if (unrev && ctrl.state.incense >= unrev.incenseCost) {
              ctrl.state.revealHotspot(unrev.id);
            } else if (ctrl.state.isAllTruthRevealed() && !ctrl.state.trickUsed) {
              ctrl.state.triggerTrickAction();
            } else {
              ctrl.state.executePulseTurn();
            }
          }
        }
        return ctrl.state.getSnapshot();
      },
    };
  }

  public render(): void {
    const scr = this.state.screen;
    if (scr !== this.mountedScreen) {
      if (this.dualCanvas) {
        this.dualCanvas.destroy();
        this.dualCanvas = null;
      }
      this.mountedScreen = scr;
      if (scr === 'PLAYING') {
        this.mountPlayShell();
      }
    }

    if (scr === 'TITLE') {
      this.renderTitleScreen();
    } else if (scr === 'PLAYING') {
      this.renderPlayView();
    } else {
      this.renderEndChronicleScreen();
    }
  }

  // ==================== TITLE SCREEN ====================

  private renderTitleScreen(): void {
    const meta = this.state.meta;
    const originsHtml = ANCESTOR_ORIGINS.map((o) => {
      const sel = o.id === this.state.selectedOriginId;
      const icons = o.startingItems
        .map((id) => {
          const it = getItemById(id);
          return it ? `<img class="mini-icon" src="${it.icon}" alt="${it.name}" title="${it.name}" />` : '';
        })
        .join('');
      return `
        <div class="origin-card ${sel ? 'selected' : ''}" data-origin="${o.id}" data-testid="origin-${o.id}">
          <div class="origin-head">
            <span class="origin-name">${o.name}</span>
            <span class="origin-sub">${o.title}</span>
          </div>
          <p class="origin-desc">${o.desc}</p>
          <div class="origin-items-row">
            ${icons}
            <span style="font-size:11px;color:#ffd166;margin-left:auto;">灵石 ${o.startingStones} · 香火 ${o.startingIncense}</span>
          </div>
        </div>
      `;
    }).join('');

    const skinsHtml = MIRROR_SKINS.map((sk) => {
      const unlocked = meta.unlockedSkins.includes(sk.id);
      const selected = meta.selectedSkin === sk.id;
      return `
        <button class="skin-chip ${selected ? 'selected' : ''} ${unlocked ? '' : 'locked'}"
          data-skin="${sk.id}" title="${unlocked ? sk.desc : sk.unlockHint}">
          <span class="skin-dot" style="background:${sk.outerColor};border-color:${sk.accentColor};"></span>
          <span>${sk.name}${unlocked ? '' : ' 🔒'}</span>
        </button>
      `;
    }).join('');

    this.root.innerHTML = `
      <div class="title-screen">
        <div class="title-backdrop" style="background-image:url('./assets/bg/key_art.jpg')"></div>
        <div class="title-vignette"></div>
        <div class="title-content">
          <div class="title-badge-row">
            <span class="pill-tag">表界 · 宋风青绿工笔</span>
            <span class="pill-tag crimson">里界 · 民俗克苏鲁照妖</span>
            <span class="pill-tag">九宫八卦拓扑构筑</span>
            <span class="pill-tag">五世十五关 · 百世传承</span>
          </div>
          <h1 class="main-title">鉴仙录：诡道百世</h1>
          <p class="main-subtitle">
            你不是修仙者，而是一面跌落凡间的先天灵宝「鉴天镜」。<br/>
            拖动铜镜照穿仙门长老吃人真相，拼装旋转九宫八卦灵气回路，借仙门高利贷坐化销账，庇护凡人李氏代代弑天证道！
          </p>

          <div class="origin-grid">${originsHtml}</div>

          <div class="skin-row">${skinsHtml}</div>

          <div class="title-cta-row">
            <button class="btn-hero" id="btnStartRun" data-testid="start-game-btn">执镜启程 · 开启第一世</button>
            <button class="btn-ghost" id="btnTitleCodex">📖 鉴仙图鉴 (${meta.discoveredItems.length}/${BAGUA_ITEMS.length})</button>
            <button class="btn-ghost" id="btnTitleGuide">📜 三分钟上手秘籍</button>
          </div>

          <div class="meta-strip">
            <span>最高通关：<b>${meta.bestStageCleared} / 15 关</b></span>
            <span>照破真相：<b>${meta.discoveredTruths.length} / 30 处</b></span>
            <span>巅峰单轮伤：<b>${meta.highestPulseDamage.toLocaleString()}</b></span>
            <span>累计人死债消：<b>${meta.totalDebtsDefaulted.toLocaleString()} 灵石</b></span>
          </div>
        </div>
        <div id="modalHost"></div>
      </div>
    `;

    this.root.querySelectorAll<HTMLElement>('[data-origin]').forEach((el) => {
      el.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playTileSnap(1);
        this.state.selectedOriginId = el.dataset.origin!;
        this.renderTitleScreen();
      });
    });

    this.root.querySelectorAll<HTMLElement>('[data-skin]').forEach((el) => {
      el.addEventListener('click', () => {
        const sid = el.dataset.skin as any;
        if (!this.state.meta.unlockedSkins.includes(sid)) return;
        this.audio.unlock();
        this.audio.playRotateTick();
        this.state.selectSkin(sid);
      });
    });

    this.root.querySelector('#btnStartRun')?.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playAscensionChord();
      this.platform.notifyGameplayStart?.();
      this.platform.recordHighlightClip?.('START');
      const useSeed = this.launchSeed ?? undefined;
      this.launchSeed = null;
      this.state.startNewRun(this.state.selectedOriginId, useSeed);
    });

    this.root.querySelector('#btnTitleCodex')?.addEventListener('click', () => {
      this.state.modal = 'CODEX';
      this.renderModal(this.root.querySelector('#modalHost')!);
    });

    this.root.querySelector('#btnTitleGuide')?.addEventListener('click', () => {
      this.state.modal = 'GUIDE';
      this.renderModal(this.root.querySelector('#modalHost')!);
    });

    if (this.state.modal !== 'NONE') {
      this.renderModal(this.root.querySelector('#modalHost')!);
    }
  }

  // ==================== MAIN PLAY SHELL ====================

  private mountPlayShell(): void {
    this.root.innerHTML = `
      <div class="game-shell">
        <header class="hud-bar" id="hudBar"></header>
        <main class="stage-workspace">
          <section class="left-stage-col">
            <div class="boss-banner" id="bossBanner"></div>
            <div class="canvas-frame">
              <canvas class="dual-canvas" id="dualRealmCanvas"></canvas>
              <div class="canvas-overlay-top" id="canvasTopBar"></div>
              <div class="canvas-overlay-bottom" id="canvasBottomBar"></div>
            </div>
            <div class="chronicle-strip" id="chronicleStrip"></div>
          </section>
          <aside class="right-bagua-col">
            <div class="bagua-header">
              <span class="bagua-title">九宫八卦衍道盘</span>
              <div style="display:flex;align-items:center;gap:6px;">
                <span class="bagua-hint">点格旋转 · 右键卸下</span>
                <button class="hud-btn active" id="btnAutoOpt" data-testid="auto-optimize-btn" title="自动装填并推演最高连携摆位与朝向">✨ 镜灵推演</button>
              </div>
            </div>
            <div class="bagua-board-stage" style="background-image:url('./assets/ui/bagua_board.png')">
              <svg class="bagua-circuit-svg" id="baguaCircuitSvg" viewBox="0 0 100 100" preserveAspectRatio="none"></svg>
              <div class="bagua-grid-overlay" id="baguaGridOverlay"></div>
            </div>
            <div class="forecast-strip" id="forecastStrip"></div>
            <div class="inspector-card" id="inspectorCard"></div>
            <div class="bag-section">
              <div class="bag-label-row">
                <span>灵物囊（点击选中放入九宫格，或直接拖拽）</span>
                <span id="bagCountLbl">0 件</span>
              </div>
              <div class="bag-tray" id="bagTray"></div>
            </div>
            <div class="action-stack" id="actionStack"></div>
          </aside>
        </main>
        <div class="mobile-sticky-bar" id="mobileStickyBar"></div>
      </div>
      <div id="modalHost"></div>
    `;

    const canvasEl = this.root.querySelector<HTMLCanvasElement>('#dualRealmCanvas')!;
    this.dualCanvas = new DualRealmCanvas(canvasEl, {
      onHotspotScanned: (hsId) => {
        return this.state.revealHotspot(hsId);
      },
      onMirrorBlendChange: (blend) => {
        this.audio.setMirrorBlend(blend);
      },
      onProjectileImpact: (heavy, isThunder) => {
        this.audio.playAttackHit(heavy, isThunder);
      },
    });

    this.root.querySelector('#btnAutoOpt')?.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playAscensionChord();
      this.state.autoOptimizeBoard();
    });
  }

  private renderPlayView(): void {
    const st = this.state;
    const stage = st.getCurrentStage();
    const p = st.patriarch;
    const preview = st.getPreviewPulse();
    const intent = st.getCurrentIntent();
    const allTruth = st.isAllTruthRevealed();

    this.audio.setBossMode(stage.isGenBoss);
    this.dualCanvas?.syncState(stage, st.revealedHotspotIds, st.meta.selectedSkin, p.corruption);

    // 1. HUD Bar
    const hpPct = Math.max(0, Math.min(100, (p.hp / p.maxHp) * 100));
    const agePct = Math.max(0, Math.min(100, (p.age / p.maxLifespan) * 100));
    const ageUrgent = p.maxLifespan - p.age <= 12;
    const corrDanger = p.corruption > 60;

    const hudEl = this.root.querySelector('#hudBar');
    if (hudEl) {
      hudEl.innerHTML = `
        <div class="hud-group">
          <div class="hud-patriarch">
            <span class="hud-patriarch-name">第${p.generation}世 · ${p.name}</span>
            <span class="hud-patriarch-realm">${p.realmName} · 第 ${st.stageIndex + 1}/15 关</span>
          </div>
          <div class="hud-stat" style="min-width:118px;">
            <div class="hud-stat-label"><span>气血${p.shield > 0 ? ` (+${p.shield}盾)` : ''}</span><span>${p.hp}/${p.maxHp}</span></div>
            <div class="mini-bar"><div class="mini-bar-fill hp" style="width:${hpPct}%"></div></div>
          </div>
          <div class="hud-stat" style="min-width:112px;">
            <div class="hud-stat-label"><span>寿元${ageUrgent ? ' ⚠将尽' : ''}</span><span>${p.age}/${p.maxLifespan}岁</span></div>
            <div class="mini-bar"><div class="mini-bar-fill age ${ageUrgent ? 'urgent' : ''}" style="width:${agePct}%"></div></div>
          </div>
          <div class="hud-stat" style="min-width:98px;">
            <div class="hud-stat-label"><span>心素异化</span><span style="color:${corrDanger ? '#ff6b78' : '#e2e8f0'}">${p.corruption}%</span></div>
            <div class="mini-bar"><div class="mini-bar-fill corr" style="width:${p.corruption}%"></div></div>
          </div>
          <div class="hud-stat" style="min-width:68px;">
            <div class="hud-stat-label"><span>香火清明</span></div>
            <div class="hud-stat-val jade">🔥 ${st.incense}</div>
          </div>
          <div class="hud-stat" style="min-width:74px;">
            <div class="hud-stat-label"><span>家族灵石</span></div>
            <div class="hud-stat-val gold">💎 ${st.spiritStones}</div>
          </div>
          ${
            p.debtAmount > 0
              ? `<div class="hud-stat" style="min-width:92px;">
                  <div class="hud-stat-label"><span>仙盟高利贷</span></div>
                  <div class="hud-stat-val debt">📜 ${p.debtAmount.toLocaleString()}</div>
                </div>`
              : ''
          }
        </div>
        <div class="hud-actions">
          <button class="hud-btn ${this.audio.isActive() ? 'active' : ''}" id="btnAudioToggle">
            ${this.audio.isActive() ? '🔊 音律开' : '🔇 音律关'}
          </button>
          <button class="hud-btn" id="btnHudCodex">📖 图鉴</button>
          <button class="hud-btn" id="btnHudGuide">❓ 玩法</button>
          <button class="hud-btn" id="btnHudTitle">🏠 首页</button>
        </div>
      `;

      hudEl.querySelector('#btnAudioToggle')?.addEventListener('click', () => {
        this.audio.toggleMute();
        this.renderPlayView();
      });
      hudEl.querySelector('#btnHudCodex')?.addEventListener('click', () => {
        this.state.modal = 'CODEX';
        this.renderModal(this.root.querySelector('#modalHost')!);
      });
      hudEl.querySelector('#btnHudGuide')?.addEventListener('click', () => {
        this.state.modal = 'GUIDE';
        this.renderModal(this.root.querySelector('#modalHost')!);
      });
      hudEl.querySelector('#btnHudTitle')?.addEventListener('click', () => {
        this.state.resetToTitle();
      });
    }

    // 2. Boss Banner
    const bossHpPct = Math.max(0, Math.min(100, (st.enemyHp / Math.max(1, st.enemyMaxHp)) * 100));
    const intentIcon =
      intent.type === 'TRIBULATION'
        ? '⚡'
        : intent.type === 'CORRUPT'
        ? '👁'
        : intent.type === 'LIFESPAN_DRAIN'
        ? '⏳'
        : intent.type === 'DEBT_COLLECT'
        ? '💰'
        : intent.type === 'SHIELD_BASH'
        ? '🛡'
        : '⚔';

    const bossBanner = this.root.querySelector('#bossBanner');
    if (bossBanner) {
      bossBanner.innerHTML = `
        <div class="boss-top-row">
          <div>
            <div class="stage-crumb">${stage.genTitle} · ${stage.sceneName}</div>
            <div class="boss-name-wrap">
              <span class="boss-name">${stage.enemyName}</span>
              <span class="boss-title">${stage.enemyTitle}</span>
            </div>
          </div>
          <div class="intent-pill" title="${intent.desc}">
            <span>下回合意图：${intentIcon} ${intent.label}</span>
            <b>${intent.damage}伤${intent.corruption ? ` +${intent.corruption}%心素` : ''}${intent.ageDrain ? ` -${intent.ageDrain}年` : ''}${intent.shieldGain ? ` +${intent.shieldGain}盾` : ''}</b>
          </div>
        </div>
        <div class="boss-hp-wrap">
          <div class="boss-hp-fill" style="width:${bossHpPct}%"></div>
          <div class="boss-hp-text">
            强敌气血 ${st.enemyHp.toLocaleString()} / ${st.enemyMaxHp.toLocaleString()}${st.enemyShield > 0 ? `   🛡 护盾 ${st.enemyShield}` : ''}
          </div>
        </div>
      `;
    }

    // 3. Canvas Overlay Bars
    const topBar = this.root.querySelector('#canvasTopBar');
    if (topBar) {
      const locked = this.dualCanvas?.isFullInnerView() ?? false;
      topBar.innerHTML = `
        <span class="canvas-chip ${allTruth ? 'revealed' : ''}">
          ${allTruth ? '👁 已照穿本关全部里界真相（伤害+30%）' : `🔍 拖动铜镜照穿疑点 (${st.revealedHotspotIds.size}/${stage.hotspots.length})`}
        </span>
        <button class="canvas-chip-btn ${locked ? 'locked' : ''}" id="btnToggleInner">
          ${locked ? '🔴 退出全屏里界' : '👁 锁定全屏里界 (V)'}
        </button>
      `;
      topBar.querySelector('#btnToggleInner')?.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playRotateTick();
        this.dualCanvas?.toggleFullInnerView();
        this.renderPlayView();
      });
    }

    const bottomBar = this.root.querySelector('#canvasBottomBar');
    if (bottomBar) {
      bottomBar.innerHTML = `
        <div>
          ${
            allTruth && !st.trickUsed
              ? `<button class="trick-cta" id="btnTriggerTrick" data-testid="trick-action-btn" title="${stage.trickActionDesc}">
                   ⚡ 发动破局绝技：${stage.trickActionName}
                 </button>`
              : st.trickUsed
              ? `<span class="canvas-chip revealed">✓ 已发动破局绝技【${stage.trickActionName}】</span>`
              : st.stageIndex === 0
              ? `<span class="canvas-chip" style="border-color:rgba(251,191,36,0.75);color:#fde68a;">🧭 新手第1步：移动或点击红圈疑点 (${st.revealedHotspotIds.size}/${stage.hotspots.length})，用铜镜照出妖魔真身！</span>`
              : `<span class="canvas-chip">💡 移动或点击红圈疑点，用铜镜照出妖魔真身！</span>`
          }
          ${
            st.stageIndex === 0 && allTruth && !st.trickUsed
              ? `<span class="canvas-chip revealed" style="margin-left:6px;">🧭 第2步：点此破局后再点右侧【激发八卦阵斗法】</span>`
              : ''
          }
        </div>
        <div>
          ${
            !allTruth && st.incense < 20 && !st.mirrorWipeUsedThisStage
              ? `<button class="mirror-wipe-btn" id="btnWipeMirror">✨ 擦镜补香火 (+50)</button>`
              : ''
          }
        </div>
      `;
      bottomBar.querySelector('#btnTriggerTrick')?.addEventListener('click', () => {
        st.triggerTrickAction();
      });
      bottomBar.querySelector('#btnWipeMirror')?.addEventListener('click', () => {
        st.useMirrorWipeBlessing();
      });
    }

    // 4. Chronicle & Traits Strip
    const strip = this.root.querySelector('#chronicleStrip');
    if (strip) {
      const traitBadges = st.traits
        .map((tid) => {
          const tr = DAO_FRUIT_TRAITS.find((t) => t.id === tid);
          return tr ? `<span class="trait-chip" title="${tr.desc}">🏅 ${tr.name}</span>` : '';
        })
        .join('');
      const logsHtml = st.logs
        .slice(0, 5)
        .map(
          (l) =>
            `<div class="log-line ${l.tone}"><span class="log-tag">[${l.tag}]</span><span>${l.text}</span></div>`
        )
        .join('');
      strip.innerHTML = `
        ${
          st.lastLoanHeadline
            ? `<div style="font-size:12px;font-weight:800;color:#fde68a;background:rgba(153,27,27,0.42);border:1px solid rgba(251,191,36,0.55);border-radius:6px;padding:4px 9px;">📢 ${st.lastLoanHeadline}</div>`
            : ''
        }
        <div class="truth-quote ${allTruth ? 'revealed' : ''}">
          ${allTruth ? `<b>【里界真相】</b>${stage.innerTruth}` : `<b>【表界见闻】</b>${stage.surfacePrompt}`}
        </div>
        ${traitBadges ? `<div class="traits-ribbon">${traitBadges}</div>` : ''}
        <div class="log-feed">${logsHtml}</div>
      `;
    }

    // 5. Bagua Circuit SVG Overlay
    const svg = this.root.querySelector('#baguaCircuitSvg');
    if (svg) {
      svg.innerHTML = preview.links
        .map((ln) => {
          const [x1, y1] = slotCenterPct(ln.fromRow, ln.fromCol);
          const [x2, y2] = slotCenterPct(ln.toRow, ln.toCol);
          const col = ELEMENT_LABELS[ln.element].color;
          return `<line class="circuit-line" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${col}" style="color:${col}" />`;
        })
        .join('');
    }

    // 6. Nine-Palace Bagua 3x3 Interactive Grid
    const gridEl = this.root.querySelector('#baguaGridOverlay');
    if (gridEl) {
      const hasFireSurge = st.traits.includes('fire_surge');
      gridEl.innerHTML = st.slots
        .map((slot) => {
          const it = slot.itemId ? getItemById(slot.itemId) : null;
          const placeReady = !slot.locked && st.selectedBagIndex !== null;
          let synBadge = '';
          let arrowsHtml = '';
          if (it) {
            const syn = computeSlotSynergy(it.element, slot.slotElement, hasFireSurge);
            if (syn.label) {
              synBadge = `<span class="slot-syn-pill ${syn.kind}">${syn.label}</span>`;
            }
            arrowsHtml = it.outPorts
              .map((raw) => {
                const d = rotateDirection(raw, slot.rotation);
                return `<span class="port-arrow ${d}">${DIR_ARROW[d]}</span>`;
              })
              .join('');
          }
          return `
            <div class="bagua-slot ${slot.locked ? 'center-core' : ''} ${placeReady ? 'place-ready' : ''}"
                 data-slot="${slot.index}" data-testid="bagua-slot-${slot.index}"
                 draggable="${Boolean(it && !slot.locked)}">
              <span class="slot-trigram-badge">${slot.trigramName}</span>
              ${synBadge}
              ${
                it
                  ? `<img class="slot-item-img" src="${it.icon}" alt="${it.name}" />
                     <span class="slot-item-name">${it.shortName}</span>
                     ${arrowsHtml}
                     ${!slot.locked ? `<button class="slot-remove-btn" data-remove="${slot.index}" title="收回灵物囊">×</button>` : ''}`
                  : `<span style="font-size:11px;color:rgba(254,240,138,0.42);font-weight:700;">${placeReady ? '点击放入' : slot.trigramSymbol}</span>`
              }
            </div>
          `;
        })
        .join('');

      gridEl.querySelectorAll<HTMLElement>('[data-slot]').forEach((el) => {
        const idx = Number(el.dataset.slot);
        el.addEventListener('mouseenter', () => {
          const itemId = st.slots[idx]?.itemId;
          if (itemId) {
            this.hoveredItemId = itemId;
            this.renderInspector();
          }
        });
        el.addEventListener('click', (e) => {
          if ((e.target as HTMLElement).dataset.remove !== undefined) return;
          this.audio.unlock();
          const res = st.clickGridSlot(idx);
          if (res === 'ROTATED') this.audio.playRotateTick();
          else if (res === 'PLACED' || res === 'SWAPPED') this.audio.playTileSnap(2);
        });
        el.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          if (st.removeGridSlot(idx)) {
            this.audio.playRotateTick();
          }
        });
        el.addEventListener('dragstart', () => {
          if (!st.slots[idx].locked && st.slots[idx].itemId) {
            this.dragSource = { kind: 'SLOT', index: idx };
          }
        });
        el.addEventListener('dragover', (e) => e.preventDefault());
        el.addEventListener('drop', (e) => {
          e.preventDefault();
          if (!this.dragSource) return;
          this.audio.unlock();
          if (this.dragSource.kind === 'BAG') {
            if (st.dropBagItemOnSlot(this.dragSource.index, idx)) this.audio.playTileSnap(2);
          } else {
            if (st.moveSlotToSlot(this.dragSource.index, idx)) this.audio.playTileSnap(1);
          }
          this.dragSource = null;
        });
      });

      gridEl.querySelectorAll<HTMLElement>('[data-remove]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const idx = Number(btn.dataset.remove);
          if (st.removeGridSlot(idx)) this.audio.playRotateTick();
        });
      });
    }

    // 7. Live Forecast Strip
    const forecast = this.root.querySelector('#forecastStrip');
    if (forecast) {
      const corrSign = preview.deltaCorruption > 0 ? `+${preview.deltaCorruption}%` : `${preview.deltaCorruption}%`;
      forecast.innerHTML = `
        <div class="forecast-cell">
          <span class="forecast-lbl">单轮预计伤害 (心素×${preview.corruptionMultiplier})</span>
          <span class="forecast-val dmg" data-testid="preview-damage">${preview.totalDamage.toLocaleString()}</span>
        </div>
        <div class="forecast-cell">
          <span class="forecast-lbl">预计护盾 (${preview.links.length}条灵脉)</span>
          <span class="forecast-val shd">+${preview.totalShield}</span>
        </div>
        <div class="forecast-cell">
          <span class="forecast-lbl">本轮心素变化</span>
          <span class="forecast-val ${preview.deltaCorruption > 0 ? 'corr' : 'calm'}">${corrSign}</span>
        </div>
      `;
    }

    // 8. Inspector
    this.renderInspector();

    // 9. Artifact Bag
    const bagCount = this.root.querySelector('#bagCountLbl');
    if (bagCount) bagCount.textContent = `${st.inventory.length} 件`;

    const bagTray = this.root.querySelector('#bagTray');
    if (bagTray) {
      if (st.inventory.length === 0) {
        bagTray.innerHTML = `<div class="bag-empty">灵物囊已空 — 点击盘中法器可旋转方向，右键收回，过关或进坊市获取新法器</div>`;
      } else {
        bagTray.innerHTML = st.inventory
          .map((itemId, bagIdx) => {
            const it = getItemById(itemId);
            if (!it) return '';
            const sel = st.selectedBagIndex === bagIdx;
            return `
              <div class="bag-item rarity-${it.rarity} ${sel ? 'selected' : ''}"
                   data-bag="${bagIdx}" draggable="true" title="${it.name}：${it.surfaceDesc}">
                <img src="${it.icon}" alt="${it.name}" />
                <span>${it.shortName}</span>
              </div>
            `;
          })
          .join('');

        bagTray.querySelectorAll<HTMLElement>('[data-bag]').forEach((el) => {
          const bagIdx = Number(el.dataset.bag);
          el.addEventListener('mouseenter', () => {
            this.hoveredItemId = st.inventory[bagIdx];
            this.renderInspector();
          });
          el.addEventListener('click', () => {
            this.audio.unlock();
            this.audio.playRotateTick();
            this.hoveredItemId = st.inventory[bagIdx];
            st.selectBagItem(bagIdx);
          });
          el.addEventListener('dragstart', () => {
            this.dragSource = { kind: 'BAG', index: bagIdx };
          });
        });
      }
    }

    // 10. Action Stack + Mobile Sticky Bar
    const actionStack = this.root.querySelector('#actionStack');
    const stage1Locked = st.stageIndex === 0 && !st.trickUsed && st.turn <= 1;
    const stage1NeedMirror = st.stageIndex === 0 && !allTruth && st.turn <= 1;
    if (actionStack) {
      const debtReady = p.debtAmount >= 8000 || p.maxLifespan - p.age <= 12;
      const showRevive = !st.reviveUsedThisStage && (p.hp < p.maxHp * 0.45 || p.maxLifespan - p.age <= 10);
      actionStack.innerHTML = `
        <button class="btn-pulse-fire" id="btnFirePulse" data-testid="fire-pulse-btn" ${stage1NeedMirror ? 'disabled style="opacity:0.55;cursor:not-allowed;"' : ''}>
          ${stage1NeedMirror ? '🔍 请先拖动铜镜照穿 2 处疑点' : '⚔ 激发八卦阵斗法（空格）'}
        </button>
        ${
          stage1Locked
            ? `<div class="bag-empty" style="text-align:center;color:#fde68a;border-color:rgba(251,191,36,0.45);">🧭 首关教学：先照穿左侧 2 处疑点并发动【破局绝技】，即可解锁坊市与传代！</div>`
            : `<div class="sub-action-row">
                <button class="btn-sub btn-market" id="btnOpenMarket" data-testid="market-btn">
                  🏮 阴阳坊市 / 仙门贷
                </button>
                <button class="btn-sub btn-ascend ${debtReady ? 'debt-ready' : ''}" id="btnVoluntaryAscend">
                  ${p.debtAmount > 0 ? '🕯 坐化传世·人死债消!' : '🕯 老祖坐化传世'}
                </button>
                ${
                  showRevive
                    ? `<button class="btn-sub btn-revive" id="btnLastBreath">💛 鉴天续命 (+12年寿元 & 45%气血)</button>`
                    : ''
                }
              </div>`
        }
      `;

      actionStack.querySelector('#btnFirePulse')?.addEventListener('click', () => {
        if (Date.now() < this.pulseLockedUntil) return;
        this.audio.unlock();
        st.executePulseTurn();
      });
      actionStack.querySelector('#btnOpenMarket')?.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playRotateTick();
        st.openMarket();
      });
      actionStack.querySelector('#btnVoluntaryAscend')?.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playAscensionChord();
        st.voluntaryAscend();
      });
      actionStack.querySelector('#btnLastBreath')?.addEventListener('click', () => {
        this.audio.unlock();
        st.useLastBreathBlessing();
      });
    }

    const mobileSticky = this.root.querySelector('#mobileStickyBar');
    if (mobileSticky) {
      mobileSticky.innerHTML =
        allTruth && !st.trickUsed
          ? `<button class="trick-cta" id="btnMobileTrick" style="width:100%;">⚡ 破局绝技：${stage.trickActionName}</button>`
          : `<button class="btn-pulse-fire" id="btnMobilePulse" style="width:100%;padding:10px 14px;" ${stage1NeedMirror ? 'disabled style="opacity:0.55;"' : ''}>${stage1NeedMirror ? '🔍 请先照穿 2 处疑点' : `⚔ 激发八卦阵斗法 · 预计 ${preview.totalDamage.toLocaleString()} 伤`}</button>`;
      mobileSticky.querySelector('#btnMobileTrick')?.addEventListener('click', () => {
        st.triggerTrickAction();
      });
      mobileSticky.querySelector('#btnMobilePulse')?.addEventListener('click', () => {
        if (Date.now() < this.pulseLockedUntil) return;
        this.audio.unlock();
        st.executePulseTurn();
      });
    }

    // 11. Active Modal
    const modalHost = this.root.querySelector('#modalHost');
    if (modalHost) {
      this.renderModal(modalHost as HTMLElement);
    }
  }

  private renderInspector(): void {
    const card = this.root.querySelector('#inspectorCard');
    if (!card) return;
    const itemId =
      this.hoveredItemId ??
      (this.state.selectedBagIndex !== null ? this.state.inventory[this.state.selectedBagIndex] : null) ??
      'jiantian_core';
    const it = getItemById(itemId);
    if (!it) return;
    const cat = CATEGORY_LABELS[it.category];
    const elem = ELEMENT_LABELS[it.element];
    const showInner = this.state.isAllTruthRevealed() || (this.dualCanvas?.isFullInnerView() ?? false) || it.category === 'FORBIDDEN';

    card.innerHTML = `
      <div class="inspector-head">
        <span class="inspector-name">${it.name}</span>
        <span style="display:flex;gap:5px;font-size:11px;">
          <b style="color:${cat.badge}">[${cat.zh}]</b>
          <b style="color:${elem.color}">[${elem.zh}行]</b>
          <b style="color:#ffd166">${it.flavorTag}</b>
        </span>
      </div>
      <div style="color:#cbd5e1;">${it.surfaceDesc}</div>
      ${showInner ? `<div class="inspector-truth">👁 ${it.innerTruthDesc}</div>` : ''}
    `;
  }

  // ==================== MODALS ====================

  private renderModal(host: HTMLElement): void {
    const kind: ModalKind = this.state.modal;
    if (kind === 'NONE') {
      host.innerHTML = '';
      return;
    }

    if (kind === 'DRAFT') {
      const cardsHtml = this.state.draftChoices
        .map((id) => {
          const it = getItemById(id)!;
          const cat = CATEGORY_LABELS[it.category];
          const elem = ELEMENT_LABELS[it.element];
          return `
            <div class="choice-card" data-pick="${it.id}" data-testid="draft-pick-${it.id}">
              <img src="${it.icon}" alt="${it.name}" />
              <div class="choice-card-title">${it.name}</div>
              <div style="font-size:11.5px;display:flex;gap:6px;">
                <span style="color:${cat.badge};font-weight:800;">${cat.zh}</span>
                <span style="color:${elem.color};font-weight:800;">${elem.zh}行</span>
                <span style="color:#ffd166;font-weight:800;">${it.flavorTag}</span>
              </div>
              <p class="choice-card-desc">${it.surfaceDesc}</p>
              <p class="choice-card-desc" style="color:#fca5a5;">${it.innerTruthDesc}</p>
            </div>
          `;
        })
        .join('');

      host.innerHTML = `
        <div class="modal-backdrop">
          <div class="modal-panel">
            <div class="modal-header">
              <h3 class="modal-title">✨ 斩妖夺宝 · 三选一灵物入阵</h3>
              <span class="pill-tag">灵石：${this.state.spiritStones}</span>
            </div>
            <p class="modal-subtitle">从战利品中择一收入【灵物囊】，强化九宫八卦灵气回路！</p>
            <div class="cards-3col">${cardsHtml}</div>
            <div style="display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap;">
              <button class="btn-ghost" id="btnRerollDraft">
                🎲 刷新宝库 (${this.state.draftRerollUsed ? '35 灵石' : '本关免费 1 次'})
              </button>
              <button class="btn-ghost" id="btnSkipDraft">💎 折现 +55 灵石进入下一关</button>
            </div>
          </div>
        </div>
      `;

      host.querySelectorAll<HTMLElement>('[data-pick]').forEach((c) => {
        c.addEventListener('click', () => {
          this.audio.playTileSnap(3);
          this.state.pickDraftItem(c.dataset.pick!);
        });
      });
      host.querySelector('#btnRerollDraft')?.addEventListener('click', () => {
        this.audio.playRotateTick();
        this.state.rerollDraft();
      });
      host.querySelector('#btnSkipDraft')?.addEventListener('click', () => {
        this.audio.playCoinJackpot();
        this.state.pickDraftItem(null);
      });
      return;
    }

    if (kind === 'MARKET') {
      const st = this.state;
      const offersHtml = st.marketOffers
        .map((of) => {
          const it = getItemById(of.itemId)!;
          return `
            <div class="market-card ${of.inspected && of.isFakeTrap ? 'trap-revealed' : ''}">
              <img src="${it.icon}" alt="${it.name}" />
              <div class="market-card-body">
                <div style="display:flex;justify-content:space-between;gap:6px;">
                  <b style="color:#ffd166;">${of.surfaceName}</b>
                  <b style="color:#38bdf8;">${of.price} 灵石</b>
                </div>
                <div style="color:#cbd5e1;">${of.surfaceDesc}</div>
                ${of.inspected ? `<div style="color:${of.isFakeTrap ? '#fca5a5' : '#5eead4'};font-weight:700;">${of.innerTruthWarning}</div>` : ''}
                <div class="market-btn-row">
                  ${
                    !of.inspected && !of.purchased
                      ? `<button class="hud-btn" data-inspect="${of.id}">🔍 铜镜验真 (${st.traits.includes('incense_spring') ? 4 : 8}香火)</button>`
                      : ''
                  }
                  ${
                    of.inspected && of.isFakeTrap && !of.purchased
                      ? `<button class="hud-btn active" data-expose="${of.id}">💥 当众拆穿领 55 封口费！</button>`
                      : !of.purchased
                      ? `<button class="hud-btn" data-buy="${of.id}" ${st.spiritStones < of.price ? 'disabled style="opacity:0.45;"' : ''}>购买</button>`
                      : `<span style="color:#64748b;font-weight:700;">已处理</span>`
                  }
                </div>
              </div>
            </div>
          `;
        })
        .join('');

      host.innerHTML = `
        <div class="modal-backdrop">
          <div class="modal-panel">
            <div class="modal-header">
              <h3 class="modal-title">🏮 阴阳鬼市与仙盟钱庄</h3>
              <button class="hud-btn" id="btnCloseModal">关闭 (ESC)</button>
            </div>
            <img class="market-banner" src="./assets/bg/gen2_market_banner.jpg" alt="阴阳鬼市" />
            <div style="display:flex;gap:14px;flex-wrap:wrap;font-size:13px;">
              <span>💎 灵石：<b style="color:#ffd166;">${st.spiritStones}</b></span>
              <span>🔥 香火：<b style="color:#5eead4;">${st.incense}</b></span>
              <span>📜 本世负债：<b style="color:#fb923c;">${st.patriarch.debtAmount.toLocaleString()}</b></span>
              <span style="color:#94a3b8;">⚠ 坊市暗藏假货陷阱，建议先用【铜镜验真】再出手！</span>
            </div>

            <div class="cards-2col">${offersHtml}</div>

            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button class="hud-btn" id="btnSvcHeal">💚 真品回春丹 (+70气血 · 50灵石)</button>
              <button class="hud-btn" id="btnSvcIncense">🔥 敬献祖祠檀香 (+45香火 · 40灵石)</button>
              <button class="hud-btn" id="btnSvcCleanse">🎐 净心镇魔诵经 (-32%心素 · 65灵石)</button>
              <button class="hud-btn active" id="btnSvcAdRefresh">🎬 借天市刷新（免灵石补货）</button>
            </div>

            <div class="loan-box">
              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;">
                <b style="color:#fb923c;font-size:15px;">💰 万宝楼「仙门筑基贷」柜台（本世已借 ${st.patriarch.loanCountThisGen}/3 次）</b>
                <span style="font-size:12px;color:#fde68a;">邪道精髓：老祖临终狂贷买空黑市，坐化即「人死债消」！</span>
              </div>
              <div style="display:flex;gap:10px;flex-wrap:wrap;">
                <button class="btn-sub btn-market" id="btnLoanSmall">借 140 灵石（记账 8,000 债）</button>
                <button class="btn-sub btn-ascend debt-ready" id="btnLoanMega">🔥 临终狂贷 320 灵石（记账 30,000 债 · 折寿冲刺）</button>
              </div>
            </div>
          </div>
        </div>
      `;

      host.querySelector('#btnCloseModal')?.addEventListener('click', () => st.closeModal());
      host.querySelectorAll<HTMLElement>('[data-inspect]').forEach((b) =>
        b.addEventListener('click', () => {
          this.audio.playMirrorReveal();
          st.inspectMarketOffer(b.dataset.inspect!);
        })
      );
      host.querySelectorAll<HTMLElement>('[data-expose]').forEach((b) =>
        b.addEventListener('click', () => {
          this.audio.playCoinJackpot();
          st.exposeFakeOffer(b.dataset.expose!);
        })
      );
      host.querySelectorAll<HTMLElement>('[data-buy]').forEach((b) =>
        b.addEventListener('click', () => {
          this.audio.playTileSnap(2);
          st.buyMarketOffer(b.dataset.buy!);
        })
      );
      host.querySelector('#btnSvcHeal')?.addEventListener('click', () => {
        if (st.buyMarketService('HEAL')) this.audio.playTileSnap(3);
      });
      host.querySelector('#btnSvcIncense')?.addEventListener('click', () => {
        if (st.buyMarketService('INCENSE')) this.audio.playTileSnap(3);
      });
      host.querySelector('#btnSvcCleanse')?.addEventListener('click', () => {
        if (st.buyMarketService('CLEANSE')) this.audio.playMirrorReveal();
      });
      host.querySelector('#btnSvcAdRefresh')?.addEventListener('click', async () => {
        const ok = await this.platform.showRewardedBlessing('market_refresh', '鬼市免费补货');
        if (ok) {
          this.audio.playCoinJackpot();
          st.generateMarketOffers();
          st.addLog('鬼市补货', '借天市奇缘刷新一批稀世货物！', 'normal');
          this.render();
        }
      });
      host.querySelector('#btnLoanSmall')?.addEventListener('click', () => {
        if (st.takeImmortalLoan('SMALL')) this.audio.playCoinJackpot();
      });
      host.querySelector('#btnLoanMega')?.addEventListener('click', () => {
        if (st.takeImmortalLoan('MEGA')) this.audio.playCoinJackpot();
      });
      return;
    }

    if (kind === 'MADNESS' && this.state.activeMadness) {
      const m = this.state.activeMadness;
      const optsHtml = m.options
        .map(
          (o) => `
          <div class="choice-card" style="border-color:rgba(239,68,68,0.6);" data-mad="${o.id}">
            <div class="choice-card-title" style="color:#fca5a5;">${o.label}</div>
            <p class="choice-card-desc">${o.effectDesc}</p>
          </div>
        `
        )
        .join('');
      host.innerHTML = `
        <div class="modal-backdrop">
          <div class="modal-panel madness">
            <h3 class="modal-title">👁 ${m.title}</h3>
            <p class="modal-subtitle">${m.desc}</p>
            <div class="cards-3col">${optsHtml}</div>
          </div>
        </div>
      `;
      host.querySelectorAll<HTMLElement>('[data-mad]').forEach((el) =>
        el.addEventListener('click', () => {
          this.audio.playMirrorReveal();
          this.state.resolveMadnessOption(el.dataset.mad!);
        })
      );
      return;
    }

    if (kind === 'ASCENSION') {
      const st = this.state;
      const p = st.patriarch;
      const titleText =
        st.ascensionReason === 'GEN_CLEAR'
          ? `🕯 第 ${p.generation} 世功德圆满 · 坐化传灯`
          : st.ascensionReason === 'LIFESPAN_END'
          ? `🕯 第 ${p.generation} 世阳寿已尽 · 铭刻道果`
          : `🕯 老祖血战陨落 · 残魂托举后世`;

      const traitCards = st.ascensionTraitChoices
        .map(
          (tr) => `
          <div class="choice-card" data-trait="${tr.id}" data-testid="trait-pick-${tr.id}">
            <img src="${tr.icon}" alt="${tr.name}" />
            <div class="choice-card-title">${tr.name}</div>
            <div style="font-size:11.5px;color:#5eead4;font-weight:700;">${tr.subtitle}</div>
            <p class="choice-card-desc">${tr.desc}</p>
          </div>
        `
        )
        .join('');

      host.innerHTML = `
        <div class="modal-backdrop">
          <div class="modal-panel">
            <div class="modal-header">
              <h3 class="modal-title">${titleText}</h3>
              <span class="pill-tag">可选道果：${st.ascensionPicksRemaining} 枚</span>
            </div>
            <p class="modal-subtitle">
              家主「${p.name}」（享年 ${p.age} 岁）将毕生修为熔入鉴天铜镜！请铭刻永久家族道果词条，由第 ${p.generation + 1} 世子孙继承衣钵。
            </p>
            ${
              p.debtAmount > 0
                ? `<div class="debt-banner">
                     🎉 <b>【人死债消触发！】</b>老祖名下 <b>${p.debtAmount.toLocaleString()} 灵石</b> 仙盟高利贷将随坐化彻底清零，所有买下的法器留给后世！
                   </div>`
                : ''
            }
            <div class="cards-3col">${traitCards}</div>
            ${
              st.extraAscensionPickAvailable
                ? `<div style="display:flex;justify-content:center;">
                     <button class="btn-ghost" id="btnDoubleTrait">✨ 先祖残魂共鸣：本次坐化额外多收 1 枚道果！</button>
                   </div>`
                : ''
            }
          </div>
        </div>
      `;

      host.querySelectorAll<HTMLElement>('[data-trait]').forEach((el) =>
        el.addEventListener('click', () => {
          this.audio.playAscensionChord();
          st.selectAscensionTrait(el.dataset.trait!);
        })
      );
      host.querySelector('#btnDoubleTrait')?.addEventListener('click', async () => {
        const ok = await this.platform.showRewardedBlessing('double_dao_fruit', '坐化道果双收');
        if (ok) {
          this.audio.playAscensionChord();
          st.unlockDoubleAscensionPick();
        }
      });
      return;
    }

    if (kind === 'CODEX') {
      const discovered = this.state.meta.discoveredItems;
      const listHtml = BAGUA_ITEMS.map((it) => {
        const seen = discovered.includes(it.id);
        const cat = CATEGORY_LABELS[it.category];
        return `
          <div class="market-card" style="${seen ? '' : 'opacity:0.5;'}">
            <img src="${it.icon}" alt="${it.name}" />
            <div class="market-card-body">
              <div style="display:flex;justify-content:space-between;">
                <b style="color:#ffd166;">${seen ? it.name : '？？？'}</b>
                <span style="color:${cat.badge};font-weight:800;">${cat.zh} · ${it.flavorTag}</span>
              </div>
              <div style="color:#cbd5e1;">${seen ? it.surfaceDesc : '在闯关夺宝或鬼市中发现后解锁记录'}</div>
              ${seen ? `<div style="color:#fca5a5;">👁 ${it.innerTruthDesc}</div>` : ''}
            </div>
          </div>
        `;
      }).join('');
      host.innerHTML = `
        <div class="modal-backdrop">
          <div class="modal-panel">
            <div class="modal-header">
              <h3 class="modal-title">📖 鉴仙图鉴 · 十八件先天阵器</h3>
              <button class="hud-btn" id="btnCloseCodex">关闭</button>
            </div>
            <div class="cards-2col">${listHtml}</div>
          </div>
        </div>
      `;
      host.querySelector('#btnCloseCodex')?.addEventListener('click', () => {
        this.state.modal = 'NONE';
        this.render();
      });
      return;
    }

    if (kind === 'GUIDE') {
      host.innerHTML = `
        <div class="modal-backdrop">
          <div class="modal-panel">
            <div class="modal-header">
              <h3 class="modal-title">📜 《鉴仙录：诡道百世》三分钟成神秘籍</h3>
              <button class="hud-btn" id="btnCloseGuide">明白了，开干！</button>
            </div>
            <div class="chronicle-list">
              <div class="chronicle-entry">
                <h4>一、拖动铜镜照妖（表里双视界）</h4>
                <p>在左侧画面移动鼠标/手指，铜镜内部将透视仙门妖魔真身！将铜镜悬停或点击红圈【疑点】即可照穿真相——全盘照穿后全阵伤害永久 <b>+30%</b>，并解锁本关专属<b>高能破局绝技</b>！</p>
              </div>
              <div class="chronicle-entry">
                <h4>二、九宫八卦拓扑构筑（摆对位置伤害翻三倍）</h4>
                <p><b>灵石源</b>（木/火/寒玉石）向箭头方向发射灵气 → 经过<b>阵纹枢 / 诡道禁物</b>（聚灵阵/镜枢/嫁祸钉）倍增 → 轰入<b>法器核</b>（连弩/剑丸/纸人/引雷针）爆发！<b>点击已放置法器可旋转90°调整箭头</b>；触发五行相生（木生火、火生土、土生金、金生水、水生木）额外 <b>×1.5</b>！</p>
              </div>
              <div class="chronicle-entry">
                <h4>三、高心素走钢丝 & 仙门贷“人死债消”</h4>
                <p>诡道禁物大幅提升<b>心素异化</b>（异化越高平方增伤最高 <b>+150%</b>），超 60% 可能触发【疯魔抉择】；在<b>阴阳坊市</b>务必先用铜镜验真防假货，更可让临终老祖狂贷三万灵石买空商店，随后点击<b>【坐化传世】</b>，人死债消、法器与道果全归孙子！</p>
              </div>
            </div>
          </div>
        </div>
      `;
      host.querySelector('#btnCloseGuide')?.addEventListener('click', () => {
        this.state.modal = 'NONE';
        this.render();
      });
    }
  }

  // ==================== VICTORY / DEFEAT CHRONICLE SCREEN ====================

  private renderEndChronicleScreen(): void {
    const st = this.state;
    const isWin = st.screen === 'VICTORY';
    this.platform.notifyGameplayStop?.();
    if (isWin) this.platform.notifyHappyTime?.();
    const grade = st.getRunGrade();

    const listHtml = st.chronicles
      .map(
        (ch) => `
        <div class="chronicle-entry">
          <h4>第 ${ch.generation} 世 · ${ch.patriarchName}（${ch.startAge}岁 → ${ch.endAge}岁） · 铭刻【${ch.engravedTraitName}】</h4>
          <div class="chronicle-meta">
            通关：${ch.stagesCleared.length} 关 · 照穿真相：${ch.truthsPierced} 处 · 巅峰单轮伤：${ch.peakDamage.toLocaleString()} · 坐化销账：${ch.debtDefaulted.toLocaleString()} 灵石
          </div>
          <p>「${ch.epitaph}」</p>
        </div>
      `
      )
      .join('');

    this.root.innerHTML = `
      <div class="end-screen">
        <div class="scroll-container">
          <div class="grade-header">
            <div>
              <div class="pill-tag ${isWin ? '' : 'crimson'}" style="display:inline-block;margin-bottom:8px;">
                ${isWin ? '🏆 五世十五关大结局 · 鉴仙弑天' : '🕯 百世轮回落幕 · 香火待续'}
              </div>
              <h1 class="main-title" style="text-align:left;font-size:34px;">《百年世家史记》</h1>
              <p style="color:#cbd5e1;margin-top:4px;">${grade.title}</p>
            </div>
            <div class="grade-stamp">${grade.grade}</div>
          </div>

          <div class="forecast-strip" style="grid-template-columns:repeat(4,1fr);">
            <div class="forecast-cell">
              <span class="forecast-lbl">通关关数</span>
              <span class="forecast-val dmg">${Math.min(STAGES.length, st.stageIndex + (isWin ? 1 : 0))}/15</span>
            </div>
            <div class="forecast-cell">
              <span class="forecast-lbl">照破真相</span>
              <span class="forecast-val shd">${st.totalTruthsPiercedRun} 处</span>
            </div>
            <div class="forecast-cell">
              <span class="forecast-lbl">巅峰单轮伤</span>
              <span class="forecast-val dmg">${st.highestDamageRun.toLocaleString()}</span>
            </div>
            <div class="forecast-cell">
              <span class="forecast-lbl">人死债消总额</span>
              <span class="forecast-val calm">${st.totalDebtsDefaultedRun.toLocaleString()}</span>
            </div>
          </div>

          <div class="chronicle-list">${listHtml}</div>

          <div class="title-cta-row" style="margin-top:6px;">
            <button class="btn-hero" id="btnExportPoster">📜 导出高清《百年世家史记》长图</button>
            <button class="btn-ghost" id="btnCopyChallenge" style="border-color:#ffd166;color:#fde68a;">🔗 复制同种子挑战链接 (Seed #${st.seed})</button>
            ${isWin ? `<button class="btn-ghost" id="btnEndless" style="border-color:#c084fc;color:#e9d5ff;">♾ 踏入无尽百世模式</button>` : ''}
            <button class="btn-ghost" id="btnRestartRun">🔄 重启百世轮回</button>
            <button class="btn-ghost" id="btnBackTitle">🏠 返回标题页</button>
          </div>
        </div>
      </div>
    `;

    this.root.querySelector('#btnExportPoster')?.addEventListener('click', () => {
      exportChroniclePoster(st);
    });
    this.root.querySelector('#btnCopyChallenge')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget as HTMLButtonElement;
      const url = `${window.location.origin}${window.location.pathname}?seed=${st.seed}&origin=${encodeURIComponent(st.selectedOriginId)}`;
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(url);
          btn.textContent = `✓ 已复制挑战链接 (Seed #${st.seed})`;
          return;
        }
      } catch {}
      window.prompt('复制以下链接发给好友挑战同种子战局：', url);
    });
    this.root.querySelector('#btnEndless')?.addEventListener('click', () => {
      st.enterEndlessMode();
    });
    this.root.querySelector('#btnRestartRun')?.addEventListener('click', () => {
      st.startNewRun(st.selectedOriginId);
    });
    this.root.querySelector('#btnBackTitle')?.addEventListener('click', () => {
      st.resetToTitle();
    });
  }
}
