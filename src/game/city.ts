import * as THREE from 'three';
import { WORLD_CONFIG } from './types';
import type { ProceduralTexturePack } from './textures';
import { buildBoatModel } from './entities';

export interface BuildingTier {
  mesh: THREE.Mesh;
  neonBand?: THREE.Mesh;
  localBaseY: number;
  targetY: number;
  currentY: number;
  fallVel: number;
  height: number;
  width: number;
  depth: number;
  hp: number;
  maxHp: number;
  destroyed: boolean;
  damageFlash: number;
  baseColor: THREE.Color;
}

export interface DestructibleBuilding {
  id: number;
  group: THREE.Group;
  x: number;
  z: number;
  width: number;
  depth: number;
  totalHeight: number;
  tiers: BuildingTier[];
  roofCap: THREE.Group | null;
  roofLocalOffsetY: number;
  roofCurrentY: number;
  roofVelY: number;
  roofIntact: boolean;
  rubbleMound: THREE.Mesh;
  style: 'artdeco' | 'glass';
  collapsed: boolean;
  accentHex: number;
}

export interface OceanBoat {
  mesh: THREE.Group;
  angle: number;
  radius: number;
  speed: number;
  hp: number;
  destroyed: boolean;
  centerX: number;
  centerZ: number;
  bobPhase: number;
}

export interface FerrisWheelState {
  root: THREE.Group;
  wheel: THREE.Group;
  x: number;
  y: number;
  z: number;
  radius: number;
  hp: number;
  destroyed: boolean;
  tiltVel: number;
  fallY: number;
}

export interface SkyRing {
  mesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  radius: number;
  cooldown: number;
  baseY: number;
  phase: number;
}

export interface TrafficLightGroup {
  redMat: THREE.MeshBasicMaterial;
  yellowMat: THREE.MeshBasicMaterial;
  greenMat: THREE.MeshBasicMaterial;
  phaseOffset: number;
}

export interface SeagullState {
  root: THREE.Group;
  leftWing: THREE.Mesh;
  rightWing: THREE.Mesh;
  centerX: number;
  centerZ: number;
  radius: number;
  baseY: number;
  angle: number;
  speed: number;
  flapPhase: number;
}

export interface CloudCluster {
  group: THREE.Group;
  speed: number;
  baseX: number;
}

export interface BuiltCity {
  root: THREE.Group;
  buildings: DestructibleBuilding[];
  boats: OceanBoat[];
  palmTrees: THREE.Group[];
  ferrisWheel: FerrisWheelState;
  skyRings: SkyRing[];
  billboards: THREE.Mesh[];
  trafficLights: TrafficLightGroup[];
  seagulls: SeagullState[];
  clouds: CloudCluster[];
  fountainRings: THREE.Mesh[];
  setNightFactor: (factor: number) => void;
  dispose: () => void;
}

