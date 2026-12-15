import React, { useEffect, useRef, useState, useCallback } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { GameDefinition } from '../../shared/gamesCatalog';
import { playTone } from './soundFx';

interface ThreeGameArenaProps {
  game: GameDefinition;
  onScore: (score: number) => void;
}

interface CellDescriptor {
  id: string;
  label: string;
  sublabel?: string;
  color: number;
  emissive?: number;
  height?: number;
  x: number;
  z: number;
  w: number;
  d: number;
  flip?: number;
  shape?: 'box' | 'pad' | 'orb' | 'mine' | 'xPiece' | 'oPiece' | 'rock' | 'paper' | 'scissors' | 'snakeHead' | 'snakeBody' | 'apple';
  onActivate?: () => void;
}

const _pointer = new THREE.Vector2();
const _raycaster = new THREE.Raycaster();

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function makeLabelTexture(text: string, bgHex: string, fgHex: string, maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, 236, 236);

  ctx.fillStyle = fgHex;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const fontSize = text.length > 8 ? 30 : text.length > 4 ? 44 : text.length > 2 ? 64 : 88;
  ctx.font = `700 ${fontSize}px system-ui, -apple-system, sans-serif`;

  const lines = text.length > 10 ? [text.slice(0, 10), text.slice(10, 20)] : [text];
  if (lines.length === 1) {
    ctx.fillText(lines[0], 128, 130);
  } else {
    ctx.fillText(lines[0], 128, 106);
    ctx.fillText(lines[1], 128, 154);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

function buildCompositePiece(
  desc: CellDescriptor,
  maxAniso: number
): THREE.Group {
  const group = new THREE.Group();
  const matMain = new THREE.MeshStandardMaterial({
    color: desc.color,
    roughness: 0.35,
    metalness: 0.35,
    emissive: desc.emissive ?? 0x000000,
    emissiveIntensity: desc.emissive ? 0.35 : 0,
  });

  if (desc.shape === 'xPiece') {
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(desc.w * 0.42, desc.w * 0.46, 0.14, 24),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.7, metalness: 0.2 })
    );
    base.position.y = 0.07;
    const armGeo = new THREE.BoxGeometry(desc.w * 0.78, 0.22, 0.18);
    const armMat = new THREE.MeshStandardMaterial({ color: 0x10b981, roughness: 0.22, metalness: 0.65, emissive: 0x059669, emissiveIntensity: 0.3 });
    const a1 = new THREE.Mesh(armGeo, armMat);
    a1.position.y = 0.26;
    a1.rotation.y = Math.PI / 4;
    const a2 = new THREE.Mesh(armGeo, armMat);
    a2.position.y = 0.26;
    a2.rotation.y = -Math.PI / 4;
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), new THREE.MeshStandardMaterial({ color: 0x6ee7b7, roughness: 0.2, metalness: 0.8 }));
    cap.position.y = 0.36;
    group.add(base, a1, a2, cap);
  } else if (desc.shape === 'oPiece') {
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(desc.w * 0.42, desc.w * 0.46, 0.14, 24),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.7, metalness: 0.2 })
    );
    base.position.y = 0.07;
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(desc.w * 0.28, 0.1, 16, 32),
      new THREE.MeshStandardMaterial({ color: 0x06b6d4, roughness: 0.2, metalness: 0.7, emissive: 0x0891b2, emissiveIntensity: 0.3 })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.26;
    const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), new THREE.MeshStandardMaterial({ color: 0xa5f3fc, roughness: 0.15, metalness: 0.85 }));
    orb.position.y = 0.3;
    group.add(base, ring, orb);
  } else if (desc.shape === 'snakeHead') {
    const hull = new THREE.Mesh(new THREE.BoxGeometry(desc.w * 0.86, 0.44, desc.d * 0.86), matMain);
    hull.position.y = 0.24;
    const crest = new THREE.Mesh(new THREE.BoxGeometry(desc.w * 0.45, 0.18, desc.d * 0.55), new THREE.MeshStandardMaterial({ color: 0x34d399, roughness: 0.25, metalness: 0.6 }));
    crest.position.y = 0.5;
    const eyeMat = new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xfacc15, emissiveIntensity: 0.8, roughness: 0.2 });
    const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.08, 12, 10), eyeMat);
    eyeL.position.set(-desc.w * 0.22, 0.36, desc.d * 0.36);
    const eyeR = eyeL.clone();
    eyeR.position.x = desc.w * 0.22;
    group.add(hull, crest, eyeL, eyeR);
  } else if (desc.shape === 'apple') {
    const body = new THREE.Mesh(new THREE.IcosahedronGeometry(desc.w * 0.38, 1), matMain);
    body.position.y = 0.34;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.18, 8), new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.8 }));
    stem.position.y = 0.62;
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, 0.09), new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.4 }));
    leaf.position.set(0.1, 0.66, 0);
    leaf.rotation.z = 0.35;
    group.add(body, stem, leaf);
  } else if (desc.shape === 'mine') {
    const core = new THREE.Mesh(new THREE.SphereGeometry(desc.w * 0.3, 18, 14), new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.3, metalness: 0.75, emissive: 0x991b1b, emissiveIntensity: 0.4 }));
    core.position.y = 0.32;
    const spGeo = new THREE.ConeGeometry(0.07, 0.24, 8);
    const spMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.25, metalness: 0.85 });
    const dirs: Array<[number, number, number]> = [[0, 1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]];
    group.add(core);
    for (const [dx, dy, dz] of dirs) {
      const spike = new THREE.Mesh(spGeo, spMat);
      spike.position.set(dx * 0.26, 0.32 + dy * 0.26, dz * 0.26);
      spike.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx, dy, dz));
      group.add(spike);
    }
  } else if (desc.shape === 'rock') {
    const p1 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.55, 0), matMain);
    p1.position.y = 0.55;
    const p2 = new THREE.Mesh(new THREE.IcosahedronGeometry(0.32, 0), new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.7, metalness: 0.2 }));
    p2.position.set(0.32, 0.32, 0.15);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.72, 0.14, 24), new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.5 }));
    base.position.y = 0.07;
    group.add(base, p1, p2);
  } else if (desc.shape === 'paper') {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.72, 0.14, 24), new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.5 }));
    base.position.y = 0.07;
    const sheet = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.9, 0.08), matMain);
    sheet.position.y = 0.62;
    sheet.rotation.x = -0.18;
    const seal = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.1, 16), new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.3, metalness: 0.7 }));
    seal.rotation.x = Math.PI / 2;
    seal.position.set(0, 0.48, 0.08);
    group.add(base, sheet, seal);
  } else if (desc.shape === 'scissors') {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.72, 0.14, 24), new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.5 }));
    base.position.y = 0.07;
    const bMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.18, metalness: 0.9 });
    const b1 = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.95, 0.06), bMat);
    b1.position.y = 0.64;
    b1.rotation.z = 0.38;
    const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.95, 0.06), bMat);
    b2.position.y = 0.64;
    b2.rotation.z = -0.38;
    const pivot = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.14, 16), new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.3, metalness: 0.6 }));
    pivot.rotation.x = Math.PI / 2;
    pivot.position.y = 0.52;
    group.add(base, b1, b2, pivot);
  } else if (desc.shape === 'orb') {
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(desc.w * 0.38, desc.w * 0.44, 0.16, 20), new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.5 }));
    pedestal.position.y = 0.08;
    const orb = new THREE.Mesh(new THREE.SphereGeometry(desc.w * 0.32, 24, 18), matMain);
    orb.position.y = 0.48;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(desc.w * 0.4, 0.035, 10, 28), new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.25, metalness: 0.8 }));
    ring.rotation.x = Math.PI / 2.6;
    ring.position.y = 0.48;
    group.add(pedestal, orb, ring);
  } else {
    const h = desc.height ?? 0.26;
    const baseRim = new THREE.Mesh(
      new THREE.BoxGeometry(desc.w, h * 0.4, desc.d),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.6, metalness: 0.3 })
    );
    baseRim.position.y = h * 0.2;
    const hexBg = `#${desc.color.toString(16).padStart(6, '0')}`;
    const tex = desc.label ? makeLabelTexture(desc.label, hexBg, '#F8FAFC', maxAniso) : null;
    const topMat = tex
      ? new THREE.MeshStandardMaterial({ map: tex, roughness: 0.3, metalness: 0.25 })
      : matMain;
    const topCap = new THREE.Mesh(
      new THREE.BoxGeometry(desc.w * 0.92, h * 0.65, desc.d * 0.92),
      [matMain, matMain, topMat, matMain, matMain, matMain]
    );
    topCap.position.y = h * 0.4 + h * 0.325;
    topCap.castShadow = true;
    topCap.receiveShadow = true;
    group.add(baseRim, topCap);
    if (desc.flip) {
      group.rotation.x = desc.flip;
    }
  }

  group.position.set(desc.x, 0, desc.z);
  return group;
}

