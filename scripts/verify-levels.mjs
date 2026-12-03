import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const bundleOut = path.resolve('scripts/.sim-bundle.mjs');

await build({
  entryPoints: ['src/core/GameState.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: bundleOut,
});

const mod = await import(pathToFileURL(bundleOut).href + '?t=' + Date.now());
const { GameState } = mod;

function makeMockPlatform() {
  const store = new Map();
  return {
    platformName: 'WEB_COMMERCIAL',
    async showRewardedBlessing() { return true; },
    vibrateShort() {},
    recordHighlightClip() {},
    saveMeta(k, v) { store.set(k, v); },
    loadMeta(k) { return store.get(k) ?? null; },
  };
}

const origins = ['mortal_smith', 'bankrupt_accountant', 'mad_paper_crafter'];
let victories = 0;
const totalRuns = origins.length * 3;

for (const origin of origins) {
  for (let s = 1; s <= 3; s++) {
    const seed = 1000 * s + origins.indexOf(origin) * 77 + 42;
    const gs = new GameState(makeMockPlatform());
    gs.startNewRun(origin, seed);

    let safety = 0;
    const stageTurns = [];
    let currentStageIdx = 0;
    let turnsInStage = 0;

    while (gs.screen === 'PLAYING' && safety < 400) {
      safety++;

      if (gs.modal === 'DRAFT') {
        // Pick highest rarity or best synergy item
        gs.pickDraftItem(gs.draftChoices[0]);
        gs.autoOptimizeBoard();
        continue;
      }
      if (gs.modal === 'ASCENSION') {
        gs.selectAscensionTrait(gs.ascensionTraitChoices[0].id);
        gs.autoOptimizeBoard();
        continue;
      }
      if (gs.modal === 'MADNESS') {
        const opt = gs.activeMadness.options.find((o) => o.tag === 'PURIFY_INCENSE') ?? gs.activeMadness.options[0];
        gs.resolveMadnessOption(opt.id);
        continue;
      }

      if (gs.stageIndex !== currentStageIdx) {
        stageTurns.push({ stage: currentStageIdx + 1, turns: turnsInStage });
        currentStageIdx = gs.stageIndex;
        turnsInStage = 0;
      }

      // Smart player behavior: inspect market when wealthy or near end of gen
      if (turnsInStage === 0) {
        // Expose fake trap for free money if incense sufficient, buy 1 real item if affordable
        for (const ofr of gs.marketOffers) {
          if (!ofr.inspected && gs.incense >= 45) gs.inspectMarketOffer(ofr.id);
          if (ofr.inspected && ofr.isFakeTrap && !ofr.purchased) gs.exposeFakeOffer(ofr.id);
          if (ofr.inspected && !ofr.isFakeTrap && !ofr.purchased && gs.spiritStones >= ofr.price + 40) {
            gs.buyMarketOffer(ofr.id);
          }
        }
        // Take smart loan near boss stage!
        if (gs.getCurrentStage().isGenBoss && gs.patriarch.loanCountThisGen === 0) {
          gs.takeImmortalLoan('SMALL');
          for (const ofr of gs.marketOffers) {
            if (!ofr.isFakeTrap && !ofr.purchased && gs.spiritStones >= ofr.price) {
              gs.buyMarketOffer(ofr.id);
            }
          }
        }
        if (gs.patriarch.hp < gs.patriarch.maxHp * 0.55 && gs.spiritStones >= 50) {
          gs.buyMarketService('HEAL');
        }
        gs.autoOptimizeBoard();
      }

      // Reveal hotspots with bronze mirror!
      const st = gs.getCurrentStage();
      let revealedAny = false;
      for (const hs of st.hotspots) {
        if (!gs.revealedHotspotIds.has(hs.id)) {
          if (gs.incense < hs.incenseCost && !gs.mirrorWipeUsedThisStage) {
            await gs.useMirrorWipeBlessing();
          }
          if (gs.incense >= hs.incenseCost) {
            gs.revealHotspot(hs.id);
            revealedAny = true;
          }
        }
      }
      if (revealedAny) {
        gs.autoOptimizeBoard();
      }

      // Trigger unlocked Trick Breakthrough!
      if (gs.isAllTruthRevealed() && !gs.trickUsed) {
        gs.triggerTrickAction();
        continue;
      }

      // Fire Bagua Pulse!
      turnsInStage++;
      gs.executePulseTurn();
    }

    if (gs.screen === 'VICTORY') {
      victories++;
      stageTurns.push({ stage: 15, turns: turnsInStage });
    }
    const avgTurns = stageTurns.length
      ? (stageTurns.reduce((a, b) => a + b.turns, 0) / stageTurns.length).toFixed(1)
      : '0';
    console.log(
      `[${origin.padEnd(19)}] seed=${seed} => ${gs.screen.padEnd(7)} | stage=${gs.stageIndex + 1}/15 | gen=${gs.patriarch.generation} | avgTurns=${avgTurns} | peakDmg=${gs.highestDamageRun} | defaulted=${gs.totalDebtsDefaultedRun}`
    );
  }
}

fs.rmSync(bundleOut, { force: true });
console.log(`\nBALANCE VERIFICATION SUMMARY: ${victories}/${totalRuns} full 15-stage victories!`);
if (victories < totalRuns) {
  console.error('WARNING: Not all simulated smart runs cleared all 15 stages!');
  process.exit(1);
}
