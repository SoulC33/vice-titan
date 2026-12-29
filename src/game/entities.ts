import * as THREE from 'three';

export interface HeroRig {
  root: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftEye: THREE.Mesh;
  rightEye: THREE.Mesh;
  capeMesh: THREE.Mesh;
  capeGeo: THREE.PlaneGeometry;
  capeBaseY: Float32Array;
  capeRows: number;
  capeCols: number;
  auraRing: THREE.Mesh;
  contactShadow: THREE.Mesh;
}

export type VehicleKind = 'sports' | 'muscle' | 'convertible' | 'suv' | 'police' | 'swat';

export interface VehicleRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  wheels: THREE.Mesh[];
  lightRed?: THREE.Mesh;
  lightBlue?: THREE.Mesh;
  bodyMat: THREE.MeshPhysicalMaterial;
  headlightMat: THREE.MeshStandardMaterial;
  taillightMat: THREE.MeshStandardMaterial;
}

export interface PedRig {
  root: THREE.Group;
  body: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
}

export interface HeliRig {
  root: THREE.Group;
  mainRotor: THREE.Group;
  tailRotor: THREE.Group;
  spotlight: THREE.Mesh;
  strobeRed: THREE.Mesh;
  strobeBlue: THREE.Mesh;
}

export interface GunshipBossRig {
  root: THREE.Group;
  rotorLeft: THREE.Group;
  rotorRight: THREE.Group;
  coreMat: THREE.MeshBasicMaterial;
}

const VICE_CAR_COLORS = [
  0xff4d7d, // Flamingo rose
  0x1dd3c3, // Seafoam cyan
  0xffa630, // Sunset amber
  0xf8f9fa, // Pearl white
  0x2e86de, // Ocean blue
  0xe84393, // Vice magenta
  0x1e272e, // Midnight slate
  0xff6b6b, // Coral red
];

const NPC_SHIRT_COLORS = [
  0xff6b81, 0x70a1ff, 0x2ed573, 0xffa502, 0xffffff, 0x5352ed, 0xfeca57, 0xff9ff3, 0x48dbfb,
];
const NPC_PANT_COLORS = [0x2f3542, 0x57606f, 0xd2b48c, 0x1e3799, 0x3c6382, 0xf1f2f6];
const SKIN_TONES = [0xf2c9ac, 0xe0ac69, 0xc68642, 0x8d5524, 0xf5d0b5];

/** Zero-dependency geometry merger keeping position + normal attributes for static untextured sub-parts. */
function mergeParts(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalVerts = 0;
  const normalized: THREE.BufferGeometry[] = [];
  for (const raw of geos) {
    const g = raw.index ? raw.toNonIndexed() : raw.clone();
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    normalized.push(g);
    totalVerts += g.getAttribute('position').count;
    raw.dispose();
  }
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  let offset = 0;
  for (const g of normalized) {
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

/** Creates an extruded profile centered on X (width) with forward along +Z and profile in (Z, Y). */
function extrudeSideProfile(
  pts: [number, number][],
  width: number,
  bevelThickness = 0.08,
  bevelSize = 0.06,
  bevelSegments = 2,
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    shape.lineTo(pts[i][0], pts[i][1]);
  }
  shape.closePath();

  const innerDepth = Math.max(0.04, width - bevelThickness * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerDepth,
    bevelEnabled: bevelThickness > 0 && bevelSize > 0,
    bevelThickness,
    bevelSize,
    bevelSegments,
    curveSegments: 6,
  });
  // Extrude runs along +Z, profile sits in (X, Y).
  // Center on extrusion axis, then rotate -Y/2 so profile X becomes +Z (forward) and extrusion spans X.
  geo.translate(0, 0, -innerDepth * 0.5);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/** Creates a symmetric shield/crest ExtrudeGeometry facing +Z. */
function makeShieldGeo(w: number, h: number, depth: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(0, -h * 0.55);
  s.lineTo(w * 0.52, h * 0.14);
  s.lineTo(w * 0.34, h * 0.48);
  s.lineTo(-w * 0.34, h * 0.48);
  s.lineTo(-w * 0.52, h * 0.14);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, {
    depth,
    bevelEnabled: true,
    bevelThickness: depth * 0.35,
    bevelSize: w * 0.035,
    bevelSegments: 2,
  });
  g.translate(0, 0, -depth * 0.5);
  g.computeVertexNormals();
  return g;
}

function makeTransformed<T extends THREE.BufferGeometry>(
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
): T {
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(sx, sy, sz),
  );
  geo.applyMatrix4(m);
  return geo;
}

/* ---------------- Shared geometry caches for high-count entities ---------------- */

interface PedSharedGeos {
  torso: THREE.BufferGeometry;
  pelvis: THREE.BufferGeometry;
  collar: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  hairShort: THREE.BufferGeometry;
  hairBob: THREE.BufferGeometry;
  capDome: THREE.BufferGeometry;
  capBrim: THREE.BufferGeometry;
  armSleeve: THREE.BufferGeometry;
  hand: THREE.BufferGeometry;
  leg: THREE.BufferGeometry;
  shoe: THREE.BufferGeometry;
  glasses: THREE.BufferGeometry;
}
let pedSharedCache: PedSharedGeos | null = null;
function getPedSharedGeos(): PedSharedGeos {
  if (pedSharedCache) return pedSharedCache;
  const torso = mergeParts([
    makeTransformed(new THREE.CylinderGeometry(0.21, 0.165, 0.44, 10), 0, 0.28, 0, 0, 0, 0, 1.05, 1, 0.68),
    makeTransformed(new THREE.SphereGeometry(0.115, 8, 6), -0.17, 0.45, 0, 0, 0, 0, 1.0, 0.72, 0.8),
    makeTransformed(new THREE.SphereGeometry(0.115, 8, 6), 0.17, 0.45, 0, 0, 0, 0, 1.0, 0.72, 0.8),
  ]);
  const pelvis = makeTransformed(new THREE.CylinderGeometry(0.165, 0.175, 0.16, 10), 0, 0.01, 0, 0, 0, 0, 1.05, 1, 0.72);
  const collar = makeTransformed(new THREE.TorusGeometry(0.105, 0.022, 6, 12), 0, 0.51, 0.005, Math.PI / 2, 0, 0);
  const head = mergeParts([
    makeTransformed(new THREE.SphereGeometry(0.135, 10, 9), 0, 0.71, 0, 0, 0, 0, 0.94, 1.08, 0.98),
    makeTransformed(new THREE.CylinderGeometry(0.06, 0.072, 0.11, 8), 0, 0.555, 0),
    makeTransformed(new THREE.SphereGeometry(0.026, 6, 5), 0, 0.695, 0.132, 0, 0, 0, 0.85, 1.2, 1.0),
  ]);
  const hairShort = makeTransformed(
    new THREE.SphereGeometry(0.142, 10, 7, 0, Math.PI * 2, 0, Math.PI * 0.58),
    0,
    0.735,
    -0.012,
    -0.18,
    0,
    0,
    0.96,
    1.02,
    1.02,
  );
  const hairBob = mergeParts([
    makeTransformed(
      new THREE.SphereGeometry(0.148, 10, 7, 0, Math.PI * 2, 0, Math.PI * 0.66),
      0,
      0.735,
      -0.018,
      -0.12,
      0,
      0,
      1.02,
      1.04,
      1.06,
    ),
    makeTransformed(new THREE.CylinderGeometry(0.11, 0.13, 0.18, 8), 0, 0.64, -0.06, 0.14, 0, 0, 1.0, 1, 0.68),
  ]);
  const capDome = makeTransformed(
    new THREE.SphereGeometry(0.144, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.5),
    0,
    0.745,
    0,
    0,
    0,
    0,
    0.98,
    0.96,
    1.02,
  );
  const capBrim = makeTransformed(new THREE.BoxGeometry(0.22, 0.025, 0.14), 0, 0.745, 0.135, 0.16, 0, 0);
  const armSleeve = makeTransformed(new THREE.CapsuleGeometry(0.056, 0.34, 4, 7), 0, -0.22, 0);
  const hand = makeTransformed(new THREE.SphereGeometry(0.052, 7, 6), 0, -0.45, 0.01, 0, 0, 0, 0.85, 1.1, 1.0);
  const leg = makeTransformed(new THREE.CylinderGeometry(0.075, 0.056, 0.74, 8), 0, -0.39, 0);
  const shoe = mergeParts([
    makeTransformed(new THREE.BoxGeometry(0.12, 0.075, 0.22), 0, -0.785, 0.045),
    makeTransformed(new THREE.SphereGeometry(0.06, 6, 5), 0, -0.785, 0.13, 0, 0, 0, 1.0, 0.62, 1.15),
  ]);
  const glasses = mergeParts([
    makeTransformed(new THREE.BoxGeometry(0.095, 0.045, 0.025), -0.052, 0.72, 0.128),
    makeTransformed(new THREE.BoxGeometry(0.095, 0.045, 0.025), 0.052, 0.72, 0.128),
    makeTransformed(new THREE.BoxGeometry(0.04, 0.018, 0.022), 0, 0.725, 0.128),
  ]);

  pedSharedCache = {
    torso,
    pelvis,
    collar,
    head,
    hairShort,
    hairBob,
    capDome,
    capBrim,
    armSleeve,
    hand,
    leg,
    shoe,
    glasses,
  };
  return pedSharedCache;
}

