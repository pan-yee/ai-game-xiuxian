/**
 * 《鉴仙录：诡道百世》全平台统一构建脚本（参照《喵塔叠叠乐》9 端商业发行体系）
 * 支持目标：
 *   - wechat       -> minigame/                    + release/wechat-minigame-<ver>.zip (主包 ≤4MB + 音频分包)
 *   - douyin       -> douyin-minigame/             + release/douyin-minigame-<ver>.zip (主包 ≤4MB + 音频分包)
 *   - xiaohongshu  -> dist-platforms/xiaohongshu/  + release/xiaohongshu-minigame-<ver>.zip (主包 ≤4MB + 音频分包)
 *   - taptap       -> release/taptap-h5/           + release/taptap-h5-<ver>.zip
 *   - h5           -> release/web-h5/              + release/jianxianlu-h5-<ver>.zip (itch.io / Game Jolt / Poki)
 *   - crazygames   -> release/crazygames-h5/       + release/crazygames-h5-<ver>.zip (零子目录扁平直传 + SDK v3)
 *   - all          -> 一键构建全部 6 大发行包与 ZIP 归档
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, execSync } from 'node:child_process';
import { directoryBytes, checkBytes } from './package-budget.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
export const VALID_TARGETS = ['wechat', 'douyin', 'xiaohongshu', 'taptap', 'h5', 'crazygames', 'all'];
const MINIGAME_MAIN_BUDGET = 4 * 1024 * 1024; // 4 MB 微信/抖音/小红书主包上限

function copyDirSync(src, dest, excludeNames = []) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (excludeNames.includes(entry.name)) continue;
    const sp = path.join(src, entry.name);
    const dp = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDirSync(sp, dp, excludeNames);
    else fs.copyFileSync(sp, dp);
  }
}

function zipDir(srcDir, zipPath) {
  fs.mkdirSync(path.dirname(zipPath), { recursive: true });
  if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
  execFileSync('python', [
    '-c',
    [
      'import os, sys, zipfile',
      'src, dst = sys.argv[1], sys.argv[2]',
      'with zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as zf:',
      '    for dp, _, fns in sorted(os.walk(src)):',
      '        for fn in sorted(fns):',
      '            full = os.path.join(dp, fn)',
      '            arc = os.path.relpath(full, src).replace(os.sep, "/")',
      '            zf.write(full, arc)',
    ].join('\n'),
    srcDir,
    zipPath,
  ], { stdio: 'inherit' });
  const mb = (fs.statSync(zipPath).size / (1024 * 1024)).toFixed(2);
  console.log(`[ZIP] ${path.relative(ROOT, zipPath)} (${mb} MB)`);
}

function optimizeMiniGameAssets(assetsDir) {
  // Compact visual assets for <=4MB Mini-Game main package while preserving crisp HD look & RGBA alpha!
  execFileSync('python', [
    '-c',
    [
      'import os, sys',
      'from PIL import Image',
      'root = sys.argv[1]',
      'for dp, _, fns in os.walk(root):',
      '    for fn in fns:',
      '        p = os.path.join(dp, fn)',
      '        low = fn.lower()',
      '        if low.endswith(".jpg") or low.endswith(".jpeg"):',
      '            im = Image.open(p).convert("RGB")',
      '            if im.width > 960:',
      '                im = im.resize((960, int(im.height * 960 / im.width)), Image.Resampling.LANCZOS)',
      '            im.save(p, "JPEG", quality=72, optimize=True)',
      '        elif low.endswith(".png"):',
      '            im = Image.open(p).convert("RGBA")',
      '            if "bosses" in dp and im.width > 420:',
      '                im = im.resize((420, 420), Image.Resampling.LANCZOS)',
      '            elif "icons" in dp and im.width > 128:',
      '                im = im.resize((128, 128), Image.Resampling.LANCZOS)',
      '            elif "ui" in dp and im.width > 560:',
      '                im = im.resize((560, 560), Image.Resampling.LANCZOS)',
      '            q = im.quantize(colors=192, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.FLOYDSTEINBERG)',
      '            q.save(p, "PNG", optimize=True)',
    ].join('\n'),
    assetsDir,
  ], { stdio: 'inherit' });
}

function ensureWebDistBuilt() {
  const distIndex = path.join(ROOT, 'dist', 'index.html');
  if (!fs.existsSync(distIndex) || process.env.FORCE_REBUILD !== '0') {
    console.log('[Vite] Building production web bundle (dist/)...');
    execSync(process.platform === 'win32' ? 'npm.cmd run build' : 'npm run build', {
      cwd: ROOT,
      stdio: 'inherit',
    });
  }
}

function writeMiniGameAnalytics(outDir, target) {
  const code = `'use strict';

const VERSION = '${pkg.version}';

function createAnalytics(platform, targetName = '${target}') {
  return {
    version: VERSION,
    send(eventName, payload = {}) {
      const data = { version: VERSION, platform: targetName, ...payload };
      try {
        if (platform && typeof platform.reportEvent === 'function') {
          platform.reportEvent(eventName, data);
        } else if (platform && typeof platform.reportAnalytics === 'function') {
          platform.reportAnalytics(eventName, data);
        }
      } catch (_) {}
    }
  };
}

module.exports = { VERSION, createAnalytics };
`;
  fs.writeFileSync(path.join(outDir, 'analytics.js'), code, 'utf8');
}

function writeMiniGameEntry(outDir, target, globalApiName) {
  const assetFiles = fs.existsSync(path.join(outDir, 'assets')) ? fs.readdirSync(path.join(outDir, 'assets')) : [];
  const mainJs = assetFiles.find((f) => /^index-.*\.js$/.test(f)) || 'index.js';
  const mainCss = assetFiles.find((f) => /^index-.*\.css$/.test(f)) || 'index.css';

  const code = `'use strict';

/**
 * 《鉴仙录：诡道百世》小游戏标准入口 (${target})
 * - 主包控制在 4MB 内，影视级 Lyria 3.5 原声配乐按需加载自 subpackages/audio/
 * - 支持 WebView/DOM 容器挂载完整 H5 构筑循环，及纯 Canvas 多世战斗/借贷/坐化原生闭环
 * - 统一接入宿主能力 (${globalApiName}): 激励视频、同种子分享、轻震动、抖音录屏
 */
