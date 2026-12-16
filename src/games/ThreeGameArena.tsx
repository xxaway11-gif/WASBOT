import React, { useEffect, useRef, useState, useCallback } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { GameDefinition } from '../../shared/gamesCatalog';
import { WORLD_LANGUAGES, getWordsForLanguage, pickCrosswordForLanguage } from '../../shared/wordPacks';
import { playTone } from './soundFx';
import { Maximize2, Minimize2, Timer } from 'lucide-react';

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
  y?: number;
  z: number;
  w: number;
  d: number;
  flip?: number;
  diceVal?: number;
  spinAngle?: number;
  shape?:
    | 'box'
    | 'pad'
    | 'orb'
    | 'mine'
    | 'xPiece'
    | 'oPiece'
    | 'rock'
    | 'paper'
    | 'scissors'
    | 'snakeHead'
    | 'snakeBody'
    | 'apple'
    | 'snackBurger'
    | 'dice'
    | 'footballBall'
    | 'goalFrame'
    | 'keeper'
    | 'spellingCube'
    | 'minerBot'
    | 'goldNugget'
    | 'diamondGem'
    | 'aircraftJet'
    | 'enemyDrone'
    | 'shieldStar';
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

  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.lineWidth = 12;
  ctx.strokeRect(10, 10, 236, 236);

  ctx.fillStyle = fgHex;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const fontSize = text.length > 10 ? 28 : text.length > 6 ? 38 : text.length > 3 ? 52 : text.length > 1 ? 74 : 112;
  ctx.font = `800 ${fontSize}px system-ui, -apple-system, sans-serif`;

  const lines = text.length > 11 ? [text.slice(0, 11), text.slice(11, 22)] : [text];
  if (lines.length === 1) {
    ctx.fillText(lines[0], 128, 130);
  } else {
    ctx.fillText(lines[0], 128, 102);
    ctx.fillText(lines[1], 128, 156);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

function makeDiceFaceTexture(pipCount: number, maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 14;
  ctx.strokeRect(10, 10, 236, 236);

  const coords: Record<number, Array<[number, number]>> = {
    1: [[128, 128]],
    2: [[72, 72], [184, 184]],
    3: [[72, 72], [128, 128], [184, 184]],
    4: [[72, 72], [184, 72], [72, 184], [184, 184]],
    5: [[72, 72], [184, 72], [128, 128], [72, 184], [184, 184]],
    6: [[72, 64], [184, 64], [72, 128], [184, 128], [72, 192], [184, 192]],
  };
  ctx.fillStyle = pipCount === 1 ? '#DC2626' : '#0F172A';
  for (const [px, py] of coords[pipCount] || coords[1]) {
    ctx.beginPath();
    ctx.arc(px, py, 24, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

function buildCompositePiece(desc: CellDescriptor, maxAniso: number): THREE.Group {
  const group = new THREE.Group();
  const matMain = new THREE.MeshStandardMaterial({
    color: desc.color,
    roughness: 0.3,
    metalness: 0.4,
    emissive: desc.emissive ?? 0x000000,
    emissiveIntensity: desc.emissive ? 0.42 : 0,
  });

  if (desc.shape === 'xPiece') {
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(desc.w * 0.44, desc.w * 0.48, 0.16, 24),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.6, metalness: 0.3 })
    );
    base.position.y = 0.08;
    const armGeo = new THREE.BoxGeometry(desc.w * 0.82, 0.26, 0.22);
    const armMat = new THREE.MeshStandardMaterial({ color: 0x10b981, roughness: 0.2, metalness: 0.65, emissive: 0x059669, emissiveIntensity: 0.35 });
    const a1 = new THREE.Mesh(armGeo, armMat);
    a1.position.y = 0.28;
    a1.rotation.y = Math.PI / 4;
    const a2 = new THREE.Mesh(armGeo, armMat);
    a2.position.y = 0.28;
    a2.rotation.y = -Math.PI / 4;
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 12), new THREE.MeshStandardMaterial({ color: 0x6ee7b7, roughness: 0.2, metalness: 0.8 }));
    cap.position.y = 0.4;
    group.add(base, a1, a2, cap);
  } else if (desc.shape === 'oPiece') {
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(desc.w * 0.44, desc.w * 0.48, 0.16, 24),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.6, metalness: 0.3 })
    );
    base.position.y = 0.08;
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(desc.w * 0.3, 0.12, 16, 32),
      new THREE.MeshStandardMaterial({ color: 0x06b6d4, roughness: 0.2, metalness: 0.7, emissive: 0x0891b2, emissiveIntensity: 0.35 })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.28;
    const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.13, 0), new THREE.MeshStandardMaterial({ color: 0xa5f3fc, roughness: 0.15, metalness: 0.85 }));
    orb.position.y = 0.32;
    group.add(base, ring, orb);
  } else if (desc.shape === 'snakeHead') {
    const hull = new THREE.Mesh(new THREE.BoxGeometry(desc.w * 0.9, 0.52, desc.d * 0.9), matMain);
    hull.position.y = 0.28;
    const crest = new THREE.Mesh(new THREE.BoxGeometry(desc.w * 0.5, 0.2, desc.d * 0.58), new THREE.MeshStandardMaterial({ color: 0x34d399, roughness: 0.25, metalness: 0.6 }));
    crest.position.y = 0.56;
    const eyeMat = new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xfacc15, emissiveIntensity: 0.85, roughness: 0.2 });
    const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 10), eyeMat);
    eyeL.position.set(-desc.w * 0.22, 0.42, desc.d * 0.38);
    const eyeR = eyeL.clone();
    eyeR.position.x = desc.w * 0.22;
    group.add(hull, crest, eyeL, eyeR);
  } else if (desc.shape === 'apple') {
    const body = new THREE.Mesh(new THREE.IcosahedronGeometry(desc.w * 0.4, 1), matMain);
    body.position.y = 0.36;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.18, 8), new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.8 }));
    stem.position.y = 0.64;
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, 0.09), new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.4 }));
    leaf.position.set(0.1, 0.68, 0);
    leaf.rotation.z = 0.35;
    group.add(body, stem, leaf);
  } else if (desc.shape === 'snackBurger') {
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(desc.w * 0.46, desc.w * 0.48, 0.08, 20), new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.25, metalness: 0.4 }));
    plate.position.y = 0.04;
    const bunBot = new THREE.Mesh(new THREE.CylinderGeometry(desc.w * 0.36, desc.w * 0.34, 0.14, 18), new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.6 }));
    bunBot.position.y = 0.15;
    const patty = new THREE.Mesh(new THREE.CylinderGeometry(desc.w * 0.38, desc.w * 0.38, 0.12, 18), new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.7 }));
    patty.position.y = 0.28;
    const cheese = new THREE.Mesh(new THREE.BoxGeometry(desc.w * 0.68, 0.05, desc.d * 0.68), new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xca8a04, emissiveIntensity: 0.25, roughness: 0.3 }));
    cheese.position.y = 0.36;
    cheese.rotation.y = 0.4;
    const lettuce = new THREE.Mesh(new THREE.CylinderGeometry(desc.w * 0.4, desc.w * 0.36, 0.06, 12), new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.5 }));
    lettuce.position.y = 0.41;
    const bunTop = new THREE.Mesh(new THREE.SphereGeometry(desc.w * 0.37, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.45 }));
    bunTop.position.y = 0.44;
    group.add(plate, bunBot, patty, cheese, lettuce, bunTop);
  } else if (desc.shape === 'dice') {
    const faceTex = makeDiceFaceTexture(desc.diceVal || 1, maxAniso);
    const otherTex = makeDiceFaceTexture(((desc.diceVal || 1) % 6) + 1, maxAniso);
    const fMat = new THREE.MeshStandardMaterial({ map: faceTex, roughness: 0.2, metalness: 0.15 });
    const sMat = new THREE.MeshStandardMaterial({ map: otherTex, roughness: 0.25, metalness: 0.15 });
    const cube = new THREE.Mesh(new THREE.BoxGeometry(desc.w, desc.w, desc.w), [sMat, sMat, fMat, sMat, fMat, sMat]);
    cube.position.y = desc.w * 0.55 + 0.12;
    cube.castShadow = true;
    cube.rotation.set(desc.spinAngle || 0.08, (desc.spinAngle || 0) * 1.3, 0);
    const halo = new THREE.Mesh(new THREE.CylinderGeometry(desc.w * 0.72, desc.w * 0.76, 0.12, 24), new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.3, metalness: 0.75 }));
    halo.position.y = 0.06;
    group.add(halo, cube);
  } else if (desc.shape === 'goalFrame') {
    const postMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.25, metalness: 0.45, emissive: 0x334155, emissiveIntensity: 0.2 });
    const leftPost = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 2.7, 16), postMat);
    leftPost.position.set(-desc.w / 2, 1.35, 0);
    const rightPost = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 2.7, 16), postMat);
    rightPost.position.set(desc.w / 2, 1.35, 0);
    const crossbar = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, desc.w + 0.24, 16), postMat);
    crossbar.rotation.z = Math.PI / 2;
    crossbar.position.set(0, 2.7, 0);
    const netMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, wireframe: true, transparent: true, opacity: 0.4 });
    const net = new THREE.Mesh(new THREE.BoxGeometry(desc.w, 2.65, 1.1), netMat);
    net.position.set(0, 1.32, -0.55);
    group.add(leftPost, rightPost, crossbar, net);
  } else if (desc.shape === 'keeper') {
    const jersey = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.9, 0.38), new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.35, metalness: 0.3, emissive: 0xb45309, emissiveIntensity: 0.3 }));
    jersey.position.y = 0.85;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 12), new THREE.MeshStandardMaterial({ color: 0xfde68a, roughness: 0.5 }));
    head.position.y = 1.52;
    const gloveMat = new THREE.MeshStandardMaterial({ color: 0x10b981, emissive: 0x059669, emissiveIntensity: 0.4, roughness: 0.3 });
    const gloveL = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 10), gloveMat);
    gloveL.position.set(-0.58, 1.15, 0.1);
    const gloveR = gloveL.clone();
    gloveR.position.x = 0.58;
    const legs = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.45, 0.3), new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.7 }));
    legs.position.y = 0.22;
    group.add(legs, jersey, head, gloveL, gloveR);
  } else if (desc.shape === 'footballBall') {
    const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(0.38, 1), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.25, metalness: 0.2 }));
    ball.position.y = 0.4;
    ball.castShadow = true;
    const stripe = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.045, 8, 24), new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.5 }));
    stripe.position.y = 0.4;
    stripe.rotation.x = 0.6;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.04, 8, 24), new THREE.MeshStandardMaterial({ color: 0x10b981, emissive: 0x10b981, emissiveIntensity: 0.7 }));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.05;
    group.add(ball, stripe, ring);
  } else if (desc.shape === 'spellingCube') {
    const h = desc.height ?? 0.85;
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(desc.w * 1.05, 0.16, desc.d * 1.05), new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.5, metalness: 0.5 }));
    plinth.position.y = 0.08;
    const hexBg = `#${desc.color.toString(16).padStart(6, '0')}`;
    const tex = makeLabelTexture(desc.label || '?', hexBg, '#FFFFFF', maxAniso);
    const faceMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.22, metalness: 0.2 });
    const cube = new THREE.Mesh(new THREE.BoxGeometry(desc.w * 0.92, h, desc.d * 0.92), [matMain, matMain, faceMat, matMain, faceMat, matMain]);
    cube.position.y = 0.16 + h / 2;
    cube.castShadow = true;
    group.add(plinth, cube);
  } else if (desc.shape === 'mine') {
    const core = new THREE.Mesh(new THREE.SphereGeometry(desc.w * 0.34, 18, 14), new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.3, metalness: 0.75, emissive: 0x991b1b, emissiveIntensity: 0.45 }));
    core.position.y = 0.36;
    const spGeo = new THREE.ConeGeometry(0.08, 0.26, 8);
    const spMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.25, metalness: 0.85 });
    const dirs: Array<[number, number, number]> = [[0, 1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]];
    group.add(core);
    for (const [dx, dy, dz] of dirs) {
      const spike = new THREE.Mesh(spGeo, spMat);
      spike.position.set(dx * 0.28, 0.36 + dy * 0.28, dz * 0.28);
      spike.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx, dy, dz));
      group.add(spike);
    }
  } else if (desc.shape === 'rock') {
    const p1 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.64, 0), matMain);
    p1.position.y = 0.62;
    const p2 = new THREE.Mesh(new THREE.IcosahedronGeometry(0.38, 0), new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.7, metalness: 0.2 }));
    p2.position.set(0.36, 0.36, 0.16);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.78, 0.16, 24), new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.5 }));
    base.position.y = 0.08;
    group.add(base, p1, p2);
  } else if (desc.shape === 'paper') {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.78, 0.16, 24), new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.5 }));
    base.position.y = 0.08;
    const sheet = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.0, 0.09), matMain);
    sheet.position.y = 0.68;
    sheet.rotation.x = -0.18;
    const seal = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.12, 16), new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.3, metalness: 0.7 }));
    seal.rotation.x = Math.PI / 2;
    seal.position.set(0, 0.54, 0.09);
    group.add(base, sheet, seal);
  } else if (desc.shape === 'scissors') {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.78, 0.16, 24), new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.5 }));
    base.position.y = 0.08;
    const bMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.18, metalness: 0.9 });
    const b1 = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.05, 0.08), bMat);
    b1.position.y = 0.7;
    b1.rotation.z = 0.38;
    const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.05, 0.08), bMat);
    b2.position.y = 0.7;
    b2.rotation.z = -0.38;
    const pivot = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.16, 16), new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.3, metalness: 0.6 }));
    pivot.rotation.x = Math.PI / 2;
    pivot.position.y = 0.58;
    group.add(base, b1, b2, pivot);
  } else if (desc.shape === 'orb') {
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(desc.w * 0.42, desc.w * 0.48, 0.18, 20), new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.5 }));
    pedestal.position.y = 0.09;
    const orb = new THREE.Mesh(new THREE.SphereGeometry(desc.w * 0.36, 24, 18), matMain);
    orb.position.y = 0.54;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(desc.w * 0.44, 0.04, 10, 28), new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.25, metalness: 0.8 }));
    ring.rotation.x = Math.PI / 2.6;
    ring.position.y = 0.54;
    group.add(pedestal, orb, ring);
  } else if (desc.shape === 'minerBot') {
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(desc.w * 0.72, 0.46, desc.d * 0.72),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.45, metalness: 0.45 })
    );
    body.position.y = 0.25;
    const helmet = new THREE.Mesh(
      new THREE.SphereGeometry(desc.w * 0.36, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.25, metalness: 0.55, emissive: 0xb45309, emissiveIntensity: 0.35 })
    );
    helmet.position.y = 0.48;
    const lamp = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.08, 0.14, 12),
      new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xfacc15, emissiveIntensity: 0.9 })
    );
    lamp.rotation.x = Math.PI / 2;
    lamp.position.set(0, 0.58, desc.d * 0.3);
    group.add(body, helmet, lamp);
  } else if (desc.shape === 'goldNugget') {
    const ore = new THREE.Mesh(
      new THREE.DodecahedronGeometry(desc.w * 0.32, 0),
      new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.2, metalness: 0.85, emissive: 0xca8a04, emissiveIntensity: 0.35 })
    );
    ore.position.y = 0.34;
    group.add(ore);
  } else if (desc.shape === 'diamondGem') {
    const gem = new THREE.Mesh(
      new THREE.OctahedronGeometry(desc.w * 0.36, 0),
      new THREE.MeshStandardMaterial({ color: 0x22d3ee, roughness: 0.1, metalness: 0.9, emissive: 0x0891b2, emissiveIntensity: 0.55 })
    );
    gem.position.y = 0.44;
    group.add(gem);
  } else if (desc.shape === 'aircraftJet') {
    const hullMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.2, metalness: 0.75, emissive: 0x0284c7, emissiveIntensity: 0.35 });
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.9, 6), hullMat);
    nose.rotation.x = -Math.PI / 2;
    nose.position.set(0, 0.42, -0.08);
    const wings = new THREE.Mesh(new THREE.BoxGeometry(desc.w * 1.15, 0.07, 0.44), hullMat);
    wings.position.set(0, 0.38, 0.06);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.28, 0.28), new THREE.MeshStandardMaterial({ color: 0xf43f5e, roughness: 0.3 }));
    tail.position.set(0, 0.54, 0.26);
    const thruster = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xf97316, emissiveIntensity: 0.95 }));
    thruster.position.set(0, 0.4, 0.4);
    group.add(nose, wings, tail, thruster);
  } else if (desc.shape === 'enemyDrone') {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(desc.w * 0.32, 0.09, 10, 20),
      new THREE.MeshStandardMaterial({ color: 0xf43f5e, roughness: 0.3, metalness: 0.65, emissive: 0xbe123c, emissiveIntensity: 0.45 })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.38;
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), matMain);
    core.position.y = 0.42;
    group.add(ring, core);
  } else if (desc.shape === 'shieldStar') {
    const star = new THREE.Mesh(
      new THREE.OctahedronGeometry(desc.w * 0.28, 0),
      new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.15, metalness: 0.8, emissive: 0xeab308, emissiveIntensity: 0.7 })
    );
    star.position.y = 0.42;
    group.add(star);
  } else {
    const h = desc.height ?? 0.32;
    const baseRim = new THREE.Mesh(
      new THREE.BoxGeometry(desc.w, h * 0.42, desc.d),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.55, metalness: 0.35 })
    );
    baseRim.position.y = h * 0.21;
    const hexBg = `#${desc.color.toString(16).padStart(6, '0')}`;
    const tex = desc.label ? makeLabelTexture(desc.label, hexBg, '#F8FAFC', maxAniso) : null;
    const topMat = tex
      ? new THREE.MeshStandardMaterial({ map: tex, roughness: 0.25, metalness: 0.2 })
      : matMain;
    const topCap = new THREE.Mesh(
      new THREE.BoxGeometry(desc.w * 0.92, h * 0.68, desc.d * 0.92),
      [matMain, matMain, topMat, matMain, topMat, matMain]
    );
    topCap.position.y = h * 0.42 + h * 0.34;
    topCap.castShadow = true;
    topCap.receiveShadow = true;
    group.add(baseRim, topCap);
    if (desc.flip) {
      group.rotation.x = desc.flip;
    }
  }

  group.position.set(desc.x, desc.y ?? 0, desc.z);
  return group;
}