interface WheelGeoPair {
  tire: THREE.BufferGeometry;
  rim: THREE.BufferGeometry;
}
const wheelGeoCache = new Map<string, WheelGeoPair>();
function getWheelGeos(radius: number, width: number): WheelGeoPair {
  const key = `${radius.toFixed(2)}_${width.toFixed(2)}`;
  const cached = wheelGeoCache.get(key);
  if (cached) return cached;

  // Profiled tire: main tread + chamfered sidewalls
  const tireParts: THREE.BufferGeometry[] = [];
  const mainTread = new THREE.CylinderGeometry(radius, radius, width * 0.8, 18);
  mainTread.rotateZ(Math.PI / 2);
  tireParts.push(mainTread);

  const sideRingGeo = new THREE.TorusGeometry(radius * 0.78, radius * 0.21, 8, 18);
  sideRingGeo.rotateY(Math.PI / 2);
  tireParts.push(makeTransformed(sideRingGeo.clone(), -width * 0.26, 0, 0));
  tireParts.push(makeTransformed(sideRingGeo, width * 0.26, 0, 0));

  // Alloy 5-spoke star rim + outer lip + center hub cap
  const rimR = radius * 0.6;
  const rimParts: THREE.BufferGeometry[] = [];
  const barrel = new THREE.CylinderGeometry(rimR, rimR, width * 0.68, 14);
  barrel.rotateZ(Math.PI / 2);
  rimParts.push(barrel);

  const lip = new THREE.TorusGeometry(rimR * 0.94, radius * 0.055, 6, 16);
  lip.rotateY(Math.PI / 2);
  rimParts.push(makeTransformed(lip.clone(), -width * 0.42, 0, 0));
  rimParts.push(makeTransformed(lip, width * 0.42, 0, 0));

  const spokes = 5;
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * Math.PI * 2;
    const spoke = new THREE.BoxGeometry(0.055, rimR * 0.92, radius * 0.14);
    spoke.translate(0, rimR * 0.46, 0);
    spoke.rotateX(a);
    rimParts.push(makeTransformed(spoke.clone(), width * 0.43, 0, 0));
    rimParts.push(makeTransformed(spoke, -width * 0.43, 0, 0));
  }
  const hub = new THREE.CylinderGeometry(rimR * 0.28, rimR * 0.34, width * 0.94, 8);
  hub.rotateZ(Math.PI / 2);
  rimParts.push(hub);

  const pair = {
    tire: mergeParts(tireParts),
    rim: mergeParts(rimParts),
  };
  wheelGeoCache.set(key, pair);
  return pair;
}

/* ============================================================================
 * HERO RIG
 * ============================================================================ */

