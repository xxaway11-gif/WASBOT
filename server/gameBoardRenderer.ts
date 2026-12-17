import { Resvg } from '@resvg/resvg-js';
import type { ChatSessionVisualSnapshot } from './gamesEngine.ts';
import {
  renderSvgFramesToLiveMp4,
  resolveResvgFontOptions,
  type LiveAnimatedVideoResult,
} from './liveAnimationEncoder.ts';

function esc(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderGridFloor(phase = 0): string {
  const lines: string[] = [];
  for (let i = -2; i <= 14; i++) {
    const xTop = 60 + i * 48;
    const xBot = -20 + i * 62;
    lines.push(
      `<line x1="${xTop}" y1="0" x2="${xBot}" y2="760" stroke="#1e2b3d" stroke-width="1.5" opacity="0.85"/>`
    );
  }
  const offset = phase * 50;
  for (let j = -1; j <= 15; j++) {
    const y = 30 + j * 50 + offset;
    lines.push(
      `<line x1="0" y1="${y.toFixed(1)}" x2="720" y2="${(y - 18).toFixed(1)}" stroke="#1e2b3d" stroke-width="1.5" opacity="0.85"/>`
    );
  }
  return lines.join('\n');
}

function render3DStageBox(x: number, y: number, w: number, h: number, accent = '#334155', fill = '#131d2f'): string {
  return `
    <rect x="${x + 6}" y="${y + 14}" width="${w}" height="${h}" rx="20" fill="#040811" opacity="0.8"/>
    <rect x="${x}" y="${y + 8}" width="${w}" height="${h}" rx="20" fill="#0b1322" stroke="#1e293b" stroke-width="2"/>
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="20" fill="${fill}" stroke="${accent}" stroke-width="2.5"/>
    <line x1="${x + 18}" y1="${y + 2}" x2="${x + w - 18}" y2="${y + 2}" stroke="#ffffff" stroke-opacity="0.22" stroke-width="2" stroke-linecap="round"/>
  `;
}

function renderHud(snap: ChatSessionVisualSnapshot, phase = 0): string {
  const cleanTitle = snap.title.length > 24 ? `${snap.title.slice(0, 23)}…` : snap.title;
  const levelColor =
    snap.difficulty === 'Hard' ? '#f43f5e' : snap.difficulty === 'Easy' ? '#34d399' : '#fbbf24';
  const timerLabel = snap.timerEnabled
    ? `${snap.secondsRemaining ?? 30}s`
    : 'INF';
  const timerStroke =
    snap.timerEnabled && (snap.secondsRemaining ?? 30) <= 8 ? '#f43f5e' : '#334155';
  const timerColor =
    snap.timerEnabled && (snap.secondsRemaining ?? 30) <= 8 ? '#fb7185' : '#34d399';
  const livePulse = (0.45 + Math.abs(Math.sin(phase * Math.PI * 2)) * 0.55).toFixed(2);
  const handAngle = (phase * 360).toFixed(1);

  return `
  <!-- Top 3D Live HUD Bar -->
  <g>
    <rect x="20" y="21" width="388" height="40" rx="10" fill="#050b16"/>
    <rect x="20" y="18" width="388" height="40" rx="10" fill="#0f172a" fill-opacity="0.96" stroke="#334155" stroke-width="1.5"/>
    <circle cx="34" cy="38" r="4.5" fill="#22c55e" opacity="${livePulse}"/>
    <text x="45" y="43" font-family="sans-serif" font-size="14" font-weight="800" fill="#34d399">LIVE</text>
    <text x="82" y="43" font-family="sans-serif" font-size="14" font-weight="700" fill="#e2e8f0">· ${esc(cleanTitle)}</text>
    <rect x="332" y="25" width="66" height="26" rx="7" fill="${levelColor}" fill-opacity="0.18" stroke="${levelColor}" stroke-width="1"/>
    <text x="365" y="42" text-anchor="middle" font-family="sans-serif" font-size="11" font-weight="800" fill="${levelColor}">${esc(snap.difficulty.toUpperCase())}</text>

    <rect x="422" y="21" width="96" height="40" rx="10" fill="#050b16"/>
    <rect x="422" y="18" width="96" height="40" rx="10" fill="#0f172a" fill-opacity="0.96" stroke="${timerStroke}" stroke-width="1.5"/>
    <circle cx="442" cy="38" r="6" fill="none" stroke="${timerColor}" stroke-width="2"/>
    <g transform="translate(442, 38) rotate(${handAngle}) translate(-442, -38)">
      <line x1="442" y1="38" x2="442" y2="33" stroke="${timerColor}" stroke-width="1.8" stroke-linecap="round"/>
    </g>
    <text x="480" y="43" text-anchor="middle" font-family="monospace" font-size="15" font-weight="800" fill="${timerColor}">${esc(timerLabel)}</text>

    <rect x="528" y="21" width="172" height="40" rx="10" fill="#050b16"/>
    <rect x="528" y="18" width="172" height="40" rx="10" fill="#0f172a" fill-opacity="0.96" stroke="#334155" stroke-width="1.5"/>
    <text x="614" y="43" text-anchor="middle" font-family="monospace" font-size="15" font-weight="800" fill="#ffffff">Score: ${snap.score}</text>
  </g>`;
}

function renderFooter(hint: string, snap: ChatSessionVisualSnapshot): string {
  const banner = snap.status === 'finished'
    ? `MATCH FINISHED · ${snap.statusBanner || 'Great Game!'}`
    : hint;
  const trimmed = banner.length > 68 ? `${banner.slice(0, 67)}…` : banner;
  return `
  <g>
    <rect x="28" y="707" width="664" height="38" rx="10" fill="#050b16"/>
    <rect x="28" y="704" width="664" height="38" rx="10" fill="#0f172a" fill-opacity="0.95" stroke="${snap.status === 'finished' ? '#10b981' : '#334155'}" stroke-width="1.5"/>
    <text x="360" y="728" text-anchor="middle" font-family="sans-serif" font-size="14" font-weight="700" fill="${snap.status === 'finished' ? '#6ee7b7' : '#cbd5e1'}">${esc(trimmed)}</text>
  </g>`;
}

function renderLobby(snap: ChatSessionVisualSnapshot, phase = 0): string {
  const wave = Math.sin(phase * Math.PI * 2);
  const chips = snap.players.slice(0, 8).map((p, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const cx = 86 + col * 280;
    const cy = 340 + row * 54 + Math.sin((phase + idx * 0.14) * Math.PI * 2) * 3;
    return `
      <rect x="${cx}" y="${(cy + 5).toFixed(1)}" width="264" height="42" rx="10" fill="#064e3b"/>
      <rect x="${cx}" y="${cy.toFixed(1)}" width="264" height="42" rx="10" fill="#1e293b" stroke="#34d399" stroke-opacity="0.7" stroke-width="1.8"/>
      <text x="${cx + 18}" y="${(cy + 27).toFixed(1)}" font-family="sans-serif" font-size="16" font-weight="700" fill="#ffffff">${esc(p.name)} (${esc(snap.mode.toUpperCase())})</text>
    `;
  });

  return `
  <g>
    ${render3DStageBox(60, 108, 600, 560, '#10b981', '#0f172a')}
    <rect x="230" y="136" width="260" height="32" rx="16" fill="#10b981" fill-opacity="${(0.18 + Math.abs(wave) * 0.14).toFixed(2)}" stroke="#10b981" stroke-width="1.4"/>
    <text x="360" y="157" text-anchor="middle" font-family="sans-serif" font-size="13" font-weight="800" fill="#6ee7b7">3D LIVE MULTIPLAYER LOBBY</text>
    <text x="360" y="218" text-anchor="middle" font-family="sans-serif" font-size="34" font-weight="900" fill="#ffffff">${esc(snap.title.toUpperCase())}</text>
    <text x="360" y="254" text-anchor="middle" font-family="sans-serif" font-size="16" font-weight="700" fill="#94a3b8">Level: ${esc(snap.difficulty)}  ·  Players Joined: ${snap.players.length}</text>
    <line x1="100" y1="286" x2="620" y2="286" stroke="#334155" stroke-width="1.5"/>
    <text x="360" y="320" text-anchor="middle" font-family="sans-serif" font-size="13" font-weight="800" fill="#38bdf8">ACTIVE ROSTER (UNLIMITED)</text>
    ${chips.join('\n')}
    <rect x="120" y="582" width="480" height="54" rx="14" fill="#064e3b"/>
    <rect x="120" y="${(576 + wave * 3).toFixed(1)}" width="480" height="54" rx="14" fill="#10b981" fill-opacity="0.24" stroke="#34d399" stroke-width="${(2 + Math.abs(wave)).toFixed(1)}"/>
    <text x="360" y="${(609 + wave * 3).toFixed(1)}" text-anchor="middle" font-family="sans-serif" font-size="18" font-weight="800" fill="#ecfdf5">Reply "enter" to join · "skip" or ".go" to start!</text>
  </g>`;
}

function renderTtt3D(snap: ChatSessionVisualSnapshot, phase = 0): string {
  const board = snap.tttBoard || Array(9).fill(' ');
  const size = snap.tttSize || 3;
  const gridSpan = 430;
  const gap = size >= 5 ? 10 : size === 4 ? 14 : 18;
  const cell = Math.floor((gridSpan - gap * (size - 1)) / size);
  const startX = Math.floor((720 - (cell * size + gap * (size - 1))) / 2);
  const startY = Math.floor((680 - (cell * size + gap * (size - 1))) / 2) + 45;
  const hoverWave = Math.sin(phase * Math.PI * 2);

  const items: string[] = [
    `<g transform="translate(360, ${startY + gridSpan / 2}) skewX(-3) rotate(-2) translate(-360, -${startY + gridSpan / 2})">`,
  ];

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const idx = r * size + c;
      const val = board[idx] || ' ';
      const x = startX + c * (cell + gap);
      const y = startY + r * (cell + gap);
      const cx = x + cell / 2;
      const cy = y + cell / 2;
      const pieceLift = Math.sin((phase + idx * 0.11) * Math.PI * 2) * 3.5;

      if (val === '❌') {
        const rad = cell * 0.44;
        const arm = cell * 0.31;
        items.push(`
          <ellipse cx="${cx + 3}" cy="${cy + 12}" rx="${rad}" ry="${rad * 0.94}" fill="#050b14" opacity="0.72"/>
          <circle cx="${cx}" cy="${(cy + 4 + pieceLift).toFixed(1)}" r="${rad}" fill="#0f172a" stroke="#10b981" stroke-width="3"/>
          <circle cx="${cx}" cy="${(cy - 2 + pieceLift).toFixed(1)}" r="${rad * 0.92}" fill="#172336" stroke="#1e293b" stroke-width="2"/>
          <g transform="translate(${cx}, ${(cy - 2 + pieceLift).toFixed(1)})">
            <line x1="${-arm}" y1="${-arm}" x2="${arm}" y2="${arm}" stroke="#065f46" stroke-width="${Math.max(14, cell * 0.17)}" stroke-linecap="round"/>
            <line x1="${arm}" y1="${-arm}" x2="${-arm}" y2="${arm}" stroke="#065f46" stroke-width="${Math.max(14, cell * 0.17)}" stroke-linecap="round"/>
            <line x1="${-arm}" y1="${-arm - 3}" x2="${arm}" y2="${arm - 3}" stroke="url(#xGrad)" stroke-width="${Math.max(11, cell * 0.14)}" stroke-linecap="round"/>
            <line x1="${arm}" y1="${-arm - 3}" x2="${-arm}" y2="${arm - 3}" stroke="url(#xGrad)" stroke-width="${Math.max(11, cell * 0.14)}" stroke-linecap="round"/>
            <circle cx="0" cy="-3" r="${Math.max(6, cell * 0.08)}" fill="#a7f3d0" opacity="${(0.65 + Math.abs(hoverWave) * 0.35).toFixed(2)}"/>
          </g>
        `);
      } else if (val === '⭕') {
        const rad = cell * 0.44;
        const ringR = cell * 0.28;
        items.push(`
          <ellipse cx="${cx + 3}" cy="${cy + 12}" rx="${rad}" ry="${rad * 0.94}" fill="#050b14" opacity="0.72"/>
          <circle cx="${cx}" cy="${(cy + 4 + pieceLift).toFixed(1)}" r="${rad}" fill="#0f172a" stroke="#06b6d4" stroke-width="3"/>
          <circle cx="${cx}" cy="${(cy - 2 + pieceLift).toFixed(1)}" r="${rad * 0.92}" fill="#172336"/>
          <circle cx="${cx}" cy="${(cy - 1 + pieceLift).toFixed(1)}" r="${ringR}" fill="none" stroke="#0e7490" stroke-width="${Math.max(12, cell * 0.15)}"/>
          <circle cx="${cx}" cy="${(cy - 4 + pieceLift).toFixed(1)}" r="${ringR}" fill="none" stroke="url(#oGrad)" stroke-width="${Math.max(9, cell * 0.12)}"/>
          <polygon points="${cx},${cy - 4 + pieceLift - cell * 0.12} ${cx + cell * 0.12},${cy - 4 + pieceLift} ${cx},${cy - 4 + pieceLift + cell * 0.12} ${cx - cell * 0.12},${cy - 4 + pieceLift}" fill="#cffafe"/>
        `);
      } else if (val !== ' ') {
        const rad = cell * 0.44;
        items.push(`
          <ellipse cx="${cx + 3}" cy="${cy + 12}" rx="${rad}" ry="${rad * 0.94}" fill="#050b14" opacity="0.72"/>
          <circle cx="${cx}" cy="${(cy + pieceLift).toFixed(1)}" r="${rad}" fill="#1e293b" stroke="#fbbf24" stroke-width="3"/>
          <text x="${cx}" y="${(cy + 10 + pieceLift).toFixed(1)}" text-anchor="middle" font-family="sans-serif" font-size="${Math.round(cell * 0.36)}" font-weight="900" fill="#fde68a">${esc(val)}</text>
        `);
      } else {
        const activeTile = Math.floor(phase * size * size) === idx;
        items.push(`
          <rect x="${x + 4}" y="${y + 10}" width="${cell}" height="${cell}" rx="12" fill="#080e1a" opacity="0.78"/>
          <rect x="${x}" y="${y + 6}" width="${cell}" height="${cell}" rx="12" fill="#273449" stroke="#475569" stroke-width="2"/>
          <rect x="${x}" y="${y}" width="${cell}" height="${cell - 4}" rx="12" fill="${activeTile ? '#546987' : '#475569'}" stroke="${activeTile ? '#38bdf8' : '#cbd5e1'}" stroke-opacity="${activeTile ? '0.95' : '0.5'}" stroke-width="2.5"/>
          <rect x="${x + 10}" y="${y + 9}" width="${cell - 20}" height="${cell - 24}" rx="8" fill="#52627a" stroke="#94a3b8" stroke-opacity="0.35" stroke-width="1.5"/>
          <text x="${cx}" y="${cy + Math.round(cell * 0.12)}" text-anchor="middle" font-family="sans-serif" font-size="${Math.round(cell * 0.36)}" font-weight="900" fill="#f8fafc">${idx + 1}</text>
        `);
      }
    }
  }
  items.push('</g>');
  return items.join('\n');
}

