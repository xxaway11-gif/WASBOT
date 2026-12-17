import { Resvg } from '@resvg/resvg-js';

export type RpgViewMode = '3d' | '2d' | 'text';

export type RpgSceneKind =
  | 'menu'
  | 'profile'
  | 'hunt'
  | 'fight'
  | 'story'
  | 'shop'
  | 'deals'
  | 'gamble'
  | 'attack'
  | 'bank'
  | 'collection'
  | 'lottery'
  | 'lb'
  | 'status';

export interface RpgVisualScene {
  kind: RpgSceneKind;
  viewMode: '3d' | '2d';
  title: string;
  subtitle?: string;
  playerName: string;
  level: number;
  xp: number;
  nextXp: number;
  hp: number;
  maxHp: number;
  money: number;
  bank: number;
  atk: number;
  def: number;
  hit: number;
  bossNum: number;
  bossName: string;
  bossHp: number;
  bossMaxHp: number;
  bossDmg?: number;
  petName?: string | null;
  weaponsOwned?: number;
  weaponsTotal?: number;
  upgrades?: number;
  cardsUnique?: number;
  cardsTotal?: number;
  banner?: string;
  accent?: string;
  // Scene-specific fields
  huntPrey?: string;
  huntGain?: number;
  huntXp?: number;
  huntCount?: number;
  huntLimit?: number;
  goldenEvent?: string;
  fightPlayerDmg?: number;
  fightPetDmg?: number;
  fightPetCrit?: boolean;
  fightBossDmg?: number;
  fightGuarded?: boolean;
  fightOutcome?: 'hit' | 'victory' | 'defeat' | 'dead' | 'cooldown';
  cardDropName?: string;
  cardDropTier?: string;
  gambleBet?: number;
  gambleRate?: number;
  gambleRoll?: string;
  gambleWin?: boolean;
  gamblePrize?: number;
  pvpTargetName?: string;
  pvpYourPower?: number;
  pvpTargetPower?: number;
  pvpChance?: number;
  pvpWin?: boolean;
  pvpLoot?: number;
  shopItems?: Array<{ id: string; label: string; price: number; owned?: boolean; badge?: string }>;
  lbRows?: Array<{ rank: number; name: string; worth: number; lv: number; boss: number; isSelf?: boolean }>;
  cardTiers?: Array<{ name: string; count: number; total: number; color: string }>;
  cardBest?: Array<{ name: string; tier: string; qty: number }>;
  lotteryPot?: number;
  lotteryPlayers?: number;
  lotteryJoined?: boolean;
  bankInterest?: number;
  bankTotal?: number;
  bankLocked?: boolean;
  statusLines?: string[];
}

