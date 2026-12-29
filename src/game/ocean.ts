import * as THREE from 'three';
import { WORLD_CONFIG } from './types';

// Shared Gerstner-like wave parameters so GPU ocean surface matches CPU buoyancy physics exactly.
export function getOceanWaveHeight(x: number, z: number, time: number): number {
  const w1 = Math.sin(x * 0.055 + z * 0.032 + time * 1.45) * 0.42;
  const w2 = Math.sin(x * -0.038 + z * 0.072 + time * 1.85) * 0.28;
  const w3 = Math.sin(x * 0.11 - z * 0.095 + time * 2.35) * 0.13;
  const w4 = Math.cos(x * 0.025 - z * 0.042 + time * 0.95) * 0.35;
  return WORLD_CONFIG.SEA_LEVEL + w1 + w2 + w3 + w4;
}

export function getOceanWaveNormal(x: number, z: number, time: number, out: THREE.Vector3): THREE.Vector3 {
  const eps = 0.6;
  const hL = getOceanWaveHeight(x - eps, z, time);
  const hR = getOceanWaveHeight(x + eps, z, time);
  const hD = getOceanWaveHeight(x, z - eps, time);
  const hU = getOceanWaveHeight(x, z + eps, time);
  out.set(hL - hR, 2 * eps, hD - hU).normalize();
  return out;
}

export interface OceanSystem {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  update: (time: number, sunDir: THREE.Vector3) => void;
  setImpactRipple: (x: number, z: number, time: number, strength: number) => void;
  setPalette: (shallowHex: string, deepHex: string, skyHex: string, sunHex: string, fogHex: string) => void;
  setDetail: (segments: number) => void;
  dispose: () => void;
}