function renderSnake3D(snap: ChatSessionVisualSnapshot, phase = 0): string {
  const grid = snap.snakeGrid || 10;
  const body = snap.snakeBody || [[4, 5], [3, 5], [2, 5]];
  const food = snap.snakeFood || [7, 5];
  const boardPx = 500;
  const cell = Math.floor(boardPx / grid);
  const startX = Math.floor((720 - cell * grid) / 2);
  const startY = 126;
  const pulse = Math.sin(phase * Math.PI * 2);

  const out: string[] = [
    `<g transform="translate(360, ${startY + boardPx / 2}) skewX(-2) rotate(-1) translate(-360, -${startY + boardPx / 2})">`,
    render3DStageBox(startX - 14, startY - 14, cell * grid + 28, cell * grid + 28, '#10b981', '#09111e'),
  ];

  for (let y = 0; y < grid; y++) {
    for (let x = 0; x < grid; x++) {
      const px = startX + x * cell;
      const py = startY + y * cell;
      const isDark = (x + y) % 2 === 0;
      out.push(
        `<rect x="${px + 2}" y="${py + 4}" width="${cell - 4}" height="${cell - 4}" rx="6" fill="#070c16"/>`,
        `<rect x="${px + 2}" y="${py + 1.5}" width="${cell - 4}" height="${cell - 4}" rx="6" fill="${isDark ? '#18263a' : '#20324b'}" stroke="#2d425e" stroke-width="1"/>`
      );
    }
  }

  // Pulsing 3D Food Orb
  const fx = startX + food[0] * cell + cell / 2;
  const fy = startY + food[1] * cell + cell / 2 + pulse * 3;
  const fr = cell * (0.36 + Math.abs(pulse) * 0.06);
  out.push(`
    <circle cx="${fx}" cy="${fy.toFixed(1)}" r="${(fr * 1.45).toFixed(1)}" fill="none" stroke="${snap.snakeSnackMode ? '#fbbf24' : '#f87171'}" stroke-opacity="${(0.55 - Math.abs(pulse) * 0.35).toFixed(2)}" stroke-width="2.5"/>
    <ellipse cx="${fx}" cy="${(fy + 8).toFixed(1)}" rx="${fr.toFixed(1)}" ry="${(fr * 0.8).toFixed(1)}" fill="#040811" opacity="0.75"/>
    <circle cx="${fx}" cy="${(fy + 2).toFixed(1)}" r="${fr.toFixed(1)}" fill="${snap.snakeSnackMode ? '#92400e' : '#7f1d1d'}"/>
    <circle cx="${fx}" cy="${(fy - 1).toFixed(1)}" r="${fr.toFixed(1)}" fill="${snap.snakeSnackMode ? '#f59e0b' : '#ef4444'}" stroke="#fde047" stroke-width="2.5"/>
    <circle cx="${(fx - fr * 0.28).toFixed(1)}" cy="${(fy - fr * 0.32).toFixed(1)}" r="${(fr * 0.26).toFixed(1)}" fill="#ffffff" opacity="0.75"/>
  `);

  // Undulating 3D Extruded Snake Blocks
  for (let i = body.length - 1; i >= 0; i--) {
    const [sx, sy] = body[i];
    const waveY = Math.sin((phase - i * 0.16) * Math.PI * 2) * 3;
    const px = startX + sx * cell + 3;
    const py = startY + sy * cell + 2 + waveY;
    const sz = cell - 6;
    const isHead = i === 0;
    out.push(`
      <rect x="${px + 2}" y="${(py + 8).toFixed(1)}" width="${sz}" height="${sz}" rx="${isHead ? 10 : 8}" fill="#03291f" opacity="0.8"/>
      <rect x="${px}" y="${(py + 4).toFixed(1)}" width="${sz}" height="${sz}" rx="${isHead ? 10 : 8}" fill="#064e3b"/>
      <rect x="${px}" y="${(py - 1).toFixed(1)}" width="${sz}" height="${sz}" rx="${isHead ? 10 : 8}" fill="${isHead ? '#34d399' : '#10b981'}" stroke="${isHead ? '#a7f3d0' : '#34d399'}" stroke-width="2"/>
    `);
    if (isHead) {
      out.push(`
        <circle cx="${px + sz * 0.3}" cy="${(py + sz * 0.34).toFixed(1)}" r="${Math.max(3, sz * 0.12)}" fill="#fef08a"/>
        <circle cx="${px + sz * 0.7}" cy="${(py + sz * 0.34).toFixed(1)}" r="${Math.max(3, sz * 0.12)}" fill="#fef08a"/>
      `);
    }
  }
  out.push('</g>');
  return out.join('\n');
}