export function buildHeroModel(
  contactShadowTex: THREE.Texture,
  suitMaps?: { normalMap: THREE.Texture; roughnessMap: THREE.Texture },
): HeroRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.position.y = 1.0; // Hip/center pivot relative to ground feet at y = 0
  root.add(body);

  const suitMat = new THREE.MeshPhysicalMaterial({
    color: 0x124da3,
    roughness: suitMaps ? 0.82 : 0.32,
    metalness: 0.32,
    clearcoat: 0.48,
    clearcoatRoughness: 0.24,
    sheen: 0.6,
    sheenRoughness: 0.45,
    sheenColor: new THREE.Color(0x4b94ff),
    envMapIntensity: 1.32,
    ...(suitMaps
      ? {
          normalMap: suitMaps.normalMap,
          normalScale: new THREE.Vector2(0.55, 0.55),
          roughnessMap: suitMaps.roughnessMap,
        }
      : {}),
  });
  const suitAccentMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b3168,
    roughness: 0.36,
    metalness: 0.46,
    clearcoat: 0.38,
    envMapIntensity: 1.25,
  });
  const redMat = new THREE.MeshPhysicalMaterial({
    color: 0xc91e2e,
    roughness: 0.38,
    metalness: 0.22,
    sheen: 0.45,
    sheenColor: new THREE.Color(0xff5263),
    clearcoat: 0.28,
    envMapIntensity: 1.15,
  });
  const goldMat = new THREE.MeshPhysicalMaterial({
    color: 0xf7c936,
    roughness: 0.16,
    metalness: 0.92,
    clearcoat: 0.4,
    envMapIntensity: 1.6,
  });
  const skinMat = new THREE.MeshPhysicalMaterial({
    color: 0xe8be9e,
    roughness: 0.54,
    metalness: 0.0,
    sheen: 0.32,
    sheenRoughness: 0.65,
    sheenColor: new THREE.Color(0xff8a75),
    envMapIntensity: 0.72,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: 0x151822,
    roughness: 0.52,
    metalness: 0.14,
  });

  // Sculpted V-taper heroic torso (beveled chest + pectorals + lats + abs)
  const torsoShape = new THREE.Shape();
  torsoShape.moveTo(-0.22, -0.02);
  torsoShape.lineTo(0.22, -0.02);
  torsoShape.lineTo(0.35, 0.54);
  torsoShape.lineTo(0.27, 0.7);
  torsoShape.lineTo(0.11, 0.74);
  torsoShape.lineTo(-0.11, 0.74);
  torsoShape.lineTo(-0.27, 0.7);
  torsoShape.lineTo(-0.35, 0.54);
  torsoShape.closePath();

  const torsoGeo = new THREE.ExtrudeGeometry(torsoShape, {
    depth: 0.28,
    bevelEnabled: true,
    bevelThickness: 0.075,
    bevelSize: 0.045,
    bevelSegments: 3,
  });
  torsoGeo.translate(0, 0, -0.14);
  torsoGeo.computeVertexNormals();
  const chest = new THREE.Mesh(torsoGeo, suitMat);
  chest.castShadow = true;
  chest.receiveShadow = true;
  body.add(chest);

  // Sculpted pectoral plates, sternum seam, and abdominal armor panels
  const chestDetailGeo = mergeParts([
    makeTransformed(new THREE.SphereGeometry(0.18, 10, 8), -0.145, 0.49, 0.145, 0.1, 0.12, 0, 1.05, 0.8, 0.62),
    makeTransformed(new THREE.SphereGeometry(0.18, 10, 8), 0.145, 0.49, 0.145, 0.1, -0.12, 0, 1.05, 0.8, 0.62),
    makeTransformed(new THREE.BoxGeometry(0.14, 0.1, 0.08), -0.08, 0.27, 0.165),
    makeTransformed(new THREE.BoxGeometry(0.14, 0.1, 0.08), 0.08, 0.27, 0.165),
    makeTransformed(new THREE.BoxGeometry(0.13, 0.095, 0.075), -0.075, 0.15, 0.155),
    makeTransformed(new THREE.BoxGeometry(0.13, 0.095, 0.075), 0.075, 0.15, 0.155),
    // Back shoulder blades / trapezius contour
    makeTransformed(new THREE.SphereGeometry(0.19, 8, 6), -0.16, 0.56, -0.11, 0, 0, 0.2, 1.0, 0.9, 0.68),
    makeTransformed(new THREE.SphereGeometry(0.19, 8, 6), 0.16, 0.56, -0.11, 0, 0, -0.2, 1.0, 0.9, 0.68),
  ]);
  const chestDetail = new THREE.Mesh(chestDetailGeo, suitMat);
  chestDetail.castShadow = true;
  body.add(chestDetail);

  // Subtle side rib accent piping
  const ribPiping = new THREE.Mesh(
    mergeParts([
      makeTransformed(new THREE.BoxGeometry(0.06, 0.42, 0.26), -0.265, 0.28, 0.0, 0, 0, -0.2),
      makeTransformed(new THREE.BoxGeometry(0.06, 0.42, 0.26), 0.265, 0.28, 0.0, 0, 0, 0.2),
      makeTransformed(new THREE.TorusGeometry(0.16, 0.025, 6, 16), 0, 0.72, 0.0, Math.PI / 2, 0, 0),
    ]),
    suitAccentMat,
  );
  body.add(ribPiping);

  // Contoured red briefs / trunks
  const trunksGeo = mergeParts([
    makeTransformed(new THREE.CylinderGeometry(0.26, 0.22, 0.21, 12), 0, -0.09, 0, 0, 0, 0, 1.04, 1, 0.74),
    makeTransformed(new THREE.SphereGeometry(0.2, 10, 7), 0, -0.14, 0.02, 0, 0, 0, 0.95, 0.65, 0.85),
  ]);
  const trunks = new THREE.Mesh(trunksGeo, redMat);
  trunks.castShadow = true;
  body.add(trunks);

  // Layered gold utility belt with beveled buckle + side pouches + cape clasps
  const beltGeo = mergeParts([
    makeTransformed(new THREE.CylinderGeometry(0.275, 0.27, 0.085, 14), 0, 0.015, 0, 0, 0, 0, 1.05, 1, 0.76),
    makeTransformed(new THREE.BoxGeometry(0.16, 0.115, 0.08), 0, 0.015, 0.21),
    makeTransformed(new THREE.BoxGeometry(0.08, 0.09, 0.11), -0.28, 0.015, 0.05),
    makeTransformed(new THREE.BoxGeometry(0.08, 0.09, 0.11), 0.28, 0.015, 0.05),
    // Twin shoulder cape clasps
    makeTransformed(new THREE.CylinderGeometry(0.055, 0.055, 0.05, 10), -0.18, 0.68, 0.135, Math.PI / 2, 0, 0),
    makeTransformed(new THREE.CylinderGeometry(0.055, 0.055, 0.05, 10), 0.18, 0.68, 0.135, Math.PI / 2, 0, 0),
  ]);
  const belt = new THREE.Mesh(beltGeo, goldMat);
  body.add(belt);

  // Raised beveled diamond chest shield crest (gold border + crimson inset + gold ridge)
  const emblemOuter = new THREE.Mesh(makeShieldGeo(0.32, 0.28, 0.045), goldMat);
  emblemOuter.position.set(0, 0.5, 0.242);
  emblemOuter.rotation.x = -0.1;
  body.add(emblemOuter);

  const emblemInner = new THREE.Mesh(makeShieldGeo(0.24, 0.21, 0.05), redMat);
  emblemInner.position.set(0, 0.502, 0.252);
  emblemInner.rotation.x = -0.1;
  body.add(emblemInner);

  const emblemBar = new THREE.Mesh(
    mergeParts([
      makeTransformed(new THREE.BoxGeometry(0.13, 0.032, 0.032), 0, 0.042, 0),
      makeTransformed(new THREE.BoxGeometry(0.14, 0.03, 0.032), 0, 0.0, 0, 0, 0, -0.35),
      makeTransformed(new THREE.BoxGeometry(0.13, 0.032, 0.032), 0, -0.042, 0),
    ]),
    goldMat,
  );
  emblemBar.position.set(0, 0.505, 0.278);
  emblemBar.rotation.x = -0.1;
  body.add(emblemBar);

  // Head + sculpted jawline + ears + brow + nose + swept hair & iconic curl
  const head = new THREE.Group();
  head.position.set(0, 0.88, 0);
  body.add(head);

  const headGeo = mergeParts([
    makeTransformed(new THREE.CylinderGeometry(0.1, 0.135, 0.19, 10), 0, -0.075, -0.01),
    // Upper cranium
    makeTransformed(new THREE.SphereGeometry(0.175, 14, 12), 0, 0.185, -0.01, 0, 0, 0, 0.92, 1.02, 1.02),
    // Heroic square jawline & chin
    makeTransformed(new THREE.CylinderGeometry(0.148, 0.115, 0.15, 10), 0, 0.08, 0.025, 0.12, 0, 0, 1.0, 1, 0.95),
    makeTransformed(new THREE.SphereGeometry(0.085, 8, 6), 0, 0.02, 0.078, 0, 0, 0, 1.05, 0.72, 0.88),
    // Subtle brow ridge & nose bridge
    makeTransformed(new THREE.BoxGeometry(0.21, 0.036, 0.08), 0, 0.2, 0.135),
    makeTransformed(new THREE.ConeGeometry(0.032, 0.09, 5), 0, 0.13, 0.17, Math.PI * 0.14, 0, 0, 0.85, 1, 1.1),
    // Ears
    makeTransformed(new THREE.SphereGeometry(0.042, 6, 5), -0.16, 0.145, -0.01, 0, 0, 0, 0.55, 1.15, 0.85),
    makeTransformed(new THREE.SphereGeometry(0.042, 6, 5), 0.16, 0.145, -0.01, 0, 0, 0, 0.55, 1.15, 0.85),
  ]);
  const skull = new THREE.Mesh(headGeo, skinMat);
  skull.castShadow = true;
  head.add(skull);

  // Sculpted swept-back hair + sideburns + iconic S-curl forelock
  const hairGeo = mergeParts([
    makeTransformed(
      new THREE.SphereGeometry(0.184, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58),
      0,
      0.21,
      -0.02,
      -0.28,
      0,
      0,
      0.95,
      1.04,
      1.06,
    ),
    // Swept top wave ridge
    makeTransformed(new THREE.CapsuleGeometry(0.075, 0.16, 5, 8), 0.02, 0.34, 0.05, Math.PI * 0.44, 0, -0.22, 1.15, 1, 0.72),
    makeTransformed(new THREE.CapsuleGeometry(0.068, 0.14, 5, 8), -0.06, 0.33, 0.03, Math.PI * 0.46, 0, 0.18, 1.0, 1, 0.72),
    // Sideburns
    makeTransformed(new THREE.BoxGeometry(0.045, 0.13, 0.07), -0.155, 0.15, 0.025),
    makeTransformed(new THREE.BoxGeometry(0.045, 0.13, 0.07), 0.155, 0.15, 0.025),
    // Iconic curled forelock
    makeTransformed(new THREE.TorusGeometry(0.042, 0.02, 6, 10, Math.PI * 1.45), 0.045, 0.255, 0.165, 0.2, 0.1, -0.7),
  ]);
  const hair = new THREE.Mesh(hairGeo, hairMat);
  hair.castShadow = true;
  head.add(hair);

  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x1a2230 });
  const leftEye = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.03, 0.028), eyeMat.clone());
  leftEye.position.set(-0.072, 0.168, 0.158);
  head.add(leftEye);

  const rightEye = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.03, 0.028), eyeMat.clone());
  rightEye.position.set(0.072, 0.168, 0.158);
  head.add(rightEye);

  // Arms: sculpted deltoid, bicep, elbow, tapered forearm, gold/red wrist cuff, articulated fist
  const makeArm = (side: -1 | 1) => {
    const g = new THREE.Group();
    g.position.set(side * 0.42, 0.62, 0);

    const armSuitGeo = mergeParts([
      makeTransformed(new THREE.SphereGeometry(0.145, 10, 9), side * 0.01, 0.0, 0, 0, 0, 0, 1.05, 0.96, 0.96),
      makeTransformed(new THREE.CylinderGeometry(0.118, 0.098, 0.3, 10), side * 0.02, -0.17, 0, 0, 0, side * 0.06),
      makeTransformed(new THREE.SphereGeometry(0.092, 8, 7), side * 0.03, -0.32, 0.01),
      makeTransformed(new THREE.CylinderGeometry(0.098, 0.076, 0.29, 10), side * 0.03, -0.47, 0.015),
    ]);
    const armSuit = new THREE.Mesh(armSuitGeo, suitMat);
    armSuit.castShadow = true;
    g.add(armSuit);

    // Subtle red gauntlet cuff trim
    const cuff = new THREE.Mesh(
      makeTransformed(new THREE.CylinderGeometry(0.088, 0.082, 0.055, 10), side * 0.03, -0.585, 0.015),
      redMat,
    );
    g.add(cuff);

    // Articulated fist + thumb
    const fistGeo = mergeParts([
      makeTransformed(new THREE.SphereGeometry(0.092, 9, 8), side * 0.03, -0.665, 0.02, 0, 0, 0, 0.9, 1.05, 1.02),
      makeTransformed(new THREE.CapsuleGeometry(0.032, 0.055, 3, 6), -side * 0.035, -0.65, 0.085, Math.PI * 0.35, 0, side * 0.35),
    ]);
    const fist = new THREE.Mesh(fistGeo, skinMat);
    fist.castShadow = true;
    g.add(fist);

    body.add(g);
    return g;
  };
  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);

  // Legs: muscular tapered thighs, knee joint, flared V-cut crimson boots with soles & gold trim
  const makeLeg = (side: -1 | 1) => {
    const g = new THREE.Group();
    g.position.set(side * 0.16, -0.14, 0);

    const thighGeo = mergeParts([
      makeTransformed(new THREE.SphereGeometry(0.128, 10, 8), 0, -0.02, 0, 0, 0, 0, 0.96, 1.05, 1.0),
      makeTransformed(new THREE.CylinderGeometry(0.132, 0.105, 0.44, 10), 0, -0.24, 0, 0, 0, 0, 0.96, 1, 1.04),
      makeTransformed(new THREE.SphereGeometry(0.104, 8, 7), 0, -0.45, 0.025, 0, 0, 0, 0.92, 0.92, 1.0),
    ]);
    const thigh = new THREE.Mesh(thighGeo, suitMat);
    thigh.castShadow = true;
    g.add(thigh);

    const bootGeo = mergeParts([
      // Sculpted calf
      makeTransformed(new THREE.CylinderGeometry(0.114, 0.086, 0.39, 10), 0, -0.63, -0.005, 0, 0, 0, 0.98, 1, 1.05),
      // Molded V-cut knee cuff
      makeTransformed(new THREE.CylinderGeometry(0.122, 0.114, 0.08, 10), 0, -0.445, 0.01, -0.18, 0, 0, 1.0, 1, 1.06),
      // Shaped boot foot + rounded toe cap + heel
      makeTransformed(new THREE.BoxGeometry(0.19, 0.105, 0.31), 0, -0.825, 0.055),
      makeTransformed(new THREE.SphereGeometry(0.095, 8, 6), 0, -0.825, 0.19, 0, 0, 0, 0.98, 0.56, 1.08),
      makeTransformed(new THREE.BoxGeometry(0.17, 0.05, 0.11), 0, -0.86, -0.035),
    ]);
    const boot = new THREE.Mesh(bootGeo, redMat);
    boot.castShadow = true;
    g.add(boot);

    // Thin gold V-boot rim accent
    const bootTrim = new THREE.Mesh(
      makeTransformed(new THREE.TorusGeometry(0.116, 0.015, 5, 12), 0, -0.415, 0.015, Math.PI / 2 - 0.18, 0, 0),
      goldMat,
    );
    g.add(bootTrim);

    body.add(g);
    return g;
  };
  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);

  // Higher-resolution flowing cape (7 x 11 vertices, keeping interface dynamic for animateHeroCape)
  const capeCols = 7;
  const capeRows = 11;
  const capeGeo = new THREE.PlaneGeometry(0.96, 1.9, capeCols - 1, capeRows - 1);
  const posAttr = capeGeo.attributes.position as THREE.BufferAttribute;
  const capeBaseY = new Float32Array(posAttr.count);
  for (let i = 0; i < posAttr.count; i++) {
    const y = posAttr.getY(i) - 0.95;
    const rowT = Math.min(1, Math.max(0, -y / 1.9));
    const x = posAttr.getX(i) * (0.68 + rowT * 0.66);
    posAttr.setXYZ(i, x, y, -0.02);
    capeBaseY[i] = y;
  }
  capeGeo.computeVertexNormals();

  const capeMat = new THREE.MeshPhysicalMaterial({
    color: 0xc81b28,
    roughness: 0.66,
    metalness: 0.05,
    sheen: 0.65,
    sheenRoughness: 0.55,
    sheenColor: new THREE.Color(0xff5263),
    side: THREE.DoubleSide,
    envMapIntensity: 0.9,
  });
  const capeMesh = new THREE.Mesh(capeGeo, capeMat);
  capeMesh.position.set(0, 0.7, -0.19);
  capeMesh.castShadow = true;
  body.add(capeMesh);

  // Subtle supersonic shock ring around shoulders during boost
  const auraGeo = new THREE.RingGeometry(0.8, 1.38, 32);
  const auraMat = new THREE.MeshBasicMaterial({
    color: 0xffeef6,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const auraRing = new THREE.Mesh(auraGeo, auraMat);
  auraRing.position.set(0, 0.65, 0.35);
  body.add(auraRing);

  // Soft contact shadow decal (projected dynamically to ground beneath hero)
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.1, 2.1),
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    }),
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.04;
  root.add(contactShadow);

  return {
    root,
    body,
    head,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    leftEye,
    rightEye,
    capeMesh,
    capeGeo,
    capeBaseY,
    capeRows,
    capeCols,
    auraRing,
    contactShadow,
  };
}

/* ============================================================================
 * VEHICLES (Sculpted Beveled Profiles + Multi-Spoke Wheels)
 * ============================================================================ */