export const ThreeGameArena: React.FC<ThreeGameArenaProps> = ({ game, onScore }) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneObjectsRef = useRef<{
    stageGroup: THREE.Group;
    maxAniso: number;
    requestRender: () => void;
    hitTargets: THREE.Object3D[];
  } | null>(null);

  const cfg = game.variantConfig;
  const snackMode = Boolean(cfg.snackMode);
  const [expanded, setExpanded] = useState(false);
  const [turnSec, setTurnSec] = useState(30);
  const [hudText, setHudText] = useState<string>(`3D Engine Ready — ${game.title}`);
  const [score, setScore] = useState<number>(0);
  const [textInput, setTextInput] = useState<string>('');
  const [crossDownInput, setCrossDownInput] = useState<string>('');
  const [flagMode, setFlagMode] = useState<boolean>(false);
  const [cells, setCells] = useState<CellDescriptor[]>([]);

  // --- Classic Engines ---
  const [tttState, setTttState] = useState<{ board: string[]; turn: 'X' | 'O'; winner: string | null }>(() => {
    const sz = Number(cfg.size || 3);
    return { board: Array(sz * sz).fill(' '), turn: 'X', winner: null };
  });

  const [snakeStepCount, setSnakeStepCount] = useState<number>(1);
  const [snakeCmdInput, setSnakeCmdInput] = useState<string>('');
  const snakeGrid = Math.min(13, Math.max(9, Number(cfg.grid || 11)));
  const snakeWrap = Boolean(cfg.wrap);

  const [snakeState, setSnakeState] = useState<{
    body: Array<[number, number]>;
    dir: [number, number];
    food: [number, number];
    over: boolean;
  }>(() => ({
    body: [[4, 4], [3, 4], [2, 4]],
    dir: [1, 0],
    food: [Math.min(snakeGrid - 2, 8), 4],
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

  // --- New 3D Engine States: Football, Dice Casino, Spelling, Words Cross ---
  const [footballState, setFootballState] = useState<{
    round: number;
    maxRounds: number;
    goals: number;
    saves: number;
    keeperZone: number;
    ballZone: number | null;
    finished: boolean;
  }>(() => ({
    round: 1,
    maxRounds: Number(cfg.rounds || 5),
    goals: 0,
    saves: 0,
    keeperZone: 2,
    ballZone: null,
    finished: false,
  }));

  const [diceState, setDiceState] = useState<{
    chips: number;
    wager: number;
    d1: number;
    d2: number;
    spinAngle: number;
  }>(() => ({
    chips: Number(cfg.startChips || 500),
    wager: Number(cfg.minBet || 50),
    d1: 3,
    d2: 4,
    spinAngle: 0,
  }));

  const [spellingState, setSpellingState] = useState<{
    lang: string;
    word: string;
    hint: string;
    languageLabel: string;
    scrambled: string;
    revealedCount: number;
  }>(() => {
    const lang = String(cfg.lang || 'world');
    const bank = getWordsForLanguage(lang);
    const pick = bank[Math.floor(Math.random() * bank.length)];
    const chars = pick.word.split('').sort(() => Math.random() - 0.5).join('');
    return {
      lang,
      word: pick.word,
      hint: pick.hint,
      languageLabel: pick.language,
      scrambled: chars === pick.word ? pick.word.split('').reverse().join('') : chars,
      revealedCount: 1,
    };
  });

  const [wordCrossState, setWordCrossState] = useState<{
    lang: string;
    puzzle: ReturnType<typeof pickCrosswordForLanguage>;
    acrossSolved: boolean;
    downSolved: boolean;
  }>(() => {
    const lang = String(cfg.lang || 'world');
    return {
      lang,
      puzzle: pickCrosswordForLanguage(lang),
      acrossSolved: false,
      downSolved: false,
    };
  });

  // --- Gold Rush Miner 3D State ---
  const minerSize = Math.min(7, Math.max(5, Number(cfg.size || 6)));
  const minerTarget = Number(cfg.target || 200);
  const makeMiner3D = useCallback(() => {
    const sz = minerSize;
    const total = sz * sz;
    const grid: Array<'rock' | 'gold' | 'diamond' | 'bomb' | 'empty'> = Array(total).fill('rock');
    const dug = Array(total).fill(false);
    grid[0] = 'empty';
    dug[0] = true;
    const idxs = Array.from({ length: total - 1 }, (_, i) => i + 1).sort(() => Math.random() - 0.5);
    let ptr = 0;
    const bombs = Number(cfg.bombs || 5);
    for (let i = 0; i < Math.min(bombs, Math.floor(total * 0.28)) && ptr < idxs.length; i++, ptr++) grid[idxs[ptr]] = 'bomb';
    for (let i = 0; i < 3 && ptr < idxs.length; i++, ptr++) grid[idxs[ptr]] = 'diamond';
    for (let i = 0; i < Math.max(7, Math.floor(total * 0.35)) && ptr < idxs.length; i++, ptr++) grid[idxs[ptr]] = 'gold';
    return { grid, dug, pos: [0, 0] as [number, number], gold: 0, lives: 3, over: false, won: false };
  }, [cfg.bombs, minerSize]);
  const [miner3D, setMiner3D] = useState(makeMiner3D);

  // --- Sky Striker Aircraft 3D State ---
  const airLanes = 7;
  const airRowsCount = 6;
  const makeAirRow3D = useCallback((): Array<'empty' | 'drone' | 'bomber' | 'star'> => {
    const r: Array<'empty' | 'drone' | 'bomber' | 'star'> = Array(airLanes).fill('empty');
    const cols = Array.from({ length: airLanes }, (_, i) => i).sort(() => Math.random() - 0.5);
    const count = 2 + (Math.random() < 0.45 ? 1 : 0);
    for (let i = 0; i < count; i++) r[cols[i]] = Math.random() < 0.25 ? 'bomber' : 'drone';
    if (Math.random() < 0.28) r[cols[count]] = 'star';
    return r;
  }, []);
  const makeAir3D = useCallback(() => {
    const rows: Array<Array<'empty' | 'drone' | 'bomber' | 'star'>> = Array.from({ length: airRowsCount }, (_, r) =>
      r < 2 ? makeAirRow3D() : Array(airLanes).fill('empty')
    );
    return {
      rows,
      jetCol: Math.floor(airLanes / 2),
      shields: Number(cfg.shields || 3),
      wavesLeft: Number(cfg.waves || 10),
      wave: 1,
      laserCol: null as number | null,
      over: false,
      won: false,
    };
  }, [cfg.shields, cfg.waves, makeAirRow3D]);
  const [air3D, setAir3D] = useState(makeAir3D);

  const reportScore = useCallback(
    (next: number) => {
      setScore(next);
      onScore(next);
    },
    [onScore]
  );

  const resetTurnTimer = useCallback(() => {
    setTurnSec(30);
  }, []);

  const nextSpellingWord = useCallback((langId: string) => {
    const bank = getWordsForLanguage(langId);
    const pick = bank[Math.floor(Math.random() * bank.length)];
    const chars = pick.word.split('').sort(() => Math.random() - 0.5).join('');
    setSpellingState({
      lang: langId,
      word: pick.word,
      hint: pick.hint,
      languageLabel: pick.language,
      scrambled: chars === pick.word ? pick.word.split('').reverse().join('') : chars,
      revealedCount: 1,
    });
    setTextInput('');
    setTurnSec(30);
  }, []);

  const kickFootballZone = useCallback(
    (zoneId: number) => {
      if (footballState.finished) return;
      const skill = Number(cfg.keeperSkill || 0.45);
      const dive = Math.random() < skill ? zoneId : Math.floor(Math.random() * 5) + 1;
      const scored = zoneId !== dive;
      const nextGoals = scored ? footballState.goals + 1 : footballState.goals;
      const nextSaves = scored ? footballState.saves : footballState.saves + 1;
      const done = footballState.round >= footballState.maxRounds;

      if (scored) {
        playTone(760, 0.14);
        reportScore(nextGoals * 120);
        setHudText(`GOOOAL! Corner #${zoneId} beat the keeper (#${dive})!`);
      } else {
        playTone(210, 0.18);
        setHudText(`SAVED! 3D Keeper dove right into corner #${dive}!`);
      }

      setFootballState({
        ...footballState,
        round: done ? footballState.round : footballState.round + 1,
        goals: nextGoals,
        saves: nextSaves,
        keeperZone: dive,
        ballZone: zoneId,
        finished: done,
      });
      resetTurnTimer();
    },
    [cfg.keeperSkill, footballState, reportScore, resetTurnTimer]
  );

  const rollCasinoBet = useCallback(
    (betType: 'low' | '7' | 'high' | 'doubles') => {
      const stake = Math.min(diceState.wager, diceState.chips);
      if (stake <= 0) return;
      const d1 = Math.floor(Math.random() * 6) + 1;
      const d2 = Math.floor(Math.random() * 6) + 1;
      const total = d1 + d2;
      let mult = 0;
      if (betType === 'low' && total >= 2 && total <= 6) mult = 2;
      if (betType === '7' && total === 7) mult = 4;
      if (betType === 'high' && total >= 8 && total <= 12) mult = 2;
      if (betType === 'doubles' && d1 === d2) mult = 5;

      const delta = mult > 0 ? stake * (mult - 1) : -stake;
      const nextChips = Math.max(0, diceState.chips + delta);
      if (mult > 0) {
        playTone(780, 0.14);
        reportScore(nextChips);
        setHudText(`3D Dice ${d1} + ${d2} = ${total}! ${betType.toUpperCase()} wins ${mult}x (+${delta} chips)`);
      } else {
        playTone(220, 0.14);
        setHudText(`3D Dice ${d1} + ${d2} = ${total}. House collects ${stake} chips.`);
      }
      setDiceState((prev) => ({
        ...prev,
        chips: nextChips,
        d1,
        d2,
        spinAngle: prev.spinAngle + 0.35,
      }));
      resetTurnTimer();
    },
    [diceState.chips, diceState.wager, reportScore, resetTurnTimer]
  );

  const stepMiner3D = useCallback(
    (dx: number, dy: number) => {
      resetTurnTimer();
      setMiner3D((prev) => {
        if (prev.over || prev.won) return prev;
        const nx = Math.max(0, Math.min(minerSize - 1, prev.pos[0] + dx));
        const ny = Math.max(0, Math.min(minerSize - 1, prev.pos[1] + dy));
        if (nx === prev.pos[0] && ny === prev.pos[1]) return prev;
        const nextGrid = [...prev.grid];
        const nextDug = [...prev.dug];
        const idx = ny * minerSize + nx;
        let nextGold = prev.gold;
        let nextLives = prev.lives;
        if (!nextDug[idx]) {
          nextDug[idx] = true;
          const item = nextGrid[idx];
          nextGrid[idx] = 'empty';
          if (item === 'gold') {
            nextGold += 25;
            playTone(720, 0.1);
            reportScore(nextGold);
            setHudText(`3D Gold Vein! +25 (${nextGold}/${minerTarget})`);
          } else if (item === 'diamond') {
            nextGold += 60;
            playTone(900, 0.14);
            reportScore(nextGold);
            setHudText(`3D Diamond Core! +60 (${nextGold}/${minerTarget})`);
          } else if (item === 'bomb') {
            nextLives -= 1;
            playTone(170, 0.25);
            setHudText(`3D Boom Trap! ${nextLives} lives left.`);
          } else {
            nextGold += 5;
            playTone(430, 0.05);
            reportScore(nextGold);
          }
        }
        const won = nextGold >= minerTarget;
        const over = nextLives <= 0;
        if (won) setHudText(`3D Motherlode Cleared! ${nextGold} Gold!`);
        if (over) setHudText('3D Shaft Collapsed! Click Restart.');
        return { grid: nextGrid, dug: nextDug, pos: [nx, ny], gold: nextGold, lives: nextLives, over, won };
      });
    },
    [minerSize, minerTarget, reportScore, resetTurnTimer]
  );

  const actAir3D = useCallback(
    (action: { type: 'move'; delta: number } | { type: 'lane'; lane: number } | { type: 'fire' }) => {
      resetTurnTimer();
      setAir3D((prev) => {
        if (prev.over || prev.won) return prev;
        const rows = prev.rows.map((r) => [...r]);
        let jetCol = prev.jetCol;
        let shields = prev.shields;
        let wavesLeft = prev.wavesLeft;
        let wave = prev.wave;
        let laserCol: number | null = null;
        let gained = 0;

        if (action.type === 'move') {
          jetCol = Math.max(0, Math.min(airLanes - 1, jetCol + action.delta));
        } else if (action.type === 'lane') {
          jetCol = Math.max(0, Math.min(airLanes - 1, action.lane));
          laserCol = jetCol;
        } else {
          laserCol = jetCol;
        }

        if (laserCol !== null) {
          playTone(840, 0.09);
          for (let r = rows.length - 1; r >= 0; r--) {
            if (rows[r][jetCol] === 'drone' || rows[r][jetCol] === 'bomber') {
              gained = rows[r][jetCol] === 'bomber' ? 70 : 40;
              rows[r][jetCol] = 'empty';
              setHudText(`3D ${gained === 70 ? 'Bomber' : 'Drone'} Blasted! +${gained}`);
              break;
            }
          }
        }

        const bottom = rows[rows.length - 1][jetCol];
        if (bottom === 'drone' || bottom === 'bomber') {
          shields = Math.max(0, shields - 1);
          playTone(170, 0.24);
          setHudText(`Hull Collision! Shields: ${shields}`);
        } else if (bottom === 'star') {
          shields = Math.min(4, shields + 1);
          gained += 50;
          playTone(940, 0.14);
          setHudText('3D Shield Star Collected! +50 & +1 Shield');
        }

        rows.pop();
        if (wavesLeft > 0) {
          rows.unshift(makeAirRow3D());
          wavesLeft -= 1;
          wave += 1;
        } else {
          rows.unshift(Array(airLanes).fill('empty'));
        }

        if (gained > 0) reportScore(score + gained);
        const over = shields <= 0;
        const won = !over && wavesLeft <= 0 && !rows.some((rw) => rw.some((c) => c === 'drone' || c === 'bomber'));
        if (won) {
          reportScore(score + gained + shields * 100);
          setHudText('3D Skies Secured! Mission Victory!');
        } else if (over) {
          setHudText('3D Jet Shot Down! Click Restart.');
        }

        return { rows, jetCol, shields, wavesLeft, wave, laserCol, over, won };
      });
    },
    [makeAirRow3D, reportScore, resetTurnTimer, score]
  );

  // 30-second quick-play timeout ticker
  const timeoutActionRef = useRef<() => void>(() => {});
  useEffect(() => {
    timeoutActionRef.current = () => {
      if (game.engine === 'football' && !footballState.finished) {
        kickFootballZone(Math.floor(Math.random() * 5) + 1);
      } else if (game.engine === 'dicecasino' && diceState.chips > 0) {
        rollCasinoBet('7');
      } else if (game.engine === 'spelling') {
        playTone(240, 0.12);
        setHudText(`30s Timeout! Answer was ${spellingState.word} (${spellingState.languageLabel}). New word!`);
        nextSpellingWord(spellingState.lang);
      } else if (game.engine === 'wordcross') {
        playTone(240, 0.12);
        setWordCrossState((prev) => ({
          ...prev,
          puzzle: pickCrosswordForLanguage(prev.lang),
          acrossSolved: false,
          downSolved: false,
        }));
        setHudText('30s Timeout! Fresh Words Cross loaded.');
      } else {
        setHudText(`30s Quick-Play clock refreshed — keep playing ${game.title}!`);
      }
    };
  }, [diceState.chips, footballState.finished, game.engine, game.title, kickFootballZone, nextSpellingWord, rollCasinoBet, spellingState.lang, spellingState.languageLabel, spellingState.word]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setTurnSec((prev) => {
        if (prev <= 1) {
          timeoutActionRef.current();
          return 30;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Build 3D Descriptors whenever game state updates
  useEffect(() => {
    const out: CellDescriptor[] = [];

    if (game.engine === 'football') {
      // Striped pitch turf pads
      for (let r = 0; r < 3; r++) {
        out.push({
          id: `turf-${r}`,
          label: '',
          color: r % 2 === 0 ? 0x15803d : 0x166534,
          x: 0,
          z: -2 + r * 2.2,
          w: 7.4,
          d: 2.1,
          height: 0.12,
          shape: 'box',
        });
      }
      // 3D Goalpost & Net
      out.push({
        id: 'goal-frame',
        label: '',
        color: 0xf8fafc,
        x: 0,
        z: -2.4,
        w: 5.8,
        d: 1.2,
        shape: 'goalFrame',
      });
      // 3D Diving Goalkeeper
      const keeperCoords: Record<number, [number, number]> = {
        1: [-1.9, -2.0],
        2: [0, -2.0],
        3: [1.9, -2.0],
        4: [-1.9, -1.7],
        5: [1.9, -1.7],
      };
      const [kx, kz] = keeperCoords[footballState.keeperZone] || [0, -2.0];
      out.push({
        id: 'keeper',
        label: '',
        color: 0xf59e0b,
        x: kx,
        z: kz,
        w: 0.9,
        d: 0.9,
        shape: 'keeper',
      });
      // 3D Soccer Ball
      const ballCoords: Record<number, [number, number, number]> = {
        1: [-1.9, 1.4, -2.2],
        2: [0, 1.4, -2.2],
        3: [1.9, 1.4, -2.2],
        4: [-1.9, 0.15, -2.2],
        5: [1.9, 0.15, -2.2],
      };
      const [bx, by, bz] = footballState.ballZone ? ballCoords[footballState.ballZone] : [0, 0, 2.2];
      out.push({
        id: 'football-ball',
        label: '',
        color: 0xffffff,
        x: bx,
        y: by,
        z: bz,
        w: 0.8,
        d: 0.8,
        shape: 'footballBall',
      });
      // 5 Clickable 3D Aim Plinths
      const zones = [
        { id: 1, label: '1 · TL', x: -2.1, z: 0.2 },
        { id: 2, label: '2 · TC', x: 0, z: 0.2 },
        { id: 3, label: '3 · TR', x: 2.1, z: 0.2 },
        { id: 4, label: '4 · BL', x: -1.4, z: 1.6 },
        { id: 5, label: '5 · BR', x: 1.4, z: 1.6 },
      ];
      zones.forEach((z) => {
        out.push({
          id: `shoot-${z.id}`,
          label: z.label,
          color: footballState.ballZone === z.id ? 0xf59e0b : 0x059669,
          emissive: 0x064e3b,
          x: z.x,
          z: z.z,
          w: 1.45,
          d: 1.0,
          height: 0.36,
          shape: 'box',
          onActivate: () => kickFootballZone(z.id),
        });
      });
    } else if (game.engine === 'dicecasino') {
      // Emerald felt casino base
      out.push({
        id: 'casino-table',
        label: '',
        color: 0x064e3b,
        x: 0,
        z: -0.4,
        w: 7.4,
        d: 4.8,
        height: 0.18,
        shape: 'box',
      });
      // Twin 3D Pipped Dice Cubes
      out.push({
        id: 'dice-1',
        label: '',
        color: 0xffffff,
        x: -1.15,
        z: -1.1,
        w: 1.35,
        d: 1.35,
        diceVal: diceState.d1,
        spinAngle: diceState.spinAngle,
        shape: 'dice',
      });
      out.push({
        id: 'dice-2',
        label: '',
        color: 0xffffff,
        x: 1.15,
        z: -1.1,
        w: 1.35,
        d: 1.35,
        diceVal: diceState.d2,
        spinAngle: -diceState.spinAngle,
        shape: 'dice',
      });
      // 4 Clickable 3D Casino Betting Plinths
      const bets: Array<{ key: 'low' | '7' | 'high' | 'doubles'; label: string; color: number; x: number }> = [
        { key: 'low', label: 'LOW 2x', color: 0x0284c7, x: -2.4 },
        { key: '7', label: 'LUCKY 7 4x', color: 0xd97706, x: -0.8 },
        { key: 'high', label: 'HIGH 2x', color: 0x4f46e5, x: 0.8 },
        { key: 'doubles', label: 'DOUBLES 5x', color: 0x059669, x: 2.4 },
      ];
      bets.forEach((b) => {
        out.push({
          id: `bet-${b.key}`,
          label: b.label,
          color: b.color,
          emissive: 0x111827,
          x: b.x,
          z: 1.35,
          w: 1.4,
          d: 1.15,
          height: 0.42,
          shape: 'box',
          onActivate: () => rollCasinoBet(b.key),
        });
      });
    } else if (game.engine === 'spelling') {
      const w = spellingState.word;
      const gap = Math.min(1.12, 6.8 / Math.max(4, w.length));
      const offset = ((w.length - 1) * gap) / 2;
      for (let i = 0; i < w.length; i++) {
        const revealed = i < spellingState.revealedCount;
        out.push({
          id: `spell-cube-${i}`,
          label: revealed ? w[i] : '?',
          color: revealed ? 0x059669 : 0x1e293b,
          emissive: revealed ? 0x047857 : 0,
          x: i * gap - offset,
          z: -0.35,
          w: gap * 0.84,
          d: gap * 0.84,
          height: revealed ? 1.05 : 0.72,
          shape: 'spellingCube',
        });
      }
    } else if (game.engine === 'wordcross') {
      const p = wordCrossState.puzzle;
      const rows = Math.max(p.across.row + 1, p.down.row + p.down.word.length);
      const cols = Math.max(p.across.col + p.across.word.length, p.down.col + 1);
      const gap = Math.min(0.95, 6.2 / Math.max(rows, cols));
      const offX = ((cols - 1) * gap) / 2;
      const offZ = ((rows - 1) * gap) / 2;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const onA = r === p.across.row && c >= p.across.col && c < p.across.col + p.across.word.length;
          const onD = c === p.down.col && r >= p.down.row && r < p.down.row + p.down.word.length;
          if (!onA && !onD) continue;
          const ch = onA ? p.across.word[c - p.across.col] : p.down.word[r - p.down.row];
          const solved = (onA && wordCrossState.acrossSolved) || (onD && wordCrossState.downSolved);
          const inter = onA && onD;
          out.push({
            id: `wc-${r}-${c}`,
            label: solved ? ch : inter ? '✦' : '?',
            color: solved ? 0x059669 : inter ? 0xd97706 : 0x334155,
            emissive: solved ? 0x047857 : inter ? 0x92400e : 0,
            x: c * gap - offX,
            z: r * gap - offZ - 0.35,
            w: gap * 0.88,
            d: gap * 0.88,
            height: solved ? 0.82 : inter ? 0.65 : 0.45,
            shape: 'spellingCube',
          });
        }
      }
    } else if (game.engine === 'tictactoe') {
      const sz = Number(cfg.size || 3);
      const winLen = Number(cfg.winLen || sz);
      const gap = sz > 3 ? 1.25 : 1.6;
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
            w: gap * 0.88,
            d: gap * 0.88,
            height: 0.24,
            shape: val === 'X' ? 'xPiece' : val === 'O' ? 'oPiece' : 'box',
            onActivate: () => {
              if (tttState.winner || val !== ' ') return;
              const next = [...tttState.board];
              next[idx] = 'X';
              playTone(540, 0.08);
              resetTurnTimer();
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
      const grid = snakeGrid;
      const gap = grid > 11 ? 0.64 : grid > 9 ? 0.7 : 0.78;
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
            height: isBody ? 0.42 : 0.16,
            shape: isHead ? 'snakeHead' : isFood ? (snackMode ? 'snackBurger' : 'apple') : 'box',
          });
        }
      }
    } else if (game.engine === '2048') {
      const sz = Number(cfg.size || 4);
      const gap = 1.24;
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
          height: v === 0 ? 0.18 : Math.min(1.05, 0.32 + Math.log2(v) * 0.09),
          shape: 'box',
        });
      });
    } else if (game.engine === 'minesweeper') {
      const sz = Math.round(Math.sqrt(mineBoard.length));
      const gap = 0.94;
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
          height: cell.open ? 0.16 : 0.4,
          shape: cell.open && cell.mine ? 'mine' : 'box',
          onActivate: () => {
            if (cell.open) return;
            resetTurnTimer();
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
      const gap = 1.24;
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
          height: shown ? 0.38 : 0.24,
          shape: 'box',
          onActivate: () => {
            if (card.open || card.matched || memPickRef.current.length >= 2) return;
            resetTurnTimer();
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
      const coords: Array<[number, number]> = [[-1.15, -1.15], [1.15, -1.15], [-1.15, 1.15], [1.15, 1.15]];
      for (let i = 0; i < 4; i++) {
        const active = simonState.activePad === i;
        out.push({
          id: `sim-${i}`,
          label: `PAD ${i + 1}`,
          color: colors[i],
          emissive: active ? colors[i] : 0,
          x: coords[i][0],
          z: coords[i][1],
          w: 1.85,
          d: 1.85,
          height: active ? 0.65 : 0.36,
          shape: 'box',
          onActivate: () => {
            resetTurnTimer();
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
        { name: 'Rock', shape: 'rock', color: 0x64748b, x: -2.1 },
        { name: 'Paper', shape: 'paper', color: 0xf8fafc, x: 0 },
        { name: 'Scissors', shape: 'scissors', color: 0x38bdf8, x: 2.1 },
      ];
      choices.forEach((ch) => {
        out.push({
          id: `rps-${ch.name}`,
          label: ch.name,
          color: ch.color,
          x: ch.x,
          z: 0.4,
          w: 1.6,
          d: 1.6,
          shape: ch.shape,
          onActivate: () => {
            resetTurnTimer();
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
      const coords: Array<[number, number]> = [[-1.65, -1.05], [1.65, -1.05], [-1.65, 1.05], [1.65, 1.05]];
      coords.forEach(([x, z], idx) => {
        const isTarget = idx === quizState.answerIdx;
        out.push({
          id: `react-${idx}`,
          label: '',
          color: isTarget ? 0x10b981 : 0x334155,
          emissive: isTarget ? 0x059669 : 0,
          x,
          z,
          w: 1.45,
          d: 1.45,
          shape: 'orb',
          onActivate: () => {
            resetTurnTimer();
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
      const coords: Array<[number, number]> = [[-1.55, -0.95], [1.55, -0.95], [-1.55, 0.95], [1.55, 0.95]];
      quizState.options.forEach((opt, idx) => {
        out.push({
          id: `quiz-${idx}`,
          label: opt,
          color: [0x0f766e, 0x0284c7, 0x4f46e5, 0x7c3aed][idx % 4],
          x: coords[idx][0],
          z: coords[idx][1],
          w: 2.35,
          d: 1.35,
          height: 0.48,
          shape: 'box',
          onActivate: () => {
            resetTurnTimer();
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
    } else if (game.engine === 'miner') {
      const gap = minerSize > 6 ? 0.92 : 1.05;
      const off = ((minerSize - 1) * gap) / 2;
      for (let r = 0; r < minerSize; r++) {
        for (let c = 0; c < minerSize; c++) {
          const idx = r * minerSize + c;
          const isPlayer = miner3D.pos[0] === c && miner3D.pos[1] === r;
          const isDug = miner3D.dug[idx];
          const cell = miner3D.grid[idx];
          const revealAll = miner3D.over || miner3D.won;
          const shape = isPlayer
            ? 'minerBot'
            : !isDug && revealAll && cell === 'diamond'
            ? 'diamondGem'
            : !isDug && revealAll && cell === 'gold'
            ? 'goldNugget'
            : !isDug && revealAll && cell === 'bomb'
            ? 'mine'
            : 'box';
          out.push({
            id: `mnr-${r}-${c}`,
            label: isPlayer ? '' : isDug ? '' : '⛏',
            color: isPlayer ? 0xf59e0b : isDug ? 0x0f172a : 0x78350f,
            emissive: isPlayer ? 0xd97706 : 0,
            x: c * gap - off,
            z: r * gap - off,
            w: gap * 0.88,
            d: gap * 0.88,
            height: isDug ? 0.14 : 0.44,
            shape,
            onActivate: () => {
              const dx = Math.sign(c - miner3D.pos[0]);
              const dy = Math.sign(r - miner3D.pos[1]);
              if (Math.abs(c - miner3D.pos[0]) >= Math.abs(r - miner3D.pos[1]) && dx !== 0) {
                stepMiner3D(dx, 0);
              } else if (dy !== 0) {
                stepMiner3D(0, dy);
              }
            },
          });
        }
      }
    } else if (game.engine === 'aircraft') {
      const gapX = 0.95;
      const gapZ = 0.86;
      const offX = ((airLanes - 1) * gapX) / 2;
      for (let r = 0; r < airRowsCount; r++) {
        for (let c = 0; c < airLanes; c++) {
          const cell = air3D.rows[r][c];
          const isLaser = air3D.laserCol === c && cell === 'empty';
          out.push({
            id: `air-${r}-${c}`,
            label: '',
            color: cell === 'bomber' ? 0x9333ea : cell === 'drone' ? 0xe11d48 : cell === 'star' ? 0xfacc15 : isLaser ? 0x06b6d4 : 0x0f172a,
            emissive: isLaser ? 0x0891b2 : 0,
            x: c * gapX - offX,
            z: (r - 2.6) * gapZ,
            w: gapX * 0.82,
            d: gapZ * 0.82,
            height: 0.16,
            shape: cell === 'drone' || cell === 'bomber' ? 'enemyDrone' : cell === 'star' ? 'shieldStar' : 'box',
            onActivate: () => actAir3D({ type: 'lane', lane: c }),
          });
        }
      }
      for (let c = 0; c < airLanes; c++) {
        const isJet = c === air3D.jetCol;
        out.push({
          id: `jet-lane-${c}`,
          label: isJet ? '' : String(c + 1),
          color: isJet ? 0x0ea5e9 : 0x1e293b,
          emissive: isJet ? 0x0284c7 : 0,
          x: c * gapX - offX,
          z: 3.1,
          w: gapX * 0.86,
          d: gapZ * 0.86,
          height: 0.24,
          shape: isJet ? 'aircraftJet' : 'box',
          onActivate: () => actAir3D({ type: 'lane', lane: c }),
        });
      }
    } else {
      const word = quizState.targetWord || 'CLOUD';
      const tries = quizState.tries || [];
      const latest = tries[tries.length - 1] || '';
      const gap = 1.15;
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
          w: 0.96,
          d: 0.96,
          height: revealed ? 0.88 : 0.56,
          shape: 'spellingCube',
        });
      }
    }

    setCells(out);
  }, [
    game.engine,
    cfg,
    snackMode,
    tttState,
    snakeState,
    grid2048,
    mineBoard,
    flagMode,
    memCards,
    simonState,
    rpsState,
    quizState,
    footballState,
    diceState,
    spellingState,
    wordCrossState,
    miner3D,
    minerSize,
    stepMiner3D,
    air3D,
    actAir3D,
    score,
    reportScore,
    resetTurnTimer,
    kickFootballZone,
    rollCasinoBet,
  ]);

  const moveSnake = useCallback((dx: number, dy: number, steps = 1) => {
    resetTurnTimer();
    setSnakeState((prev) => {
      if (prev.over) return prev;
      const grid = snakeGrid;
      let body = prev.body;
      let food = prev.food;
      let totalBonus = 0;
      let crashed = false;
      const clampedSteps = Math.max(1, Math.min(20, steps));

      for (let step = 0; step < clampedSteps; step++) {
        let nx = body[0][0] + dx;
        let ny = body[0][1] + dy;
        if (snakeWrap) {
          nx = (nx + grid) % grid;
          ny = (ny + grid) % grid;
        } else if (nx < 0 || nx >= grid || ny < 0 || ny >= grid) {
          crashed = true;
          break;
        }
        if (body.some(([bx, by]) => bx === nx && by === ny)) {
          crashed = true;
          break;
        }
        const nextBody: Array<[number, number]> = [[nx, ny], ...body];
        if (nx === food[0] && ny === food[1]) {
          totalBonus += 25;
          food = [Math.floor(Math.random() * grid), Math.floor(Math.random() * grid)];
        } else {
          nextBody.pop();
        }
        body = nextBody;
      }

      if (crashed) {
        playTone(180, 0.25);
        setHudText(snackMode ? '3D Snack Rush Over! Click Restart.' : '3D Serpent Game Over! Click Restart.');
        return { ...prev, body, food, over: true };
      }

      if (totalBonus > 0) {
        playTone(680, 0.08);
        reportScore(score + totalBonus);
        setHudText(snackMode ? `Snack devoured! Score: ${score + totalBonus}` : `Yum! Score: ${score + totalBonus}`);
      } else {
        setHudText(`Moved ${clampedSteps} step${clampedSteps > 1 ? 's' : ''} (${grid}×${grid} 3D arena)`);
      }

      return { body, dir: [dx, dy], food, over: false };
    });
  }, [reportScore, resetTurnTimer, score, snackMode, snakeGrid, snakeWrap]);

  const slide2048 = useCallback((dir: 'up' | 'down' | 'left' | 'right') => {
    resetTurnTimer();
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
  }, [cfg, reportScore, resetTurnTimer, score]);

  useEffect(() => {
    if (game.engine !== 'snake' && game.engine !== '2048' && game.engine !== 'miner' && game.engine !== 'aircraft') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const k = e.key.toLowerCase();
      if (game.engine === 'aircraft') {
        if (k === 'arrowleft' || k === 'a') { e.preventDefault(); actAir3D({ type: 'move', delta: -1 }); }
        else if (k === 'arrowright' || k === 'd') { e.preventDefault(); actAir3D({ type: 'move', delta: 1 }); }
        else if (k === ' ' || k === 'enter' || k === 'arrowup' || k === 'w') { e.preventDefault(); actAir3D({ type: 'fire' }); }
        return;
      }
      if (k === 'arrowup' || k === 'w') {
        e.preventDefault();
        if (game.engine === 'snake') moveSnake(0, -1);
        else if (game.engine === 'miner') stepMiner3D(0, -1);
        else slide2048('up');
      } else if (k === 'arrowdown' || k === 's') {
        e.preventDefault();
        if (game.engine === 'snake') moveSnake(0, 1);
        else if (game.engine === 'miner') stepMiner3D(0, 1);
        else slide2048('down');
      } else if (k === 'arrowleft' || k === 'a') {
        e.preventDefault();
        if (game.engine === 'snake') moveSnake(-1, 0);
        else if (game.engine === 'miner') stepMiner3D(-1, 0);
        else slide2048('left');
      } else if (k === 'arrowright' || k === 'd') {
        e.preventDefault();
        if (game.engine === 'snake') moveSnake(1, 0);
        else if (game.engine === 'miner') stepMiner3D(1, 0);
        else slide2048('right');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [actAir3D, game.engine, moveSnake, slide2048, stepMiner3D]);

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
    renderer.toneMappingExposure = 1.18;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(container.clientWidth || 720, container.clientHeight || 540);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x060913);
    scene.fog = new THREE.FogExp2(0x060913, 0.025);

    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(
      44,
      (container.clientWidth || 720) / (container.clientHeight || 540),
      0.1,
      100
    );
    camera.position.set(0, 5.8, 6.6);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI / 2.1;
    controls.minDistance = 4;
    controls.maxDistance = 16;

    const hemi = new THREE.HemisphereLight(0x93c5fd, 0x0f172a, 0.95);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfffbeb, 2.4);
    keyLight.position.set(5, 10, 6);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.left = -7;
      keyLight.shadow.camera.right = 7;
      keyLight.shadow.camera.top = 7;
      keyLight.shadow.camera.bottom = -7;
      keyLight.shadow.bias = -0.0005;
    }
    scene.add(keyLight);

    const rimEmerald = new THREE.DirectionalLight(0x10b981, 1.15);
    rimEmerald.position.set(-6, 5, -5);
    scene.add(rimEmerald);

    const rimGold = new THREE.DirectionalLight(0xf59e0b, 0.65);
    rimGold.position.set(6, 4, -6);
    scene.add(rimGold);

    const floor = new THREE.Mesh(
      new THREE.CylinderGeometry(8.8, 9.4, 0.28, 48),
      new THREE.MeshStandardMaterial({ color: 0x0b1220, roughness: 0.7, metalness: 0.25 })
    );
    floor.position.y = -0.14;
    floor.receiveShadow = true;
    scene.add(floor);

    const neonRim = new THREE.Mesh(
      new THREE.TorusGeometry(8.8, 0.06, 12, 64),
      new THREE.MeshStandardMaterial({ color: 0x10b981, emissive: 0x059669, emissiveIntensity: 0.75, roughness: 0.2 })
    );
    neonRim.rotation.x = Math.PI / 2;
    neonRim.position.y = 0.02;
    scene.add(neonRim);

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
      const w = container.clientWidth || 720;
      const h = container.clientHeight || 540;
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
    resetTurnTimer();

    if (game.engine === 'spelling') {
      const clean = val.replace(/[^A-Z]/g, '');
      if (clean === spellingState.word) {
        const pts = 100 + turnSec * 3;
        playTone(760, 0.14);
        reportScore(score + pts);
        setHudText(`Correct "${spellingState.word}" (${spellingState.languageLabel})! +${pts} pts`);
        nextSpellingWord(spellingState.lang);
      } else {
        playTone(240, 0.12);
        setTextInput('');
        setSpellingState((prev) => ({
          ...prev,
          revealedCount: Math.min(prev.word.length - 1, prev.revealedCount + 1),
        }));
        setHudText(`Not quite! Extra 3D letter cube revealed (${spellingState.languageLabel}).`);
      }
      return;
    }

    if (game.engine === 'wordcross') {
      const clean = val.replace(/[^A-Z]/g, '');
      if (clean === wordCrossState.puzzle.across.word) {
        playTone(760, 0.14);
        reportScore(score + 100);
        setTextInput('');
        const nextDownDone = wordCrossState.downSolved;
        if (nextDownDone) {
          setHudText(`Crossword Cleared! Loading fresh puzzle...`);
          setWordCrossState((prev) => ({
            ...prev,
            puzzle: pickCrosswordForLanguage(prev.lang),
            acrossSolved: false,
            downSolved: false,
          }));
        } else {
          setHudText(`ACROSS unlocked (${clean})!`);
          setWordCrossState((prev) => ({ ...prev, acrossSolved: true }));
        }
      } else {
        playTone(240, 0.12);
        setHudText(`Across word is ${wordCrossState.puzzle.across.word.length} letters — try again!`);
      }
      return;
    }

    setTextInput('');
    if (game.engine === 'wordle' || game.engine === 'hangman') {
      const nextTries = [...(quizState.tries || []), val];
      const won =
        game.engine === 'wordle'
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

  const submitCrossDown = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = crossDownInput.trim().toUpperCase().replace(/[^A-Z]/g, '');
    if (!clean) return;
    resetTurnTimer();
    if (clean === wordCrossState.puzzle.down.word) {
      playTone(760, 0.14);
      reportScore(score + 100);
      setCrossDownInput('');
      if (wordCrossState.acrossSolved) {
        setHudText('Crossword Cleared! Loading fresh puzzle...');
        setWordCrossState((prev) => ({
          ...prev,
          puzzle: pickCrosswordForLanguage(prev.lang),
          acrossSolved: false,
          downSolved: false,
        }));
      } else {
        setHudText(`DOWN unlocked (${clean})!`);
        setWordCrossState((prev) => ({ ...prev, downSolved: true }));
      }
    } else {
      playTone(240, 0.12);
      setHudText(`Down word is ${wordCrossState.puzzle.down.word.length} letters — try again!`);
    }
  };

  return (
    <div className="w-full flex flex-col gap-3">
      <div
        className={`relative w-full rounded-xl overflow-hidden border border-slate-800 bg-slate-950 transition-all ${
          expanded ? 'h-[76vh]' : 'h-[520px] sm:h-[580px]'
        }`}
      >
        <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

        {/* Clean Top HUD Bar (No overlap on narrow screens, no backdrop-blur over WebGL) */}
        <div className="absolute top-2.5 inset-x-2.5 flex items-center justify-between gap-2 pointer-events-none">
          <div className="min-w-0 flex-1 max-w-[58%] sm:max-w-[65%] px-2.5 py-1.5 rounded-lg bg-slate-900/95 border border-slate-700 text-xs text-slate-100 truncate">
            <span className="font-bold text-emerald-400">3D</span> · {hudText}
          </div>

          <div className="shrink-0 flex items-center gap-1.5 pointer-events-auto">
            <div
              className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-slate-900/95 border text-xs font-mono font-bold tabular-nums pointer-events-none ${
                turnSec <= 8 ? 'border-rose-500 text-rose-400' : 'border-slate-700 text-emerald-400'
              }`}
            >
              <Timer className="w-3.5 h-3.5" />
              {turnSec}s
            </div>
            <div className="px-2.5 py-1.5 rounded-lg bg-slate-900/95 border border-slate-700 text-xs font-mono font-bold text-white pointer-events-none tabular-nums whitespace-nowrap">
              Score: {score}
            </div>
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="p-1.5 rounded-lg bg-slate-900/95 border border-slate-700 text-slate-200 hover:border-emerald-500 cursor-pointer"
              title={expanded ? 'Compact 3D view' : 'Expand 3D arena'}
            >
              {expanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Bottom Interactive Dock inside 3D Viewport */}
        {(game.engine === 'snake' || game.engine === '2048') && (
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex flex-wrap items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900/95 border border-slate-700 max-w-[95%]">
            {game.engine === 'snake' && (
              <div className="flex items-center gap-1 mr-1 border-r border-slate-700 pr-2">
                {[1, 2, 3, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setSnakeStepCount(n)}
                    className={`px-2 py-1 rounded text-[11px] font-mono font-bold cursor-pointer ${
                      snakeStepCount === n ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    ×{n}
                  </button>
                ))}
              </div>
            )}
            {(['left', 'up', 'down', 'right'] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => {
                  if (game.engine === 'snake') {
                    if (d === 'up') moveSnake(0, -1, snakeStepCount);
                    else if (d === 'down') moveSnake(0, 1, snakeStepCount);
                    else if (d === 'left') moveSnake(-1, 0, snakeStepCount);
                    else moveSnake(1, 0, snakeStepCount);
                  } else {
                    slide2048(d);
                  }
                }}
                className="px-3 py-1.5 rounded bg-slate-800 hover:bg-emerald-600 text-xs font-bold text-white uppercase cursor-pointer"
              >
                {d}{game.engine === 'snake' && snakeStepCount > 1 ? ` ×${snakeStepCount}` : ''}
              </button>
            ))}
            {game.engine === 'snake' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = snakeCmdInput.trim().toLowerCase().replace(/×/g, 'x');
                  const match = clean.match(/^(up|down|left|right|u|d|l|r)(?:[x*\s](\d+))?$/);
                  if (match) {
                    const count = match[2] ? Number(match[2]) : snakeStepCount;
                    const k = match[1];
                    if (k === 'up' || k === 'u') moveSnake(0, -1, count);
                    else if (k === 'down' || k === 'd') moveSnake(0, 1, count);
                    else if (k === 'left' || k === 'l') moveSnake(-1, 0, count);
                    else moveSnake(1, 0, count);
                    setSnakeCmdInput('');
                  }
                }}
                className="flex items-center gap-1 ml-1"
              >
                <input
                  type="text"
                  value={snakeCmdInput}
                  onChange={(e) => setSnakeCmdInput(e.target.value)}
                  placeholder="up×3"
                  className="w-20 px-2 py-1 rounded bg-slate-800 border border-slate-700 text-xs font-mono text-white placeholder:text-slate-400"
                />
                <button
                  type="submit"
                  className="px-2 py-1 rounded bg-emerald-600 text-[11px] font-bold text-white cursor-pointer"
                >
                  Go
                </button>
              </form>
            )}
            {game.engine === 'snake' && snakeState.over && (
              <button
                type="button"
                onClick={() => {
                  setSnakeState({
                    body: [[4, 4], [3, 4], [2, 4]],
                    dir: [1, 0],
                    food: [Math.min(snakeGrid - 2, 8), 4],
                    over: false,
                  });
                  resetTurnTimer();
                  setHudText(`3D Snake restarted (${snakeGrid}×${snakeGrid})!`);
                }}
                className="px-2.5 py-1 rounded bg-amber-500 text-slate-950 text-[11px] font-bold cursor-pointer"
              >
                Restart
              </button>
            )}
          </div>
        )}

        {game.engine === 'football' && (
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex flex-wrap items-center justify-center gap-2 px-3 py-2 rounded-xl bg-slate-900/95 border border-slate-700 text-xs text-white">
            <span className="font-mono font-bold tabular-nums">
              Kick {Math.min(footballState.round, footballState.maxRounds)}/{footballState.maxRounds} · Goals {footballState.goals} · Saves {footballState.saves}
            </span>
            {footballState.finished && (
              <button
                type="button"
                onClick={() => {
                  setFootballState({
                    round: 1,
                    maxRounds: Number(cfg.rounds || 5),
                    goals: 0,
                    saves: 0,
                    keeperZone: 2,
                    ballZone: null,
                    finished: false,
                  });
                  resetTurnTimer();
                  setHudText('New 3D Penalty Shootout started! Click a target pad 1–5.');
                }}
                className="px-3 py-1 rounded bg-emerald-600 font-bold cursor-pointer"
              >
                New Shootout
              </button>
            )}
          </div>
        )}

        {game.engine === 'dicecasino' && (
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex flex-wrap items-center justify-center gap-2 px-3 py-2 rounded-xl bg-slate-900/95 border border-slate-700 text-xs text-white">
            <span className="font-mono font-bold text-amber-400 tabular-nums">
              Chips: {diceState.chips}
            </span>
            {[Number(cfg.minBet || 50), Number(cfg.minBet || 50) * 2, Number(cfg.minBet || 50) * 4].map((amt) => (
              <button
                key={amt}
                type="button"
                onClick={() => setDiceState((p) => ({ ...p, wager: amt }))}
                className={`px-2 py-1 rounded font-mono font-bold cursor-pointer ${
                  diceState.wager === amt ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-200'
                }`}
              >
                Bet {amt}
              </button>
            ))}
            {diceState.chips <= 0 && (
              <button
                type="button"
                onClick={() => {
                  setDiceState({ chips: Number(cfg.startChips || 500), wager: Number(cfg.minBet || 50), d1: 3, d2: 4, spinAngle: 0 });
                  resetTurnTimer();
                }}
                className="px-3 py-1 rounded bg-emerald-600 font-bold cursor-pointer"
              >
                Rebuy Chips
              </button>
            )}
          </div>
        )}

        {game.engine === 'spelling' && (
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 w-[94%] max-w-2xl flex flex-col gap-2 px-3.5 py-2.5 rounded-xl bg-slate-900/95 border border-slate-700 text-white">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-emerald-400">
                {spellingState.languageLabel} · Clue: {spellingState.hint} ({spellingState.word.length} letters)
              </span>
              <select
                value={spellingState.lang}
                onChange={(e) => nextSpellingWord(e.target.value)}
                className="px-2 py-1 rounded bg-slate-800 border border-slate-600 text-xs text-white"
              >
                {WORLD_LANGUAGES.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1">
                {spellingState.scrambled.split('').map((ch, idx) => (
                  <button
                    key={`${ch}-${idx}`}
                    type="button"
                    onClick={() => setTextInput((t) => t + ch)}
                    className="w-7 h-7 rounded bg-slate-800 hover:bg-emerald-600 border border-slate-600 font-bold text-xs cursor-pointer"
                  >
                    {ch}
                  </button>
                ))}
              </div>
              <form onSubmit={submitText} className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={textInput}
                  onChange={(e) => setTextInput(e.target.value.toUpperCase())}
                  placeholder="Spell word..."
                  className="w-32 px-2.5 py-1 rounded bg-slate-800 text-xs font-mono uppercase text-white border border-slate-600 focus:outline-none focus:border-emerald-500"
                />
                <button type="submit" className="px-3 py-1 rounded bg-emerald-600 text-xs font-bold cursor-pointer">
                  Spell
                </button>
                <button
                  type="button"
                  onClick={() => nextSpellingWord(spellingState.lang)}
                  className="px-2 py-1 rounded bg-slate-800 border border-slate-600 text-xs cursor-pointer"
                >
                  Skip
                </button>
              </form>
            </div>
          </div>
        )}

        {game.engine === 'wordcross' && (
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 w-[95%] max-w-2xl flex flex-col gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-900/95 border border-slate-700 text-white text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-amber-400">
                {wordCrossState.puzzle.title} ({wordCrossState.puzzle.language})
              </span>
              <div className="flex items-center gap-1">
                {(['world', 'nigeria'] as const).map((lk) => (
                  <button
                    key={lk}
                    type="button"
                    onClick={() => {
                      setWordCrossState({ lang: lk, puzzle: pickCrosswordForLanguage(lk), acrossSolved: false, downSolved: false });
                      resetTurnTimer();
                    }}
                    className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                      wordCrossState.lang === lk ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {lk === 'nigeria' ? 'Nigeria Mix' : 'World Mix'}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <form onSubmit={submitText} className="flex items-center gap-1.5">
                <input
                  type="text"
                  disabled={wordCrossState.acrossSolved}
                  value={textInput}
                  onChange={(e) => setTextInput(e.target.value.toUpperCase())}
                  placeholder={wordCrossState.acrossSolved ? wordCrossState.puzzle.across.word : `Across: ${wordCrossState.puzzle.across.clue}`}
                  className="flex-1 min-w-0 px-2 py-1 rounded bg-slate-800 border border-slate-600 font-mono uppercase text-white"
                />
                {!wordCrossState.acrossSolved && (
                  <button type="submit" className="px-2.5 py-1 rounded bg-emerald-600 font-bold cursor-pointer">
                    Across
                  </button>
                )}
              </form>
              <form onSubmit={submitCrossDown} className="flex items-center gap-1.5">
                <input
                  type="text"
                  disabled={wordCrossState.downSolved}
                  value={crossDownInput}
                  onChange={(e) => setCrossDownInput(e.target.value.toUpperCase())}
                  placeholder={wordCrossState.downSolved ? wordCrossState.puzzle.down.word : `Down: ${wordCrossState.puzzle.down.clue}`}
                  className="flex-1 min-w-0 px-2 py-1 rounded bg-slate-800 border border-slate-600 font-mono uppercase text-white"
                />
                {!wordCrossState.downSolved && (
                  <button type="submit" className="px-2.5 py-1 rounded bg-indigo-600 font-bold cursor-pointer">
                    Down
                  </button>
                )}
              </form>
            </div>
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

        {game.engine === 'miner' && (
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex flex-wrap items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900/95 border border-slate-700 text-xs text-white max-w-[95%]">
            <span className="font-mono font-bold text-amber-400 mr-1">
              Gold {miner3D.gold}/{minerTarget} · ❤️{miner3D.lives}
            </span>
            {([
              { label: 'Left', dx: -1, dy: 0 },
              { label: 'Up', dx: 0, dy: -1 },
              { label: 'Down', dx: 0, dy: 1 },
              { label: 'Right', dx: 1, dy: 0 },
            ] as const).map((d) => (
              <button
                key={d.label}
                type="button"
                onClick={() => stepMiner3D(d.dx, d.dy)}
                className="px-2.5 py-1 rounded bg-slate-800 hover:bg-amber-600 font-bold uppercase cursor-pointer"
              >
                {d.label}
              </button>
            ))}
            {(miner3D.over || miner3D.won) && (
              <button
                type="button"
                onClick={() => {
                  setMiner3D(makeMiner3D());
                  resetTurnTimer();
                }}
                className="px-3 py-1 rounded bg-emerald-600 font-bold cursor-pointer"
              >
                Restart Mine
              </button>
            )}
          </div>
        )}

        {game.engine === 'aircraft' && (
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex flex-wrap items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900/95 border border-slate-700 text-xs text-white max-w-[95%]">
            <span className="font-mono font-bold text-sky-400 mr-1">
              Wave {air3D.wave} · 🛡️{air3D.shields}
            </span>
            <button
              type="button"
              onClick={() => actAir3D({ type: 'move', delta: -1 })}
              className="px-2.5 py-1 rounded bg-slate-800 hover:bg-sky-600 font-bold uppercase cursor-pointer"
            >
              Left
            </button>
            <button
              type="button"
              onClick={() => actAir3D({ type: 'fire' })}
              className="px-3 py-1 rounded bg-rose-600 hover:bg-rose-500 font-extrabold uppercase cursor-pointer"
            >
              Fire Laser
            </button>
            <button
              type="button"
              onClick={() => actAir3D({ type: 'move', delta: 1 })}
              className="px-2.5 py-1 rounded bg-slate-800 hover:bg-sky-600 font-bold uppercase cursor-pointer"
            >
              Right
            </button>
            {(air3D.over || air3D.won) && (
              <button
                type="button"
                onClick={() => {
                  setAir3D(makeAir3D());
                  resetTurnTimer();
                }}
                className="px-3 py-1 rounded bg-emerald-600 font-bold cursor-pointer"
              >
                New Sortie
              </button>
            )}
          </div>
        )}
      </div>

      <p className="text-xs text-slate-500 dark:text-slate-400 text-center">
        Drag to orbit the 3D arena · Scroll to zoom · Click 3D tiles, dice, goal corners, or cubes directly · 30s Quick-Play clock active
      </p>
    </div>
  );
};
