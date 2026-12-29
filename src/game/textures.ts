import * as THREE from 'three';

export interface PbrMaterialMaps {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  metalnessMap?: THREE.CanvasTexture;
  emissiveMap?: THREE.CanvasTexture;
}

export interface ProceduralTexturePack {
  asphalt: THREE.CanvasTexture;
  asphaltNormal: THREE.CanvasTexture;
  asphaltRoughness: THREE.CanvasTexture;
  sidewalk: THREE.CanvasTexture;
  sidewalkNormal: THREE.CanvasTexture;
  sidewalkRoughness: THREE.CanvasTexture;
  sand: THREE.CanvasTexture;
  sandNormal: THREE.CanvasTexture;
  sandRoughness: THREE.CanvasTexture;
  woodPier: THREE.CanvasTexture;
  woodPierNormal: THREE.CanvasTexture;
  woodPierRoughness: THREE.CanvasTexture;
  concrete: THREE.CanvasTexture;
  concreteNormal: THREE.CanvasTexture;
  rubble: THREE.CanvasTexture;
  rubbleNormal: THREE.CanvasTexture;
  suitNormal: THREE.CanvasTexture;
  suitRoughness: THREE.CanvasTexture;
  scorchDecal: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  softGlow: THREE.CanvasTexture;
  smokePuff: THREE.CanvasTexture;
  sunHalo: THREE.CanvasTexture;
  facadeArtDeco: THREE.CanvasTexture[];
  facadeArtDecoMaps: PbrMaterialMaps[];
  facadeGlass: THREE.CanvasTexture[];
  facadeGlassMaps: PbrMaterialMaps[];
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  maxAnisotropy: number,
  repeatX = 1,
  repeatY = 1,
  srgb = true,
  wrap = true,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  if (wrap) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
  }
  tex.anisotropy = Math.min(16, Math.max(1, maxAnisotropy));
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Deterministic PRNG for consistent crisp procedural textures across sessions. */
function makeRng(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Converts a grayscale heightfield canvas into a tangent-space normal map via Sobel filtering. */
function heightToNormalCanvas(src: HTMLCanvasElement, strength = 2.0): HTMLCanvasElement {
  const w = src.width;
  const h = src.height;
  const srcCtx = src.getContext('2d')!;
  const srcData = srcCtx.getImageData(0, 0, w, h).data;
  const [out, outCtx] = makeCanvas(w, h);
  const outImg = outCtx.createImageData(w, h);
  const dst = outImg.data;

  const sample = (x: number, y: number): number => {
    const cx = ((x % w) + w) % w;
    const cy = ((y % h) + h) % h;
    return srcData[(cy * w + cx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + 1);

      const idx = (y * w + x) * 4;
      dst[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round((invLen * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }
  outCtx.putImageData(outImg, 0, 0);
  return out;
}

function createArtDecoFacadeMaps(
  baseHex: string,
  trimHex: string,
  accentHex: string,
  seed: number,
  maxAniso: number,
  track: (t: THREE.CanvasTexture) => THREE.CanvasTexture,
): PbrMaterialMaps {
  const S = 512;
  const rng = makeRng(seed);
  const [c, ctx] = makeCanvas(S, S);
  const [hc, hctx] = makeCanvas(S, S); // height
  const [rc, rctx] = makeCanvas(S, S); // roughness (white=rough matte, dark=glossy glass)
  const [ec, ectx] = makeCanvas(S, S); // emissive

  // Base stucco wall + subtle vertical weathering gradient
  const wallGrad = ctx.createLinearGradient(0, 0, 0, S);
  wallGrad.addColorStop(0, baseHex);
  wallGrad.addColorStop(0.85, baseHex);
  wallGrad.addColorStop(1, 'rgba(60,48,48,0.22)');
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, S, S);
  ctx.fillStyle = wallGrad;
  ctx.fillRect(0, 0, S, S);

  hctx.fillStyle = '#a8a8a8';
  hctx.fillRect(0, 0, S, S);
  rctx.fillStyle = '#c8c8c8'; // stucco roughness ~0.78
  rctx.fillRect(0, 0, S, S);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, S, S);

  // Fine stucco plaster aggregate grain & height relief
  for (let i = 0; i < 6500; i++) {
    const x = rng() * S;
    const y = rng() * S;
    const a = rng() * 0.065;
    const bright = rng() > 0.5;
    ctx.fillStyle = bright ? `rgba(255,255,255,${a})` : `rgba(38,26,28,${a})`;
    ctx.fillRect(x, y, 2, 2);
    const hv = bright ? 182 : 148;
    hctx.fillStyle = `rgb(${hv},${hv},${hv})`;
    hctx.fillRect(x, y, 2, 2);
  }

  // Horizontal Art Deco frieze bands & recessed reveals
  ctx.fillStyle = trimHex;
  ctx.fillRect(0, 0, S, 20);
  ctx.fillRect(0, S - 24, S, 24);
  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 20, S, 8);
  hctx.fillStyle = '#e6e6e6';
  hctx.fillRect(0, 0, S, 20);
  hctx.fillRect(0, S - 24, S, 24);
  rctx.fillStyle = '#9e9e9e';
  rctx.fillRect(0, 0, S, 22);
  rctx.fillRect(0, S - 24, S, 24);

  // Subtle geometric Art Deco chevron frieze
  ctx.fillStyle = accentHex;
  ctx.globalAlpha = 0.55;
  for (let x = 0; x < S; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, S - 26);
    ctx.lineTo(x + 16, S - 36);
    ctx.lineTo(x + 32, S - 26);
    ctx.lineTo(x + 28, S - 22);
    ctx.lineTo(x + 16, S - 30);
    ctx.lineTo(x + 4, S - 22);
    ctx.closePath();
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Vertical pilasters with subtle edge shadows
  for (let x = 0; x <= S; x += 128) {
    ctx.fillStyle = 'rgba(20,16,24,0.16)';
    ctx.fillRect(x - 10, 0, 20, S);
    ctx.fillStyle = trimHex;
    ctx.fillRect(x - 7, 0, 14, S);
    hctx.fillStyle = '#ededed';
    hctx.fillRect(x - 7, 0, 14, S);
  }

  // Detailed recessed windows (4 cols × 4 rows) with blinds, interior rooms & sky reflections
  const cols = 4;
  const rows = 4;
  const padX = 28;
  const padY = 34;
  const cellW = S / cols;
  const cellH = S / rows;

  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const wx = col * cellW + padX;
      const wy = r * cellH + padY;
      const ww = cellW - padX * 2;
      const wh = cellH - padY * 1.45;

      // Deep recessed jamb AO shadow
      ctx.fillStyle = 'rgba(18, 22, 34, 0.34)';
      ctx.fillRect(wx - 4, wy - 4, ww + 8, wh + 10);

      // Height recessed inside window cavity
      hctx.fillStyle = '#242424';
      hctx.fillRect(wx, wy, ww, wh);
      // Glossy low roughness on glass pane
      rctx.fillStyle = '#181818';
      rctx.fillRect(wx, wy, ww, wh);

      const lit = rng() < 0.36;
      const grad = ctx.createLinearGradient(wx, wy, wx, wy + wh);
      if (lit) {
        const warm = rng() > 0.25;
        if (warm) {
          grad.addColorStop(0, '#fff0c8');
          grad.addColorStop(0.55, '#ffbe72');
          grad.addColorStop(1, '#c86a42');
          ectx.fillStyle = '#ffbe6a';
        } else {
          grad.addColorStop(0, '#c8f8ff');
          grad.addColorStop(0.55, '#68cce8');
          grad.addColorStop(1, '#265c7a');
          ectx.fillStyle = '#6ad4f0';
        }
        ectx.globalAlpha = 0.52 + rng() * 0.42;
        ectx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
        ectx.globalAlpha = 1;
      } else {
        grad.addColorStop(0, '#5a82a2');
        grad.addColorStop(0.5, '#2b4764');
        grad.addColorStop(1, '#142030');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(wx, wy, ww, wh);

      // Subtle interior venetian blind slats / drapes for lived-in depth
      if (rng() < 0.55) {
        ctx.fillStyle = lit ? 'rgba(110,60,25,0.22)' : 'rgba(12,18,28,0.25)';
        const blindH = wh * (0.28 + rng() * 0.35);
        for (let by = wy; by < wy + blindH; by += 5) {
          ctx.fillRect(wx + 1, by, ww - 2, 2);
        }
      }

      // Crisp diagonal sky reflection glint
      ctx.fillStyle = lit ? 'rgba(255,255,240,0.22)' : 'rgba(255,205,175,0.22)';
      ctx.beginPath();
      ctx.moveTo(wx, wy + wh * 0.48);
      ctx.lineTo(wx + ww * 0.68, wy);
      ctx.lineTo(wx + ww * 0.88, wy);
      ctx.lineTo(wx, wy + wh * 0.66);
      ctx.closePath();
      ctx.fill();

      // Mullions & frames
      ctx.fillStyle = trimHex;
      ctx.fillRect(wx + ww * 0.48, wy, 4, wh);
      ctx.fillRect(wx, wy + wh * 0.56, ww, 4);
      hctx.fillStyle = '#cfcfcf';
      hctx.fillRect(wx + ww * 0.48, wy, 4, wh);
      hctx.fillRect(wx, wy + wh * 0.56, ww, 4);
      rctx.fillStyle = '#a0a0a0';
      rctx.fillRect(wx + ww * 0.48, wy, 4, wh);
      rctx.fillRect(wx, wy + wh * 0.56, ww, 4);
      ectx.fillStyle = '#000000';
      ectx.fillRect(wx + ww * 0.48, wy, 4, wh);
      ectx.fillRect(wx, wy + wh * 0.56, ww, 4);

      // Raised eyebrow overhang + sill
      ctx.fillStyle = trimHex;
      ctx.fillRect(wx - 7, wy - 9, ww + 14, 9);
      ctx.fillRect(wx - 5, wy + wh, ww + 10, 6);
      hctx.fillStyle = '#ffffff';
      hctx.fillRect(wx - 7, wy - 9, ww + 14, 9);
      hctx.fillRect(wx - 5, wy + wh, ww + 10, 6);
    }
  }

  return {
    map: track(finalizeTexture(c, maxAniso, 1, 1, true)),
    normalMap: track(finalizeTexture(heightToNormalCanvas(hc, 2.2), maxAniso, 1, 1, false)),
    roughnessMap: track(finalizeTexture(rc, maxAniso, 1, 1, false)),
    emissiveMap: track(finalizeTexture(ec, maxAniso, 1, 1, true)),
  };
}

function createGlassFacadeMaps(
  tintTop: string,
  tintBot: string,
  mullionHex: string,
  warmLights: string,
  seed: number,
  maxAniso: number,
  track: (t: THREE.CanvasTexture) => THREE.CanvasTexture,
): PbrMaterialMaps {
  const S = 512;
  const rng = makeRng(seed);
  const [c, ctx] = makeCanvas(S, S);
  const [hc, hctx] = makeCanvas(S, S);
  const [rc, rctx] = makeCanvas(S, S);
  const [mc, mctx] = makeCanvas(S, S);
  const [ec, ectx] = makeCanvas(S, S);

  const bg = ctx.createLinearGradient(0, 0, 0, S);
  bg.addColorStop(0, tintTop);
  bg.addColorStop(1, tintBot);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, S, S);

  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, S, S);
  rctx.fillStyle = '#181818'; // glossy curtain-wall glass ~0.09 roughness
  rctx.fillRect(0, 0, S, S);
  mctx.fillStyle = '#b8b8b8'; // reflective metallic glass coating
  mctx.fillRect(0, 0, S, S);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, S, S);

  // Subtle floor slab bands + individual glass pane tilt variation (architectural realism!)
  for (let y = 0; y < S; y += 64) {
    // Opaque structural spandrel beam
    ctx.fillStyle = 'rgba(14, 22, 34, 0.56)';
    ctx.fillRect(0, y, S, 13);
    rctx.fillStyle = '#707070';
    rctx.fillRect(0, y, S, 13);
    mctx.fillStyle = '#606060';
    mctx.fillRect(0, y, S, 13);
    hctx.fillStyle = '#b5b5b5';
    hctx.fillRect(0, y, S, 13);

    for (let x = 0; x < S; x += 64) {
      // Per-pane subtle normal warble so skyscrapers catch sky reflections imperfectly like real glass!
      const tilt = 112 + Math.floor(rng() * 34);
      hctx.fillStyle = `rgb(${tilt},${tilt},${tilt})`;
      hctx.fillRect(x + 3, y + 14, 58, 46);

      const roll = rng();
      if (roll < 0.3) {
        // Lit modern office floor interior
        const warm = rng() > 0.28;
        ctx.fillStyle = warm ? warmLights : '#a8ecff';
        ctx.globalAlpha = 0.28 + rng() * 0.36;
        ctx.fillRect(x + 4, y + 15, 56, 44);
        // Ceiling light bar strips inside office
        ctx.fillStyle = '#ffffff';
        ctx.globalAlpha = 0.35;
        ctx.fillRect(x + 10, y + 20, 44, 4);
        ctx.globalAlpha = 1;

        ectx.fillStyle = warm ? '#ffcb78' : '#7ae8ff';
        ectx.globalAlpha = 0.45 + rng() * 0.45;
        ectx.fillRect(x + 4, y + 15, 56, 44);
        ectx.fillStyle = '#ffffff';
        ectx.globalAlpha = 0.72;
        ectx.fillRect(x + 10, y + 20, 44, 4);
        ectx.globalAlpha = 1;
      } else if (roll < 0.65) {
        // Sky reflection tint shift per panel
        ctx.fillStyle = rng() > 0.4 ? 'rgba(255, 206, 178, 0.16)' : 'rgba(120, 198, 255, 0.15)';
        ctx.fillRect(x + 4, y + 15, 56, 44);
      }

      // Subtle diagonal glass glare
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.beginPath();
      ctx.moveTo(x + 4, y + 48);
      ctx.lineTo(x + 42, y + 15);
      ctx.lineTo(x + 56, y + 15);
      ctx.lineTo(x + 4, y + 58);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Crisp metallic curtain-wall mullions
  ctx.fillStyle = mullionHex;
  hctx.fillStyle = '#f2f2f2';
  rctx.fillStyle = '#626262';
  mctx.fillStyle = '#e0e0e0';
  for (let x = 0; x <= S; x += 64) {
    ctx.fillRect(x - 2, 0, 4, S);
    hctx.fillRect(x - 2, 0, 4, S);
    rctx.fillRect(x - 2, 0, 4, S);
    mctx.fillRect(x - 2, 0, 4, S);
    ectx.fillStyle = '#000000';
    ectx.fillRect(x - 2, 0, 4, S);
  }
  for (let y = 0; y <= S; y += 64) {
    ctx.fillRect(0, y - 2, S, 4);
    hctx.fillRect(0, y - 2, S, 4);
    rctx.fillRect(0, y - 2, S, 4);
    mctx.fillRect(0, y - 2, S, 4);
    ectx.fillStyle = '#000000';
    ectx.fillRect(0, y - 2, S, 4);
  }

  return {
    map: track(finalizeTexture(c, maxAniso, 1, 1, true)),
    normalMap: track(finalizeTexture(heightToNormalCanvas(hc, 2.0), maxAniso, 1, 1, false)),
    roughnessMap: track(finalizeTexture(rc, maxAniso, 1, 1, false)),
    metalnessMap: track(finalizeTexture(mc, maxAniso, 1, 1, false)),
    emissiveMap: track(finalizeTexture(ec, maxAniso, 1, 1, true)),
  };
}

export function createProceduralTextures(renderer: THREE.WebGLRenderer): ProceduralTexturePack {
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const created: THREE.CanvasTexture[] = [];
  const track = (t: THREE.CanvasTexture) => {
    created.push(t);
    return t;
  };
  const rng = makeRng(861986);

  // --- Asphalt road grain (512x512 + normal + roughness with tire wear sheen & tar seams) ---
  const [ac, actx] = makeCanvas(512, 512);
  const [ahc, ahctx] = makeCanvas(512, 512);
  const [arc, arctx] = makeCanvas(512, 512);
  actx.fillStyle = '#2d3138';
  actx.fillRect(0, 0, 512, 512);
  ahctx.fillStyle = '#808080';
  ahctx.fillRect(0, 0, 512, 512);
  arctx.fillStyle = '#dcdcdc'; // matte aggregate ~0.86 roughness
  arctx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 24000; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const v = 32 + Math.floor(rng() * 36);
    actx.fillStyle = `rgb(${v},${v + 1},${v + 4})`;
    actx.fillRect(x, y, 2, 2);
    const hv = 95 + Math.floor(rng() * 75);
    ahctx.fillStyle = `rgb(${hv},${hv},${hv})`;
    ahctx.fillRect(x, y, 2, 2);
  }
  // Subtle rubber tire wear tracks (smoother roughness!)
  actx.fillStyle = 'rgba(18, 20, 24, 0.24)';
  actx.fillRect(102, 0, 56, 512);
  actx.fillRect(354, 0, 56, 512);
  arctx.fillStyle = '#929292';
  arctx.fillRect(102, 0, 56, 512);
  arctx.fillRect(354, 0, 56, 512);

  // Subtle damp reflection patches & tar repair seams for GTA V street realism
  for (let i = 0; i < 10; i++) {
    const px = rng() * 512;
    const py = rng() * 512;
    const pr = 22 + rng() * 48;
    const dg = arctx.createRadialGradient(px, py, 2, px, py, pr);
    dg.addColorStop(0, 'rgba(65,65,65,0.58)');
    dg.addColorStop(1, 'rgba(65,65,65,0)');
    arctx.fillStyle = dg;
    arctx.fillRect(px - pr, py - pr, pr * 2, pr * 2);
  }
  actx.strokeStyle = 'rgba(16,17,20,0.45)';
  actx.lineWidth = 2;
  ahctx.strokeStyle = '#383838';
  ahctx.lineWidth = 2;
  for (let i = 0; i < 6; i++) {
    const sx = rng() * 512;
    const sy = rng() * 512;
    actx.beginPath();
    ahctx.beginPath();
    actx.moveTo(sx, sy);
    ahctx.moveTo(sx, sy);
    let cx = sx;
    let cy = sy;
    for (let k = 0; k < 5; k++) {
      cx += (rng() - 0.5) * 44;
      cy += (rng() - 0.5) * 44;
      actx.lineTo(cx, cy);
      ahctx.lineTo(cx, cy);
    }
    actx.stroke();
    ahctx.stroke();
  }

  const asphalt = track(finalizeTexture(ac, maxAniso, 1, 1, true));
  const asphaltNormal = track(finalizeTexture(heightToNormalCanvas(ahc, 2.2), maxAniso, 1, 1, false));
  const asphaltRoughness = track(finalizeTexture(arc, maxAniso, 1, 1, false));

  // --- Sidewalk concrete pavers (512x512 + normal + roughness) ---
  const [sc, sctx] = makeCanvas(512, 512);
  const [shc2, shctx2] = makeCanvas(512, 512);
  const [src2, srctx2] = makeCanvas(512, 512);
  sctx.fillStyle = '#c8bfb2';
  sctx.fillRect(0, 0, 512, 512);
  shctx2.fillStyle = '#c8c8c8';
  shctx2.fillRect(0, 0, 512, 512);
  srctx2.fillStyle = '#d4d4d4';
  srctx2.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 12000; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const a = rng() * 0.085;
    const bright = rng() > 0.5;
    sctx.fillStyle = bright ? `rgba(255,248,236,${a})` : `rgba(74,66,58,${a})`;
    sctx.fillRect(x, y, 2, 2);
    shctx2.fillStyle = bright ? '#e0e0e0' : '#a8a8a8';
    shctx2.fillRect(x, y, 2, 2);
  }
  sctx.strokeStyle = 'rgba(72, 64, 56, 0.42)';
  sctx.lineWidth = 4;
  shctx2.strokeStyle = '#303030';
  shctx2.lineWidth = 5;
  srctx2.strokeStyle = '#f8f8f8';
  srctx2.lineWidth = 5;
  for (let i = 0; i <= 512; i += 128) {
    sctx.beginPath();
    sctx.moveTo(i, 0);
    sctx.lineTo(i, 512);
    sctx.moveTo(0, i);
    sctx.lineTo(512, i);
    sctx.stroke();

    shctx2.beginPath();
    shctx2.moveTo(i, 0);
    shctx2.lineTo(i, 512);
    shctx2.moveTo(0, i);
    shctx2.lineTo(512, i);
    shctx2.stroke();

    srctx2.beginPath();
    srctx2.moveTo(i, 0);
    srctx2.lineTo(i, 512);
    srctx2.moveTo(0, i);
    srctx2.lineTo(512, i);
    srctx2.stroke();
  }
  const sidewalk = track(finalizeTexture(sc, maxAniso, 18, 18, true));
  const sidewalkNormal = track(finalizeTexture(heightToNormalCanvas(shc2, 2.4), maxAniso, 18, 18, false));
  const sidewalkRoughness = track(finalizeTexture(src2, maxAniso, 18, 18, false));

  // --- Wind-rippled Miami beach sand (512x512 + rippled normal + sparkling roughness) ---
  const [sandC, sandCtx] = makeCanvas(512, 512);
  const [sandH, sandHCtx] = makeCanvas(512, 512);
  const [sandR, sandRCtx] = makeCanvas(512, 512);
  sandCtx.fillStyle = '#e7cf9e';
  sandCtx.fillRect(0, 0, 512, 512);
  sandHCtx.fillStyle = '#808080';
  sandHCtx.fillRect(0, 0, 512, 512);
  sandRCtx.fillStyle = '#e8e8e8';
  sandRCtx.fillRect(0, 0, 512, 512);

  // Subtle wind-swept dune ripple bands
  for (let y = 0; y < 512; y += 2) {
    const ripple = Math.sin((y / 512) * Math.PI * 16) * 0.5 + 0.5;
    const hv = Math.round(92 + ripple * 72);
    sandHCtx.fillStyle = `rgb(${hv},${hv},${hv})`;
    sandHCtx.fillRect(0, y, 512, 2);
    sandCtx.fillStyle = ripple > 0.5 ? `rgba(255,244,218,${(ripple - 0.5) * 0.14})` : `rgba(176,142,92,${(0.5 - ripple) * 0.14})`;
    sandCtx.fillRect(0, y, 512, 2);
  }
  for (let i = 0; i < 16000; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const sparkle = rng() > 0.96;
    sandCtx.fillStyle = sparkle
      ? 'rgba(255,252,240,0.62)'
      : rng() > 0.45
        ? 'rgba(255,245,220,0.22)'
        : 'rgba(182,148,96,0.22)';
    sandCtx.fillRect(x, y, 2, 2);
    if (sparkle) {
      sandRCtx.fillStyle = '#555555';
      sandRCtx.fillRect(x, y, 2, 2);
    }
  }
  const sand = track(finalizeTexture(sandC, maxAniso, 6, 12, true));
  const sandNormal = track(finalizeTexture(heightToNormalCanvas(sandH, 1.8), maxAniso, 6, 12, false));
  const sandRoughness = track(finalizeTexture(sandR, maxAniso, 6, 12, false));

  // --- Weathered wooden pier planks (512x512 + normal + roughness) ---
  const [wc, wctx] = makeCanvas(512, 512);
  const [whc, whctx] = makeCanvas(512, 512);
  const [wrc, wrctx] = makeCanvas(512, 512);
  wctx.fillStyle = '#9c7852';
  wctx.fillRect(0, 0, 512, 512);
  whctx.fillStyle = '#c8c8c8';
  whctx.fillRect(0, 0, 512, 512);
  wrctx.fillStyle = '#d8d8d8';
  wrctx.fillRect(0, 0, 512, 512);

  for (let y = 0; y < 512; y += 64) {
    const shade = Math.floor((rng() - 0.5) * 26);
    wctx.fillStyle = `rgb(${156 + shade},${120 + shade},${82 + shade})`;
    wctx.fillRect(0, y, 512, 60);
    // Fine wood grain streaks
    for (let g = 0; g < 18; g++) {
      const gy = y + rng() * 58;
      wctx.fillStyle = rng() > 0.5 ? 'rgba(60,36,18,0.14)' : 'rgba(215,180,136,0.12)';
      wctx.fillRect(0, gy, 512, 2);
      whctx.fillStyle = rng() > 0.5 ? '#a2a2a2' : '#d8d8d8';
      whctx.fillRect(0, gy, 512, 2);
    }
    // Plank groove seam
    wctx.fillStyle = 'rgba(32,18,8,0.72)';
    wctx.fillRect(0, y + 60, 512, 4);
    whctx.fillStyle = '#202020';
    whctx.fillRect(0, y + 60, 512, 4);
    wrctx.fillStyle = '#f8f8f8';
    wrctx.fillRect(0, y + 60, 512, 4);
    // Nail heads
    for (const nx of [24, 256, 488]) {
      wctx.fillStyle = 'rgba(38,34,32,0.75)';
      wctx.fillRect(nx, y + 12, 5, 5);
      wctx.fillRect(nx, y + 44, 5, 5);
    }
  }
  const woodPier = track(finalizeTexture(wc, maxAniso, 6, 1, true));
  const woodPierNormal = track(finalizeTexture(heightToNormalCanvas(whc, 2.5), maxAniso, 6, 1, false));
  const woodPierRoughness = track(finalizeTexture(wrc, maxAniso, 6, 1, false));

  // --- Structural Concrete & Scorched Rubble (256x256 + normal) ---
  const [cc, cctx] = makeCanvas(256, 256);
  const [chc, chctx] = makeCanvas(256, 256);
  cctx.fillStyle = '#9d9891';
  cctx.fillRect(0, 0, 256, 256);
  chctx.fillStyle = '#989898';
  chctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 6500; i++) {
    const x = rng() * 256;
    const y = rng() * 256;
    const v = 122 + Math.floor(rng() * 58);
    cctx.fillStyle = `rgb(${v},${v - 4},${v - 8})`;
    cctx.fillRect(x, y, 2, 2);
    chctx.fillStyle = `rgb(${v},${v},${v})`;
    chctx.fillRect(x, y, 2, 2);
  }
  const concrete = track(finalizeTexture(cc, maxAniso, 2, 2, true));
  const concreteNormal = track(finalizeTexture(heightToNormalCanvas(chc, 2.8), maxAniso, 2, 2, false));

  const [rc, rctx] = makeCanvas(256, 256);
  const [rhc, rhctx] = makeCanvas(256, 256);
  rctx.fillStyle = '#474341';
  rctx.fillRect(0, 0, 256, 256);
  rhctx.fillStyle = '#707070';
  rhctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 5500; i++) {
    const x = rng() * 256;
    const y = rng() * 256;
    const v = 32 + Math.floor(rng() * 72);
    const sz = 2 + Math.floor(rng() * 4);
    rctx.fillStyle = `rgb(${v},${v - 3},${v - 5})`;
    rctx.fillRect(x, y, sz, sz);
    const hv = 30 + Math.floor(rng() * 210);
    rhctx.fillStyle = `rgb(${hv},${hv},${hv})`;
    rhctx.fillRect(x, y, sz, sz);
  }
  const rubble = track(finalizeTexture(rc, maxAniso, 1, 1, true));
  const rubbleNormal = track(finalizeTexture(heightToNormalCanvas(rhc, 3.6), maxAniso, 1, 1, false));

  // --- Hero Suit Micro-Hex Fabric Normal & Roughness Maps (256x256) ---
  const [suH, suHCtx] = makeCanvas(256, 256);
  const [suR, suRCtx] = makeCanvas(256, 256);
  suHCtx.fillStyle = '#707070';
  suHCtx.fillRect(0, 0, 256, 256);
  suRCtx.fillStyle = '#727272';
  suRCtx.fillRect(0, 0, 256, 256);
  const stepX = 16;
  const stepY = 14;
  for (let row = 0; row < 256 / stepY + 2; row++) {
    for (let col = 0; col < 256 / stepX + 2; col++) {
      const cx = col * stepX + (row % 2 === 1 ? stepX * 0.5 : 0);
      const cy = row * stepY;
      suHCtx.fillStyle = '#d8d8d8';
      suHCtx.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
        const px = cx + Math.cos(a) * 6.0;
        const py = cy + Math.sin(a) * 6.0;
        if (k === 0) suHCtx.moveTo(px, py);
        else suHCtx.lineTo(px, py);
      }
      suHCtx.closePath();
      suHCtx.fill();

      suRCtx.fillStyle = '#505050';
      suRCtx.beginPath();
      suRCtx.arc(cx, cy, 4.8, 0, Math.PI * 2);
      suRCtx.fill();
    }
  }
  const suitNormal = track(finalizeTexture(heightToNormalCanvas(suH, 2.2), maxAniso, 3.5, 3.5, false));
  const suitRoughness = track(finalizeTexture(suR, maxAniso, 3.5, 3.5, false));

  // --- Scorched explosion decal ---
  const [dc, dctx] = makeCanvas(256, 256);
  const dg = dctx.createRadialGradient(128, 128, 14, 128, 128, 120);
  dg.addColorStop(0, 'rgba(12,10,10,0.88)');
  dg.addColorStop(0.45, 'rgba(28,22,20,0.58)');
  dg.addColorStop(0.75, 'rgba(42,36,32,0.22)');
  dg.addColorStop(1, 'rgba(42,36,32,0)');
  dctx.fillStyle = dg;
  dctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 42; i++) {
    const a = (i / 42) * Math.PI * 2 + rng() * 0.1;
    const len = 62 + rng() * 58;
    dctx.strokeStyle = `rgba(18,14,12,${0.25 + rng() * 0.35})`;
    dctx.lineWidth = 2 + rng() * 6;
    dctx.beginPath();
    dctx.moveTo(128 + Math.cos(a) * 18, 128 + Math.sin(a) * 18);
    dctx.lineTo(128 + Math.cos(a) * len, 128 + Math.sin(a) * len);
    dctx.stroke();
  }
  const scorchDecal = track(finalizeTexture(dc, maxAniso, 1, 1, true, false));

  // --- Radial contact shadow ---
  const [shc, shctx] = makeCanvas(256, 256);
  const shg = shctx.createRadialGradient(128, 128, 18, 128, 128, 120);
  shg.addColorStop(0, 'rgba(0,0,0,0.68)');
  shg.addColorStop(0.5, 'rgba(0,0,0,0.32)');
  shg.addColorStop(1, 'rgba(0,0,0,0)');
  shctx.fillStyle = shg;
  shctx.fillRect(0, 0, 256, 256);
  const contactShadow = track(new THREE.CanvasTexture(shc));

  // --- Soft additive glow sprite ---
  const [gc, gctx] = makeCanvas(256, 256);
  const gg = gctx.createRadialGradient(128, 128, 4, 128, 128, 124);
  gg.addColorStop(0, 'rgba(255,255,255,1)');
  gg.addColorStop(0.24, 'rgba(255,220,150,0.92)');
  gg.addColorStop(0.54, 'rgba(255,102,42,0.36)');
  gg.addColorStop(1, 'rgba(255,40,10,0)');
  gctx.fillStyle = gg;
  gctx.fillRect(0, 0, 256, 256);
  const softGlow = track(new THREE.CanvasTexture(gc));
  softGlow.colorSpace = THREE.SRGBColorSpace;

  // --- Multi-lobe billowy smoke puff sprite ---
  const [pmc, pmctx] = makeCanvas(256, 256);
  const puffs = [
    [128, 128, 74, 0.72],
    [94, 114, 54, 0.56],
    [164, 122, 56, 0.54],
    [126, 86, 50, 0.52],
    [118, 162, 54, 0.45],
    [156, 154, 48, 0.4],
  ];
  for (const [px, py, pr, alpha] of puffs) {
    const g = pmctx.createRadialGradient(px, py, pr * 0.12, px, py, pr);
    g.addColorStop(0, `rgba(255,255,255,${alpha})`);
    g.addColorStop(0.58, `rgba(220,220,226,${alpha * 0.55})`);
    g.addColorStop(1, 'rgba(180,180,188,0)');
    pmctx.fillStyle = g;
    pmctx.beginPath();
    pmctx.arc(px, py, pr, 0, Math.PI * 2);
    pmctx.fill();
  }
  const smokePuff = track(new THREE.CanvasTexture(pmc));

  // --- Volumetric solar lens halo sprite ---
  const [slc, slctx] = makeCanvas(256, 256);
  const slg = slctx.createRadialGradient(128, 128, 4, 128, 128, 124);
  slg.addColorStop(0, 'rgba(255,252,235,0.82)');
  slg.addColorStop(0.22, 'rgba(255,214,152,0.42)');
  slg.addColorStop(0.55, 'rgba(255,156,112,0.12)');
  slg.addColorStop(1, 'rgba(255,120,80,0)');
  slctx.fillStyle = slg;
  slctx.fillRect(0, 0, 256, 256);
  // Subtle anamorphic streak
  const streak = slctx.createLinearGradient(0, 128, 256, 128);
  streak.addColorStop(0, 'rgba(255,220,175,0)');
  streak.addColorStop(0.5, 'rgba(255,235,195,0.28)');
  streak.addColorStop(1, 'rgba(255,220,175,0)');
  slctx.fillStyle = streak;
  slctx.fillRect(0, 118, 256, 20);
  const sunHalo = track(new THREE.CanvasTexture(slc));
  sunHalo.colorSpace = THREE.SRGBColorSpace;

  // Pastel Art Deco Vice City facades with full PBR maps
  const facadeArtDecoMaps = [
    createArtDecoFacadeMaps('#f4c7c3', '#fff5ee', '#ff6f91', 101, maxAniso, track),
    createArtDecoFacadeMaps('#bfe6dc', '#f6fffd', '#2ec4b6', 202, maxAniso, track),
    createArtDecoFacadeMaps('#f7e3c6', '#fffaf0', '#ff9f43', 303, maxAniso, track),
    createArtDecoFacadeMaps('#eae4d7', '#ffffff', '#38bdf8', 404, maxAniso, track),
    createArtDecoFacadeMaps('#d9c9e8', '#faf5ff', '#f472b6', 505, maxAniso, track),
  ];

  // Sleek Downtown Glass Skyscrapers with full PBR maps
  const facadeGlassMaps = [
    createGlassFacadeMaps('#5487a8', '#1d344e', '#7ba4bd', '#ffe6b3', 606, maxAniso, track),
    createGlassFacadeMaps('#4f7c91', '#1b3143', '#c4d7e0', '#ffd096', 707, maxAniso, track),
    createGlassFacadeMaps('#6788a0', '#24354e', '#89a3b8', '#ffdfab', 808, maxAniso, track),
  ];

  return {
    asphalt,
    asphaltNormal,
    asphaltRoughness,
    sidewalk,
    sidewalkNormal,
    sidewalkRoughness,
    sand,
    sandNormal,
    sandRoughness,
    woodPier,
    woodPierNormal,
    woodPierRoughness,
    concrete,
    concreteNormal,
    rubble,
    rubbleNormal,
    suitNormal,
    suitRoughness,
    scorchDecal,
    contactShadow,
    softGlow,
    smokePuff,
    sunHalo,
    facadeArtDeco: facadeArtDecoMaps.map((m) => m.map),
    facadeArtDecoMaps,
    facadeGlass: facadeGlassMaps.map((m) => m.map),
    facadeGlassMaps,
    dispose: () => {
      created.forEach((t) => t.dispose());
    },
  };
}