export function buildVehicleModel(kind: VehicleKind, colorOverride?: number): VehicleRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const isPolice = kind === 'police';
  const isSwat = kind === 'swat';
  const isSuv = kind === 'suv';
  const isSports = kind === 'sports';
  const isMuscle = kind === 'muscle';
  const isConvertible = kind === 'convertible';

  const baseColor = isPolice
    ? 0x161a24
    : isSwat
      ? 0x262d38
      : (colorOverride ?? VICE_CAR_COLORS[Math.floor(Math.random() * VICE_CAR_COLORS.length)]);

  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: baseColor,
    roughness: isSwat ? 0.54 : 0.18,
    metalness: isSwat ? 0.3 : 0.62,
    clearcoat: isSwat ? 0.14 : 0.96,
    clearcoatRoughness: isSwat ? 0.45 : 0.08,
    envMapIntensity: isSwat ? 0.95 : 1.5,
  });

  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x171a22,
    roughness: 0.68,
    metalness: 0.28,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xd8e0ea,
    roughness: 0.18,
    metalness: 0.9,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x162b42,
    roughness: 0.1,
    metalness: 0.68,
    clearcoat: 0.95,
  });
  const wheelMat = new THREE.MeshStandardMaterial({
    color: 0x17181c,
    roughness: 0.86,
    metalness: 0.08,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.22,
    metalness: 0.88,
  });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xfff4d6,
    emissive: 0xffe49c,
    emissiveIntensity: 0.92,
    roughness: 0.18,
  });
  const taillightMat = new THREE.MeshStandardMaterial({
    color: 0xff2a3c,
    emissive: 0xe61c2b,
    emissiveIntensity: 0.88,
    roughness: 0.24,
  });

  const w = isSwat ? 2.55 : isSuv ? 2.15 : isSports ? 2.08 : 2.0;
  const len = isSwat ? 5.95 : isSuv ? 4.82 : isSports ? 4.72 : 4.56;
  const wheelR = isSwat ? 0.54 : isSuv ? 0.45 : 0.37;
  const wheelW = isSwat ? 0.42 : 0.33;
  const groundClear = wheelR * 0.62;
  const halfLen = len * 0.5;

  // Tailored extruded side profiles (points in [z, y], forward is +Z)
  let bodyProfile: [number, number][];
  let glassProfile: [number, number][] | null = null;
  let roofBarY = 1.5;
  let cabZ = -0.2;

  if (isSports) {
    bodyProfile = [
      [-halfLen, groundClear + 0.1],
      [-halfLen + 0.08, groundClear + 0.66],
      [-1.35, groundClear + 0.72],
      [-0.75, groundClear + 1.12], // sleek fastback slope
      [0.12, groundClear + 1.1],
      [0.92, groundClear + 0.62], // steep raked windshield
      [halfLen - 0.12, groundClear + 0.42], // wedge nose
      [halfLen, groundClear + 0.16],
      [halfLen - 0.08, groundClear],
      [-halfLen + 0.12, groundClear],
    ];
    glassProfile = [
      [-1.12, groundClear + 0.72],
      [-0.72, groundClear + 1.04],
      [0.08, groundClear + 1.03],
      [0.82, groundClear + 0.64],
    ];
    roofBarY = groundClear + 1.16;
  } else if (isMuscle) {
    bodyProfile = [
      [-halfLen, groundClear + 0.14],
      [-halfLen + 0.05, groundClear + 0.74],
      [-1.4, groundClear + 0.78],
      [-0.82, groundClear + 1.24],
      [0.25, groundClear + 1.24],
      [0.95, groundClear + 0.78], // long classic muscle hood
      [halfLen - 0.06, groundClear + 0.68],
      [halfLen, groundClear + 0.24],
      [halfLen - 0.08, groundClear],
      [-halfLen + 0.08, groundClear],
    ];
    glassProfile = [
      [-1.18, groundClear + 0.8],
      [-0.78, groundClear + 1.16],
      [0.2, groundClear + 1.16],
      [0.86, groundClear + 0.8],
    ];
    roofBarY = groundClear + 1.3;
  } else if (isConvertible) {
    bodyProfile = [
      [-halfLen, groundClear + 0.14],
      [-halfLen + 0.06, groundClear + 0.68],
      [-0.95, groundClear + 0.72],
      [-0.85, groundClear + 0.64],
      [0.85, groundClear + 0.64],
      [1.0, groundClear + 0.7],
      [halfLen - 0.06, groundClear + 0.56],
      [halfLen, groundClear + 0.2],
      [halfLen - 0.08, groundClear],
      [-halfLen + 0.08, groundClear],
    ];
    roofBarY = groundClear + 1.12;
  } else if (isSuv) {
    bodyProfile = [
      [-halfLen, groundClear + 0.16],
      [-halfLen + 0.06, groundClear + 1.56],
      [-1.65, groundClear + 1.66],
      [0.35, groundClear + 1.66],
      [1.12, groundClear + 0.94],
      [halfLen - 0.08, groundClear + 0.82],
      [halfLen, groundClear + 0.28],
      [halfLen - 0.1, groundClear],
      [-halfLen + 0.12, groundClear],
    ];
    glassProfile = [
      [-halfLen + 0.22, groundClear + 0.98],
      [-halfLen + 0.22, groundClear + 1.52],
      [0.32, groundClear + 1.52],
      [1.02, groundClear + 0.96],
    ];
    roofBarY = groundClear + 1.72;
    cabZ = -0.3;
  } else if (isSwat) {
    bodyProfile = [
      [-halfLen, groundClear + 0.2],
      [-halfLen + 0.08, groundClear + 2.28],
      [-1.9, groundClear + 2.42],
      [0.95, groundClear + 2.42],
      [1.65, groundClear + 1.52], // sloped armored windshield
      [halfLen - 0.14, groundClear + 1.32],
      [halfLen, groundClear + 0.42],
      [halfLen - 0.16, groundClear],
      [-halfLen + 0.16, groundClear],
    ];
    glassProfile = [
      [0.88, groundClear + 1.56],
      [0.88, groundClear + 2.15],
      [1.05, groundClear + 2.15],
      [1.56, groundClear + 1.56],
    ];
    roofBarY = groundClear + 2.5;
    cabZ = 0.05;
  } else {
    // Police cruiser
    bodyProfile = [
      [-halfLen, groundClear + 0.14],
      [-halfLen + 0.06, groundClear + 0.72],
      [-1.45, groundClear + 0.76],
      [-0.86, groundClear + 1.3],
      [0.34, groundClear + 1.3],
      [1.02, groundClear + 0.76],
      [halfLen - 0.06, groundClear + 0.62],
      [halfLen, groundClear + 0.22],
      [halfLen - 0.08, groundClear],
      [-halfLen + 0.08, groundClear],
    ];
    glassProfile = [
      [-1.24, groundClear + 0.78],
      [-0.82, groundClear + 1.2],
      [0.3, groundClear + 1.2],
      [0.92, groundClear + 0.78],
    ];
    roofBarY = groundClear + 1.36;
    cabZ = -0.22;
  }

  const hullGeo = extrudeSideProfile(bodyProfile, w, isSwat ? 0.09 : 0.12, isSwat ? 0.05 : 0.075, 2);
  const chassis = new THREE.Mesh(hullGeo, bodyMat);
  chassis.castShadow = true;
  chassis.receiveShadow = true;
  bodyGroup.add(chassis);

  // Police white center doors & roof contrast panel
  if (isPolice) {
    const whiteMat = new THREE.MeshPhysicalMaterial({
      color: 0xf4f6f9,
      roughness: 0.24,
      metalness: 0.2,
      clearcoat: 0.85,
    });
    const doorsGeo = mergeParts([
      makeTransformed(new THREE.BoxGeometry(w + 0.035, 0.56, len * 0.42), 0, groundClear + 0.42, -0.15),
      makeTransformed(new THREE.BoxGeometry(w * 0.88, 0.54, 1.22), 0, groundClear + 1.04, -0.24),
    ]);
    bodyGroup.add(new THREE.Mesh(doorsGeo, whiteMat));
  }

  // Sculpted wrap-around greenhouse glass band
  if (glassProfile) {
    const winGeo = extrudeSideProfile(glassProfile, w * 1.015, 0.03, 0.02, 1);
    const winBand = new THREE.Mesh(winGeo, glassMat);
    bodyGroup.add(winBand);
  }

  // Shared exterior trim parts (merged per vehicle for crisp detail with minimal draw calls)
  const trimParts: THREE.BufferGeometry[] = [];
  const chromeParts: THREE.BufferGeometry[] = [];

  // Front & rear sculpted bumpers + splitter / diffuser
  trimParts.push(
    makeTransformed(new THREE.BoxGeometry(w * 1.03, isSwat ? 0.34 : 0.18, 0.24), 0, groundClear + 0.14, halfLen + 0.02),
    makeTransformed(new THREE.BoxGeometry(w * 1.03, isSwat ? 0.32 : 0.18, 0.24), 0, groundClear + 0.15, -halfLen - 0.02),
  );
  // Front recessed grille slats
  const grilleY = groundClear + (isSwat ? 0.72 : isSuv ? 0.48 : 0.29);
  trimParts.push(makeTransformed(new THREE.BoxGeometry(w * 0.58, isSwat ? 0.48 : 0.22, 0.08), 0, grilleY, halfLen + 0.02));
  for (let i = -1; i <= 1; i++) {
    chromeParts.push(
      makeTransformed(new THREE.BoxGeometry(w * 0.54, 0.026, 0.095), 0, grilleY + i * (isSwat ? 0.12 : 0.055), halfLen + 0.025),
    );
  }

  // Side mirrors & door handles
  const mirrorY = groundClear + (isSwat ? 1.5 : isSuv ? 0.96 : 0.72);
  const mirrorZ = isSwat ? 1.2 : 0.65;
  for (const sx of [-1, 1]) {
    trimParts.push(
      makeTransformed(new THREE.BoxGeometry(0.18, 0.12, 0.2), sx * (w * 0.5 + 0.09), mirrorY, mirrorZ),
      makeTransformed(new THREE.BoxGeometry(0.12, 0.04, 0.06), sx * (w * 0.5 + 0.03), mirrorY - 0.06, mirrorZ),
    );
    chromeParts.push(
      makeTransformed(new THREE.BoxGeometry(0.045, 0.045, 0.2), sx * (w * 0.5 + 0.02), groundClear + (isSwat ? 1.25 : 0.56), -0.05),
    );
    // Flared wheel arch eyebrows
    for (const wz of [len * 0.32, -len * 0.32]) {
      trimParts.push(
        makeTransformed(
          new THREE.TorusGeometry(wheelR + 0.075, isSwat ? 0.09 : 0.05, 6, 12, Math.PI),
          sx * (w * 0.485),
          wheelR,
          wz,
          0,
          Math.PI / 2,
          0,
        ),
      );
    }
  }

  // Exhaust tips
  for (const ex of isSports || isMuscle ? [-0.55, -0.35, 0.35, 0.55] : [-0.52, 0.52]) {
    chromeParts.push(
      makeTransformed(new THREE.CylinderGeometry(0.055, 0.06, 0.22, 8), ex, groundClear + 0.06, -halfLen - 0.08, Math.PI / 2, 0, 0),
    );
  }

  // Kind-specific signature silhouettes
  if (isSports) {
    // Aggressive GT gooseneck rear wing with endplates
    trimParts.push(
      makeTransformed(new THREE.BoxGeometry(w * 0.96, 0.07, 0.38), 0, groundClear + 1.02, -halfLen + 0.16, 0.12, 0, 0),
      makeTransformed(new THREE.BoxGeometry(0.06, 0.26, 0.44), -w * 0.48, groundClear + 1.02, -halfLen + 0.16),
      makeTransformed(new THREE.BoxGeometry(0.06, 0.26, 0.44), w * 0.48, groundClear + 1.02, -halfLen + 0.16),
      makeTransformed(new THREE.BoxGeometry(0.08, 0.32, 0.18), -w * 0.28, groundClear + 0.84, -halfLen + 0.24, -0.22, 0, 0),
      makeTransformed(new THREE.BoxGeometry(0.08, 0.32, 0.18), w * 0.28, groundClear + 0.84, -halfLen + 0.24, -0.22, 0, 0),
      // Rear diffuser fins
      makeTransformed(new THREE.BoxGeometry(w * 0.72, 0.16, 0.18), 0, groundClear + 0.08, -halfLen - 0.03),
      makeTransformed(new THREE.BoxGeometry(0.05, 0.16, 0.22), -0.45, groundClear + 0.08, -halfLen - 0.04),
      makeTransformed(new THREE.BoxGeometry(0.05, 0.16, 0.22), 0.45, groundClear + 0.08, -halfLen - 0.04),
      // Side intake scoops
      makeTransformed(new THREE.BoxGeometry(0.09, 0.26, 0.65), -w * 0.51, groundClear + 0.38, -0.65),
      makeTransformed(new THREE.BoxGeometry(0.09, 0.26, 0.65), w * 0.51, groundClear + 0.38, -0.65),
    );
  } else if (isMuscle) {
    // Raised hood shaker scoop + rear window louvers + chrome bumpers
    trimParts.push(
      makeTransformed(new THREE.BoxGeometry(0.76, 0.18, 0.92), 0, groundClear + 0.82, 1.32),
      makeTransformed(new THREE.BoxGeometry(0.68, 0.09, 0.12), 0, groundClear + 0.84, 1.79),
    );
    chromeParts.push(
      makeTransformed(new THREE.BoxGeometry(w * 1.06, 0.16, 0.18), 0, groundClear + 0.22, halfLen + 0.06),
      makeTransformed(new THREE.BoxGeometry(w * 1.06, 0.16, 0.18), 0, groundClear + 0.24, -halfLen - 0.06),
    );
    for (let i = 0; i < 4; i++) {
      trimParts.push(
        makeTransformed(new THREE.BoxGeometry(w * 0.72, 0.04, 0.12), 0, groundClear + 0.92 + i * 0.09, -1.16 + i * 0.13, 0.3, 0, 0),
      );
    }
  } else if (isConvertible) {
    // Windshield frame + A-pillars + interior seats + steering wheel + twin roll hoops
    const windshield = new THREE.Mesh(
      makeTransformed(new THREE.BoxGeometry(w * 0.86, 0.44, 0.07), 0, groundClear + 0.86, 0.84, -0.45, 0, 0),
      glassMat,
    );
    bodyGroup.add(windshield);
    trimParts.push(
      makeTransformed(new THREE.BoxGeometry(w * 0.9, 0.06, 0.09), 0, groundClear + 1.06, 0.74),
      makeTransformed(new THREE.BoxGeometry(0.07, 0.52, 0.09), -w * 0.43, groundClear + 0.86, 0.84, -0.45, 0, 0),
      makeTransformed(new THREE.BoxGeometry(0.07, 0.52, 0.09), w * 0.43, groundClear + 0.86, 0.84, -0.45, 0, 0),
      // Dashboard cowl + steering wheel
      makeTransformed(new THREE.BoxGeometry(w * 0.82, 0.24, 0.38), 0, groundClear + 0.68, 0.72),
      makeTransformed(new THREE.TorusGeometry(0.15, 0.025, 6, 12), -0.38, groundClear + 0.79, 0.5, -0.35, 0, 0),
    );
    chromeParts.push(
      makeTransformed(new THREE.TorusGeometry(0.24, 0.036, 6, 12, Math.PI), -0.44, groundClear + 0.74, -0.78),
      makeTransformed(new THREE.TorusGeometry(0.24, 0.036, 6, 12, Math.PI), 0.44, groundClear + 0.74, -0.78),
    );
    const leatherMat = new THREE.MeshStandardMaterial({ color: 0x6b422e, roughness: 0.74, metalness: 0.05 });
    const seatsGeo = mergeParts([
      makeTransformed(new THREE.BoxGeometry(w * 0.82, 0.22, 1.55), 0, groundClear + 0.56, -0.05),
      makeTransformed(new THREE.BoxGeometry(0.56, 0.42, 0.16), -0.44, groundClear + 0.74, -0.32, -0.15, 0, 0),
      makeTransformed(new THREE.BoxGeometry(0.56, 0.42, 0.16), 0.44, groundClear + 0.74, -0.32, -0.15, 0, 0),
      makeTransformed(new THREE.BoxGeometry(0.28, 0.16, 0.14), -0.44, groundClear + 0.96, -0.36),
      makeTransformed(new THREE.BoxGeometry(0.28, 0.16, 0.14), 0.44, groundClear + 0.96, -0.36),
    ]);
    bodyGroup.add(new THREE.Mesh(seatsGeo, leatherMat));
  } else if (isSuv) {
    // Roof rack rails + crossbars + rear mounted spare tire + side running boards
    for (const sx of [-1, 1]) {
      chromeParts.push(
        makeTransformed(new THREE.CylinderGeometry(0.035, 0.035, 2.2, 6), sx * (w * 0.38), roofBarY, -0.68, Math.PI / 2, 0, 0),
      );
      trimParts.push(makeTransformed(new THREE.BoxGeometry(0.22, 0.08, 2.25), sx * (w * 0.52), groundClear + 0.06, -0.05));
    }
    trimParts.push(
      makeTransformed(new THREE.BoxGeometry(w * 0.78, 0.05, 0.1), 0, roofBarY, -1.25),
      makeTransformed(new THREE.BoxGeometry(w * 0.78, 0.05, 0.1), 0, roofBarY, -0.1),
      makeTransformed(new THREE.CylinderGeometry(0.42, 0.42, 0.28, 12), 0, groundClear + 0.88, -halfLen - 0.12, Math.PI / 2, 0, 0),
    );
  } else if (isPolice) {
    // Heavy front push-bar bumper + rear whip antenna
    trimParts.push(
      makeTransformed(new THREE.BoxGeometry(0.11, 0.55, 0.22), -0.46, groundClear + 0.38, halfLen + 0.15),
      makeTransformed(new THREE.BoxGeometry(0.11, 0.55, 0.22), 0.46, groundClear + 0.38, halfLen + 0.15),
      makeTransformed(new THREE.BoxGeometry(1.06, 0.08, 0.08), 0, groundClear + 0.58, halfLen + 0.2),
      makeTransformed(new THREE.BoxGeometry(1.06, 0.08, 0.08), 0, groundClear + 0.28, halfLen + 0.2),
      makeTransformed(new THREE.CylinderGeometry(0.014, 0.022, 0.95, 5), -w * 0.36, groundClear + 1.18, -halfLen + 0.42),
    );
  } else if (isSwat) {
    // Heavy armored bullbar + roof turret hatch + grab rails + rear ladder + armored side steps
    trimParts.push(
      makeTransformed(new THREE.BoxGeometry(w * 0.96, 0.72, 0.34), 0, groundClear + 0.55, halfLen + 0.18),
      makeTransformed(new THREE.CylinderGeometry(0.62, 0.72, 0.28, 10), 0, roofBarY + 0.05, -0.7),
      makeTransformed(new THREE.BoxGeometry(0.14, 0.95, 0.14), -w * 0.25, groundClear + 1.0, -halfLen - 0.14),
      makeTransformed(new THREE.BoxGeometry(0.14, 0.95, 0.14), w * 0.25, groundClear + 1.0, -halfLen - 0.14),
      makeTransformed(new THREE.BoxGeometry(w * 0.5, 0.08, 0.14), 0, groundClear + 0.72, -halfLen - 0.16),
      makeTransformed(new THREE.BoxGeometry(w * 0.5, 0.08, 0.14), 0, groundClear + 1.15, -halfLen - 0.16),
      makeTransformed(new THREE.BoxGeometry(0.28, 0.1, 3.6), -w * 0.53, groundClear + 0.12, -0.15),
      makeTransformed(new THREE.BoxGeometry(0.28, 0.1, 3.6), w * 0.53, groundClear + 0.12, -0.15),
    );
  }

  if (trimParts.length > 0) {
    const trimMesh = new THREE.Mesh(mergeParts(trimParts), trimMat);
    trimMesh.castShadow = true;
    bodyGroup.add(trimMesh);
  }
  if (chromeParts.length > 0) {
    bodyGroup.add(new THREE.Mesh(mergeParts(chromeParts), chromeMat));
  }

  // Headlight & taillight sculpted lenses
  const hlY = groundClear + (isSwat ? 0.88 : isSuv ? 0.56 : 0.36);
  const tlY = groundClear + (isSwat ? 1.15 : isSuv ? 0.78 : 0.44);
  const hlGeo = mergeParts([
    makeTransformed(new THREE.BoxGeometry(0.46, 0.14, 0.09), -w * 0.34, hlY, halfLen + 0.025),
    makeTransformed(new THREE.BoxGeometry(0.46, 0.14, 0.09), w * 0.34, hlY, halfLen + 0.025),
  ]);
  bodyGroup.add(new THREE.Mesh(hlGeo, headlightMat));

  const tlGeo = mergeParts([
    makeTransformed(new THREE.BoxGeometry(0.54, 0.13, 0.09), -w * 0.32, tlY, -halfLen - 0.025),
    makeTransformed(new THREE.BoxGeometry(0.54, 0.13, 0.09), w * 0.32, tlY, -halfLen - 0.025),
  ]);
  bodyGroup.add(new THREE.Mesh(tlGeo, taillightMat));

  // Police/SWAT aerodynamic dual-pod flashing lightbar
  let lightRed: THREE.Mesh | undefined;
  let lightBlue: THREE.Mesh | undefined;
  if (isPolice || isSwat) {
    const barY = roofBarY + 0.02;
    const barBase = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.09, 0.34), trimMat);
    barBase.position.set(0, barY, cabZ + 0.18);
    bodyGroup.add(barBase);

    lightRed = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.11, 0.34, 4, 8),
      new THREE.MeshBasicMaterial({ color: 0xff2233 }),
    );
    lightRed.rotation.z = Math.PI / 2;
    lightRed.position.set(-0.36, barY + 0.09, cabZ + 0.18);

    lightBlue = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.11, 0.34, 4, 8),
      new THREE.MeshBasicMaterial({ color: 0x2288ff }),
    );
    lightBlue.rotation.z = Math.PI / 2;
    lightBlue.position.set(0.36, barY + 0.09, cabZ + 0.18);
    bodyGroup.add(lightRed, lightBlue);
  }

  // 4 grounded multi-spoke wheels (shared cached geometry per size!)
  const wheels: THREE.Mesh[] = [];
  const { tire: wheelGeo, rim: rimGeo } = getWheelGeos(wheelR, wheelW);

  const zOff = len * 0.32;
  const xOff = w * 0.485;
  const positions: [number, number][] = [
    [-xOff, zOff],
    [xOff, zOff],
    [-xOff, -zOff],
    [xOff, -zOff],
  ];
  for (const [wx, wz] of positions) {
    const tire = new THREE.Mesh(wheelGeo, wheelMat);
    tire.position.set(wx, wheelR, wz);
    tire.castShadow = true;
    const rim = new THREE.Mesh(rimGeo, rimMat);
    tire.add(rim);
    bodyGroup.add(tire);
    wheels.push(tire);
  }

  return {
    root,
    bodyGroup,
    wheels,
    lightRed,
    lightBlue,
    bodyMat,
    headlightMat,
    taillightMat,
  };
}