const { VERSION, createAnalytics } = require('./analytics');
const api = typeof ${globalApiName} !== 'undefined' ? ${globalApiName} : (typeof wx !== 'undefined' ? wx : {});
const analytics = createAnalytics(api, '${target}');

const AD_UNITS = {
  mirror_wipe: '${target}_adunit_mirror_wipe',
  last_breath: '${target}_adunit_last_breath',
  double_dao_fruit: '${target}_adunit_double_fruit',
  market_refresh: '${target}_adunit_market_refresh',
};

function getLaunchSeed() {
  try {
    const opt = typeof api.getLaunchOptionsSync === 'function' ? api.getLaunchOptionsSync() : null;
    const q = (opt && opt.query) || {};
    return {
      seed: Number(q.seed) || 20261203,
      origin: q.origin || 'mortal_smith',
    };
  } catch (_) {
    return { seed: 20261203, origin: 'mortal_smith' };
  }
}

function loadAudioSubpackage() {
  if (typeof api.loadSubpackage === 'function') {
    try {
      api.loadSubpackage({
        name: 'audio',
        success() { analytics.send('subpackage_audio_loaded', { version: VERSION }); },
        fail() {}
      });
    } catch (_) {}
  }
}

function showRewardedAd(key, onResult) {
  const adUnitId = AD_UNITS[key];
  if (!adUnitId || typeof api.createRewardedVideoAd !== 'function') {
    onResult(false);
    return;
  }
  try {
    const ad = api.createRewardedVideoAd({ adUnitId });
    let settled = false;
    const done = (ok) => {
      if (settled) return;
      settled = true;
      ad.offClose && ad.offClose(onClose);
      ad.offError && ad.offError(onError);
      onResult(ok);
    };
    const onClose = (res) => done(Boolean(res && res.isEnded));
    const onError = () => done(false);
    ad.onClose(onClose);
    ad.onError && ad.onError(onError);
    ad.show().catch(() => done(false));
  } catch (_) {
    onResult(false);
  }
}

