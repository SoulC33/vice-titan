import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { GameAudio } from './audio';
import { buildViceCity, createSkyDome, type BuiltCity, type DestructibleBuilding } from './city';
import {
  buildFighterJetModel,
  buildGunshipBossModel,
  buildHelicopterModel,
  buildHeroModel,
  buildPedestrianModel,
  buildVehicleModel,
  type GunshipBossRig,
  type HeliRig,
  type HeroRig,
  type PedRig,
  type VehicleKind,
  type VehicleRig,
} from './entities';
import { createOceanSystem, getOceanWaveHeight, type OceanSystem } from './ocean';
import { createProceduralTextures, type ProceduralTexturePack } from './textures';
import {
  DEFAULT_SETTINGS,
  WORLD_CONFIG,
  getGroundHeight,
  type ActiveChallenge,
  type BuildingRadarRect,
  type GamePhase,
  type GameSettings,
  type HudSnapshot,
  type RadarBlip,
  type TimeOfDay,
} from './types';

// Reusable scratch math objects (zero GC allocations in render loop)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _vEyeL = new THREE.Vector3();
const _vEyeR = new THREE.Vector3();
const _vUp = new THREE.Vector3(0, 1, 0);
const _quat = new THREE.Quaternion();
const _ndcCenter = new THREE.Vector2(0, 0);

// Linear-HDR cinematic color grade + restrained lens effects (runs before OutputPass)
const CINEMATIC_GRADE_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    uVignette: { value: 0.17 },
    uChromatic: { value: 0.0006 },
    uContrast: { value: 1.07 },
    uSaturation: { value: 1.06 },
    uWarmHighlights: { value: new THREE.Color(1.03, 0.99, 0.94) },
    uCoolShadows: { value: new THREE.Color(0.96, 0.98, 1.03) },
    uBoostStreak: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uVignette;
    uniform float uChromatic;
    uniform float uContrast;
    uniform float uSaturation;
    uniform vec3 uWarmHighlights;
    uniform vec3 uCoolShadows;
    uniform float uBoostStreak;
    varying vec2 vUv;

    void main() {
      vec2 centered = vUv - 0.5;
      float r2 = dot(centered, centered);
      float edgeMask = smoothstep(0.06, 0.62, r2);

      // Subtle radial chromatic aberration + supersonic boost radial sample smear
      vec2 caOffset = centered * (uChromatic + uBoostStreak * 0.0018) * (0.4 + edgeMask * 1.4);
      float r = texture2D(tDiffuse, vUv + caOffset).r;
      float g = texture2D(tDiffuse, vUv).g;
      float b = texture2D(tDiffuse, vUv - caOffset).b;
      vec3 col = vec3(r, g, b);

      if (uBoostStreak > 0.01) {
        vec2 blurDir = centered * (uBoostStreak * 0.012 * edgeMask);
        vec3 s1 = texture2D(tDiffuse, vUv - blurDir).rgb;
        vec3 s2 = texture2D(tDiffuse, vUv - blurDir * 2.0).rgb;
        col = mix(col, (col + s1 + s2) / 3.0, 0.55 * edgeMask * uBoostStreak);
      }

      // Gentle HDR pivot contrast
      col = max(vec3(0.0), pow(max(col, vec3(0.0001)), vec3(uContrast)));

      // Filmic saturation
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, uSaturation);

      // Warm highlights / cool shadows split tone
      float toneMask = smoothstep(0.05, 0.85, luma);
      vec3 splitTint = mix(uCoolShadows, uWarmHighlights, toneMask);
      col *= splitTint;

      // Restrained photographic vignette
      float vig = 1.0 - edgeMask * uVignette;
      col *= vig;

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

interface VehicleEntity {
  id: number;
  rig: VehicleRig;
  kind: VehicleKind;
  isPolice: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  angVel: THREE.Vector3;
  yaw: number;
  speed: number;
  targetSpeed: number;
  axis: 'x' | 'z';
  dir: 1 | -1;
  laneCoord: number;
  turnCooldown: number;
  hp: number;
  maxHp: number;
  destroyed: boolean;
  smokeTimer: number;
  sunk: boolean;
  inAir: boolean;
  fireCooldown: number;
  thrownByPlayer: boolean;
  grabbed: boolean;
  burnTime: number;
  respawnTimer: number;
  frozenTimer: number;
  baseColorHex: number;
}

interface PedEntity {
  rig: PedRig;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  yaw: number;
  walkPhase: number;
  axis: 'x' | 'z';
  dir: 1 | -1;
  panicTimer: number;
  ragdollTimer: number;
  rotX: number;
  rotZ: number;
}

interface HeliEntity {
  rig: HeliRig;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  yaw: number;
  orbitAngle: number;
  orbitDir: number;
  hp: number;
  destroyed: boolean;
  fireCooldown: number;
  missileCooldown: number;
  crashTimer: number;
  frozenTimer: number;
}

interface JetEntity {
  mesh: THREE.Group;
  pos: THREE.Vector3;
  yaw: number;
  orbitAngle: number;
  orbitDir: number;
  speed: number;
  hp: number;
  destroyed: boolean;
  missileCooldown: number;
  contrailTimer: number;
  whooshCooldown: number;
}

interface EnergyOrb {
  mesh: THREE.Mesh;
  x: number;
  baseY: number;
  z: number;
  cooldown: number;
  phase: number;
}

interface BossEntity {
  rig: GunshipBossRig;
  pos: THREE.Vector3;
  yaw: number;
  orbitAngle: number;
  hp: number;
  maxHp: number;
  destroyed: boolean;
  missileCooldown: number;
  crashTimer: number;
}

type ChallengeKind = 'towers' | 'rings' | 'choppers' | 'throws' | 'freeze';

interface ChallengeSpec {
  kind: ChallengeKind;
  title: string;
  goal: number;
  reward: number;
}

const CHALLENGE_POOL: ChallengeSpec[] = [
  { kind: 'rings', title: 'Ring Runner: Fly through Sky Rings', goal: 3, reward: 1200 },
  { kind: 'throws', title: 'Car Toss: Hurl Vehicles (Q)', goal: 3, reward: 1400 },
  { kind: 'freeze', title: 'Freeze Frame: Freeze Vehicles (G)', goal: 4, reward: 1000 },
  { kind: 'towers', title: 'Demolition Dash: Topple Towers', goal: 2, reward: 1600 },
  { kind: 'choppers', title: 'Chopper Sweep: Down Police Choppers', goal: 2, reward: 1800 },
];

const BEACON_SPOTS: [number, number, number][] = [
  [59.5, 4.5, 0], // Resort courtyard fountain
  [129, 8.5, 26], // South Beach lifeguard tower
  [-59.5, 4.5, 0], // West plaza fountain
  [184, 5.5, 0], // End of pier past Ferris wheel
  [-11, 61, -11], // Tallest crown skyscraper helipad!
  [0, 32, 72], // South bay tower roof area
];

interface Particle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  scaleStart: number;
  scaleEnd: number;
  gravity: number;
  additive: boolean;
}

interface DebrisChunk {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  angVel: THREE.Vector3;
  life: number;
  size: number;
  splashed: boolean;
}

interface Projectile {
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  isMissile: boolean;
  damage: number;
}

interface ShockRing {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  maxRadius: number;
}

export class ViceTitanEngine {
  private container: HTMLElement;
  private onHudUpdate: (snapshot: HudSnapshot) => void;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private isSoftwareGl: boolean;
  private audio = new GameAudio();

  private textures: ProceduralTexturePack;
  private ocean: OceanSystem;
  private sky: ReturnType<typeof createSkyDome>;
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private rimLight: THREE.DirectionalLight;
  private city: BuiltCity;
  private hero: HeroRig;

  // Post-processing & dynamic reflections
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private gradePass: ShaderPass | null = null;
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;
  private sunHaloSprite: THREE.Sprite;
  private boostStreak = 0;

  // Heat vision laser meshes (triple-layer volumetric glow + core + atmospheric halo + impact flash)
  private laserGroup: THREE.Group;
  private beamLeftHalo: THREE.Mesh;
  private beamRightHalo: THREE.Mesh;
  private beamLeftOuter: THREE.Mesh;
  private beamRightOuter: THREE.Mesh;
  private beamLeftCore: THREE.Mesh;
  private beamRightCore: THREE.Mesh;
  private impactGlow: THREE.Sprite;
  private laserGeoUnit: THREE.CylinderGeometry;
  private freezeConeMesh: THREE.Mesh;

  // Dynamic emissive point lights for explosions, heat vision impacts & hero aura
  private laserLight: THREE.PointLight;
  private explosionLight: THREE.PointLight;
  private explosionLightDecay = 0;
  private heroGlowLight: THREE.PointLight;

  // Shared particle/debris geometries & materials
  private sparkGeo = new THREE.BoxGeometry(0.32, 0.32, 0.32);
  private smokeGeo = new THREE.PlaneGeometry(1, 1);
  private debrisGeo = new THREE.BoxGeometry(1, 1, 1);
  private scorchGeo = new THREE.PlaneGeometry(1, 1);
  private tracerGeo = new THREE.BoxGeometry(0.18, 0.18, 2.2);
  private missileGeo = new THREE.CylinderGeometry(0.18, 0.24, 1.8, 6);
  private ringGeo = new THREE.RingGeometry(0.75, 1.0, 36);