function render20483D(snap: ChatSessionVisualSnapshot, phase = 0): string {
  const size = snap.size2048 || 4;
  const grid = snap.grid2048 || Array(size * size).fill(0);
  const gap = 14;
  const boardPx = 490;
  const cell = Math.floor((boardPx - gap * (size - 1)) / size);
  const startX = Math.floor((720 - (cell * size + gap * (size - 1))) / 2);
  const startY = 128;

  const palette: Record<number, { top: string; lip: string; text: string }> = {
    0: { top: '#1e293b', lip: '#0f172a', text: '#475569' },
    2: { top: '#475569', lip: '#334155', text: '#f8fafc' },
    4: { top: '#0284c7', lip: '#0369a1', text: '#f0f9ff' },
    8: { top: '#059669', lip: '#047857', text: '#ecfdf5' },
    16: { top: '#4f46e5', lip: '#3730a3', text: '#eef2ff' },
    32: { top: '#7c3aed', lip: '#5b21b6', text: '#f5f3ff' },
    64: { top: '#d97706', lip: '#b45309', text: '#fffbeb' },
    128: { top: '#ea580c', lip: '#c2410c', text: '#fff7ed' },
    256: { top: '#e11d48', lip: '#9f1239', text: '#fff1f2' },
    512: { top: '#06b6d4', lip: '#0e7490', text: '#083344' },
    1024: { top: '#eab308', lip: '#a16207', text: '#1c1917' },
    2048: { top: '#34d399', lip: '#047857', text: '#022c22' },
  };

  const out: string[] = [
    `<g transform="translate(360, ${startY + boardPx / 2}) skewX(-2) rotate(-1.5) translate(-360, -${startY + boardPx / 2})">`,
    render3DStageBox(startX - 16, startY - 16, boardPx + 32, boardPx + 32, '#38bdf8', '#09111e'),
  ];

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const val = grid[r * size + c] || 0;
      const pal = palette[val] || { top: '#f43f5e', lip: '#881337', text: '#ffffff' };
      const lift = val >= 16 ? Math.sin((phase + (r + c) * 0.12) * Math.PI * 2) * 3 : 0;
      const x = startX + c * (cell + gap);
      const y = startY + r * (cell + gap) + lift;
      out.push(`
        <rect x="${x + 3}" y="${(y + 11).toFixed(1)}" width="${cell}" height="${cell}" rx="12" fill="#040811" opacity="0.72"/>
        <rect x="${x}" y="${(y + 7).toFixed(1)}" width="${cell}" height="${cell}" rx="12" fill="${pal.lip}"/>
        <rect x="${x}" y="${y.toFixed(1)}" width="${cell}" height="${cell}" rx="12" fill="${pal.top}" stroke="${val >= 64 ? '#fde68a' : '#ffffff'}" stroke-opacity="${val >= 64 ? '0.65' : '0.22'}" stroke-width="2"/>
      `);
      if (val > 0) {
        const fs = val >= 1024 ? Math.round(cell * 0.28) : val >= 100 ? Math.round(cell * 0.34) : Math.round(cell * 0.42);
        out.push(
          `<text x="${x + cell / 2}" y="${(y + cell / 2 + fs * 0.34).toFixed(1)}" text-anchor="middle" font-family="sans-serif" font-size="${fs}" font-weight="900" fill="${pal.text}">${val}</text>`
        );
      }
    }
  }
  out.push('</g>');
  return out.join('\n');
}

function renderMiner3D(snap: ChatSessionVisualSnapshot, phase = 0): string {
  const size = snap.minerSize || 6;
  const grid = snap.minerGrid || [];
  const pos = snap.minerPos || [0, 0];
  const gap = 10;
  const boardPx = 490;
  const cell = Math.floor((boardPx - gap * (size - 1)) / size);
  const startX = Math.floor((720 - (cell * size + gap * (size - 1))) / 2);
  const startY = 132;
  const pulse = Math.sin(phase * Math.PI * 2);

  const out: string[] = [
    `<text x="360" y="102" text-anchor="middle" font-family="sans-serif" font-size="18" font-weight="800" fill="#fbbf24">GOLD RUSH 3D CAVERN · TARGET: ${snap.minerTarget ?? 150} PTS · LIVES: ${snap.minerLives ?? 3}</text>`,
    `<g transform="translate(360, ${startY + boardPx / 2}) skewX(-2) rotate(-1) translate(-360, -${startY + boardPx / 2})">`,
    render3DStageBox(startX - 14, startY - 14, boardPx + 28, boardPx + 28, '#f59e0b', '#09111e'),
  ];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const c = grid[y * size + x];
      const px = startX + x * (cell + gap);
      const py = startY + y * (cell + gap);
      const cx = px + cell / 2;
      const cy = py + cell / 2;
      const isPlayer = pos[0] === x && pos[1] === y;

      if (!c || !c.dug) {
        out.push(`
          <rect x="${px + 2}" y="${py + 9}" width="${cell}" height="${cell}" rx="10" fill="#040811" opacity="0.72"/>
          <rect x="${px}" y="${py + 6}" width="${cell}" height="${cell}" rx="10" fill="#1e293b"/>
          <rect x="${px}" y="${py}" width="${cell}" height="${cell}" rx="10" fill="#52627a" stroke="#cbd5e1" stroke-opacity="0.45" stroke-width="2"/>
          <line x1="${px + 10}" y1="${py + 12}" x2="${px + cell - 14}" y2="${py + 12}" stroke="#94a3b8" stroke-width="3" stroke-linecap="round"/>
        `);
      } else if (c.kind === 'diamond') {
        const spark = 1 + Math.abs(pulse) * 0.14;
        out.push(`
          <rect x="${px}" y="${py + 4}" width="${cell}" height="${cell}" rx="10" fill="#083344"/>
          <rect x="${px}" y="${py}" width="${cell}" height="${cell}" rx="10" fill="#0f172a" stroke="#22d3ee" stroke-width="2.5"/>
          <g transform="translate(${cx}, ${cy}) scale(${spark.toFixed(2)}) translate(${-cx}, ${-cy})">
            <polygon points="${cx},${cy - cell * 0.3} ${cx + cell * 0.28},${cy} ${cx},${cy + cell * 0.3} ${cx - cell * 0.28},${cy}" fill="#22d3ee" stroke="#cffafe" stroke-width="2"/>
            <polygon points="${cx},${cy - cell * 0.18} ${cx + cell * 0.14},${cy} ${cx},${cy + cell * 0.12} ${cx - cell * 0.14},${cy}" fill="#a5f3fc" opacity="0.7"/>
          </g>
        `);
      } else if (c.kind === 'gold') {
        out.push(`
          <rect x="${px}" y="${py + 4}" width="${cell}" height="${cell}" rx="10" fill="#451a03"/>
          <rect x="${px}" y="${py}" width="${cell}" height="${cell}" rx="10" fill="#0f172a" stroke="#f59e0b" stroke-width="2.5"/>
          <polygon points="${cx - cell * 0.22},${cy + cell * 0.18 + pulse * 2} ${cx - cell * 0.1},${cy - cell * 0.22 + pulse * 2} ${cx + cell * 0.24},${cy - cell * 0.08 + pulse * 2} ${cx + cell * 0.18},${cy + cell * 0.22 + pulse * 2}" fill="#fbbf24" stroke="#fef3c7" stroke-width="2"/>
        `);
      } else if (c.kind === 'bomb') {
        out.push(`
          <rect x="${px}" y="${py}" width="${cell}" height="${cell}" rx="10" fill="#2a0d16" stroke="#f43f5e" stroke-width="2.5"/>
          <circle cx="${cx}" cy="${cy + 3}" r="${cell * 0.25}" fill="#881337"/>
          <circle cx="${cx}" cy="${cy - 1}" r="${(cell * (0.24 + Math.abs(pulse) * 0.05)).toFixed(1)}" fill="#e11d48" stroke="#fda4af" stroke-width="2"/>
        `);
      } else {
        out.push(
          `<rect x="${px}" y="${py}" width="${cell}" height="${cell}" rx="10" fill="#131e30" stroke="#1e293b" stroke-width="1.5"/>`
        );
      }

      if (isPlayer) {
        const pBob = pulse * 3.5;
        out.push(`
          <ellipse cx="${cx}" cy="${cy + cell * 0.32}" rx="${cell * 0.32}" ry="${cell * 0.12}" fill="#040811" opacity="0.8"/>
          <circle cx="${cx}" cy="${(cy + pBob).toFixed(1)}" r="${(cell * (0.35 + Math.abs(pulse) * 0.05)).toFixed(1)}" fill="#0f172a" stroke="#34d399" stroke-width="3.5"/>
          <rect x="${cx - cell * 0.16}" y="${(cy - cell * 0.16 + pBob).toFixed(1)}" width="${cell * 0.32}" height="${cell * 0.32}" rx="6" fill="#34d399"/>
          <circle cx="${cx}" cy="${(cy + pBob).toFixed(1)}" r="${cell * 0.08}" fill="#0f172a"/>
        `);
      }
    }
  }
  out.push('</g>');
  return out.join('\n');
}

