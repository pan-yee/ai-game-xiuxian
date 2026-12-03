import type { GameState } from '../core/GameState';

/** Renders a shareable commercial vertical scroll PNG of 《百年世家史记》 */
export async function exportChroniclePoster(state: GameState): Promise<void> {
  const W = 900;
  const rows = Math.max(1, state.chronicles.length);
  const H = 640 + rows * 168 + 120;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Antique obsidian-gold silk scroll background
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#12171d');
  bg.addColorStop(0.5, '#191418');
  bg.addColorStop(1, '#0e1318');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Outer ornate gold double border
  ctx.strokeStyle = '#c9a45c';
  ctx.lineWidth = 4;
  ctx.strokeRect(22, 22, W - 44, H - 44);
  ctx.strokeStyle = 'rgba(201, 164, 92, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(32, 32, W - 64, H - 64);

  // Load key art banner
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = rej;
      im.src = './assets/bg/key_art.jpg';
    });
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(48, 48, W - 96, 260, 12);
    ctx.clip();
    ctx.drawImage(img, 48, 22, W - 96, 440);
    const fade = ctx.createLinearGradient(0, 180, 0, 310);
    fade.addColorStop(0, 'rgba(18,23,29,0)');
    fade.addColorStop(1, 'rgba(18,23,29,0.95)');
    ctx.fillStyle = fade;
    ctx.fillRect(48, 180, W - 96, 130);
    ctx.restore();
  } catch {}

  // Title & Grade seal
  const gradeInfo = state.getRunGrade();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd166';
  ctx.font = 'bold 46px "Songti SC", "SimSun", serif';
  ctx.fillText('《百年世家史记》', W / 2, 336);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '20px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(`鉴仙录：诡道百世 · ${gradeInfo.title}`, W / 2, 376);

  // Red wax seal grade stamp on top-right
  ctx.save();
  ctx.translate(W - 125, 355);
  ctx.rotate(-0.14);
  ctx.strokeStyle = '#dc2626';
  ctx.fillStyle = 'rgba(153, 27, 27, 0.28)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(-52, -40, 104, 80, 10);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#f87171';
  ctx.font = '900 42px serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(gradeInfo.grade, 0, 2);
  ctx.restore();

  // Summary metrics bar
  const stats = [
    { k: '通关进度', v: `${Math.min(15, state.stageIndex + (state.screen === 'VICTORY' ? 1 : 0))} / 15 关` },
    { k: '照破真相', v: `${state.totalTruthsPiercedRun} 处` },
    { k: '巅峰单轮伤', v: `${state.highestDamageRun.toLocaleString()}` },
    { k: '人死债消总额', v: `${state.totalDebtsDefaultedRun.toLocaleString()} 灵石` },
  ];
  const boxW = (W - 120) / 4;
  stats.forEach((st, i) => {
    const x = 60 + i * boxW;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
    ctx.strokeStyle = 'rgba(201, 164, 92, 0.35)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(x + 6, 420, boxW - 12, 82, 8);
    ctx.fill();
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#94a3b8';
    ctx.font = '15px sans-serif';
    ctx.fillText(st.k, x + boxW / 2, 448);
    ctx.fillStyle = '#ffd166';
    ctx.font = 'bold 22px serif';
    ctx.fillText(st.v, x + boxW / 2, 482);
  });

  // Generation entries
  let cy = 540;
  ctx.textAlign = 'left';
  state.chronicles.forEach((ch) => {
    ctx.fillStyle = 'rgba(20, 28, 36, 0.85)';
    ctx.strokeStyle = 'rgba(201, 164, 92, 0.3)';
    ctx.beginPath();
    ctx.roundRect(60, cy, W - 120, 146, 10);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#fbbf24';
    ctx.font = 'bold 23px serif';
    ctx.fillText(
      `第 ${ch.generation} 世 · ${ch.patriarchName}（${ch.startAge}岁 → ${ch.endAge}岁）`,
      84,
      cy + 38
    );

    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 16px sans-serif';
    ctx.fillText(`铭刻道果：【${ch.engravedTraitName}】`, 84, cy + 72);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '15px sans-serif';
    ctx.fillText(
      `巅峰伤害 ${ch.peakDamage} · 照穿真相 ${ch.truthsPierced} 处 · 坐化销账 ${ch.debtDefaulted.toLocaleString()} 灵石`,
      84,
      cy + 100
    );

    ctx.fillStyle = '#f1e6d0';
    ctx.font = '16px serif';
    ctx.fillText(`「${ch.epitaph}」`, 84, cy + 128);

    cy += 166;
  });

  ctx.textAlign = 'center';
  ctx.fillStyle = '#64748b';
  ctx.font = '15px sans-serif';
  ctx.fillText('《鉴仙录：诡道百世》· 凡骨执镜，百世弑天', W / 2, H - 56);

  // Trigger clean download
  const url = canvas.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = url;
  a.download = `鉴仙录_百年世家史记_${gradeInfo.grade}.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}