/* ============================================================================
 * PEDESTRIANS (Shared Sculpted Geometries)
 * ============================================================================ */

export function buildPedestrianModel(seed: number): PedRig {
  const g = getPedSharedGeos();
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.position.y = 0.88;
  root.add(body);

  const shirtColor = NPC_SHIRT_COLORS[Math.abs(seed) % NPC_SHIRT_COLORS.length];
  const pantColor = NPC_PANT_COLORS[Math.abs(seed * 3) % NPC_PANT_COLORS.length];
  const skinColor = SKIN_TONES[Math.abs(seed * 7) % SKIN_TONES.length];

  const shirtMat = new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.74 });
  const pantMat = new THREE.MeshStandardMaterial({ color: pantColor, roughness: 0.8 });
  const skinMat = new THREE.MeshStandardMaterial({ color: skinColor, roughness: 0.65 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: seed % 2 === 0 ? 0xf1f5f9 : 0x222630, roughness: 0.6 });
  const hairMat = new THREE.MeshStandardMaterial({
    color: seed % 3 === 0 ? 0x1a1a22 : seed % 3 === 1 ? 0x5c3c24 : 0xc49a5c,
    roughness: 0.82,
  });

  const torso = new THREE.Mesh(g.torso, shirtMat);
  torso.castShadow = true;
  body.add(torso);
  body.add(new THREE.Mesh(g.collar, shirtMat));
  body.add(new THREE.Mesh(g.pelvis, pantMat));

  const head = new THREE.Mesh(g.head, skinMat);
  head.castShadow = true;
  body.add(head);

  const style = Math.abs(seed) % 3;
  if (style === 0) {
    body.add(new THREE.Mesh(g.hairShort, hairMat));
  } else if (style === 1) {
    body.add(new THREE.Mesh(g.hairBob, hairMat));
  } else {
    body.add(new THREE.Mesh(g.capDome, pantMat));
    body.add(new THREE.Mesh(g.capBrim, pantMat));
  }

  if (seed % 4 === 0) {
    const shadeMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.25, metalness: 0.65 });
    body.add(new THREE.Mesh(g.glasses, shadeMat));
  }

  const makeArm = (s: -1 | 1) => {
    const ag = new THREE.Group();
    ag.position.set(s * 0.255, 0.45, 0);
    ag.add(new THREE.Mesh(g.armSleeve, shirtMat));
    ag.add(new THREE.Mesh(g.hand, skinMat));
    body.add(ag);
    return ag;
  };
  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);

  const makeLeg = (s: -1 | 1) => {
    const lg = new THREE.Group();
    lg.position.set(s * 0.1, -0.04, 0);
    lg.add(new THREE.Mesh(g.leg, pantMat));
    lg.add(new THREE.Mesh(g.shoe, shoeMat));
    body.add(lg);
    return lg;
  };
  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);

  return { root, body, leftArm, rightArm, leftLeg, rightLeg };
}