export function createSkyDome(): {
  mesh: THREE.Mesh;
  sunDir: THREE.Vector3;
  update: (time: number) => void;
  setPalette: (
    zenith: string,
    mid: string,
    horizon: string,
    sunGlow: string,
    sunDirVec: THREE.Vector3,
    isNight: boolean,
  ) => void;
  dispose: () => void;
} {
  // Golden-hour Miami / Vice City sunset sky direction
  const sunDir = new THREE.Vector3(0.72, 0.24, -0.65).normalize();

  const geo = new THREE.SphereGeometry(950, 32, 20);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uSunDir: { value: sunDir },
      uZenithColor: { value: new THREE.Color('#2c4b8e') },
      uMidColor: { value: new THREE.Color('#e08982') },
      uHorizonColor: { value: new THREE.Color('#f7b58d') },
      uSunGlow: { value: new THREE.Color('#ffefb8') },
      uNightStars: { value: 0.0 },
      uTime: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform vec3 uZenithColor;
      uniform vec3 uMidColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uSunGlow;
      uniform float uNightStars;
      uniform float uTime;
      varying vec3 vDir;

      float hash3(vec3 p) {
        p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }

      float hash2(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }

      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash2(i), hash2(i + vec2(1.0, 0.0)), u.x),
          mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * vnoise(p);
          p *= 2.05;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 d = normalize(vDir);
        vec3 sunD = normalize(uSunDir);
        float h = clamp(d.y, 0.0, 1.0);

        // Rayleigh vertical atmospheric gradient
        vec3 col = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.24, h));
        col = mix(col, uZenithColor, smoothstep(0.18, 0.82, h));

        if (d.y < 0.0) {
          col = mix(uHorizonColor, vec3(0.12, 0.2, 0.34), smoothstep(0.0, -0.35, d.y));
        }

        // Mie forward scattering solar aureole & crisp HDR sun/moon disk
        float sunAmt = max(dot(d, sunD), 0.0);
        float horizonBoost = 1.0 - smoothstep(0.0, 0.48, h);
        col += uSunGlow * pow(sunAmt, 4.0) * (0.28 + 0.25 * horizonBoost);
        col += uSunGlow * pow(sunAmt, 16.0) * 0.42;
        col += vec3(1.0, 0.96, 0.84) * pow(sunAmt, 210.0) * 1.4;
        col += vec3(1.0, 1.0, 0.96) * smoothstep(0.998, 0.9991, sunAmt) * 2.1;

        // Dual-layer twinkling starfield & faint Milky Way band in Night mode
        if (uNightStars > 0.01 && d.y > 0.04) {
          float milky = pow(max(0.0, 1.0 - abs(d.x * 0.7 - d.y * 0.5 + d.z * 0.35)), 4.0);
          col += vec3(0.09, 0.11, 0.22) * milky * smoothstep(0.04, 0.3, d.y) * uNightStars;
          vec3 grid1 = floor(d * 260.0);
          float s1 = hash3(grid1);
          if (s1 > 0.992) {
            float tw = 0.75 + 0.25 * sin(uTime * 2.8 + s1 * 120.0);
            col += vec3(0.92, 0.96, 1.0) * smoothstep(0.04, 0.28, d.y) * tw * uNightStars;
          }
          vec3 grid2 = floor(d * 140.0);
          float s2 = hash3(grid2);
          if (s2 > 0.995) {
            col += vec3(1.0, 0.92, 0.82) * smoothstep(0.06, 0.32, d.y) * 1.3 * uNightStars;
          }
        }

        // Drifting volumetric FBM cirrus & sunlit cumulus cloud deck
        if (d.y > 0.015) {
          vec2 skyUv = d.xz / (d.y + 0.18) * 1.25 + vec2(uTime * 0.008, uTime * 0.003);
          float cloudN = fbm(skyUv);
          float cloudMask = smoothstep(0.46, 0.82, cloudN) * smoothstep(0.015, 0.18, d.y) * (1.0 - smoothstep(0.62, 0.98, d.y));
          // Silver/gold forward-scattered rim lining toward sun
          float rim = pow(sunAmt, 3.0) * 0.55 + 0.15;
          vec3 cloudCol = mix(uMidColor * 1.08, mix(uSunGlow, vec3(1.0), 0.55), rim);
          if (uNightStars > 0.5) cloudCol = mix(vec3(0.14, 0.13, 0.26), vec3(0.32, 0.22, 0.44), rim * 0.6);
          col = mix(col, cloudCol, cloudMask * (0.48 - uNightStars * 0.22));
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = -10;
  return {
    mesh,
    sunDir,
    update: (time: number) => {
      mat.uniforms.uTime.value = time;
    },
    setPalette: (zenith, mid, horizon, sunGlow, sunDirVec, isNight) => {
      mat.uniforms.uZenithColor.value.set(zenith);
      mat.uniforms.uMidColor.value.set(mid);
      mat.uniforms.uHorizonColor.value.set(horizon);
      mat.uniforms.uSunGlow.value.set(sunGlow);
      sunDir.copy(sunDirVec).normalize();
      mat.uniforms.uSunDir.value.copy(sunDir);
      mat.uniforms.uNightStars.value = isNight ? 1.0 : 0.0;
    },
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}

/** Zero-dependency geometry merger for non-indexed or indexed BufferGeometries with matching position/normal/uv attributes. */
function mergeSimpleGeometries(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalVerts = 0;
  const nonIndexed: THREE.BufferGeometry[] = [];
  for (const raw of geos) {
    const g = raw.index ? raw.toNonIndexed() : raw;
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    nonIndexed.push(g);
    totalVerts += g.getAttribute('position').count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  let offset = 0;
  for (const g of nonIndexed) {
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    const n = g.getAttribute('normal') as THREE.BufferAttribute;
    positions.set(p.array as Float32Array, offset);
    normals.set(n.array as Float32Array, offset);
    offset += p.count * 3;
    g.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.computeBoundingSphere();
  return merged;
}

const _tmpMat4 = new THREE.Matrix4();
const _tmpQuat = new THREE.Quaternion();
const _tmpEuler = new THREE.Euler();
const _tmpPos = new THREE.Vector3();
const _tmpScale = new THREE.Vector3(1, 1, 1);

function pushTransformedPlane(
  out: THREE.BufferGeometry[],
  w: number,
  d: number,
  x: number,
  y: number,
  z: number,
): void {
  const g = new THREE.PlaneGeometry(w, d);
  g.rotateX(-Math.PI / 2);
  g.translate(x, y, z);
  out.push(g);
}

function pushTransformed<T extends THREE.BufferGeometry>(
  out: THREE.BufferGeometry[],
  geo: T,
  x = 0,
  y = 0,
  z = 0,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = 1,
  sz = 1,
): void {
  _tmpPos.set(x, y, z);
  _tmpEuler.set(rx, ry, rz);
  _tmpQuat.setFromEuler(_tmpEuler);
  _tmpScale.set(sx, sy, sz);
  _tmpMat4.compose(_tmpPos, _tmpQuat, _tmpScale);
  geo.applyMatrix4(_tmpMat4);
  _tmpScale.set(1, 1, 1);
  out.push(geo);
}

function buildPalmTree(
  trunkMat: THREE.Material,
  frondMat: THREE.Material,
  height: number,
  tilt: number,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
): THREE.Group {
  const g = new THREE.Group();
  const trunkParts: THREE.BufferGeometry[] = [];
  const frondParts: THREE.BufferGeometry[] = [];

  // Flared root base collar
  pushTransformed(trunkParts, new THREE.CylinderGeometry(0.28, 0.42, 0.46, 8), 0, 0.22, 0);

  const segs = 6;
  let curY = 0;
  let curX = 0;
  for (let i = 0; i < segs; i++) {
    const t = i / segs;
    const segH = height / segs;
    const rTop = 0.24 - t * 0.1;
    const rBot = 0.27 - t * 0.1;
    const seg = new THREE.CylinderGeometry(rTop, rBot, segH + 0.14, 7);
    const localTilt = tilt * (i + 0.5) * 0.17;
    _tmpPos.set(curX + Math.sin(localTilt) * segH * 0.5, curY + segH * 0.5, 0);
    _tmpEuler.set(0, 0, -localTilt);
    _tmpQuat.setFromEuler(_tmpEuler);
    _tmpScale.set(1, 1, 1);
    _tmpMat4.compose(_tmpPos, _tmpQuat, _tmpScale);
    seg.applyMatrix4(_tmpMat4);
    trunkParts.push(seg);

    // Subtle bark ring flare for tropical silhouette
    const ring = new THREE.CylinderGeometry(rTop * 1.14, rTop * 1.02, 0.12, 7);
    _tmpPos.set(curX + Math.sin(localTilt) * segH * 0.92, curY + segH * 0.92, 0);
    _tmpMat4.compose(_tmpPos, _tmpQuat, _tmpScale);
    ring.applyMatrix4(_tmpMat4);
    trunkParts.push(ring);

    curX += Math.sin(localTilt) * segH;
    curY += Math.cos(localTilt) * segH;
  }

  // Coconut cluster tucked under the fronds
  for (let c = 0; c < 4; c++) {
    const ca = (c / 4) * Math.PI * 2 + 0.4;
    pushTransformed(
      trunkParts,
      new THREE.SphereGeometry(0.2, 6, 5),
      curX + Math.cos(ca) * 0.26,
      curY - 0.18,
      Math.sin(ca) * 0.26,
    );
  }

  // 9 gracefully arching multi-segment tapered fronds
  const fronds = 9;
  const pivotMat = new THREE.Matrix4();
  const localMat = new THREE.Matrix4();
  const crownOffset = new THREE.Matrix4().makeTranslation(curX, curY + 0.08, 0);

  for (let f = 0; f < fronds; f++) {
    const angle = (f / fronds) * Math.PI * 2;
    const pitch = f % 3 === 0 ? 0.18 : f % 3 === 1 ? -0.18 : -0.45;
    _tmpEuler.set(0, angle, pitch, 'YXZ');
    _tmpQuat.setFromEuler(_tmpEuler);
    _tmpScale.set(1, 1, 1);
    pivotMat.compose(_tmpPos.set(0, 0, 0), _tmpQuat, _tmpScale);
    pivotMat.premultiply(crownOffset);

    // Inner blade
    const s1 = new THREE.BoxGeometry(1.75, 0.08, 0.68);
    s1.translate(0.85, 0.08, 0);
    s1.applyMatrix4(pivotMat);
    frondParts.push(s1);

    // Mid arched blade
    const s2 = new THREE.BoxGeometry(1.65, 0.07, 0.56);
    _tmpEuler.set(0, 0, -0.34);
    _tmpQuat.setFromEuler(_tmpEuler);
    localMat.compose(_tmpPos.set(2.32, -0.18, 0), _tmpQuat, _tmpScale);
    s2.applyMatrix4(localMat);
    s2.applyMatrix4(pivotMat);
    frondParts.push(s2);

    // Outer drooping tapered tip
    const s3 = new THREE.ConeGeometry(0.28, 1.35, 4);
    _tmpEuler.set(0, 0, -Math.PI * 0.5 - 0.68);
    _tmpQuat.setFromEuler(_tmpEuler);
    localMat.compose(_tmpPos.set(3.48, -0.78, 0), _tmpQuat, _tmpScale.set(1, 1, 0.35));
    s3.applyMatrix4(localMat);
    s3.applyMatrix4(pivotMat);
    frondParts.push(s3);
  }
  _tmpScale.set(1, 1, 1);

  const trunkMesh = new THREE.Mesh(trackGeo(mergeSimpleGeometries(trunkParts)), trunkMat);
  trunkMesh.castShadow = true;
  const crownMesh = new THREE.Mesh(trackGeo(mergeSimpleGeometries(frondParts)), frondMat);
  crownMesh.castShadow = true;
  g.add(trunkMesh, crownMesh);
  return g;
}

interface SharedPropGeos {
  umbPole: THREE.BufferGeometry;
  umbCanopy: THREE.BufferGeometry;
  umbBlanket: THREE.BufferGeometry;
  umbPoleMat: THREE.Material;
  lampPole: THREE.BufferGeometry;
  lampGlobe: THREE.BufferGeometry;
}

function buildUmbrella(shared: SharedPropGeos, canopyMat: THREE.Material, blanketMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(shared.umbPole, shared.umbPoleMat);
  g.add(pole);

  const canopy = new THREE.Mesh(shared.umbCanopy, canopyMat);
  canopy.position.y = 2.65;
  canopy.castShadow = true;
  g.add(canopy);

  const blanket = new THREE.Mesh(shared.umbBlanket, blanketMat);
  blanket.position.set(0, 0.03, 1.15);
  g.add(blanket);
  return g;
}

function buildStreetLamp(shared: SharedPropGeos, poleMat: THREE.Material, bulbMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(shared.lampPole, poleMat);
  g.add(pole);

  const globe = new THREE.Mesh(shared.lampGlobe, bulbMat);
  globe.position.set(1.38, 6.02, 0);
  g.add(globe);
  return g;
}

function buildLifeguardTower(
  wallHex: number,
  roofHex: number,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T,
): THREE.Group {
  const g = new THREE.Group();
  const woodMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xe6dac6, roughness: 0.85 }));
  const wallMat = trackMat(new THREE.MeshStandardMaterial({ color: wallHex, roughness: 0.62 }));
  const roofMat = trackMat(new THREE.MeshStandardMaterial({ color: roofHex, roughness: 0.56 }));
  const trimMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.58 }));
  const glassMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.22, metalness: 0.56 }));
  const buoyMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xff3b30, roughness: 0.44 }));

  const woodParts: THREE.BufferGeometry[] = [];
  const trimParts: THREE.BufferGeometry[] = [];
  const wallParts: THREE.BufferGeometry[] = [];
  const roofParts: THREE.BufferGeometry[] = [];
  const buoyParts: THREE.BufferGeometry[] = [];

  // 4 stilted wooden legs + concrete footing pads
  for (const sx of [-1.5, 1.5]) {
    for (const sz of [-1.5, 1.5]) {
      pushTransformed(woodParts, new THREE.BoxGeometry(0.28, 3.1, 0.28), sx, 1.5, sz);
      pushTransformed(trimParts, new THREE.BoxGeometry(0.54, 0.22, 0.54), sx, 0.11, sz);
    }
  }
  // Diagonal cross-bracing beneath deck
  for (const sz of [-1.5, 1.5]) {
    pushTransformed(woodParts, new THREE.BoxGeometry(0.14, 3.6, 0.14), 0, 1.5, sz, 0, 0, 0.78);
    pushTransformed(woodParts, new THREE.BoxGeometry(0.14, 3.6, 0.14), 0, 1.5, sz, 0, 0, -0.78);
  }
  // Observation deck platform + edge fascia
  pushTransformed(woodParts, new THREE.BoxGeometry(4.5, 0.28, 4.5), 0, 3.0, 0);
  pushTransformed(trimParts, new THREE.BoxGeometry(4.62, 0.18, 4.62), 0, 2.94, 0);

  // Railing posts, top/mid rails & corner pickets
  for (const side of [-2.1, 2.1]) {
    pushTransformed(trimParts, new THREE.BoxGeometry(4.35, 0.12, 0.12), 0, 3.92, side);
    pushTransformed(trimParts, new THREE.BoxGeometry(4.35, 0.08, 0.08), 0, 3.48, side);
    pushTransformed(trimParts, new THREE.BoxGeometry(0.12, 0.12, 4.35), side, 3.92, 0);
    pushTransformed(trimParts, new THREE.BoxGeometry(0.08, 0.08, 4.35), side, 3.48, 0);
    for (let p = -2.1; p <= 2.11; p += 1.05) {
      pushTransformed(trimParts, new THREE.BoxGeometry(0.12, 0.96, 0.12), p, 3.48, side);
      pushTransformed(trimParts, new THREE.BoxGeometry(0.12, 0.96, 0.12), side, 3.48, p);
    }
  }

  // Pastel Miami lifeguard cabin + corner pilasters + side awnings
  pushTransformed(wallParts, new THREE.BoxGeometry(2.8, 2.32, 2.8), 0, 4.28, 0);
  for (const sx of [-1.4, 1.4]) {
    for (const sz of [-1.4, 1.4]) {
      pushTransformed(trimParts, new THREE.BoxGeometry(0.18, 2.38, 0.18), sx, 4.28, sz);
    }
  }
  pushTransformed(wallParts, new THREE.BoxGeometry(3.2, 0.12, 0.85), 0, 5.02, 1.68, 0.35, 0, 0);
  pushTransformed(wallParts, new THREE.BoxGeometry(3.2, 0.12, 0.85), 0, 5.02, -1.68, -0.35, 0, 0);

  // Sloped overhanging Art Deco roof + fascia + rooftop flagpole finial
  pushTransformed(roofParts, new THREE.ConeGeometry(3.1, 1.32, 4), 0, 6.08, 0, 0, Math.PI / 4, 0);
  pushTransformed(trimParts, new THREE.BoxGeometry(4.45, 0.14, 4.45), 0, 5.44, 0);
  pushTransformed(trimParts, new THREE.CylinderGeometry(0.05, 0.06, 1.4, 6), 0, 7.15, 0);
  pushTransformed(buoyParts, new THREE.BoxGeometry(0.7, 0.38, 0.06), 0.38, 7.55, 0);

  // Stepped wooden access ramp with treads & handrails
  pushTransformed(woodParts, new THREE.BoxGeometry(1.42, 0.16, 4.7), 0, 1.52, 3.85, 0.62, 0, 0);
  for (let i = 0; i < 6; i++) {
    const t = i / 5;
    pushTransformed(trimParts, new THREE.BoxGeometry(1.38, 0.08, 0.24), 0, 0.45 + t * 2.25, 5.5 - t * 3.15);
  }
  for (const sx of [-0.72, 0.72]) {
    pushTransformed(trimParts, new THREE.BoxGeometry(0.1, 0.1, 4.6), sx, 2.22, 3.85, 0.62, 0, 0);
  }

  // Dual rescue buoys on railing
  pushTransformed(buoyParts, new THREE.TorusGeometry(0.32, 0.1, 6, 12), -1.3, 3.65, 2.2);
  pushTransformed(buoyParts, new THREE.TorusGeometry(0.3, 0.09, 6, 12), 2.2, 3.65, 1.1, 0, Math.PI / 2, 0);

  const woodMesh = new THREE.Mesh(trackGeo(mergeSimpleGeometries(woodParts)), woodMat);
  woodMesh.castShadow = true;
  const wallMesh = new THREE.Mesh(trackGeo(mergeSimpleGeometries(wallParts)), wallMat);
  wallMesh.castShadow = true;
  const roofMesh = new THREE.Mesh(trackGeo(mergeSimpleGeometries(roofParts)), roofMat);
  roofMesh.castShadow = true;
  const trimMesh = new THREE.Mesh(trackGeo(mergeSimpleGeometries(trimParts)), trimMat);
  const buoyMesh = new THREE.Mesh(trackGeo(mergeSimpleGeometries(buoyParts)), buoyMat);
  const windowBand = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.88, 0.66, 2.88)), glassMat);
  windowBand.position.y = 4.62;

  g.add(woodMesh, wallMesh, roofMesh, trimMesh, buoyMesh, windowBand);
  return g;
}