  private matFireSpark = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffc857).multiplyScalar(1.4), toneMapped: false });
  private matRedSpark = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff5138).multiplyScalar(1.35), toneMapped: false });
  private matIceSpark = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x9cf4ff).multiplyScalar(1.25), toneMapped: false });
  private matWaterDrop = new THREE.MeshBasicMaterial({ color: 0xdff8ff, transparent: true, opacity: 0.85 });
  private matTracer = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffe066).multiplyScalar(1.35), toneMapped: false });
  private matMissile = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff4433).multiplyScalar(1.4), toneMapped: false });
  private matSmokeDark: THREE.MeshBasicMaterial;
  private matSmokeLight: THREE.MeshBasicMaterial;
  private matSmokeFire: THREE.MeshBasicMaterial;
  private matIceMist: THREE.MeshBasicMaterial;
  private scorchDecalMat: THREE.MeshBasicMaterial;
  private matDebrisConcrete: THREE.MeshStandardMaterial;
  private matDebrisGlass: THREE.MeshPhysicalMaterial;
  private matDebrisArtDeco: THREE.MeshStandardMaterial;

  // Entities
  private vehicles: VehicleEntity[] = [];
  private peds: PedEntity[] = [];
  private helis: HeliEntity[] = [];
  private jets: JetEntity[] = [];
  private energyOrbs: EnergyOrb[] = [];
  private boss: BossEntity | null = null;
  private bossSpawnTimer = 0;
  private bossDefeatedOnce = false;
  private rescueBeaconMesh: THREE.Mesh;
  private rescueBeaconIdx = 0;
  private rescueBeaconCooldown = 0;
  private rescueBeaconPos = new THREE.Vector3(59.5, 4.5, 0);
  private whirlwindTimer = 0;
  private whirlwindCooldown = 0;
  private whirlwindVfxTimer = 0;
  private overchargeTimer = 0;
  private challengeIdx = 0;
  private challengeProgress = 0;
  private particles: Particle[] = [];
  private particleSparkPool: THREE.Mesh[] = [];
  private particleSmokePool: THREE.Mesh[] = [];
  private debris: DebrisChunk[] = [];
  private debrisPool: THREE.Mesh[] = [];
  private scorchPool: THREE.Mesh[] = [];
  private scorchCursor = 0;
  private projectiles: Projectile[] = [];
  private rings: ShockRing[] = [];
  private ringPool: THREE.Mesh[] = [];
  private buildingRadarRects: BuildingRadarRect[] = [];
  private activeTierMeshes: THREE.Object3D[] = [];
  private tierMeshesDirty = true;
  private capeFrameCount = 0;
  private tabHidden = false;
  private smoothedFrameMs = 16.6;
  private autoDprScale = 1.0;
  private perfSlowAccum = 0;
  private perfFastAccum = 0;
  private currentShadowSize = 4096;

  // Player state
  private phase: GamePhase = 'title';
  private heroPos = new THREE.Vector3(18, WORLD_CONFIG.SIDEWALK_Y, 24);
  private heroVel = new THREE.Vector3();
  private heroYaw = Math.PI; // facing -Z initially toward downtown
  private isFlying = false;
  private isBoosting = false;
  private onGround = true;
  private walkPhase = 0;
  private health = 100;
  private readonly maxHealth = 100;
  private energy = 100;
  private readonly maxEnergy = 100;
  private lastDamageTakenTime = -10;
  private heroInWater = false;
  private heroWetSplashCooldown = 0;
  private takeoffTimer = 0;
  private heroBank = 0;
  private shockwaveCooldown = 0;
  private sonicBoomCooldown = 0;
  private boostStatePrev = false;
  private grabbedVehicle: VehicleEntity | null = null;
  private canGrabVehicle = false;
  private lastSpaceTapTime = 0;
  private spaceHeld = false;

  // Camera & input
  private camYaw = 0;
  private camPitch = 0.2;
  private camPosCurrent = new THREE.Vector3(30, 18, 54);
  private camLookCurrent = new THREE.Vector3(30, 15, 36);
  private camShake = 0;
  private keys = new Set<string>();
  private mouseLeft = false;
  private pointerLocked = false;
  private isDragging = false;
  private isRightDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private activeTouchId: number | null = null;
  private virtualMoveX = 0;
  private virtualMoveY = 0;
  private virtualAscend = false;
  private virtualDescend = false;
  private virtualBoost = false;
  private virtualLaser = false;
  private virtualFreeze = false;
  private isFiringLaser = false;
  private isFreezing = false;
  private freezeSfxTimer = 0;
  private laserHitting = false;
  private laserImpactTimer = 0;
  private titleOrbitAngle = 0.65;
  private timeOfDay: TimeOfDay = 'sunset';

  // Wanted / Scoring
  private wantedHeat = 0; // 0..500 -> 0..5 stars
  private wantedStars = 0;
  private lastCrimeTime = -20;
  private score = 0;
  private bestScore = 0;
  private combo = 1;
  private comboTimer = 0;
  private readonly comboDuration = 4.5;
  private ringsCleared = 0;
  private vehiclesDestroyed = 0;
  private policeDefeated = 0;
  private statusNote = '';
  private statusNoteTimer = 0;
  private policeSpawnTimer = 0;
  private heliSpawnTimer = 0;
  private jetSpawnTimer = 0;
  private settings: GameSettings = { ...DEFAULT_SETTINGS };

  // Loop & lifecycle
  private frameId = 0;
  private disposed = false;
  private elapsedTime = 0;
  private lastTimestamp = 0;
  private hudEmitAccum = 0;
  private raycaster = new THREE.Raycaster();
  private boundHandlers: Array<() => void> = [];

  constructor(container: HTMLElement, onHudUpdate: (snapshot: HudSnapshot) => void) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;

    try {
      const saved = localStorage.getItem('vice_titan_best_score');
      if (saved) this.bestScore = Number(saved) || 0;
    } catch {
      // ignore storage errors
    }

    // Software WebGL detection per GPU renderer string
    this.isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    container.appendChild(this.renderer.domElement);

    // WebGL context loss guard
    const onLost = (e: Event) => {
      e.preventDefault();
    };
    this.renderer.domElement.addEventListener('webglcontextlost', onLost, false);
    this.boundHandlers.push(() => this.renderer.domElement.removeEventListener('webglcontextlost', onLost));

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#f2b199');
    this.scene.fog = new THREE.FogExp2('#f2b199', 0.00145);

    this.camera = new THREE.PerspectiveCamera(
      62,
      (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight),
      0.25,
      1400,
    );

    // Textures & PBR Sprite / Debris materials
    this.textures = createProceduralTextures(this.renderer);
    this.matSmokeDark = new THREE.MeshBasicMaterial({
      map: this.textures.smokePuff,
      color: 0x3b3838,
      transparent: true,
      opacity: 0.74,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.matSmokeLight = new THREE.MeshBasicMaterial({
      map: this.textures.smokePuff,
      color: 0xf4eee6,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.matSmokeFire = new THREE.MeshBasicMaterial({
      map: this.textures.softGlow,
      color: new THREE.Color(0xff9c3e).multiplyScalar(1.45),
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.matIceMist = new THREE.MeshBasicMaterial({
      map: this.textures.smokePuff,
      color: 0x8beeff,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.scorchDecalMat = new THREE.MeshBasicMaterial({
      map: this.textures.scorchDecal,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.matDebrisConcrete = new THREE.MeshStandardMaterial({
      map: this.textures.concrete,
      normalMap: this.textures.concreteNormal,
      normalScale: new THREE.Vector2(0.85, 0.85),
      color: 0xd0c6b9,
      roughness: 0.92,
      metalness: 0.04,
      envMapIntensity: 0.75,
    });
    this.matDebrisGlass = new THREE.MeshPhysicalMaterial({
      color: 0x6ea8c9,
      roughness: 0.08,
      metalness: 0.88,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.65,
    });
    this.matDebrisArtDeco = new THREE.MeshStandardMaterial({
      map: this.textures.rubble,
      normalMap: this.textures.rubbleNormal,
      normalScale: new THREE.Vector2(0.95, 0.95),
      color: 0xf0c2b8,
      roughness: 0.78,
      metalness: 0.06,
      envMapIntensity: 0.82,
    });
    this.missileGeo.rotateX(Math.PI / 2);

    // Sky & Golden-Hour Three-Point Lighting Rig
    this.sky = createSkyDome();
    this.scene.add(this.sky.mesh);

    // Scene-derived dynamic PMREM reflections matching sunset sky + ocean ground bounce
    this.rebuildEnvironment('#2c4b8e', '#e08982', '#f7b58d', '#ffefb8', this.sky.sunDir, false);

    // Solar lens halo sprite (subtle atmospheric corona + anamorphic streak)
    this.sunHaloSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.textures.sunHalo,
        color: new THREE.Color(0xffe7ba).multiplyScalar(1.15),
        transparent: true,
        opacity: 0.58,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        depthTest: false,
        fog: false,
        toneMapped: false,
      }),
    );
    this.sunHaloSprite.scale.set(175, 175, 1);
    this.sunHaloSprite.renderOrder = 2;
    this.scene.add(this.sunHaloSprite);

    this.hemiLight = new THREE.HemisphereLight(0xffcfb0, 0x2f5378, 0.95);
    this.scene.add(this.hemiLight);

    this.currentShadowSize = this.isSoftwareGl
      ? 1024
      : this.settings.quality === 'ultra' || this.settings.quality === 'cinematic'
        ? 4096
        : this.settings.quality === 'high'
          ? 2048
          : 1536;
    this.sunLight = new THREE.DirectionalLight(0xffdda6, 2.35);
    this.sunLight.position.copy(this.sky.sunDir).multiplyScalar(220);
    this.sunLight.castShadow = !this.isSoftwareGl && this.settings.shadows && this.settings.quality !== 'low';
    this.sunLight.shadow.mapSize.set(this.currentShadowSize, this.currentShadowSize);
    this.sunLight.shadow.radius = this.settings.quality === 'cinematic' ? 3.2 : 2.6;
    const sd = 98;
    this.sunLight.shadow.camera.left = -sd;
    this.sunLight.shadow.camera.right = sd;
    this.sunLight.shadow.camera.top = sd;
    this.sunLight.shadow.camera.bottom = -sd;
    this.sunLight.shadow.camera.near = 20;
    this.sunLight.shadow.camera.far = 420;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.038;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Cool coastal backlight rim
    this.rimLight = new THREE.DirectionalLight(0x7cc8ff, 0.72);
    this.rimLight.position.set(-140, 85, 130);
    this.scene.add(this.rimLight);

    // Dynamic emissive point lights for explosions, heat vision impacts & hero power glow
    this.laserLight = new THREE.PointLight(0xff4a22, 0, 34, 1.5);
    this.scene.add(this.laserLight);
    this.explosionLight = new THREE.PointLight(0xff9c38, 0, 62, 1.4);
    this.scene.add(this.explosionLight);
    this.heroGlowLight = new THREE.PointLight(0xffb154, 0, 15, 1.8);
    this.scene.add(this.heroGlowLight);

    // Ocean & Vice City
    const initialOceanSegs =
      this.isSoftwareGl || this.settings.quality === 'low'
        ? 64
        : this.settings.quality === 'medium'
          ? 80
          : this.settings.quality === 'cinematic'
            ? 144
            : this.settings.quality === 'ultra'
              ? 128
              : 96;
    this.ocean = createOceanSystem(initialOceanSegs);
    this.scene.add(this.ocean.mesh);

    this.city = buildViceCity(this.textures);
    this.city.setNightFactor(0.45);
    this.scene.add(this.city.root);
    this.tierMeshesDirty = true;
    this.syncBuildingRadarRects();
    this.initVfxPools();

    // Hero with micro-hex normal & roughness fabric maps
    this.hero = buildHeroModel(this.textures.contactShadow, {
      normalMap: this.textures.suitNormal,
      roughnessMap: this.textures.suitRoughness,
    });
    this.hero.root.position.copy(this.heroPos);
    this.scene.add(this.hero.root);

    // Triple-layer volumetric heat vision dual beams
    this.laserGroup = new THREE.Group();
    this.laserGroup.visible = false;
    this.laserGeoUnit = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true);
    this.laserGeoUnit.translate(0, 0.5, 0);
    this.laserGeoUnit.rotateX(Math.PI / 2);

    const haloMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xff1a12).multiplyScalar(1.25),
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const outerMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xff3a20).multiplyScalar(1.65),
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const coreMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xfff5dc).multiplyScalar(2.2),
      transparent: true,
      opacity: 0.98,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.beamLeftHalo = new THREE.Mesh(this.laserGeoUnit, haloMat);
    this.beamRightHalo = new THREE.Mesh(this.laserGeoUnit, haloMat);
    this.beamLeftOuter = new THREE.Mesh(this.laserGeoUnit, outerMat);
    this.beamRightOuter = new THREE.Mesh(this.laserGeoUnit, outerMat);
    this.beamLeftCore = new THREE.Mesh(this.laserGeoUnit, coreMat);
    this.beamRightCore = new THREE.Mesh(this.laserGeoUnit, coreMat);
    this.laserGroup.add(
      this.beamLeftHalo,
      this.beamRightHalo,
      this.beamLeftOuter,
      this.beamRightOuter,
      this.beamLeftCore,
      this.beamRightCore,
    );

    this.impactGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.textures.softGlow,
        color: new THREE.Color(0xffb866).multiplyScalar(1.85),
        transparent: true,
        opacity: 0.96,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    this.impactGlow.scale.set(4.8, 4.8, 1);
    this.laserGroup.add(this.impactGlow);
    this.scene.add(this.laserGroup);

    // Translucent icy cone for Freeze Breath (G)
    const freezeGeo = new THREE.ConeGeometry(4.4, 24, 16, 1, true);
    freezeGeo.translate(0, -12, 0);
    freezeGeo.rotateX(-Math.PI / 2);
    this.freezeConeMesh = new THREE.Mesh(
      freezeGeo,
      new THREE.MeshBasicMaterial({
        color: 0x7ce8ff,
        transparent: true,
        opacity: 0.24,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.freezeConeMesh.visible = false;
    this.scene.add(this.freezeConeMesh);

    // Collectible glowing Overcharge Energy Orbs across rooftops, fountains & pier
    const orbGeo = new THREE.OctahedronGeometry(1.55, 0);
    const orbMat = new THREE.MeshBasicMaterial({ color: 0x3ef2ff });
    const orbCoords: [number, number, number][] = [
      [-11, 66, -11], // Crown skyscraper helipad
      [11, 58, -71], // North glass tower
      [59.5, 7.5, 0], // Resort courtyard fountain
      [-59.5, 7.5, 0], // West fountain
      [135, 16, 0], // Above pier entrance arch
      [129, 12.5, -42], // North lifeguard tower
      [-72, 48, 48], // SW harbor tower
      [60, 26, 72], // South Beach strip
    ];
    this.energyOrbs = orbCoords.map(([x, y, z], idx) => {
      const m = new THREE.Mesh(orbGeo, orbMat);
      m.position.set(x, y, z);
      this.scene.add(m);
      return { mesh: m, x, baseY: y, z, cooldown: 0, phase: idx * 0.9 };
    });

    // Heroic Rescue Beacon sky column (emerald glowing cylinder)
    const beaconGeo = new THREE.CylinderGeometry(3.2, 4.2, 160, 14, 1, true);
    const beaconMat = new THREE.MeshBasicMaterial({
      color: 0x2ed573,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.rescueBeaconMesh = new THREE.Mesh(beaconGeo, beaconMat);
    this.placeRescueBeacon(0);
    this.scene.add(this.rescueBeaconMesh);

    // Populate traffic & pedestrians
    this.spawnInitialTraffic();
    this.spawnInitialPedestrians();

    // Attach controls
    this.bindEvents();

    // Hardware GPU HDR post-processing pipeline (bypassed on software WebGL)
    if (!this.isSoftwareGl) {
      this.initPostProcessing();
      this.renderer.compile(this.scene, this.camera);
    }

    // Immediate initial frame + start loop
    this.emitHudSnapshot();
    this.lastTimestamp = performance.now();
    this.scheduleNextFrame();
  }

  private initPostProcessing(): void {
    const w = Math.max(1, this.container.clientWidth || window.innerWidth);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    const rt = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      samples: 0,
    });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.setPixelRatio(this.getEffectiveDprCap());
    this.composer.setSize(w, h);
    this.composer.addPass(new RenderPass(this.scene, this.camera));

    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5))),
      0.28,
      0.42,
      0.92,
    );
    this.composer.addPass(this.bloomPass);

    this.gradePass = new ShaderPass(CINEMATIC_GRADE_SHADER);
    this.composer.addPass(this.gradePass);

    this.composer.addPass(new OutputPass());
    this.syncPostFxParams();
  }

  private shouldUsePostFx(): boolean {
    return !this.isSoftwareGl && this.settings.postFx && this.settings.quality !== 'low' && this.settings.quality !== 'medium';
  }

  private syncPostFxParams(): void {
    if (!this.bloomPass || !this.gradePass) return;
    const q = this.settings.quality;
    const isNight = this.timeOfDay === 'night';
    const isDay = this.timeOfDay === 'day';

    // Subtle HDR-gated bloom: never washes out daylight or skin tones
    const baseStrength = q === 'cinematic' ? 0.34 : q === 'ultra' ? 0.26 : 0.2;
    this.bloomPass.strength = isNight ? baseStrength * 1.18 : isDay ? baseStrength * 0.78 : baseStrength;
    this.bloomPass.threshold = isNight ? 0.78 : isDay ? 0.96 : 0.9;
    this.bloomPass.radius = q === 'cinematic' ? 0.48 : 0.38;

    const u = this.gradePass.uniforms;
    u.uVignette.value = q === 'cinematic' ? 0.22 : q === 'ultra' ? 0.16 : 0.13;
    u.uChromatic.value = q === 'cinematic' ? 0.00095 : q === 'ultra' ? 0.00055 : 0.0003;
    u.uContrast.value = q === 'cinematic' ? 1.09 : 1.05;
    u.uSaturation.value = isNight ? 1.09 : 1.05;

    if (isNight) {
      (u.uWarmHighlights.value as THREE.Color).setRGB(1.04, 0.96, 1.03);
      (u.uCoolShadows.value as THREE.Color).setRGB(0.92, 0.95, 1.07);
    } else if (isDay) {
      (u.uWarmHighlights.value as THREE.Color).setRGB(1.02, 1.01, 0.98);
      (u.uCoolShadows.value as THREE.Color).setRGB(0.97, 1.0, 1.03);
    } else {
      (u.uWarmHighlights.value as THREE.Color).setRGB(1.05, 0.98, 0.92);
      (u.uCoolShadows.value as THREE.Color).setRGB(0.95, 0.97, 1.05);
    }
  }

  private rebuildEnvironment(
    zenithHex: string,
    midHex: string,
    horizonHex: string,
    sunHex: string,
    sunDir: THREE.Vector3,
    isNight: boolean,
  ): void {
    const envScene = new THREE.Scene();
    const domeGeo = new THREE.SphereGeometry(20, 24, 16);
    const domeMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: {
        uZenith: { value: new THREE.Color(zenithHex) },
        uMid: { value: new THREE.Color(midHex) },
        uHorizon: { value: new THREE.Color(horizonHex) },
        uSun: { value: new THREE.Color(sunHex) },
        uSunDir: { value: sunDir.clone().normalize() },
        uNight: { value: isNight ? 1.0 : 0.0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uZenith;
        uniform vec3 uMid;
        uniform vec3 uHorizon;
        uniform vec3 uSun;
        uniform vec3 uSunDir;
        uniform float uNight;
        varying vec3 vDir;
        void main() {
          float h = clamp(vDir.y, 0.0, 1.0);
          vec3 sky = mix(uHorizon, uMid, smoothstep(0.0, 0.28, h));
          sky = mix(sky, uZenith, smoothstep(0.28, 0.9, h));
          // Ground/ocean bounce hemisphere for realistic lower metallic reflections
          vec3 bounce = mix(vec3(0.04, 0.09, 0.14), uHorizon * 0.42, clamp(1.0 + vDir.y * 2.5, 0.0, 1.0));
          vec3 col = mix(bounce, sky, smoothstep(-0.08, 0.06, vDir.y));
          float sunDot = max(dot(normalize(vDir), uSunDir), 0.0);
          col += uSun * pow(sunDot, 48.0) * mix(4.2, 1.6, uNight);
          col += uSun * pow(sunDot, 6.0) * mix(0.55, 0.25, uNight);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const dome = new THREE.Mesh(domeGeo, domeMat);
    envScene.add(dome);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    pmrem.compileEquirectangularShader();
    const nextRt = pmrem.fromScene(envScene, 0.028);
    pmrem.dispose();
    domeGeo.dispose();
    domeMat.dispose();

    const prevRt = this.envRenderTarget;
    this.envRenderTarget = nextRt;
    this.scene.environment = nextRt.texture;
    if (prevRt) prevRt.dispose();
  }

  private spawnScorchDecal(x: number, y: number, z: number, radius: number): void {
    const m = this.scorchPool[this.scorchCursor];
    if (!m) return;
    this.scorchCursor = (this.scorchCursor + 1) % this.scorchPool.length;
    m.position.set(x, y + 0.045, z);
    m.rotation.set(-Math.PI / 2, 0, Math.random() * Math.PI * 2);
    m.scale.set(radius * 2, radius * 2, 1);
    m.visible = true;
  }

  private initVfxPools(): void {
    // Pre-allocate reusable VFX meshes once so explosions never allocate or trigger GC hitches
    for (let i = 0; i < 90; i++) {
      const m = new THREE.Mesh(this.sparkGeo, this.matFireSpark);
      m.visible = false;
      this.scene.add(m);
      this.particleSparkPool.push(m);
    }
    for (let i = 0; i < 140; i++) {
      const m = new THREE.Mesh(this.smokeGeo, this.matSmokeDark);
      m.visible = false;
      this.scene.add(m);
      this.particleSmokePool.push(m);
    }
    for (let i = 0; i < 90; i++) {
      const m = new THREE.Mesh(this.debrisGeo, this.matDebrisConcrete);
      m.visible = false;
      this.scene.add(m);
      this.debrisPool.push(m);
    }
    for (let i = 0; i < 16; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffaa44,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      });
      const m = new THREE.Mesh(this.ringGeo, mat);
      m.rotation.x = -Math.PI / 2;
      m.visible = false;
      this.scene.add(m);
      this.ringPool.push(m);
    }
    for (let i = 0; i < 28; i++) {
      const m = new THREE.Mesh(this.scorchGeo, this.scorchDecalMat);
      m.rotation.x = -Math.PI / 2;
      m.visible = false;
      this.scene.add(m);
      this.scorchPool.push(m);
    }
  }

  private getEffectiveDprCap(): number {
    if (this.isSoftwareGl) return 1;
    const baseCap =
      this.settings.quality === 'low'
        ? 1
        : this.settings.quality === 'medium'
          ? 1.35
          : this.settings.quality === 'high'
            ? 1.75
            : 2;
    return Math.max(0.85, Math.min(window.devicePixelRatio, baseCap) * this.autoDprScale);
  }

  private scheduleNextFrame(): void {
    if (this.disposed || this.tabHidden) return;
    if (this.isSoftwareGl) {
      this.afterDraw(() => this.tick());
    } else {
      this.frameId = requestAnimationFrame(() => this.tick());
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || !gl.fenceSync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  // --- Public Controls called by React HUD ---
  public startGame(): void {
    this.audio.unlock();
    this.camPosCurrent.copy(this.camera.position);
    this.camLookCurrent.set(12, 16, 0);
    this.phase = 'playing';
    this.statusNote = '';
    this.statusNoteTimer = 0;
    this.camYaw = 0; // Camera south (+Z) looking north (-Z) straight into Vice City skyline
    this.heroYaw = Math.PI; // Hero facing north (-Z) away from camera
    this.camPitch = 0.16;
    this.heroPos.set(30, 16, 42);
    this.heroVel.set(0, 0, 0);
    this.isFlying = true;
    this.takeoffTimer = 0;
    this.heroBank = 0;
    this.emitHudSnapshot();
  }

  public respawnPlayer(): void {
    this.audio.unlock();
    this.phase = 'playing';
    this.health = this.maxHealth;
    this.energy = this.maxEnergy;
    this.wantedHeat = 0;
    this.wantedStars = 0;
    this.combo = 1;
    this.comboTimer = 0;
    this.isFreezing = false;
    this.freezeConeMesh.visible = false;
    this.whirlwindTimer = 0;
    this.overchargeTimer = 0;
    this.camYaw = 0;
    this.heroYaw = Math.PI;
    this.camPitch = 0.16;
    this.heroPos.set(30, 16, 42);
    this.heroVel.set(0, 0, 0);
    this.isFlying = true;
    this.takeoffTimer = 0;
    this.heroBank = 0;
    this.grabbedVehicle = null;
    this.clearPoliceUnits();
    this.setStatus('Back in the skies', 2.2);
    this.emitHudSnapshot();
  }

  public rebuildCity(): void {
    this.audio.unlock();
    this.scene.remove(this.city.root);
    this.city.dispose();
    this.city = buildViceCity(this.textures);
    this.scene.add(this.city.root);
    this.tierMeshesDirty = true;
    this.syncBuildingRadarRects();

    // Recycle active debris back into the pool & restore traffic
    for (const d of this.debris) {
      d.mesh.visible = false;
      this.debrisPool.push(d.mesh);
    }
    this.debris.length = 0;

    for (const v of this.vehicles) {
      if (v.destroyed) {
        this.respawnVehicle(v);
      }
    }
    this.grabbedVehicle = null;
    this.applySkyPropsVisibility();
    this.setStatus('Vice City rebuilt', 2.2);
    this.emitHudSnapshot();
  }

  public applySettings(next: GameSettings): void {
    this.settings = { ...next };
    // Sound
    this.audio.setMuted(next.muted);
    this.audio.setVolumes(next.masterVolume, next.sfxVolume, next.ambientVolume);
    // Graphics (video) — crisp AAA visuals scaled cleanly across Low → Cinematic
    this.autoDprScale = 1.0;
    this.perfSlowAccum = 0;
    this.perfFastAccum = 0;
    const dpr = this.getEffectiveDprCap();
    this.renderer.setPixelRatio(dpr);
    this.composer?.setPixelRatio(dpr);
    this.renderer.toneMappingExposure = next.exposure;

    const enableShadows = !this.isSoftwareGl && next.shadows && next.quality !== 'low';
    const targetShadowSize =
      next.quality === 'cinematic' || next.quality === 'ultra'
        ? 4096
        : next.quality === 'high'
          ? 2048
          : next.quality === 'medium'
            ? 1536
            : 1024;
    this.sunLight.shadow.radius =
      next.quality === 'cinematic' ? 3.2 : next.quality === 'ultra' ? 2.6 : next.quality === 'high' ? 2.0 : 1.5;

    if (this.renderer.shadowMap.enabled !== enableShadows || this.sunLight.castShadow !== enableShadows) {
      this.renderer.shadowMap.enabled = enableShadows;
      this.sunLight.castShadow = enableShadows;
      this.renderer.shadowMap.needsUpdate = true;
    }
    if (enableShadows && this.currentShadowSize !== targetShadowSize) {
      this.currentShadowSize = targetShadowSize;
      this.sunLight.shadow.mapSize.set(targetShadowSize, targetShadowSize);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
      this.renderer.shadowMap.needsUpdate = true;
    }

    const oceanSegs =
      this.isSoftwareGl || next.quality === 'low'
        ? 64
        : next.quality === 'medium'
          ? 80
          : next.quality === 'cinematic'
            ? 144
            : next.quality === 'ultra'
              ? 128
              : 96;
    this.ocean.setDetail(oceanSegs);

    this.syncPostFxParams();
    this.applySkyPropsVisibility();
    this.emitHudSnapshot();
  }

  private applySkyPropsVisibility(): void {
    const show = this.settings.skyProps && this.settings.quality !== 'low';
    for (const c of this.city.clouds) c.group.visible = show;
    for (const g of this.city.seagulls) g.root.visible = show;
  }

  public toggleMute(): void {
    this.audio.unlock();
    const nextMuted = !this.audio.isMuted();
    this.settings.muted = nextMuted;
    this.audio.setMuted(nextMuted);
    this.emitHudSnapshot();
  }

  public requestPointerLock(): void {
    if (this.phase !== 'playing') return;
    this.audio.unlock();
    try {
      this.renderer.domElement.requestPointerLock?.();
    } catch {
      // ignore if sandbox disallows pointer lock
    }
  }

  public triggerShockwaveFromHud(): void {
    if (this.phase !== 'playing') return;
    this.audio.unlock();
    this.triggerShockwave();
  }

  public toggleFlightFromHud(): void {
    if (this.phase !== 'playing') return;
    this.audio.unlock();
    this.isFlying = !this.isFlying;
    if (this.isFlying && this.heroPos.y < getGroundHeight(this.heroPos.x, this.heroPos.z) + 4) {
      this.heroVel.y = 18;
      this.takeoffTimer = 0.35;
    }
    this.emitHudSnapshot();
  }

  public triggerGrabFromHud(): void {
    if (this.phase !== 'playing') return;
    this.audio.unlock();
    this.handleGrabOrThrow();
  }

  public setVirtualMove(x: number, y: number): void {
    this.virtualMoveX = THREE.MathUtils.clamp(x, -1, 1);
    this.virtualMoveY = THREE.MathUtils.clamp(y, -1, 1);
  }

  public setVirtualAction(
    action: 'ascend' | 'descend' | 'boost' | 'laser' | 'freeze',
    active: boolean,
  ): void {
    if (active && this.phase === 'playing') {
      this.audio.unlock();
    }
    if (action === 'ascend') {
      this.virtualAscend = active;
      if (active && this.phase === 'playing' && !this.isFlying && this.onGround) {
        this.heroVel.y = 17;
        this.onGround = false;
      }
    } else if (action === 'descend') {
      this.virtualDescend = active;
    } else if (action === 'boost') {
      this.virtualBoost = active;
    } else if (action === 'laser') {
      this.virtualLaser = active;
      if (active && this.phase === 'playing' && this.grabbedVehicle) {
        this.throwGrabbedVehicle();
        this.virtualLaser = false;
      }
    } else if (action === 'freeze') {
      this.virtualFreeze = active;
    }
  }

  public cycleTimeOfDay(): void {
    const order: TimeOfDay[] = ['sunset', 'night', 'day'];
    const next = order[(order.indexOf(this.timeOfDay) + 1) % order.length];
    this.setTimeOfDay(next);
  }

  public setTimeOfDay(mode: TimeOfDay): void {
    this.timeOfDay = mode;
    if (mode === 'sunset') {
      this.scene.background = new THREE.Color('#f2b199');
      this.scene.fog = new THREE.FogExp2('#f2b199', 0.00145);
      const sunDir = new THREE.Vector3(0.72, 0.24, -0.65);
      this.sky.setPalette('#2c4b8e', '#e08982', '#f7b58d', '#ffefb8', sunDir, false);
      this.ocean.setPalette('#2bd4c8', '#0a466e', '#f7a278', '#ffe6b0', '#f2b199');
      this.sunLight.color.setHex(0xffdda6);
      this.sunLight.intensity = 2.35;
      this.hemiLight.color.setHex(0xffcfb0);
      this.hemiLight.groundColor.setHex(0x2f5378);
      this.hemiLight.intensity = 0.95;
      this.rimLight.color.setHex(0x7cc8ff);
      this.rimLight.intensity = 0.72;
      this.city.setNightFactor(0.45);
      this.sunHaloSprite.visible = true;
      (this.sunHaloSprite.material as THREE.SpriteMaterial).color.setHex(0xffe7ba).multiplyScalar(1.15);
      this.rebuildEnvironment('#2c4b8e', '#e08982', '#f7b58d', '#ffefb8', sunDir, false);
      this.setStatus('Sunset sky', 1.5);
    } else if (mode === 'night') {
      this.scene.background = new THREE.Color('#1b1938');
      this.scene.fog = new THREE.FogExp2('#1b1938', 0.00165);
      const moonDir = new THREE.Vector3(-0.5, 0.55, -0.65);
      this.sky.setPalette('#090d24', '#1c1b42', '#38235c', '#8aa4ff', moonDir, true);
      this.ocean.setPalette('#124e6e', '#050c24', '#38235c', '#9ebcff', '#1b1938');
      this.sunLight.color.setHex(0x8ab0ff);
      this.sunLight.intensity = 1.05;
      this.hemiLight.color.setHex(0x4f5a9c);
      this.hemiLight.groundColor.setHex(0x15182e);
      this.hemiLight.intensity = 0.72;
      this.rimLight.color.setHex(0xff5a9e);
      this.rimLight.intensity = 0.85;
      this.city.setNightFactor(1.0);
      this.sunHaloSprite.visible = false;
      this.rebuildEnvironment('#090d24', '#1c1b42', '#38235c', '#8aa4ff', moonDir, true);
      this.setStatus('Neon night', 1.5);
    } else {
      this.scene.background = new THREE.Color('#a8dcf2');
      this.scene.fog = new THREE.FogExp2('#a8dcf2', 0.0012);
      const sunDir = new THREE.Vector3(0.45, 0.82, -0.35);
      this.sky.setPalette('#1a6fb5', '#56b4e9', '#bde6f7', '#fff9e0', sunDir, false);
      this.ocean.setPalette('#1ee3cf', '#0b5b8c', '#7ed0f2', '#ffffff', '#a8dcf2');
      this.sunLight.color.setHex(0xfff6e0);
      this.sunLight.intensity = 2.6;
      this.hemiLight.color.setHex(0xbce8ff);
      this.hemiLight.groundColor.setHex(0x4c6b7a);
      this.hemiLight.intensity = 1.15;
      this.rimLight.color.setHex(0xa8dcff);
      this.rimLight.intensity = 0.5;
      this.city.setNightFactor(0.08);
      this.sunHaloSprite.visible = true;
      (this.sunHaloSprite.material as THREE.SpriteMaterial).color.setHex(0xfff8e2).multiplyScalar(1.05);
      this.rebuildEnvironment('#1a6fb5', '#56b4e9', '#bde6f7', '#fff9e0', sunDir, false);
      this.setStatus('Tropical day', 1.5);
    }
    this.syncPostFxParams();
    this.emitHudSnapshot();
  }

  private setStatus(msg: string, duration = 2.4): void {
    this.statusNote = msg;
    this.statusNoteTimer = duration;
  }

  private syncBuildingRadarRects(): void {
    this.buildingRadarRects = this.city.buildings.map((b) => ({
      x: b.x,
      z: b.z,
      w: b.width,
      d: b.depth,
      intact: !b.collapsed,
    }));
  }

  // --- Initial Population ---
  private spawnInitialTraffic(): void {
    const kinds: VehicleKind[] = ['sports', 'muscle', 'convertible', 'suv', 'sports', 'police', 'muscle', 'convertible'];
    const { ROAD_COORDS, LANE_OFFSET, ROAD_Y } = WORLD_CONFIG;

    let id = 0;
    for (let i = 0; i < 20; i++) {
      const kind = i === 5 || i === 15 ? 'police' : kinds[i % kinds.length];
      const axis: 'x' | 'z' = i % 2 === 0 ? 'x' : 'z';
      const dir: 1 | -1 = Math.random() > 0.5 ? 1 : -1;
      const road = ROAD_COORDS[i % ROAD_COORDS.length];
      // Right-hand lane convention
      const laneCoord = axis === 'z' ? road - dir * LANE_OFFSET : road + dir * LANE_OFFSET;
      const along = -95 + ((i * 29) % 190);

      const rig = buildVehicleModel(kind);
      const pos = new THREE.Vector3(axis === 'x' ? along : laneCoord, ROAD_Y, axis === 'z' ? along : laneCoord);
      const yaw = axis === 'z' ? (dir === 1 ? 0 : Math.PI) : dir === 1 ? Math.PI / 2 : -Math.PI / 2;
      rig.root.position.copy(pos);
      rig.root.rotation.y = yaw;
      this.scene.add(rig.root);

      this.vehicles.push({
        id: id++,
        rig,
        kind,
        isPolice: kind === 'police',
        pos,
        vel: new THREE.Vector3(),
        angVel: new THREE.Vector3(),
        yaw,
        speed: 10 + Math.random() * 6,
        targetSpeed: 12 + Math.random() * 6,
        axis,
        dir,
        laneCoord,
        turnCooldown: 1 + Math.random() * 3,
        hp: kind === 'police' ? 58 : 42,
        maxHp: kind === 'police' ? 58 : 42,
        destroyed: false,
        smokeTimer: 0,
        sunk: false,
        inAir: false,
        fireCooldown: 1.5,
        thrownByPlayer: false,
        grabbed: false,
        burnTime: 0,
        respawnTimer: 0,
        frozenTimer: 0,
        baseColorHex: (rig.bodyMat.color as THREE.Color).getHex(),
      });
    }
  }

  private spawnInitialPedestrians(): void {
    const { ROAD_COORDS, ROAD_WIDTH, SIDEWALK_Y } = WORLD_CONFIG;
    for (let i = 0; i < 44; i++) {
      const axis: 'x' | 'z' = i % 2 === 0 ? 'x' : 'z';
      const dir: 1 | -1 = Math.random() > 0.5 ? 1 : -1;
      const road = ROAD_COORDS[i % ROAD_COORDS.length];
      const side = i % 4 < 2 ? 1 : -1;
      const offset = side * (ROAD_WIDTH * 0.5 + 1.55);
      const along = -98 + Math.random() * 196;

      const rig = buildPedestrianModel(i + 1);
      const pos = new THREE.Vector3(
        axis === 'x' ? along : road + offset,
        SIDEWALK_Y,
        axis === 'z' ? along : road + offset,
      );
      rig.root.position.copy(pos);
      this.scene.add(rig.root);

      this.peds.push({
        rig,
        pos,
        vel: new THREE.Vector3(),
        yaw: axis === 'z' ? (dir === 1 ? 0 : Math.PI) : dir === 1 ? Math.PI / 2 : -Math.PI / 2,
        walkPhase: Math.random() * Math.PI * 2,
        axis,
        dir,
        panicTimer: 0,
        ragdollTimer: 0,
        rotX: 0,
        rotZ: 0,
      });
    }
  }

  private respawnVehicle(v: VehicleEntity): void {
    const { ROAD_COORDS, LANE_OFFSET, ROAD_Y } = WORLD_CONFIG;
    const road = ROAD_COORDS[Math.floor(Math.random() * ROAD_COORDS.length)];
    v.axis = Math.random() > 0.5 ? 'x' : 'z';
    v.dir = Math.random() > 0.5 ? 1 : -1;
    v.laneCoord = v.axis === 'z' ? road - v.dir * LANE_OFFSET : road + v.dir * LANE_OFFSET;
    const along = -92 + Math.random() * 184;
    v.pos.set(v.axis === 'x' ? along : v.laneCoord, ROAD_Y, v.axis === 'z' ? along : v.laneCoord);
    v.yaw = v.axis === 'z' ? (v.dir === 1 ? 0 : Math.PI) : v.dir === 1 ? Math.PI / 2 : -Math.PI / 2;
    v.vel.set(0, 0, 0);
    v.angVel.set(0, 0, 0);
    v.rig.root.rotation.set(0, v.yaw, 0);
    v.rig.root.position.copy(v.pos);
    v.hp = v.maxHp;
    v.destroyed = false;
    v.sunk = false;
    v.inAir = false;
    v.thrownByPlayer = false;
    v.grabbed = false;
    v.burnTime = 0;
    v.frozenTimer = 0;
    const newHex =
      v.kind === 'police'
        ? 0x161a24
        : v.kind === 'swat'
          ? 0x262d38
          : [0xff4d7d, 0x1dd3c3, 0xffa630, 0xf8f9fa, 0x2e86de, 0xe84393][Math.floor(Math.random() * 6)];
    v.baseColorHex = newHex;
    v.rig.bodyMat.color.setHex(newHex);
    v.rig.bodyMat.emissive.setHex(0x000000);
    v.rig.root.visible = true;
  }

  private clearPoliceUnits(): void {
    for (const h of this.helis) {
      this.scene.remove(h.rig.root);
    }
    this.helis = [];
    for (const j of this.jets) {
      this.scene.remove(j.mesh);
    }
    this.jets = [];
    if (this.boss) {
      this.scene.remove(this.boss.rig.root);
      this.boss = null;
    }
    for (const p of this.projectiles) {
      this.scene.remove(p.mesh);
    }
    this.projectiles = [];
    // Remove extra spawned SWAT trucks
    this.vehicles = this.vehicles.filter((v) => {
      if (v.kind === 'swat') {
        this.scene.remove(v.rig.root);
        return false;
      }
      return true;
    });
  }

  // --- Input Binding ---
  private bindEvents(): void {
    const onKeyDown = (e: KeyboardEvent) => {
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        e.preventDefault();
      }
      const already = this.keys.has(e.code);
      this.keys.add(e.code);

      if (this.phase !== 'playing') return;
      this.audio.unlock();

      if (e.code === 'KeyF' && !already) {
        this.isFlying = !this.isFlying;
        if (this.isFlying && this.heroPos.y < getGroundHeight(this.heroPos.x, this.heroPos.z) + 4) {
          this.heroVel.y = 18;
          this.takeoffTimer = 0.35;
        }
      }

      if (e.code === 'Space' && !already) {
        const now = performance.now();
        if (now - this.lastSpaceTapTime < 280) {
          this.isFlying = !this.isFlying;
          if (this.isFlying) {
            this.heroVel.y = 18;
            this.takeoffTimer = 0.32;
          }
        } else if (!this.isFlying && this.onGround) {
          this.heroVel.y = 17;
          this.onGround = false;
        }
        this.lastSpaceTapTime = now;
        this.spaceHeld = true;
      }

      if (e.code === 'KeyE' && !already) {
        this.triggerShockwave();
      }

      if (e.code === 'KeyQ' && !already) {
        this.handleGrabOrThrow();
      }

      if (e.code === 'KeyT' && !already) {
        this.cycleTimeOfDay();
      }

      if (e.code === 'KeyR' && !already) {
        this.triggerWhirlwind();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      this.keys.delete(e.code);
      if (e.code === 'Space') this.spaceHeld = false;
    };

    const dom = this.renderer.domElement;
    const onMouseDown = (e: MouseEvent) => {
      if (this.phase !== 'playing') return;
      this.audio.unlock();
      if (e.button === 0) {
        this.mouseLeft = true;
        this.isDragging = true;
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
        if (this.grabbedVehicle) {
          this.throwGrabbedVehicle();
          this.mouseLeft = false;
        }
      } else if (e.button === 2) {
        this.isRightDragging = true;
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
        this.triggerShockwave();
      }
    };
    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 0) {
        this.mouseLeft = false;
        this.isDragging = false;
      } else if (e.button === 2) {
        this.isRightDragging = false;
      }
    };
    const onMouseMove = (e: MouseEvent) => {
      if (this.phase !== 'playing') return;
      const sensScale = this.settings.mouseSensitivity;
      const ySign = this.settings.invertY ? -1 : 1;
      const sens = 0.0028 * sensScale;
      if (this.pointerLocked) {
        this.camYaw -= e.movementX * sens;
        this.camPitch = THREE.MathUtils.clamp(this.camPitch + e.movementY * sens * ySign, -0.82, 1.12);
      } else if (this.isDragging || this.isRightDragging) {
        const dx = e.clientX - this.lastPointerX;
        const dy = e.clientY - this.lastPointerY;
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
        this.camYaw -= dx * 0.0052 * sensScale;
        this.camPitch = THREE.MathUtils.clamp(this.camPitch + dy * 0.0044 * sensScale * ySign, -0.82, 1.12);
      }
    };
    const onWheel = (e: WheelEvent) => {
      if (this.phase !== 'playing') return;
      if (!this.pointerLocked) {
        this.camYaw -= e.deltaX * 0.002;
      }
    };
    const onContextMenu = (e: MouseEvent) => e.preventDefault();
    const onPointerLockChange = () => {
      this.pointerLocked = document.pointerLockElement === dom;
      this.emitHudSnapshot();
    };
    const onResize = () => {
      const w = Math.max(1, this.container.clientWidth || window.innerWidth);
      const h = Math.max(1, this.container.clientHeight || window.innerHeight);
      const dpr = this.getEffectiveDprCap();
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
      this.renderer.setPixelRatio(dpr);
      if (this.composer) {
        this.composer.setPixelRatio(dpr);
        this.composer.setSize(w, h);
      }
      if (this.bloomPass) {
        this.bloomPass.resolution.set(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5)));
      }
      this.smoothedFrameMs = 16.6;
      this.perfSlowAccum = 0;
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        this.tabHidden = true;
        cancelAnimationFrame(this.frameId);
        window.clearTimeout(this.frameId);
      } else {
        this.tabHidden = false;
        this.lastTimestamp = performance.now();
        this.smoothedFrameMs = 16.6;
        this.perfSlowAccum = 0;
        this.scheduleNextFrame();
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      if (this.phase !== 'playing') return;
      this.audio.unlock();
      if (this.activeTouchId === null && e.changedTouches.length > 0) {
        const t = e.changedTouches[0];
        this.activeTouchId = t.identifier;
        this.lastPointerX = t.clientX;
        this.lastPointerY = t.clientY;
        this.isDragging = true;
      }
    };
    const onTouchMove = (e: TouchEvent) => {
      if (this.phase !== 'playing' || this.activeTouchId === null) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (t.identifier === this.activeTouchId) {
          const sensScale = this.settings.mouseSensitivity;
          const ySign = this.settings.invertY ? -1 : 1;
          const dx = t.clientX - this.lastPointerX;
          const dy = t.clientY - this.lastPointerY;
          this.lastPointerX = t.clientX;
          this.lastPointerY = t.clientY;
          this.camYaw -= dx * 0.0062 * sensScale;
          this.camPitch = THREE.MathUtils.clamp(
            this.camPitch + dy * 0.0052 * sensScale * ySign,
            -0.82,
            1.12,
          );
          if (e.cancelable) e.preventDefault();
          break;
        }
      }
    };
    const onTouchEnd = (e: TouchEvent) => {
      if (this.activeTouchId === null) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === this.activeTouchId) {
          this.activeTouchId = null;
          this.isDragging = false;
          break;
        }
      }
    };

    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => onResize()) : null;
    resizeObserver?.observe(this.container);

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    dom.addEventListener('mousedown', onMouseDown);
    dom.addEventListener('wheel', onWheel, { passive: true });
    dom.addEventListener('contextmenu', onContextMenu);
    dom.addEventListener('touchstart', onTouchStart, { passive: true });
    dom.addEventListener('touchmove', onTouchMove, { passive: false });
    dom.addEventListener('touchend', onTouchEnd, { passive: true });
    dom.addEventListener('touchcancel', onTouchEnd, { passive: true });
    document.addEventListener('pointerlockchange', onPointerLockChange);
    document.addEventListener('visibilitychange', onVisibilityChange);

    this.boundHandlers.push(
      () => resizeObserver?.disconnect(),
      () => window.removeEventListener('keydown', onKeyDown),
      () => window.removeEventListener('keyup', onKeyUp),
      () => window.removeEventListener('mouseup', onMouseUp),
      () => window.removeEventListener('mousemove', onMouseMove),
      () => window.removeEventListener('resize', onResize),
      () => window.removeEventListener('orientationchange', onResize),
      () => dom.removeEventListener('mousedown', onMouseDown),
      () => dom.removeEventListener('wheel', onWheel),
      () => dom.removeEventListener('contextmenu', onContextMenu),
      () => dom.removeEventListener('touchstart', onTouchStart),
      () => dom.removeEventListener('touchmove', onTouchMove),
      () => dom.removeEventListener('touchend', onTouchEnd),
      () => dom.removeEventListener('touchcancel', onTouchEnd),
      () => document.removeEventListener('pointerlockchange', onPointerLockChange),
      () => document.removeEventListener('visibilitychange', onVisibilityChange),
    );
  }

  // --- Powers & Combat ---
  private bumpCombo(label?: string): void {
    this.combo = Math.min(5, this.combo + 1);
    this.comboTimer = this.comboDuration;
    if (label && this.combo >= 2) {
      this.setStatus(`${label} ×${this.combo}`, 2.1);
    }
  }

  private addCrimeHeat(amount: number, scoreDelta: number): void {
    const scaledScore = Math.round(scoreDelta * this.combo);
    this.score += scaledScore;
    if (scoreDelta >= 40) {
      this.comboTimer = this.comboDuration;
    }
    if (this.score > this.bestScore) {
      this.bestScore = this.score;
      try {
        localStorage.setItem('vice_titan_best_score', String(this.bestScore));
      } catch {
        // ignore
      }
    }
    this.wantedHeat = Math.min(500, this.wantedHeat + amount);
    this.lastCrimeTime = this.elapsedTime;
    const newStars = Math.min(5, Math.ceil(this.wantedHeat / 95));
    if (newStars > this.wantedStars) {
      this.wantedStars = newStars;
      this.setStatus(
        newStars >= 5
          ? 'Fighter jets scrambled'
          : newStars >= 3
            ? 'Choppers deployed'
            : 'Police in pursuit',
        2.5,
      );
    }
  }

  private handleGrabOrThrow(): void {
    if (this.grabbedVehicle) {
      this.throwGrabbedVehicle();
      return;
    }
    const candidate = this.findNearestGrabbableVehicle(16);
    if (candidate) {
      this.grabbedVehicle = candidate;
      candidate.grabbed = true;
      candidate.inAir = true;
      candidate.thrownByPlayer = false;
      this.setStatus('Press Q or click to hurl', 1.8);
    } else {
      this.triggerShockwave();
    }
  }

  private findNearestGrabbableVehicle(maxDist: number): VehicleEntity | null {
    let best: VehicleEntity | null = null;
    let bestD = maxDist;
    for (const v of this.vehicles) {
      if (v.destroyed || v.sunk) continue;
      const d = v.pos.distanceTo(this.heroPos);
      if (d < bestD) {
        bestD = d;
        best = v;
      }
    }
    return best;
  }

  private throwGrabbedVehicle(): void {
    const v = this.grabbedVehicle;
    if (!v) return;
    this.grabbedVehicle = null;
    v.grabbed = false;
    v.inAir = true;
    v.thrownByPlayer = true;
    this.camera.getWorldDirection(_v1);
    v.vel.copy(_v1).multiplyScalar(76).addScaledVector(_vUp, 12);
    v.angVel.set((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9);
    this.camShake = Math.max(this.camShake, 0.35);
    this.audio.playSonicBoom();
    this.advanceChallenge('throws');
    this.addCrimeHeat(18, 60);
  }

  private triggerShockwave(): void {
    if (this.shockwaveCooldown > 0 || this.energy < 22) return;
    const isMeteorSlam = this.heroVel.y < -14 || (this.isFlying && this.heroPos.y < 14 && this.heroVel.length() > 38);
    const powerScale = isMeteorSlam ? 1.75 : 1.0;

    this.shockwaveCooldown = 1.05;
    this.energy = Math.max(0, this.energy - 22);
    this.camShake = Math.max(this.camShake, isMeteorSlam ? 1.35 : 0.95);
    this.audio.playShockwave();
    if (isMeteorSlam) {
      this.setStatus('Meteor slam!', 2.0);
    }

    // Expanding shockwave rings
    const blastR = isMeteorSlam ? 52 : 32;
    this.spawnShockRing(this.heroPos.x, Math.max(this.heroPos.y - 0.6, 0.35), this.heroPos.z, blastR + 4, isMeteorSlam ? 0xff7043 : 0xffd07a, isMeteorSlam ? 0.78 : 0.62);
    this.spawnShockRing(this.heroPos.x, Math.max(this.heroPos.y - 0.2, 0.65), this.heroPos.z, blastR * 0.68, 0xffffff, 0.48);
    if (isMeteorSlam) {
      this.spawnShockRing(this.heroPos.x, Math.max(this.heroPos.y + 0.2, 0.9), this.heroPos.z, blastR * 0.42, 0xffd07a, 0.36);
    }

    // Dynamic explosion flash & ground crater scorch mark
    this.explosionLight.position.set(this.heroPos.x, this.heroPos.y + 2.2, this.heroPos.z);
    this.explosionLight.color.setHex(isMeteorSlam ? 0xff7733 : 0xffcc66);
    this.explosionLight.intensity = isMeteorSlam ? 28 : 18;
    this.explosionLightDecay = 0.55;

    const gh = getGroundHeight(this.heroPos.x, this.heroPos.z);
    if (gh < 0.2 && this.heroPos.y < 18) {
      // If over ocean, create massive wave ripple + water plume
      this.ocean.setImpactRipple(this.heroPos.x, this.heroPos.z, this.elapsedTime, isMeteorSlam ? 2.0 : 1.8);
      this.spawnWaterSplash(this.heroPos.x, getOceanWaveHeight(this.heroPos.x, this.heroPos.z, this.elapsedTime), this.heroPos.z, isMeteorSlam ? 30 : 22, isMeteorSlam ? 2.4 : 2.0);
    } else if (this.heroPos.y - gh < 5) {
      this.spawnScorchDecal(this.heroPos.x, gh, this.heroPos.z, isMeteorSlam ? 9.5 : 5.5);
    }

    // Dust & spark blast
    const puffCount = isMeteorSlam ? 34 : 24;
    for (let i = 0; i < puffCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = (8 + Math.random() * 24) * (isMeteorSlam ? 1.3 : 1.0);
      this.spawnParticle(
        this.heroPos.x + Math.cos(a) * 1.5,
        this.heroPos.y + 0.5,
        this.heroPos.z + Math.sin(a) * 1.5,
        Math.cos(a) * spd,
        2 + Math.random() * 14 * (isMeteorSlam ? 1.25 : 1.0),
        Math.sin(a) * spd,
        i % 3 === 0 ? 'fire' : 'lightSmoke',
        2.5 * (isMeteorSlam ? 1.25 : 1.0),
        8.5 * (isMeteorSlam ? 1.35 : 1.0),
        0.55 + Math.random() * 0.55,
      );
    }

    // Launch vehicles
    for (const v of this.vehicles) {
      if (v.destroyed) continue;
      _v1.subVectors(v.pos, this.heroPos);
      const dist = _v1.length();
      if (dist < blastR) {
        const power = 1 - dist / blastR;
        if (dist > 0.1) _v1.divideScalar(dist);
        else _v1.set(1, 0, 0);
        v.inAir = true;
        v.frozenTimer = 0;
        v.vel.addScaledVector(_v1, (28 + power * 42) * powerScale);
        v.vel.y += (14 + power * 24) * powerScale;
        v.angVel.set((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8);
        this.damageVehicle(v, (22 + power * 46) * powerScale);
      }
    }

    // Knock pedestrians flying
    for (const p of this.peds) {
      _v1.subVectors(p.pos, this.heroPos);
      const dist = _v1.length();
      if (dist < blastR) {
        const power = 1 - dist / blastR;
        if (dist > 0.1) _v1.divideScalar(dist);
        p.vel.set(_v1.x * (16 + power * 26) * powerScale, (12 + power * 18) * powerScale, _v1.z * (16 + power * 26) * powerScale);
        p.ragdollTimer = 1.8;
        p.panicTimer = 8;
      } else if (dist < 62) {
        p.panicTimer = 8;
      }
    }

    // Damage nearby building tiers
    const bRange = isMeteorSlam ? 34 : 22;
    for (const b of this.city.buildings) {
      if (b.collapsed) continue;
      const dx = b.x - this.heroPos.x;
      const dz = b.z - this.heroPos.z;
      const horizDist = Math.hypot(dx, dz) - Math.max(b.width, b.depth) * 0.5;
      if (horizDist < bRange) {
        for (let ti = 0; ti < b.tiers.length; ti++) {
          const tier = b.tiers[ti];
          if (tier.destroyed) continue;
          const worldY = WORLD_CONFIG.SIDEWALK_Y + tier.currentY + tier.height * 0.5;
          if (Math.abs(worldY - this.heroPos.y) < (isMeteorSlam ? 26 : 16)) {
            this.damageBuildingTier(b, ti, 42 * powerScale * (1 - Math.max(0, horizDist) / bRange), this.heroPos);
          }
        }
      }
    }

    // Damage Ferris wheel on pier
    const fw = this.city.ferrisWheel;
    if (!fw.destroyed && Math.hypot(fw.x - this.heroPos.x, fw.z - this.heroPos.z) < blastR + fw.radius) {
      this.damageFerrisWheel(60 * powerScale);
    }

    // Damage nearby helicopters & jets
    for (const h of this.helis) {
      if (h.destroyed) continue;
      const dist = h.pos.distanceTo(this.heroPos);
      if (dist < blastR + 6) {
        this.damageHelicopter(h, 65 * powerScale);
      }
    }
    for (const j of this.jets) {
      if (j.destroyed) continue;
      if (j.pos.distanceTo(this.heroPos) < blastR + 10) {
        this.damageJet(j, 75 * powerScale);
      }
    }

    this.addCrimeHeat(isMeteorSlam ? 42 : 28, isMeteorSlam ? 140 : 50);
  }

  private damageBuildingTier(
    b: DestructibleBuilding,
    tierIdx: number,
    amount: number,
    impactPos: THREE.Vector3,
  ): void {
    const tier = b.tiers[tierIdx];
    if (!tier || tier.destroyed) return;

    tier.hp -= amount;
    tier.damageFlash = 0.25;
    this.addCrimeHeat(amount * 0.14, Math.ceil(amount * 0.6));

    // Progressive scorch darkening
    const hpRatio = Math.max(0, tier.hp / tier.maxHp);
    const mat = tier.mesh.material as THREE.MeshStandardMaterial;
    const shade = 0.35 + hpRatio * 0.65;
    mat.color.setRGB(shade, shade * (0.9 + hpRatio * 0.1), shade * (0.85 + hpRatio * 0.15));

    if (tier.hp <= 0) {
      tier.destroyed = true;
      this.tierMeshesDirty = true;
      tier.mesh.visible = false;
      if (tier.neonBand) tier.neonBand.visible = false;

      const worldY = WORLD_CONFIG.SIDEWALK_Y + tier.currentY + tier.height * 0.5;
      this.spawnExplosion(b.x, worldY, b.z, 1.35);
      this.audio.playBuildingCollapse();
      this.camShake = Math.max(this.camShake, 0.72);

      // Spawn concrete/glass debris chunks from pre-allocated pool (zero GC hitch)
      const chunkMat = b.style === 'glass' ? this.matDebrisGlass : this.matDebrisArtDeco;
      const count = 12;
      for (let i = 0; i < count; i++) {
        const size = 1.2 + Math.random() * 2.1;
        const ox = (Math.random() - 0.5) * tier.width;
        const oz = (Math.random() - 0.5) * tier.depth;
        const px = b.x + ox;
        const py = worldY + (Math.random() - 0.5) * tier.height * 0.8;
        const pz = b.z + oz;
        const pushX = (px - impactPos.x) * 0.4 + (Math.random() - 0.5) * 18;
        const pushZ = (pz - impactPos.z) * 0.4 + (Math.random() - 0.5) * 18;
        this.spawnDebris(
          px,
          py,
          pz,
          size * (0.7 + Math.random() * 0.7),
          size * (0.6 + Math.random() * 0.6),
          size * (0.7 + Math.random() * 0.7),
          i % 3 === 0 ? this.matDebrisConcrete : chunkMat,
          pushX,
          6 + Math.random() * 14,
          pushZ,
          size * 0.5,
        );
      }

      // Recompute target Y for all intact tiers above (cascading gravity collapse!)
      let stackY = 0;
      let anyIntact = false;
      for (let i = 0; i < b.tiers.length; i++) {
        const t = b.tiers[i];
        if (!t.destroyed) {
          t.targetY = stackY;
          stackY += t.height;
          anyIntact = true;
        }
      }
      b.roofLocalOffsetY = stackY;

      // Show rubble mound progressively
      b.rubbleMound.visible = true;
      const destroyedRatio = b.tiers.filter((t) => t.destroyed).length / b.tiers.length;
      b.rubbleMound.scale.set(1 + destroyedRatio * 0.25, 0.25 + destroyedRatio * 1.15, 1 + destroyedRatio * 0.25);

      if (!anyIntact && !b.collapsed) {
        b.collapsed = true;
        if (b.roofCap) b.roofCap.visible = false;
        b.roofIntact = false;
        this.bumpCombo('Tower demolished');
        this.advanceChallenge('towers');
        this.addCrimeHeat(55, 650);
        if (this.combo < 2) this.setStatus('Tower demolished +650', 2.6);
        this.syncBuildingRadarRects();
      } else {
        this.addCrimeHeat(22, 160);
      }

      // Panic nearby NPCs
      for (const p of this.peds) {
        if (Math.hypot(p.pos.x - b.x, p.pos.z - b.z) < 60) {
          p.panicTimer = 9;
        }
      }
    }
  }

  private damageVehicle(v: VehicleEntity, amount: number): void {
    if (v.destroyed) return;
    v.hp -= amount;
    if (v.hp <= 0) {
      v.destroyed = true;
      v.burnTime = 4.5;
      v.inAir = true;
      v.vel.y = Math.max(v.vel.y, 12 + Math.random() * 8);
      v.angVel.set((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6);
      v.rig.bodyMat.color.setHex(0x1b1a1c);
      v.rig.bodyMat.emissive.setHex(0x4a1204);
      v.respawnTimer = 18;
      this.vehiclesDestroyed += 1;
      this.bumpCombo();
      if (v.isPolice) {
        this.policeDefeated += 1;
        this.addCrimeHeat(40, 320);
      } else {
        this.addCrimeHeat(26, 180);
      }
      this.spawnExplosion(v.pos.x, v.pos.y + 1.0, v.pos.z, 1.15);
      this.camShake = Math.max(this.camShake, 0.45);

      // Chain-reaction damage to nearby vehicles
      for (const other of this.vehicles) {
        if (other === v || other.destroyed) continue;
        const d = other.pos.distanceTo(v.pos);
        if (d < 13) {
          other.inAir = true;
          other.vel.y += 9;
          this.damageVehicle(other, 28 * (1 - d / 13));
        }
      }
      // Chain damage to adjacent pedestrians
      for (const p of this.peds) {
        const d = p.pos.distanceTo(v.pos);
        if (d < 18) {
          _v1.subVectors(p.pos, v.pos).normalize();
          p.vel.set(_v1.x * 16, 12, _v1.z * 16);
          p.ragdollTimer = 1.6;
          p.panicTimer = 9;
        }
      }
    }
  }

  private damageHelicopter(h: HeliEntity, amount: number): void {
    if (h.destroyed) return;
    h.hp -= amount;
    if (h.hp <= 0) {
      h.destroyed = true;
      h.crashTimer = 3.2;
      h.rig.spotlight.visible = false;
      this.policeDefeated += 1;
      this.bumpCombo('Chopper downed');
      this.advanceChallenge('choppers');
      this.addCrimeHeat(60, 500);
      if (this.combo < 2) this.setStatus('Chopper downed +500', 2.4);
      this.spawnExplosion(h.pos.x, h.pos.y, h.pos.z, 1.45);
      this.camShake = Math.max(this.camShake, 0.55);
    }
  }

  private damageJet(j: JetEntity, amount: number): void {
    if (j.destroyed) return;
    j.hp -= amount;
    if (j.hp <= 0) {
      j.destroyed = true;
      this.policeDefeated += 1;
      this.bumpCombo('Jet downed');
      this.addCrimeHeat(75, 750);
      if (this.combo < 2) this.setStatus('Jet downed +750', 2.6);
      this.spawnExplosion(j.pos.x, j.pos.y, j.pos.z, 1.75);
      this.camShake = Math.max(this.camShake, 0.72);
    }
  }

  private damageFerrisWheel(amount: number): void {
    const fw = this.city.ferrisWheel;
    if (fw.destroyed) return;
    fw.hp -= amount;
    this.addCrimeHeat(amount * 0.12, Math.ceil(amount * 0.8));
    if (fw.hp <= 0) {
      fw.destroyed = true;
      fw.tiltVel = 0.65;
      this.bumpCombo('Ferris wheel down');
      this.addCrimeHeat(70, 900);
      this.setStatus('Pier wheel toppled +900', 3.0);
      this.spawnExplosion(fw.x, fw.y, fw.z, 1.9);
      this.ocean.setImpactRipple(fw.x, fw.z, this.elapsedTime, 1.9);
      this.camShake = Math.max(this.camShake, 0.9);
      for (let i = 0; i < 16; i++) {
        const sz = 1.0 + Math.random() * 1.8;
        this.spawnDebris(
          fw.x + (Math.random() - 0.5) * 14,
          fw.y + (Math.random() - 0.5) * 14,
          fw.z + (Math.random() - 0.5) * 6,
          sz,
          sz,
          sz,
          i % 2 === 0 ? this.matDebrisArtDeco : this.matDebrisConcrete,
          (Math.random() - 0.5) * 20,
          6 + Math.random() * 12,
          (Math.random() - 0.5) * 20,
          sz * 0.5,
        );
      }
    }
  }

  private spawnExplosion(x: number, y: number, z: number, scale: number): void {
    this.audio.playExplosion(scale);
    this.spawnShockRing(x, y, z, 11 * scale, 0xffaa44, 0.42);
    this.explosionLight.position.set(x, y + 1.8, z);
    this.explosionLight.color.setHex(0xff9c38);
    this.explosionLight.intensity = Math.max(this.explosionLight.intensity, 22 * Math.min(1.8, scale));
    this.explosionLightDecay = 0.42;
    const gh = getGroundHeight(x, z);
    if (gh > WORLD_CONFIG.SEA_LEVEL + 0.08 && y - gh < 4.5 * scale) {
      this.spawnScorchDecal(x, gh, z, 3.8 * scale);
    }
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = (4 + Math.random() * 14) * scale;
      this.spawnParticle(
        x + (Math.random() - 0.5) * 2.2,
        y + (Math.random() - 0.5) * 1.6,
        z + (Math.random() - 0.5) * 2.2,
        Math.cos(a) * spd,
        3 + Math.random() * 14 * scale,
        Math.sin(a) * spd,
        i < 7 ? 'fire' : 'darkSmoke',
        1.8 * scale,
        5.8 * scale,
        0.5 + Math.random() * 0.55,
      );
    }
    for (let i = 0; i < 8; i++) {
      this.spawnParticle(
        x,
        y,
        z,
        (Math.random() - 0.5) * 26 * scale,
        8 + Math.random() * 18 * scale,
        (Math.random() - 0.5) * 26 * scale,
        'spark',
        0.9,
        0.1,
        0.45 + Math.random() * 0.35,
      );
    }
  }

  private spawnWaterSplash(x: number, y: number, z: number, count: number, scale = 1): void {
    this.audio.playSplash(scale * 0.6);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = (2 + Math.random() * 10) * scale;
      this.spawnParticle(
        x + Math.cos(a) * 0.8,
        y + 0.25,
        z + Math.sin(a) * 0.8,
        Math.cos(a) * spd,
        (6 + Math.random() * 13) * scale,
        Math.sin(a) * spd,
        'water',
        0.7 * scale,
        1.8 * scale,
        0.55 + Math.random() * 0.45,
      );
    }
  }

  private spawnDebris(
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    mat: THREE.Material,
    vx: number,
    vy: number,
    vz: number,
    size: number,
  ): void {
    let mesh = this.debrisPool.pop();
    if (!mesh) {
      // Recycle the oldest active chunk cleanly instead of allocating
      if (this.debris.length === 0) return;
      const recycled = this.debris[0];
      recycled.mesh.position.set(x, y, z);
      recycled.mesh.scale.set(sx, sy, sz);
      recycled.mesh.material = mat;
      recycled.vel.set(vx, vy, vz);
      recycled.angVel.set((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6);
      recycled.life = 12;
      recycled.size = size;
      recycled.splashed = false;
      return;
    }
    mesh.material = mat;
    mesh.position.set(x, y, z);
    mesh.scale.set(sx, sy, sz);
    mesh.visible = true;
    this.debris.push({
      mesh,
      vel: new THREE.Vector3(vx, vy, vz),
      angVel: new THREE.Vector3((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6),
      life: 12,
      size,
      splashed: false,
    });
  }

  private spawnShockRing(x: number, y: number, z: number, maxRadius: number, colorHex: number, maxLife: number): void {
    let m = this.ringPool.pop();
    if (!m) {
      if (this.rings.length === 0) return;
      const oldest = this.rings[0];
      oldest.mesh.position.set(x, y, z);
      oldest.mesh.scale.setScalar(0.1);
      const oldMat = oldest.mesh.material as THREE.MeshBasicMaterial;
      oldMat.color.setHex(colorHex);
      oldMat.opacity = 0.78;
      oldest.life = 0;
      oldest.maxLife = maxLife;
      oldest.maxRadius = maxRadius;
      return;
    }
    const mat = m.material as THREE.MeshBasicMaterial;
    mat.color.setHex(colorHex);
    mat.opacity = 0.78;
    m.position.set(x, y, z);
    m.scale.setScalar(0.1);
    m.visible = true;
    this.rings.push({ mesh: m, life: 0, maxLife, maxRadius });
  }

  private spawnParticle(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    kind: 'fire' | 'darkSmoke' | 'lightSmoke' | 'spark' | 'water' | 'ice' | 'iceSpark',
    scaleStart: number,
    scaleEnd: number,
    maxLife: number,
  ): void {
    const isSpark = kind === 'spark' || kind === 'iceSpark' || kind === 'water';
    let mat: THREE.Material;
    let gravity = 0;
    let additive = false;
    if (kind === 'spark') {
      mat = Math.random() > 0.45 ? this.matFireSpark : this.matRedSpark;
      gravity = 24;
    } else if (kind === 'iceSpark') {
      mat = this.matIceSpark;
      gravity = 8;
    } else if (kind === 'water') {
      mat = this.matWaterDrop;
      gravity = 22;
    } else if (kind === 'fire') {
      mat = this.matSmokeFire;
      gravity = -4;
      additive = true;
    } else if (kind === 'ice') {
      mat = this.matIceMist;
      gravity = -1;
    } else if (kind === 'darkSmoke') {
      mat = this.matSmokeDark;
      gravity = -5;
    } else {
      mat = this.matSmokeLight;
      gravity = -3.5;
    }

    const pool = isSpark ? this.particleSparkPool : this.particleSmokePool;
    const mesh = pool.pop();
    if (!mesh) return; // Pool full — silently drop excess VFX to keep FPS locked

    mesh.material = mat;
    mesh.position.set(x, y, z);
    mesh.scale.setScalar(scaleStart);
    mesh.visible = true;
    this.particles.push({
      mesh,
      vel: new THREE.Vector3(vx, vy, vz),
      life: 0,
      maxLife,
      scaleStart,
      scaleEnd,
      gravity,
      additive,
    });
  }

  // --- Main Simulation Tick ---
  private tick(): void {
    if (this.disposed || this.tabHidden) return;

    const now = performance.now();
    const rawMs = now - this.lastTimestamp;
    this.lastTimestamp = now;
    const dt = Math.min(0.05, Math.max(0.001, rawMs / 1000));
    this.elapsedTime += dt;

    // Quiet internal DPR auto-scaler (zero HUD clutter, only runs on real hardware GPUs)
    if (!this.isSoftwareGl && rawMs > 4 && rawMs < 120) {
      this.smoothedFrameMs = this.smoothedFrameMs * 0.92 + rawMs * 0.08;
      if (this.smoothedFrameMs > 26.5) {
        this.perfSlowAccum += dt;
        this.perfFastAccum = 0;
        if (this.perfSlowAccum > 1.6 && this.autoDprScale > 0.72) {
          this.perfSlowAccum = 0;
          this.autoDprScale = Math.max(0.72, this.autoDprScale - 0.1);
          const nextDpr = this.getEffectiveDprCap();
          this.renderer.setPixelRatio(nextDpr);
          this.composer?.setPixelRatio(nextDpr);
        }
      } else if (this.smoothedFrameMs < 16.2) {
        this.perfFastAccum += dt;
        this.perfSlowAccum = 0;
        if (this.perfFastAccum > 3.2 && this.autoDprScale < 1.0) {
          this.perfFastAccum = 0;
          this.autoDprScale = Math.min(1.0, this.autoDprScale + 0.08);
          const nextDpr = this.getEffectiveDprCap();
          this.renderer.setPixelRatio(nextDpr);
          this.composer?.setPixelRatio(nextDpr);
        }
      } else {
        this.perfSlowAccum = 0;
        this.perfFastAccum = 0;
      }
    }

    if (this.shockwaveCooldown > 0) this.shockwaveCooldown -= dt;
    if (this.sonicBoomCooldown > 0) this.sonicBoomCooldown -= dt;
    if (this.statusNoteTimer > 0) {
      this.statusNoteTimer -= dt;
      if (this.statusNoteTimer <= 0) this.statusNote = '';
    }
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) {
        this.combo = 1;
        this.comboTimer = 0;
      }
    }

    // Update volumetric sky clouds, ocean shader waves, tropical palm sway, Ferris wheel, sky rings & offshore boats
    this.sky.update(this.elapsedTime);
    this.ocean.update(this.elapsedTime, this.sky.sunDir);
    this.updateBoats(dt);
    this.updateFerrisWheel(dt);
    this.updateSkyRings(dt);
    this.updateEnvironment(dt);
    for (let i = 0; i < this.city.palmTrees.length; i++) {
      const palm = this.city.palmTrees[i];
      palm.rotation.z = Math.sin(this.elapsedTime * 1.15 + i * 0.7) * 0.032;
    }

    // Update living city traffic & pedestrians
    this.updateTraffic(dt);
    this.updatePedestrians(dt);

    if (this.phase === 'title') {
      // Sweeping golden-hour aerial flyover of Vice City skyline
      this.titleOrbitAngle += dt * 0.14;
      const aspect = this.camera.aspect || 1.6;
      const portraitBoost = aspect < 1 ? Math.min(18, (1 - aspect) * 32) : 0;
      const titleFov = THREE.MathUtils.clamp(this.settings.fov + portraitBoost, 50, 92);
      if (Math.abs(this.camera.fov - titleFov) > 0.1) {
        this.camera.fov = THREE.MathUtils.damp(this.camera.fov, titleFov, 6, dt);
        this.camera.updateProjectionMatrix();
      }
      const r = aspect < 0.85 ? 156 : 132;
      const cx = Math.cos(this.titleOrbitAngle) * r + 15;
      const cz = Math.sin(this.titleOrbitAngle) * r + 10;
      this.camera.position.set(cx, 54 + Math.sin(this.elapsedTime * 0.45) * 6, cz);
      this.camera.lookAt(12, 16, 0);
      this.hero.root.position.set(38, 28 + Math.sin(this.elapsedTime * 2) * 0.7, 26);
      this.hero.root.rotation.y = this.titleOrbitAngle + Math.PI * 0.65;
      this.animateHeroCape(dt, 14, true);
      this.laserGroup.visible = false;
      this.freezeConeMesh.visible = false;
      this.audio.updateContinuous(dt, 0, false, false, 0, 999, false);
    } else if (this.phase === 'playing') {
      this.updateHeroPhysics(dt);
      this.updateCamera(dt);
      this.updateHeatVision(dt);
      this.updateFreezeBreath(dt);
      this.updateWhirlwind(dt);
      this.updateEnergyOrbs(dt);
      this.updateRescueBeacon(dt);
      this.updateWantedAndPolice(dt);
      this.updateJets(dt);
      this.updateBoss(dt);
    } else {
      // Wasted state gentle orbit
      this.titleOrbitAngle += dt * 0.2;
      this.camera.position.set(
        this.heroPos.x + Math.cos(this.titleOrbitAngle) * 20,
        this.heroPos.y + 12,
        this.heroPos.z + Math.sin(this.titleOrbitAngle) * 20,
      );
      this.camera.lookAt(this.heroPos);
      this.laserGroup.visible = false;
      this.freezeConeMesh.visible = false;
      this.audio.updateContinuous(dt, 0, false, false, 0, 999, false);
    }

    // Update destructible building collapses, debris, projectiles, particles
    this.updateBuildings(dt);
    this.updateDebris(dt);
    this.updateProjectiles(dt);
    this.updateParticles(dt);
    this.updateRings(dt);

    // Keep shadow frustum centered near player for crisp shadows everywhere
    this.sunLight.position.set(
      this.heroPos.x + this.sky.sunDir.x * 220,
      this.sky.sunDir.y * 220,
      this.heroPos.z + this.sky.sunDir.z * 220,
    );
    this.sunLight.target.position.set(this.heroPos.x, 0, this.heroPos.z);

    // Position solar corona halo relative to camera along sun vector
    if (this.sunHaloSprite.visible) {
      this.sunHaloSprite.position.copy(this.camera.position).addScaledVector(this.sky.sunDir, 460);
    }

    // Smoothly decay dynamic explosion PointLight flash
    if (this.explosionLightDecay > 0) {
      this.explosionLightDecay = Math.max(0, this.explosionLightDecay - dt);
      this.explosionLight.intensity *= Math.exp(-8.5 * dt);
      if (this.explosionLightDecay <= 0) this.explosionLight.intensity = 0;
    }

    // Dynamic hero aura light for heat vision, freeze breath, or overcharge
    if (this.isFiringLaser) {
      this.heroGlowLight.position.set(this.heroPos.x, this.heroPos.y + 1.6, this.heroPos.z);
      this.heroGlowLight.color.setHex(this.overchargeTimer > 0 ? 0x62f2ff : 0xff5a26);
      this.heroGlowLight.intensity = 7.5 + Math.sin(this.elapsedTime * 50) * 1.4;
    } else if (this.isFreezing) {
      this.heroGlowLight.position.set(this.heroPos.x, this.heroPos.y + 1.5, this.heroPos.z);
      this.heroGlowLight.color.setHex(0x7beeff);
      this.heroGlowLight.intensity = 5.5;
    } else if (this.overchargeTimer > 0) {
      this.heroGlowLight.position.set(this.heroPos.x, this.heroPos.y + 1.2, this.heroPos.z);
      this.heroGlowLight.color.setHex(0x4cf0ff);
      this.heroGlowLight.intensity = 4.2 + Math.sin(this.elapsedTime * 8) * 1.0;
    } else {
      this.heroGlowLight.intensity = 0;
    }

    // Subtle supersonic boost lens streak
    const targetStreak = this.phase === 'playing' && this.isBoosting && this.isFlying ? 1.0 : 0.0;
    this.boostStreak = THREE.MathUtils.damp(this.boostStreak, targetStreak, 6.5, dt);
    if (this.gradePass) {
      this.gradePass.uniforms.uBoostStreak.value = this.boostStreak;
    }

    // Render frame (HDR post-processing on hardware GPUs, direct render on software WebGL / Low-Medium)
    if (this.composer && this.shouldUsePostFx()) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    // Throttled HUD updates (~10 Hz to minimize React reconciliation overhead)
    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.1) {
      this.hudEmitAccum = 0;
      this.emitHudSnapshot();
    }

    this.scheduleNextFrame();
  }

  private updateHeroPhysics(dt: number): void {
    // Energy & slow health regen when not recently hit
    if (!this.isFiringLaser && !this.isFreezing) {
      this.energy = Math.min(this.maxEnergy, this.energy + dt * 26);
    }
    if (this.elapsedTime - this.lastDamageTakenTime > 4.2 && this.health > 0) {
      this.health = Math.min(this.maxHealth, this.health + dt * 8.5);
    }

    // Directional input relative to camera yaw
    const fwdX = -Math.sin(this.camYaw);
    const fwdZ = -Math.cos(this.camYaw);
    const rightX = Math.cos(this.camYaw);
    const rightZ = -Math.sin(this.camYaw);

    let inX = 0;
    let inZ = 0;
    let steerInput = 0;
    const moveFwd = this.keys.has('KeyW') || this.keys.has('ArrowUp');
    const moveBack = this.keys.has('KeyS') || this.keys.has('ArrowDown');
    const moveRight = this.keys.has('KeyD') || this.keys.has('ArrowRight');
    const moveLeft = this.keys.has('KeyA') || this.keys.has('ArrowLeft');

    if (moveFwd) {
      inX += fwdX;
      inZ += fwdZ;
    }
    if (moveBack) {
      inX -= fwdX;
      inZ -= fwdZ;
    }
    if (moveRight) {
      inX += rightX;
      inZ += rightZ;
      steerInput += 1;
    }
    if (moveLeft) {
      inX -= rightX;
      inZ -= rightZ;
      steerInput -= 1;
    }

    if (Math.abs(this.virtualMoveX) > 0.05 || Math.abs(this.virtualMoveY) > 0.05) {
      inX += rightX * this.virtualMoveX - fwdX * this.virtualMoveY;
      inZ += rightZ * this.virtualMoveX - fwdZ * this.virtualMoveY;
      steerInput += this.virtualMoveX;
    }

    // Gentle auto-banking turn when flying forward without pointer lock so A/D feel natural
    if (this.settings.autoTurn && this.isFlying && !this.pointerLocked && !this.isDragging && !this.isRightDragging && steerInput !== 0) {
      this.camYaw -= steerInput * dt * (moveFwd || this.virtualMoveY < -0.25 ? 1.35 : 1.05);
    }

    const moveLen = Math.hypot(inX, inZ);
    if (moveLen > 0.01) {
      inX /= moveLen;
      inZ /= moveLen;
    }

    const boostHeld = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.virtualBoost;
    const ascendHeld = this.keys.has('Space') || this.virtualAscend;
    const descendHeld = this.keys.has('KeyC') || this.keys.has('ControlLeft') || this.virtualDescend;

    // Holding space while airborne automatically engages flight for super fluid feel
    if (ascendHeld && !this.onGround && !this.isFlying && this.heroVel.y < 10) {
      this.isFlying = true;
    }

    this.isBoosting = this.isFlying && boostHeld && moveLen > 0.05;
    if (this.isBoosting && !this.boostStatePrev && this.sonicBoomCooldown <= 0) {
      this.sonicBoomCooldown = 0.65;
      this.audio.playSonicBoom();
      this.camShake = Math.max(this.camShake, 0.25);
    }
    this.boostStatePrev = this.isBoosting;

    const maxSpeed = this.isFlying ? (this.isBoosting ? 76 : 36) : boostHeld ? 21 : 12.5;
    const targetVx = inX * maxSpeed;
    const targetVz = inZ * maxSpeed;
    const accel = this.isFlying ? (this.isBoosting ? 6.0 : 7.8) : this.onGround ? 12 : 4.5;

    this.heroVel.x = THREE.MathUtils.damp(this.heroVel.x, targetVx, accel, dt);
    this.heroVel.z = THREE.MathUtils.damp(this.heroVel.z, targetVz, accel, dt);

    if (this.isFlying) {
      let targetVy = 0;
      if (this.takeoffTimer > 0) {
        this.takeoffTimer -= dt;
        targetVy = 18;
      }
      if (ascendHeld) targetVy = this.isBoosting ? 42 : 28;
      if (descendHeld) targetVy = this.isBoosting ? -42 : -28;
      // Smooth pitch-based vertical steering while flying forward & boosting
      if (!ascendHeld && !descendHeld && moveFwd && this.takeoffTimer <= 0 && Math.abs(this.camPitch - 0.16) > 0.08) {
        const pitchDelta = -(this.camPitch - 0.16);
        targetVy = Math.sin(pitchDelta) * (this.isBoosting ? 58 : 26);
      }
      this.heroVel.y = THREE.MathUtils.damp(this.heroVel.y, targetVy, 6.8, dt);
      this.onGround = false;
    } else {
      this.heroVel.y -= 34 * dt;
    }

    // Apply movement
    this.heroPos.addScaledVector(this.heroVel, dt);

    // Clamp world play boundary smoothly
    const playDist = Math.hypot(this.heroPos.x, this.heroPos.z);
    if (playDist > WORLD_CONFIG.WORLD_PLAY_RADIUS) {
      const pull = WORLD_CONFIG.WORLD_PLAY_RADIUS / playDist;
      this.heroPos.x *= pull;
      this.heroPos.z *= pull;
    }
    if (this.heroPos.y > WORLD_CONFIG.MAX_ALTITUDE) {
      this.heroPos.y = WORLD_CONFIG.MAX_ALTITUDE;
      this.heroVel.y = Math.min(0, this.heroVel.y);
    }

    // Ground & ocean surface physics
    const groundY = getGroundHeight(this.heroPos.x, this.heroPos.z);
    const waveY = getOceanWaveHeight(this.heroPos.x, this.heroPos.z, this.elapsedTime);
    const overOcean = groundY < WORLD_CONFIG.SEA_LEVEL + 0.05;
    const floorY = overOcean ? waveY - 1.2 : groundY;

    if (this.heroPos.y <= floorY) {
      if (!overOcean) {
        if (this.heroVel.y < -28) {
          // Heavy superhero landing crater ring!
          this.spawnShockRing(this.heroPos.x, groundY + 0.12, this.heroPos.z, 12, 0xffe4b8, 0.45);
          this.audio.playExplosion(0.45);
          this.camShake = Math.max(this.camShake, 0.42);
        }
        this.heroPos.y = groundY;
        this.heroVel.y = 0;
        this.onGround = true;
        if (this.isFlying && descendHeld) {
          this.isFlying = false;
        }
      } else {
        // Ocean buoyancy + drag + splash burst
        this.heroPos.y = waveY - 1.1;
        this.heroVel.y = Math.max(this.heroVel.y * 0.4, 2.2);
        this.heroVel.x *= Math.exp(-1.5 * dt);
        this.heroVel.z *= Math.exp(-1.5 * dt);
        if (!this.heroInWater) {
          this.heroInWater = true;
          this.ocean.setImpactRipple(this.heroPos.x, this.heroPos.z, this.elapsedTime, 1.35);
          this.spawnWaterSplash(this.heroPos.x, waveY, this.heroPos.z, 16, 1.4);
        }
      }
    } else if (overOcean && this.heroPos.y < waveY + 4.0) {
      // Skimming over ocean waves generates spray trail!
      this.heroWetSplashCooldown -= dt;
      const horizSpd = Math.hypot(this.heroVel.x, this.heroVel.z);
      if (this.heroWetSplashCooldown <= 0 && horizSpd > 8) {
        this.heroWetSplashCooldown = 0.08;
        this.spawnParticle(
          this.heroPos.x + (Math.random() - 0.5) * 1.4,
          waveY + 0.35,
          this.heroPos.z + (Math.random() - 0.5) * 1.4,
          (Math.random() - 0.5) * 4,
          3.5 + Math.random() * 4.5,
          (Math.random() - 0.5) * 4,
          'water',
          0.6,
          1.6,
          0.55,
        );
      }
      this.heroInWater = false;
    } else {
      this.onGround = false;
      this.heroInWater = false;
    }

    // Hero collision vs intact building tiers (smash straight through when boosting!)
    const heroR = 1.05;
    for (const b of this.city.buildings) {
      if (b.collapsed) continue;
      for (let ti = 0; ti < b.tiers.length; ti++) {
        const tier = b.tiers[ti];
        if (tier.destroyed) continue;
        const minY = WORLD_CONFIG.SIDEWALK_Y + tier.currentY;
        const maxY = minY + tier.height;
        if (this.heroPos.y + 1.8 < minY || this.heroPos.y > maxY) continue;

        const halfW = tier.width * 0.5 + heroR;
        const halfD = tier.depth * 0.5 + heroR;
        const dx = this.heroPos.x - b.x;
        const dz = this.heroPos.z - b.z;
        if (Math.abs(dx) < halfW && Math.abs(dz) < halfD) {
          const speed = this.heroVel.length();
          if (this.isBoosting && speed > 36) {
            // Supersonic smash straight through the building facade!
            this.damageBuildingTier(b, ti, 120, this.heroPos);
            this.camShake = Math.max(this.camShake, 0.55);
          } else {
            // Smooth push-out
            const penX = halfW - Math.abs(dx);
            const penZ = halfD - Math.abs(dz);
            if (penX < penZ) {
              this.heroPos.x = b.x + (dx >= 0 ? halfW : -halfW);
              this.heroVel.x = 0;
            } else {
              this.heroPos.z = b.z + (dz >= 0 ? halfD : -halfD);
              this.heroVel.z = 0;
            }
          }
        }
      }
    }

    // Ramming vehicles while boosting sends them flying!
    const horizSpeed = Math.hypot(this.heroVel.x, this.heroVel.z);
    if (horizSpeed > 24 && this.heroPos.y < WORLD_CONFIG.GROUND_Y + 4.5) {
      for (const v of this.vehicles) {
        if (v.destroyed || v.grabbed) continue;
        if (v.pos.distanceTo(this.heroPos) < 4.0) {
          v.inAir = true;
          v.vel.set(this.heroVel.x * 1.35, 16, this.heroVel.z * 1.35);
          v.angVel.set((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9);
          this.damageVehicle(v, this.isBoosting ? 55 : 22);
          this.camShake = Math.max(this.camShake, 0.25);
        }
      }
    }

    // Carry grabbed vehicle floating right in front of hero
    if (this.grabbedVehicle) {
      this.camera.getWorldDirection(_v1);
      _v2.copy(this.heroPos).addScaledVector(_v1, 7.5);
      _v2.y += 2.2;
      this.grabbedVehicle.pos.lerp(_v2, Math.min(1, dt * 12));
      this.grabbedVehicle.rig.root.position.copy(this.grabbedVehicle.pos);
      this.grabbedVehicle.rig.root.rotation.y += dt * 1.8;
      this.grabbedVehicle.rig.root.rotation.x = Math.sin(this.elapsedTime * 3) * 0.14;
    }
    this.canGrabVehicle = !this.grabbedVehicle && this.findNearestGrabbableVehicle(16) !== null;

    // Facing & heroic posture animation
    if (this.isFiringLaser || this.isFreezing) {
      // Face camera aim direction when firing heat vision or freeze breath
      const targetYaw = this.camYaw + Math.PI;
      this.heroYaw = lerpAngle(this.heroYaw, targetYaw, 1 - Math.exp(-14 * dt));
    } else if (moveLen > 0.08) {
      const targetYaw = Math.atan2(inX, inZ);
      this.heroYaw = lerpAngle(this.heroYaw, targetYaw, 1 - Math.exp(-11 * dt));
    }

    this.hero.root.position.copy(this.heroPos);
    this.hero.root.rotation.y = this.heroYaw;

    // Dynamic body tilt, climb/dive pitch & banking roll
    const speedRatio = Math.min(1, horizSpeed / 58);
    const climbPitch = this.isFlying && horizSpeed > 6 ? THREE.MathUtils.clamp(-this.heroVel.y / Math.max(18, horizSpeed), -0.75, 0.75) : 0;
    const bodyTiltTarget = this.isFlying
      ? this.isBoosting
        ? 1.44 + climbPitch * 0.65
        : this.isFiringLaser
          ? 0.08
          : speedRatio > 0.12
            ? 0.25 + speedRatio * 1.12 + climbPitch * 0.55
            : 0.06 // proud upright hover when idle
      : 0;
    this.hero.body.rotation.x = THREE.MathUtils.damp(this.hero.body.rotation.x, bodyTiltTarget, 9, dt);

    const bankTarget = this.isFlying ? steerInput * (this.isBoosting ? 0.42 : 0.26) : 0;
    this.heroBank = THREE.MathUtils.damp(this.heroBank, bankTarget, 8, dt);
    this.hero.body.rotation.z = this.heroBank;

    if (this.isFlying) {
      const hoverBob = Math.sin(this.elapsedTime * 3.4) * 0.18 * (1 - speedRatio);
      this.hero.body.position.y = 1.0 + hoverBob;
      const forwardArms = this.isBoosting
        ? -Math.PI * 0.96
        : speedRatio > 0.22 && !this.isFiringLaser
          ? -0.25 - speedRatio * 2.5
          : -0.08;
      this.hero.leftArm.rotation.x = THREE.MathUtils.damp(
        this.hero.leftArm.rotation.x,
        this.grabbedVehicle ? -2.2 : forwardArms,
        10,
        dt,
      );
      this.hero.rightArm.rotation.x = THREE.MathUtils.damp(
        this.hero.rightArm.rotation.x,
        this.grabbedVehicle ? -2.2 : this.isBoosting ? -Math.PI * 0.85 : forwardArms * 0.88,
        10,
        dt,
      );
      this.hero.leftLeg.rotation.x = THREE.MathUtils.damp(this.hero.leftLeg.rotation.x, speedRatio > 0.25 ? 0.06 : 0.14, 10, dt);
      this.hero.rightLeg.rotation.x = THREE.MathUtils.damp(this.hero.rightLeg.rotation.x, speedRatio > 0.25 ? -0.02 : -0.24, 10, dt);
      this.hero.head.rotation.x = THREE.MathUtils.damp(this.hero.head.rotation.x, -bodyTiltTarget * 0.72, 10, dt);
    } else {
      this.hero.body.position.y = 1.0;
      this.hero.head.rotation.x = THREE.MathUtils.damp(this.hero.head.rotation.x, 0, 10, dt);
      if (horizSpeed > 1.0) {
        this.walkPhase += dt * horizSpeed * 1.1;
        const swing = Math.sin(this.walkPhase) * 0.65;
        this.hero.leftLeg.rotation.x = swing;
        this.hero.rightLeg.rotation.x = -swing;
        this.hero.leftArm.rotation.x = -swing * 0.8;
        this.hero.rightArm.rotation.x = swing * 0.8;
      } else {
        this.hero.leftLeg.rotation.x = THREE.MathUtils.damp(this.hero.leftLeg.rotation.x, 0, 10, dt);
        this.hero.rightLeg.rotation.x = THREE.MathUtils.damp(this.hero.rightLeg.rotation.x, 0, 10, dt);
        this.hero.leftArm.rotation.x = THREE.MathUtils.damp(this.hero.leftArm.rotation.x, 0, 10, dt);
        this.hero.rightArm.rotation.x = THREE.MathUtils.damp(this.hero.rightArm.rotation.x, 0, 10, dt);
      }
    }

    // Sonic boom ring fade during supersonic boost
    const auraMat = this.hero.auraRing.material as THREE.MeshBasicMaterial;
    const targetAura = this.isBoosting ? 0.42 + Math.sin(this.elapsedTime * 28) * 0.14 : 0;
    auraMat.opacity = THREE.MathUtils.damp(auraMat.opacity, targetAura, 12, dt);
    this.hero.auraRing.scale.setScalar(this.isBoosting ? 1.1 + Math.sin(this.elapsedTime * 18) * 0.15 : 0.7);

    // Contact shadow projected neatly onto ground/water beneath hero
    const heightAboveFloor = Math.max(0, this.heroPos.y - (overOcean ? waveY : groundY));
    this.hero.contactShadow.position.y = -heightAboveFloor + 0.06;
    const shScale = Math.max(0.45, 1.35 - heightAboveFloor * 0.025);
    this.hero.contactShadow.scale.setScalar(shScale);
    (this.hero.contactShadow.material as THREE.MeshBasicMaterial).opacity = Math.max(0.0, 0.52 - heightAboveFloor * 0.014);

    // Update cloth cape physics (keep cape trailing smoothly parallel to torso when horizontal!)
    this.animateHeroCape(dt, this.heroVel.length(), this.isFlying);
  }

  private animateHeroCape(dt: number, speed: number, flying: boolean): void {
    const pos = this.hero.capeGeo.attributes.position as THREE.BufferAttribute;
    const { capeCols, capeRows, capeBaseY } = this.hero;
    const flutterAmp = 0.05 + Math.min(0.28, speed * 0.0055);
    const flutterFreq = 5.0 + Math.min(20, speed * 0.25);

    // When torso is tilted horizontally, body local -Y already points straight backward!
    // Only pull cape slightly along -Z when standing/hovering upright.
    const torsoTilt = this.hero.body.rotation.x;
    const uprightFactor = Math.max(0, 1 - torsoTilt / 1.25);
    const rearFlare = (flying ? 0.12 : 0.08) + uprightFactor * Math.min(0.55, speed * 0.02);

    for (let r = 0; r < capeRows; r++) {
      const rowT = r / (capeRows - 1);
      for (let c = 0; c < capeCols; c++) {
        const idx = r * capeCols + c;
        const baseY = capeBaseY[idx];
        const colNorm = (c / (capeCols - 1)) * 2 - 1;
        const wave =
          Math.sin(this.elapsedTime * flutterFreq - r * 0.85 + colNorm * 0.7) * flutterAmp * rowT * rowT;
        const zPull = -rowT * rearFlare + wave;
        pos.setY(idx, baseY);
        pos.setZ(idx, zPull);
      }
    }
    pos.needsUpdate = true;
    this.capeFrameCount++;
    if ((!this.isSoftwareGl && (this.capeFrameCount & 1) === 0) || dt > 0.04) {
      this.hero.capeGeo.computeVertexNormals();
    }
  }

  private updateCamera(dt: number): void {
    const speed = this.heroVel.length();
    const aspect = this.camera.aspect || 1.6;
    const portraitFovBonus = aspect < 1.1 ? Math.min(20, (1.1 - aspect) * 32) : 0;
    const baseFov = THREE.MathUtils.clamp(this.settings.fov + portraitFovBonus, 50, 96);
    const targetFov = this.isBoosting ? baseFov + 14 : this.isFlying ? baseFov + 4 + Math.min(6, speed * 0.08) : baseFov - 1;
    const nextFov = THREE.MathUtils.damp(this.camera.fov, targetFov, 7, dt);
    if (Math.abs(nextFov - this.camera.fov) > 0.025) {
      this.camera.fov = nextFov;
      this.camera.updateProjectionMatrix();
    }

    const portraitDistBonus = aspect < 0.9 ? 2.4 : 0;
    const dist = (this.isBoosting ? 12.2 : this.isFlying ? 10.2 : 8.8) + portraitDistBonus;
    const heightOff = this.isBoosting ? 2.6 : 3.2;

    const desiredX = this.heroPos.x + Math.sin(this.camYaw) * Math.cos(this.camPitch) * dist;
    const desiredZ = this.heroPos.z + Math.cos(this.camYaw) * Math.cos(this.camPitch) * dist;
    let desiredY = this.heroPos.y + heightOff + Math.sin(this.camPitch) * dist * 0.65;

    const floorAtCam = Math.max(getGroundHeight(desiredX, desiredZ), getOceanWaveHeight(desiredX, desiredZ, this.elapsedTime));
    desiredY = Math.max(floorAtCam + 1.35, desiredY);

    _v1.set(desiredX, desiredY, desiredZ);
    this.camPosCurrent.lerp(_v1, 1 - Math.exp(-12 * dt));

    // Apply micro camera shake on explosions & collapses (if enabled in Game Settings)
    if (this.camShake > 0.005) {
      if (this.settings.cameraShake) {
        this.camPosCurrent.x += (Math.random() - 0.5) * this.camShake * 1.4;
        this.camPosCurrent.y += (Math.random() - 0.5) * this.camShake * 1.2;
      }
      this.camShake = Math.max(0, this.camShake - dt * 2.1);
    }

    _v2.set(this.heroPos.x, this.heroPos.y + 2.05, this.heroPos.z);
    // Offset aim look slightly ahead during laser firing so crosshair hits cleanly
    this.camLookCurrent.lerp(_v2, 1 - Math.exp(-16 * dt));

    this.camera.position.copy(this.camPosCurrent);
    this.camera.lookAt(this.camLookCurrent);
  }

  private updateHeatVision(dt: number): void {
    const firing = (this.mouseLeft || this.virtualLaser) && !this.grabbedVehicle && this.energy > 1.5;
    this.isFiringLaser = firing;
    this.laserHitting = false;

    const leftEyeMat = this.hero.leftEye.material as THREE.MeshBasicMaterial;
    const rightEyeMat = this.hero.rightEye.material as THREE.MeshBasicMaterial;

    if (!firing) {
      this.laserGroup.visible = false;
      this.laserLight.intensity = 0;
      leftEyeMat.color.setHex(0x1a2230);
      rightEyeMat.color.setHex(0x1a2230);
      return;
    }

    const overcharged = this.overchargeTimer > 0;
    if (overcharged) {
      this.overchargeTimer = Math.max(0, this.overchargeTimer - dt);
    } else {
      this.energy = Math.max(0, this.energy - dt * 16);
    }
    leftEyeMat.color.setHex(overcharged ? 0x7ef9ff : 0xffe194);
    rightEyeMat.color.setHex(overcharged ? 0x7ef9ff : 0xffe194);
    this.laserGroup.visible = true;

    // Eye world positions
    this.hero.leftEye.getWorldPosition(_vEyeL);
    this.hero.rightEye.getWorldPosition(_vEyeR);

    // Raycast from screen center reticle (zero allocations, cached tier meshes)
    this.raycaster.setFromCamera(_ndcCenter, this.camera);
    const maxLen = 195;
    let bestDist = maxLen;
    _v3.copy(this.raycaster.ray.origin).addScaledVector(this.raycaster.ray.direction, maxLen);

    let hitBuilding: DestructibleBuilding | null = null;
    let hitTierIdx = -1;
    let hitVehicle: VehicleEntity | null = null;
    let hitHeli: HeliEntity | null = null;
    let hitJet: JetEntity | null = null;
    let hitBoss = false;
    let hitFerris = false;
    let hitBoatIdx = -1;
    let hitWater = false;

    if (this.tierMeshesDirty) {
      this.activeTierMeshes.length = 0;
      for (const b of this.city.buildings) {
        if (b.collapsed) continue;
        for (const t of b.tiers) {
          if (!t.destroyed) this.activeTierMeshes.push(t.mesh);
        }
      }
      this.tierMeshesDirty = false;
    }
    const bHits = this.raycaster.intersectObjects(this.activeTierMeshes, false);
    if (bHits.length > 0 && bHits[0].distance < bestDist) {
      bestDist = bHits[0].distance;
      _v3.copy(bHits[0].point);
      hitBuilding = this.city.buildings[bHits[0].object.userData.buildingId];
      hitTierIdx = bHits[0].object.userData.tierIndex;
    }

    // Check ray vs vehicles (bounding sphere test for ultra speed)
    for (const v of this.vehicles) {
      if (v.destroyed) continue;
      _v1.copy(v.pos);
      _v1.y += 1.2;
      const distSq = this.raycaster.ray.distanceSqToPoint(_v1);
      if (distSq < 9.5) {
        const d = this.raycaster.ray.origin.distanceTo(_v1);
        if (d < bestDist && d > 2.5) {
          bestDist = d;
          _v3.copy(_v1);
          hitVehicle = v;
          hitBuilding = null;
        }
      }
    }

    // Check ray vs police helicopters
    for (const h of this.helis) {
      if (h.destroyed) continue;
      const distSq = this.raycaster.ray.distanceSqToPoint(h.pos);
      if (distSq < 18.0) {
        const d = this.raycaster.ray.origin.distanceTo(h.pos);
        if (d < bestDist) {
          bestDist = d;
          _v3.copy(h.pos);
          hitHeli = h;
          hitVehicle = null;
          hitBuilding = null;
        }
      }
    }

    // Check ray vs boats
    for (let i = 0; i < this.city.boats.length; i++) {
      const boat = this.city.boats[i];
      if (boat.destroyed) continue;
      const distSq = this.raycaster.ray.distanceSqToPoint(boat.mesh.position);
      if (distSq < 22) {
        const d = this.raycaster.ray.origin.distanceTo(boat.mesh.position);
        if (d < bestDist) {
          bestDist = d;
          _v3.copy(boat.mesh.position);
          hitBoatIdx = i;
          hitHeli = null;
          hitVehicle = null;
          hitBuilding = null;
          hitJet = null;
          hitFerris = false;
        }
      }
    }

    // Check ray vs military fighter jets
    for (const j of this.jets) {
      if (j.destroyed) continue;
      const distSq = this.raycaster.ray.distanceSqToPoint(j.pos);
      if (distSq < 36) {
        const d = this.raycaster.ray.origin.distanceTo(j.pos);
        if (d < bestDist) {
          bestDist = d;
          _v3.copy(j.pos);
          hitJet = j;
          hitBoss = false;
          hitBoatIdx = -1;
          hitHeli = null;
          hitVehicle = null;
          hitBuilding = null;
          hitFerris = false;
        }
      }
    }

    // Check ray vs Goliath command gunship boss
    if (this.boss && !this.boss.destroyed) {
      const distSq = this.raycaster.ray.distanceSqToPoint(this.boss.pos);
      if (distSq < 88) {
        const d = this.raycaster.ray.origin.distanceTo(this.boss.pos);
        if (d < bestDist) {
          bestDist = d;
          _v3.copy(this.boss.pos);
          hitBoss = true;
          hitJet = null;
          hitBoatIdx = -1;
          hitHeli = null;
          hitVehicle = null;
          hitBuilding = null;
          hitFerris = false;
        }
      }
    }

    // Check ray vs pier Ferris wheel
    const fw = this.city.ferrisWheel;
    if (!fw.destroyed) {
      _v1.set(fw.x, fw.y, fw.z);
      const distSq = this.raycaster.ray.distanceSqToPoint(_v1);
      if (distSq < (fw.radius + 1.2) * (fw.radius + 1.2)) {
        const d = this.raycaster.ray.origin.distanceTo(_v1);
        if (d < bestDist) {
          bestDist = d;
          _v3.copy(_v1);
          hitFerris = true;
          hitBoss = false;
          hitJet = null;
          hitBoatIdx = -1;
          hitHeli = null;
          hitVehicle = null;
          hitBuilding = null;
        }
      }
    }

    // Check ray vs ground/ocean plane if nothing closer was hit
    if (this.raycaster.ray.direction.y < -0.02) {
      const planeY = WORLD_CONFIG.GROUND_Y;
      const tG = (planeY - this.raycaster.ray.origin.y) / this.raycaster.ray.direction.y;
      if (tG > 0 && tG < bestDist) {
        _v1.copy(this.raycaster.ray.origin).addScaledVector(this.raycaster.ray.direction, tG);
        if (getGroundHeight(_v1.x, _v1.z) > WORLD_CONFIG.SEA_LEVEL + 0.08) {
          bestDist = tG;
          _v3.copy(_v1);
        } else {
          const tW = (0.1 - this.raycaster.ray.origin.y) / this.raycaster.ray.direction.y;
          if (tW > 0 && tW < bestDist) {
            bestDist = tW;
            _v3.copy(this.raycaster.ray.origin).addScaledVector(this.raycaster.ray.direction, tW);
            hitWater = true;
          }
        }
      }
    }

    // Orient triple-layer volumetric eye beams toward exact target point
    const beamMult = this.overchargeTimer > 0 ? 1.95 : 1.0;
    const dmgMult = this.overchargeTimer > 0 ? 1.8 : 1.0;
    const orientBeam = (
      halo: THREE.Mesh,
      outer: THREE.Mesh,
      core: THREE.Mesh,
      origin: THREE.Vector3,
      target: THREE.Vector3,
    ) => {
      const len = Math.max(0.2, origin.distanceTo(target));
      const pulse = (1 + Math.sin(this.elapsedTime * 55) * 0.22) * beamMult;
      halo.position.copy(origin);
      halo.lookAt(target);
      halo.scale.set(0.42 * pulse, 0.42 * pulse, len);
      outer.position.copy(origin);
      outer.lookAt(target);
      outer.scale.set(0.16 * pulse, 0.16 * pulse, len);
      core.position.copy(origin);
      core.lookAt(target);
      core.scale.set(0.065 * pulse, 0.065 * pulse, len);
    };
    orientBeam(this.beamLeftHalo, this.beamLeftOuter, this.beamLeftCore, _vEyeL, _v3);
    orientBeam(this.beamRightHalo, this.beamRightOuter, this.beamRightCore, _vEyeR, _v3);

    this.impactGlow.position.copy(_v3);
    const hitSomething = bestDist < maxLen - 1;
    this.impactGlow.visible = hitSomething;
    this.laserHitting = hitSomething;
    if (hitSomething) {
      this.impactGlow.scale.setScalar((3.8 + Math.sin(this.elapsedTime * 60) * 1.1) * (this.overchargeTimer > 0 ? 1.6 : 1.0));
      this.laserLight.position.copy(_v3);
      this.laserLight.color.setHex(this.overchargeTimer > 0 ? 0x62f2ff : 0xff5124);
      this.laserLight.intensity = 16 + Math.sin(this.elapsedTime * 58) * 3.5;
    } else {
      this.laserLight.intensity = 0;
    }

    // Apply continuous damage + impact VFX
    this.laserImpactTimer -= dt;
    if (hitBuilding && hitTierIdx >= 0) {
      this.damageBuildingTier(hitBuilding, hitTierIdx, 108 * dmgMult * dt, _v3);
      if (this.laserImpactTimer <= 0) {
        this.laserImpactTimer = 0.05;
        this.spawnParticle(_v3.x, _v3.y, _v3.z, (Math.random() - 0.5) * 12, 4 + Math.random() * 8, (Math.random() - 0.5) * 12, 'spark', 0.65, 0.1, 0.32);
        this.spawnParticle(_v3.x, _v3.y, _v3.z, (Math.random() - 0.5) * 3, 2 + Math.random() * 3, (Math.random() - 0.5) * 3, 'darkSmoke', 1.4, 3.8, 0.55);
      }
    } else if (hitVehicle) {
      this.damageVehicle(hitVehicle, 95 * dmgMult * dt);
      if (this.laserImpactTimer <= 0) {
        this.laserImpactTimer = 0.05;
        this.spawnParticle(_v3.x, _v3.y, _v3.z, (Math.random() - 0.5) * 12, 5 + Math.random() * 9, (Math.random() - 0.5) * 12, 'fire', 1.4, 3.4, 0.35);
      }
    } else if (hitHeli) {
      this.damageHelicopter(hitHeli, 88 * dmgMult * dt);
      if (this.laserImpactTimer <= 0) {
        this.laserImpactTimer = 0.05;
        this.spawnParticle(_v3.x, _v3.y, _v3.z, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 14, 'spark', 0.8, 0.1, 0.35);
      }
    } else if (hitJet) {
      this.damageJet(hitJet, 105 * dmgMult * dt);
      if (this.laserImpactTimer <= 0) {
        this.laserImpactTimer = 0.05;
        this.spawnParticle(_v3.x, _v3.y, _v3.z, (Math.random() - 0.5) * 18, (Math.random() - 0.5) * 12, (Math.random() - 0.5) * 18, 'spark', 0.9, 0.1, 0.35);
      }
    } else if (hitBoss && this.boss) {
      this.damageBoss(82 * dmgMult * dt);
      if (this.laserImpactTimer <= 0) {
        this.laserImpactTimer = 0.05;
        this.spawnParticle(_v3.x, _v3.y, _v3.z, (Math.random() - 0.5) * 18, (Math.random() - 0.5) * 12, (Math.random() - 0.5) * 18, 'fire', 1.6, 3.6, 0.36);
      }
    } else if (hitFerris) {
      this.damageFerrisWheel(92 * dmgMult * dt);
      if (this.laserImpactTimer <= 0) {
        this.laserImpactTimer = 0.06;
        this.spawnParticle(_v3.x + (Math.random() - 0.5) * 6, _v3.y + (Math.random() - 0.5) * 6, _v3.z, (Math.random() - 0.5) * 14, 6 + Math.random() * 8, (Math.random() - 0.5) * 14, 'spark', 0.85, 0.1, 0.35);
      }
    } else if (hitBoatIdx >= 0) {
      const boat = this.city.boats[hitBoatIdx];
      boat.hp -= 80 * dmgMult * dt;
      if (boat.hp <= 0 && !boat.destroyed) {
        boat.destroyed = true;
        boat.mesh.visible = false;
        this.bumpCombo();
        this.spawnExplosion(_v3.x, _v3.y + 1, _v3.z, 1.3);
        this.ocean.setImpactRipple(_v3.x, _v3.z, this.elapsedTime, 1.6);
        this.addCrimeHeat(25, 220);
      }
    } else if (hitWater && this.laserImpactTimer <= 0) {
      this.laserImpactTimer = 0.06;
      // Boiling ocean steam + mist!
      this.spawnParticle(_v3.x, 0.4, _v3.z, (Math.random() - 0.5) * 3, 5 + Math.random() * 6, (Math.random() - 0.5) * 3, 'lightSmoke', 1.8, 4.8, 0.65);
    } else if (hitSomething && this.laserImpactTimer <= 0) {
      this.laserImpactTimer = 0.06;
      this.spawnParticle(_v3.x, _v3.y + 0.3, _v3.z, (Math.random() - 0.5) * 9, 4 + Math.random() * 6, (Math.random() - 0.5) * 9, 'spark', 0.55, 0.1, 0.28);
      // Scare nearby pedestrians
      for (const p of this.peds) {
        if (Math.hypot(p.pos.x - _v3.x, p.pos.z - _v3.z) < 26) {
          p.panicTimer = 6;
        }
      }
    }
  }

  private updateFreezeBreath(dt: number): void {
    const active = (this.keys.has('KeyG') || this.virtualFreeze) && !this.grabbedVehicle && this.energy > 2;
    this.isFreezing = active;
    if (!active) {
      this.freezeConeMesh.visible = false;
      return;
    }

    this.energy = Math.max(0, this.energy - dt * 11);
    this.camera.getWorldDirection(_v1);
    this.hero.head.getWorldPosition(_vEyeL);
    this.freezeConeMesh.visible = true;
    this.freezeConeMesh.position.copy(_vEyeL).addScaledVector(_v1, 0.8);
    _v2.copy(_vEyeL).addScaledVector(_v1, 16);
    this.freezeConeMesh.lookAt(_v2);

    this.freezeSfxTimer -= dt;
    if (this.freezeSfxTimer <= 0) {
      this.freezeSfxTimer = 0.11;
      this.audio.playFreezeHiss();
      this.spawnParticle(
        _vEyeL.x + _v1.x * 1.4,
        _vEyeL.y + _v1.y * 1.4,
        _vEyeL.z + _v1.z * 1.4,
        _v1.x * 26 + (Math.random() - 0.5) * 5,
        _v1.y * 26 + (Math.random() - 0.5) * 5,
        _v1.z * 26 + (Math.random() - 0.5) * 5,
        Math.random() > 0.3 ? 'ice' : 'iceSpark',
        1.1,
        5.2,
        0.55,
      );
    }

    // Apply freeze cone check against vehicles, helicopters, jets, and burning wrecks
    const coneLen = 28;
    const isInCone = (pt: THREE.Vector3, radiusPad: number): boolean => {
      _v2.subVectors(pt, _vEyeL);
      const proj = _v2.dot(_v1);
      if (proj < 0 || proj > coneLen) return false;
      const perpSq = Math.max(0, _v2.lengthSq() - proj * proj);
      const coneR = (proj / coneLen) * 5.6 + radiusPad;
      return perpSq <= coneR * coneR;
    };

    for (const v of this.vehicles) {
      if (isInCone(v.pos, 2.2)) {
        if (v.destroyed) {
          v.burnTime = 0;
        } else {
          if (v.frozenTimer <= 0) {
            this.advanceChallenge('freeze');
          }
          v.frozenTimer = 6.5;
          v.rig.bodyMat.color.setHex(0x8ce6ff);
          v.rig.bodyMat.emissive.setHex(0x134e6f);
        }
      }
    }

    for (const h of this.helis) {
      if (!h.destroyed && isInCone(h.pos, 3.8)) {
        h.frozenTimer = 5.0;
        h.hp -= 12 * dt;
      }
    }

    for (const j of this.jets) {
      if (!j.destroyed && isInCone(j.pos, 5.0)) {
        this.damageJet(j, 30 * dt);
      }
    }
  }

  private updateTraffic(dt: number): void {
    const { ROAD_COORDS, LANE_OFFSET, ROAD_Y } = WORLD_CONFIG;

    for (const v of this.vehicles) {
      if (v.grabbed) continue;

      if (v.destroyed) {
        if (v.burnTime > 0) {
          v.burnTime -= dt;
          v.smokeTimer -= dt;
          if (v.smokeTimer <= 0) {
            v.smokeTimer = 0.16;
            this.spawnParticle(
              v.pos.x + (Math.random() - 0.5),
              v.pos.y + 1.1,
              v.pos.z + (Math.random() - 0.5),
              (Math.random() - 0.5) * 1.5,
              4 + Math.random() * 3,
              (Math.random() - 0.5) * 1.5,
              Math.random() > 0.5 ? 'darkSmoke' : 'fire',
              1.6,
              4.2,
              0.9,
            );
          }
        }
        v.respawnTimer -= dt;
        if (v.respawnTimer <= 0) {
          this.respawnVehicle(v);
        }
      } else if (v.frozenTimer > 0) {
        v.frozenTimer -= dt;
        if (v.frozenTimer <= 0) {
          v.rig.bodyMat.color.setHex(v.baseColorHex);
          v.rig.bodyMat.emissive.setHex(0x000000);
        }
        v.rig.root.position.copy(v.pos);
        continue;
      }

      // Flashing police lightbars
      if (v.rig.lightRed && v.rig.lightBlue) {
        const activeSirens = this.wantedStars > 0 && !v.destroyed;
        const blink = Math.floor(this.elapsedTime * 8) % 2 === 0;
        (v.rig.lightRed.material as THREE.MeshBasicMaterial).color.setHex(
          activeSirens && blink ? 0xff2233 : 0x551118,
        );
        (v.rig.lightBlue.material as THREE.MeshBasicMaterial).color.setHex(
          activeSirens && !blink ? 0x2299ff : 0x112a55,
        );
      }

      // Airborne / physics-launched vehicle simulation
      if (v.inAir || v.destroyed) {
        v.vel.y -= 28 * dt;
        v.pos.addScaledVector(v.vel, dt);
        v.rig.root.rotation.x += v.angVel.x * dt;
        v.rig.root.rotation.y += v.angVel.y * dt;
        v.rig.root.rotation.z += v.angVel.z * dt;

        // Check thrown vehicle colliding with buildings
        if (v.thrownByPlayer && !v.destroyed) {
          for (const b of this.city.buildings) {
            if (b.collapsed) continue;
            if (
              Math.abs(v.pos.x - b.x) < b.width * 0.5 + 2.2 &&
              Math.abs(v.pos.z - b.z) < b.depth * 0.5 + 2.2 &&
              v.pos.y < WORLD_CONFIG.SIDEWALK_Y + b.totalHeight
            ) {
              const tierIdx = Math.min(
                b.tiers.length - 1,
                Math.max(0, Math.floor((v.pos.y - WORLD_CONFIG.SIDEWALK_Y) / 5.5)),
              );
              this.damageBuildingTier(b, tierIdx, 95, v.pos);
              this.damageVehicle(v, 999);
              v.thrownByPlayer = false;
              break;
            }
          }
          // Check thrown vehicle hitting helicopters
          for (const h of this.helis) {
            if (!h.destroyed && h.pos.distanceTo(v.pos) < 7.5) {
              this.damageHelicopter(h, 120);
              this.damageVehicle(v, 999);
              v.thrownByPlayer = false;
            }
          }
        }

        const gy = getGroundHeight(v.pos.x, v.pos.z);
        const wy = getOceanWaveHeight(v.pos.x, v.pos.z, this.elapsedTime);
        if (gy > WORLD_CONFIG.SEA_LEVEL + 0.05) {
          if (v.pos.y <= gy + 0.3) {
            v.pos.y = gy + 0.3;
            if (v.vel.y < -8) {
              v.vel.y = -v.vel.y * 0.32;
              v.vel.x *= 0.65;
              v.vel.z *= 0.65;
              if (v.thrownByPlayer) {
                this.damageVehicle(v, 999);
                v.thrownByPlayer = false;
              }
            } else {
              v.vel.y = 0;
              v.vel.multiplyScalar(Math.exp(-3.5 * dt));
              v.angVel.multiplyScalar(Math.exp(-4 * dt));
              if (v.vel.length() < 1.2 && !v.destroyed) {
                v.inAir = false;
                v.rig.root.rotation.set(0, v.yaw, 0);
              }
            }
          }
        } else {
          // Ocean buoyancy & splash physics!
          if (v.pos.y < wy + 0.2) {
            if (!v.sunk) {
              v.sunk = true;
              this.spawnWaterSplash(v.pos.x, wy, v.pos.z, 18, 1.5);
              this.ocean.setImpactRipple(v.pos.x, v.pos.z, this.elapsedTime, 1.2);
              if (!v.destroyed) this.damageVehicle(v, 60);
            }
            const buoyancy = 16;
            v.vel.y += buoyancy * dt;
            v.vel.multiplyScalar(Math.exp(-2.2 * dt));
            v.angVel.multiplyScalar(Math.exp(-2.5 * dt));
            // Gradually sink deep below surface after 3s
            if (v.respawnTimer < 14) {
              v.pos.y -= 1.8 * dt;
            }
          }
        }
        v.rig.root.position.copy(v.pos);
        continue;
      }

      // Police AI chase when wanted level >= 1
      if (v.isPolice && this.wantedStars > 0 && this.phase === 'playing') {
        const dx = this.heroPos.x - v.pos.x;
        const dz = this.heroPos.z - v.pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 14 && dist < 175) {
          const desiredYaw = Math.atan2(dx, dz);
          v.yaw = lerpAngle(v.yaw, desiredYaw, 1 - Math.exp(-3.5 * dt));
          const chaseSpd = 18 + this.wantedStars * 2.2;
          v.pos.x += Math.sin(v.yaw) * chaseSpd * dt;
          v.pos.z += Math.cos(v.yaw) * chaseSpd * dt;
          // Clamp police to island roads/land
          if (getGroundHeight(v.pos.x, v.pos.z) < 0.2) {
            v.pos.x -= Math.sin(v.yaw) * chaseSpd * dt;
            v.pos.z -= Math.cos(v.yaw) * chaseSpd * dt;
          }
        }
        v.pos.y = ROAD_Y;
        v.rig.root.position.copy(v.pos);
        v.rig.root.rotation.y = v.yaw;
        for (const w of v.rig.wheels) w.rotation.x += dt * 10;

        // Fire tracer bursts toward hero
        v.fireCooldown -= dt;
        if (v.fireCooldown <= 0 && dist < 92 && this.heroPos.y < 65) {
          v.fireCooldown = Math.max(0.55, 1.5 - this.wantedStars * 0.16);
          this.fireProjectile(v.pos.x, v.pos.y + 1.8, v.pos.z, false, 4.5);
        }
        continue;
      }

      // Standard lane-following Vice City road traffic
      v.turnCooldown -= dt;
      const aheadDist = 11;
      let blocked = false;
      for (const other of this.vehicles) {
        if (other === v || other.destroyed || other.inAir) continue;
        const d = other.pos.distanceTo(v.pos);
        if (d < aheadDist) {
          const toOtherX = other.pos.x - v.pos.x;
          const toOtherZ = other.pos.z - v.pos.z;
          const dot = toOtherX * Math.sin(v.yaw) + toOtherZ * Math.cos(v.yaw);
          if (dot > 1.5) {
            blocked = true;
            break;
          }
        }
      }

      const desiredSpd = blocked ? 0 : v.targetSpeed * (this.wantedStars >= 2 ? 1.3 : 1.0);
      v.speed = THREE.MathUtils.damp(v.speed, desiredSpd, 4.5, dt);

      if (v.axis === 'x') {
        v.pos.x += v.dir * v.speed * dt;
        v.pos.z = THREE.MathUtils.damp(v.pos.z, v.laneCoord, 6, dt);
        v.yaw = v.dir === 1 ? Math.PI / 2 : -Math.PI / 2;
        if (v.pos.x > 106) {
          v.dir = -1;
          const rc = ROAD_COORDS[Math.floor(Math.random() * ROAD_COORDS.length)];
          v.laneCoord = rc - LANE_OFFSET;
          v.pos.z = v.laneCoord;
        } else if (v.pos.x < -106) {
          v.dir = 1;
          const rc = ROAD_COORDS[Math.floor(Math.random() * ROAD_COORDS.length)];
          v.laneCoord = rc + LANE_OFFSET;
          v.pos.z = v.laneCoord;
        }
      } else {
        v.pos.z += v.dir * v.speed * dt;
        v.pos.x = THREE.MathUtils.damp(v.pos.x, v.laneCoord, 6, dt);
        v.yaw = v.dir === 1 ? 0 : Math.PI;
        if (v.pos.z > 106) {
          v.dir = -1;
          const rc = ROAD_COORDS[Math.floor(Math.random() * ROAD_COORDS.length)];
          v.laneCoord = rc + LANE_OFFSET;
          v.pos.x = v.laneCoord;
        } else if (v.pos.z < -106) {
          v.dir = 1;
          const rc = ROAD_COORDS[Math.floor(Math.random() * ROAD_COORDS.length)];
          v.laneCoord = rc - LANE_OFFSET;
          v.pos.x = v.laneCoord;
        }
      }

      // Chance to turn smoothly at intersections
      if (v.turnCooldown <= 0) {
        for (const rx of ROAD_COORDS) {
          const coord = v.axis === 'x' ? v.pos.x : v.pos.z;
          if (Math.abs(coord - rx) < 1.8 && Math.random() < 0.35) {
            v.axis = v.axis === 'x' ? 'z' : 'x';
            v.dir = Math.random() > 0.5 ? 1 : -1;
            v.laneCoord = v.axis === 'z' ? rx - v.dir * LANE_OFFSET : rx + v.dir * LANE_OFFSET;
            v.turnCooldown = 4.5;
            break;
          }
        }
      }

      v.pos.y = ROAD_Y;
      v.rig.root.position.copy(v.pos);
      v.rig.root.rotation.y = v.yaw;
      for (const w of v.rig.wheels) w.rotation.x += dt * v.speed * 0.72;
    }
  }

  private updatePedestrians(dt: number): void {
    const sy = WORLD_CONFIG.SIDEWALK_Y;
    for (const p of this.peds) {
      if (p.ragdollTimer > 0) {
        p.ragdollTimer -= dt;
        p.vel.y -= 28 * dt;
        p.pos.addScaledVector(p.vel, dt);
        p.rotX += dt * 7;
        p.rotZ += dt * 5;
        const gy = getGroundHeight(p.pos.x, p.pos.z);
        if (gy > 0 && p.pos.y <= gy) {
          p.pos.y = gy;
          p.vel.y = 0;
          p.vel.x *= Math.exp(-5 * dt);
          p.vel.z *= Math.exp(-5 * dt);
        } else if (gy <= 0 && p.pos.y <= 0.1) {
          p.pos.y = 0.2;
          p.vel.y = 4;
        }
        p.rig.root.position.copy(p.pos);
        p.rig.root.rotation.set(p.rotX, p.yaw, p.rotZ);
        continue;
      }

      p.rotX = THREE.MathUtils.damp(p.rotX, 0, 10, dt);
      p.rotZ = THREE.MathUtils.damp(p.rotZ, 0, 10, dt);

      let spd = 2.6;
      if (p.panicTimer > 0) {
        p.panicTimer -= dt;
        spd = 7.4;
        // Run away from hero when panicking
        const dx = p.pos.x - this.heroPos.x;
        const dz = p.pos.z - this.heroPos.z;
        if (Math.hypot(dx, dz) > 0.2) {
          p.yaw = Math.atan2(dx, dz);
        }
        p.pos.x = THREE.MathUtils.clamp(p.pos.x + Math.sin(p.yaw) * spd * dt, -108, 108);
        p.pos.z = THREE.MathUtils.clamp(p.pos.z + Math.cos(p.yaw) * spd * dt, -108, 108);
      } else {
        if (p.axis === 'x') {
          p.pos.x += p.dir * spd * dt;
          p.yaw = p.dir === 1 ? Math.PI / 2 : -Math.PI / 2;
          if (Math.abs(p.pos.x) > 102) p.dir = p.pos.x > 0 ? -1 : 1;
        } else {
          p.pos.z += p.dir * spd * dt;
          p.yaw = p.dir === 1 ? 0 : Math.PI;
          if (Math.abs(p.pos.z) > 102) p.dir = p.pos.z > 0 ? -1 : 1;
        }
      }

      p.pos.y = sy;
      if (p.pos.distanceToSquared(this.camera.position) < 9025) {
        p.walkPhase += dt * spd * 3.1;
        const swing = Math.sin(p.walkPhase) * (p.panicTimer > 0 ? 0.8 : 0.45);
        p.rig.leftLeg.rotation.x = swing;
        p.rig.rightLeg.rotation.x = -swing;
        p.rig.leftArm.rotation.x = -swing * 0.9;
        p.rig.rightArm.rotation.x = swing * 0.9;
      }
      p.rig.root.position.copy(p.pos);
      p.rig.root.rotation.set(p.rotX, p.yaw, p.rotZ);
    }
  }

  private updateWantedAndPolice(dt: number): void {
    // Cooldown & Evade logic when out of combat
    const timeSinceCrime = this.elapsedTime - this.lastCrimeTime;
    if (this.wantedStars > 0 && timeSinceCrime > 9.5) {
      this.wantedHeat = Math.max(0, this.wantedHeat - dt * 28);
      this.wantedStars = this.wantedHeat <= 2 ? 0 : Math.min(5, Math.ceil(this.wantedHeat / 95));
      if (this.wantedStars === 0) {
        this.clearPoliceUnits();
        this.setStatus('Wanted level cleared', 2.4);
      }
    }

    // Spawn SWAT armored trucks at >= 4 stars
    const swatCount = this.vehicles.filter((v) => v.kind === 'swat' && !v.destroyed).length;
    this.policeSpawnTimer -= dt;
    if (this.wantedStars >= 4 && swatCount < 2 && this.policeSpawnTimer <= 0) {
      this.policeSpawnTimer = 6;
      const rig = buildVehicleModel('swat');
      const px = this.heroPos.x > 0 ? -90 : 90;
      const pz = this.heroPos.z > 0 ? -90 : 90;
      const pos = new THREE.Vector3(px, WORLD_CONFIG.ROAD_Y, pz);
      rig.root.position.copy(pos);
      this.scene.add(rig.root);
      this.vehicles.push({
        id: 500 + Math.floor(Math.random() * 1000),
        rig,
        kind: 'swat',
        isPolice: true,
        pos,
        vel: new THREE.Vector3(),
        angVel: new THREE.Vector3(),
        yaw: 0,
        speed: 14,
        targetSpeed: 18,
        axis: 'z',
        dir: 1,
        laneCoord: px,
        turnCooldown: 2,
        hp: 110,
        maxHp: 110,
        destroyed: false,
        smokeTimer: 0,
        sunk: false,
        inAir: false,
        fireCooldown: 1.0,
        thrownByPlayer: false,
        grabbed: false,
        burnTime: 0,
        respawnTimer: 22,
        frozenTimer: 0,
        baseColorHex: 0x262d38,
      });
    }

    // Spawn helicopters at >= 3 stars (up to 3 at 5 stars!)
    const targetHelis = this.wantedStars >= 5 ? 3 : this.wantedStars >= 4 ? 2 : this.wantedStars >= 3 ? 1 : 0;
    this.heliSpawnTimer -= dt;
    if (this.helis.length < targetHelis && this.heliSpawnTimer <= 0) {
      this.heliSpawnTimer = 3.5;
      const rig = buildHelicopterModel();
      const angle = Math.random() * Math.PI * 2;
      const pos = new THREE.Vector3(
        this.heroPos.x + Math.cos(angle) * 140,
        52 + Math.random() * 16,
        this.heroPos.z + Math.sin(angle) * 140,
      );
      rig.root.position.copy(pos);
      this.scene.add(rig.root);
      this.helis.push({
        rig,
        pos,
        vel: new THREE.Vector3(),
        yaw: 0,
        orbitAngle: angle,
        orbitDir: Math.random() > 0.5 ? 1 : -1,
        hp: 85,
        destroyed: false,
        fireCooldown: 1.4,
        missileCooldown: 3.5,
        crashTimer: 0,
        frozenTimer: 0,
      });
    }

    // Update helicopter orbits, gunfire, missiles & crashing
    let nearestPoliceDist = 999;
    for (const v of this.vehicles) {
      if (v.isPolice && !v.destroyed) {
        nearestPoliceDist = Math.min(nearestPoliceDist, v.pos.distanceTo(this.heroPos));
      }
    }

    for (let i = this.helis.length - 1; i >= 0; i--) {
      const h = this.helis[i];
      if (h.frozenTimer > 0 && !h.destroyed) {
        h.frozenTimer -= dt;
        h.pos.y -= 20 * dt;
        h.rig.root.rotation.x += dt * 1.4;
        h.rig.root.rotation.z += dt * 1.8;
        h.rig.root.position.copy(h.pos);
        const gy = Math.max(0, getGroundHeight(h.pos.x, h.pos.z));
        if (h.pos.y <= gy + 1.5) {
          this.damageHelicopter(h, 999);
        }
        continue;
      }
      h.rig.mainRotor.rotation.y += dt * (h.destroyed ? 8 : 26);
      h.rig.tailRotor.rotation.x += dt * 30;
      const blink = Math.floor(this.elapsedTime * 7) % 2 === 0;
      (h.rig.strobeRed.material as THREE.MeshBasicMaterial).color.setHex(blink ? 0xff2233 : 0x441111);
      (h.rig.strobeBlue.material as THREE.MeshBasicMaterial).color.setHex(!blink ? 0x2299ff : 0x112244);

      if (h.destroyed) {
        h.crashTimer -= dt;
        h.pos.y -= 18 * dt;
        h.rig.root.rotation.x += dt * 2.4;
        h.rig.root.rotation.z += dt * 3.1;
        h.rig.root.position.copy(h.pos);
        if (Math.random() < 0.45) {
          this.spawnParticle(h.pos.x, h.pos.y, h.pos.z, 0, 2, 0, 'darkSmoke', 1.8, 5, 0.7);
        }
        const gy = Math.max(0, getGroundHeight(h.pos.x, h.pos.z));
        if (h.pos.y <= gy + 1 || h.crashTimer <= 0) {
          this.spawnExplosion(h.pos.x, Math.max(1, h.pos.y), h.pos.z, 1.5);
          this.scene.remove(h.rig.root);
          this.helis.splice(i, 1);
        }
        continue;
      }

      nearestPoliceDist = Math.min(nearestPoliceDist, h.pos.distanceTo(this.heroPos));
      h.orbitAngle += dt * h.orbitDir * 0.42;
      const r = 46;
      const targetX = this.heroPos.x + Math.cos(h.orbitAngle) * r;
      const targetZ = this.heroPos.z + Math.sin(h.orbitAngle) * r;
      const targetY = Math.max(36, Math.min(105, this.heroPos.y + 18));

      h.pos.x = THREE.MathUtils.damp(h.pos.x, targetX, 1.8, dt);
      h.pos.y = THREE.MathUtils.damp(h.pos.y, targetY, 1.6, dt);
      h.pos.z = THREE.MathUtils.damp(h.pos.z, targetZ, 1.8, dt);
      h.rig.root.position.copy(h.pos);
      h.yaw = Math.atan2(this.heroPos.x - h.pos.x, this.heroPos.z - h.pos.z);
      h.rig.root.rotation.set(0.14, h.yaw, h.orbitDir * 0.16);

      // Fire tracer bursts
      h.fireCooldown -= dt;
      if (h.fireCooldown <= 0 && h.pos.distanceTo(this.heroPos) < 120) {
        h.fireCooldown = 0.85;
        this.fireProjectile(h.pos.x, h.pos.y - 1.2, h.pos.z, false, 6);
      }
      // Fire rockets at 4–5 stars
      h.missileCooldown -= dt;
      if (this.wantedStars >= 4 && h.missileCooldown <= 0 && h.pos.distanceTo(this.heroPos) < 135) {
        h.missileCooldown = this.wantedStars >= 5 ? 3.2 : 5.0;
        this.fireProjectile(h.pos.x, h.pos.y - 1.6, h.pos.z, true, 14);
      }
    }

    // Update continuous audio beds
    this.audio.updateContinuous(
      dt,
      this.heroVel.length() / 55,
      this.isFiringLaser,
      this.laserHitting,
      this.wantedStars,
      nearestPoliceDist,
      this.phase === 'playing',
    );
  }

  private fireProjectile(x: number, y: number, z: number, isMissile: boolean, damage: number): void {
    const dir = _v1.set(this.heroPos.x - x, this.heroPos.y + 1.1 - y, this.heroPos.z - z).normalize();
    // Slight spread so dodging feels athletic and heroic
    dir.x += (Math.random() - 0.5) * (isMissile ? 0.04 : 0.1);
    dir.y += (Math.random() - 0.5) * (isMissile ? 0.03 : 0.08);
    dir.z += (Math.random() - 0.5) * (isMissile ? 0.04 : 0.1);
    dir.normalize();

    const mesh = new THREE.Mesh(
      isMissile ? this.missileGeo : this.tracerGeo,
      isMissile ? this.matMissile : this.matTracer,
    );
    mesh.position.set(x, y, z);
    mesh.lookAt(x + dir.x, y + dir.y, z + dir.z);
    this.scene.add(mesh);

    this.projectiles.push({
      mesh,
      pos: new THREE.Vector3(x, y, z),
      vel: dir.clone().multiplyScalar(isMissile ? 44 : 74),
      life: 3.5,
      isMissile,
      damage,
    });
    if (!isMissile) this.audio.playPoliceShot();
  }

  private updateProjectiles(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.life -= dt;
      pr.pos.addScaledVector(pr.vel, dt);
      pr.mesh.position.copy(pr.pos);

      if (pr.isMissile && Math.random() < 0.7) {
        this.spawnParticle(pr.pos.x, pr.pos.y, pr.pos.z, 0, 0.5, 0, 'lightSmoke', 0.55, 1.8, 0.4);
      }

      if (pr.pos.distanceTo(this.heroPos) < (pr.isMissile ? 3.2 : 2.1) && this.phase === 'playing') {
        if (!this.settings.godMode) {
          this.health = Math.max(0, this.health - pr.damage);
          this.lastDamageTakenTime = this.elapsedTime;
        }
        this.camShake = Math.max(this.camShake, pr.isMissile ? 0.45 : 0.12);
        if (pr.isMissile) {
          this.spawnExplosion(pr.pos.x, pr.pos.y, pr.pos.z, 0.7);
        }
        this.scene.remove(pr.mesh);
        this.projectiles.splice(i, 1);

        if (this.health <= 0) {
          this.phase = 'wasted';
          this.isFiringLaser = false;
          this.mouseLeft = false;
          document.exitPointerLock?.();
          this.emitHudSnapshot();
        }
        continue;
      }

      if (pr.life <= 0 || pr.pos.y < -1) {
        this.scene.remove(pr.mesh);
        this.projectiles.splice(i, 1);
      }
    }
  }

  private updateBuildings(dt: number): void {
    for (const b of this.city.buildings) {
      if (b.collapsed) continue;
      for (const t of b.tiers) {
        if (t.destroyed) continue;
        // Gravity collapse down to stack targetY when lower floor is blown out!
        if (t.currentY > t.targetY + 0.01) {
          t.fallVel -= 32 * dt;
          t.currentY += t.fallVel * dt;
          if (t.currentY <= t.targetY) {
            t.currentY = t.targetY;
            if (t.fallVel < -6) {
              this.camShake = Math.max(this.camShake, 0.3);
              this.spawnParticle(b.x, WORLD_CONFIG.SIDEWALK_Y + t.currentY, b.z, 0, 2, 0, 'lightSmoke', 3.5, 9, 0.75);
            }
            t.fallVel = 0;
          }
          t.mesh.position.y = t.currentY + t.height * 0.5;
        }
        if (t.damageFlash > 0) {
          t.damageFlash -= dt;
          (t.mesh.material as THREE.MeshStandardMaterial).emissive.setHex(t.damageFlash > 0 ? 0xff4512 : 0x000000);
          (t.mesh.material as THREE.MeshStandardMaterial).emissiveIntensity = t.damageFlash > 0 ? 0.45 : 0;
        }
      }
      if (b.roofCap && b.roofIntact) {
        if (b.roofCurrentY > b.roofLocalOffsetY + 0.01) {
          b.roofVelY -= 32 * dt;
          b.roofCurrentY += b.roofVelY * dt;
          if (b.roofCurrentY <= b.roofLocalOffsetY) {
            b.roofCurrentY = b.roofLocalOffsetY;
            b.roofVelY = 0;
          }
          b.roofCap.position.y = b.roofCurrentY;
        }
      }
    }
  }

  private updateBoats(dt: number): void {
    for (const boat of this.city.boats) {
      if (boat.destroyed) continue;
      if (boat.radius < 1.0) {
        // Moored luxury yacht gently bobs on ocean waves beside the marina dock
        const wy = getOceanWaveHeight(boat.centerX, boat.centerZ, this.elapsedTime);
        boat.mesh.position.set(boat.centerX, wy - 0.1, boat.centerZ);
        boat.mesh.rotation.y = Math.sin(this.elapsedTime * 0.4 + boat.bobPhase) * 0.05;
        boat.mesh.rotation.x = Math.sin(this.elapsedTime * 1.7 + boat.bobPhase) * 0.04;
        boat.mesh.rotation.z = Math.cos(this.elapsedTime * 1.4 + boat.bobPhase) * 0.045;
        continue;
      }
      boat.angle += dt * boat.speed;
      const bx = boat.centerX + Math.cos(boat.angle) * boat.radius;
      const bz = boat.centerZ + Math.sin(boat.angle) * boat.radius;
      const wy = getOceanWaveHeight(bx, bz, this.elapsedTime);
      const nextX = boat.centerX + Math.cos(boat.angle + (boat.speed > 0 ? 0.06 : -0.06)) * boat.radius;
      const nextZ = boat.centerZ + Math.sin(boat.angle + (boat.speed > 0 ? 0.06 : -0.06)) * boat.radius;
      boat.mesh.position.set(bx, wy - 0.15, bz);
      boat.mesh.rotation.y = Math.atan2(nextX - bx, nextZ - bz);
      boat.mesh.rotation.x = Math.sin(this.elapsedTime * 2.1 + boat.bobPhase) * 0.06;
      boat.mesh.rotation.z = Math.cos(this.elapsedTime * 1.7 + boat.bobPhase) * 0.05;
    }
  }

  private updateEnvironment(dt: number): void {
    // Cycling intersection traffic lights
    for (const tl of this.city.trafficLights) {
      const cycle = (this.elapsedTime + tl.phaseOffset) % 10;
      tl.greenMat.color.setHex(cycle < 4.5 ? 0x22e56b : 0x0b361a);
      tl.yellowMat.color.setHex(cycle >= 4.5 && cycle < 6.0 ? 0xffd166 : 0x3b2f0b);
      tl.redMat.color.setHex(cycle >= 6.0 ? 0xff3b47 : 0x3f1014);
    }

    // Gentle drifting coastal clouds
    for (const c of this.city.clouds) {
      c.group.position.x += c.speed * dt;
      if (c.group.position.x > 290) {
        c.group.position.x = -290;
      }
    }

    // Circling coastal seagulls flapping gently
    for (const g of this.city.seagulls) {
      g.angle += g.speed * dt;
      const x = g.centerX + Math.cos(g.angle) * g.radius;
      const z = g.centerZ + Math.sin(g.angle) * g.radius;
      const y = g.baseY + Math.sin(this.elapsedTime * 1.3 + g.flapPhase) * 1.8;
      g.root.position.set(x, y, z);
      g.root.rotation.y = -g.angle;
      const flap = Math.sin(this.elapsedTime * 6.5 + g.flapPhase) * 0.48;
      g.leftWing.rotation.z = flap;
      g.rightWing.rotation.z = -flap;
    }

    // Pulsing fountain spray rings
    for (let i = 0; i < this.city.fountainRings.length; i++) {
      const ring = this.city.fountainRings[i];
      const s = 0.85 + Math.sin(this.elapsedTime * 3.8 + i) * 0.16;
      ring.scale.setScalar(s);
    }
  }

  private updateFerrisWheel(dt: number): void {
    const fw = this.city.ferrisWheel;
    if (!fw.destroyed) {
      fw.wheel.rotation.z += dt * 0.28;
    } else if (fw.root.rotation.x < 1.38) {
      fw.tiltVel += dt * 1.4;
      fw.root.rotation.x = Math.min(1.42, fw.root.rotation.x + fw.tiltVel * dt);
      fw.fallY -= dt * 3.5;
      fw.root.position.y = Math.max(-14, 2.45 + fw.fallY);
    }
  }

  private updateSkyRings(dt: number): void {
    for (const ring of this.city.skyRings) {
      if (ring.cooldown > 0) {
        ring.cooldown -= dt;
        ring.mesh.visible = ring.cooldown <= 0;
        continue;
      }
      ring.y = ring.baseY + Math.sin(this.elapsedTime * 1.8 + ring.phase) * 1.25;
      ring.mesh.position.y = ring.y;
      ring.mesh.rotation.y += dt * 0.65;

      if (this.phase === 'playing') {
        const d = Math.hypot(this.heroPos.x - ring.x, this.heroPos.y + 1.0 - ring.y, this.heroPos.z - ring.z);
        if (d < ring.radius) {
          ring.cooldown = 14;
          ring.mesh.visible = false;
          this.ringsCleared += 1;
          this.energy = this.maxEnergy;
          this.health = Math.min(this.maxHealth, this.health + 15);
          this.bumpCombo('Sky ring');
          this.score += 500 * this.combo;
          if (this.score > this.bestScore) {
            this.bestScore = this.score;
            try {
              localStorage.setItem('vice_titan_best_score', String(this.bestScore));
            } catch {
              // ignore
            }
          }
          this.audio.playRingChime();
          this.advanceChallenge('rings');
          this.spawnShockRing(ring.x, ring.y, ring.z, 18, 0xffd166, 0.52);
          if (this.combo < 2) this.setStatus('Sky ring +500', 1.8);
        }
      }
    }
  }

  public triggerWhirlwind(): void {
    if (this.phase !== 'playing' || this.whirlwindCooldown > 0 || this.energy < 25) return;
    this.audio.unlock();
    this.whirlwindCooldown = 5.0;
    this.whirlwindTimer = 2.6;
    this.energy = Math.max(0, this.energy - 25);
    this.audio.playTornado();
    this.setStatus('Super Cyclone!', 2.0);
    this.camShake = Math.max(this.camShake, 0.5);
  }

  private updateWhirlwind(dt: number): void {
    if (this.whirlwindCooldown > 0) this.whirlwindCooldown -= dt;
    if (this.whirlwindTimer <= 0) return;
    this.whirlwindTimer -= dt;
    this.whirlwindVfxTimer -= dt;
    if (this.whirlwindVfxTimer <= 0) {
      this.whirlwindVfxTimer = 0.08;
      this.spawnShockRing(this.heroPos.x, this.heroPos.y + 0.5, this.heroPos.z, 24, 0xd8f8ff, 0.35);
      for (let i = 0; i < 4; i++) {
        const a = this.elapsedTime * 11 + i * (Math.PI / 2);
        const r = 4 + Math.random() * 14;
        this.spawnParticle(
          this.heroPos.x + Math.cos(a) * r,
          this.heroPos.y + Math.random() * 10,
          this.heroPos.z + Math.sin(a) * r,
          -Math.sin(a) * 18,
          12 + Math.random() * 10,
          Math.cos(a) * 18,
          'lightSmoke',
          2.2,
          5.0,
          0.45,
        );
      }
    }

    // Swirl and lift vehicles + pedestrians + debris upward in a dramatic vortex
    const pullR = 36;
    for (const v of this.vehicles) {
      if (v.destroyed || v.grabbed) continue;
      const dx = v.pos.x - this.heroPos.x;
      const dz = v.pos.z - this.heroPos.z;
      const d = Math.hypot(dx, dz);
      if (d < pullR && d > 0.2) {
        v.inAir = true;
        v.frozenTimer = 0;
        const tx = -dz / d;
        const tz = dx / d;
        v.vel.x += (tx * 36 - dx * 0.6) * dt * 2.4;
        v.vel.z += (tz * 36 - dz * 0.6) * dt * 2.4;
        v.vel.y += 38 * dt;
        v.angVel.set(2, 5, 2);
      }
    }
    for (const p of this.peds) {
      const dx = p.pos.x - this.heroPos.x;
      const dz = p.pos.z - this.heroPos.z;
      const d = Math.hypot(dx, dz);
      if (d < pullR && d > 0.2) {
        p.ragdollTimer = 1.6;
        p.panicTimer = 8;
        p.vel.x += (-dz / d) * 28 * dt;
        p.vel.z += (dx / d) * 28 * dt;
        p.vel.y += 32 * dt;
      }
    }
    if (this.boss && !this.boss.destroyed && this.boss.pos.distanceTo(this.heroPos) < pullR + 10) {
      this.damageBoss(28 * dt);
    }
  }

  private updateEnergyOrbs(dt: number): void {
    for (const orb of this.energyOrbs) {
      if (orb.cooldown > 0) {
        orb.cooldown -= dt;
        orb.mesh.visible = orb.cooldown <= 0;
        continue;
      }
      orb.mesh.rotation.y += dt * 2.1;
      orb.mesh.rotation.x += dt * 0.9;
      orb.mesh.position.y = orb.baseY + Math.sin(this.elapsedTime * 2.4 + orb.phase) * 0.9;
      const d = orb.mesh.position.distanceTo(this.heroPos);
      if (d < 4.6) {
        orb.cooldown = 25;
        orb.mesh.visible = false;
        this.overchargeTimer = 8.0;
        this.energy = this.maxEnergy;
        this.health = Math.min(this.maxHealth, this.health + 30);
        this.score += 400 * this.combo;
        this.updateBestScore();
        this.audio.playPowerup();
        this.spawnShockRing(orb.x, orb.baseY, orb.z, 16, 0x3ef2ff, 0.45);
        this.setStatus('OVERCHARGE! Free mega lasers (8s)', 2.6);
      }
    }
  }

  private placeRescueBeacon(idx: number): void {
    this.rescueBeaconIdx = idx % BEACON_SPOTS.length;
    const [bx, by, bz] = BEACON_SPOTS[this.rescueBeaconIdx];
    this.rescueBeaconPos.set(bx, by, bz);
    this.rescueBeaconMesh.position.set(bx, by + 78, bz);
    this.rescueBeaconMesh.visible = true;
  }

  private updateRescueBeacon(dt: number): void {
    if (this.rescueBeaconCooldown > 0) {
      this.rescueBeaconCooldown -= dt;
      if (this.rescueBeaconCooldown <= 0) {
        this.placeRescueBeacon(this.rescueBeaconIdx + 1);
      }
      return;
    }
    this.rescueBeaconMesh.rotation.y += dt * 1.4;
    const distXZ = Math.hypot(this.heroPos.x - this.rescueBeaconPos.x, this.heroPos.z - this.rescueBeaconPos.z);
    if (distXZ < 5.6 && Math.abs(this.heroPos.y - this.rescueBeaconPos.y) < 12) {
      this.rescueBeaconMesh.visible = false;
      this.rescueBeaconCooldown = 22;
      this.health = this.maxHealth;
      this.energy = this.maxEnergy;
      this.wantedHeat = Math.max(0, this.wantedHeat - 105);
      this.wantedStars = this.wantedHeat <= 2 ? 0 : Math.min(5, Math.ceil(this.wantedHeat / 95));
      this.score += 1000;
      this.updateBestScore();
      this.audio.playPowerup();
      this.spawnShockRing(this.rescueBeaconPos.x, this.rescueBeaconPos.y + 0.5, this.rescueBeaconPos.z, 22, 0x2ed573, 0.58);
      this.setStatus('Beacon saved +1,000 · Heat dropped', 2.6);
    }
  }

  private damageBoss(amount: number): void {
    if (!this.boss || this.boss.destroyed) return;
    this.boss.hp -= amount;
    if (this.boss.hp <= 0) {
      this.boss.destroyed = true;
      this.boss.crashTimer = 3.5;
      this.policeDefeated += 1;
      this.bossDefeatedOnce = true;
      this.bumpCombo('Goliath destroyed');
      this.score += 2500 * this.combo;
      this.updateBestScore();
      this.wantedHeat = Math.max(0, this.wantedHeat - 220);
      this.wantedStars = Math.min(5, Math.ceil(this.wantedHeat / 95));
      this.audio.playChallengeComplete();
      this.spawnExplosion(this.boss.pos.x, this.boss.pos.y, this.boss.pos.z, 2.4);
      this.camShake = Math.max(this.camShake, 1.35);
      this.setStatus('Goliath gunship destroyed +2,500!', 3.2);
    }
  }

  private updateBoss(dt: number): void {
    if (!this.boss && this.wantedStars >= 5) {
      this.bossSpawnTimer -= dt;
      if (this.bossSpawnTimer <= 0) {
        const rig = buildGunshipBossModel();
        const pos = new THREE.Vector3(this.heroPos.x + 160, 72, this.heroPos.z - 120);
        rig.root.position.copy(pos);
        this.scene.add(rig.root);
        this.boss = {
          rig,
          pos,
          yaw: 0,
          orbitAngle: 0,
          hp: 420,
          maxHp: 420,
          destroyed: false,
          missileCooldown: 2.5,
          crashTimer: 0,
        };
        this.setStatus('WARNING: Goliath gunship inbound!', 3.0);
        this.audio.playJetWhoosh();
      }
      return;
    }

    const b = this.boss;
    if (!b) return;
    b.rig.rotorLeft.rotation.y += dt * 24;
    b.rig.rotorRight.rotation.y -= dt * 24;

    if (b.destroyed) {
      b.crashTimer -= dt;
      b.pos.y -= 20 * dt;
      b.rig.root.rotation.x += dt * 1.4;
      b.rig.root.rotation.z += dt * 2.0;
      b.rig.root.position.copy(b.pos);
      if (Math.random() < 0.7) {
        this.spawnParticle(b.pos.x, b.pos.y, b.pos.z, 0, 3, 0, 'darkSmoke', 3.0, 8.0, 0.9);
      }
      if (b.pos.y <= Math.max(0, getGroundHeight(b.pos.x, b.pos.z)) + 2 || b.crashTimer <= 0) {
        this.spawnExplosion(b.pos.x, Math.max(2, b.pos.y), b.pos.z, 2.2);
        this.scene.remove(b.rig.root);
        this.boss = null;
        this.bossSpawnTimer = 28;
      }
      return;
    }

    b.orbitAngle += dt * 0.24;
    const r = 68;
    const tx = this.heroPos.x + Math.cos(b.orbitAngle) * r;
    const tz = this.heroPos.z + Math.sin(b.orbitAngle) * r;
    const ty = Math.max(46, Math.min(110, this.heroPos.y + 18));
    b.pos.x = THREE.MathUtils.damp(b.pos.x, tx, 1.4, dt);
    b.pos.y = THREE.MathUtils.damp(b.pos.y, ty, 1.2, dt);
    b.pos.z = THREE.MathUtils.damp(b.pos.z, tz, 1.4, dt);
    b.rig.root.position.copy(b.pos);
    b.yaw = Math.atan2(this.heroPos.x - b.pos.x, this.heroPos.z - b.pos.z);
    b.rig.root.rotation.set(0.08, b.yaw, Math.sin(this.elapsedTime * 1.4) * 0.08);
    b.rig.coreMat.color.setHex(Math.floor(this.elapsedTime * 6) % 2 === 0 ? 0xff4d6d : 0xffbe5c);

    b.missileCooldown -= dt;
    if (b.missileCooldown <= 0 && b.pos.distanceTo(this.heroPos) < 170) {
      b.missileCooldown = 2.6;
      this.fireProjectile(b.pos.x, b.pos.y - 2.4, b.pos.z, true, 16);
    }
  }

  private advanceChallenge(kind: ChallengeKind): void {
    const spec = CHALLENGE_POOL[this.challengeIdx % CHALLENGE_POOL.length];
    if (spec.kind !== kind) return;
    this.challengeProgress += 1;
    if (this.challengeProgress >= spec.goal) {
      this.challengeProgress = 0;
      this.challengeIdx = (this.challengeIdx + 1) % CHALLENGE_POOL.length;
      this.score += spec.reward;
      this.updateBestScore();
      this.health = Math.min(this.maxHealth, this.health + 25);
      this.energy = this.maxEnergy;
      this.audio.playChallengeComplete();
      this.setStatus(`Challenge complete! +${spec.reward.toLocaleString()}`, 3.0);
    }
  }

  private updateBestScore(): void {
    if (this.score > this.bestScore) {
      this.bestScore = this.score;
      try {
        localStorage.setItem('vice_titan_best_score', String(this.bestScore));
      } catch {
        // ignore
      }
    }
  }

  private getRankTitle(): string {
    if (this.bossDefeatedOnce || this.score >= 25000) return 'Apex Titan';
    if (this.score >= 15000) return 'Vice Legend';
    if (this.score >= 8000) return 'Sky Tyrant';
    if (this.score >= 4000) return 'City Breaker';
    if (this.score >= 1500) return 'Vigilante';
    return 'Rookie';
  }

  private updateJets(dt: number): void {
    const targetJets = this.wantedStars >= 5 ? 2 : 0;
    this.jetSpawnTimer -= dt;
    if (this.jets.length < targetJets && this.jetSpawnTimer <= 0) {
      this.jetSpawnTimer = 5.0;
      const mesh = buildFighterJetModel();
      const angle = Math.random() * Math.PI * 2;
      const pos = new THREE.Vector3(Math.cos(angle) * 210, 74 + Math.random() * 18, Math.sin(angle) * 210);
      mesh.position.copy(pos);
      this.scene.add(mesh);
      this.jets.push({
        mesh,
        pos,
        yaw: 0,
        orbitAngle: angle,
        orbitDir: this.jets.length % 2 === 0 ? 1 : -1,
        speed: 0.55,
        hp: 75,
        destroyed: false,
        missileCooldown: 3.2,
        contrailTimer: 0,
        whooshCooldown: 1.5,
      });
    }

    for (let i = this.jets.length - 1; i >= 0; i--) {
      const j = this.jets[i];
      if (j.destroyed) {
        j.pos.y -= 28 * dt;
        j.mesh.rotation.x += dt * 3.0;
        j.mesh.rotation.z += dt * 4.5;
        j.mesh.position.copy(j.pos);
        if (Math.random() < 0.6) {
          this.spawnParticle(j.pos.x, j.pos.y, j.pos.z, 0, 2, 0, 'darkSmoke', 2.0, 6.2, 0.75);
        }
        if (j.pos.y <= Math.max(0, getGroundHeight(j.pos.x, j.pos.z))) {
          this.spawnExplosion(j.pos.x, Math.max(1, j.pos.y), j.pos.z, 1.8);
          this.scene.remove(j.mesh);
          this.jets.splice(i, 1);
        }
        continue;
      }

      j.orbitAngle += dt * j.speed * j.orbitDir;
      const r = 112;
      const targetX = this.heroPos.x * 0.4 + Math.cos(j.orbitAngle) * r;
      const targetZ = this.heroPos.z * 0.4 + Math.sin(j.orbitAngle) * r;
      const targetY = 66 + Math.sin(this.elapsedTime * 0.7 + i * 2) * 16;

      const prevX = j.pos.x;
      const prevZ = j.pos.z;
      j.pos.x = THREE.MathUtils.damp(j.pos.x, targetX, 2.2, dt);
      j.pos.y = THREE.MathUtils.damp(j.pos.y, targetY, 1.8, dt);
      j.pos.z = THREE.MathUtils.damp(j.pos.z, targetZ, 2.2, dt);
      j.mesh.position.copy(j.pos);

      j.yaw = Math.atan2(j.pos.x - prevX, j.pos.z - prevZ);
      j.mesh.rotation.set(0, j.yaw, j.orbitDir * 0.55);

      j.contrailTimer -= dt;
      if (j.contrailTimer <= 0) {
        j.contrailTimer = 0.06;
        this.spawnParticle(j.pos.x, j.pos.y, j.pos.z, 0, 0.5, 0, 'lightSmoke', 1.1, 3.8, 0.9);
      }

      const dist = j.pos.distanceTo(this.heroPos);
      j.whooshCooldown -= dt;
      if (dist < 95 && j.whooshCooldown <= 0) {
        j.whooshCooldown = 4.2;
        this.audio.playJetWhoosh();
      }

      j.missileCooldown -= dt;
      if (j.missileCooldown <= 0 && dist < 175) {
        j.missileCooldown = 4.2;
        this.fireProjectile(j.pos.x, j.pos.y - 1.2, j.pos.z, true, 16);
      }
    }
  }

  private updateDebris(dt: number): void {
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.life -= dt;
      d.vel.y -= 28 * dt;
      d.mesh.position.addScaledVector(d.vel, dt);
      d.mesh.rotation.x += d.angVel.x * dt;
      d.mesh.rotation.y += d.angVel.y * dt;
      d.mesh.rotation.z += d.angVel.z * dt;

      const gy = getGroundHeight(d.mesh.position.x, d.mesh.position.z);
      if (gy > WORLD_CONFIG.SEA_LEVEL + 0.05) {
        if (d.mesh.position.y < gy + d.size * 0.5) {
          d.mesh.position.y = gy + d.size * 0.5;
          d.vel.y = -d.vel.y * 0.28;
          d.vel.x *= 0.72;
          d.vel.z *= 0.72;
          d.angVel.multiplyScalar(0.75);
        }
      } else {
        const wy = getOceanWaveHeight(d.mesh.position.x, d.mesh.position.z, this.elapsedTime);
        if (d.mesh.position.y < wy) {
          if (!d.splashed) {
            d.splashed = true;
            this.spawnWaterSplash(d.mesh.position.x, wy, d.mesh.position.z, 6, 0.75);
          }
          d.vel.multiplyScalar(Math.exp(-3 * dt));
        }
      }

      if (d.life <= 0) {
        d.mesh.visible = false;
        this.debrisPool.push(d.mesh);
        const last = this.debris.length - 1;
        this.debris[i] = this.debris[last];
        this.debris.pop();
      }
    }
  }

  private updateParticles(dt: number): void {
    _quat.copy(this.camera.quaternion);
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      const t = p.life / p.maxLife;
      if (t >= 1) {
        p.mesh.visible = false;
        if (p.mesh.geometry === this.sparkGeo) {
          this.particleSparkPool.push(p.mesh);
        } else {
          this.particleSmokePool.push(p.mesh);
        }
        const last = this.particles.length - 1;
        this.particles[i] = this.particles[last];
        this.particles.pop();
        continue;
      }
      p.vel.y -= p.gravity * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.quaternion.copy(_quat);
      const s = THREE.MathUtils.lerp(p.scaleStart, p.scaleEnd, t);
      p.mesh.scale.setScalar(s);
    }
  }

  private updateRings(dt: number): void {
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life += dt;
      const t = r.life / r.maxLife;
      if (t >= 1) {
        r.mesh.visible = false;
        this.ringPool.push(r.mesh);
        const last = this.rings.length - 1;
        this.rings[i] = this.rings[last];
        this.rings.pop();
        continue;
      }
      const ease = 1 - Math.pow(1 - t, 3);
      r.mesh.scale.setScalar(Math.max(0.1, ease * r.maxRadius));
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.85;
    }
  }

  private emitHudSnapshot(): void {
    const radarBlips: RadarBlip[] = [];
    for (const v of this.vehicles) {
      if (v.destroyed) continue;
      if (v.isPolice && this.wantedStars > 0) {
        radarBlips.push({ x: v.pos.x, z: v.pos.z, kind: 'police' });
      }
    }
    for (const h of this.helis) {
      if (!h.destroyed) {
        radarBlips.push({ x: h.pos.x, z: h.pos.z, kind: 'heli' });
      }
    }
    for (const b of this.city.boats) {
      if (!b.destroyed) {
        radarBlips.push({ x: b.mesh.position.x, z: b.mesh.position.z, kind: 'boat' });
      }
    }
    for (const j of this.jets) {
      if (!j.destroyed) {
        radarBlips.push({ x: j.pos.x, z: j.pos.z, kind: 'jet' });
      }
    }
    for (const r of this.city.skyRings) {
      if (r.cooldown <= 0) {
        radarBlips.push({ x: r.x, z: r.z, kind: 'ring' });
      }
    }
    for (const orb of this.energyOrbs) {
      if (orb.cooldown <= 0) {
        radarBlips.push({ x: orb.x, z: orb.z, kind: 'orb' });
      }
    }
    if (this.rescueBeaconCooldown <= 0) {
      radarBlips.push({ x: this.rescueBeaconPos.x, z: this.rescueBeaconPos.z, kind: 'beacon' });
    }
    if (this.boss && !this.boss.destroyed) {
      radarBlips.push({ x: this.boss.pos.x, z: this.boss.pos.z, kind: 'boss' });
    }

    const buildingsDestroyed = this.city.buildings.filter((b) => b.collapsed).length;
    const timeSinceCrime = this.elapsedTime - this.lastCrimeTime;
    const evading = this.wantedStars > 0 && timeSinceCrime > 3.5;
    const spec = CHALLENGE_POOL[this.challengeIdx % CHALLENGE_POOL.length];
    const challenge: ActiveChallenge | null =
      this.phase === 'playing'
        ? { title: spec.title, progress: this.challengeProgress, goal: spec.goal, reward: spec.reward }
        : null;

    this.onHudUpdate({
      phase: this.phase,
      timeOfDay: this.timeOfDay,
      health: Math.round(this.health),
      maxHealth: this.maxHealth,
      energy: Math.round(this.energy),
      maxEnergy: this.maxEnergy,
      wantedStars: this.wantedStars,
      wantedHeat: this.wantedHeat,
      evading,
      evadeProgress: evading ? Math.min(1, (timeSinceCrime - 3.5) / 6.0) : 0,
      score: Math.round(this.score),
      bestScore: Math.round(this.bestScore),
      rankTitle: this.getRankTitle(),
      combo: this.combo,
      comboTimerPct: this.combo > 1 ? Math.max(0, Math.min(1, this.comboTimer / this.comboDuration)) : 0,
      ringsCleared: this.ringsCleared,
      overchargeTimer: this.overchargeTimer,
      whirlwindActive: this.whirlwindTimer > 0,
      challenge,
      bossActive: this.boss !== null && !this.boss.destroyed,
      bossHpPct: this.boss ? Math.max(0, Math.min(100, (this.boss.hp / this.boss.maxHp) * 100)) : 0,
      speedKmh: Math.round(this.heroVel.length() * 3.6),
      altitudeM: Math.max(0, Math.round(this.heroPos.y - WORLD_CONFIG.GROUND_Y)),
      isFlying: this.isFlying,
      isBoosting: this.isBoosting,
      isFiringLaser: this.isFiringLaser,
      isFreezing: this.isFreezing,
      isGrabbingVehicle: this.grabbedVehicle !== null,
      canGrabVehicle: this.canGrabVehicle,
      buildingsDestroyed,
      buildingsTotal: this.city.buildings.length,
      vehiclesDestroyed: this.vehiclesDestroyed,
      policeDefeated: this.policeDefeated,
      muted: this.audio.isMuted(),
      pointerLocked: this.pointerLocked,
      playerX: this.heroPos.x,
      playerZ: this.heroPos.z,
      playerYaw: this.heroYaw,
      statusNote: this.statusNote,
      radarBlips,
      buildingRects: this.buildingRadarRects,
    });
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    this.boundHandlers.forEach((fn) => fn());
    this.composer?.dispose();
    this.envRenderTarget?.dispose();
    this.scorchGeo.dispose();
    this.scorchDecalMat.dispose();
    this.matDebrisConcrete.dispose();
    this.matDebrisGlass.dispose();
    this.matDebrisArtDeco.dispose();
    (this.sunHaloSprite.material as THREE.Material).dispose();
    (this.beamLeftHalo.material as THREE.Material).dispose();
    this.audio.dispose();
    this.city.dispose();
    this.ocean.dispose();
    this.sky.dispose();
    this.textures.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}

function lerpAngle(current: number, target: number, alpha: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * alpha;
}