/* ============================================================================
 * POLICE HELICOPTER
 * ============================================================================ */

export function buildHelicopterModel(): HeliRig {
  const root = new THREE.Group();

  const hullMat = new THREE.MeshStandardMaterial({
    color: 0x1a2230,
    roughness: 0.34,
    metalness: 0.56,
  });
  const whiteMat = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    roughness: 0.32,
    metalness: 0.22,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x142b44,
    roughness: 0.1,
    metalness: 0.76,
    clearcoat: 0.95,
  });
  const bladeMat = new THREE.MeshStandardMaterial({
    color: 0x111318,
    roughness: 0.46,
    metalness: 0.48,
  });

  // Aerodynamic sculpted fuselage profile + dorsal turbine cowling
  const heliBodyGeo = extrudeSideProfile(
    [
      [-2.7, -0.55],
      [-2.1, 0.92],
      [-0.8, 1.32], // engine cowling hump
      [0.95, 1.2],
      [2.1, 0.65],
      [3.5, -0.1],
      [3.3, -0.82],
      [1.8, -1.02],
      [-2.2, -0.92],
    ],
    2.45,
    0.26,
    0.16,
    3,
  );
  const cabin = new THREE.Mesh(heliBodyGeo, hullMat);
  cabin.castShadow = true;
  root.add(cabin);

  // White livery stripe + swept vertical tail fin
  const whiteParts: THREE.BufferGeometry[] = [
    makeTransformed(new THREE.BoxGeometry(2.58, 0.42, 4.4), 0, -0.25, -0.1),
    makeTransformed(
      extrudeSideProfile(
        [
          [-8.5, 0.1],
          [-7.6, 2.3],
          [-6.6, 2.3],
          [-7.1, 0.1],
        ],
        0.24,
        0.04,
        0.03,
        1,
      ),
      0,
      0.05,
      0,
    ),
    // Horizontal stabilizer tailplane
    makeTransformed(new THREE.BoxGeometry(3.6, 0.16, 0.85), 0, 0.42, -7.2),
    makeTransformed(new THREE.BoxGeometry(0.14, 0.85, 0.72), -1.8, 0.55, -7.25),
    makeTransformed(new THREE.BoxGeometry(0.14, 0.85, 0.72), 1.8, 0.55, -7.25),
  ];
  root.add(new THREE.Mesh(mergeParts(whiteParts), whiteMat));

  // Tapered nose cockpit canopy glass + structural frame
  const noseGeo = extrudeSideProfile(
    [
      [1.2, -0.45],
      [1.35, 0.92],
      [2.15, 0.6],
      [3.42, -0.08],
      [3.15, -0.68],
      [1.6, -0.68],
    ],
    2.18,
    0.18,
    0.1,
    2,
  );
  const nose = new THREE.Mesh(noseGeo, glassMat);
  nose.position.z = 0.08;
  root.add(nose);

  // Tapered octagonal tail boom, twin turbine exhausts, landing skids, and belly spotlight gimbal
  const boomGeo = mergeParts([
    makeTransformed(new THREE.CylinderGeometry(0.28, 0.58, 5.8, 8), 0, 0.36, -5.05, Math.PI / 2, 0, 0),
    // Twin dorsal engine exhaust nozzles
    makeTransformed(new THREE.CylinderGeometry(0.24, 0.3, 0.9, 10), -0.62, 1.05, -2.05, Math.PI / 2, 0, 0),
    makeTransformed(new THREE.CylinderGeometry(0.24, 0.3, 0.9, 10), 0.62, 1.05, -2.05, Math.PI / 2, 0, 0),
    // Canopy mullion center bar
    makeTransformed(new THREE.BoxGeometry(0.12, 1.15, 0.14), 0, 0.25, 2.7, -0.82, 0, 0),
    // Side equipment pods
    makeTransformed(new THREE.CapsuleGeometry(0.2, 1.2, 4, 8), -1.42, -0.42, 0.2, Math.PI / 2, 0, 0),
    makeTransformed(new THREE.CapsuleGeometry(0.2, 1.2, 4, 8), 1.42, -0.42, 0.2, Math.PI / 2, 0, 0),
  ]);
  const boom = new THREE.Mesh(boomGeo, hullMat);
  boom.castShadow = true;
  root.add(boom);

  // Curved tubular landing skids + angled cross-struts + rotor mast + searchlight pod
  const metalParts: THREE.BufferGeometry[] = [];
  for (const sx of [-1, 1]) {
    metalParts.push(
      makeTransformed(new THREE.CylinderGeometry(0.09, 0.09, 4.9, 8), sx * 1.4, -1.72, 0.15, Math.PI / 2, 0, 0),
      // Upturned front skid toe
      makeTransformed(new THREE.CylinderGeometry(0.08, 0.09, 0.75, 8), sx * 1.4, -1.52, 2.78, Math.PI / 2 - 0.58, 0, 0),
      // Angled landing struts
      makeTransformed(new THREE.CylinderGeometry(0.065, 0.065, 1.05, 6), sx * 1.2, -1.3, 1.25, 0, 0, sx * -0.32),
      makeTransformed(new THREE.CylinderGeometry(0.065, 0.065, 1.05, 6), sx * 1.2, -1.3, -1.1, 0, 0, sx * -0.32),
    );
  }
  metalParts.push(
    // Crossbars
    makeTransformed(new THREE.CylinderGeometry(0.07, 0.07, 2.6, 6), 0, -1.15, 1.25, 0, 0, Math.PI / 2),
    makeTransformed(new THREE.CylinderGeometry(0.07, 0.07, 2.6, 6), 0, -1.15, -1.1, 0, 0, Math.PI / 2),
    // Rotor mast + swashplate collar
    makeTransformed(new THREE.CylinderGeometry(0.2, 0.28, 0.95, 10), 0, 1.55, 0.1),
    makeTransformed(new THREE.CylinderGeometry(0.45, 0.45, 0.16, 10), 0, 1.78, 0.1),
    // Searchlight gimbal housing
    makeTransformed(new THREE.SphereGeometry(0.32, 10, 8), 0, -1.06, 2.35),
  );
  root.add(new THREE.Mesh(mergeParts(metalParts), bladeMat));

  // Main 4-blade rotor with tapered airfoil tips
  const mainRotor = new THREE.Group();
  mainRotor.position.set(0, 2.02, 0.1);
  const rotorParts: THREE.BufferGeometry[] = [
    new THREE.CylinderGeometry(0.4, 0.36, 0.22, 10),
  ];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const b = new THREE.BoxGeometry(5.65, 0.07, 0.38);
    b.translate(2.9, 0, 0);
    b.rotateY(a);
    rotorParts.push(b);
  }
  mainRotor.add(new THREE.Mesh(mergeParts(rotorParts), bladeMat));
  root.add(mainRotor);

  // Tail 4-blade rotor
  const tailRotor = new THREE.Group();
  tailRotor.position.set(0.34, 1.35, -7.85);
  const tailParts: THREE.BufferGeometry[] = [
    makeTransformed(new THREE.CylinderGeometry(0.16, 0.16, 0.26, 8), 0, 0, 0, 0, 0, Math.PI / 2),
    new THREE.BoxGeometry(0.07, 2.3, 0.2),
    new THREE.BoxGeometry(0.07, 0.2, 2.3),
  ];
  tailRotor.add(new THREE.Mesh(mergeParts(tailParts), bladeMat));
  root.add(tailRotor);

  // Flashing strobes
  const strobeRed = new THREE.Mesh(
    new THREE.SphereGeometry(0.2, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0xff2233 }),
  );
  strobeRed.position.set(-1.56, -0.42, 0.9);
  const strobeBlue = new THREE.Mesh(
    new THREE.SphereGeometry(0.2, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0x2299ff }),
  );
  strobeBlue.position.set(1.56, -0.42, 0.9);
  root.add(strobeRed, strobeBlue);

  // Searchlight volumetric cone
  const coneGeo = new THREE.ConeGeometry(8.5, 42, 16, 1, true);
  coneGeo.translate(0, -21, 0);
  const coneMat = new THREE.MeshBasicMaterial({
    color: 0xfff3c8,
    transparent: true,
    opacity: 0.12,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const spotlight = new THREE.Mesh(coneGeo, coneMat);
  spotlight.position.set(0, -1.06, 2.35);
  spotlight.rotation.x = -0.35;
  root.add(spotlight);

  return { root, mainRotor, tailRotor, spotlight, strobeRed, strobeBlue };
}

/* ============================================================================
 * SPEEDBOAT / YACHT
 * ============================================================================ */

export function buildBoatModel(colorHex: number): THREE.Group {
  const g = new THREE.Group();

  const hullMat = new THREE.MeshPhysicalMaterial({
    color: 0xf6f8fa,
    roughness: 0.24,
    metalness: 0.12,
    clearcoat: 0.88,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: colorHex,
    roughness: 0.28,
    metalness: 0.36,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x16324f,
    roughness: 0.1,
    metalness: 0.7,
    clearcoat: 0.92,
  });
  const metalMat = new THREE.MeshStandardMaterial({ color: 0xd8e0ea, roughness: 0.22, metalness: 0.88 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e222a, roughness: 0.48, metalness: 0.46 });

  // Sculpted V-hull profile extruded vertically from a pointed boat planform
  const planShape = new THREE.Shape();
  planShape.moveTo(0, 6.4); // sharp bow point
  planShape.quadraticCurveTo(1.85, 3.6, 1.8, 0.2);
  planShape.lineTo(1.68, -4.4);
  planShape.lineTo(-1.68, -4.4);
  planShape.lineTo(-1.8, 0.2);
  planShape.quadraticCurveTo(-1.85, 3.6, 0, 6.4);
  planShape.closePath();

  const hullGeo = new THREE.ExtrudeGeometry(planShape, {
    depth: 1.05,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.12,
    bevelSegments: 2,
    curveSegments: 8,
  });
  hullGeo.rotateX(Math.PI / 2);
  hullGeo.translate(0, 0.78, 0);
  hullGeo.computeVertexNormals();
  const hull = new THREE.Mesh(hullGeo, hullMat);
  hull.castShadow = true;
  g.add(hull);

  // Sport accent deck stripe
  const stripeGeo = new THREE.ExtrudeGeometry(planShape, {
    depth: 0.22,
    bevelEnabled: false,
    curveSegments: 8,
  });
  stripeGeo.rotateX(Math.PI / 2);
  stripeGeo.scale(1.025, 1, 0.99);
  stripeGeo.translate(0, 0.88, -0.02);
  stripeGeo.computeVertexNormals();
  g.add(new THREE.Mesh(stripeGeo, accentMat));

  // Raked wrap-around windshield
  const windshield = new THREE.Mesh(
    extrudeSideProfile(
      [
        [-0.7, 0.9],
        [0.45, 1.56],
        [1.9, 1.02],
        [1.65, 0.84],
      ],
      2.35,
      0.08,
      0.05,
      1,
    ),
    glassMat,
  );
  g.add(windshield);

  // Interior seating, cockpit console & radar arch rail
  const deckGeo = mergeParts([
    makeTransformed(new THREE.BoxGeometry(2.55, 0.42, 0.85), 0, 0.96, -3.2),
    makeTransformed(new THREE.BoxGeometry(0.62, 0.56, 0.62), -0.68, 1.02, -0.6),
    makeTransformed(new THREE.BoxGeometry(0.62, 0.56, 0.62), 0.68, 1.02, -0.6),
    makeTransformed(new THREE.BoxGeometry(2.2, 0.35, 0.72), 0, 1.02, 0.35),
  ]);
  g.add(new THREE.Mesh(deckGeo, hullMat));

  // Stainless steel bow railing + radar arch hoop
  const railGeo = mergeParts([
    makeTransformed(new THREE.TorusGeometry(1.28, 0.055, 6, 14, Math.PI), 0, 1.0, -1.65, -0.22, 0, 0),
    makeTransformed(new THREE.CylinderGeometry(0.032, 0.032, 3.2, 6), -0.95, 1.12, 3.3, Math.PI / 2, -0.34, 0),
    makeTransformed(new THREE.CylinderGeometry(0.032, 0.032, 3.2, 6), 0.95, 1.12, 3.3, Math.PI / 2, 0.34, 0),
  ]);
  g.add(new THREE.Mesh(railGeo, metalMat));

  // Twin outboard motors with skegs
  const motorParts: THREE.BufferGeometry[] = [];
  for (const mx of [-0.58, 0.58]) {
    motorParts.push(
      makeTransformed(new THREE.BoxGeometry(0.54, 0.72, 0.68), mx, 0.95, -4.65),
      makeTransformed(new THREE.BoxGeometry(0.18, 0.92, 0.44), mx, 0.28, -4.78),
    );
  }
  g.add(new THREE.Mesh(mergeParts(motorParts), darkMat));

  return g;
}

/* ============================================================================
 * FIGHTER JET
 * ============================================================================ */

export function buildFighterJetModel(): THREE.Group {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x3b4656,
    roughness: 0.32,
    metalness: 0.72,
  });
  const darkMat = new THREE.MeshStandardMaterial({
    color: 0x1e2530,
    roughness: 0.46,
    metalness: 0.68,
  });
  const canopyMat = new THREE.MeshPhysicalMaterial({
    color: 0xffd166,
    roughness: 0.12,
    metalness: 0.78,
    clearcoat: 0.95,
  });
  const burnerMat = new THREE.MeshBasicMaterial({ color: 0xff8c42 });

  // Sculpted cylindrical fuselage + sharp nose cone + pitot tube
  const fuseParts: THREE.BufferGeometry[] = [
    makeTransformed(new THREE.CylinderGeometry(0.66, 0.74, 8.8, 12), 0, 0, -0.1, Math.PI / 2, 0, 0, 1.25, 1, 0.82),
    makeTransformed(new THREE.ConeGeometry(0.68, 3.8, 12), 0, -0.02, 6.2, Math.PI / 2, 0, 0, 1.15, 1, 0.78),
    makeTransformed(new THREE.CylinderGeometry(0.03, 0.06, 1.1, 6), 0, -0.02, 8.5, Math.PI / 2, 0, 0),
    // Twin side supersonic air intakes
    makeTransformed(new THREE.BoxGeometry(0.68, 0.68, 4.2), -1.02, -0.1, 0.95),
    makeTransformed(new THREE.BoxGeometry(0.68, 0.68, 4.2), 1.02, -0.1, 0.95),
  ];

  // Swept delta main wing (ExtrudeGeometry)
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, 2.2);
  wingShape.lineTo(5.8, -2.1);
  wingShape.lineTo(5.8, -3.1);
  wingShape.lineTo(1.1, -3.3);
  wingShape.lineTo(-1.1, -3.3);
  wingShape.lineTo(-5.8, -3.1);
  wingShape.lineTo(-5.8, -2.1);
  wingShape.closePath();
  const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
    depth: 0.16,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.05,
    bevelSegments: 1,
  });
  wingGeo.rotateX(Math.PI / 2);
  wingGeo.translate(0, 0.05, -0.2);
  fuseParts.push(wingGeo);

  // Horizontal stabilators
  const stabShape = new THREE.Shape();
  stabShape.moveTo(0, -3.0);
  stabShape.lineTo(2.9, -4.6);
  stabShape.lineTo(2.9, -5.2);
  stabShape.lineTo(0, -4.9);
  stabShape.lineTo(-2.9, -5.2);
  stabShape.lineTo(-2.9, -4.6);
  stabShape.closePath();
  const stabGeo = new THREE.ExtrudeGeometry(stabShape, { depth: 0.12, bevelEnabled: false });
  stabGeo.rotateX(Math.PI / 2);
  stabGeo.translate(0, 0.02, 0);
  fuseParts.push(stabGeo);

  // Twin canted swept vertical tail fins
  const finGeoL = extrudeSideProfile(
    [
      [-4.9, 0.2],
      [-4.1, 2.2],
      [-3.3, 2.2],
      [-2.1, 0.2],
    ],
    0.16,
    0.03,
    0.02,
    1,
  );
  fuseParts.push(makeTransformed(finGeoL.clone(), -0.98, 0.1, 0, 0, 0, 0.28));
  fuseParts.push(makeTransformed(finGeoL, 0.98, 0.1, 0, 0, 0, -0.28));

  const bodyMesh = new THREE.Mesh(mergeParts(fuseParts), bodyMat);
  bodyMesh.castShadow = true;
  g.add(bodyMesh);

  // Teardrop gold-tinted bubble canopy
  const canopy = new THREE.Mesh(
    makeTransformed(new THREE.SphereGeometry(0.56, 12, 10), 0, 0.56, 1.9, -0.06, 0, 0, 0.88, 0.72, 2.6),
    canopyMat,
  );
  g.add(canopy);

  // Wingtip missiles & twin feathered exhaust nozzles
  const weaponGeo = mergeParts([
    makeTransformed(new THREE.CylinderGeometry(0.11, 0.11, 2.8, 7), -5.85, -0.04, -2.5, Math.PI / 2, 0, 0),
    makeTransformed(new THREE.CylinderGeometry(0.11, 0.11, 2.8, 7), 5.85, -0.04, -2.5, Math.PI / 2, 0, 0),
    makeTransformed(new THREE.CylinderGeometry(0.46, 0.52, 0.9, 10), -0.45, -0.02, -4.6, Math.PI / 2, 0, 0),
    makeTransformed(new THREE.CylinderGeometry(0.46, 0.52, 0.9, 10), 0.45, -0.02, -4.6, Math.PI / 2, 0, 0),
  ]);
  g.add(new THREE.Mesh(weaponGeo, darkMat));

  // Twin glowing afterburners
  const burnerGeo = mergeParts([
    makeTransformed(new THREE.ConeGeometry(0.38, 1.8, 10), -0.45, -0.02, -5.8, -Math.PI / 2, 0, 0),
    makeTransformed(new THREE.ConeGeometry(0.38, 1.8, 10), 0.45, -0.02, -5.8, -Math.PI / 2, 0, 0),
  ]);
  g.add(new THREE.Mesh(burnerGeo, burnerMat));

  return g;
}