function renderAircraft3D(snap: ChatSessionVisualSnapshot, phase = 0): string {
  const lanes = snap.airLanes || 7;
  const jetLane = snap.airJetLane ?? Math.floor(lanes / 2);
  const enemies = snap.airEnemies || [];
  const rows = 6;
  const laneW = Math.floor(540 / lanes);
  const rowH = 78;
  const startX = Math.floor((720 - laneW * lanes) / 2);
  const startY = 142;
  const bob = Math.sin(phase * Math.PI * 2);

  const out: string[] = [
    `<text x="360" y="102" text-anchor="middle" font-family="sans-serif" font-size="18" font-weight="800" fill="#38bdf8">SKY ACE 3D · WAVE ${snap.airWave ?? 1}/${snap.airMaxWaves ?? 6}  ·  SHIELDS: ${snap.airShields ?? 3}</text>`,
    render3DStageBox(startX - 12, startY - 12, laneW * lanes + 24, rowH * rows + 24, '#0284c7', '#070d18'),
  ];

  for (let l = 0; l < lanes; l++) {
    const lx = startX + l * laneW;
    out.push(`
      <rect x="${lx + 3}" y="${startY}" width="${laneW - 6}" height="${rowH * rows}" rx="8" fill="${l === jetLane ? '#0c233a' : '#0d1626'}" stroke="${l === jetLane ? '#38bdf8' : '#1e293b'}" stroke-width="1.5"/>
      <text x="${lx + laneW / 2}" y="${startY - 18}" text-anchor="middle" font-family="monospace" font-size="16" font-weight="900" fill="${l === jetLane ? '#38bdf8' : '#94a3b8'}">${l + 1}</text>
    `);
  }

  // Streaming laser bolts firing continuously up the active jet lane
  const jcx = startX + jetLane * laneW + laneW / 2;
  const jy = startY + (rows - 1) * rowH + rowH / 2;
  const totalLaserDist = jy - startY - 24;
  for (let bolt = 0; bolt < 3; bolt++) {
    const bProg = (phase + bolt / 3) % 1;
    const by = jy - 28 - bProg * totalLaserDist;
    out.push(
      `<line x1="${jcx}" y1="${by.toFixed(1)}" x2="${jcx}" y2="${(by - 18).toFixed(1)}" stroke="#38bdf8" stroke-width="5" stroke-linecap="round" opacity="0.9"/>`
    );
  }

  for (const en of enemies) {
    if (en.row < 0 || en.row >= rows - 1 || en.lane < 0 || en.lane >= lanes) continue;
    const cx = startX + en.lane * laneW + laneW / 2 + Math.sin((phase + en.lane * 0.2) * Math.PI * 2) * 4;
    const cy = startY + en.row * rowH + rowH / 2 + bob * 4;
    if (en.kind === 'star') {
      out.push(`
        <circle cx="${cx.toFixed(1)}" cy="${(cy + 5).toFixed(1)}" r="20" fill="#92400e"/>
        <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${(20 + Math.abs(bob) * 2.5).toFixed(1)}" fill="#fbbf24" stroke="#fef3c7" stroke-width="3"/>
        <text x="${cx.toFixed(1)}" y="${(cy + 6).toFixed(1)}" text-anchor="middle" font-family="sans-serif" font-size="16" font-weight="900" fill="#78350f">+1</text>
      `);
    } else if (en.kind === 'bomber') {
      out.push(`
        <polygon points="${cx.toFixed(1)},${(cy - 16).toFixed(1)} ${(cx + 22).toFixed(1)},${(cy + 20).toFixed(1)} ${(cx - 22).toFixed(1)},${(cy + 20).toFixed(1)}" fill="#881337"/>
        <polygon points="${cx.toFixed(1)},${(cy - 22).toFixed(1)} ${(cx + 22).toFixed(1)},${(cy + 14).toFixed(1)} ${(cx - 22).toFixed(1)},${(cy + 14).toFixed(1)}" fill="#e11d48" stroke="#fda4af" stroke-width="2.5"/>
      `);
    } else {
      out.push(`
        <rect x="${(cx - 18).toFixed(1)}" y="${(cy - 9).toFixed(1)}" width="36" height="28" rx="8" fill="#9a3412"/>
        <rect x="${(cx - 18).toFixed(1)}" y="${(cy - 14).toFixed(1)}" width="36" height="28" rx="8" fill="#f97316" stroke="#fed7aa" stroke-width="2"/>
      `);
    }
  }

  const flameLen = 30 + Math.abs(bob) * 14;
  out.push(`
    <polygon points="${jcx},${jy + 22} ${jcx + 9},${(jy + flameLen).toFixed(1)} ${jcx - 9},${(jy + flameLen).toFixed(1)}" fill="#fbbf24" opacity="0.9"/>
    <polygon points="${jcx},${jy - 22 + bob * 3} ${jcx + 26},${jy + 26 + bob * 3} ${jcx},${jy + 16 + bob * 3} ${jcx - 26},${jy + 26 + bob * 3}" fill="#0e7490"/>
    <polygon points="${jcx},${jy - 28 + bob * 3} ${jcx + 26},${jy + 20 + bob * 3} ${jcx},${jy + 10 + bob * 3} ${jcx - 26},${jy + 20 + bob * 3}" fill="#22d3ee" stroke="#ecfeff" stroke-width="2.5"/>
    <circle cx="${jcx}" cy="${(jy - 4 + bob * 3).toFixed(1)}" r="6" fill="#0f172a"/>
  `);

  return out.join('\n');
}

function renderMinesweeper3D(snap: ChatSessionVisualSnapshot, phase = 0): string {
  const size = snap.mineSize || 8;
  const cells = snap.mineCells;
  const gap = 6;
  const boardPx = 490;
  const cell = Math.floor((boardPx - gap * (size - 1)) / size);
  const startX = Math.floor((720 - (cell * size + gap * (size - 1))) / 2) + 14;
  const startY = 140;
  const radarTile = Math.floor(phase * size * size);
  const flagWave = Math.sin(phase * Math.PI * 2) * 3;
  const minePulse = 0.25 + (Math.sin(phase * Math.PI * 2) + 1) * 0.04;

  const out: string[] = [
    `<text x="360" y="104" text-anchor="middle" font-family="sans-serif" font-size="17" font-weight="800" fill="#38bdf8">MINESWEEPER 3D (${size}×${size} · ${snap.mineCount ?? 10} MINES)</text>`,
    render3DStageBox(startX - 36, startY - 30, boardPx + 50, boardPx + 48, '#38bdf8', '#09111e'),
  ];

  for (let i = 0; i < size; i++) {
    out.push(
      `<text x="${startX + i * (cell + gap) + cell / 2}" y="${startY - 10}" text-anchor="middle" font-family="monospace" font-size="14" font-weight="800" fill="#94a3b8">${i + 1}</text>`,
      `<text x="${startX - 18}" y="${startY + i * (cell + gap) + cell / 2 + 5}" text-anchor="middle" font-family="monospace" font-size="14" font-weight="800" fill="#94a3b8">${i + 1}</text>`
    );
  }

  const numColors = ['', '#38bdf8', '#34d399', '#fbbf24', '#f43f5e', '#c084fc', '#fb923c', '#f8fafc', '#94a3b8'];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const idx = r * size + c;
      const cellData = cells ? cells[idx] : null;
      const x = startX + c * (cell + gap);
      const y = startY + r * (cell + gap);
      const cx = x + cell / 2;
      const cy = y + cell / 2;

      if (!cellData || !cellData.revealed) {
        const isRadar = idx === radarTile && !cellData?.flagged;
        out.push(`
          <rect x="${x + 2}" y="${y + 7}" width="${cell}" height="${cell}" rx="8" fill="#040811"/>
          <rect x="${x}" y="${y + 4}" width="${cell}" height="${cell}" rx="8" fill="#1e293b"/>
          <rect x="${x}" y="${y}" width="${cell}" height="${cell}" rx="8" fill="${cellData?.flagged ? '#7c2d12' : isRadar ? '#38bdf8' : '#2563eb'}" fill-opacity="${cellData?.flagged ? 1 : isRadar ? 0.72 : 0.45}" stroke="${cellData?.flagged ? '#fb923c' : isRadar ? '#bae6fd' : '#94a3b8'}" stroke-width="${isRadar ? 2.4 : 1.8}"/>
        `);
        if (cellData?.flagged) {
          out.push(`<polygon points="${cx - 6},${cy - 10} ${cx + 10 + flagWave},${cy - 4} ${cx - 6},${cy + 3}" fill="#f43f5e"/><line x1="${cx - 6}" y1="${cy - 10}" x2="${cx - 6}" y2="${cy + 12}" stroke="#f8fafc" stroke-width="2.5"/>`);
        }
      } else if (cellData.mine) {
        out.push(`
          <rect x="${x}" y="${y}" width="${cell}" height="${cell}" rx="8" fill="#4c0519" stroke="#f43f5e" stroke-width="2"/>
          <circle cx="${cx}" cy="${cy}" r="${(cell * minePulse).toFixed(1)}" fill="#f43f5e"/>
        `);
      } else {
        out.push(
          `<rect x="${x}" y="${y}" width="${cell}" height="${cell}" rx="8" fill="#0f172a" stroke="#1e293b" stroke-width="1.5"/>`
        );
        if (cellData.adjacent > 0) {
          out.push(
            `<text x="${cx}" y="${cy + 7}" text-anchor="middle" font-family="monospace" font-size="${Math.round(cell * 0.5)}" font-weight="900" fill="${numColors[cellData.adjacent] || '#ffffff'}">${cellData.adjacent}</text>`
          );
        }
      }
    }
  }
  return out.join('\n');
}