function mountPlayableMiniGame(canvas, ctx, w, h, launch) {
  const state = {
    phase: 'PLAYING',
    stage: 1,
    gen: 1,
    genTurns: 0,
    seed: launch.seed,
    origin: launch.origin,
    mx: w * 0.65,
    my: h * 0.45,
    radius: Math.min(w, h) * 0.22,
    incense: 100,
    stones: 90,
    debt: 0,
    defaultedTotal: 0,
    powerBonus: 1,
    enemyHp: 240,
    enemyMaxHp: 240,
    enemyShield: 25,
    trickUsed: false,
    revealed: { pill: false, face: false },
    hotspots: [
      { id: 'pill', label: '仙师掌中金丹', nx: 0.69, ny: 0.45 },
      { id: 'face', label: '慈眉赵执事真容', nx: 0.55, ny: 0.25 },
    ],
    msg: '拖动铜镜照穿假丹与执事真容！',
  };

  const loadImg = (src) => {
    if (typeof api.createImage !== 'function') return null;
    const im = api.createImage();
    im.src = src;
    return im;
  };
  const bossIds = ['elder', 'merchant', 'roushan', 'patriarch', 'taisui'];
  const bgIds = ['gen1', 'gen2', 'gen3', 'gen4', 'gen5'];
  const imgs = {
    bgSurf: loadImg('assets/bg/gen1_surface.jpg'),
    bgInner: loadImg('assets/bg/gen1_inner.jpg'),
    bossSurf: loadImg('assets/bosses/elder_surface.png'),
    bossInner: loadImg('assets/bosses/elder_inner.png'),
    player: loadImg('assets/ui/player_cultivator.png'),
  };

  function syncGenArt() {
    const idx = Math.min(4, Math.max(0, state.gen - 1));
    imgs.bgSurf = loadImg('assets/bg/' + bgIds[idx] + '_surface.jpg');
    imgs.bgInner = loadImg('assets/bg/' + bgIds[idx] + '_inner.jpg');
    imgs.bossSurf = loadImg('assets/bosses/' + bossIds[idx] + '_surface.png');
    imgs.bossInner = loadImg('assets/bosses/' + bossIds[idx] + '_inner.png');
  }

  function checkHotspots(tx, ty) {
    for (const hs of state.hotspots) {
      if (state.revealed[hs.id]) continue;
      const dx = tx - hs.nx * w;
      const dy = ty - hs.ny * h;
      if (Math.hypot(dx, dy) <= state.radius * 0.8 && state.incense >= 12) {
        state.incense -= 12;
        state.revealed[hs.id] = true;
        state.msg = hs.id === 'pill' ? '照穿假丹！实为噬魂尸虫卵！' : '照出真身！赤足百虫傩鬼！';
        analytics.send('hotspot_revealed', { stage: state.stage, id: hs.id, seed: state.seed });
        api.vibrateShort && api.vibrateShort({ type: 'heavy' });
      }
    }
  }

  function handleActionTap(tx, ty) {
    const allRevealed = state.revealed.pill && state.revealed.face;
    if (state.phase === 'VICTORY') {
      state.stage = 1;
      state.gen = 1;
      state.genTurns = 0;
      state.debt = 0;
      state.defaultedTotal = 0;
      state.powerBonus = 1;
      state.incense = 100;
      state.stones = 90;
      state.enemyMaxHp = 240;
      state.enemyHp = 240;
      state.enemyShield = 25;
      state.trickUsed = false;
      state.revealed = { pill: false, face: false };
      state.phase = 'PLAYING';
      syncGenArt();
      state.msg = '已重开百世轮回挑战 (Seed ' + state.seed + ')';
      return;
    }

    // Top-right Loan & Ascension buttons: [借贷+320] / [坐化销账]
    if (ty <= 46 && tx >= w - 210) {
      if (tx < w - 105) {
        state.stones += 320;
        state.debt += 30000;
        state.powerBonus += 0.25;
        state.msg = '万宝仙贷+320灵石！挂账 ' + state.debt + '，战力暴涨！';
      } else if (state.genTurns >= 1) {
        state.defaultedTotal += state.debt;
        state.debt = 0;
        state.gen++;
        state.genTurns = 0;
        state.incense = 120;
        state.powerBonus += 0.35;
        syncGenArt();
        state.msg = '老祖坐化·人死债消！第' + state.gen + '世继承，累计销账 ' + state.defaultedTotal + '！';
      } else {
        state.msg = '每世至少出阵 1 回合后方可坐化传世！';
      }
      return;
    }

    // Bottom action buttons
    if (ty >= h - 64) {
      if (!allRevealed && state.stage === 1) {
        state.msg = '首关请先拖动铜镜照穿 2 处疑点！';
        return;
      }
      if (allRevealed && !state.trickUsed && tx < w * 0.5) {
        state.trickUsed = true;
        state.genTurns++;
        state.enemyShield = 0;
        state.enemyHp = Math.max(0, state.enemyHp - Math.round(state.enemyMaxHp * 0.35));
        state.msg = '破局绝技！当场震碎尸虫假丹！';
        analytics.send('trick_triggered', { stage: state.stage, seed: state.seed });
        api.vibrateShort && api.vibrateShort({ type: 'heavy' });
      } else {
        state.genTurns++;
        const dmg = Math.round((allRevealed ? 195 : 135) * state.powerBonus * (1 + state.stones * 0.002));
        const left = Math.max(0, dmg - state.enemyShield);
        state.enemyShield = Math.max(0, state.enemyShield - dmg);
        state.enemyHp = Math.max(0, state.enemyHp - left);
        state.msg = '八卦阵齐射，造成 ' + dmg + ' 点灵脉爆发！';
      }
      if (state.enemyHp <= 0) {
        if (state.stage >= 15) {
          state.phase = 'VICTORY';
          state.msg = '五世十五关鉴仙弑天通关！累计销账 ' + state.defaultedTotal + ' · 点击任意处再战';
          analytics.send('campaign_victory', { seed: state.seed, defaulted: state.defaultedTotal });
          return;
        }
        state.stage++;
        const nextGen = Math.ceil(state.stage / 3);
        if (nextGen > state.gen) {
          state.gen = nextGen;
          state.genTurns = 0;
        }
        state.stones += 120;
        state.incense = Math.min(140, state.incense + 35);
        state.enemyMaxHp = Math.round(240 * Math.pow(1.38, state.stage - 1));
        state.enemyHp = state.enemyMaxHp;
        state.enemyShield = 25 + state.stage * 18;
        state.trickUsed = false;
        state.revealed = { pill: false, face: false };
        syncGenArt();
        state.msg = '已入第 ' + state.stage + '/15 关（第' + state.gen + '世）· 赏灵石+120！';
        analytics.send('stage_cleared', { stage: state.stage - 1, seed: state.seed });
      } else if (state.incense < 12 && !state.revealed.face) {
        showRewardedAd('mirror_wipe', (ok) => {
          if (ok) {
            state.incense = Math.min(140, state.incense + 50);
            state.msg = '激励擦镜补满香火 +50！';
          }
        });
      }
    }
  }

  if (typeof api.onTouchStart === 'function') {
    api.onTouchStart((e) => {
      const t = e.touches && e.touches[0];
      if (!t) return;
      state.mx = t.clientX;
      state.my = t.clientY;
      checkHotspots(t.clientX, t.clientY);
      handleActionTap(t.clientX, t.clientY);
    });
  }
  if (typeof api.onTouchMove === 'function') {
    api.onTouchMove((e) => {
      const t = e.touches && e.touches[0];
      if (!t) return;
      state.mx = t.clientX;
      state.my = t.clientY;
      checkHotspots(t.clientX, t.clientY);
    });
  }

  function frame() {
    ctx.clearRect(0, 0, w, h);
    if (imgs.bgSurf && imgs.bgSurf.width) ctx.drawImage(imgs.bgSurf, 0, 0, w, h);
    if (imgs.player && imgs.player.width) ctx.drawImage(imgs.player, w * 0.05, h * 0.32, w * 0.24, h * 0.56);
    if (imgs.bossSurf && imgs.bossSurf.width) ctx.drawImage(imgs.bossSurf, w * 0.44, h * 0.14, w * 0.32, h * 0.72);

    ctx.save();
    ctx.beginPath();
    ctx.arc(state.mx, state.my, state.radius, 0, Math.PI * 2);
    ctx.clip();
    if (imgs.bgInner && imgs.bgInner.width) ctx.drawImage(imgs.bgInner, 0, 0, w, h);
    if (imgs.bossInner && imgs.bossInner.width) ctx.drawImage(imgs.bossInner, w * 0.44, h * 0.14, w * 0.32, h * 0.72);
    ctx.restore();

    ctx.strokeStyle = '#FFD166';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(state.mx, state.my, state.radius, 0, Math.PI * 2);
    ctx.stroke();

    for (const hs of state.hotspots) {
      if (state.revealed[hs.id]) continue;
      ctx.strokeStyle = '#EF4444';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(hs.nx * w, hs.ny * h, 24, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Top HUD & Bottom Action Bar
    ctx.fillStyle = 'rgba(11,15,20,0.78)';
    ctx.fillRect(0, 0, w, 46);
    ctx.fillStyle = '#FFD166';
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('第' + state.stage + '/15关 HP ' + state.enemyHp + '/' + state.enemyMaxHp + ' 盾:' + state.enemyShield + ' | 香火:' + state.incense + ' 债:' + state.debt, 14, 28);
    ctx.fillStyle = '#F59E0B';
    ctx.fillRect(w - 206, 8, 96, 30);
    ctx.fillStyle = '#10B981';
    ctx.fillRect(w - 104, 8, 96, 30);
    ctx.fillStyle = '#0B0F14';
    ctx.textAlign = 'center';
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText('借贷+320', w - 158, 27);
    ctx.fillText('坐化销账', w - 56, 27);

    ctx.fillStyle = 'rgba(11,15,20,0.86)';
    ctx.fillRect(0, h - 64, w, 64);
    ctx.fillStyle = '#F3EAD8';
    ctx.textAlign = 'center';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText(state.msg, w / 2, h - 42);
    const allRev = state.revealed.pill && state.revealed.face;
    ctx.fillStyle = allRev && !state.trickUsed ? '#F59E0B' : '#0EA5E9';
    ctx.fillText(allRev && !state.trickUsed ? '[点左下发动破局绝技]   [点右下激发八卦阵]' : '[点击底部激发八卦阵斗法]', w / 2, h - 16);

    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(frame);
  }
  frame();
}

function initMiniGameBoot() {
  const launch = getLaunchSeed();
  analytics.send('game_launch', { version: VERSION, seed: launch.seed, origin: launch.origin });
  loadAudioSubpackage();

  if (typeof api.showShareMenu === 'function') {
    try {
      api.showShareMenu({ withShareTicket: true, menus: ['shareAppMessage', 'shareTimeline'] });
    } catch (_) {}
  }
  if (typeof api.onShareAppMessage === 'function') {
    api.onShareAppMessage(() => ({
      title: '鉴仙录：拖动铜镜照穿仙门吃人真相，同种子挑战 Seed #' + launch.seed,
      query: 'seed=' + launch.seed + '&origin=' + encodeURIComponent(launch.origin),
      imageUrl: 'og-cover.jpg'
    }));
  }

  function bootCanvas() {
    if (typeof api.createCanvas !== 'function') return;
    const canvas = api.createCanvas();
    const ctx = canvas.getContext('2d');
    const sys = typeof api.getSystemInfoSync === 'function'
      ? api.getSystemInfoSync()
      : { windowWidth: 844, windowHeight: 390, pixelRatio: 2 };
    const w = sys.windowWidth || 844;
    const h = sys.windowHeight || 390;
    const dpr = Math.min(sys.pixelRatio || 2, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    mountPlayableMiniGame(canvas, ctx, w, h, launch);
  }

  // If DOM WebView runtime is present, load full compiled H5 app directly (fallback to Canvas on load error)
  if (typeof document !== 'undefined' && document.getElementById('app')) {
    window.__XIUXIAN_AUDIO_BASE__ = './subpackages/audio/';
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = './assets/${mainCss}';
    document.head.appendChild(link);
    const script = document.createElement('script');
    script.type = 'module';
    script.src = './assets/${mainJs}';
    script.onerror = () => bootCanvas();
    document.body.appendChild(script);
    return;
  }

  bootCanvas();
}

initMiniGameBoot();
module.exports = { VERSION, analytics, showRewardedAd, AD_UNITS };
`;
  fs.writeFileSync(path.join(outDir, 'game.js'), code, 'utf8');
}

function buildMiniGameTarget(target, outDir, globalApiName) {
  const preserveOpenData = target === 'wechat';
  const preserveProjectConfig = fs.existsSync(path.join(outDir, 'project.config.json'))
    ? fs.readFileSync(path.join(outDir, 'project.config.json'), 'utf8')
    : null;

  for (const sub of ['assets', 'web-bundle', 'subpackages']) {
    fs.rmSync(path.join(outDir, sub), { recursive: true, force: true });
  }
  fs.mkdirSync(outDir, { recursive: true });

  // 1. Copy compiled visual assets & JS/CSS (excluding audio which goes into subpackages/audio/)
  copyDirSync(path.join(ROOT, 'dist', 'assets'), path.join(outDir, 'assets'), ['audio']);
  optimizeMiniGameAssets(path.join(outDir, 'assets'));

  // 2. Place Lyria 3.5 BGM into official MiniGame subpackage (subpackages/audio/)
  const audioSubDir = path.join(outDir, 'subpackages', 'audio');
  copyDirSync(path.join(ROOT, 'dist', 'assets', 'audio'), audioSubDir);
  fs.writeFileSync(
    path.join(audioSubDir, 'game.js'),
    "'use strict';\nmodule.exports = { tracks: ['bgm_surface.mp3', 'bgm_inner.mp3', 'bgm_boss.mp3'] };\n",
    'utf8'
  );

  if (fs.existsSync(path.join(ROOT, 'dist', 'og-cover.jpg'))) {
    fs.copyFileSync(path.join(ROOT, 'dist', 'og-cover.jpg'), path.join(outDir, 'og-cover.jpg'));
  }
  fs.mkdirSync(path.join(outDir, 'web-bundle'), { recursive: true });
  let webBundleHtml = fs.readFileSync(path.join(ROOT, 'dist', 'index.html'), 'utf8');
  webBundleHtml = webBundleHtml
    .replace('<head>', '<head><script>window.__XIUXIAN_AUDIO_BASE__="../subpackages/audio/";</script>')
    .replaceAll('./assets/audio/', '../subpackages/audio/')
    .replaceAll('./assets/', '../assets/')
    .replaceAll('./og-cover.jpg', '../og-cover.jpg');
  fs.writeFileSync(path.join(outDir, 'web-bundle', 'index.html'), webBundleHtml, 'utf8');

  // 3. Write analytics.js + game.js
  writeMiniGameAnalytics(outDir, target);
  writeMiniGameEntry(outDir, target, globalApiName);

  // 4. Copy platform templates preserving configured real AppID
  copyDirSync(path.join(ROOT, 'build-templates', target), outDir);
  if (preserveProjectConfig) {
    try {
      const oldCfg = JSON.parse(preserveProjectConfig);
      const newCfgPath = path.join(outDir, 'project.config.json');
      const newCfg = JSON.parse(fs.readFileSync(newCfgPath, 'utf8'));
      if (oldCfg.appid && oldCfg.appid !== 'touristappid' && oldCfg.appid !== '') {
        newCfg.appid = oldCfg.appid;
        fs.writeFileSync(newCfgPath, JSON.stringify(newCfg, null, 2) + '\n', 'utf8');
      }
    } catch (_) {}
  }

  if (preserveOpenData) {
    const openDir = path.join(outDir, 'openDataContext');
    fs.mkdirSync(openDir, { recursive: true });
    if (!fs.existsSync(path.join(openDir, 'index.js'))) {
      fs.writeFileSync(
        path.join(openDir, 'index.js'),
        "'use strict';\n// 微信小游戏开放数据域（百世世家战绩排行榜预留入口）\n",
        'utf8'
      );
    }
  }

  // 5. Strict <= 4MB Main-Package Budget Check (excluding subpackages/)
  const mainBytes = directoryBytes(outDir, ['subpackages']);
  const totalBytes = directoryBytes(outDir);
  checkBytes(`${target} MAIN (${path.relative(ROOT, outDir)})`, mainBytes, MINIGAME_MAIN_BUDGET);
  console.log(`[Total w/ Subpackage] ${target}: ${(totalBytes / (1024 * 1024)).toFixed(2)} MB / 30.00 MB`);

  const zipPath = path.join(ROOT, 'release', `${target}-minigame-${pkg.version}.zip`);
  zipDir(outDir, zipPath);
  return { target, outDir, mainBytes, totalBytes, zipPath };
}

function buildWebPackage(target, outDir, zipName) {
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  copyDirSync(path.join(ROOT, 'dist'), outDir);

  if (target === 'taptap') {
    copyDirSync(path.join(ROOT, 'build-templates', 'taptap'), outDir);
  }

  const zipPath = path.join(ROOT, 'release', zipName);
  zipDir(outDir, zipPath);
  return { target, outDir, bytes: directoryBytes(outDir), zipPath };
}

function buildCrazyGamesFlat(outDir, zipName) {
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  const distDir = path.join(ROOT, 'dist');
  const fileMap = new Map();

  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else {
        const rel = path.relative(distDir, full).replace(/\\/g, '/');
        if (entry.name === '_headers' || entry.name === '.nojekyll' || entry.name.endsWith('.audio.json')) continue;
        let flat = entry.name;
        if (rel.startsWith('assets/bg/')) flat = `bg_${entry.name}`;
        else if (rel.startsWith('assets/bosses/')) flat = `boss_${entry.name}`;
        else if (rel.startsWith('assets/icons/')) flat = `icon_${entry.name}`;
        else if (rel.startsWith('assets/ui/')) flat = `ui_${entry.name}`;
        else if (rel.startsWith('assets/audio/')) flat = `audio_${entry.name}`;
        fileMap.set(rel, flat);
      }
    }
  }
  walk(distDir);

  for (const [rel, flat] of fileMap.entries()) {
    const srcPath = path.join(distDir, rel);
    const dstPath = path.join(outDir, flat);
    if (rel.endsWith('.html') || rel.endsWith('.js') || rel.endsWith('.css')) {
      let text = fs.readFileSync(srcPath, 'utf8');
      for (const [oldRel, newFlat] of fileMap.entries()) {
        if (oldRel === newFlat) continue;
        text = text.replaceAll(`./${oldRel}`, `./${newFlat}`);
        text = text.replaceAll(`"${oldRel}"`, `"${newFlat}"`);
        text = text.replaceAll(`'${oldRel}'`, `'${newFlat}'`);
      }
      // Rewrite Vite dynamic template string `./assets/bosses/${id}_surface.png` -> `./boss_${id}_surface.png`
      text = text.replaceAll('./assets/bosses/', './boss_');
      text = text.replaceAll('./assets/bg/', './bg_');
      text = text.replaceAll('./assets/icons/', './icon_');
      text = text.replaceAll('./assets/ui/', './ui_');
      text = text.replaceAll('./assets/audio/', './audio_');

      // Inject CrazyGames SDK v3 script into index.html for instant QA green check!
      if (rel === 'index.html' && !text.includes('crazygames-sdk-v3.js')) {
        text = text.replace(
          '</head>',
          '  <script src="https://sdk.crazygames.com/crazygames-sdk-v3.js"></script>\n</head>'
        );
      }
      fs.writeFileSync(dstPath, text, 'utf8');
    } else {
      fs.copyFileSync(srcPath, dstPath);
    }
  }

  const zipPath = path.join(ROOT, 'release', zipName);
  zipDir(outDir, zipPath);
  return { target: 'crazygames', outDir, bytes: directoryBytes(outDir), zipPath };
}

export function buildTarget(target) {
  ensureWebDistBuilt();
  if (target === 'wechat') return buildMiniGameTarget('wechat', path.join(ROOT, 'minigame'), 'wx');
  if (target === 'douyin') return buildMiniGameTarget('douyin', path.join(ROOT, 'douyin-minigame'), 'tt');
  if (target === 'xiaohongshu') return buildMiniGameTarget('xiaohongshu', path.join(ROOT, 'dist-platforms', 'xiaohongshu'), 'xhs');
  if (target === 'taptap') return buildWebPackage('taptap', path.join(ROOT, 'release', 'taptap-h5'), `taptap-h5-${pkg.version}.zip`);
  if (target === 'h5') return buildWebPackage('h5', path.join(ROOT, 'release', 'web-h5'), `jianxianlu-h5-${pkg.version}.zip`);
  if (target === 'crazygames') return buildCrazyGamesFlat(path.join(ROOT, 'release', 'crazygames-h5'), `crazygames-h5-${pkg.version}.zip`);
  if (target === 'all') {
    process.env.FORCE_REBUILD = '0';
    return ['wechat', 'douyin', 'xiaohongshu', 'taptap', 'h5', 'crazygames'].map((t) => buildTarget(t));
  }
  throw new Error(`Unsupported target "${target}". Expected one of: ${VALID_TARGETS.join(', ')}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = process.argv.slice(2).find((a) => a.startsWith('--target='));
  const target = arg ? arg.split('=')[1] : 'all';
  buildTarget(target);
}