/* ============================================================================
 * BOSS GUNSHIP (Heavy Stealth Tilt-Rotor)
 * ============================================================================ */

export function buildGunshipBossModel(): GunshipBossRig {
  const root = new THREE.Group();
  const armorMat = new THREE.MeshStandardMaterial({
    color: 0x1e2430,
    roughness: 0.34,
    metalness: 0.74,
  });
  const stripeMat = new THREE.MeshStandardMaterial({
    color: 0xff3b5c,
    roughness: 0.38,
    metalness: 0.36,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x102a43,
    roughness: 0.1,
    metalness: 0.84,
    clearcoat: 1.0,
  });
  const bladeMat = new THREE.MeshStandardMaterial({
    color: 0x0f1219,
    roughness: 0.48,
    metalness: 0.48,
  });
  const coreMat = new THREE.MeshBasicMaterial({ color: 0xff4d6d });

  // Stealth beveled angular hull + reactive cheek armor + tilt-rotor wing pylons
  const hullGeo = extrudeSideProfile(
    [
      [-6.8, -0.7],
      [-5.6, 1.7],
      [-2.8, 2.35],
      [2.6, 2.25],
      [5.4, 1.2],
      [7.4, -0.3],
      [6.2, -1.75],
      [-5.2, -1.8],
    ],
    5.4,
    0.45,
    0.26,
    2,
  );
  const hull = new THREE.Mesh(hullGeo, armorMat);
  hull.castShadow = true;
  root.add(hull);

  // Heavy wing pylons, weapon pods, chin turret barrels & armored cheek plates
  const armorParts: THREE.BufferGeometry[] = [
    makeTransformed(new THREE.BoxGeometry(17.2, 0.95, 3.6), 0, 1.35, -0.5),
    // Missile pods under wings
    makeTransformed(new THREE.BoxGeometry(1.4, 1.0, 2.8), -5.2, 0.35, -0.4),
    makeTransformed(new THREE.BoxGeometry(1.4, 1.0, 2.8), 5.2, 0.35, -0.4),
    // Side reactive cheek armor
    makeTransformed(new THREE.BoxGeometry(0.55, 1.6, 5.2), -2.95, -0.25, 1.0),
    makeTransformed(new THREE.BoxGeometry(0.55, 1.6, 5.2), 2.95, -0.25, 1.0),
    // Dorsal twin turboshaft intakes
    makeTransformed(new THREE.BoxGeometry(1.6, 0.9, 4.2), -1.65, 2.35, -1.4),
    makeTransformed(new THREE.BoxGeometry(1.6, 0.9, 4.2), 1.65, 2.35, -1.4),
    // Underslung armored chin turret + twin barrels
    makeTransformed(new THREE.CylinderGeometry(1.15, 1.3, 1.35, 10), 0, -2.35, 3.0),
    makeTransformed(new THREE.CylinderGeometry(0.16, 0.18, 2.8, 6), -0.45, -2.55, 4.7, Math.PI / 2, 0, 0),
    makeTransformed(new THREE.CylinderGeometry(0.16, 0.18, 2.8, 6), 0.45, -2.55, 4.7, Math.PI / 2, 0, 0),
    // Horizontal tail stabilizer bar
    makeTransformed(new THREE.BoxGeometry(5.6, 0.38, 1.8), 0, 1.5, -5.8),
  ];
  root.add(new THREE.Mesh(mergeParts(armorParts), armorMat));

  // Crimson squadron stripes + swept twin V-tail fins
  const stripeParts: THREE.BufferGeometry[] = [
    makeTransformed(new THREE.BoxGeometry(5.95, 0.65, 9.6), 0, -0.35, -0.2),
    makeTransformed(
      extrudeSideProfile(
        [
          [-7.2, 0.6],
          [-6.2, 4.4],
          [-4.9, 4.4],
          [-4.2, 0.6],
        ],
        0.42,
        0.08,
        0.04,
        1,
      ),
      -2.5,
      0.4,
      0,
      0,
      0,
      0.22,
    ),
    makeTransformed(
      extrudeSideProfile(
        [
          [-7.2, 0.6],
          [-6.2, 4.4],
          [-4.9, 4.4],
          [-4.2, 0.6],
        ],
        0.42,
        0.08,
        0.04,
        1,
      ),
      2.5,
      0.4,
      0,
      0,
      0,
      -0.22,
    ),
  ];
  root.add(new THREE.Mesh(mergeParts(stripeParts), stripeMat));

  // Armored sloped nose visor
  const cockpit = new THREE.Mesh(
    extrudeSideProfile(
      [
        [3.6, 0.2],
        [3.9, 1.85],
        [5.35, 1.15],
        [6.85, -0.1],
        [6.1, -0.45],
      ],
      4.4,
      0.22,
      0.1,
      1,
    ),
    glassMat,
  );
  root.add(cockpit);

  // Glowing targeting core + rear thruster slots
  const coreGeo = mergeParts([
    makeTransformed(new THREE.SphereGeometry(0.92, 12, 10), 0, -2.25, 4.25),
    makeTransformed(new THREE.BoxGeometry(1.1, 0.52, 0.3), -1.65, 2.35, -3.55),
    makeTransformed(new THREE.BoxGeometry(1.1, 0.52, 0.3), 1.65, 2.35, -3.55),
  ]);
  root.add(new THREE.Mesh(coreGeo, coreMat));

  // Heavy tilt-rotor nacelles & 4-blade rotors
  const makeRotor = (sideX: number) => {
    const nacelleGeo = mergeParts([
      makeTransformed(new THREE.CylinderGeometry(1.12, 1.32, 4.2, 12), sideX, 1.35, -0.5),
      makeTransformed(new THREE.TorusGeometry(1.22, 0.14, 6, 12), sideX, 2.85, -0.5, Math.PI / 2, 0, 0),
    ]);
    root.add(new THREE.Mesh(nacelleGeo, armorMat));

    const rg = new THREE.Group();
    rg.position.set(sideX, 3.68, -0.5);
    const bladeParts: THREE.BufferGeometry[] = [
      new THREE.CylinderGeometry(0.65, 0.55, 0.35, 10),
    ];
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const b = new THREE.BoxGeometry(4.85, 0.12, 0.56);
      b.translate(2.55, 0, 0);
      b.rotateY(a);
      bladeParts.push(b);
    }
    rg.add(new THREE.Mesh(mergeParts(bladeParts), bladeMat));
    root.add(rg);
    return rg;
  };
  const rotorLeft = makeRotor(-8.5);
  const rotorRight = makeRotor(8.5);

  return { root, rotorLeft, rotorRight, coreMat };
}