function buildBusShelter(
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T,
): THREE.Group {
  const g = new THREE.Group();
  const metalMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.38, metalness: 0.68 }));
  const glassMat = trackMat(
    new THREE.MeshPhysicalMaterial({ color: 0x8bd8f5, transparent: true, opacity: 0.44, roughness: 0.14, metalness: 0.22 }),
  );
  const benchMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xc29b6e, roughness: 0.8 }));
  const signMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x2ec4b6 }));

  const metalParts: THREE.BufferGeometry[] = [];
  const benchParts: THREE.BufferGeometry[] = [];
  const glassParts: THREE.BufferGeometry[] = [];

  // Structural posts & curved cantilevered roof frame
  for (const px of [-2.1, -0.7, 0.7, 2.1]) {
    pushTransformed(metalParts, new THREE.CylinderGeometry(0.065, 0.08, 2.52, 7), px, 1.26, -0.78);
    pushTransformed(metalParts, new THREE.BoxGeometry(0.14, 0.08, 0.18), px, 0.04, -0.78);
  }
  for (const px of [-2.1, 0, 2.1]) {
    pushTransformed(metalParts, new THREE.BoxGeometry(0.11, 0.14, 2.05), px, 2.52, 0.08, 0.08, 0, 0);
  }
  // Curved arched awning roof
  pushTransformed(metalParts, new THREE.BoxGeometry(4.65, 0.12, 2.08), 0, 2.6, 0.08, 0.08, 0, 0);
  pushTransformed(metalParts, new THREE.BoxGeometry(4.68, 0.16, 0.12), 0, 2.54, 1.1);
  // Trash bin & route totem pole
  pushTransformed(metalParts, new THREE.CylinderGeometry(0.22, 0.19, 0.78, 8), -2.65, 0.39, -0.2);
  pushTransformed(metalParts, new THREE.CylinderGeometry(0.055, 0.06, 2.6, 7), 2.58, 1.3, 0.35);

  // Slatted wooden bench with legs & armrests
  for (const sz of [-0.46, -0.32, -0.18]) {
    pushTransformed(benchParts, new THREE.BoxGeometry(2.75, 0.06, 0.11), 0, 0.52, sz);
  }
  for (const bx of [-1.2, 0, 1.2]) {
    pushTransformed(metalParts, new THREE.BoxGeometry(0.08, 0.5, 0.42), bx, 0.25, -0.32);
    pushTransformed(metalParts, new THREE.BoxGeometry(0.07, 0.22, 0.38), bx, 0.65, -0.32);
  }

  // Back & side windbreak glass panes
  pushTransformed(glassParts, new THREE.BoxGeometry(4.2, 2.38, 0.08), 0, 1.24, -0.78);
  pushTransformed(glassParts, new THREE.BoxGeometry(0.08, 2.32, 1.55), -2.1, 1.22, -0.02);

  const metalMesh = new THREE.Mesh(trackGeo(mergeSimpleGeometries(metalParts)), metalMat);
  metalMesh.castShadow = true;
  const benchMesh = new THREE.Mesh(trackGeo(mergeSimpleGeometries(benchParts)), benchMat);
  const glassMesh = new THREE.Mesh(trackGeo(mergeSimpleGeometries(glassParts)), glassMat);

  const routeSign = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.15, 0.46, 0.08)), signMat);
  routeSign.position.set(1.38, 1.9, -0.66);
  const totemSign = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.46, 0.56, 0.08)), signMat);
  totemSign.position.set(2.58, 2.48, 0.35);

  g.add(metalMesh, benchMesh, glassMesh, routeSign, totemSign);
  return g;
}

function buildFountain(
  radius: number,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T,
): { group: THREE.Group; waterRing: THREE.Mesh } {
  const group = new THREE.Group();
  const stoneMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xeae2d3, roughness: 0.72 }));
  const waterMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x24d4c8,
      roughness: 0.16,
      metalness: 0.22,
      emissive: 0x0b4a54,
      emissiveIntensity: 0.42,
    }),
  );
  const sprayMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xcffafe, transparent: true, opacity: 0.72 }));

  // Sculpted LatheGeometry carved tiered stone fountain profile
  const stonePts = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(radius + 0.45, 0),
    new THREE.Vector2(radius + 0.45, 0.18),
    new THREE.Vector2(radius + 0.25, 0.26),
    new THREE.Vector2(radius + 0.18, 0.72),
    new THREE.Vector2(radius + 0.32, 0.82),
    new THREE.Vector2(radius + 0.28, 0.94),
    new THREE.Vector2(radius - 0.18, 0.94),
    new THREE.Vector2(radius - 0.26, 0.42),
    new THREE.Vector2(0.85, 0.42),
    new THREE.Vector2(0.68, 0.95),
    new THREE.Vector2(0.42, 1.85),
    new THREE.Vector2(1.45, 2.28),
    new THREE.Vector2(1.52, 2.48),
    new THREE.Vector2(1.18, 2.52),
    new THREE.Vector2(0.45, 2.18),
    new THREE.Vector2(0.28, 2.95),
    new THREE.Vector2(0.58, 3.22),
    new THREE.Vector2(0.18, 3.55),
    new THREE.Vector2(0, 3.68),
  ];
  const latheGeo = trackGeo(new THREE.LatheGeometry(stonePts, 20));
  const stoneMesh = new THREE.Mesh(latheGeo, stoneMat);
  stoneMesh.castShadow = true;
  stoneMesh.receiveShadow = true;

  const water = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(radius - 0.22, radius - 0.22, 0.16, 20)),
    waterMat,
  );
  water.position.y = 0.72;

  const upperWater = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(1.22, 1.22, 0.12, 16)), waterMat);
  upperWater.position.y = 2.42;

  const waterRing = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.95, 0.18, 7, 20)), sprayMat);
  waterRing.rotation.x = Math.PI / 2;
  waterRing.position.y = 2.85;

  group.add(stoneMesh, water, upperWater, waterRing);
  return { group, waterRing };
}

interface BuildingSpec {
  x: number;
  z: number;
  w: number;
  d: number;
  tiers: number;
  tierH: number;
  style: 'artdeco' | 'glass';
  texIdx: number;
  accentHex: number;
}