function esc(str: string | number | undefined | null): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function stripEmoji(str: string): string {
  return str
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function fmt(n: number): string {
  return Math.max(0, Math.floor(Number(n) || 0)).toLocaleString('en-US');
}

function clampPct(cur: number, max: number): number {
  if (!(max > 0)) return 0;
  return Math.max(0, Math.min(1, cur / max));
}

function draw3DBox(
  x: number,
  y: number,
  w: number,
  h: number,
  accent = '#38bdf8',
  fill = '#111b2e',
  depth = 10
): string {
  return `
    <rect x="${x + 4}" y="${y + depth + 4}" width="${w}" height="${h}" rx="16" fill="#030712" opacity="0.78"/>
    <rect x="${x}" y="${y + depth}" width="${w}" height="${h}" rx="16" fill="#091120" stroke="#1e293b" stroke-width="2"/>
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="16" fill="${fill}" stroke="${accent}" stroke-width="2.2"/>
    <line x1="${x + 16}" y1="${y + 2}" x2="${x + w - 16}" y2="${y + 2}" stroke="#ffffff" stroke-opacity="0.22" stroke-width="2" stroke-linecap="round"/>
  `;
}

function draw2DBox(
  x: number,
  y: number,
  w: number,
  h: number,
  accent = '#34d399',
  fill = '#141e26'
): string {
  return `
    <rect x="${x + 4}" y="${y + 4}" width="${w}" height="${h}" rx="4" fill="#05080b"/>
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="${fill}" stroke="${accent}" stroke-width="3"/>
    <rect x="${x + 5}" y="${y + 5}" width="${w - 10}" height="${h - 10}" rx="2" fill="none" stroke="${accent}" stroke-opacity="0.3" stroke-width="1"/>
  `;
}

function drawMeter(
  x: number,
  y: number,
  w: number,
  h: number,
  cur: number,
  max: number,
  fillColor: string,
  is2d: boolean,
  label?: string
): string {
  const pct = clampPct(cur, max);
  const fillW = Math.max(pct > 0 ? 8 : 0, Math.round(w * pct));
  const rx = is2d ? 3 : Math.floor(h / 2);
  return `
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="#070d18" stroke="#334155" stroke-width="1.5"/>
    ${fillW > 0 ? `<rect x="${x + 1.5}" y="${y + 1.5}" width="${Math.max(0, fillW - 3)}" height="${Math.max(2, h - 3)}" rx="${Math.max(1, rx - 1)}" fill="${fillColor}"/>` : ''}
    ${!is2d && fillW > 12 ? `<line x1="${x + 6}" y1="${y + 4}" x2="${x + fillW - 6}" y2="${y + 4}" stroke="#ffffff" stroke-opacity="0.35" stroke-width="2" stroke-linecap="round"/>` : ''}
    ${label ? `<text x="${x + w / 2}" y="${y + Math.floor(h * 0.72)}" text-anchor="middle" font-family="monospace" font-size="${Math.max(10, Math.floor(h * 0.56))}" font-weight="800" fill="#f8fafc">${esc(label)}</text>` : ''}
  `;
}

function drawHeroFigure(cx: number, cy: number, scale: number, is2d: boolean, accent = '#38bdf8'): string {
  const s = scale;
  if (is2d) {
    // Crisp 2D Pixel-inspired Hero Knight sprite
    return `
      <g transform="translate(${cx}, ${cy}) scale(${s})">
        <rect x="-26" y="34" width="52" height="10" rx="3" fill="#04080e" opacity="0.65"/>
        <!-- Cape -->
        <rect x="-22" y="-12" width="44" height="38" rx="3" fill="#b91c1c"/>
        <!-- Armor Body -->
        <rect x="-18" y="-16" width="36" height="38" rx="4" fill="#38bdf8" stroke="#e0f2fe" stroke-width="2.5"/>
        <!-- Helmet / Head -->
        <rect x="-16" y="-44" width="32" height="28" rx="4" fill="#cbd5e1" stroke="#f8fafc" stroke-width="2.5"/>
        <rect x="-10" y="-34" width="20" height="8" rx="2" fill="#0f172a"/>
        <rect x="-7" y="-32" width="5" height="4" fill="#22d3ee"/>
        <rect x="2" y="-32" width="5" height="4" fill="#22d3ee"/>
        <!-- Sword -->
        <rect x="22" y="-38" width="8" height="44" rx="2" fill="#e2e8f0" stroke="#94a3b8" stroke-width="2"/>
        <rect x="17" y="4" width="18" height="6" rx="2" fill="#fbbf24"/>
        <!-- Shield -->
        <rect x="-32" y="-12" width="16" height="26" rx="3" fill="#1d4ed8" stroke="#93c5fd" stroke-width="2"/>
        <!-- Boots -->
        <rect x="-16" y="22" width="12" height="14" rx="2" fill="#334155"/>
        <rect x="4" y="22" width="12" height="14" rx="2" fill="#334155"/>
      </g>
    `;
  }
  // 3D Isometric Hero Warrior on Pedestal
  return `
    <g transform="translate(${cx}, ${cy}) scale(${s})">
      <ellipse cx="0" cy="48" rx="44" ry="15" fill="#030712" opacity="0.82"/>
      <ellipse cx="0" cy="42" rx="40" ry="13" fill="#1e293b" stroke="${accent}" stroke-width="2.5"/>
      <ellipse cx="0" cy="36" rx="34" ry="10" fill="#0f172a" stroke="#38bdf8" stroke-opacity="0.5" stroke-width="1.5"/>
      <!-- Aura Glow -->
      <circle cx="0" cy="-6" r="42" fill="${accent}" opacity="0.14"/>
      <!-- Cape -->
      <polygon points="-24,-10 24,-10 30,30 -30,30" fill="#991b1b" stroke="#f87171" stroke-width="1.5"/>
      <!-- Legs -->
      <rect x="-14" y="18" width="11" height="18" rx="4" fill="#1e293b"/>
      <rect x="3" y="18" width="11" height="18" rx="4" fill="#1e293b"/>
      <!-- Torso Armor -->
      <polygon points="-20,-18 20,-18 16,20 -16,20" fill="#0284c7" stroke="#bae6fd" stroke-width="2"/>
      <polygon points="-10,-14 10,-14 7,12 -7,12" fill="#38bdf8" opacity="0.65"/>
      <!-- Helmet -->
      <circle cx="0" cy="-32" r="18" fill="#cbd5e1" stroke="#ffffff" stroke-width="2"/>
      <rect x="-11" y="-36" width="22" height="8" rx="4" fill="#0f172a"/>
      <circle cx="-5" cy="-32" r="2.6" fill="#22d3ee"/>
      <circle cx="5" cy="-32" r="2.6" fill="#22d3ee"/>
      <polygon points="0,-58 6,-44 -6,-44" fill="#fbbf24"/>
      <!-- 3D Sword -->
      <polygon points="24,-46 31,-46 33,8 22,8" fill="#f1f5f9" stroke="#38bdf8" stroke-width="1.5"/>
      <rect x="18" y="6" width="19" height="6" rx="3" fill="#fbbf24"/>
      <!-- 3D Shield -->
      <polygon points="-34,-14 -16,-14 -18,12 -25,20 -32,12" fill="#1e40af" stroke="#60a5fa" stroke-width="2"/>
    </g>
  `;
}

function drawBossFigure(
  cx: number,
  cy: number,
  scale: number,
  is2d: boolean,
  bossNum: number
): string {
  const s = scale;
  const palettes = [
    { body: '#dc2626', dark: '#7f1d1d', glow: '#f87171', eye: '#fde047' },
    { body: '#7c3aed', dark: '#4c1d95', glow: '#c084fc', eye: '#34d399' },
    { body: '#ea580c', dark: '#7c2d12', glow: '#fb923c', eye: '#fef08a' },
    { body: '#059669', dark: '#064e3b', glow: '#34d399', eye: '#f43f5e' },
    { body: '#db2777', dark: '#831843', glow: '#f472b6', eye: '#67e8f9' },
  ];
  const pal = palettes[(Math.max(1, bossNum) - 1) % palettes.length];
  if (is2d) {
    return `
      <g transform="translate(${cx}, ${cy}) scale(${s})">
        <rect x="-34" y="38" width="68" height="10" rx="3" fill="#04080e" opacity="0.65"/>
        <!-- Horns -->
        <polygon points="-30,-32 -16,-56 -8,-32" fill="#fde047"/>
        <polygon points="30,-32 16,-56 8,-32" fill="#fde047"/>
        <!-- Body -->
        <rect x="-30" y="-34" width="60" height="58" rx="6" fill="${pal.body}" stroke="${pal.glow}" stroke-width="3"/>
        <rect x="-20" y="-16" width="40" height="28" rx="4" fill="${pal.dark}"/>
        <!-- Glowing Eyes -->
        <rect x="-18" y="-26" width="12" height="8" rx="2" fill="${pal.eye}"/>
        <rect x="6" y="-26" width="12" height="8" rx="2" fill="${pal.eye}"/>
        <!-- Fangs -->
        <polygon points="-14,6 -8,18 -2,6" fill="#ffffff"/>
        <polygon points="2,6 8,18 14,6" fill="#ffffff"/>
      </g>
    `;
  }
  return `
    <g transform="translate(${cx}, ${cy}) scale(${s})">
      <ellipse cx="0" cy="52" rx="52" ry="17" fill="#030712" opacity="0.85"/>
      <ellipse cx="0" cy="45" rx="46" ry="14" fill="#1f1126" stroke="${pal.glow}" stroke-width="2.5"/>
      <circle cx="0" cy="-6" r="50" fill="${pal.body}" opacity="0.18"/>
      <!-- Wings / Aura Spikes -->
      <polygon points="-50,-16 -24,-28 -28,12" fill="${pal.dark}" stroke="${pal.glow}" stroke-width="1.5"/>
      <polygon points="50,-16 24,-28 28,12" fill="${pal.dark}" stroke="${pal.glow}" stroke-width="1.5"/>
      <!-- 3D Boss Body -->
      <polygon points="-32,-30 32,-30 26,32 -26,32" fill="${pal.body}" stroke="${pal.glow}" stroke-width="2.5"/>
      <polygon points="-20,-12 20,-12 16,24 -16,24" fill="${pal.dark}" opacity="0.8"/>
      <!-- Horns -->
      <polygon points="-26,-28 -38,-56 -10,-32" fill="#f59e0b" stroke="#fef08a" stroke-width="1.5"/>
      <polygon points="26,-28 38,-56 10,-32" fill="#f59e0b" stroke="#fef08a" stroke-width="1.5"/>
      <!-- Glowing Eyes -->
      <polygon points="-20,-22 -6,-16 -18,-10" fill="${pal.eye}"/>
      <polygon points="20,-22 6,-16 18,-10" fill="${pal.eye}"/>
      <!-- Crown Core -->
      <polygon points="0,-38 8,-26 0,-14 -8,-26" fill="#fef08a" opacity="0.9"/>
    </g>
  `;
}

function renderBackground(scene: RpgVisualScene): string {
  const is2d = scene.viewMode === '2d';
  if (is2d) {
    // Top-down 2D RPG Tilemap Grid
    const tiles: string[] = [];
    const tileSz = 48;
    for (let y = 0; y < 760; y += tileSz) {
      for (let x = 0; x < 720; x += tileSz) {
        const alt = ((x / tileSz) + (y / tileSz)) % 2 === 0;
        const fill =
          scene.kind === 'hunt'
            ? alt ? '#0e241b' : '#122c21'
            : scene.kind === 'gamble'
            ? alt ? '#1f102b' : '#261436'
            : alt ? '#101b24' : '#14222e';
        tiles.push(`<rect x="${x}" y="${y}" width="${tileSz}" height="${tileSz}" fill="${fill}" stroke="#1c2f3e" stroke-opacity="0.45" stroke-width="1"/>`);
      }
    }
    return `
      <rect width="720" height="760" fill="#0d1720"/>
      ${tiles.join('\n')}
    `;
  }

  // 3D Perspective Dungeon/Overworld Grid Floor
  const gridLines: string[] = [];
  for (let i = -3; i <= 15; i++) {
    const xTop = 60 + i * 48;
    const xBot = -30 + i * 64;
    gridLines.push(
      `<line x1="${xTop}" y1="0" x2="${xBot}" y2="760" stroke="#1e2d44" stroke-width="1.4" opacity="0.8"/>`
    );
  }
  for (let j = 0; j <= 15; j++) {
    const y = 32 + j * 50;
    gridLines.push(
      `<line x1="0" y1="${y}" x2="720" y2="${y - 16}" stroke="#1e2d44" stroke-width="1.4" opacity="0.8"/>`
    );
  }
  return `
    <rect width="720" height="760" fill="url(#rpgBg3d)"/>
    <ellipse cx="360" cy="360" rx="340" ry="260" fill="url(#rpgGlow)" opacity="0.28"/>
    ${gridLines.join('\n')}
  `;
}

function renderTopHud(scene: RpgVisualScene): string {
  const is2d = scene.viewMode === '2d';
  const modeBadge = is2d ? '2D RPG' : '3D RPG';
  const modeColor = is2d ? '#34d399' : '#38bdf8';
  const titleClean = stripEmoji(scene.title).slice(0, 22) || 'RPG WORLD';
  const frameFn = is2d ? draw2DBox : (x: number, y: number, w: number, h: number, a: string, f: string) => draw3DBox(x, y, w, h, a, f, 4);

  return `
    <g>
      ${frameFn(20, 16, 396, 46, modeColor, '#0b1424')}
      <rect x="30" y="25" width="76" height="28" rx="${is2d ? 3 : 8}" fill="${modeColor}" fill-opacity="0.2" stroke="${modeColor}" stroke-width="1.4"/>
      <text x="68" y="44" text-anchor="middle" font-family="sans-serif" font-size="13" font-weight="900" fill="${modeColor}">${modeBadge}</text>
      <text x="120" y="45" font-family="sans-serif" font-size="16" font-weight="800" fill="#f8fafc">${esc(titleClean)}</text>

      ${frameFn(426, 16, 122, 46, '#fbbf24', '#0b1424')}
      <text x="487" y="45" text-anchor="middle" font-family="monospace" font-size="15" font-weight="900" fill="#fde68a">LV ${scene.level}</text>

      ${frameFn(558, 16, 142, 46, '#10b981', '#0b1424')}
      <text x="629" y="45" text-anchor="middle" font-family="monospace" font-size="14" font-weight="900" fill="#6ee7b7">$${esc(fmt(scene.money))}</text>
    </g>
  `;
}

function renderBottomFooter(scene: RpgVisualScene): string {
  const is2d = scene.viewMode === '2d';
  const hint = scene.banner
    ? stripEmoji(scene.banner).slice(0, 62)
    : `.rpg hunt · .rpg fight · .rpg shop · .rpg ${is2d ? '3d' : '2d'} mode`;
  return `
    <g>
      ${is2d ? draw2DBox(20, 698, 680, 44, '#34d399', '#0c151c') : draw3DBox(20, 698, 680, 44, '#334155', '#0b1424', 5)}
      <text x="360" y="725" text-anchor="middle" font-family="sans-serif" font-size="14" font-weight="800" fill="#e2e8f0">${esc(hint)}</text>
    </g>
  `;
}

function renderProfileOrMenu(scene: RpgVisualScene): string {
  const is2d = scene.viewMode === '2d';
  const box = is2d ? draw2DBox : draw3DBox;
  const bossTitle = stripEmoji(scene.bossName).slice(0, 20) || `Boss #${scene.bossNum}`;
  const petClean = scene.petName ? stripEmoji(scene.petName) : 'None';

  return `
    <g>
      <!-- Left Hero Stage -->
      ${box(24, 84, 326, 404, '#38bdf8', '#0e192d')}
      <text x="187" y="118" text-anchor="middle" font-family="sans-serif" font-size="14" font-weight="900" fill="#38bdf8">ADVENTURER</text>
      <text x="187" y="148" text-anchor="middle" font-family="sans-serif" font-size="24" font-weight="900" fill="#ffffff">${esc(stripEmoji(scene.playerName).slice(0, 16) || 'Hero')}</text>
      ${drawHeroFigure(187, 258, 1.35, is2d, '#38bdf8')}
      <text x="48" y="362" font-family="sans-serif" font-size="13" font-weight="800" fill="#fda4af">HP ${fmt(scene.hp)} / ${fmt(scene.maxHp)}</text>
      ${drawMeter(48, 372, 278, 22, scene.hp, scene.maxHp, '#ef4444', is2d)}
      <text x="48" y="420" font-family="sans-serif" font-size="13" font-weight="800" fill="#93c5fd">XP ${fmt(scene.xp)} / ${fmt(scene.nextXp)}</text>
      ${drawMeter(48, 430, 278, 22, scene.xp, Math.max(1, scene.nextXp), '#38bdf8', is2d)}

      <!-- Right Combat & Boss Portal -->
      ${box(370, 84, 326, 220, '#f43f5e', '#171225')}
      <text x="533" y="116" text-anchor="middle" font-family="sans-serif" font-size="13" font-weight="900" fill="#fb7185">CURRENT BOSS #${scene.bossNum}</text>
      <text x="533" y="142" text-anchor="middle" font-family="sans-serif" font-size="20" font-weight="900" fill="#ffffff">${esc(bossTitle)}</text>
      ${drawBossFigure(533, 214, 0.72, is2d, scene.bossNum)}
      ${drawMeter(394, 270, 278, 20, scene.bossHp, scene.bossMaxHp, '#f43f5e', is2d, `BOSS HP ${fmt(scene.bossHp)}/${fmt(scene.bossMaxHp)}`)}

      <!-- Right Stats Matrix -->
      ${box(370, 322, 326, 166, '#fbbf24', '#111a2c')}
      <text x="394" y="356" font-family="monospace" font-size="16" font-weight="900" fill="#fde68a">ATK  ${fmt(scene.atk)}</text>
      <text x="542" y="356" font-family="monospace" font-size="16" font-weight="900" fill="#93c5fd">DEF  ${fmt(scene.def)}</text>
      <text x="394" y="388" font-family="monospace" font-size="16" font-weight="900" fill="#fca5a5">HIT  ${fmt(scene.hit)}</text>
      <text x="542" y="388" font-family="monospace" font-size="16" font-weight="900" fill="#6ee7b7">BANK $${fmt(scene.bank)}</text>
      <line x1="394" y1="406" x2="672" y2="406" stroke="#334155" stroke-width="1.5"/>
      <text x="394" y="434" font-family="sans-serif" font-size="14" font-weight="700" fill="#e2e8f0">Pet: ${esc(petClean)}</text>
      <text x="394" y="462" font-family="sans-serif" font-size="14" font-weight="700" fill="#cbd5e1">Gear: ${scene.weaponsOwned ?? 0}/${scene.weaponsTotal ?? 0}  ·  Cards: ${scene.cardsUnique ?? 0}/${scene.cardsTotal ?? 0}</text>

      <!-- Quick Action Bar -->
      ${box(24, 508, 672, 168, is2d ? '#34d399' : '#6366f1', '#0c1526')}
      <text x="360" y="538" text-anchor="middle" font-family="sans-serif" font-size="15" font-weight="900" fill="#a5b4fc">QUICK ACTIONS  (TYPE .rpg &lt;cmd&gt; OR NUMBER)</text>
      ${[
        ['1 HUNT', '#10b981', 42, 558],
        ['2 FIGHT', '#ef4444', 206, 558],
        ['3 HEAL', '#ec4899', 370, 558],
        ['4 SHOP', '#f59e0b', 534, 558],
        ['5 UPGRADE', '#38bdf8', 42, 616],
        ['6 GAMBLE', '#a855f7', 206, 616],
        ['7 QUESTS', '#14b8a6', 370, 616],
        [is2d ? 'SWITCH 3D' : 'SWITCH 2D', '#22d3ee', 534, 616],
      ]
        .map(
          ([lbl, clr, bx, by]) => `
        <rect x="${bx}" y="${by}" width="144" height="44" rx="${is2d ? 4 : 10}" fill="#0f172a" stroke="${clr}" stroke-width="2"/>
        <text x="${Number(bx) + 72}" y="${Number(by) + 27}" text-anchor="middle" font-family="sans-serif" font-size="13" font-weight="900" fill="#f8fafc">${lbl}</text>
      `
        )
        .join('\n')}
    </g>
  `;
}

function renderFightScene(scene: RpgVisualScene): string {
  const is2d = scene.viewMode === '2d';
  const box = is2d ? draw2DBox : draw3DBox;
  const bossTitle = stripEmoji(scene.bossName).slice(0, 22) || `Boss #${scene.bossNum}`;
  const isVictory = scene.fightOutcome === 'victory';
  const isDefeat = scene.fightOutcome === 'defeat' || scene.fightOutcome === 'dead';
  const centerColor = isVictory ? '#10b981' : isDefeat ? '#ef4444' : '#f59e0b';
  const centerText = isVictory
    ? 'BOSS DEFEATED!'
    : isDefeat
    ? 'YOU FELL!'
    : scene.kind === 'story'
    ? 'STORY SCOUT'
    : `HIT -${fmt((scene.fightPlayerDmg || 0) + (scene.fightPetDmg || 0))}!`;

  return `
    <g>
      <!-- Arena Banner -->
      ${box(24, 82, 672, 62, centerColor, '#131629')}
      <text x="360" y="121" text-anchor="middle" font-family="sans-serif" font-size="24" font-weight="900" fill="${centerColor}">${esc(centerText)}</text>

      <!-- Hero Platform (Left) -->
      ${box(24, 162, 314, 344, '#38bdf8', '#0d1a2f')}
      <text x="181" y="196" text-anchor="middle" font-family="sans-serif" font-size="18" font-weight="900" fill="#ffffff">${esc(stripEmoji(scene.playerName).slice(0, 15) || 'HERO')}</text>
      <text x="181" y="218" text-anchor="middle" font-family="monospace" font-size="13" font-weight="800" fill="#38bdf8">ATK ${fmt(scene.atk)} · DEF ${fmt(scene.def)}</text>
      ${drawHeroFigure(181, 318, 1.35, is2d, '#38bdf8')}
      ${drawMeter(44, 446, 274, 24, scene.hp, scene.maxHp, '#22c55e', is2d, `HP ${fmt(scene.hp)} / ${fmt(scene.maxHp)}`)}
      ${scene.fightBossDmg ? `<text x="181" y="492" text-anchor="middle" font-family="sans-serif" font-size="15" font-weight="900" fill="#fb7185">TOOK -${fmt(scene.fightBossDmg)} DMG${scene.fightGuarded ? ' (GUARDED)' : ''}</text>` : ''}

      <!-- Boss Platform (Right) -->
      ${box(382, 162, 314, 344, '#f43f5e', '#1e1022')}
      <text x="539" y="196" text-anchor="middle" font-family="sans-serif" font-size="18" font-weight="900" fill="#ffffff">${esc(bossTitle)}</text>
      <text x="539" y="218" text-anchor="middle" font-family="monospace" font-size="13" font-weight="800" fill="#fda4af">BOSS #${scene.bossNum}${scene.bossDmg ? ` · DMG ${fmt(scene.bossDmg)}` : ''}</text>
      ${drawBossFigure(539, 322, 1.25, is2d, scene.bossNum)}
      ${drawMeter(402, 446, 274, 24, scene.bossHp, scene.bossMaxHp, '#ef4444', is2d, `HP ${fmt(scene.bossHp)} / ${fmt(scene.bossMaxHp)}`)}
      ${(scene.fightPlayerDmg || 0) > 0 ? `<text x="539" y="492" text-anchor="middle" font-family="sans-serif" font-size="15" font-weight="900" fill="#fde047">YOUR HIT: -${fmt(scene.fightPlayerDmg || 0)}${scene.fightPetDmg ? ` (+${fmt(scene.fightPetDmg)} PET${scene.fightPetCrit ? ' CRIT!' : ''})` : ''}</text>` : ''}

      <!-- VS Badge -->
      <circle cx="360" cy="316" r="28" fill="#0f172a" stroke="#fbbf24" stroke-width="3"/>
      <text x="360" y="324" text-anchor="middle" font-family="sans-serif" font-size="20" font-weight="900" fill="#fde68a">VS</text>

      <!-- Combat Log / Loot Card -->
      ${box(24, 526, 672, 152, centerColor, '#0d1525')}
      ${
        scene.cardDropName
          ? `
        <text x="360" y="564" text-anchor="middle" font-family="sans-serif" font-size="18" font-weight="900" fill="#fde047">ANIME CARD DROPPED!</text>
        <text x="360" y="600" text-anchor="middle" font-family="sans-serif" font-size="22" font-weight="900" fill="#ffffff">${esc(stripEmoji(scene.cardDropName))} [${esc(scene.cardDropTier || 'RARE')}]</text>
        <text x="360" y="642" text-anchor="middle" font-family="sans-serif" font-size="15" font-weight="700" fill="#6ee7b7">Next Boss #${scene.bossNum} Ready — Type .rpg fight or .rpg collection</text>
      `
          : `
        <text x="360" y="574" text-anchor="middle" font-family="sans-serif" font-size="18" font-weight="900" fill="#f8fafc">${esc(stripEmoji(scene.subtitle || 'Battle Ready!'))}</text>
        <text x="360" y="614" text-anchor="middle" font-family="sans-serif" font-size="15" font-weight="700" fill="#cbd5e1">Pet Companion: ${esc(scene.petName ? stripEmoji(scene.petName) : 'None')}  ·  Hit Power: ${fmt(scene.hit)}</text>
        <text x="360" y="648" text-anchor="middle" font-family="sans-serif" font-size="14" font-weight="700" fill="#94a3b8">Use .rpg heal if HP is low · .rpg ${is2d ? '3d' : '2d'} to toggle graphics</text>
      `
      }
    </g>
  `;
}

function renderHuntScene(scene: RpgVisualScene): string {
  const is2d = scene.viewMode === '2d';
  const box = is2d ? draw2DBox : draw3DBox;
  const prey = stripEmoji(scene.huntPrey || 'Wild Beast');
  const isGold = Boolean(scene.goldenEvent);

  return `
    <g>
      ${box(24, 84, 672, 392, isGold ? '#fbbf24' : '#10b981', isGold ? '#231b09' : '#0b2219')}
      <text x="360" y="124" text-anchor="middle" font-family="sans-serif" font-size="22" font-weight="900" fill="${isGold ? '#fde047' : '#6ee7b7'}">${isGold ? 'GOLDEN ANIMAL EVENT!' : 'WILDERNESS HUNT'}</text>
      ${drawHeroFigure(210, 270, 1.35, is2d, '#10b981')}
      <!-- Prey / Target Pedestal -->
      <ellipse cx="500" cy="322" rx="64" ry="18" fill="#030712" opacity="0.75"/>
      <circle cx="500" cy="252" r="56" fill="${isGold ? '#78350f' : '#14532d'}" stroke="${isGold ? '#fde047' : '#34d399'}" stroke-width="3.5"/>
      <text x="500" y="250" text-anchor="middle" font-family="sans-serif" font-size="18" font-weight="900" fill="#ffffff">${esc(prey.slice(0, 16).toUpperCase())}</text>
      <text x="500" y="278" text-anchor="middle" font-family="monospace" font-size="16" font-weight="900" fill="#fde68a">+$${fmt(scene.huntGain || 0)}</text>
      <text x="360" y="420" text-anchor="middle" font-family="sans-serif" font-size="24" font-weight="900" fill="#ffffff">CAPTURED ${esc(prey.toUpperCase())}!  +$${fmt(scene.huntGain || 0)}  ·  +${fmt(scene.huntXp || 0)} XP</text>
      ${isGold ? `<text x="360" y="454" text-anchor="middle" font-family="sans-serif" font-size="17" font-weight="900" fill="#fde047">TYPE .rpg hit WITHIN 30 SECONDS FOR +$500!</text>` : ''}

      ${box(24, 494, 672, 184, '#38bdf8', '#0d1627')}
      <text x="54" y="534" font-family="sans-serif" font-size="16" font-weight="900" fill="#93c5fd">DAILY HUNT PROGRESS: ${scene.huntCount ?? 0} / ${scene.huntLimit ?? 150}</text>
      ${drawMeter(54, 550, 612, 26, scene.huntCount ?? 0, scene.huntLimit ?? 150, '#10b981', is2d)}
      <text x="54" y="612" font-family="sans-serif" font-size="15" font-weight="800" fill="#e2e8f0">Active Pet: ${esc(scene.petName ? stripEmoji(scene.petName) : 'None')}</text>
      <text x="54" y="644" font-family="sans-serif" font-size="14" font-weight="700" fill="#94a3b8">HP: ${fmt(scene.hp)}/${fmt(scene.maxHp)}  ·  Wallet: $${fmt(scene.money)}</text>
    </g>
  `;
}

function renderGambleScene(scene: RpgVisualScene): string {
  const is2d = scene.viewMode === '2d';
  const box = is2d ? draw2DBox : draw3DBox;
  const win = Boolean(scene.gambleWin);
  const accent = win ? '#10b981' : '#f43f5e';
  const rate = scene.gambleRate ?? 50;
  const rollNum = Math.min(100, Math.max(0, Number(scene.gambleRoll || 50)));

  return `
    <g>
      ${box(24, 88, 672, 340, '#a855f7', '#170d29')}
      <text x="360" y="132" text-anchor="middle" font-family="sans-serif" font-size="24" font-weight="900" fill="#e9d5ff">NEON RPG CASINO</text>
      <text x="360" y="168" text-anchor="middle" font-family="monospace" font-size="18" font-weight="800" fill="#cbd5e1">BET: $${fmt(scene.gambleBet || 0)}   ·   WIN CHANCE: ${rate}%</text>

      <!-- Win Zone Meter -->
      <rect x="64" y="216" width="592" height="54" rx="${is2d ? 4 : 14}" fill="#2b0d18" stroke="#475569" stroke-width="2"/>
      <rect x="66" y="218" width="${Math.round(588 * (rate / 100))}" height="50" rx="${is2d ? 3 : 12}" fill="#065f46" stroke="#34d399" stroke-width="1.5"/>
      <!-- Roll Needle -->
      <rect x="${64 + Math.round(588 * (rollNum / 100)) - 4}" y="204" width="8" height="78" rx="4" fill="#fde047"/>
      <text x="360" y="318" text-anchor="middle" font-family="monospace" font-size="26" font-weight="900" fill="#ffffff">ROLL: ${esc(scene.gambleRoll || '0')}  (TARGET &lt;= ${rate}%)</text>
      <text x="360" y="378" text-anchor="middle" font-family="sans-serif" font-size="32" font-weight="900" fill="${accent}">${win ? `JACKPOT +$${fmt(scene.gamblePrize || 0)}!` : `LOST -$${fmt(scene.gambleBet || 0)}`}</text>

      ${box(24, 452, 672, 224, accent, '#0d1524')}
      <text x="360" y="516" text-anchor="middle" font-family="monospace" font-size="24" font-weight="900" fill="#fde68a">WALLET: $${fmt(scene.money)}</text>
      <text x="360" y="566" text-anchor="middle" font-family="sans-serif" font-size="16" font-weight="700" fill="#94a3b8">Protect winnings inside .rpg bank deposit &lt;amt&gt;</text>
      <text x="360" y="610" text-anchor="middle" font-family="sans-serif" font-size="15" font-weight="700" fill="#cbd5e1">Level ${scene.level} · HP ${fmt(scene.hp)}/${fmt(scene.maxHp)}</text>
    </g>
  `;
}

function renderPvpScene(scene: RpgVisualScene): string {
  const is2d = scene.viewMode === '2d';
  const box = is2d ? draw2DBox : draw3DBox;
  const win = Boolean(scene.pvpWin);
  const accent = win ? '#10b981' : '#f43f5e';
  return `
    <g>
      ${box(24, 86, 672, 360, accent, '#161124')}
      <text x="360" y="130" text-anchor="middle" font-family="sans-serif" font-size="24" font-weight="900" fill="${accent}">${win ? 'PVP VICTORY!' : 'PVP DEFEAT!'}</text>
      ${drawHeroFigure(180, 260, 1.25, is2d, '#38bdf8')}
      ${drawHeroFigure(540, 260, 1.25, is2d, '#f43f5e')}
      <text x="180" y="346" text-anchor="middle" font-family="sans-serif" font-size="17" font-weight="900" fill="#ffffff">${esc(stripEmoji(scene.playerName).slice(0, 14))}</text>
      <text x="180" y="374" text-anchor="middle" font-family="monospace" font-size="15" font-weight="800" fill="#38bdf8">PWR ${fmt(scene.pvpYourPower || 0)}</text>
      <text x="540" y="346" text-anchor="middle" font-family="sans-serif" font-size="17" font-weight="900" fill="#ffffff">${esc(stripEmoji(scene.pvpTargetName || 'RIVAL').slice(0, 14))}</text>
      <text x="540" y="374" text-anchor="middle" font-family="monospace" font-size="15" font-weight="800" fill="#fb7185">PWR ${fmt(scene.pvpTargetPower || 0)}</text>
      <circle cx="360" cy="252" r="28" fill="#0f172a" stroke="#fbbf24" stroke-width="3"/>
      <text x="360" y="260" text-anchor="middle" font-family="sans-serif" font-size="18" font-weight="900" fill="#fde68a">VS</text>
      <text x="360" y="420" text-anchor="middle" font-family="monospace" font-size="18" font-weight="900" fill="#fde047">WIN CHANCE: ${scene.pvpChance ?? 50}%  ·  LOOT: ${win ? '+' : '-'}$${fmt(scene.pvpLoot || 0)}</text>

      ${box(24, 466, 672, 210, '#fbbf24', '#0e1626')}
      <text x="360" y="534" text-anchor="middle" font-family="monospace" font-size="24" font-weight="900" fill="#ffffff">WALLET: $${fmt(scene.money)}</text>
      <text x="360" y="582" text-anchor="middle" font-family="sans-serif" font-size="16" font-weight="700" fill="#cbd5e1">Robbed victims get a 1-5h PvP Shield and can post a .rpg bounty!</text>
      <text x="360" y="624" text-anchor="middle" font-family="sans-serif" font-size="15" font-weight="700" fill="#94a3b8">Boost power via .rpg upgrade and .rpg shop weapons</text>
    </g>
  `;
}

function renderListOrShopScene(scene: RpgVisualScene): string {
  const is2d = scene.viewMode === '2d';
  const box = is2d ? draw2DBox : draw3DBox;

  if (scene.kind === 'lb' && scene.lbRows) {
    const rows = scene.lbRows.slice(0, 8);
    return `
      <g>
        ${box(24, 84, 672, 594, '#fbbf24', '#0d1525')}
        <text x="360" y="124" text-anchor="middle" font-family="sans-serif" font-size="22" font-weight="900" fill="#fde68a">RPG WORLD LEADERBOARD</text>
        ${rows
          .map((r, i) => {
            const ry = 152 + i * 62;
            const medalClr = i === 0 ? '#fbbf24' : i === 1 ? '#cbd5e1' : i === 2 ? '#fb923c' : r.isSelf ? '#38bdf8' : '#334155';
            return `
              <rect x="46" y="${ry}" width="628" height="50" rx="${is2d ? 4 : 12}" fill="${r.isSelf ? '#13283f' : '#111b2e'}" stroke="${medalClr}" stroke-width="${i < 3 || r.isSelf ? 2.2 : 1.2}"/>
              <text x="74" y="${ry + 31}" font-family="monospace" font-size="18" font-weight="900" fill="${medalClr}">#${r.rank}</text>
              <text x="128" y="${ry + 31}" font-family="sans-serif" font-size="17" font-weight="800" fill="#ffffff">${esc(stripEmoji(r.name).slice(0, 18))}</text>
              <text x="370" y="${ry + 31}" font-family="monospace" font-size="14" font-weight="700" fill="#94a3b8">LV ${r.lv} · BOSS ${r.boss}</text>
              <text x="652" y="${ry + 31}" text-anchor="end" font-family="monospace" font-size="17" font-weight="900" fill="#6ee7b7">$${fmt(r.worth)}</text>
            `;
          })
          .join('\n')}
      </g>
    `;
  }

  if ((scene.kind === 'shop' || scene.kind === 'deals') && scene.shopItems) {
    const items = scene.shopItems.slice(0, 8);
    return `
      <g>
        ${box(24, 84, 672, 594, '#f59e0b', '#0d1525')}
        <text x="360" y="124" text-anchor="middle" font-family="sans-serif" font-size="22" font-weight="900" fill="#fde68a">${esc(stripEmoji(scene.title).toUpperCase())}</text>
        ${items
          .map((it, i) => {
            const col = i % 2;
            const row = Math.floor(i / 2);
            const x = 48 + col * 318;
            const y = 152 + row * 124;
            return `
              ${box(x, y, 304, 106, it.owned ? '#10b981' : '#38bdf8', '#111d30')}
              <text x="${x + 18}" y="${y + 34}" font-family="sans-serif" font-size="17" font-weight="900" fill="#ffffff">${esc(stripEmoji(it.label).slice(0, 22))}</text>
              <text x="${x + 18}" y="${y + 62}" font-family="monospace" font-size="14" font-weight="800" fill="#93c5fd">ID: ${esc(it.id)}</text>
              <text x="${x + 18}" y="${y + 88}" font-family="monospace" font-size="16" font-weight="900" fill="${it.owned ? '#6ee7b7' : '#fde047'}">${it.owned ? 'OWNED' : `$${fmt(it.price)}`}</text>
              ${it.badge ? `<text x="${x + 286}" y="${y + 88}" text-anchor="end" font-family="sans-serif" font-size="12" font-weight="800" fill="#cbd5e1">${esc(stripEmoji(it.badge).slice(0, 14))}</text>` : ''}
            `;
          })
          .join('\n')}
      </g>
    `;
  }

  if (scene.kind === 'collection' && scene.cardTiers) {
    return `
      <g>
        ${box(24, 84, 672, 594, '#c084fc', '#130e24')}
        <text x="360" y="124" text-anchor="middle" font-family="sans-serif" font-size="22" font-weight="900" fill="#e9d5ff">ANIME CARD BINDER (${scene.cardsUnique ?? 0}/${scene.cardsTotal ?? 0})</text>
        ${scene.cardTiers
          .slice(0, 7)
          .map((t, i) => {
            const ry = 152 + i * 48;
            return `
              <text x="54" y="${ry + 24}" font-family="sans-serif" font-size="15" font-weight="900" fill="${t.color}">${esc(t.name.toUpperCase())}</text>
              ${drawMeter(200, ry + 6, 360, 22, t.count, t.total, t.color, is2d)}
              <text x="656" y="${ry + 24}" text-anchor="end" font-family="monospace" font-size="15" font-weight="900" fill="#ffffff">${t.count}/${t.total}</text>
            `;
          })
          .join('\n')}
        <line x1="54" y1="504" x2="666" y2="504" stroke="#334155" stroke-width="1.5"/>
        <text x="54" y="536" font-family="sans-serif" font-size="15" font-weight="900" fill="#fde047">TOP PULLS:</text>
        ${(scene.cardBest || []).slice(0, 4).map((c, i) => `<text x="54" y="${568 + i * 26}" font-family="sans-serif" font-size="15" font-weight="700" fill="#e2e8f0">• ${esc(c.name)} [${esc(c.tier)}]${c.qty > 1 ? ` x${c.qty}` : ''}</text>`).join('\n')}
      </g>
    `;
  }

  // Generic Status / Bank / Lottery / Quests / Achievements / Heal / Upgrade
  const lines = (scene.statusLines || []).slice(0, 8);
  const accent = scene.accent || '#38bdf8';
  return `
    <g>
      ${box(24, 86, 672, 232, accent, '#0e192b')}
      ${drawHeroFigure(150, 206, 1.15, is2d, accent)}
      <text x="276" y="148" font-family="sans-serif" font-size="24" font-weight="900" fill="#ffffff">${esc(stripEmoji(scene.title).slice(0, 26))}</text>
      <text x="276" y="182" font-family="sans-serif" font-size="16" font-weight="700" fill="#93c5fd">${esc(stripEmoji(scene.subtitle || `${scene.playerName} · Boss #${scene.bossNum}`).slice(0, 42))}</text>
      ${drawMeter(276, 212, 384, 24, scene.hp, scene.maxHp, '#ef4444', is2d, `HP ${fmt(scene.hp)}/${fmt(scene.maxHp)}`)}
      <text x="276" y="274" font-family="monospace" font-size="15" font-weight="900" fill="#fde68a">ATK ${fmt(scene.atk)} · DEF ${fmt(scene.def)} · BANK $${fmt(scene.bank)}</text>

      ${box(24, 340, 672, 336, '#334155', '#0b1424')}
      ${lines
        .map((ln, idx) => {
          const clean = stripEmoji(ln).slice(0, 56);
          return `<text x="56" y="${392 + idx * 34}" font-family="sans-serif" font-size="17" font-weight="700" fill="${idx === 0 ? '#6ee7b7' : '#e2e8f0'}">${esc(clean)}</text>`;
        })
        .join('\n')}
    </g>
  `;
}

export function renderRpgScenePng(scene: RpgVisualScene): Buffer | null {
  try {
    let body = '';
    if (scene.kind === 'menu' || scene.kind === 'profile') {
      body = renderProfileOrMenu(scene);
    } else if (scene.kind === 'fight' || scene.kind === 'story') {
      body = renderFightScene(scene);
    } else if (scene.kind === 'hunt') {
      body = renderHuntScene(scene);
    } else if (scene.kind === 'gamble') {
      body = renderGambleScene(scene);
    } else if (scene.kind === 'attack') {
      body = renderPvpScene(scene);
    } else if (
      scene.kind === 'lb' ||
      scene.kind === 'shop' ||
      scene.kind === 'deals' ||
      scene.kind === 'collection'
    ) {
      body = renderListOrShopScene(scene);
    } else {
      body = renderListOrShopScene(scene);
    }

    const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="720" height="760" viewBox="0 0 720 760">
  <defs>
    <linearGradient id="rpgBg3d" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#070d1a"/>
      <stop offset="55%" stop-color="#0f172a"/>
      <stop offset="100%" stop-color="#060b14"/>
    </linearGradient>
    <radialGradient id="rpgGlow" cx="50%" cy="45%" r="55%">
      <stop offset="0%" stop-color="${scene.accent || '#38bdf8'}"/>
      <stop offset="100%" stop-color="#070d1a" stop-opacity="0"/>
    </radialGradient>
  </defs>
  ${renderBackground(scene)}
  ${renderTopHud(scene)}
  ${body}
  ${renderBottomFooter(scene)}
</svg>`;

    const resvg = new Resvg(svg, { fitTo: { mode: 'width', value: 720 } });
    return resvg.render().asPng();
  } catch {
    return null;
  }
}
