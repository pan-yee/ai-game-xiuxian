import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { directoryBytes } from '../scripts/package-budget.mjs';

const ROOT = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

test('All 6 platform distribution ZIPs exist and are non-empty', () => {
  const zips = [
    `wechat-minigame-${pkg.version}.zip`,
    `douyin-minigame-${pkg.version}.zip`,
    `xiaohongshu-minigame-${pkg.version}.zip`,
    `taptap-h5-${pkg.version}.zip`,
    `jianxianlu-h5-${pkg.version}.zip`,
    `crazygames-h5-${pkg.version}.zip`,
  ];
  for (const z of zips) {
    const p = path.join(ROOT, 'release', z);
    assert.ok(fs.existsSync(p), `Missing release zip: ${z}`);
    assert.ok(fs.statSync(p).size > 100_000, `Release zip too small: ${z}`);
  }
});

test('WeChat / Douyin / Xiaohongshu main packages stay strictly within 4MB budget', () => {
  const limit = 4 * 1024 * 1024;
  for (const dir of ['minigame', 'douyin-minigame', 'dist-platforms/xiaohongshu']) {
    const full = path.join(ROOT, dir);
    assert.ok(fs.existsSync(full), `Missing build dir: ${dir}`);
    const mainBytes = directoryBytes(full, ['subpackages']);
    assert.ok(mainBytes <= limit, `${dir} main package ${(mainBytes / 1048576).toFixed(2)} MB > 4 MB`);
    assert.ok(fs.existsSync(path.join(full, 'subpackages', 'audio', 'bgm_surface.mp3')), `${dir} missing audio subpackage`);
    const gameJson = JSON.parse(fs.readFileSync(path.join(full, 'game.json'), 'utf8'));
    assert.ok(Array.isArray(gameJson.subpackages) && gameJson.subpackages.length === 1);
  }
});

test('CrazyGames bundle is completely flat (zero subdirectories) with SDK v3 injected', () => {
  const cgDir = path.join(ROOT, 'release', 'crazygames-h5');
  assert.ok(fs.existsSync(cgDir), 'Missing release/crazygames-h5');
  const entries = fs.readdirSync(cgDir, { withFileTypes: true });
  const subdirs = entries.filter((e) => e.isDirectory()).map((e) => e.name);
  assert.deepEqual(subdirs, [], `CrazyGames flat bundle must have zero subdirectories, found: ${subdirs.join(', ')}`);

  const indexHtml = fs.readFileSync(path.join(cgDir, 'index.html'), 'utf8');
  assert.ok(indexHtml.includes('crazygames-sdk-v3.js'), 'Missing CrazyGames SDK v3 script tag');
  assert.ok(!indexHtml.includes('./assets/'), 'index.html still references nested ./assets/ path');

  const jsFile = entries.find((e) => e.name.endsWith('.js'));
  assert.ok(jsFile, 'Missing flattened JS bundle');
  const jsText = fs.readFileSync(path.join(cgDir, jsFile.name), 'utf8');
  assert.ok(!jsText.includes('./assets/bg/'), 'Flattened JS still references ./assets/bg/');
  assert.ok(!jsText.includes('./assets/icons/'), 'Flattened JS still references ./assets/icons/');
});

test('Promo store kit covers, icon, and 5 screenshots exist', () => {
  const required = [
    'release/promo/og-cover.jpg',
    'release/promo/itch-cover.jpg',
    'release/promo/icon-512.png',
    'release/promo/xhs-cover.jpg',
    'release/promo/taptap-banner-1920x1080.jpg',
    'release/promo/cg-landscape-16x9.jpg',
    'release/promo/cg-portrait-2x3.jpg',
    'release/promo/cg-square-1x1.jpg',
    'release/promo/screenshots/01-title.png',
    'release/promo/screenshots/05-chronicle-scroll-splus.png',
    'public/privacy.html',
    'public/og-cover.jpg',
  ];
  for (const rel of required) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `Missing promo asset: ${rel}`);
  }
});

test('MiniGame entry mounts playable Stage 1 loop, ad units, and seed sharing', () => {
  for (const dir of ['minigame', 'douyin-minigame', 'dist-platforms/xiaohongshu']) {
    const entry = fs.readFileSync(path.join(ROOT, dir, 'game.js'), 'utf8');
    assert.ok(entry.includes('mountPlayableMiniGame'), `${dir}/game.js missing playable MiniGame loop`);
    assert.ok(entry.includes('AD_UNITS'), `${dir}/game.js missing explicit AD_UNITS mapping`);
    assert.ok(entry.includes('getLaunchSeed'), `${dir}/game.js missing seed launch sharing`);
  }
});