export function buildViceCity(textures: ProceduralTexturePack): BuiltCity {
  const root = new THREE.Group();
  const { ISLAND_HALF_X, ISLAND_HALF_Z, BEACH_EAST_END, BEACH_SOUTH_END, GROUND_Y, ROAD_COORDS, ROAD_WIDTH } =
    WORLD_CONFIG;

  const disposableGeos: THREE.BufferGeometry[] = [];
  const disposableMats: THREE.Material[] = [];

  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposableMats.push(m);
    return m;
  };
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposableGeos.push(g);
    return g;
  };

  // --- 1. Island Base (top at GROUND_Y so roads sit cleanly ABOVE it!), Raised Sidewalks, Roads & Sandy Vice Beach ---
  const islandMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x8d887e,
      roughness: 0.9,
      metalness: 0.04,
    }),
  );
  const islandMesh = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(ISLAND_HALF_X * 2, GROUND_Y + 4.8, ISLAND_HALF_Z * 2)),
    islandMat,
  );
  // Top face sits exactly at GROUND_Y (1.60), BELOW roads (1.63) and sidewalks (1.74)!
  islandMesh.position.set(0, GROUND_Y - (GROUND_Y + 4.8) * 0.5, 0);
  islandMesh.receiveShadow = true;
  root.add(islandMesh);

  // Raised concrete sidewalk block pads (0.14m curb height above GROUND_Y)
  const sidewalkMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.sidewalk,
      normalMap: textures.sidewalkNormal,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: textures.sidewalkRoughness,
      roughness: 1.0,
      metalness: 0.04,
      envMapIntensity: 0.72,
    }),
  );
  const curbSpans: [number, number][] = [
    [-112, -97],
    [-83, -37],
    [-23, 23],
    [37, 83],
    [97, 112],
  ];
  for (const [x0, x1] of curbSpans) {
    for (const [z0, z1] of curbSpans) {
      const bw = x1 - x0;
      const bd = z1 - z0;
      const pad = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(bw, 0.14, bd)), sidewalkMat);
      pad.position.set((x0 + x1) * 0.5, GROUND_Y + 0.07, (z0 + z1) * 0.5);
      pad.receiveShadow = true;
      root.add(pad);
    }
  }

  // Concrete seawall coping trim around perimeter
  const seawallMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xbcb5a8,
      normalMap: textures.concreteNormal,
      normalScale: new THREE.Vector2(0.4, 0.4),
      roughness: 0.85,
    }),
  );
  const wallNorth = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(ISLAND_HALF_X * 2 + 2, 1.4, 1.8)), seawallMat);
  wallNorth.position.set(0, GROUND_Y + 0.25, -ISLAND_HALF_Z);
  const wallWest = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.8, 1.4, ISLAND_HALF_Z * 2 + 2)), seawallMat);
  wallWest.position.set(-ISLAND_HALF_X, GROUND_Y + 0.25, 0);
  root.add(wallNorth, wallWest);

  // East sandy Vice Beach slope
  const sandMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.sand,
      normalMap: textures.sandNormal,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: textures.sandRoughness,
      roughness: 1.0,
      metalness: 0.02,
      envMapIntensity: 0.55,
    }),
  );
  const eastW = BEACH_EAST_END - ISLAND_HALF_X;
  const eastGeo = trackGeo(new THREE.PlaneGeometry(eastW + 10, BEACH_SOUTH_END + ISLAND_HALF_Z + 12, 8, 16));
  eastGeo.rotateX(-Math.PI / 2);
  const ep = eastGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < ep.count; i++) {
    const lx = ep.getX(i); // -(eastW+10)/2 .. +(eastW+10)/2
    const t = (lx + (eastW + 10) * 0.5) / (eastW + 10);
    ep.setY(i, 1.5 - t * 3.1);
  }
  eastGeo.computeVertexNormals();
  const eastBeach = new THREE.Mesh(eastGeo, sandMat);
  eastBeach.position.set(ISLAND_HALF_X + eastW * 0.5, 0, (BEACH_SOUTH_END - ISLAND_HALF_Z) * 0.5);
  eastBeach.receiveShadow = true;
  root.add(eastBeach);

  // South sandy beach slope
  const southD = BEACH_SOUTH_END - ISLAND_HALF_Z;
  const southGeo = trackGeo(new THREE.PlaneGeometry(ISLAND_HALF_X * 2 + eastW, southD + 8, 16, 6));
  southGeo.rotateX(-Math.PI / 2);
  const sp = southGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < sp.count; i++) {
    const lz = sp.getZ(i);
    const t = (lz + (southD + 8) * 0.5) / (southD + 8);
    sp.setY(i, 1.48 - t * 3.0);
  }
  southGeo.computeVertexNormals();
  const southBeach = new THREE.Mesh(southGeo, sandMat);
  southBeach.position.set(eastW * 0.5, -0.02, ISLAND_HALF_Z + southD * 0.5);
  southBeach.receiveShadow = true;
  root.add(southBeach);

  // Wooden Boardwalk Pier extending into the turquoise sea
  const pierMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.woodPier,
      normalMap: textures.woodPierNormal,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: textures.woodPierRoughness,
      roughness: 1.0,
    }),
  );
  const pierLen = 78;
  const pierDeck = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(pierLen, 0.55, 10.4)), pierMat);
  pierDeck.position.set(ISLAND_HALF_X + pierLen * 0.5 - 2, 2.2, 0);
  pierDeck.receiveShadow = true;
  pierDeck.castShadow = true;
  root.add(pierDeck);

  const pilingMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x5c4632, roughness: 0.92 }));
  for (let px = ISLAND_HALF_X + 8; px <= ISLAND_HALF_X + pierLen - 4; px += 12) {
    for (const pz of [-4.4, 4.4]) {
      const pile = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.42, 0.45, 7.6, 8)), pilingMat);
      pile.position.set(px, -1.0, pz);
      root.add(pile);
    }
  }

  // Asphalt road network (cleanly above island base, BELOW raised sidewalk curbs!)
  const roadMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.asphalt,
      normalMap: textures.asphaltNormal,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: textures.asphaltRoughness,
      roughness: 1.0,
      metalness: 0.08,
      envMapIntensity: 0.92,
    }),
  );
  // Crisp road markings with polygonOffset so lines NEVER flicker or vanish behind asphalt!
  const yellowLineMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xf4c430,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  const whiteLineMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xf8fafc,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );

  const roadLen = ISLAND_HALF_X * 2;
  const markY = GROUND_Y + 0.058;
  const roadSegments: [number, number][] = [
    [-111, -98],
    [-82, -38],
    [-22, 22],
    [38, 82],
    [98, 111],
  ];

  const yellowParts: THREE.BufferGeometry[] = [];
  const whiteParts: THREE.BufferGeometry[] = [];

  for (const rc of ROAD_COORDS) {
    // North-South Avenue
    const ns = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(ROAD_WIDTH, roadLen)), roadMat);
    ns.rotation.x = -Math.PI / 2;
    ns.position.set(rc, GROUND_Y + 0.028, 0);
    ns.receiveShadow = true;
    root.add(ns);

    // East-West Street
    const ew = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(roadLen, ROAD_WIDTH)), roadMat);
    ew.rotation.x = -Math.PI / 2;
    ew.position.set(0, GROUND_Y + 0.032, rc);
    ew.receiveShadow = true;
    root.add(ew);

    // Double yellow center lines + crisp white shoulder edge lines + dashed white lane lines
    for (const [s0, s1] of roadSegments) {
      const segLen = s1 - s0;
      const segCenter = (s0 + s1) * 0.5;

      // Double yellow center lines
      for (const yo of [-0.24, 0.24]) {
        pushTransformedPlane(yellowParts, 0.18, segLen, rc + yo, markY, segCenter);
        pushTransformedPlane(yellowParts, segLen, 0.18, segCenter, markY, rc + yo);
      }

      // White solid outer edge lines along both curbs
      const edgeOff = ROAD_WIDTH * 0.5 - 0.55;
      for (const eo of [-edgeOff, edgeOff]) {
        pushTransformedPlane(whiteParts, 0.24, segLen, rc + eo, markY, segCenter);
        pushTransformedPlane(whiteParts, segLen, 0.24, segCenter, markY, rc + eo);
      }

      // White dashed lane dividers in each direction
      const dashLen = 3.0;
      const dashStep = 6.2;
      for (let d = s0 + 2.5; d <= s1 - 2.5; d += dashStep) {
        for (const lo of [-3.45, 3.45]) {
          pushTransformedPlane(whiteParts, 0.18, dashLen, rc + lo, markY, d);
          pushTransformedPlane(whiteParts, dashLen, 0.18, d, markY, rc + lo);
        }
      }
    }
  }

  // Intersection zebra crosswalks + white stop bars
  for (const rx of ROAD_COORDS) {
    for (const rz of ROAD_COORDS) {
      for (let s = -4.8; s <= 4.81; s += 1.92) {
        pushTransformedPlane(whiteParts, 0.95, 2.5, rx + s, markY + 0.004, rz - 8.5);
        pushTransformedPlane(whiteParts, 0.95, 2.5, rx + s, markY + 0.004, rz + 8.5);
        pushTransformedPlane(whiteParts, 2.5, 0.95, rx - 8.5, markY + 0.004, rz + s);
        pushTransformedPlane(whiteParts, 2.5, 0.95, rx + 8.5, markY + 0.004, rz + s);
      }

      // Stop bars on incoming lanes
      pushTransformedPlane(whiteParts, 5.6, 0.42, rx - 3.4, markY + 0.004, rz - 10.6);
      pushTransformedPlane(whiteParts, 5.6, 0.42, rx + 3.4, markY + 0.004, rz + 10.6);
      pushTransformedPlane(whiteParts, 0.42, 5.6, rx - 10.6, markY + 0.004, rz + 3.4);
      pushTransformedPlane(whiteParts, 0.42, 5.6, rx + 10.6, markY + 0.004, rz - 3.4);
    }
  }

  // Two single batched meshes for the entire island's road markings (saves ~400+ draw calls!)
  root.add(new THREE.Mesh(trackGeo(mergeSimpleGeometries(yellowParts)), yellowLineMat));
  root.add(new THREE.Mesh(trackGeo(mergeSimpleGeometries(whiteParts)), whiteLineMat));

  // --- 2. Destructible Vice City Buildings across the 9 blocks ---
  const specs: BuildingSpec[] = [
    // NW Block (-60, -60): Financial glass district
    { x: -72, z: -72, w: 16, d: 15, tiers: 7, tierH: 6.2, style: 'glass', texIdx: 0, accentHex: 0x38bdf8 },
    { x: -49, z: -72, w: 14, d: 14, tiers: 5, tierH: 5.5, style: 'glass', texIdx: 1, accentHex: 0x2ec4b6 },
    { x: -68, z: -49, w: 14, d: 14, tiers: 4, tierH: 5.2, style: 'artdeco', texIdx: 3, accentHex: 0x38bdf8 },
    { x: -48, z: -49, w: 14, d: 13, tiers: 3, tierH: 5.0, style: 'artdeco', texIdx: 0, accentHex: 0xff6f91 },

    // N Block (0, -60): Midtown towers
    { x: -12, z: -72, w: 16, d: 15, tiers: 6, tierH: 6.0, style: 'glass', texIdx: 2, accentHex: 0xff9f43 },
    { x: 11, z: -71, w: 16, d: 16, tiers: 8, tierH: 6.4, style: 'glass', texIdx: 0, accentHex: 0xf472b6 },
    { x: 0, z: -48, w: 22, d: 13, tiers: 3, tierH: 5.2, style: 'artdeco', texIdx: 1, accentHex: 0x2ec4b6 },

    // NE Block (60, -60): Ocean Drive Art Deco Strip
    { x: 48, z: -72, w: 14, d: 14, tiers: 4, tierH: 5.0, style: 'artdeco', texIdx: 0, accentHex: 0xff6f91 },
    { x: 70, z: -72, w: 15, d: 14, tiers: 5, tierH: 5.2, style: 'artdeco', texIdx: 2, accentHex: 0xff9f43 },
    { x: 49, z: -49, w: 14, d: 14, tiers: 4, tierH: 5.0, style: 'artdeco', texIdx: 4, accentHex: 0xf472b6 },
    { x: 71, z: -49, w: 13, d: 15, tiers: 4, tierH: 5.2, style: 'artdeco', texIdx: 1, accentHex: 0x2ec4b6 },

    // W Block (-60, 0): West Downtown Plaza
    { x: -72, z: -11, w: 16, d: 15, tiers: 6, tierH: 6.0, style: 'glass', texIdx: 1, accentHex: 0x38bdf8 },
    { x: -49, z: -12, w: 14, d: 14, tiers: 4, tierH: 5.2, style: 'artdeco', texIdx: 2, accentHex: 0xff9f43 },
    { x: -70, z: 12, w: 16, d: 15, tiers: 5, tierH: 5.8, style: 'glass', texIdx: 2, accentHex: 0x2ec4b6 },
    { x: -48, z: 12, w: 14, d: 14, tiers: 3, tierH: 5.0, style: 'artdeco', texIdx: 4, accentHex: 0xf472b6 },

    // Center Block (0, 0): Iconic Vice Skyline Crown
    { x: -11, z: -11, w: 17, d: 16, tiers: 9, tierH: 6.5, style: 'glass', texIdx: 0, accentHex: 0xff5f8f },
    { x: 12, z: -11, w: 14, d: 15, tiers: 6, tierH: 5.8, style: 'glass', texIdx: 2, accentHex: 0x2ec4b6 },
    { x: -11, z: 12, w: 15, d: 14, tiers: 4, tierH: 5.4, style: 'artdeco', texIdx: 0, accentHex: 0xff6f91 },
    { x: 12, z: 12, w: 15, d: 14, tiers: 5, tierH: 5.4, style: 'artdeco', texIdx: 3, accentHex: 0x38bdf8 },

    // E Block (60, 0): Beachfront Resort Hotels
    { x: 48, z: -12, w: 15, d: 14, tiers: 4, tierH: 5.0, style: 'artdeco', texIdx: 0, accentHex: 0xff6f91 },
    { x: 71, z: -12, w: 15, d: 15, tiers: 6, tierH: 5.5, style: 'artdeco', texIdx: 1, accentHex: 0x2ec4b6 },
    { x: 48, z: 12, w: 14, d: 14, tiers: 3, tierH: 5.0, style: 'artdeco', texIdx: 2, accentHex: 0xff9f43 },
    { x: 71, z: 12, w: 15, d: 14, tiers: 5, tierH: 5.2, style: 'artdeco', texIdx: 4, accentHex: 0xf472b6 },

    // SW Block (-60, 60): Harbor Commercial
    { x: -72, z: 48, w: 15, d: 14, tiers: 5, tierH: 5.6, style: 'glass', texIdx: 1, accentHex: 0xff9f43 },
    { x: -49, z: 48, w: 14, d: 14, tiers: 3, tierH: 5.0, style: 'artdeco', texIdx: 3, accentHex: 0x38bdf8 },
    { x: -60, z: 71, w: 24, d: 14, tiers: 4, tierH: 5.2, style: 'artdeco', texIdx: 2, accentHex: 0xff9f43 },

    // S Block (0, 60): South Bay Towers
    { x: -12, z: 49, w: 15, d: 14, tiers: 5, tierH: 5.6, style: 'glass', texIdx: 2, accentHex: 0x38bdf8 },
    { x: 12, z: 49, w: 15, d: 14, tiers: 4, tierH: 5.2, style: 'artdeco', texIdx: 1, accentHex: 0x2ec4b6 },
    { x: 0, z: 72, w: 22, d: 14, tiers: 5, tierH: 5.5, style: 'glass', texIdx: 0, accentHex: 0xff6f91 },

    // SE Block (60, 60): South Beach Pastel Strip
    { x: 48, z: 49, w: 14, d: 14, tiers: 4, tierH: 5.0, style: 'artdeco', texIdx: 0, accentHex: 0xff6f91 },
    { x: 71, z: 49, w: 14, d: 14, tiers: 3, tierH: 4.8, style: 'artdeco', texIdx: 2, accentHex: 0xff9f43 },
    { x: 60, z: 72, w: 22, d: 14, tiers: 4, tierH: 5.0, style: 'artdeco', texIdx: 4, accentHex: 0xf472b6 },
  ];

  const rubbleMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.rubble,
      normalMap: textures.rubbleNormal,
      normalScale: new THREE.Vector2(1.2, 1.2),
      roughness: 0.96,
      metalness: 0.04,
    }),
  );
  const roofTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe6dfd3,
      normalMap: textures.concreteNormal,
      normalScale: new THREE.Vector2(0.32, 0.32),
      roughness: 0.72,
      metalness: 0.1,
    }),
  );
  const acMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x6b7280,
      roughness: 0.48,
      metalness: 0.56,
      envMapIntensity: 1.15,
    }),
  );

  const buildings: DestructibleBuilding[] = [];
  const facadeMats: THREE.MeshStandardMaterial[] = [];
  const neonEntries: Array<{ mat: THREE.MeshBasicMaterial; baseHex: number }> = [];
  const baseY = WORLD_CONFIG.SIDEWALK_Y;

  specs.forEach((s, id) => {
    const group = new THREE.Group();
    group.position.set(s.x, baseY, s.z);
    root.add(group);

    const tiers: BuildingTier[] = [];
    const pbrMaps =
      s.style === 'glass'
        ? textures.facadeGlassMaps[s.texIdx % textures.facadeGlassMaps.length]
        : textures.facadeArtDecoMaps[s.texIdx % textures.facadeArtDecoMaps.length];

    // HDR-bright emissive neon bands for crisp restrained UnrealBloom glow
    const neonCol = new THREE.Color(s.accentHex).multiplyScalar(1.38);
    const neonMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: neonCol,
        toneMapped: false,
      }),
    );
    neonEntries.push({ mat: neonMat, baseHex: s.accentHex });

    let yCursor = 0;
    for (let t = 0; t < s.tiers; t++) {
      // Slight Art Deco stepped setback on upper tiers
      const setback = s.style === 'artdeco' && t >= s.tiers - 1 ? 0.84 : 1.0;
      const tw = s.w * setback;
      const td = s.d * setback;

      const mat = trackMat(
        s.style === 'glass'
          ? new THREE.MeshPhysicalMaterial({
              map: pbrMaps.map,
              normalMap: pbrMaps.normalMap,
              normalScale: new THREE.Vector2(0.55, 0.55),
              roughnessMap: pbrMaps.roughnessMap,
              metalnessMap: pbrMaps.metalnessMap,
              emissive: new THREE.Color(0xffffff),
              emissiveMap: pbrMaps.emissiveMap,
              emissiveIntensity: 0.42,
              roughness: 1.0,
              metalness: 0.9,
              clearcoat: 0.85,
              clearcoatRoughness: 0.12,
              envMapIntensity: 1.5,
            })
          : new THREE.MeshStandardMaterial({
              map: pbrMaps.map,
              normalMap: pbrMaps.normalMap,
              normalScale: new THREE.Vector2(0.75, 0.75),
              roughnessMap: pbrMaps.roughnessMap,
              emissive: new THREE.Color(0xffffff),
              emissiveMap: pbrMaps.emissiveMap,
              emissiveIntensity: 0.48,
              roughness: 1.0,
              metalness: 0.12,
              envMapIntensity: 0.78,
            }),
      );
      facadeMats.push(mat);

      const tierGeo = trackGeo(new THREE.BoxGeometry(tw, s.tierH, td));
      const mesh = new THREE.Mesh(tierGeo, mat);
      mesh.position.y = yCursor + s.tierH * 0.5;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData = { buildingId: id, tierIndex: t };
      group.add(mesh);

      // Signature Vice City neon trim band on top floor or lobby canopy
      let neonBand: THREE.Mesh | undefined;
      if (t === 0 || t === s.tiers - 1) {
        const band = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(tw + 0.36, 0.32, td + 0.36)), neonMat);
        band.position.y = s.tierH * (t === 0 ? 0.42 : 0.46);
        mesh.add(band);
        neonBand = band;
      }

      // Sculpted architectural trim merged into 1 child mesh per tier (moves & hides with tier!)
      const trimParts: THREE.BufferGeometry[] = [];
      const hw = tw * 0.5;
      const hd = td * 0.5;
      const hh = s.tierH * 0.5;

      // Corner chamfered pilasters
      const cornerSize = s.style === 'artdeco' ? 0.55 : 0.36;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          pushTransformed(trimParts, new THREE.BoxGeometry(cornerSize, s.tierH + 0.04, cornerSize), sx * hw, 0, sz * hd);
        }
      }
      // Horizontal floor stringcourse cornice
      pushTransformed(trimParts, new THREE.BoxGeometry(tw + 0.32, 0.24, td + 0.32), 0, hh - 0.12, 0);

      if (t === 0) {
        // Ground-floor raised plinth & projecting lobby awning marquee canopy
        pushTransformed(trimParts, new THREE.BoxGeometry(tw + 0.42, 0.45, td + 0.42), 0, -hh + 0.22, 0);
        pushTransformed(trimParts, new THREE.BoxGeometry(tw * 0.52, 0.28, 1.35), 0, -hh + 3.25, hd + 0.62);
        pushTransformed(trimParts, new THREE.BoxGeometry(tw * 0.52, 0.28, 1.35), 0, -hh + 3.25, -hd - 0.62);
        // Colonnade pilasters framing the entrance lobby
        for (const sx of [-1, 1]) {
          pushTransformed(trimParts, new THREE.BoxGeometry(0.45, 3.2, 0.55), sx * tw * 0.24, -hh + 1.6, hd + 0.18);
          pushTransformed(trimParts, new THREE.BoxGeometry(0.45, 3.2, 0.55), sx * tw * 0.24, -hh + 1.6, -hd - 0.18);
        }
      } else if (s.style === 'artdeco') {
        // Art Deco projecting center vertical fin, stepped ribs & resort balconies
        pushTransformed(trimParts, new THREE.BoxGeometry(0.68, s.tierH + 0.15, 0.42), 0, 0, hd + 0.14);
        pushTransformed(trimParts, new THREE.BoxGeometry(0.68, s.tierH + 0.15, 0.42), 0, 0, -hd - 0.14);
        for (const frac of [-0.34, 0.34]) {
          pushTransformed(trimParts, new THREE.BoxGeometry(tw * 0.22, 0.2, 0.68), frac * tw, -hh + 0.9, hd + 0.28);
          pushTransformed(trimParts, new THREE.BoxGeometry(tw * 0.22, 0.08, 0.1), frac * tw, -hh + 1.62, hd + 0.58);
          pushTransformed(trimParts, new THREE.BoxGeometry(0.68, 0.2, td * 0.22), hw + 0.28, -hh + 0.9, frac * td);
          pushTransformed(trimParts, new THREE.BoxGeometry(0.68, 0.2, td * 0.22), -hw - 0.28, -hh + 0.9, frac * td);
        }
        // Subtle eyebrow sunshades above windows
        pushTransformed(trimParts, new THREE.BoxGeometry(tw + 0.24, 0.14, 0.36), 0, 0.45, hd + 0.12);
        pushTransformed(trimParts, new THREE.BoxGeometry(tw + 0.24, 0.14, 0.36), 0, 0.45, -hd - 0.12);
      } else {
        // Glass skyscraper curtain-wall vertical mullions & mid spandrel rib
        for (let m = -1; m <= 1; m++) {
          pushTransformed(trimParts, new THREE.BoxGeometry(0.24, s.tierH, 0.26), m * tw * 0.26, 0, hd + 0.08);
          pushTransformed(trimParts, new THREE.BoxGeometry(0.24, s.tierH, 0.26), m * tw * 0.26, 0, -hd - 0.08);
          pushTransformed(trimParts, new THREE.BoxGeometry(0.26, s.tierH, 0.24), hw + 0.08, 0, m * td * 0.26);
          pushTransformed(trimParts, new THREE.BoxGeometry(0.26, s.tierH, 0.24), -hw - 0.08, 0, m * td * 0.26);
        }
        pushTransformed(trimParts, new THREE.BoxGeometry(tw + 0.18, 0.2, td + 0.18), 0, 0, 0);
      }

      const trimMesh = new THREE.Mesh(
        trackGeo(mergeSimpleGeometries(trimParts)),
        s.style === 'glass' ? acMat : roofTrimMat,
      );
      mesh.add(trimMesh);

      const maxHp = s.style === 'glass' ? 58 : 72;
      tiers.push({
        mesh,
        neonBand,
        localBaseY: yCursor,
        targetY: yCursor,
        currentY: yCursor,
        fallVel: 0,
        height: s.tierH,
        width: tw,
        depth: td,
        hp: maxHp,
        maxHp,
        destroyed: false,
        damageFlash: 0,
        baseColor: new THREE.Color(0xffffff),
      });

      yCursor += s.tierH;
    }

    // Rooftop detail group (hollow stepped parapet coping, slatted HVAC, water tower, dish, spire)
    const roofCap = new THREE.Group();
    roofCap.position.y = yCursor;
    const topW = tiers[tiers.length - 1].width;
    const topD = tiers[tiers.length - 1].depth;

    const stoneRoofParts: THREE.BufferGeometry[] = [];
    const metalRoofParts: THREE.BufferGeometry[] = [];

    // Hollow perimeter parapet walls + corner pier caps
    pushTransformed(stoneRoofParts, new THREE.BoxGeometry(topW + 0.56, 0.92, 0.52), 0, 0.46, topD * 0.5 + 0.04);
    pushTransformed(stoneRoofParts, new THREE.BoxGeometry(topW + 0.56, 0.92, 0.52), 0, 0.46, -topD * 0.5 - 0.04);
    pushTransformed(stoneRoofParts, new THREE.BoxGeometry(0.52, 0.92, topD + 0.2), topW * 0.5 + 0.04, 0.46, 0);
    pushTransformed(stoneRoofParts, new THREE.BoxGeometry(0.52, 0.92, topD + 0.2), -topW * 0.5 - 0.04, 0.46, 0);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        pushTransformed(stoneRoofParts, new THREE.BoxGeometry(0.86, 1.24, 0.86), sx * topW * 0.5, 0.62, sz * topD * 0.5);
      }
    }

    // Mechanical penthouse with cornice rim
    const phX = -topW * 0.16;
    const phZ = -topD * 0.14;
    const phW = topW * 0.42;
    const phD = topD * 0.38;
    const targetPh = s.style === 'glass' ? metalRoofParts : stoneRoofParts;
    pushTransformed(targetPh, new THREE.BoxGeometry(phW, 2.25, phD), phX, 1.12, phZ);
    pushTransformed(stoneRoofParts, new THREE.BoxGeometry(phW + 0.35, 0.24, phD + 0.35), phX, 2.3, phZ);

    // Slatted HVAC chiller units + fan cowlings + vent stacks
    pushTransformed(metalRoofParts, new THREE.BoxGeometry(2.3, 1.08, 2.1), topW * 0.22, 0.54, topD * 0.18);
    pushTransformed(metalRoofParts, new THREE.CylinderGeometry(0.58, 0.62, 0.25, 10), topW * 0.22 - 0.48, 1.18, topD * 0.18);
    pushTransformed(metalRoofParts, new THREE.CylinderGeometry(0.58, 0.62, 0.25, 10), topW * 0.22 + 0.48, 1.18, topD * 0.18);
    pushTransformed(metalRoofParts, new THREE.CylinderGeometry(0.18, 0.22, 1.7, 7), phX + phW * 0.3, 3.0, phZ);
    pushTransformed(metalRoofParts, new THREE.CylinderGeometry(0.18, 0.22, 1.4, 7), phX + phW * 0.3 - 0.55, 2.85, phZ);

    // Satellite dish on tripod
    if (s.tiers >= 4 && s.x !== -11) {
      pushTransformed(metalRoofParts, new THREE.CylinderGeometry(0.08, 0.14, 1.4, 6), -topW * 0.24, 0.7, topD * 0.24);
      pushTransformed(
        metalRoofParts,
        new THREE.ConeGeometry(0.82, 0.38, 12, 1, true),
        -topW * 0.24,
        1.55,
        topD * 0.24,
        Math.PI * 0.72,
        0.5,
        0,
      );
    }

    // Iconic rooftop wooden water tower on stilts for select Art Deco buildings
    if (s.style === 'artdeco' && id % 3 === 0) {
      const wtx = topW * 0.24;
      const wtz = -topD * 0.2;
      for (const lx of [-0.65, 0.65]) {
        for (const lz of [-0.65, 0.65]) {
          pushTransformed(metalRoofParts, new THREE.BoxGeometry(0.16, 2.4, 0.16), wtx + lx, 1.2, wtz + lz);
        }
      }
      pushTransformed(stoneRoofParts, new THREE.CylinderGeometry(1.18, 1.22, 2.1, 12), wtx, 3.35, wtz);
      pushTransformed(metalRoofParts, new THREE.ConeGeometry(1.4, 1.15, 12), wtx, 4.95, wtz);
      pushTransformed(metalRoofParts, new THREE.TorusGeometry(1.22, 0.055, 5, 12), wtx, 2.85, wtz, Math.PI / 2, 0, 0);
      pushTransformed(metalRoofParts, new THREE.TorusGeometry(1.2, 0.055, 5, 12), wtx, 3.85, wtz, Math.PI / 2, 0, 0);
    }

    // Tapered multi-tiered crown spire with ring collars
    if (s.tiers >= 6) {
      pushTransformed(stoneRoofParts, new THREE.CylinderGeometry(1.4, 2.4, 1.8, 8), 0, 0.9, 0);
      pushTransformed(metalRoofParts, new THREE.CylinderGeometry(0.55, 1.15, 2.8, 8), 0, 3.1, 0);
      pushTransformed(metalRoofParts, new THREE.CylinderGeometry(0.12, 0.38, 8.8, 8), 0, 8.2, 0);
      pushTransformed(metalRoofParts, new THREE.TorusGeometry(0.85, 0.09, 6, 12), 0, 5.2, 0, Math.PI / 2, 0, 0);
      pushTransformed(metalRoofParts, new THREE.TorusGeometry(0.45, 0.07, 6, 10), 0, 8.4, 0, Math.PI / 2, 0, 0);
      const beacon = new THREE.Mesh(
        trackGeo(new THREE.SphereGeometry(0.32, 8, 8)),
        trackMat(new THREE.MeshBasicMaterial({ color: 0xff3b47 })),
      );
      beacon.position.set(0, 12.6, 0);
      roofCap.add(beacon);
    }

    const stoneRoofMesh = new THREE.Mesh(trackGeo(mergeSimpleGeometries(stoneRoofParts)), roofTrimMat);
    stoneRoofMesh.castShadow = true;
    stoneRoofMesh.receiveShadow = true;
    const metalRoofMesh = new THREE.Mesh(trackGeo(mergeSimpleGeometries(metalRoofParts)), acMat);
    metalRoofMesh.castShadow = true;
    roofCap.add(stoneRoofMesh, metalRoofMesh);

    // Rooftop Helipad ("H") on the tallest crown skyscraper + perimeter marker lights
    if (s.x === -11 && s.z === -11) {
      const padCanvas = document.createElement('canvas');
      padCanvas.width = 128;
      padCanvas.height = 128;
      const pctx = padCanvas.getContext('2d')!;
      pctx.fillStyle = '#334155';
      pctx.beginPath();
      pctx.arc(64, 64, 58, 0, Math.PI * 2);
      pctx.fill();
      pctx.strokeStyle = '#ffcf56';
      pctx.lineWidth = 8;
      pctx.beginPath();
      pctx.arc(64, 64, 48, 0, Math.PI * 2);
      pctx.stroke();
      pctx.fillStyle = '#f8fafc';
      pctx.fillRect(42, 34, 11, 60);
      pctx.fillRect(75, 34, 11, 60);
      pctx.fillRect(42, 58, 44, 12);
      const padTex = new THREE.CanvasTexture(padCanvas);
      padTex.colorSpace = THREE.SRGBColorSpace;
      const padMesh = new THREE.Mesh(
        trackGeo(new THREE.CircleGeometry(4.6, 24)),
        trackMat(new THREE.MeshBasicMaterial({ map: padTex })),
      );
      padMesh.rotation.x = -Math.PI / 2;
      padMesh.position.set(topW * 0.14, 0.12, topD * 0.12);
      roofCap.add(padMesh);

      const lightBeads: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        pushTransformed(
          lightBeads,
          new THREE.SphereGeometry(0.16, 6, 5),
          topW * 0.14 + Math.cos(a) * 4.5,
          0.22,
          topD * 0.12 + Math.sin(a) * 4.5,
        );
      }
      roofCap.add(
        new THREE.Mesh(
          trackGeo(mergeSimpleGeometries(lightBeads)),
          trackMat(new THREE.MeshBasicMaterial({ color: 0xffcf56 })),
        ),
      );
    }

    group.add(roofCap);

    // Hidden rubble mound that scales up when building collapses
    const rubbleMound = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(s.w * 0.46, s.w * 0.62, 2.6, 10)),
      rubbleMat,
    );
    rubbleMound.position.y = 1.0;
    rubbleMound.visible = false;
    rubbleMound.scale.set(1, 0.1, 1);
    group.add(rubbleMound);

    buildings.push({
      id,
      group,
      x: s.x,
      z: s.z,
      width: s.w,
      depth: s.d,
      totalHeight: yCursor,
      tiers,
      roofCap,
      roofLocalOffsetY: yCursor,
      roofCurrentY: yCursor,
      roofVelY: 0,
      roofIntact: true,
      rubbleMound,
      style: s.style,
      collapsed: false,
      accentHex: s.accentHex,
    });
  });

  // --- 3. Palm Trees, Street Lamps & Beach Props ---
  const palmTrees: THREE.Group[] = [];
  const trunkMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x7c5a3c, roughness: 0.92 }));
  const frondMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x3b8f4d, roughness: 0.72 }));

  const umbPoleParts: THREE.BufferGeometry[] = [];
  pushTransformed(umbPoleParts, new THREE.CylinderGeometry(0.055, 0.068, 2.75, 7), 0, 1.375, 0);
  pushTransformed(umbPoleParts, new THREE.CylinderGeometry(0.24, 0.28, 0.14, 8), 0, 0.07, 0);

  const umbCanopyParts: THREE.BufferGeometry[] = [];
  pushTransformed(umbCanopyParts, new THREE.ConeGeometry(2.15, 0.72, 10), 0, 0, 0);
  pushTransformed(umbCanopyParts, new THREE.CylinderGeometry(2.14, 2.18, 0.16, 10, 1, true), 0, -0.4, 0);
  pushTransformed(umbCanopyParts, new THREE.SphereGeometry(0.11, 7, 6), 0, 0.4, 0);

  const umbBlanketParts: THREE.BufferGeometry[] = [];
  pushTransformed(umbBlanketParts, new THREE.BoxGeometry(2.2, 0.05, 1.35), 0, 0, 0);
  pushTransformed(umbBlanketParts, new THREE.BoxGeometry(0.32, 0.1, 0.56), -0.82, 0.06, 0);

  const lampPoleParts: THREE.BufferGeometry[] = [];
  pushTransformed(lampPoleParts, new THREE.CylinderGeometry(0.26, 0.34, 0.42, 8), 0, 0.21, 0);
  pushTransformed(lampPoleParts, new THREE.CylinderGeometry(0.16, 0.22, 0.75, 8), 0, 0.76, 0);
  pushTransformed(lampPoleParts, new THREE.CylinderGeometry(0.08, 0.14, 5.1, 8), 0, 3.65, 0);
  // Curved gooseneck arm + lantern shade hood
  pushTransformed(lampPoleParts, new THREE.BoxGeometry(1.1, 0.09, 0.1), 0.52, 6.22, 0, 0, 0, 0.16);
  pushTransformed(lampPoleParts, new THREE.BoxGeometry(0.45, 0.09, 0.1), 1.18, 6.24, 0, 0, 0, -0.18);
  pushTransformed(lampPoleParts, new THREE.ConeGeometry(0.36, 0.22, 8), 1.38, 6.18, 0);

  const sharedProps: SharedPropGeos = {
    umbPole: trackGeo(mergeSimpleGeometries(umbPoleParts)),
    umbCanopy: trackGeo(mergeSimpleGeometries(umbCanopyParts)),
    umbBlanket: trackGeo(mergeSimpleGeometries(umbBlanketParts)),
    umbPoleMat: trackMat(new THREE.MeshStandardMaterial({ color: 0xddd4c8, roughness: 0.5 })),
    lampPole: trackGeo(mergeSimpleGeometries(lampPoleParts)),
    lampGlobe: trackGeo(new THREE.SphereGeometry(0.2, 8, 7)),
  };

  // Palm-lined Ocean Drive boulevard & beaches
  for (let z = -98; z <= 98; z += 18) {
    if (Math.abs(z - 30) < 10 || Math.abs(z + 30) < 10 || Math.abs(z - 90) < 10 || Math.abs(z + 90) < 10) continue;
    const p1 = buildPalmTree(trunkMat, frondMat, 9.2 + (Math.abs(z) % 3) * 0.9, 0.16, trackGeo);
    p1.position.set(104, WORLD_CONFIG.SIDEWALK_Y, z);
    p1.rotation.y = z * 0.3;
    root.add(p1);
    palmTrees.push(p1);

    const p2 = buildPalmTree(trunkMat, frondMat, 8.6 + (Math.abs(z) % 2) * 1.1, -0.18, trackGeo);
    p2.position.set(118, 1.1, z + 5);
    p2.rotation.y = -z * 0.5;
    root.add(p2);
    palmTrees.push(p2);
  }

  // Interior avenue palms
  for (const x of [-101, -39, -21, 21, 39]) {
    for (const z of [-60, 0, 60]) {
      const p = buildPalmTree(trunkMat, frondMat, 8.2 + ((Math.abs(x + z) % 3) * 0.8), 0.14, trackGeo);
      p.position.set(x, WORLD_CONFIG.SIDEWALK_Y, z);
      p.rotation.y = (x + z) * 0.1;
      root.add(p);
      palmTrees.push(p);
    }
  }

  // Beach umbrellas along Vice Beach sand (shared geometries & pooled palette materials)
  const umbColors: [number, number][] = [
    [0xff5f8f, 0xffffff],
    [0x2ec4b6, 0xffe066],
    [0xffa630, 0xf8f9fa],
    [0x38bdf8, 0xffd6e0],
  ];
  const umbMats = umbColors.map(([ca, cb]) => ({
    canopy: trackMat(new THREE.MeshStandardMaterial({ color: ca, roughness: 0.75 })),
    blanket: trackMat(new THREE.MeshStandardMaterial({ color: cb, roughness: 0.9 })),
  }));
  let ui = 0;
  for (let z = -82; z <= 82; z += 22) {
    if (Math.abs(z) < 12) continue;
    const matPair = umbMats[ui++ % umbMats.length];
    const umb = buildUmbrella(sharedProps, matPair.canopy, matPair.blanket);
    umb.position.set(126 + (ui % 2) * 4.5, 0.38, z);
    umb.rotation.y = ui * 1.1;
    root.add(umb);
  }

  // Street lamps along main east-west & north-south avenues
  const lampPoleMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x2f3640, roughness: 0.45, metalness: 0.65 }));
  const lampBulbMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffefc0 }));
  for (const rc of [-30, 30]) {
    for (let s = -75; s <= 75; s += 30) {
      const l1 = buildStreetLamp(sharedProps, lampPoleMat, lampBulbMat);
      l1.position.set(rc + 8.1, WORLD_CONFIG.SIDEWALK_Y, s);
      l1.rotation.y = Math.PI;
      root.add(l1);
    }
  }
  // Pier boardwalk lamps
  for (let px = ISLAND_HALF_X + 16; px <= ISLAND_HALF_X + pierLen - 12; px += 22) {
    const lp = buildStreetLamp(sharedProps, lampPoleMat, lampBulbMat);
    lp.position.set(px, 2.45, -4.5);
    lp.rotation.y = -Math.PI / 2;
    root.add(lp);
  }

  // --- 4. Patrolling Offshore Speedboats ---
  const boatConfigs = [
    { cx: 185, cz: -40, r: 42, speed: 0.24, color: 0xff5f8f },
    { cx: 195, cz: 70, r: 48, speed: -0.2, color: 0x2ec4b6 },
    { cx: -185, cz: 20, r: 52, speed: 0.19, color: 0xffa630 },
    { cx: 10, cz: 195, r: 58, speed: 0.22, color: 0x38bdf8 },
  ];
  const boats: OceanBoat[] = boatConfigs.map((bc, idx) => {
    const mesh = buildBoatModel(bc.color);
    const angle = idx * 1.4;
    mesh.position.set(bc.cx + Math.cos(angle) * bc.r, 0.2, bc.cz + Math.sin(angle) * bc.r);
    root.add(mesh);
    return {
      mesh,
      angle,
      radius: bc.r,
      speed: bc.speed,
      hp: 60,
      destroyed: false,
      centerX: bc.cx,
      centerZ: bc.cz,
      bobPhase: idx * 2.1,
    };
  });

  // --- 5. Iconic Beachfront Pier Ferris Wheel (Destructible!) ---
  const fwRoot = new THREE.Group();
  const fwX = ISLAND_HALF_X + pierLen - 16;
  const fwY = 2.45;
  const fwZ = 0;
  const fwRadius = 15.5;
  fwRoot.position.set(fwX, fwY, fwZ);

  const supportMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.38, metalness: 0.5 }));
  const rimNeonMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xff5a8a).multiplyScalar(1.35),
      toneMapped: false,
    }),
  );
  neonEntries.push({ mat: rimNeonMat, baseHex: 0xff5a8a });
  const spokeMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.35, metalness: 0.6 }));

  // Cross-braced A-frame support legs + gusset axle caps
  const frameParts: THREE.BufferGeometry[] = [];
  for (const sideZ of [-3.4, 3.4]) {
    pushTransformed(frameParts, new THREE.BoxGeometry(0.95, 22.4, 0.95), -4.8, 10.2, sideZ, 0, 0, -0.24);
    pushTransformed(frameParts, new THREE.BoxGeometry(0.95, 22.4, 0.95), 4.8, 10.2, sideZ, 0, 0, 0.24);
    // Horizontal crossbars
    pushTransformed(frameParts, new THREE.BoxGeometry(7.2, 0.5, 0.5), 0, 7.6, sideZ);
    pushTransformed(frameParts, new THREE.BoxGeometry(4.4, 0.5, 0.5), 0, 13.8, sideZ);
    // Footing plinths
    pushTransformed(frameParts, new THREE.BoxGeometry(2.0, 0.9, 2.0), -7.4, 0.45, sideZ);
    pushTransformed(frameParts, new THREE.BoxGeometry(2.0, 0.9, 2.0), 7.4, 0.45, sideZ);
    // Hub drum cap
    pushTransformed(frameParts, new THREE.CylinderGeometry(1.5, 1.5, 0.75, 12), 0, 19.5, sideZ, Math.PI / 2, 0, 0);
  }
  pushTransformed(frameParts, new THREE.CylinderGeometry(0.75, 0.75, 7.6, 12), 0, 19.5, 0, Math.PI / 2, 0, 0);
  fwRoot.add(new THREE.Mesh(trackGeo(mergeSimpleGeometries(frameParts)), supportMat));

  const wheel = new THREE.Group();
  wheel.position.set(0, 19.5, 0);

  const rimNeonParts: THREE.BufferGeometry[] = [
    new THREE.TorusGeometry(fwRadius, 0.52, 8, 36),
  ];
  const innerParts: THREE.BufferGeometry[] = [
    new THREE.TorusGeometry(fwRadius * 0.72, 0.3, 8, 32),
    new THREE.TorusGeometry(fwRadius * 0.35, 0.24, 6, 20),
  ];

  const gondColors = [0xff5a7e, 0x2ec4b6, 0xffbe5c, 0x38bdf8, 0xf472b6];
  const spokeParts: THREE.BufferGeometry[] = [];
  const spokesCount = 12;
  for (let i = 0; i < spokesCount; i++) {
    const a = (i / spokesCount) * Math.PI * 2;
    pushTransformed(spokeParts, new THREE.BoxGeometry(0.24, fwRadius * 2, 0.24), 0, 0, 0, 0, 0, a);
    // Rim carnival light node
    pushTransformed(rimNeonParts, new THREE.SphereGeometry(0.36, 6, 5), Math.cos(a) * fwRadius, Math.sin(a) * fwRadius, 0.52);

    // Sculpted gondola cabin (contoured base + corner pillars + canopy roof + hanger arm)
    const gond = new THREE.Group();
    gond.position.set(Math.cos(a) * fwRadius, Math.sin(a) * fwRadius, 0);
    const gondColorMat = trackMat(
      new THREE.MeshStandardMaterial({ color: gondColors[i % gondColors.length], roughness: 0.3, metalness: 0.38 }),
    );
    const cabParts: THREE.BufferGeometry[] = [];
    pushTransformed(cabParts, new THREE.BoxGeometry(2.3, 1.0, 2.3), 0, -0.45, 0);
    pushTransformed(cabParts, new THREE.CylinderGeometry(1.45, 1.65, 0.32, 8), 0, 0.92, 0, 0, Math.PI / 8, 0);
    const frameCabParts: THREE.BufferGeometry[] = [];
    for (const cx of [-0.95, 0.95]) {
      for (const cz of [-0.95, 0.95]) {
        pushTransformed(frameCabParts, new THREE.BoxGeometry(0.14, 0.95, 0.14), cx, 0.42, cz);
      }
    }
    pushTransformed(frameCabParts, new THREE.CylinderGeometry(0.12, 0.12, 0.55, 6), 0, 1.25, 0);
    gond.add(
      new THREE.Mesh(trackGeo(mergeSimpleGeometries(cabParts)), gondColorMat),
      new THREE.Mesh(trackGeo(mergeSimpleGeometries(frameCabParts)), supportMat),
    );
    wheel.add(gond);
  }
  wheel.add(
    new THREE.Mesh(trackGeo(mergeSimpleGeometries(rimNeonParts)), rimNeonMat),
    new THREE.Mesh(trackGeo(mergeSimpleGeometries(innerParts)), supportMat),
    new THREE.Mesh(trackGeo(mergeSimpleGeometries(spokeParts)), spokeMat),
  );
  fwRoot.add(wheel);
  root.add(fwRoot);

  const ferrisWheel: FerrisWheelState = {
    root: fwRoot,
    wheel,
    x: fwX,
    y: fwY + 19.5,
    z: fwZ,
    radius: fwRadius,
    hp: 150,
    destroyed: false,
    tiltVel: 0,
    fallY: 0,
  };

  // --- 6. Glowing Vice City Rooftop Neon Billboards ---
  const billboards: THREE.Mesh[] = [];
  const signConfigs = [
    { text: 'VICE', bg: '#1e1033', fg: '#ff5a9e', x: -11, y: 64, z: -2.6, rotY: 0 },
    { text: 'OCEAN', bg: '#0c233a', fg: '#2ef2e2', x: 71, y: 38, z: -4.2, rotY: Math.PI / 2 },
    { text: 'SUNSET', bg: '#2b1320', fg: '#ffb84d', x: 12, y: 40, z: 19.3, rotY: 0 },
    { text: 'CLUB 86', bg: '#180d36', fg: '#c084fc', x: 0, y: 32, z: -41.2, rotY: 0 },
  ];
  for (const sc of signConfigs) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 96;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = sc.bg;
    ctx.fillRect(0, 0, 256, 96);
    ctx.strokeStyle = sc.fg;
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, 248, 88);
    ctx.fillStyle = sc.fg;
    ctx.font = 'bold 54px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(sc.text, 128, 50);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const board = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(10.5, 4.0, 0.45)),
      trackMat(new THREE.MeshBasicMaterial({ map: tex })),
    );
    board.position.set(sc.x, sc.y, sc.z);
    board.rotation.y = sc.rotY;
    root.add(board);
    billboards.push(board);
  }

  // --- 7. Golden Solar Sky Rings (Fly through for boost + energy + score!) ---
  const ringMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffcf56,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
    }),
  );
  const skyRingPositions: [number, number, number][] = [
    [30, 28, -22],
    [-30, 44, -40],
    [82, 34, 42],
    [152, 26, 0], // straight through the pier past the Ferris wheel!
    [-68, 48, 30],
    [0, 62, 0],
  ];
  const skyRings: SkyRing[] = skyRingPositions.map(([rx, ry, rz], idx) => {
    const m = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(6.2, 0.48, 10, 32)), ringMat);
    m.position.set(rx, ry, rz);
    m.rotation.y = idx * 0.7;
    root.add(m);
    return { mesh: m, x: rx, y: ry, z: rz, radius: 7.4, cooldown: 0, baseY: ry, phase: idx * 1.1 };
  });

  // --- 8. Rich Vice City Environment Features ---
  // 8a. Lifeguard Towers & Upright Surfboards on Vice Beach
  const ltSouth = buildLifeguardTower(0xff8fab, 0xffffff, trackGeo, trackMat);
  ltSouth.position.set(129, 0.02, 26);
  ltSouth.rotation.y = -Math.PI / 2;
  root.add(ltSouth);

  const ltNorth = buildLifeguardTower(0x2ec4b6, 0xffe66d, trackGeo, trackMat);
  ltNorth.position.set(128, 0.02, -42);
  ltNorth.rotation.y = -Math.PI / 2;
  root.add(ltNorth);

  // Sculpted pointed surfboards with tail fins
  const surfShape = new THREE.Shape();
  surfShape.moveTo(0, 1.45);
  surfShape.quadraticCurveTo(0.42, 0.5, 0.34, -0.85);
  surfShape.quadraticCurveTo(0.24, -1.35, 0, -1.42);
  surfShape.quadraticCurveTo(-0.24, -1.35, -0.34, -0.85);
  surfShape.quadraticCurveTo(-0.42, 0.5, 0, 1.45);
  surfShape.closePath();
  const surfGeo = trackGeo(
    new THREE.ExtrudeGeometry(surfShape, {
      depth: 0.08,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.02,
      bevelSegments: 2,
      curveSegments: 8,
    }),
  );
  const surfColors = [0xff5a7e, 0x2ec4b6, 0xffbe5c, 0x38bdf8];
  for (let i = 0; i < 4; i++) {
    const board = new THREE.Mesh(
      surfGeo,
      trackMat(new THREE.MeshStandardMaterial({ color: surfColors[i], roughness: 0.3, metalness: 0.16 })),
    );
    board.position.set(125 + i * 1.15, 0.92, 19.5 + (i % 2) * 0.8);
    board.rotation.set(0.12, 0.35 + i * 0.22, (i - 1.5) * 0.14);
    board.castShadow = true;
    root.add(board);
  }

  // 8b. Pier Entrance Welcome Arch ("OCEAN PIER") with stepped columns & knee braces
  const archX = ISLAND_HALF_X + 4;
  const archMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.45, metalness: 0.2 }));
  const archNeon = trackMat(new THREE.MeshBasicMaterial({ color: 0x2ef2e2 }));
  const archParts: THREE.BufferGeometry[] = [];
  for (const sz of [-4.4, 4.4]) {
    pushTransformed(archParts, new THREE.BoxGeometry(1.25, 1.2, 1.25), archX, 2.7, sz);
    pushTransformed(archParts, new THREE.BoxGeometry(0.86, 8.2, 0.86), archX, 6.4, sz);
    pushTransformed(archParts, new THREE.BoxGeometry(1.2, 0.55, 1.2), archX, 11.9, sz);
    pushTransformed(archParts, new THREE.SphereGeometry(0.32, 8, 6), archX, 12.45, sz);
  }
  pushTransformed(archParts, new THREE.BoxGeometry(0.55, 1.9, 0.35), archX, 8.9, -3.65, 0.78, 0, 0);
  pushTransformed(archParts, new THREE.BoxGeometry(0.55, 1.9, 0.35), archX, 8.9, 3.65, -0.78, 0, 0);
  pushTransformed(archParts, new THREE.BoxGeometry(1.1, 0.38, 10.6), archX, 11.82, 0);
  root.add(new THREE.Mesh(trackGeo(mergeSimpleGeometries(archParts)), archMat));

  const archCanvas = document.createElement('canvas');
  archCanvas.width = 256;
  archCanvas.height = 64;
  const actx = archCanvas.getContext('2d')!;
  actx.fillStyle = '#141e33';
  actx.fillRect(0, 0, 256, 64);
  actx.strokeStyle = '#ff5a9e';
  actx.lineWidth = 6;
  actx.strokeRect(3, 3, 250, 58);
  actx.fillStyle = '#2ef2e2';
  actx.font = 'bold 34px sans-serif';
  actx.textAlign = 'center';
  actx.textBaseline = 'middle';
  actx.fillText('OCEAN PIER', 128, 34);
  const archTex = new THREE.CanvasTexture(archCanvas);
  archTex.colorSpace = THREE.SRGBColorSpace;
  const banner = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.95, 2.2, 9.8)),
    trackMat(new THREE.MeshBasicMaterial({ map: archTex })),
  );
  banner.position.set(archX, 10.6, 0);
  const neonTrim = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.05, 0.22, 10.0)), archNeon);
  neonTrim.position.set(archX, 9.4, 0);
  root.add(banner, neonTrim);

  // 8c. Resort Courtyard & Beachside Art Deco Fountains
  const fountainRings: THREE.Mesh[] = [];
  const mainFountain = buildFountain(3.2, trackGeo, trackMat);
  mainFountain.group.position.set(59.5, WORLD_CONFIG.SIDEWALK_Y, 0);
  root.add(mainFountain.group);
  fountainRings.push(mainFountain.waterRing);

  const westFountain = buildFountain(2.8, trackGeo, trackMat);
  westFountain.group.position.set(-59.5, WORLD_CONFIG.SIDEWALK_Y, 0);
  root.add(westFountain.group);
  fountainRings.push(westFountain.waterRing);

  // 8d. South Beach Marina Dock + Moored Luxury Yacht
  const marinaDock = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.6, 0.48, 38)), pierMat);
  marinaDock.position.set(-28, 1.55, 130);
  marinaDock.receiveShadow = true;
  root.add(marinaDock);
  for (let mz = 118; mz <= 148; mz += 10) {
    for (const mx of [-30.2, -25.8]) {
      const mp = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.32, 0.35, 6.2, 7)), pilingMat);
      mp.position.set(mx, -0.8, mz);
      root.add(mp);
    }
  }
  const yacht = buildBoatModel(0xf8fafc);
  yacht.scale.set(1.55, 1.45, 1.65);
  yacht.position.set(-19, 0.35, 138);
  root.add(yacht);
  boats.push({
    mesh: yacht,
    angle: 0,
    radius: 0.4,
    speed: 0.5,
    hp: 95,
    destroyed: false,
    centerX: -19,
    centerZ: 138,
    bobPhase: 0.7,
  });

  // 8e. Bus Stop Shelters along main avenues
  const busCoords: [number, number, number][] = [
    [-21.2, 0, Math.PI / 2],
    [21.2, 0, -Math.PI / 2],
    [0, -21.2, 0],
    [0, 21.2, Math.PI],
  ];
  for (const [bx, bz, brot] of busCoords) {
    const shelter = buildBusShelter(trackGeo, trackMat);
    shelter.position.set(bx, WORLD_CONFIG.SIDEWALK_Y, bz);
    shelter.rotation.y = brot;
    root.add(shelter);
  }

  // 8f. Animated Traffic Signal Gantries at central intersections
  const trafficLights: TrafficLightGroup[] = [];
  const poleDarkMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x262f3c, roughness: 0.45, metalness: 0.7 }));
  const tlIntersections: [number, number][] = [
    [-30, -30],
    [30, -30],
    [-30, 30],
    [30, 30],
  ];
  const tlParts: THREE.BufferGeometry[] = [];
  pushTransformed(tlParts, new THREE.CylinderGeometry(0.28, 0.36, 0.42, 8), 0, 0.21, 0);
  pushTransformed(tlParts, new THREE.CylinderGeometry(0.14, 0.19, 6.2, 8), 0, 3.3, 0);
  pushTransformed(tlParts, new THREE.BoxGeometry(5.6, 0.16, 0.16), -2.6, 5.9, 0);
  pushTransformed(tlParts, new THREE.BoxGeometry(2.6, 0.11, 0.11), -1.2, 5.55, 0, 0, 0, 0.32);
  pushTransformed(tlParts, new THREE.BoxGeometry(0.68, 1.72, 0.48), -4.2, 5.45, 0);
  for (const vy of [5.9, 5.45, 5.0]) {
    pushTransformed(tlParts, new THREE.CylinderGeometry(0.19, 0.19, 0.22, 8, 1, true, 0, Math.PI), -4.2, vy + 0.04, 0.3, Math.PI / 2, 0, -Math.PI / 2);
  }
  const tlGantryGeo = trackGeo(mergeSimpleGeometries(tlParts));
  const tlBulbGeo = trackGeo(new THREE.SphereGeometry(0.16, 8, 7));

  tlIntersections.forEach(([ix, iz], idx) => {
    const redMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xff2b3a }));
    const yellowMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x554400 }));
    const greenMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x22cc66 }));
    const corner = new THREE.Group();
    corner.position.set(ix + 7.8, WORLD_CONFIG.SIDEWALK_Y, iz + 7.8);
    const gantry = new THREE.Mesh(tlGantryGeo, poleDarkMat);
    const rBulb = new THREE.Mesh(tlBulbGeo, redMat);
    rBulb.position.set(-4.2, 5.9, 0.25);
    const yBulb = new THREE.Mesh(tlBulbGeo, yellowMat);
    yBulb.position.set(-4.2, 5.45, 0.25);
    const gBulb = new THREE.Mesh(tlBulbGeo, greenMat);
    gBulb.position.set(-4.2, 5.0, 0.25);
    corner.add(gantry, rBulb, yBulb, gBulb);
    root.add(corner);
    trafficLights.push({ redMat, yellowMat, greenMat, phaseOffset: idx * 2.5 });
  });

  // 8g. Stylized Drifting Coastal Clouds high in the sky
  const clouds: CloudCluster[] = [];
  const cloudMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.95,
      metalness: 0.0,
      transparent: true,
      opacity: 0.82,
    }),
  );
  const cloudPuffGeo = trackGeo(new THREE.IcosahedronGeometry(1, 1));
  for (let i = 0; i < 12; i++) {
    const cg = new THREE.Group();
    const puffs = 3 + (i % 3);
    for (let p = 0; p < puffs; p++) {
      const m = new THREE.Mesh(cloudPuffGeo, cloudMat);
      const sx = 8 + (p === 1 ? 7 : 3) + Math.random() * 4;
      const sy = 3.2 + (p === 1 ? 2.4 : 0.8);
      const sz = 6 + Math.random() * 4;
      m.scale.set(sx, sy, sz);
      m.position.set((p - 1) * 10, (p === 1 ? 1.8 : 0), (Math.random() - 0.5) * 4);
      cg.add(m);
    }
    const baseX = -240 + (i * 44) % 480;
    const baseZ = -220 + ((i * 97) % 440);
    cg.position.set(baseX, 112 + (i % 4) * 9, baseZ);
    root.add(cg);
    clouds.push({ group: cg, speed: 2.2 + (i % 3) * 1.1, baseX });
  }

  // 8h. Circling White Coastal Seagulls above the pier & beaches
  const seagulls: SeagullState[] = [];
  const gullMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xf8fafc, side: THREE.DoubleSide }));
  const gullWingShape = new THREE.Shape();
  gullWingShape.moveTo(0, 0.24);
  gullWingShape.quadraticCurveTo(0.65, 0.28, 1.32, -0.18);
  gullWingShape.lineTo(1.18, -0.28);
  gullWingShape.quadraticCurveTo(0.58, -0.04, 0, -0.18);
  gullWingShape.closePath();
  const wingGeoR = trackGeo(new THREE.ShapeGeometry(gullWingShape));
  wingGeoR.rotateX(-Math.PI / 2);
  const wingGeoL = trackGeo(wingGeoR.clone());
  wingGeoL.scale(-1, 1, 1);
  wingGeoL.computeVertexNormals();
  const gullBodyGeo = trackGeo(new THREE.ConeGeometry(0.14, 0.9, 6));
  gullBodyGeo.rotateX(Math.PI / 2);
  for (let i = 0; i < 10; i++) {
    const sg = new THREE.Group();
    const lw = new THREE.Mesh(wingGeoL, gullMat);
    const rw = new THREE.Mesh(wingGeoR, gullMat);
    const body = new THREE.Mesh(gullBodyGeo, gullMat);
    sg.add(lw, rw, body);
    const cx = i < 6 ? 148 : 30;
    const cz = i < 6 ? (i - 3) * 18 : 138;
    const rad = 18 + (i % 4) * 10;
    const by = 22 + (i % 5) * 6;
    const ang = (i / 10) * Math.PI * 2;
    sg.position.set(cx + Math.cos(ang) * rad, by, cz + Math.sin(ang) * rad);
    root.add(sg);
    seagulls.push({
      root: sg,
      leftWing: lw,
      rightWing: rw,
      centerX: cx,
      centerZ: cz,
      radius: rad,
      baseY: by,
      angle: ang,
      speed: 0.32 + (i % 3) * 0.1,
      flapPhase: i * 1.3,
    });
  }

  const setNightFactor = (factor: number) => {
    const f = THREE.MathUtils.clamp(factor, 0, 1.5);
    const emissiveInt = THREE.MathUtils.lerp(0.14, 1.38, Math.min(1, f));
    for (let i = 0; i < facadeMats.length; i++) {
      facadeMats[i].emissiveIntensity = emissiveInt;
    }
    const neonGain = THREE.MathUtils.lerp(1.06, 1.62, Math.min(1, f));
    for (let i = 0; i < neonEntries.length; i++) {
      neonEntries[i].mat.color.setHex(neonEntries[i].baseHex).multiplyScalar(neonGain);
    }
  };

  return {
    root,
    buildings,
    boats,
    palmTrees,
    ferrisWheel,
    skyRings,
    billboards,
    trafficLights,
    seagulls,
    clouds,
    fountainRings,
    setNightFactor,
    dispose: () => {
      disposableGeos.forEach((g) => g.dispose());
      disposableMats.forEach((m) => m.dispose());
    },
  };
}