function renderFootball3D(snap: ChatSessionVisualSnapshot, phase = 0): string {
  const zones = [
    { num: 1, label: 'TOP-LEFT', x: 185, y: 245 },
    { num: 2, label: 'TOP-CTR', x: 360, y: 245 },
    { num: 3, label: 'TOP-RIGHT', x: 535, y: 245 },
    { num: 4, label: 'BTM-LEFT', x: 230, y: 365 },
    { num: 5, label: 'BTM-RIGHT', x: 490, y: 365 },
  ];
  const wave = Math.sin(phase * Math.PI * 2);
  const ballBounce = Math.abs(wave) * 26;
  const ballSpin = (phase * 360).toFixed(1);

  const out: string[] = [
    `<text x="360" y="106" text-anchor="middle" font-family="sans-serif" font-size="20" font-weight="900" fill="#34d399">3D PENALTY · KICK ${snap.footballRound ?? 1}/${snap.footballMaxRounds ?? 5}  ·  GOALS ${snap.footballGoals ?? 0} - SAVES ${snap.footballSaves ?? 0}</text>`,
    `<polygon points="30,665 130,425 590,425 690,665" fill="#065f46" stroke="#34d399" stroke-width="3"/>`,
    `<polygon points="150,535 205,425 515,425 570,535" fill="none" stroke="#6ee7b7" stroke-opacity="0.45" stroke-width="2.5"/>`,
    `<rect x="145" y="195" width="430" height="230" rx="4" fill="#09111e" fill-opacity="0.72" stroke="#64748b" stroke-width="3"/>`,
    `<line x1="115" y1="165" x2="145" y2="195" stroke="#cbd5e1" stroke-width="5"/>`,
    `<line x1="605" y1="165" x2="575" y2="195" stroke="#cbd5e1" stroke-width="5"/>`,
    `<rect x="115" y="165" width="490" height="260" rx="6" fill="none" stroke="#f8fafc" stroke-width="8"/>`,
  ];

  for (let gx = 155; gx < 590; gx += 40) {
    out.push(`<line x1="${gx}" y1="168" x2="${gx}" y2="422" stroke="#94a3b8" stroke-opacity="0.25" stroke-width="1.5"/>`);
  }
  for (let gy = 205; gy < 415; gy += 40) {
    out.push(`<line x1="118" y1="${gy}" x2="602" y2="${gy}" stroke="#94a3b8" stroke-opacity="0.25" stroke-width="1.5"/>`);
  }

  const activeZone = Math.floor(phase * 5);
  for (let zi = 0; zi < zones.length; zi++) {
    const z = zones[zi];
    const isShot = snap.footballLastZone === z.num - 1;
    const isKeep = snap.footballKeeperZone === z.num - 1;
    const zGlow = zi === activeZone;
    out.push(`
      <rect x="${z.x - 56}" y="${z.y - 28}" width="112" height="68" rx="14" fill="#040811" opacity="0.8"/>
      <rect x="${z.x - 56}" y="${z.y - 34}" width="112" height="68" rx="14" fill="${isKeep ? '#b45309' : isShot ? '#059669' : zGlow ? '#1e3a5f' : '#1e293b'}" fill-opacity="0.95" stroke="${isShot ? '#6ee7b7' : zGlow ? '#fde047' : '#38bdf8'}" stroke-width="${zGlow ? 3.5 : 2.5}"/>
      <text x="${z.x}" y="${z.y + 4}" text-anchor="middle" font-family="sans-serif" font-size="26" font-weight="900" fill="#ffffff">${z.num}</text>
      <text x="${z.x}" y="${z.y + 24}" text-anchor="middle" font-family="sans-serif" font-size="11" font-weight="800" fill="#cbd5e1">${z.label}</text>
    `);
  }

  // Spinning & Bouncing 3D Football
  const by = 544 - ballBounce;
  out.push(`
    <ellipse cx="360" cy="574" rx="${(34 - ballBounce * 0.35).toFixed(1)}" ry="13" fill="#022c22" opacity="0.85"/>
    <g transform="translate(360, ${by.toFixed(1)}) rotate(${ballSpin}) translate(-360, ${-by.toFixed(1)})">
      <circle cx="360" cy="${by.toFixed(1)}" r="30" fill="#e2e8f0" stroke="#0f172a" stroke-width="3"/>
      <circle cx="350" cy="${(by - 10).toFixed(1)}" r="14" fill="#ffffff" opacity="0.8"/>
      <polygon points="360,${(by - 17).toFixed(1)} 374,${(by - 7).toFixed(1)} 369,${(by + 9).toFixed(1)} 351,${(by + 9).toFixed(1)} 346,${(by - 7).toFixed(1)}" fill="#0f172a"/>
    </g>
  `);

  return out.join('\n');
}

function drawDieSvg(x: number, y: number, sz: number, val: number, tiltDeg = -3): string {
  const pips: Record<number, Array<[number, number]>> = {
    1: [[0.5, 0.5]],
    2: [[0.28, 0.28], [0.72, 0.72]],
    3: [[0.28, 0.28], [0.5, 0.5], [0.72, 0.72]],
    4: [[0.28, 0.28], [0.72, 0.28], [0.28, 0.72], [0.72, 0.72]],
    5: [[0.28, 0.28], [0.72, 0.28], [0.5, 0.5], [0.28, 0.72], [0.72, 0.72]],
    6: [[0.28, 0.25], [0.72, 0.25], [0.28, 0.5], [0.72, 0.5], [0.28, 0.75], [0.72, 0.75]],
  };
  const dots = (pips[val] || pips[1])
    .map(([px, py]) => `<circle cx="${x + sz * px}" cy="${y + sz * py}" r="${sz * 0.09}" fill="${val === 1 ? '#dc2626' : '#0f172a'}"/>`)
    .join('\n');
  return `
    <g transform="translate(${x + sz / 2}, ${y + sz / 2}) skewX(-4) rotate(${tiltDeg.toFixed(1)}) translate(-${x + sz / 2}, -${y + sz / 2})">
      <rect x="${x + 12}" y="${y + 18}" width="${sz}" height="${sz}" rx="20" fill="#022c22" opacity="0.7"/>
      <rect x="${x + 8}" y="${y + 12}" width="${sz}" height="${sz}" rx="20" fill="#94a3b8"/>
      <rect x="${x}" y="${y}" width="${sz}" height="${sz}" rx="20" fill="#f8fafc" stroke="#cbd5e1" stroke-width="2.5"/>
      ${dots}
    </g>
  `;
}