export const ThreeGameArena: React.FC<ThreeGameArenaProps> = ({ game, onScore }) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneObjectsRef = useRef<{
    stageGroup: THREE.Group;
    maxAniso: number;
    requestRender: () => void;
    hitTargets: THREE.Object3D[];
    onHoverChange?: (id: string | null) => void;
  } | null>(null);

  const cfg = game.variantConfig;
  const [hudText, setHudText] = useState<string>(`3D Engine Ready — ${game.title}`);
  const [score, setScore] = useState<number>(0);
  const [textInput, setTextInput] = useState<string>('');
  const [flagMode, setFlagMode] = useState<boolean>(false);
  const [cells, setCells] = useState<CellDescriptor[]>([]);

  // Engine States (kept lightweight in refs/state)
  const [tttState, setTttState] = useState<{ board: string[]; turn: 'X' | 'O'; winner: string | null }>(() => {
    const sz = Number(cfg.size || 3);
    return { board: Array(sz * sz).fill(' '), turn: 'X', winner: null };
  });

  const [snakeState, setSnakeState] = useState<{
    body: Array<[number, number]>;
    dir: [number, number];
    food: [number, number];
    over: boolean;
  }>(() => ({
    body: [[4, 4], [3, 4], [2, 4]],
    dir: [1, 0],
    food: [7, 4],
    over: false,
  }));

  const [grid2048, setGrid2048] = useState<number[]>(() => {
    const sz = Number(cfg.size || 4);
    const b = Number(cfg.base || 2);
    const g = Array(sz * sz).fill(0);
    g[0] = b;
    g[5] = b;
    return g;
  });

  const [mineBoard, setMineBoard] = useState<Array<{ mine: boolean; open: boolean; flag: boolean; adj: number }>>(() => {
    const sz = Math.min(7, Number(cfg.size || 6));
    const mines = Math.min(8, Number(cfg.mines || 6));
    const arr = Array.from({ length: sz * sz }, () => ({ mine: false, open: false, flag: false, adj: 0 }));
    let placed = 0;
    while (placed < mines) {
      const idx = Math.floor(Math.random() * arr.length);
      if (!arr[idx].mine) {
        arr[idx].mine = true;
        placed++;
      }
    }
    for (let r = 0; r < sz; r++) {
      for (let c = 0; c < sz; c++) {
        let adj = 0;
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            const nr = r + dr;
            const nc = c + dc;
            if (nr >= 0 && nr < sz && nc >= 0 && nc < sz && arr[nr * sz + nc].mine) adj++;
          }
        }
        arr[r * sz + c].adj = adj;
      }
    }
    return arr;
  });

  const [memCards, setMemCards] = useState<Array<{ sym: string; open: boolean; matched: boolean }>>(() => {
    const syms = ['◆', '★', '▲', '●', '⚡', '☀'];
    const deck = [...syms, ...syms].map((sym) => ({ sym, open: false, matched: false }));
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    return deck;
  });
  const memPickRef = useRef<number[]>([]);

  const [simonState, setSimonState] = useState<{ seq: number[]; step: number; activePad: number | null }>({
    seq: [0, 2, 1],
    step: 0,
    activePad: null,
  });

  const [rpsState, setRpsState] = useState<{ player: string | null; bot: string | null; pWins: number; bWins: number }>({
    player: null,
    bot: null,
    pWins: 0,
    bWins: 0,
  });

  const [quizState, setQuizState] = useState<{ round: number; prompt: string; options: string[]; answerIdx: number; targetWord?: string; tries?: string[] }>(() => {
    if (game.engine === 'wordle') {
      const words = ['CRANE', 'SLATE', 'AUDIO', 'CLOUD', 'NODES'];
      return { round: 1, prompt: '3D Wordle: Type a 5-letter word below', options: [], answerIdx: 0, targetWord: words[Math.floor(Math.random() * words.length)], tries: [] };
    }
    if (game.engine === 'hangman') {
      const words = ['RENDER', 'SOCKET', 'PYTHON', 'ORBIT'];
      return { round: 1, prompt: '3D Hangman: Guess a letter A-Z', options: [], answerIdx: 0, targetWord: words[Math.floor(Math.random() * words.length)], tries: [] };
    }
    if (game.engine === 'math') {
      const a = 7 + Math.floor(Math.random() * 14);
      const b = 4 + Math.floor(Math.random() * 12);
      const ans = a + b;
      const opts = [String(ans), String(ans + 3), String(ans - 2), String(ans + 7)].sort(() => Math.random() - 0.5);
      return { round: 1, prompt: `Solve: ${a} + ${b}`, options: opts, answerIdx: opts.indexOf(String(ans)) };
    }
    if (game.engine === 'reaction') {
      const targetIdx = Math.floor(Math.random() * 4);
      return { round: 1, prompt: 'Click the glowing EMERALD 3D Target Orb!', options: ['0', '1', '2', '3'], answerIdx: targetIdx };
    }
    return {
      round: 1,
      prompt: 'Which port does HTTPS use by default?',
      options: ['80', '443', '22', '8080'],
      answerIdx: 1,
    };
  });

  const reportScore = useCallback(
    (next: number) => {
      setScore(next);
      onScore(next);
    },
    [onScore]
  );

  // Build 3D Descriptors whenever game state updates
  useEffect(() => {
    const out: CellDescriptor[] = [];

    if (game.engine === 'tictactoe') {
      const sz = Number(cfg.size || 3);
      const winLen = Number(cfg.winLen || sz);
      const gap = sz > 3 ? 1.15 : 1.45;
      const offset = ((sz - 1) * gap) / 2;

      const checkWin = (b: string[]): string | null => {
        for (let r = 0; r < sz; r++) {
          for (let c = 0; c < sz; c++) {
            const dirs = [[0, 1], [1, 0], [1, 1], [1, -1]];
            for (const [dr, dc] of dirs) {
              const first = b[r * sz + c];
              if (first === ' ') continue;
              let ok = true;
              for (let k = 1; k < winLen; k++) {
                const nr = r + dr * k;
                const nc = c + dc * k;
                if (nr < 0 || nr >= sz || nc < 0 || nc >= sz || b[nr * sz + nc] !== first) {
                  ok = false;
                  break;
                }
              }
              if (ok) return first;
            }
          }
        }
        return b.includes(' ') ? null : 'DRAW';
      };

      for (let r = 0; r < sz; r++) {
        for (let c = 0; c < sz; c++) {
          const idx = r * sz + c;
          const val = tttState.board[idx];
          const x = c * gap - offset;
          const z = r * gap - offset;
          out.push({
            id: `ttt-${idx}`,
            label: val === ' ' ? String(idx + 1) : '',
            color: val === ' ' ? 0x1e293b : val === 'X' ? 0x10b981 : 0x06b6d4,
            x,
            z,
            w: gap * 0.85,
            d: gap * 0.85,
            height: 0.2,
            shape: val === 'X' ? 'xPiece' : val === 'O' ? 'oPiece' : 'box',
            onActivate: () => {
              if (tttState.winner || val !== ' ') return;
              const next = [...tttState.board];
              next[idx] = 'X';
              playTone(540, 0.08);
              let w = checkWin(next);
              if (!w) {
                const empties = next.map((v, i) => (v === ' ' ? i : -1)).filter((i) => i !== -1);
                if (empties.length > 0) {
                  const pick = empties[Math.floor(Math.random() * empties.length)];
                  next[pick] = 'O';
                  w = checkWin(next);
                }
              }
              if (w === 'X') {
                reportScore(score + 100);
                setHudText('3D Victory! You connected the line!');
                playTone(760, 0.16);
              } else if (w === 'O') {
                setHudText('Bot wins this 3D round.');
              } else if (w === 'DRAW') {
                setHudText('3D Draw match!');
              } else {
                setHudText(`Click any 3D square (Connect ${winLen})`);
              }
              setTttState({ board: next, turn: 'X', winner: w });
            },
          });
        }
      }
    } else if (game.engine === 'snake') {
      const grid = 9;
      const gap = 0.72;
      const offset = ((grid - 1) * gap) / 2;
      for (let y = 0; y < grid; y++) {
        for (let x = 0; x < grid; x++) {
          const isHead = snakeState.body[0][0] === x && snakeState.body[0][1] === y;
          const isBody = snakeState.body.some(([bx, by], i) => i > 0 && bx === x && by === y);
          const isFood = snakeState.food[0] === x && snakeState.food[1] === y;
          out.push({
            id: `snk-${x}-${y}`,
            label: '',
            color: isHead ? 0x10b981 : isBody ? 0x059669 : isFood ? 0xf59e0b : (x + y) % 2 === 0 ? 0x1e293b : 0x0f172a,
            emissive: isHead || isFood ? 0x111111 : 0,
            x: x * gap - offset,
            z: y * gap - offset,
            w: gap * 0.9,
            d: gap * 0.9,
            height: isBody ? 0.34 : 0.14,
            shape: isHead ? 'snakeHead' : isFood ? 'apple' : 'box',
          });
        }
      }
    } else if (game.engine === '2048') {
      const sz = Number(cfg.size || 4);
      const gap = 1.18;
      const offset = ((sz - 1) * gap) / 2;
      const palette: Record<number, number> = {
        0: 0x1e293b, 2: 0x0f766e, 4: 0x0284c7, 8: 0x4f46e5, 16: 0x7c3aed,
        32: 0xc026d3, 64: 0xd97706, 128: 0xea580c, 256: 0xdc2626, 512: 0x059669, 1024: 0x2563eb, 2048: 0xeab308,
      };
      grid2048.forEach((v, idx) => {
        const r = Math.floor(idx / sz);
        const c = idx % sz;
        out.push({
          id: `g2048-${idx}`,
          label: v === 0 ? '' : String(v),
          color: palette[v] || 0xca8a04,
          x: c * gap - offset,
          z: r * gap - offset,
          w: gap * 0.88,
          d: gap * 0.88,
          height: v === 0 ? 0.14 : Math.min(0.95, 0.25 + Math.log2(v) * 0.08),
          shape: 'box',
        });
      });
    } else if (game.engine === 'minesweeper') {
      const sz = Math.round(Math.sqrt(mineBoard.length));
      const gap = 0.88;
      const offset = ((sz - 1) * gap) / 2;
      mineBoard.forEach((cell, idx) => {
        const r = Math.floor(idx / sz);
        const c = idx % sz;
        out.push({
          id: `mine-${idx}`,
          label: cell.open ? (cell.mine ? 'X' : cell.adj > 0 ? String(cell.adj) : '') : cell.flag ? 'F' : '',
          color: cell.open ? (cell.mine ? 0xdc2626 : 0x334155) : cell.flag ? 0xf59e0b : 0x0f766e,
          x: c * gap - offset,
          z: r * gap - offset,
          w: gap * 0.88,
          d: gap * 0.88,
          height: cell.open ? 0.14 : 0.34,
          shape: cell.open && cell.mine ? 'mine' : 'box',
          onActivate: () => {
            if (cell.open) return;
            const next = mineBoard.map((m) => ({ ...m }));
            if (flagMode) {
              next[idx].flag = !next[idx].flag;
              setMineBoard(next);
              playTone(420, 0.06);
              return;
            }
            if (next[idx].flag) return;
            next[idx].open = true;
            if (next[idx].mine) {
              next.forEach((m) => { if (m.mine) m.open = true; });
              setHudText('BOOM! Hit a 3D Naval Mine!');
              playTone(160, 0.25);
            } else {
              const nextPts = score + 15;
              reportScore(nextPts);
              setHudText(`Safe sector opened (+15 pts)`);
              playTone(620, 0.08);
            }
            setMineBoard(next);
          },
        });
      });
    } else if (game.engine === 'memory') {
      const gap = 1.15;
      memCards.forEach((card, idx) => {
        const r = Math.floor(idx / 4);
        const c = idx % 4;
        const shown = card.open || card.matched;
        out.push({
          id: `mem-${idx}`,
          label: shown ? card.sym : '?',
          color: card.matched ? 0x059669 : card.open ? 0x0284c7 : 0x334155,
          x: (c - 1.5) * gap,
          z: (r - 1) * gap,
          w: gap * 0.86,
          d: gap * 0.86,
          height: shown ? 0.28 : 0.2,
          shape: 'box',
          onActivate: () => {
            if (card.open || card.matched || memPickRef.current.length >= 2) return;
            playTone(500 + idx * 25, 0.07);
            const next = memCards.map((m, i) => (i === idx ? { ...m, open: true } : m));
            setMemCards(next);
            const picks = [...memPickRef.current, idx];
            memPickRef.current = picks;
            if (picks.length === 2) {
              const [a, b] = picks;
              if (next[a].sym === next[b].sym) {
                next[a].matched = true;
                next[b].matched = true;
                memPickRef.current = [];
                reportScore(score + 50);
                setHudText(`3D Pair Matched: ${next[a].sym}! (+50)`);
                setMemCards([...next]);
              } else {
                setHudText('Mismatch — remember the 3D card positions!');
                setTimeout(() => {
                  setMemCards((curr) => curr.map((m, i) => (i === a || i === b ? { ...m, open: false } : m)));
                  memPickRef.current = [];
                }, 650);
              }
            }
          },
        });
      });
    } else if (game.engine === 'simon') {
      const colors = [0xef4444, 0x3b82f6, 0x10b981, 0xf59e0b];
      const coords: Array<[number, number]> = [[-1.1, -1.1], [1.1, -1.1], [-1.1, 1.1], [1.1, 1.1]];
      for (let i = 0; i < 4; i++) {
        const active = simonState.activePad === i;
        out.push({
          id: `sim-${i}`,
          label: `PAD ${i + 1}`,
          color: colors[i],
          emissive: active ? colors[i] : 0,
          x: coords[i][0],
          z: coords[i][1],
          w: 1.7,
          d: 1.7,
          height: active ? 0.55 : 0.3,
          shape: 'box',
          onActivate: () => {
            playTone(360 + i * 110, 0.14);
            const expected = simonState.seq[simonState.step];
            if (i === expected) {
              const nextStep = simonState.step + 1;
              if (nextStep >= simonState.seq.length) {
                const nextSeq = [...simonState.seq, Math.floor(Math.random() * 4)];
                reportScore(score + 40);
                setHudText(`Sequence Cleared! New Pattern: ${nextSeq.map((p) => p + 1).join(' - ')}`);
                setSimonState({ seq: nextSeq, step: 0, activePad: i });
              } else {
                setHudText(`Good! Step ${nextStep}/${simonState.seq.length} — Pattern: ${simonState.seq.map((p) => p + 1).join(' - ')}`);
                setSimonState({ ...simonState, step: nextStep, activePad: i });
              }
            } else {
              setHudText(`Missed! Expected Pad ${expected + 1}. Restarting pattern: 1 - 3 - 2`);
              setSimonState({ seq: [0, 2, 1], step: 0, activePad: i });
            }
            setTimeout(() => setSimonState((s) => ({ ...s, activePad: null })), 220);
          },
        });
      }
    } else if (game.engine === 'rps') {
      const choices: Array<{ name: string; shape: 'rock' | 'paper' | 'scissors'; color: number; x: number }> = [
        { name: 'Rock', shape: 'rock', color: 0x64748b, x: -2.0 },
        { name: 'Paper', shape: 'paper', color: 0xf8fafc, x: 0 },
        { name: 'Scissors', shape: 'scissors', color: 0x38bdf8, x: 2.0 },
      ];
      choices.forEach((ch) => {
        out.push({
          id: `rps-${ch.name}`,
          label: ch.name,
          color: ch.color,
          x: ch.x,
          z: 0.4,
          w: 1.5,
          d: 1.5,
          shape: ch.shape,
          onActivate: () => {
            const names = ['Rock', 'Paper', 'Scissors'];
            const bot = names[Math.floor(Math.random() * 3)];
            const beats: Record<string, string> = { Rock: 'Scissors', Paper: 'Rock', Scissors: 'Paper' };
            playTone(580, 0.1);
            let nextP = rpsState.pWins;
            let nextB = rpsState.bWins;
            if (ch.name === bot) {
              setHudText(`3D Clash: Both chose ${ch.name} — Draw!`);
            } else if (beats[ch.name] === bot) {
              nextP++;
              reportScore(score + 50);
              setHudText(`3D Victory! ${ch.name} beats ${bot}! (${nextP} - ${nextB})`);
            } else {
              nextB++;
              setHudText(`Bot's ${bot} beats your ${ch.name}. (${nextP} - ${nextB})`);
            }
            setRpsState({ player: ch.name, bot, pWins: nextP, bWins: nextB });
          },
        });
      });
    } else if (game.engine === 'reaction') {
      const coords: Array<[number, number]> = [[-1.6, -1.0], [1.6, -1.0], [-1.6, 1.0], [1.6, 1.0]];
      coords.forEach(([x, z], idx) => {
        const isTarget = idx === quizState.answerIdx;
        out.push({
          id: `react-${idx}`,
          label: '',
          color: isTarget ? 0x10b981 : 0x334155,
          emissive: isTarget ? 0x059669 : 0,
          x,
          z,
          w: 1.35,
          d: 1.35,
          shape: 'orb',
          onActivate: () => {
            if (isTarget) {
              playTone(760, 0.08);
              const nextPts = score + 100;
              reportScore(nextPts);
              const nextTarget = Math.floor(Math.random() * 4);
              setHudText(`Direct 3D Orb Hit! (+100 · Total ${nextPts})`);
              setQuizState((q) => ({ ...q, round: q.round + 1, answerIdx: nextTarget }));
            } else {
              playTone(210, 0.12);
              setHudText('Click the glowing EMERALD 3D orb!');
            }
          },
        });
      });
    } else if (game.engine === 'trivia' || game.engine === 'math') {
      const coords: Array<[number, number]> = [[-1.5, -0.9], [1.5, -0.9], [-1.5, 0.9], [1.5, 0.9]];
      quizState.options.forEach((opt, idx) => {
        out.push({
          id: `quiz-${idx}`,
          label: opt,
          color: [0x0f766e, 0x0284c7, 0x4f46e5, 0x7c3aed][idx % 4],
          x: coords[idx][0],
          z: coords[idx][1],
          w: 2.2,
          d: 1.25,
          height: 0.42,
          shape: 'box',
          onActivate: () => {
            const correct = idx === quizState.answerIdx;
            if (correct) {
              playTone(720, 0.12);
              reportScore(score + 100);
            } else {
              playTone(240, 0.14);
            }
            const a = 5 + Math.floor(Math.random() * 20);
            const b = 3 + Math.floor(Math.random() * 18);
            const ans = a + b;
            const opts = [String(ans), String(ans + 2), String(ans - 3), String(ans + 5)].sort(() => Math.random() - 0.5);
            setHudText(correct ? `Correct! (+100) Next: ${a} + ${b}` : `Missed! Next: ${a} + ${b}`);
            setQuizState({ round: quizState.round + 1, prompt: `Solve in 3D: ${a} + ${b}`, options: opts, answerIdx: opts.indexOf(String(ans)) });
          },
        });
      });
    } else {
      // Wordle / Hangman 3D Letter Cubes
      const word = quizState.targetWord || 'CLOUD';
      const tries = quizState.tries || [];
      const latest = tries[tries.length - 1] || '';
      const gap = 1.05;
      const offset = ((word.length - 1) * gap) / 2;
      for (let i = 0; i < word.length; i++) {
        const revealed = game.engine === 'hangman' ? tries.includes(word[i]) : latest[i] === word[i];
        const inWord = game.engine === 'wordle' && !revealed && Boolean(latest[i]) && word.includes(latest[i]);
        const ch = game.engine === 'hangman' ? (revealed ? word[i] : '?') : latest[i] || '?';
        out.push({
          id: `ltr-${i}`,
          label: ch,
          color: revealed ? 0x10b981 : inWord ? 0xf59e0b : 0x1e293b,
          x: i * gap - offset,
          z: 0,
          w: 0.88,
          d: 0.88,
          height: revealed ? 0.65 : 0.4,
          shape: 'box',
        });
      }
    }

    setCells(out);
  }, [game, cfg, tttState, snakeState, grid2048, mineBoard, flagMode, memCards, simonState, rpsState, quizState, score, reportScore]);

  // Move helpers for 2048 & Snake
  const moveSnake = useCallback((dx: number, dy: number) => {
    setSnakeState((prev) => {
      if (prev.over) return prev;
      const grid = 9;
      const nx = prev.body[0][0] + dx;
      const ny = prev.body[0][1] + dy;
      if (nx < 0 || nx >= grid || ny < 0 || ny >= grid || prev.body.some(([bx, by]) => bx === nx && by === ny)) {
        playTone(180, 0.25);
        setHudText('3D Serpent Game Over! Click Restart.');
        return { ...prev, over: true };
      }
      const nextBody: Array<[number, number]> = [[nx, ny], ...prev.body];
      let nextFood = prev.food;
      if (nx === prev.food[0] && ny === prev.food[1]) {
        playTone(680, 0.08);
        reportScore(score + 20);
        setHudText(`Yum! Score: ${score + 20}`);
        nextFood = [Math.floor(Math.random() * grid), Math.floor(Math.random() * grid)];
      } else {
        nextBody.pop();
      }
      return { body: nextBody, dir: [dx, dy], food: nextFood, over: false };
    });
  }, [reportScore, score]);

  const slide2048 = useCallback((dir: 'up' | 'down' | 'left' | 'right') => {
    setGrid2048((prev) => {
      const sz = Number(cfg.size || 4);
      const base = Number(cfg.base || 2);
      const copy = [...prev];
      let gained = 0;
      let moved = false;
      for (let i = 0; i < sz; i++) {
        const line: number[] = [];
        for (let j = 0; j < sz; j++) {
          const idx = dir === 'left' ? i * sz + j : dir === 'right' ? i * sz + (sz - 1 - j) : dir === 'up' ? j * sz + i : (sz - 1 - j) * sz + i;
          line.push(copy[idx]);
        }
        const flt = line.filter((v) => v !== 0);
        const mrg: number[] = [];
        for (let k = 0; k < flt.length; k++) {
          if (k + 1 < flt.length && flt[k] === flt[k + 1]) {
            const v = flt[k] * (base === 3 ? 3 : base === 5 ? 5 : 2);
            mrg.push(v);
            gained += v;
            k++;
          } else {
            mrg.push(flt[k]);
          }
        }
        while (mrg.length < sz) mrg.push(0);
        for (let j = 0; j < sz; j++) {
          const idx = dir === 'left' ? i * sz + j : dir === 'right' ? i * sz + (sz - 1 - j) : dir === 'up' ? j * sz + i : (sz - 1 - j) * sz + i;
          if (copy[idx] !== mrg[j]) moved = true;
          copy[idx] = mrg[j];
        }
      }
      if (moved) {
        const empties = copy.map((v, idx) => (v === 0 ? idx : -1)).filter((x) => x !== -1);
        if (empties.length > 0) copy[empties[Math.floor(Math.random() * empties.length)]] = base;
        if (gained > 0) {
          playTone(620, 0.08);
          reportScore(score + gained);
          setHudText(`Merged! Score: ${score + gained}`);
        }
      }
      return copy;
    });
  }, [cfg, reportScore, score]);

  // Keyboard listener for Snake / 2048
  useEffect(() => {
    if (game.engine !== 'snake' && game.engine !== '2048') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const k = e.key.toLowerCase();
      if (k === 'arrowup' || k === 'w') {
        e.preventDefault();
        if (game.engine === 'snake') moveSnake(0, -1);
        else slide2048('up');
      } else if (k === 'arrowdown' || k === 's') {
        e.preventDefault();
        if (game.engine === 'snake') moveSnake(0, 1);
        else slide2048('down');
      } else if (k === 'arrowleft' || k === 'a') {
        e.preventDefault();
        if (game.engine === 'snake') moveSnake(-1, 0);
        else slide2048('left');
      } else if (k === 'arrowright' || k === 'd') {
        e.preventDefault();
        if (game.engine === 'snake') moveSnake(1, 0);
        else slide2048('right');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [game.engine, moveSnake, slide2048]);

  // Initialize Three.js WebGL Studio Renderer once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(container.clientWidth || 640, container.clientHeight || 380);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x090d16);
    scene.fog = new THREE.FogExp2(0x090d16, 0.032);

    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(
      45,
      (container.clientWidth || 640) / (container.clientHeight || 380),
      0.1,
      100
    );
    camera.position.set(0, 6.2, 6.8);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI / 2.15;
    controls.minDistance = 4;
    controls.maxDistance = 16;

    // 3-Point Studio Lighting Rig
    const hemi = new THREE.HemisphereLight(0x93c5fd, 0x0f172a, 0.85);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff7ed, 2.1);
    keyLight.position.set(5, 9, 6);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.left = -6;
      keyLight.shadow.camera.right = 6;
      keyLight.shadow.camera.top = 6;
      keyLight.shadow.camera.bottom = -6;
      keyLight.shadow.bias = -0.0005;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x10b981, 0.9);
    rimLight.position.set(-6, 4, -5);
    scene.add(rimLight);

    // Arena Base Plinth + Contact Ground
    const floor = new THREE.Mesh(
      new THREE.CylinderGeometry(8.5, 9.0, 0.25, 48),
      new THREE.MeshStandardMaterial({ color: 0x0b1220, roughness: 0.75, metalness: 0.2 })
    );
    floor.position.y = -0.13;
    floor.receiveShadow = true;
    scene.add(floor);

    const gridHelper = new THREE.GridHelper(16, 16, 0x1e293b, 0x0f172a);
    gridHelper.position.y = 0.01;
    scene.add(gridHelper);

    const stageGroup = new THREE.Group();
    scene.add(stageGroup);

    const hitTargets: THREE.Object3D[] = [];
    const maxAniso = renderer.capabilities.getMaxAnisotropy();

    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let disposed = false;

    const afterDraw = (cb: () => void) => {
      try {
        const gl = renderer.getContext() as WebGL2RenderingContext;
        if (!gl || typeof gl.fenceSync !== 'function') {
          frameId = window.setTimeout(cb, 80);
          return;
        }
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) return;
          const st = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
          if (st === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      } catch {
        frameId = window.setTimeout(cb, 80);
      }
    };

    const requestRender = () => {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        controls.update();
        renderer.render(scene, camera);
        const done = () => {
          renderBusy = false;
          if (renderDirty && !disposed) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    controls.addEventListener('change', requestRender);

    const onPointerDown = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      _pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      _raycaster.setFromCamera(_pointer, camera);
      const hits = _raycaster.intersectObjects(hitTargets, true);
      if (hits.length > 0) {
        let obj: THREE.Object3D | null = hits[0].object;
        while (obj && !obj.userData.onActivate) {
          obj = obj.parent;
        }
        if (obj?.userData.onActivate) {
          (obj.userData.onActivate as () => void)();
        }
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);

    const resizeObserver = new ResizeObserver(() => {
      if (!container || disposed) return;
      const w = container.clientWidth || 640;
      const h = container.clientHeight || 380;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    });
    resizeObserver.observe(container);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    sceneObjectsRef.current = { stageGroup, maxAniso, requestRender, hitTargets };
    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      controls.dispose();
      renderer.dispose();
    };
  }, []);

  // Sync cell descriptors into Three.js stageGroup cleanly
  useEffect(() => {
    const ctx = sceneObjectsRef.current;
    if (!ctx) return;

    while (ctx.stageGroup.children.length > 0) {
      const child = ctx.stageGroup.children[0];
      ctx.stageGroup.remove(child);
    }
    ctx.hitTargets.length = 0;

    for (const desc of cells) {
      const meshGroup = buildCompositePiece(desc, ctx.maxAniso);
      if (desc.onActivate) {
        meshGroup.userData.onActivate = desc.onActivate;
        ctx.hitTargets.push(meshGroup);
      }
      ctx.stageGroup.add(meshGroup);
    }
    ctx.requestRender();
  }, [cells]);

  const submitText = (e: React.FormEvent) => {
    e.preventDefault();
    const val = textInput.trim().toUpperCase();
    if (!val) return;
    setTextInput('');
    if (game.engine === 'wordle' || game.engine === 'hangman') {
      const nextTries = [...(quizState.tries || []), val];
      const won = game.engine === 'wordle'
        ? val === quizState.targetWord
        : quizState.targetWord?.split('').every((ch) => nextTries.includes(ch));
      if (won) {
        playTone(760, 0.14);
        reportScore(score + 100);
        setHudText(`Solved ${quizState.targetWord} in 3D! (+100)`);
      } else {
        playTone(460, 0.08);
        setHudText(`Updated 3D Letter Cubes with "${val}"`);
      }
      setQuizState({ ...quizState, tries: nextTries });
    }
  };

  return (
    <div className="w-full flex flex-col gap-3">
      <div className="relative w-full h-[380px] rounded-xl overflow-hidden border border-slate-800 bg-slate-950">
        <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

        {/* Clean Top-Left HUD (No backdrop-blur over WebGL) */}
        <div className="absolute top-3 left-3 px-3 py-1.5 rounded-lg bg-slate-900/90 border border-slate-700 text-xs text-slate-100 pointer-events-none">
          <span className="font-semibold text-emerald-400">3D</span> · {hudText}
        </div>

        <div className="absolute top-3 right-3 px-3 py-1.5 rounded-lg bg-slate-900/90 border border-slate-700 text-xs font-mono text-white pointer-events-none tabular-nums">
          Score: {score}
        </div>

        {/* Bottom Interactive Dock inside 3D Viewport */}
        {(game.engine === 'snake' || game.engine === '2048') && (
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900/95 border border-slate-700">
            {(['left', 'up', 'down', 'right'] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => {
                  if (game.engine === 'snake') {
                    if (d === 'up') moveSnake(0, -1);
                    else if (d === 'down') moveSnake(0, 1);
                    else if (d === 'left') moveSnake(-1, 0);
                    else moveSnake(1, 0);
                  } else {
                    slide2048(d);
                  }
                }}
                className="px-2.5 py-1 rounded bg-slate-800 hover:bg-emerald-600 text-xs font-semibold text-white uppercase cursor-pointer"
              >
                {d}
              </button>
            ))}
          </div>
        )}

        {game.engine === 'minesweeper' && (
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-900/95 border border-slate-700">
            <button
              type="button"
              onClick={() => setFlagMode((f) => !f)}
              className={`px-3 py-1 rounded text-xs font-semibold cursor-pointer ${
                flagMode ? 'bg-amber-600 text-white' : 'bg-slate-800 text-slate-200'
              }`}
            >
              {flagMode ? 'Flag Mode: ON' : 'Dig Mode'}
            </button>
          </div>
        )}

        {(game.engine === 'wordle' || game.engine === 'hangman') && (
          <form
            onSubmit={submitText}
            className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-900/95 border border-slate-700"
          >
            <input
              type="text"
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              placeholder={game.engine === 'hangman' ? 'Letter A-Z' : '5-letter word'}
              maxLength={game.engine === 'hangman' ? 1 : 8}
              className="w-32 px-2 py-1 rounded bg-slate-800 text-xs text-white border border-slate-700 focus:outline-none focus:border-emerald-500"
            />
            <button
              type="submit"
              className="px-3 py-1 rounded bg-emerald-600 text-xs font-semibold text-white cursor-pointer"
            >
              Submit
            </button>
          </form>
        )}

        {(game.engine === 'trivia' || game.engine === 'math') && (
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-xl bg-slate-900/95 border border-slate-700 text-xs text-slate-100 whitespace-nowrap">
            {quizState.prompt} (Click a 3D Answer Plinth)
          </div>
        )}
      </div>

      <p className="text-xs text-slate-500 dark:text-slate-400 text-center">
        Drag to orbit the 3D arena · Scroll to zoom · Click 3D tiles, orbs, or pieces directly
      </p>
    </div>
  );
};
