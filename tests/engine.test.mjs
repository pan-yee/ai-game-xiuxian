import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const bundleOut = path.resolve('tests/.engine-bundle.mjs');
await build({
  entryPoints: ['src/core/GameState.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: bundleOut,
});

const { GameState } = await import(pathToFileURL(bundleOut).href + '?t=' + Date.now());

const baguaOut = path.resolve('tests/.bagua-bundle.mjs');
await build({
  entryPoints: ['src/core/BaguaEngine.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: baguaOut,
});
const { createInitialGrid, evaluateBaguaBoard, computeMadnessProbability, computeSlotSynergy } = await import(
  pathToFileURL(baguaOut).href + '?t=' + Date.now()
);

function mockPlatform() {
  const map = new Map();
  return {
    platformName: 'WEB_COMMERCIAL',
    async showRewardedBlessing() { return true; },
    vibrateShort() {},
    recordHighlightClip() {},
    saveMeta(k, v) { map.set(k, v); },
    loadMeta(k) { return map.get(k) ?? null; },
  };
}

test('Bagua Five-Element synergy multipliers match design math', () => {
  assert.equal(computeSlotSynergy('FIRE', 'WOOD', false).mult, 1.5);
  assert.equal(computeSlotSynergy('FIRE', 'WOOD', true).mult, 1.75);
  assert.equal(computeSlotSynergy('WOOD', 'WOOD', false).mult, 1.25);
  assert.equal(computeSlotSynergy('EARTH', 'WOOD', false).mult, 0.75);
  assert.equal(computeSlotSynergy('VOID', 'FIRE', false).mult, 1.35);
});

test('Bagua rotation dynamically changes BFS circuit links and damage', () => {
  const slots = createInitialGrid();
  slots[0].itemId = 'wood_stone'; // default ports RIGHT, BOTTOM
  slots[1].itemId = 'lihuo_array'; // default ports RIGHT, BOTTOM
  slots[2].itemId = 'mojia_crossbow';

  const baseCtx = {
    corruption: 0,
    truthRevealed: false,
    generation: 1,
    debtAmount: 0,
    traits: [],
    stageBonusMult: 1,
    defaultedCount: 0,
  };

  const connected = evaluateBaguaBoard(slots, baseCtx);
  assert.ok(connected.links.length >= 2, 'Should route wood_stone -> lihuo_array -> crossbow');
  assert.ok(connected.totalDamage > 80, `Expected high connected damage, got ${connected.totalDamage}`);

  // Rotate wood_stone 180deg so ports point LEFT, TOP (out of bounds!)
  slots[0].rotation = 180;
  const broken = evaluateBaguaBoard(slots, baseCtx);
  assert.equal(broken.links.length, 0);
  assert.ok(broken.totalDamage < connected.totalDamage * 0.4, 'Misrotated source should deal much less damage');
});

test('Mind-corruption quadratic curve and madness probability bounds', () => {
  assert.equal(computeMadnessProbability(55, 0.1), 0);
  assert.equal(computeMadnessProbability(60, 0.1), 0);
  assert.ok(computeMadnessProbability(95, 0.08) > 0.6);

  const slots = createInitialGrid();
  slots[0].itemId = 'wood_stone';
  slots[1].itemId = 'mojia_crossbow';
  const lowC = evaluateBaguaBoard(slots, {
    corruption: 0, truthRevealed: false, generation: 1, debtAmount: 0, traits: [], stageBonusMult: 1, defaultedCount: 0,
  });
  const highC = evaluateBaguaBoard(slots, {
    corruption: 80, truthRevealed: false, generation: 1, debtAmount: 0, traits: [], stageBonusMult: 1, defaultedCount: 0,
  });
  assert.equal(lowC.corruptionMultiplier, 1);
  assert.equal(highC.corruptionMultiplier, 1.96);
  assert.ok(highC.totalDamage > lowC.totalDamage * 1.9);
});

test('Mirror truth reveal unlocks trick action and boosts damage by 30%', () => {
  const gs = new GameState(mockPlatform());
  gs.startNewRun('mortal_smith', 12345);
  const dmgBefore = gs.getPreviewPulse().totalDamage;
  const stage = gs.getCurrentStage();
  assert.equal(gs.isAllTruthRevealed(), false);

  for (const hs of stage.hotspots) {
    assert.equal(gs.revealHotspot(hs.id), true);
  }
  assert.equal(gs.isAllTruthRevealed(), true);
  const dmgAfter = gs.getPreviewPulse().totalDamage;
  assert.ok(dmgAfter > dmgBefore * 1.25, 'Truth reveal should boost board damage');

  const hpBefore = gs.enemyHp;
  assert.equal(gs.triggerTrickAction(), true);
  assert.ok(gs.enemyHp < hpBefore, 'Trick action should deal heavy damage');
});

test('Immortal Loan + Voluntary Ascension triggers Death Wipes Debt (人死债消)', () => {
  const gs = new GameState(mockPlatform());
  gs.startNewRun('bankrupt_accountant', 999);
  for (const hs of gs.getCurrentStage().hotspots) gs.revealHotspot(hs.id);
  gs.executePulseTurn();
  assert.equal(gs.takeImmortalLoan('MEGA'), true);
  assert.ok(gs.patriarch.debtAmount >= 30000);

  assert.equal(gs.voluntaryAscend(), true);
  assert.equal(gs.modal, 'ASCENSION');
  gs.selectAscensionTrait(gs.ascensionTraitChoices[0].id);

  assert.equal(gs.patriarch.generation, 2);
  assert.equal(gs.patriarch.debtAmount, 0, 'Debt must reset to 0 after patriarch ascension');
  assert.ok(gs.totalDebtsDefaultedRun >= 30000);
  assert.ok(gs.lastLoanHeadline.length > 0);
});

test('Black Market trap inspection allows exposing fake offer for free stones', () => {
  const gs = new GameState(mockPlatform());
  gs.startNewRun('mortal_smith', 555);
  const trap = gs.marketOffers.find((o) => o.isFakeTrap);
  assert.ok(trap, 'Market should contain one disguised fake trap');
  const stonesBefore = gs.spiritStones;
  assert.equal(gs.inspectMarketOffer(trap.id), true);
  assert.equal(gs.exposeFakeOffer(trap.id), true);
  assert.equal(gs.spiritStones, stonesBefore + 55);
});

test('Voluntary ascension blocks Turn-1 zero-debt exploit and PIERCE only bypasses PIERCE hit share', () => {
  const gs = new GameState(mockPlatform());
  gs.startNewRun('mortal_smith', 777);
  assert.equal(gs.voluntaryAscend(), false, 'Cannot ascend on Turn 1 with 0 turns');
  assert.equal(gs.executePulseTurn(), null, 'Stage 1 Turn 1 must reveal both hotspots before pulsing');

  for (const hs of gs.getCurrentStage().hotspots) gs.revealHotspot(hs.id);

  // Verify PIERCE hit only bypasses shield for its own hit share, leaving normal hits absorbed by shield
  gs.enemyShield = 500;
  const hpBefore = gs.enemyHp;
  const preview = gs.getPreviewPulse();
  const pierceSum = preview.hits.filter((h) => h.specialTag === 'PIERCE').reduce((s, h) => s + h.damage, 0);
  const hitSum = Math.max(1, preview.hits.reduce((s, h) => s + h.damage, 0));
  const expectedPierceBypass = Math.round(preview.totalDamage * (pierceSum / hitSum) * 0.5);
  const evalRes = gs.executePulseTurn();
  assert.ok(evalRes && evalRes.totalDamage > 0);
  // Enemy intent also triggers mortal_reflect (~5 dmg), while non-PIERCE hits are absorbed by 500 enemyShield
  const hpLost = hpBefore - gs.enemyHp;
  assert.ok(hpLost >= expectedPierceBypass && hpLost <= expectedPierceBypass + 10, `Expected pierce bypass ~${expectedPierceBypass} (+reflect), got ${hpLost}`);
  assert.ok(gs.enemyShield > 300, 'Non-PIERCE share must be absorbed by shield instead of bypassing');

  // Verify Gen 2 heir also cannot immediately ascend at 0 turns even after taking a loan
  assert.equal(gs.takeImmortalLoan('SMALL'), true);
  assert.equal(gs.voluntaryAscend(), true);
  gs.selectAscensionTrait(gs.ascensionTraitChoices[0].id);
  assert.equal(gs.patriarch.generation, 2);
  assert.equal(gs.takeImmortalLoan('SMALL'), true);
  assert.equal(gs.voluntaryAscend(), false, 'Gen 2 heir with 0 turns must be blocked even with a loan');
});

test.after(() => {
  fs.rmSync(bundleOut, { force: true });
  fs.rmSync(baguaOut, { force: true });
});