function renderCasino3D(snap: ChatSessionVisualSnapshot, phase = 0): string {
  const [d1, d2] = snap.casinoLastRoll || [3, 4];
  const wave = Math.sin(phase * Math.PI * 2);
  const activeBet = Math.floor(phase * 4);
  const bets = [
    { k: '1 · LOW (2-6)', mult: '2x', x: 75 },
    { k: '2 · LUCKY 7', mult: '4x', x: 222 },
    { k: '3 · HIGH (8-12)', mult: '2x', x: 369 },
    { k: '4 · DOUBLES', mult: '5x', x: 516 },
  ];
  return `
    ${render3DStageBox(60, 112, 600, 550, '#f59e0b', '#064e3b')}
    <rect x="82" y="134" width="556" height="506" rx="20" fill="#065f46" stroke="#fbbf24" stroke-opacity="0.4" stroke-width="1.5"/>
    <text x="360" y="182" text-anchor="middle" font-family="sans-serif" font-size="22" font-weight="900" fill="#fde68a">BANKROLL: ${snap.casinoChips ?? 500} CHIPS</text>
    ${drawDieSvg(185, 228 + wave * 8, 145, d1, -3 + wave * 7)}
    ${drawDieSvg(390, 228 - wave * 8, 145, d2, -3 - wave * 7)}
    <text x="360" y="438" text-anchor="middle" font-family="sans-serif" font-size="26" font-weight="900" fill="#ffffff">LAST ROLL: ${d1} + ${d2} = ${d1 + d2}</text>
    ${bets
      .map(
        (b, bi) => `
      <rect x="${b.x}" y="492" width="132" height="92" rx="14" fill="#041e16"/>
      <rect x="${b.x}" y="485" width="132" height="92" rx="14" fill="${bi === activeBet ? '#1e293b' : '#0f172a'}" stroke="#fbbf24" stroke-width="${bi === activeBet ? 3.5 : 2.5}"/>
      <text x="${b.x + 66}" y="525" text-anchor="middle" font-family="sans-serif" font-size="13" font-weight="800" fill="#f8fafc">${b.k}</text>
      <text x="${b.x + 66}" y="556" text-anchor="middle" font-family="sans-serif" font-size="20" font-weight="900" fill="#34d399">${b.mult}</text>
    `
      )
      .join('\n')}
  `;
}

function renderWordle3D(snap: ChatSessionVisualSnapshot, phase = 0): string {
  const len = snap.wordleLen || 5;
  const rows = snap.wordleHistoryRaw || [];
  const gap = 10;
  const tile = Math.min(74, Math.floor((480 - gap * (len - 1)) / len));
  const startX = Math.floor((720 - (tile * len + gap * (len - 1))) / 2);
  const startY = 128;

  const out: string[] = [
    `<text x="360" y="102" text-anchor="middle" font-family="sans-serif" font-size="18" font-weight="800" fill="#34d399">WORDLE 3D · ${len} LETTERS · ATTEMPT ${rows.length}/6</text>`,
    render3DStageBox(startX - 20, startY - 18, tile * len + gap * (len - 1) + 40, tile * 6 + gap * 5 + 38, '#10b981', '#09111e'),
  ];
  for (let r = 0; r < 6; r++) {
    const rec = rows[r];
    for (let c = 0; c < len; c++) {
      const wave = rec ? Math.sin((phase + c * 0.14) * Math.PI * 2) * 2.5 : 0;
      const x = startX + c * (tile + gap);
      const y = startY + r * (tile + gap) + wave;
      const ch = rec?.word[c] || '';
      const st = rec?.states[c];
      const top = st === 'hit' ? '#10b981' : st === 'near' ? '#d97706' : st === 'miss' ? '#334155' : '#1b293d';
      const lip = st === 'hit' ? '#047857' : st === 'near' ? '#92400e' : '#0f172a';
      const isCurrentRow = r === rows.length;
      const activeCol = isCurrentRow && Math.floor(phase * len) === c;
      out.push(`
        <rect x="${x + 2}" y="${(y + 8).toFixed(1)}" width="${tile}" height="${tile}" rx="10" fill="#040811" opacity="0.72"/>
        <rect x="${x}" y="${(y + 5).toFixed(1)}" width="${tile}" height="${tile}" rx="10" fill="${lip}"/>
        <rect x="${x}" y="${y.toFixed(1)}" width="${tile}" height="${tile}" rx="10" fill="${top}" stroke="${activeCol ? '#34d399' : '#64748b'}" stroke-width="${activeCol ? 3 : 2}"/>
        ${ch ? `<text x="${x + tile / 2}" y="${(y + tile / 2 + 12).toFixed(1)}" text-anchor="middle" font-family="sans-serif" font-size="${Math.round(tile * 0.5)}" font-weight="900" fill="#ffffff">${esc(ch)}</text>` : ''}
      `);
    }
  }
  return out.join('\n');
}

function renderSpellingOrCross3D(snap: ChatSessionVisualSnapshot, phase = 0): string {
  if (snap.engine === 'wordcross' && snap.crossPuzzle) {
    const puz = snap.crossPuzzle;
    const maxR = Math.max(puz.across.row + 1, puz.down.row + puz.down.word.length);
    const maxC = Math.max(puz.across.col + puz.across.word.length, puz.down.col + 1);
    const cell = Math.min(54, Math.floor(420 / Math.max(maxR, maxC)));
    const gap = 6;
    const startX = Math.floor((720 - maxC * (cell + gap)) / 2);
    const startY = 128;

    const cellsMap = new Map<string, { ch: string; revealed: boolean; color: string }>();
    for (let i = 0; i < puz.across.word.length; i++) {
      const key = `${puz.across.row},${puz.across.col + i}`;
      cellsMap.set(key, {
        ch: puz.across.word[i],
        revealed: Boolean(snap.crossSolvedAcross),
        color: '#0284c7',
      });
    }
    for (let i = 0; i < puz.down.word.length; i++) {
      const r = puz.down.row + i;
      const c = puz.down.col;
      const key = `${r},${c}`;
      const existing = cellsMap.get(key);
      const revealed = Boolean(snap.crossSolvedDown || existing?.revealed);
      cellsMap.set(key, {
        ch: puz.down.word[i],
        revealed,
        color: existing ? '#eab308' : '#7c3aed',
      });
    }

    const out: string[] = [
      `<text x="360" y="102" text-anchor="middle" font-family="sans-serif" font-size="18" font-weight="800" fill="#fbbf24">WORDS CROSS 3D · ${esc(puz.language.toUpperCase())}</text>`,
    ];
    for (const [key, info] of cellsMap.entries()) {
      const [r, c] = key.split(',').map(Number);
      const wave = Math.sin((phase + (r + c) * 0.14) * Math.PI * 2) * 2.5;
      const x = startX + c * (cell + gap);
      const y = startY + r * (cell + gap) + wave;
      out.push(`
        <rect x="${x + 2}" y="${(y + 8).toFixed(1)}" width="${cell}" height="${cell}" rx="9" fill="#040811" opacity="0.72"/>
        <rect x="${x}" y="${(y + 5).toFixed(1)}" width="${cell}" height="${cell}" rx="9" fill="#0f172a"/>
        <rect x="${x}" y="${y.toFixed(1)}" width="${cell}" height="${cell}" rx="9" fill="${info.revealed ? '#10b981' : info.color}" stroke="#e2e8f0" stroke-opacity="0.45" stroke-width="2"/>
        ${info.revealed ? `<text x="${x + cell / 2}" y="${(y + cell / 2 + 9).toFixed(1)}" text-anchor="middle" font-family="sans-serif" font-size="${Math.round(cell * 0.48)}" font-weight="900" fill="#ffffff">${esc(info.ch)}</text>` : ''}
      `);
    }
    out.push(`
      ${render3DStageBox(52, 545, 616, 132, '#38bdf8', '#0f172a')}
      <text x="76" y="592" font-family="sans-serif" font-size="16" font-weight="800" fill="#38bdf8">ACROSS (${puz.across.word.length}): ${esc(puz.across.clue.slice(0, 48))}</text>
      <text x="76" y="638" font-family="sans-serif" font-size="16" font-weight="800" fill="#c084fc">DOWN (${puz.down.word.length}): ${esc(puz.down.clue.slice(0, 48))}</text>
    `);
    return out.join('\n');
  }

  // Spelling Bee 3D Keycap Cubes waving live
  const letters = (snap.spellingScrambled || 'WORD').replace(/\s+/g, '').split('');
  const box = Math.min(64, Math.floor(560 / Math.max(4, letters.length)) - 8);
  const gap = 10;
  const totalW = letters.length * (box + gap) - gap;
  const sx = Math.floor((720 - totalW) / 2);
  const cubes = letters
    .map((ch, idx) => {
      const x = sx + idx * (box + gap);
      const yOff = Math.sin((phase + idx * 0.16) * Math.PI * 2) * 7;
      return `
        <rect x="${x + 3}" y="284" width="${box}" height="${box}" rx="12" fill="#040811" opacity="0.75"/>
        <rect x="${x}" y="${(276 + yOff).toFixed(1)}" width="${box}" height="${box}" rx="12" fill="#047857"/>
        <rect x="${x}" y="${(270 + yOff).toFixed(1)}" width="${box}" height="${box}" rx="12" fill="#10b981" stroke="#a7f3d0" stroke-width="2"/>
        <text x="${x + box / 2}" y="${(270 + yOff + box / 2 + 11).toFixed(1)}" text-anchor="middle" font-family="sans-serif" font-size="${Math.round(box * 0.5)}" font-weight="900" fill="#ffffff">${esc(ch)}</text>
      `;
    })
    .join('\n');

  return `
    ${render3DStageBox(44, 102, 632, 496, '#fbbf24', '#0f172a')}
    <text x="360" y="148" text-anchor="middle" font-family="sans-serif" font-size="20" font-weight="900" fill="#fbbf24">SPELLING BEE 3D · ${esc((snap.spellingLang || 'WORLD').toUpperCase())} (ROUND ${snap.spellingRound ?? 1}/${snap.spellingMaxRounds ?? 5})</text>
    <text x="360" y="218" text-anchor="middle" font-family="sans-serif" font-size="16" font-weight="700" fill="#94a3b8">UNSCRAMBLE THESE ${snap.spellingLen ?? letters.length} 3D TILES:</text>
    ${cubes}
    <rect x="70" y="416" width="580" height="120" rx="18" fill="#080e1a" stroke="#334155" stroke-width="2"/>
    <text x="360" y="458" text-anchor="middle" font-family="sans-serif" font-size="15" font-weight="800" fill="#38bdf8">MEANING / HINT</text>
    <text x="360" y="496" text-anchor="middle" font-family="sans-serif" font-size="19" font-weight="800" fill="#ffffff">${esc((snap.spellingHint || 'Spell the word').slice(0, 48))}</text>
  `;
}