export function createOceanSystem(initialSegments = 96): OceanSystem {
  let currentSegments = initialSegments;
  let geometry = new THREE.PlaneGeometry(1800, 1800, initialSegments, initialSegments);
  geometry.rotateX(-Math.PI / 2);

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.6, 0.28, -0.75).normalize() },
      uShallowColor: { value: new THREE.Color('#2bd4c8') },
      uDeepColor: { value: new THREE.Color('#0a466e') },
      uSkyColor: { value: new THREE.Color('#f7a278') },
      uSunColor: { value: new THREE.Color('#ffe6b0') },
      uFogColor: { value: new THREE.Color('#f2b199') },
      uFogDensity: { value: 0.00145 },
      uIslandHalf: { value: new THREE.Vector2(142, 136) },
      uRippleCenter: { value: new THREE.Vector4(0, 0, -100, 0) }, // x, z, startTime, strength
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform vec4 uRippleCenter;
      varying vec3 vWorldPos;
      varying float vWaveH;
      varying float vRippleFoam;

      float waveHeight(vec2 p, float t) {
        float w1 = sin(p.x * 0.055 + p.y * 0.032 + t * 1.45) * 0.42;
        float w2 = sin(p.x * -0.038 + p.y * 0.072 + t * 1.85) * 0.28;
        float w3 = sin(p.x * 0.11 - p.y * 0.095 + t * 2.35) * 0.13;
        float w4 = cos(p.x * 0.025 - p.y * 0.042 + t * 0.95) * 0.35;
        return w1 + w2 + w3 + w4;
      }

      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        float h = waveHeight(worldPos.xz, uTime);

        // Dynamic splash/shockwave ripple ring
        float age = uTime - uRippleCenter.z;
        float rippleFoam = 0.0;
        if (age > 0.0 && age < 4.5 && uRippleCenter.w > 0.01) {
          float dist = length(worldPos.xz - uRippleCenter.xy);
          float ringR = age * 26.0;
          float d = dist - ringR;
          float env = exp(-d * d * 0.045) * exp(-age * 0.85) * uRippleCenter.w;
          h += sin(d * 0.85) * env * 1.35;
          rippleFoam = clamp(env * 1.4, 0.0, 1.0);
        }

        worldPos.y = h;
        vWorldPos = worldPos.xyz;
        vWaveH = h;
        vRippleFoam = rippleFoam;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uShallowColor;
      uniform vec3 uDeepColor;
      uniform vec3 uSkyColor;
      uniform vec3 uSunColor;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform vec2 uIslandHalf;

      varying vec3 vWorldPos;
      varying float vWaveH;
      varying float vRippleFoam;

      float waveHeight(vec2 p, float t) {
        float w1 = sin(p.x * 0.055 + p.y * 0.032 + t * 1.45) * 0.42;
        float w2 = sin(p.x * -0.038 + p.y * 0.072 + t * 1.85) * 0.28;
        float w3 = sin(p.x * 0.11 - p.y * 0.095 + t * 2.35) * 0.13;
        float w4 = cos(p.x * 0.025 - p.y * 0.042 + t * 0.95) * 0.35;
        return w1 + w2 + w3 + w4;
      }

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        vec2 p = vWorldPos.xz;
        // Exact analytic partial derivatives of waveHeight (fast & crisp)
        float a1 = p.x * 0.055 + p.y * 0.032 + uTime * 1.45;
        float a2 = p.x * -0.038 + p.y * 0.072 + uTime * 1.85;
        float a3 = p.x * 0.11 - p.y * 0.095 + uTime * 2.35;
        float a4 = p.x * 0.025 - p.y * 0.042 + uTime * 0.95;

        float c1 = cos(a1) * 0.42;
        float c2 = cos(a2) * 0.28;
        float c3 = cos(a3) * 0.13;
        float s4 = -sin(a4) * 0.35;

        float dHdx = c1 * 0.055 + c2 * (-0.038) + c3 * 0.11 + s4 * 0.025;
        float dHdz = c1 * 0.032 + c2 * 0.072 + c3 * (-0.095) + s4 * (-0.042);

        // 3-octave micro-wave capillary ripple normals
        float mr1 = noise(p * 0.2 + vec2(uTime * 0.32, uTime * 0.16));
        float mr2 = noise(p * 0.48 - vec2(uTime * 0.24, -uTime * 0.29));
        float mr3 = noise(p * 1.15 + vec2(-uTime * 0.42, uTime * 0.38));
        float nx = -dHdx + (mr1 - 0.5) * 0.14 + (mr3 - 0.5) * 0.075;
        float nz = -dHdz + (mr2 - 0.5) * 0.14 + (mr1 - mr3) * 0.07;
        vec3 n = normalize(vec3(nx, 1.0, nz));

        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float ndv = max(dot(viewDir, n), 0.0);
        // Schlick Fresnel calibrated for seawater (F0 = 0.02)
        float fresnel = 0.02 + 0.98 * pow(1.0 - ndv, 4.2);

        // Distance from island coast for tropical Beer-Lambert absorption & caustic shimmer
        vec2 q = abs(p - vec2(14.0, 12.0)) - vec2(128.0, 122.0);
        float coastDist = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
        float shallowMask = 1.0 - smoothstep(0.0, 74.0, max(0.0, coastDist));

        // Coastal caustic shimmer on sandbar shallows
        float caustic = pow(
          abs(sin(p.x * 0.34 + mr1 * 3.1 + uTime * 1.1) * sin(p.y * 0.31 - mr2 * 2.8 + uTime * 0.9)),
          2.2
        );
        vec3 waterCol = mix(uDeepColor, uShallowColor, shallowMask * 0.92);
        waterCol += uShallowColor * caustic * shallowMask * 0.24;

        // Subsurface emerald scatter on sunlit wave crests
        vec3 sunDirN = normalize(uSunDir);
        float sss = pow(max(dot(viewDir, -sunDirN + n * 0.35), 0.0), 3.0) * smoothstep(0.18, 1.05, vWaveH);
        waterCol += mix(uShallowColor, uSunColor, 0.3) * sss * 0.42;

        // Fresnel sky reflection
        vec3 reflected = mix(waterCol, uSkyColor, clamp(fresnel * 0.86 + 0.06, 0.0, 0.94));

        // Dual-scale crisp solar glitter road + warm Mie sheen
        vec3 halfVec = normalize(sunDirN + viewDir);
        float ndh = max(dot(n, halfVec), 0.0);
        float specTight = pow(ndh, 380.0) * 3.1;
        float specMid = pow(ndh, 64.0) * 0.52;
        float specBroad = pow(ndh, 14.0) * 0.14;
        vec3 color = reflected + uSunColor * (specTight + specMid + specBroad);

        // Lacy multi-scale crest foam, animated surf breakers & impact ripples
        float crestFoam = smoothstep(0.68, 1.14, vWaveH) * (0.4 + 0.6 * mr2 * mr3 * 1.6);
        float shoreWave1 = sin(coastDist * 0.58 - uTime * 2.3 + mr1 * 3.2);
        float shoreWave2 = sin(coastDist * 1.05 - uTime * 1.6 + mr2 * 2.5);
        float shoreFoam = (1.0 - smoothstep(0.0, 14.0, abs(coastDist))) *
          smoothstep(0.28, 0.88, max(shoreWave1, shoreWave2 * 0.82) + 0.32);
        float totalFoam = clamp(crestFoam * 0.58 + shoreFoam * 0.82 + vRippleFoam, 0.0, 1.0);
        vec3 foamTint = mix(vec3(0.92, 0.97, 1.0), uSunColor, 0.18);
        color = mix(color, foamTint, totalFoam * 0.85);

        // Match exponential scene atmospheric fog at horizon
        float camDist = length(cameraPosition - vWorldPos);
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * camDist * camDist);
        color = mix(color, uFogColor, clamp(fogFactor, 0.0, 1.0));

        float alpha = mix(0.96, 0.72, shallowMask * (1.0 - totalFoam));
        gl_FragColor = vec4(color, alpha);
      }
    `,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = false;
  mesh.renderOrder = 1;

  return {
    mesh,
    material,
    update: (time: number, sunDir: THREE.Vector3) => {
      material.uniforms.uTime.value = time;
      material.uniforms.uSunDir.value.copy(sunDir).normalize();
    },
    setImpactRipple: (x: number, z: number, time: number, strength: number) => {
      material.uniforms.uRippleCenter.value.set(x, z, time, Math.min(2.0, strength));
    },
    setPalette: (shallowHex: string, deepHex: string, skyHex: string, sunHex: string, fogHex: string) => {
      material.uniforms.uShallowColor.value.set(shallowHex);
      material.uniforms.uDeepColor.value.set(deepHex);
      material.uniforms.uSkyColor.value.set(skyHex);
      material.uniforms.uSunColor.value.set(sunHex);
      material.uniforms.uFogColor.value.set(fogHex);
    },
    setDetail: (segments: number) => {
      if (segments === currentSegments) return;
      currentSegments = segments;
      const nextGeo = new THREE.PlaneGeometry(1800, 1800, segments, segments);
      nextGeo.rotateX(-Math.PI / 2);
      mesh.geometry = nextGeo;
      geometry.dispose();
      geometry = nextGeo;
    },
    dispose: () => {
      geometry.dispose();
      material.dispose();
    },
  };
}