function renderCardOrStageFallback(snap: ChatSessionVisualSnapshot, phase = 0): string {
  const wave = Math.sin(phase * Math.PI * 2);

  if (snap.engine === 'memory' && snap.memCards) {
    const cards = snap.memCards;
    const cols = 4;
    const rows = Math.ceil(cards.length / cols);
    const w = 112;
    const h = 92;
    const gap = 16;
    const startX = Math.floor((720 - (cols * w + (cols - 1) * gap)) / 2);
    const startY = Math.floor((640 - (rows * h + (rows - 1) * gap)) / 2) + 40;
    const activeCard = Math.floor(phase * cards.length);
    const cardsSvg = cards
      .map((c, i) => {
        const col = i % cols;
        const row = Math.floor(i / cols);
        const x = startX + col * (w + gap);
        const y = startY + row * (h + gap) + Math.sin((phase + i * 0.1) * Math.PI * 2) * 2.5;
        const highlight = !c.matched && i === activeCard;
        return `
          <rect x="${x + 3}" y="${(y + 10).toFixed(1)}" width="${w}" height="${h}" rx="14" fill="#040811" opacity="0.78"/>
          <rect x="${x}" y="${(y + 6).toFixed(1)}" width="${w}" height="${h}" rx="14" fill="${c.matched ? '#064e3b' : '#1e293b'}"/>
          <rect x="${x}" y="${y.toFixed(1)}" width="${w}" height="${h}" rx="14" fill="${c.matched ? '#10b981' : highlight ? '#475569' : '#334155'}" stroke="${c.matched ? '#6ee7b7' : highlight ? '#38bdf8' : '#94a3b8'}" stroke-width="${highlight ? 3 : 2}"/>
          <text x="${x + w / 2}" y="${(y + h / 2 + 12).toFixed(1)}" text-anchor="middle" font-family="sans-serif" font-size="30" font-weight="900" fill="#ffffff">${c.matched ? esc(c.val) : String(i + 1)}</text>
        `;
      })
      .join('\n');
    return `
      <text x="360" y="102" text-anchor="middle" font-family="sans-serif" font-size="18" font-weight="800" fill="#34d399">3D MEMORY MATCH ARENA</text>
      ${cardsSvg}
    `;
  }

  if (snap.engine === 'hangman' && snap.hangWord) {
    const word = snap.hangWord;
    const guessed = snap.hangGuessed || [];
    const box = Math.min(54, Math.floor(580 / word.length) - 8);
    const gap = 8;
    const sx = Math.floor((720 - (word.length * (box + gap) - gap)) / 2);
    const lives = snap.hangLives ?? 6;
    const wrongs = Math.max(0, 6 - lives);
    const sway = wave * 3.5;
    const slots = word
      .split('')
      .map((ch, idx) => {
        const show = guessed.includes(ch) || snap.status === 'finished';
        const x = sx + idx * (box + gap);
        const slotY = 378 + Math.sin((phase + idx * 0.14) * Math.PI * 2) * 3;
        return `
          <rect x="${x + 2}" y="388" width="${box}" height="${box}" rx="10" fill="#040811" opacity="0.75"/>
          <rect x="${x}" y="${(slotY + 6).toFixed(1)}" width="${box}" height="${box}" rx="10" fill="#0f172a"/>
          <rect x="${x}" y="${slotY.toFixed(1)}" width="${box}" height="${box}" rx="10" fill="${show ? '#10b981' : '#334155'}" stroke="#cbd5e1" stroke-opacity="0.5" stroke-width="2"/>
          <text x="${x + box / 2}" y="${(slotY + box / 2 + 10).toFixed(1)}" text-anchor="middle" font-family="sans-serif" font-size="24" font-weight="900" fill="#ffffff">${show ? esc(ch) : '?'}</text>
        `;
      })
      .join('\n');

    return `
      ${render3DStageBox(54, 100, 612, 560, '#f43f5e', '#0f172a')}
      <line x1="280" y1="318" x2="430" y2="318" stroke="#64748b" stroke-width="6" stroke-linecap="round"/>
      <line x1="315" y1="318" x2="315" y2="155" stroke="#94a3b8" stroke-width="6" stroke-linecap="round"/>
      <line x1="315" y1="155" x2="405" y2="155" stroke="#94a3b8" stroke-width="6" stroke-linecap="round"/>
      <g transform="translate(405, 155) rotate(${sway.toFixed(1)}) translate(-405, -155)">
        <line x1="405" y1="155" x2="405" y2="184" stroke="#fbbf24" stroke-width="4"/>
        ${wrongs >= 1 ? `<circle cx="405" cy="202" r="18" fill="#1e293b" stroke="#f43f5e" stroke-width="4"/>` : ''}
        ${wrongs >= 2 ? `<line x1="405" y1="220" x2="405" y2="266" stroke="#f43f5e" stroke-width="4" stroke-linecap="round"/>` : ''}
        ${wrongs >= 3 ? `<line x1="405" y1="232" x2="380" y2="252" stroke="#f43f5e" stroke-width="4" stroke-linecap="round"/>` : ''}
        ${wrongs >= 4 ? `<line x1="405" y1="232" x2="430" y2="252" stroke="#f43f5e" stroke-width="4" stroke-linecap="round"/>` : ''}
        ${wrongs >= 5 ? `<line x1="405" y1="266" x2="385" y2="298" stroke="#f43f5e" stroke-width="4" stroke-linecap="round"/>` : ''}
        ${wrongs >= 6 ? `<line x1="405" y1="266" x2="425" y2="298" stroke="#f43f5e" stroke-width="4" stroke-linecap="round"/>` : ''}
      </g>
      <text x="360" y="136" text-anchor="middle" font-family="sans-serif" font-size="18" font-weight="900" fill="#fb7185">HANGMAN 3D · LIVES LEFT: ${lives}</text>
      ${slots}
      <rect x="88" y="486" width="544" height="106" rx="16" fill="#09111e" stroke="#334155" stroke-width="2"/>
      <text x="360" y="524" text-anchor="middle" font-family="sans-serif" font-size="14" font-weight="800" fill="#94a3b8">GUESSED LETTERS</text>
      <text x="360" y="560" text-anchor="middle" font-family="monospace" font-size="22" font-weight="800" fill="#38bdf8">${esc(guessed.join(' ') || 'NONE YET')}</text>
    `;
  }

  let headline = snap.title.toUpperCase();
  let prompt = 'Reply with your next move!';
  let accent = '#34d399';
  let centerVisual = '';
  let cards: Array<{ label: string; color: string }> = [];

  if (snap.engine === 'trivia' && snap.triviaQuestion) {
    headline = `3D TRIVIA QUIZ · QUESTION ${(snap.triviaIdx ?? 0) + 1}/${snap.triviaTotal ?? 4}`;
    prompt = snap.triviaQuestion.q;
    accent = '#38bdf8';
    cards = snap.triviaQuestion.options.map((o, i) => ({
      label: `${i + 1}. ${o.slice(0, 26)}`,
      color: ['#10b981', '#0284c7', '#8b5cf6', '#f59e0b'][i % 4],
    }));
  } else if (snap.engine === 'math') {
    headline = `3D MATH SPRINT · ROUND ${snap.mathRound ?? 1}/${snap.mathMaxRounds ?? 8}`;
    prompt = (snap.mathPrompt || 'Solve the equation').replace(/\*/g, '');
    accent = '#fbbf24';
  } else if (snap.engine === 'rps' && snap.rpsMoves) {
    headline = `3D BATTLE ARENA · YOU ${snap.rpsPlayerWins ?? 0} - ${snap.rpsBotWins ?? 0} BOT (FIRST TO ${snap.rpsTarget ?? 3})`;
    prompt = 'Select your 3D battle move card:';
    accent = '#f43f5e';
    cards = snap.rpsMoves.map((m, i) => ({
      label: `${i + 1}. ${m}`,
      color: ['#10b981', '#0284c7', '#f43f5e', '#f59e0b', '#8b5cf6'][i % 5],
    }));
  } else if (snap.engine === 'simon' && snap.simonSeq) {
    headline = `3D SIMON SYNTH · LEVEL ${snap.simonSeq.length}`;
    prompt = snap.simonReverse ? 'Reply digits in REVERSE order!' : 'Repeat the 3D pad sequence!';
    accent = '#a855f7';
    cards = snap.simonSeq.slice(-6).map((d) => ({
      label: `PAD ${d}`,
      color: ['#ef4444', '#3b82f6', '#10b981', '#eab308', '#a855f7', '#f97316'][(d - 1) % 6],
    }));
  } else if (snap.engine === 'wcg') {
    headline = `3D WORD CHAIN (${snap.wcgUsed?.length ?? 1} WORDS)`;
    prompt = `Next word starts with letter: ${snap.wcgLastChar || 'T'}`;
    accent = '#38bdf8';
    const nextChar = snap.wcgLastChar || 'T';
    const cubeY = wave * 8;
    centerVisual = `
      <circle cx="356" cy="478" r="${(88 + Math.abs(wave) * 18).toFixed(1)}" fill="none" stroke="#38bdf8" stroke-opacity="0.45" stroke-width="3"/>
      <rect x="292" y="${(425 + cubeY).toFixed(1)}" width="136" height="136" rx="22" fill="#040811" opacity="0.8"/>
      <rect x="288" y="${(418 + cubeY).toFixed(1)}" width="136" height="136" rx="22" fill="#0369a1"/>
      <rect x="288" y="${(410 + cubeY).toFixed(1)}" width="136" height="136" rx="22" fill="#0284c7" stroke="#bae6fd" stroke-width="3"/>
      <text x="356" y="${(496 + cubeY).toFixed(1)}" text-anchor="middle" font-family="sans-serif" font-size="68" font-weight="900" fill="#ffffff">${esc(nextChar)}</text>
    `;
  } else if (snap.engine === 'guess') {
    headline = `3D NUMBER VAULT (1 - 100)`;
    prompt = `Attempts used: ${snap.guessTries ?? 0}`;
    accent = '#34d399';
    centerVisual = `
      ${render3DStageBox(120, 420 + wave * 4, 480, 140, '#34d399', '#0f172a')}
      <text x="360" y="${(485 + wave * 4).toFixed(1)}" text-anchor="middle" font-family="sans-serif" font-size="22" font-weight="900" fill="#a7f3d0">SECRET TARGET: ?? (1 – 100)</text>
      <text x="360" y="${(528 + wave * 4).toFixed(1)}" text-anchor="middle" font-family="sans-serif" font-size="16" font-weight="700" fill="#94a3b8">Reply any number to lock in your next guess</text>
    `;
  } else if (snap.engine === 'reaction') {
    headline = `3D REFLEX TEST · ROUND ${snap.reactRound ?? 1}/5`;
    prompt = (snap.reactPrompt || '').replace(/[*`]/g, '').slice(0, 75);
    accent = '#f59e0b';
  }

  const activeCardIdx = cards.length > 0 ? Math.floor(phase * cards.length) : -1;
  const cardSvgs = cards
    .map((cd, i) => {
      const col = cards.length <= 3 ? i : i % 2;
      const row = cards.length <= 3 ? 0 : Math.floor(i / 2);
      const cw = cards.length <= 3 ? 185 : 275;
      const cx = cards.length <= 3 ? 68 + col * 200 : 74 + col * 296;
      const cardBob = Math.sin((phase + i * 0.2) * Math.PI * 2) * 3.5;
      const cy = 415 + row * 96 + cardBob;
      const isActive = i === activeCardIdx;
      return `
        <rect x="${cx + 3}" y="${(cy + 9).toFixed(1)}" width="${cw}" height="74" rx="14" fill="#040811" opacity="0.78"/>
        <rect x="${cx}" y="${(cy + 5).toFixed(1)}" width="${cw}" height="74" rx="14" fill="#09111e"/>
        <rect x="${cx}" y="${cy.toFixed(1)}" width="${cw}" height="74" rx="14" fill="${isActive ? '#26354d' : '#1e293b'}" stroke="${cd.color}" stroke-width="${isActive ? 3.5 : 2.5}"/>
        <text x="${cx + cw / 2}" y="${(cy + 44).toFixed(1)}" text-anchor="middle" font-family="sans-serif" font-size="18" font-weight="800" fill="#ffffff">${esc(cd.label)}</text>
      `;
    })
    .join('\n');

  const pLine1 = prompt.slice(0, 44);
  const pLine2 = prompt.length > 44 ? prompt.slice(44, 88) : '';

  return `
    ${render3DStageBox(64, 136 + wave * 3, 592, 236, accent, '#0f172a')}
    <text x="360" y="${(190 + wave * 3).toFixed(1)}" text-anchor="middle" font-family="sans-serif" font-size="18" font-weight="900" fill="${accent}">${esc(headline)}</text>
    <text x="360" y="${(255 + wave * 3).toFixed(1)}" text-anchor="middle" font-family="sans-serif" font-size="23" font-weight="800" fill="#ffffff">${esc(pLine1)}</text>
    ${pLine2 ? `<text x="360" y="${(294 + wave * 3).toFixed(1)}" text-anchor="middle" font-family="sans-serif" font-size="23" font-weight="800" fill="#ffffff">${esc(pLine2)}</text>` : ''}
    ${cardSvgs}
    ${centerVisual}
  `;
}

export function renderGameBoardSvgAtPhase(snap: ChatSessionVisualSnapshot, phase = 0): string {
  let body = '';
  let footerHint = 'Reply directly with your move · .nextgame · .restart · .stop';

  if (snap.status === 'lobby') {
    body = renderLobby(snap, phase);
    footerHint = 'Reply "enter" to join · "skip" or ".go" to launch 3D Arena';
  } else if (snap.engine === 'tictactoe') {
    body = renderTtt3D(snap, phase);
    footerHint = 'Reply a tile number (e.g. 1-9) · .nextgame · .stop';
  } else if (snap.engine === 'snake') {
    body = renderSnake3D(snap, phase);
    footerHint = 'Reply up, down, left, right or up×3 · .nextgame · .stop';
  } else if (snap.engine === '2048') {
    body = render20483D(snap, phase);
    footerHint = 'Reply up, down, left, right (or w/a/s/d) · .nextgame';
  } else if (snap.engine === 'miner') {
    body = renderMiner3D(snap, phase);
    footerHint = 'Reply up/down/left/right, right×2, or row col · .nextgame';
  } else if (snap.engine === 'aircraft') {
    body = renderAircraft3D(snap, phase);
    footerHint = 'Reply left, right, fire, or lane 1-7 · .nextgame · .stop';
  } else if (snap.engine === 'minesweeper') {
    body = renderMinesweeper3D(snap, phase);
    footerHint = 'Reply "row col" to dig or "f row col" to flag · .nextgame';
  } else if (snap.engine === 'football') {
    body = renderFootball3D(snap, phase);
    footerHint = 'Reply 1-5 (or left, center, right) to shoot!';
  } else if (snap.engine === 'dicecasino') {
    body = renderCasino3D(snap, phase);
    footerHint = 'Reply low, 7, high, or doubles (e.g. "high 100")';
  } else if (snap.engine === 'wordle') {
    body = renderWordle3D(snap, phase);
    footerHint = `Reply a ${snap.wordleLen ?? 5}-letter word · .hint · .nextgame`;
  } else if (snap.engine === 'spelling' || snap.engine === 'wordcross') {
    body = renderSpellingOrCross3D(snap, phase);
    footerHint = 'Reply with the answer · .hint · .nextgame · .stop';
  } else {
    body = renderCardOrStageFallback(snap, phase);
  }

  return `
  <svg xmlns="http://www.w3.org/2000/svg" width="720" height="760" viewBox="0 0 720 760">
    <defs>
      <linearGradient id="bgGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#0f172a"/>
        <stop offset="55%" stop-color="#172235"/>
        <stop offset="100%" stop-color="#0b1220"/>
      </linearGradient>
      <linearGradient id="xGrad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#6ee7b7"/>
        <stop offset="100%" stop-color="#10b981"/>
      </linearGradient>
      <linearGradient id="oGrad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#a5f3fc"/>
        <stop offset="100%" stop-color="#06b6d4"/>
      </linearGradient>
    </defs>
    <rect width="720" height="760" fill="url(#bgGrad)"/>
    ${renderGridFloor(phase)}
    ${body}
    ${renderHud(snap, phase)}
    ${renderFooter(footerHint, snap)}
  </svg>`;
}

export async function renderGameBoardLiveVideo(
  snap: ChatSessionVisualSnapshot
): Promise<LiveAnimatedVideoResult | null> {
  const frameCount = 12;
  const svgs: string[] = [];
  for (let i = 0; i < frameCount; i++) {
    svgs.push(renderGameBoardSvgAtPhase(snap, i / frameCount));
  }
  return renderSvgFramesToLiveMp4(svgs, { width: 468, fps: 10 });
}

export function renderGameBoardPng(snap: ChatSessionVisualSnapshot): Buffer | null {
  try {
    const svg = renderGameBoardSvgAtPhase(snap, 0.25);
    const resvg = new Resvg(svg, {
      fitTo: { mode: 'width', value: 720 },
      font: resolveResvgFontOptions(),
    });
    return Buffer.from(resvg.render().asPng());
  } catch (err) {
    console.error('[3D GameBoard] Resvg render error:', err instanceof Error ? err.message : err);
    return null;
  }
}
