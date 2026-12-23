/**
 * Mercedes-AMG GT3 — Three Complete 3D Real-World WebGPU Environments
 *   1. 蜂窝精洗影棚 (Luxury Hex Detailing Studio — trusses, architectural light columns, drapery, polished epoxy floor)
 *   2. 黄金落日海岸公路 (Golden Sunset Coastal Highway — asphalt bay, guardrails, basalt cliff, animated 3D shimmering ocean, bay headlands)
 *   3. 暗夜霓虹城市隧道 (Night Neon City Tunnel — reinforced portal arches, walkways, jet fans, rain-wet puddle asphalt with PlanarReflection)
 */
import * as THREE from 'three/webgpu';
import {
  uniform, float, vec2, vec3,
  positionWorld, normalView, positionViewDirection, cameraPosition,
  sin, cos, atan, abs, max, pow, mix, smoothstep, length, dot, clamp,
  mx_fractal_noise_float,
} from 'three/tsl';
import { PlanarReflection, planarReflectionSample } from './planar-reflection.js';

export const ENV_MODES = {
  studio: {
    name: '蜂窝精洗影棚',
    en: 'Hex Detailing Studio',
    bgHex: 0x0a0c11,
    fogHex: 0x0a0c11,
    fogNear: 14,
    fogFar: 34,
    exposure: 0.90,
    envIntensity: 0.88,
  },
  sunset: {
    name: '落日海岸公路',
    en: 'Golden Sunset Coast',
    bgHex: 0x261a24,
    fogHex: 0x7a4a3c,
    fogNear: 48,
    fogFar: 215,
    exposure: 0.92,
    envIntensity: 0.92,
  },
  neon: {
    name: '暗夜霓虹隧道',
    en: 'Night Neon Tunnel',
    bgHex: 0x03050a,
    fogHex: 0x040710,
    fogNear: 18,
    fogFar: 74,
    exposure: 0.96,
    envIntensity: 0.86,
  },
};

// ---------------------------------------------------------------------------
// Procedural HDR Equirectangular Texture Builder (HalfFloatType -> 100% WebGPU safe)
// ---------------------------------------------------------------------------
function buildEquirectHDR(width, height, evalPixel) {
  const data = new Uint16Array(width * height * 4);
  const toHalf = THREE.DataUtils.toHalfFloat;
  const rgb = [0, 0, 0];
  let idx = 0;
  for (let y = 0; y < height; y++) {
    const v = (y + 0.5) / height;
    const theta = v * Math.PI;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    for (let x = 0; x < width; x++) {
      const u = (x + 0.5) / width;
      const phi = (u - 0.5) * Math.PI * 2.0;
      const dx = sinT * Math.cos(phi);
      // equirectUV(+Y).v = 1. Half-float DataTexture rows are not flipped.
      const dy = -cosT;
      const dz = sinT * Math.sin(phi);
      evalPixel(dx, dy, dz, u, v, rgb);
      data[idx++] = toHalf(Math.max(0, rgb[0]));
      data[idx++] = toHalf(Math.max(0, rgb[1]));
      data[idx++] = toHalf(Math.max(0, rgb[2]));
      data[idx++] = toHalf(1.0);
    }
  }
  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.LinearSRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function sstep(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

function hexGridIntensity(px, pz) {
  const s = 0.85;
  const x = px * s;
  const y = pz * s;
  const rx = 1.0;
  const ry = 1.7320508;
  const hx = rx * 0.5;
  const hy = ry * 0.5;
  const ax = ((x % rx) + rx) % rx - hx;
  const ay = ((y % ry) + ry) % ry - hy;
  const bx = (((x - hx) % rx) + rx) % rx - hx;
  const by = (((y - hy) % ry) + ry) % ry - hy;
  const gx = (ax * ax + ay * ay < bx * bx + by * by) ? ax : bx;
  const gy = (ax * ax + ay * ay < bx * bx + by * by) ? ay : by;
  const qx = Math.abs(gx);
  const qy = Math.abs(gy);
  const hexDist = Math.max(qx, qx * 0.5 + qy * 0.8660254);
  const edgeDist = Math.abs(hexDist - 0.50);
  return 1.0 - sstep(0.015, 0.038, edgeDist);
}

// Base Sunset Sun direction: low-mid golden sun cleanly framed over the -X / -Z ocean bay!
const SUNSET_BASE_SUN = new THREE.Vector3(-0.82, 0.108, -0.54).normalize();

function generateHDRTextures(pmrem) {
  // 1) LUXURY HEX DETAILING STUDIO HDR (2048x1024)
  const studioRaw = buildEquirectHDR(2048, 1024, (dx, dy, dz, u, v, out) => {
    let r = 0.042, g = 0.046, b = 0.055;

    // Subtle dark pleated studio drapery & architectural vertical light pillars
    const curtainMask = Math.exp(-Math.pow((dy - 0.10) / 0.22, 2));
    const curtainFold = 0.5 + 0.5 * Math.sin(u * 120.0) * Math.cos(u * 37.0);
    const pillarSlot = Math.pow(0.5 + 0.5 * Math.cos(u * Math.PI * 16.0), 42.0) * sstep(-0.02, 0.08, dy) * (1.0 - sstep(0.28, 0.42, dy));
    r += curtainMask * (0.042 + curtainFold * 0.042) + pillarSlot * 0.27;
    g += curtainMask * (0.048 + curtainFold * 0.048) + pillarSlot * 0.31;
    b += curtainMask * (0.058 + curtainFold * 0.055) + pillarSlot * 0.35;

    // Overhead Hexagonal Honeycomb LED Detailing Array
    if (dy > 0.24) {
      const px = dx / Math.max(0.22, dy);
      const pz = dz / Math.max(0.22, dy);
      const rectMask = (1.0 - sstep(1.85, 2.20, Math.abs(px + 0.62))) * (1.0 - sstep(1.84, 2.28, Math.abs(pz + 0.32)));
      const hexTube = hexGridIntensity(pz * 1.85, px * 1.85) * rectMask * sstep(0.24, 0.38, dy);
      r += hexTube * 0.95;
      g += hexTube * 1.0;
      b += hexTube * 1.07;
      r += rectMask * 0.32;
      g += rectMask * 0.33;
      b += rectMask * 0.36;
    }

    // Long flanking horizontal studio reflection cards
    const horizonBand = Math.exp(-Math.pow((dy - 0.09) / 0.065, 2));
    const sideCard = 0.38 * horizonBand * sstep(0.35, 0.78, Math.abs(dx));
    if (dx > 0) {
      r += sideCard * 2.1; g += sideCard * 2.15; b += sideCard * 2.25;
    } else {
      r += sideCard * 1.1; g += sideCard * 1.25; b += sideCard * 1.55;
    }

    const keyDot = Math.max(0, dx * 0.58 + dy * 0.50 + dz * 0.64);
    const keyBox = Math.pow(keyDot, 22.0);
    r += keyBox * 2.4; g += keyBox * 2.45; b += keyBox * 2.6;

    if (dy < 0) {
      const dn = Math.min(1, -dy * 2.4);
      r = r * (1 - dn * 0.65) + 0.032 * dn;
      g = g * (1 - dn * 0.65) + 0.035 * dn;
      b = b * (1 - dn * 0.65) + 0.042 * dn;
    }
    out[0] = r; out[1] = g; out[2] = b;
  });

  // 2) GOLDEN SUNSET COASTAL HIGHWAY HDR (warm golden sun on -X/-Z sea, cool blue sky zenith, warm cliff bounce on +X)
  const sunDir = SUNSET_BASE_SUN;
  const sunsetRaw = buildEquirectHDR(512, 256, (dx, dy, dz, u, v, out) => {
    const up = Math.max(0, dy);
    const sunDot = Math.max(0, dx * sunDir.x + dy * sunDir.y + dz * sunDir.z);

    let r = 0.055 + Math.pow(1.0 - up, 3.0) * 1.25;
    let g = 0.095 + Math.pow(1.0 - up, 3.6) * 0.56;
    let b = 0.25 + Math.pow(1.0 - up, 2.2) * 0.36;

    const mieWide = Math.pow(sunDot, 4.5) * Math.exp(-Math.abs(dy - 0.11) * 2.5);
    const mieTight = Math.pow(sunDot, 34.0);
    const sunDisc = sstep(0.9965, 0.9992, sunDot);

    r += mieWide * 2.0 + mieTight * 4.2 + sunDisc * 15.0;
    g += mieWide * 0.98 + mieTight * 2.2 + sunDisc * 9.8;
    b += mieWide * 0.34 + mieTight * 0.72 + sunDisc * 4.8;

    // Backlit coastal clouds
    const cloudBand = Math.exp(-Math.pow((dy - 0.22) / 0.11, 2)) * (0.5 + 0.5 * Math.sin(u * 18.0 + dy * 14.0));
    r += cloudBand * (0.20 + mieWide * 0.65);
    g += cloudBand * (0.10 + mieWide * 0.32);
    b += cloudBand * (0.13 + mieWide * 0.15);

    // Coastal basalt cliff shadow silhouette on inland +X low side
    const cliffMask = sstep(0.45, 0.78, dx) * (1.0 - sstep(0.06, 0.24, dy)) * sstep(-0.1, 0.02, dy);
    r = r * (1 - cliffMask * 0.72) + 0.14 * cliffMask;
    g = g * (1 - cliffMask * 0.72) + 0.09 * cliffMask;
    b = b * (1 - cliffMask * 0.72) + 0.07 * cliffMask;

    // Shimmering ocean & warm asphalt lower hemisphere
    if (dy < 0) {
      const seaSpec = Math.pow(Math.max(0, dx * sunDir.x - dy * sunDir.y + dz * sunDir.z), 18.0);
      r = 0.065 + seaSpec * 2.2;
      g = 0.055 + seaSpec * 1.1;
      b = 0.072 + seaSpec * 0.38;
    }
    out[0] = r; out[1] = g; out[2] = b;
  });

  // 3) NIGHT NEON CITY TUNNEL HDR (dual warm-white ceiling battens + cyan left haunch + magenta right haunch)
  const neonRaw = buildEquirectHDR(512, 256, (dx, dy, dz, u, v, out) => {
    let r = 0.014, g = 0.018, b = 0.032;

    // Longitudinal dual ceiling linear white LED battens along Z
    const ceilMask = sstep(0.58, 0.76, dy);
    const batten = ceilMask * (1.0 - sstep(0.05, 0.13, Math.abs(Math.abs(dx) - 0.26)));
    // Structural dark concrete rib shadow modulation along Z
    const ribShadow = 0.55 + 0.45 * Math.pow(0.5 + 0.5 * Math.cos(dz * 16.0), 3.0);
    r += batten * 4.2 * ribShadow;
    g += batten * 4.5 * ribShadow;
    b += batten * 5.0 * ribShadow;

    // Left architectural haunch: electric cyan light strip; Right haunch: magenta-amber strip
    const haunchBand = Math.exp(-Math.pow((dy - 0.28) / 0.08, 2)) * sstep(0.32, 0.68, Math.abs(dx));
    const lowerCove = Math.exp(-Math.pow((dy - 0.05) / 0.04, 2)) * sstep(0.45, 0.80, Math.abs(dx));
    if (dx < 0) {
      r += (haunchBand * 0.35 + lowerCove * 0.2) * ribShadow;
      g += (haunchBand * 3.8 + lowerCove * 2.2) * ribShadow;
      b += (haunchBand * 6.0 + lowerCove * 3.8) * ribShadow;
    } else {
      r += (haunchBand * 5.2 + lowerCove * 3.2) * ribShadow;
      g += (haunchBand * 0.9 + lowerCove * 0.55) * ribShadow;
      b += (haunchBand * 2.8 + lowerCove * 1.4) * ribShadow;
    }

    if (dy < 0) {
      r *= 0.28; g *= 0.30; b *= 0.38;
    }
    out[0] = r; out[1] = g; out[2] = b;
  });

  const studio = pmrem.fromEquirectangular(studioRaw).texture;
  const sunset = pmrem.fromEquirectangular(sunsetRaw).texture;
  const neon = pmrem.fromEquirectangular(neonRaw).texture;

  studioRaw.dispose();
  sunsetRaw.dispose();
  neonRaw.dispose();

  return { studio, sunset, neon };
}

// ---------------------------------------------------------------------------
// Deep Soft Contact Shadow AO Plate (grounds tires & chassis on ALL 3 roads/floors!)
// ---------------------------------------------------------------------------
function createContactAOPlane() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 1024;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 1024, 1024);

  const toPxX = (x) => 512 + (x / 3.4) * 512;
  const toPxZ = (z) => 512 + (z / 3.4) * 512;

  ctx.save();
  ctx.translate(512, 512);
  ctx.scale(1.08, 2.25);
  const g1 = ctx.createRadialGradient(0, 0, 60, 0, 0, 240);
  g1.addColorStop(0.0, 'rgba(0,0,0,0.88)');
  g1.addColorStop(0.52, 'rgba(0,0,0,0.62)');
  g1.addColorStop(0.80, 'rgba(0,0,0,0.20)');
  g1.addColorStop(1.0, 'rgba(0,0,0,0.0)');
  ctx.fillStyle = g1;
  ctx.beginPath(); ctx.arc(0, 0, 240, 0, Math.PI * 2); ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(512, 512);
  ctx.scale(1.12, 2.42);
  const g2 = ctx.createRadialGradient(0, 0, 35, 0, 0, 155);
  g2.addColorStop(0.0, 'rgba(0,0,0,0.96)');
  g2.addColorStop(0.68, 'rgba(0,0,0,0.84)');
  g2.addColorStop(1.0, 'rgba(0,0,0,0.0)');
  ctx.fillStyle = g2;
  ctx.beginPath(); ctx.arc(0, 0, 155, 0, Math.PI * 2); ctx.fill();
  ctx.restore();

  const tires = [
    [-0.8252, +1.3952], [+0.8252, +1.3952],
    [-0.8220, -1.2217], [+0.8220, -1.2217],
  ];
  for (const [tx, tz] of tires) {
    ctx.save();
    ctx.translate(toPxX(tx), toPxZ(tz));
    ctx.scale(0.83, 1.12);
    const gt = ctx.createRadialGradient(0, 0, 6, 0, 0, 56);
    gt.addColorStop(0.0, 'rgba(0,0,0,0.98)');
    gt.addColorStop(0.55, 'rgba(0,0,0,0.75)');
    gt.addColorStop(1.0, 'rgba(0,0,0,0.0)');
    ctx.fillStyle = gt;
    ctx.beginPath(); ctx.arc(0, 0, 56, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshBasicNodeMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    opacity: 0.94,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(6.8, 6.8), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.003;
  mesh.renderOrder = 3;
  return mesh;
}

// Helper for deterministic pseudo-random terrain sculpting
function hash2(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function smoothNoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}
function fbm2(x, z) {
  return smoothNoise(x, z) * 0.55 + smoothNoise(x * 2.1, z * 2.1) * 0.28 + smoothNoise(x * 4.3, z * 4.3) * 0.17;
}

// ---------------------------------------------------------------------------
// Main 3-Scene Showroom Environment & Lighting Controller
// ---------------------------------------------------------------------------
export function createShowroomEnvironments(renderer, scene) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envMaps = generateHDRTextures(pmrem);

  // Shared top-level PlanarReflection target (sampled uniquely by Studio Floor, Sunset Road, & Neon Wet Asphalt!)
  const planarRefl = new PlanarReflection(renderer, {
    size: 768,
    type: THREE.HalfFloatType,
  });

  const uTime = uniform(0.0);
  const uSunDir = uniform(SUNSET_BASE_SUN.clone());

  // Shared Contact Shadow AO Plate (sits flush on each scene's road/floor at Y = 0.003)
  const aoPlane = createContactAOPlane();
  scene.add(aoPlane);

  // -------------------------------------------------------------------------
  // Real Lights (Synchronized with Environment Mode & Light Sweep Angle)
  // -------------------------------------------------------------------------
  const lightRig = new THREE.Group();
  scene.add(lightRig);

  const keyLight = new THREE.DirectionalLight(0xf8fbff, 1.45);
  keyLight.position.set(5.4, 7.2, 5.2);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.camera.near = 1.0;
  keyLight.shadow.camera.far = 28.0;
  keyLight.shadow.camera.left = -4.5;
  keyLight.shadow.camera.right = 4.5;
  keyLight.shadow.camera.top = 4.5;
  keyLight.shadow.camera.bottom = -4.5;
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.022;
  lightRig.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0xa8c8f5, 0.85);
  rimLight.position.set(-6.4, 6.8, -1.8);
  lightRig.add(rimLight);

  const hemiLight = new THREE.HemisphereLight(0xb8c6da, 0x161922, 0.28);
  scene.add(hemiLight);

  // Car Headlight Ground Beams + Subtle Rear Neon Wet Bounce
  const headSpotL = new THREE.SpotLight(0xeef6ff, 4.0, 22, Math.PI / 5.2, 0.68, 1.6);
  headSpotL.position.set(-0.74, 0.565, 2.145);
  headSpotL.target.position.set(-0.85, 0.0, 12.5);
  scene.add(headSpotL, headSpotL.target);

  const headSpotR = new THREE.SpotLight(0xeef6ff, 4.0, 22, Math.PI / 5.2, 0.68, 1.6);
  headSpotR.position.set(0.74, 0.565, 2.145);
  headSpotR.target.position.set(0.85, 0.0, 12.5);
  scene.add(headSpotR, headSpotR.target);

  const tailGlow = new THREE.PointLight(0xff1c14, 0.0, 4.5, 1.8);
  tailGlow.position.set(0.0, 0.56, -2.75);
  scene.add(tailGlow);

  // =========================================================================
  // SCENE 1: 蜂窝精洗影棚 (LUXURY HEX DETAILING STUDIO)
  // =========================================================================
  const studioRoot = new THREE.Group();
  scene.add(studioRoot);

  // 1A. Dedicated Polished Dark Epoxy Studio Floor (ONLY visible in Studio mode!)
  const studioFloorMat = new THREE.MeshPhysicalNodeMaterial({
    metalness: 0.06,
    clearcoat: 0.26,
    clearcoatRoughness: 0.26,
    envMapIntensity: 0.44,
  });
  const stNoise = mx_fractal_noise_float(positionWorld.xz.mul(1.35));
  const stMicro = mx_fractal_noise_float(positionWorld.xz.mul(18.0));
  const stRipple = vec2(stNoise, stMicro).mul(0.0016);
  const stRefl = planarReflectionSample(planarRefl, stRipple).color.rgb;
  const stDist = length(positionWorld.xz);
  const stFade = float(1.0).sub(smoothstep(4.2, 17.5, stDist));
  const stNdotV = abs(dot(normalView.normalize(), positionViewDirection.normalize())).clamp(0.0, 1.0);
  const stFresnel = float(0.22).add(pow(float(1.0).sub(stNdotV), 2.8).mul(0.78));
  // Architectural brushed-steel turntable inlay ring + subtle floor grid joints
  const stRing = smoothstep(0.036, 0.0, abs(stDist.sub(3.85))).mul(0.11);
  const stOuterRing = smoothstep(0.045, 0.0, abs(stDist.sub(7.4))).mul(0.045);

  studioFloorMat.roughnessNode = float(0.16).add(stNoise.mul(0.035)).add(stMicro.mul(0.016)).clamp(0.08, 0.42);
  studioFloorMat.colorNode = vec3(0.052, 0.058, 0.072).mul(float(0.68).add(stFade.mul(0.38))).add(vec3(stRing.add(stOuterRing)));
  studioFloorMat.emissiveNode = stRefl.mul(0.26).mul(stFresnel).mul(stFade.mul(0.84).add(0.16));

  const studioFloor = new THREE.Mesh(new THREE.CircleGeometry(30, 72), studioFloorMat);
  studioFloor.rotation.x = -Math.PI / 2;
  studioFloor.receiveShadow = true;
  studioRoot.add(studioFloor);

  // 1B. Rotating Overhead Hexagonal Honeycomb LED Ceiling Rig + Structural Space-Frame Truss
  const studioCeilingRig = new THREE.Group();
  lightRig.add(studioCeilingRig);

  const hexLedMat = new THREE.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.2 });
  hexLedMat.emissiveNode = vec3(2.8, 2.95, 3.25);

  const trussMat = new THREE.MeshStandardNodeMaterial({
    color: 0x11141b,
    metalness: 0.78,
    roughness: 0.36,
  });

  const hexR = 0.68;
  const tubeGeo = new THREE.BoxGeometry(hexR * 0.96, 0.036, 0.045);
  const dxStep = hexR * 1.5;
  const dzStep = hexR * Math.sqrt(3);
  const hexMatrices = [];
  const tmpM = new THREE.Matrix4();
  const tmpQ = new THREE.Quaternion();
  const tmpP = new THREE.Vector3();
  const tmpS = new THREE.Vector3(1, 1, 1);

  for (let col = -2; col <= 2; col++) {
    for (let row = -2; row <= 2; row++) {
      const cx = col * dxStep;
      const cz = row * dzStep + (Math.abs(col) % 2 === 1 ? dzStep * 0.5 : 0);
      if (Math.abs(cx) > 2.6 || Math.abs(cz) > 3.6) continue;
      for (let edge = 0; edge < 6; edge++) {
        const a = (edge + 0.5) * Math.PI / 3;
        tmpP.set(cx + Math.cos(a) * (hexR * 0.866), 3.68, cz + Math.sin(a) * (hexR * 0.866));
        tmpQ.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -a + Math.PI / 2);
        hexMatrices.push(new THREE.Matrix4().compose(tmpP, tmpQ, tmpS));
      }
    }
  }
  const hexInst = new THREE.InstancedMesh(tubeGeo, hexLedMat, hexMatrices.length);
  hexMatrices.forEach((m, i) => hexInst.setMatrixAt(i, m));
  studioCeilingRig.add(hexInst);

  // Heavy anodized black structural truss perimeter + cross-beams + suspension rods
  for (const sx of [-2.82, 0.0, 2.82]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.12, 8.0), trussMat);
    beam.position.set(sx, 3.80, 0);
    studioCeilingRig.add(beam);
  }
  for (const sz of [-3.95, -1.95, 0.0, 1.95, 3.95]) {
    const cross = new THREE.Mesh(new THREE.BoxGeometry(5.75, 0.09, 0.09), trussMat);
    cross.position.set(0, 3.82, sz);
    studioCeilingRig.add(cross);
  }
  for (const sx of [-2.75, 2.75]) {
    for (const sz of [-3.85, 0.0, 3.85]) {
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 3.2, 8), trussMat);
      rod.position.set(sx, 5.42, sz);
      studioCeilingRig.add(rod);
    }
  }

  // 1C. Architectural Gallery Light-Slot Columns + Pleated Showroom Drapery Backdrop
  const pillarMat = new THREE.MeshStandardNodeMaterial({ color: 0x12161e, metalness: 0.45, roughness: 0.55 });
  const pillarSlotMat = new THREE.MeshStandardNodeMaterial({ color: 0xdceeff, roughness: 0.15 });
  pillarSlotMat.emissiveNode = vec3(1.15, 1.28, 1.52);

  const pilCount = 10;
  const pilBodyGeo = new THREE.BoxGeometry(0.55, 7.6, 0.36);
  const pilLightGeo = new THREE.BoxGeometry(0.055, 6.2, 0.04);
  const pilBodyInst = new THREE.InstancedMesh(pilBodyGeo, pillarMat, pilCount);
  const pilLightInst = new THREE.InstancedMesh(pilLightGeo, pillarSlotMat, pilCount);

  for (let i = 0; i < pilCount; i++) {
    const ang = (i / pilCount) * Math.PI * 2 + 0.46;
    const rad = 14.2;
    const px = Math.cos(ang) * rad;
    const pz = Math.sin(ang) * rad;
    tmpQ.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -ang + Math.PI / 2);
    tmpP.set(px, 3.8, pz);
    pilBodyInst.setMatrixAt(i, tmpM.compose(tmpP, tmpQ, tmpS));

    tmpP.set(Math.cos(ang) * (rad - 0.19), 3.3, Math.sin(ang) * (rad - 0.19));
    pilLightInst.setMatrixAt(i, tmpM.compose(tmpP, tmpQ, tmpS));
  }
  studioRoot.add(pilBodyInst, pilLightInst);

  // Subtle floor-base plinth wall ring & pleated acoustic studio curtain
  const plinthMat = new THREE.MeshStandardNodeMaterial({ color: 0x0d1017, metalness: 0.35, roughness: 0.65 });
  const plinthRing = new THREE.Mesh(new THREE.CylinderGeometry(16.8, 16.8, 0.45, 64, 1, true), plinthMat);
  plinthRing.material.side = THREE.BackSide;
  plinthRing.position.y = 0.22;
  studioRoot.add(plinthRing);

  const cycMat = new THREE.MeshStandardNodeMaterial({
    roughness: 0.90,
    metalness: 0.04,
    side: THREE.BackSide,
  });
  const cycAngle = atan(positionWorld.x, positionWorld.z);
  // Fabric gathers with finer folds near the lower hem. The offset varies with height.
  const phase = cycAngle.mul(238).add(sin(cycAngle.mul(41)).mul(1.35))
    .add(sin(cycAngle.mul(73).add(positionWorld.y.mul(0.55))).mul(0.40));
  const pleat = sin(phase).mul(0.32).add(sin(phase.mul(2.0)).mul(0.13))
    .add(sin(cycAngle.mul(81)).mul(0.12)).add(0.5).clamp(0,1);
  const wash = smoothstep(0, 3.1, positionWorld.y).mul(float(1).sub(smoothstep(4.5, 9.5, positionWorld.y)));
  const softbox = cos(cycAngle.mul(7).add(1.35)).mul(0.18).add(0.82);
  const fabric = mix(vec3(0.054,0.062,0.077), vec3(0.16,0.18,0.22), pleat);
  cycMat.colorNode = fabric;
  cycMat.emissiveNode = fabric.mul(wash.mul(0.62).add(0.15)).mul(softbox);
  const cycDome = new THREE.Mesh(new THREE.SphereGeometry(20.5, 64, 24, 0, Math.PI * 2, 0, Math.PI * 0.52), cycMat);
  studioRoot.add(cycDome);

  // =========================================================================
  // SCENE 2: 黄金落日海岸公路 (GOLDEN SUNSET COASTAL HIGHWAY + DYNAMIC 3D OCEAN)
  // =========================================================================
  const sunsetRoot = new THREE.Group();
  sunsetRoot.visible = false;
  scene.add(sunsetRoot);

  // 2A. Dedicated Coastal Cliffside Asphalt Highway + Scenic Overlook Turnout (Y = 0.000!)
  // Spans X in [-5.8, +7.6], Z in [-90, +90] -> tires & AO sit 100% flush on real asphalt!
  const sunsetRoadMat = new THREE.MeshPhysicalNodeMaterial({
    metalness: 0.04,
    clearcoat: 0.08,
    clearcoatRoughness: 0.45,
    envMapIntensity: 0.65,
  });
  const asphCoarse = mx_fractal_noise_float(positionWorld.xz.mul(1.8));
  const asphFine = mx_fractal_noise_float(positionWorld.xz.mul(24.0));
  const asphWear = mx_fractal_noise_float(positionWorld.xz.mul(vec2(0.18, 0.45)));

  // Authentic asphalt base with sunlit warm-slate aggregate variation
  const asphBase = mix(vec3(0.068, 0.066, 0.070), vec3(0.118, 0.112, 0.116), asphFine.mul(0.5).add(0.5));
  const asphPatched = asphBase.mul(float(0.84).add(asphWear.mul(0.18)));

  // Road markings: solid white ocean-side overlook edge (X = -3.35), double amber center line (X = +2.35), solid white inland edge (X = +6.35)
  const lineOceanEdge = smoothstep(0.085, 0.045, abs(positionWorld.x.add(3.35)));
  const lineInlandEdge = smoothstep(0.085, 0.045, abs(positionWorld.x.sub(6.35)));
  // Dashed scenic bay divider along X = +2.15
  const dashMask = smoothstep(0.38, 0.44, sin(positionWorld.z.mul(0.75)));
  const lineCenterA = smoothstep(0.065, 0.032, abs(positionWorld.x.sub(2.05))).mul(dashMask);
  const lineCenterB = smoothstep(0.065, 0.032, abs(positionWorld.x.sub(2.26)));

  const paintWear = float(0.72).add(asphFine.mul(0.28)).clamp(0.45, 1.0);
  let roadCol = mix(asphPatched, vec3(0.72, 0.70, 0.66), max(lineOceanEdge, lineInlandEdge).mul(0.82).mul(paintWear));
  roadCol = mix(roadCol, vec3(0.86, 0.56, 0.12), max(lineCenterA, lineCenterB).mul(0.88).mul(paintWear));

  // Subtle low-angle golden grazing reflection on warm asphalt (NO mirror floor look!)
  const srNdotV = abs(dot(normalView.normalize(), positionViewDirection.normalize())).clamp(0.0, 1.0);
  const srFresnel = pow(float(1.0).sub(srNdotV), 3.6);
  const srRefl = planarReflectionSample(planarRefl, vec2(asphCoarse, asphFine).mul(0.005)).color.rgb;
  const tireTrackSheen = smoothstep(0.55, 0.0, abs(positionWorld.x.sub(0.0))).mul(0.10);

  sunsetRoadMat.colorNode = roadCol;
  sunsetRoadMat.roughnessNode = float(0.68).add(asphFine.mul(0.12)).sub(tireTrackSheen).clamp(0.38, 0.88);
  sunsetRoadMat.emissiveNode = srRefl.mul(srFresnel).mul(0.18).mul(float(1.0).sub(smoothstep(18.0, 58.0, length(positionWorld.xz))));

  const sunsetRoadMesh = new THREE.Mesh(new THREE.PlaneGeometry(13.6, 180, 1, 1), sunsetRoadMat);
  sunsetRoadMesh.rotation.x = -Math.PI / 2;
  sunsetRoadMesh.position.set(0.9, 0.0, 0.0);
  sunsetRoadMesh.receiveShadow = true;
  sunsetRoot.add(sunsetRoadMesh);

  // 2B. Concrete Coastal Curbs & Ocean-Side Architectural Steel Guardrail (InstancedMesh)
  const concreteMat = new THREE.MeshStandardNodeMaterial({ color: 0x5c5752, roughness: 0.88, metalness: 0.04 });
  const curbOcean = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.22, 180), concreteMat);
  curbOcean.position.set(-5.72, 0.08, 0);
  curbOcean.receiveShadow = true;
  const curbCliff = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.24, 180), concreteMat);
  curbCliff.position.set(7.45, 0.09, 0);
  curbCliff.receiveShadow = true;
  sunsetRoot.add(curbOcean, curbCliff);

  // Galvanized steel coastal guardrail along ocean cliff edge (X = -5.65)
  const steelMat = new THREE.MeshPhysicalNodeMaterial({ color: 0x8e9399, metalness: 0.82, roughness: 0.36 });
  const railUpper = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.14, 180), steelMat);
  railUpper.position.set(-5.60, 0.68, 0);
  const railLower = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.09, 180), steelMat);
  railLower.position.set(-5.60, 0.42, 0);
  sunsetRoot.add(railUpper, railLower);

  const postCount = 64;
  const postGeo = new THREE.BoxGeometry(0.09, 0.82, 0.09);
  const postInst = new THREE.InstancedMesh(postGeo, steelMat, postCount);
  const studMat = new THREE.MeshStandardNodeMaterial({ color: 0xffaa22, roughness: 0.2 });
  studMat.emissiveNode = vec3(1.8, 0.72, 0.08);
  const studGeo = new THREE.BoxGeometry(0.03, 0.06, 0.06);
  const studInst = new THREE.InstancedMesh(studGeo, studMat, postCount);

  for (let i = 0; i < postCount; i++) {
    const z = -82 + i * 2.6;
    tmpP.set(-5.68, 0.41, z);
    tmpQ.identity();
    postInst.setMatrixAt(i, tmpM.compose(tmpP, tmpQ, tmpS));
    tmpP.set(-5.53, 0.68, z);
    studInst.setMatrixAt(i, tmpM.compose(tmpP, tmpQ, tmpS));
  }
  sunsetRoot.add(postInst, studInst);

  // 2C. Sculpted Coastal Cliff Drop-Off (Ocean Side X < -5.8 -> down to Sea Level Y = -5.4)
  //     + Towering Inland Basalt/Sandstone Rock Cliff (X > +7.4 -> up to Y = +17m)
  const rockMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.90, metalness: 0.05 });
  const rockN = mx_fractal_noise_float(positionWorld.mul(vec3(0.32, 0.65, 0.32)));
  const rockStrata = sin(positionWorld.y.mul(2.4).add(rockN.mul(3.0))).mul(0.5).add(0.5);
  rockMat.colorNode = mix(vec3(0.11, 0.09, 0.085), vec3(0.28, 0.21, 0.165), rockStrata.mul(0.65).add(rockN.mul(0.2).add(0.2)));

  // Ocean-side rocky embankment plunging from road curb down into the sea
  const dropGeo = new THREE.PlaneGeometry(14, 180, 14, 64);
  dropGeo.rotateX(-Math.PI / 2);
  const dPos = dropGeo.attributes.position;
  for (let i = 0; i < dPos.count; i++) {
    const lx = dPos.getX(i); // -7..+7
    const lz = dPos.getZ(i);
    const t = (7.0 - lx) / 14.0; // 0 at road curb (-5.8), 1 at sea floor (-19.8)
    const wx = -5.85 - t * 14.0;
    const rugged = (fbm2(wx * 0.22, lz * 0.16) - 0.5) * 1.45 * Math.sin(t * Math.PI);
    const wy = -0.05 - Math.pow(t, 1.15) * 6.4 + rugged;
    dPos.setXYZ(i, wx, wy, lz);
  }
  dropGeo.computeVertexNormals();
  const dropMesh = new THREE.Mesh(dropGeo, rockMat);
  dropMesh.receiveShadow = true;
  sunsetRoot.add(dropMesh);

  // Inland cliffside rock wall rising safely beyond X = +7.55 (never obstructing Side camera at X = +5.95!)
  const cliffGeo = new THREE.PlaneGeometry(24, 180, 22, 68);
  cliffGeo.rotateX(-Math.PI / 2);
  const cPos = cliffGeo.attributes.position;
  for (let i = 0; i < cPos.count; i++) {
    const lx = cPos.getX(i); // -12..+12
    const lz = cPos.getZ(i);
    const t = (lx + 12.0) / 24.0; // 0 at road curb (+7.55), 1 inland (+31.5)
    const wx = 7.55 + t * 24.0;
    const ridge = fbm2(wx * 0.12, lz * 0.08) * 9.5 + fbm2(wx * 0.35, lz * 0.28) * 2.8;
    const wy = -0.04 + Math.pow(t, 0.78) * (10.5 + ridge);
    cPos.setXYZ(i, wx, wy, lz);
  }
  cliffGeo.computeVertexNormals();
  const cliffMesh = new THREE.Mesh(cliffGeo, rockMat);
  cliffMesh.receiveShadow = true;
  sunsetRoot.add(cliffMesh);

  // 2D. Dynamic Animated 3D Coastal Ocean with Sunset Golden Shimmer Path!
  const seaMat = new THREE.MeshBasicNodeMaterial({ fog: true });
  const swXZ = positionWorld.xz;
  // Multi-directional animated capillary & swell wave slopes
  const w1 = sin(swXZ.x.mul(0.55).add(swXZ.y.mul(0.24)).add(uTime.mul(1.35)));
  const w2 = cos(swXZ.x.mul(0.32).sub(swXZ.y.mul(0.68)).add(uTime.mul(1.05)));
  const w3 = sin(swXZ.x.mul(1.65).add(swXZ.y.mul(1.25)).sub(uTime.mul(2.15)));
  const w4 = mx_fractal_noise_float(swXZ.mul(0.22).add(vec2(uTime.mul(0.08), uTime.mul(-0.05))));

  const waveNx = w1.mul(0.075).add(w3.mul(0.032)).add(w4.mul(0.06));
  const waveNz = w2.mul(0.075).sub(w3.mul(0.028)).add(w4.mul(0.05));
  const waveN = vec3(waveNx, float(1.0), waveNz).normalize();

  // Exact world view vector from ocean surface to active camera (true physical GGX sun shimmer path!)
  const toCamW = cameraPosition.sub(positionWorld).normalize();
  const seaNoV = abs(dot(waveN, toCamW)).clamp(0.04, 1.0);
  const seaFresnel = float(0.04).add(pow(float(1.0).sub(seaNoV), 4.2).mul(0.96));

  // Sun reflection shimmer glitter path along -X / -Z sunset horizon!
  const halfVec = uSunDir.add(toCamW).normalize();
  const specWide = pow(dot(waveN, halfVec).clamp(0.0, 1.0), 32.0);
  const specSparkle = pow(dot(waveN, halfVec).clamp(0.0, 1.0), 220.0);

  const deepSeaCol = vec3(0.018, 0.052, 0.095);
  const skyReflCol = mix(vec3(0.18, 0.24, 0.38), vec3(0.88, 0.44, 0.22), pow(dot(vec3(waveNx, 0.1, waveNz).normalize(), uSunDir).clamp(0.0, 1.0), 1.8));
  // Subtle shoreline surf foam band hugging the rocky cliff drop-off around X = -14..-18m
  const shoreFoam = smoothstep(-21.0, -14.5, positionWorld.x).mul(smoothstep(-10.5, -14.0, positionWorld.x))
    .mul(smoothstep(0.25, 0.85, sin(positionWorld.x.mul(1.8).add(uTime.mul(1.6)).add(w4.mul(3.0))).mul(0.5).add(0.5)))
    .mul(0.45);

  const seaFinal = mix(deepSeaCol, skyReflCol, seaFresnel)
    .add(vec3(1.45, 0.72, 0.28).mul(specWide).mul(0.85))
    .add(vec3(3.2, 2.0, 0.95).mul(specSparkle).mul(1.35))
    .add(vec3(0.75, 0.68, 0.62).mul(shoreFoam));
  seaMat.colorNode = seaFinal;

  const seaMesh = new THREE.Mesh(new THREE.PlaneGeometry(420, 440, 1, 1), seaMat);
  seaMesh.rotation.x = -Math.PI / 2;
  seaMesh.position.set(-215, -5.2, 0);
  sunsetRoot.add(seaMesh);

  // 2E. Layered Distant Bay Mountain Headlands (curved silhouettes across ocean horizon)
  const headlandMat = new THREE.MeshBasicNodeMaterial({ fog: true });
  const hElev = smoothstep(-4.0, 26.0, positionWorld.y);
  headlandMat.colorNode = mix(vec3(0.11, 0.075, 0.105), vec3(0.24, 0.14, 0.16), hElev);

  function buildHeadlandRidge(radius, angStart, angEnd, heightMax, seedOff) {
    const segs = 72;
    const geo = new THREE.BufferGeometry();
    const verts = [];
    const indices = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const a = angStart + (angEnd - angStart) * t;
      const envelope = Math.sin(t * Math.PI);
      const h = -5.5 + (heightMax * Math.pow(envelope, 0.72) * (0.45 + 0.55 * fbm2(t * 6.5 + seedOff, seedOff * 1.7)));
      const x = Math.cos(a) * radius;
      const z = Math.sin(a) * radius;
      verts.push(x, -6.5, z);
      verts.push(x, h, z);
      if (i < segs) {
        const k = i * 2;
        indices.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
      }
    }
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return new THREE.Mesh(geo, headlandMat);
  }
  // Distant layered headlands framing the sunset ocean bay on -X / -Z and -X / +Z
  sunsetRoot.add(buildHeadlandRidge(165, Math.PI * 0.72, Math.PI * 1.38, 28, 1.3));
  sunsetRoot.add(buildHeadlandRidge(132, Math.PI * 1.12, Math.PI * 1.62, 22, 4.7));
  sunsetRoot.add(buildHeadlandRidge(145, Math.PI * 0.42, Math.PI * 0.88, 19, 8.2));

  // 2F. Physical Rayleigh + Mie Atmospheric Sunset Sky Dome (fog: false!)
  const skyMat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
  const skyDir = positionWorld.normalize();
  const skyUp = skyDir.y.clamp(0.0, 1.0);
  const sDot = dot(skyDir, uSunDir).clamp(0.0, 1.0);

  const zenithCol = vec3(0.042, 0.082, 0.215);
  const midCol = vec3(0.38, 0.19, 0.26);
  const horizonCol = vec3(1.08, 0.46, 0.17);
  const skyGrad = mix(
    mix(horizonCol, midCol, smoothstep(0.0, 0.24, skyUp)),
    zenithCol,
    smoothstep(0.16, 0.74, skyUp)
  );
  // Subtle backlit sunset cirrus cloud streaks
  const cloudCoord = skyDir.xz.div(skyUp.add(0.18)).mul(1.8);
  const cirrus = mx_fractal_noise_float(cloudCoord.add(vec2(uTime.mul(0.008), 0.0))).mul(0.5).add(0.5);
  const cloudMask = smoothstep(0.46, 0.82, cirrus).mul(smoothstep(0.04, 0.22, skyUp)).mul(float(1.0).sub(smoothstep(0.35, 0.72, skyUp)));
  const cloudCol = mix(vec3(0.52, 0.26, 0.30), vec3(1.35, 0.68, 0.28), pow(sDot, 2.2));

  const mieGlow = vec3(1.08, 0.48, 0.17).mul(pow(sDot, 5.2)).mul(float(1.0).sub(smoothstep(0.0, 0.50, skyUp)));
  const sunCore = vec3(2.5, 1.72, 0.90).mul(smoothstep(0.9968, 0.9993, sDot));
  skyMat.colorNode = mix(skyGrad, cloudCol, cloudMask.mul(0.55)).add(mieGlow).add(sunCore);

  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(260, 48, 28), skyMat);
  sunsetRoot.add(skyDome);

  // =========================================================================
  // SCENE 3: 暗夜霓虹城市隧道 (ARCHITECTURAL NEON TUNNEL + RAIN-WET PUDDLE ASPHALT)
  // =========================================================================
  const neonRoot = new THREE.Group();
  neonRoot.visible = false;
  scene.add(neonRoot);

  // 3A. Dedicated Rain-Wet Puddle Asphalt Roadway (Y = 0.000!)
  // Organic puddle mask contrasts mirror-like rainwater reflections against damp coarse asphalt!
  const neonRoadMat = new THREE.MeshPhysicalNodeMaterial({
    metalness: 0.08,
    clearcoat: 0.35,
    envMapIntensity: 0.23,
  });
  const nPuddleNoise = mx_fractal_noise_float(positionWorld.xz.mul(vec2(0.34, 0.26)).add(vec2(2.3, -1.7)));
  const nPuddleDetail = mx_fractal_noise_float(positionWorld.xz.mul(1.1));
  const puddleMask = smoothstep(0.04, 0.34, nPuddleNoise.add(nPuddleDetail.mul(0.22)));
  const nAsphGrain = mx_fractal_noise_float(positionWorld.xz.mul(26.0));

  // Crisp reflections inside puddles (minimal distortion), heavily diffused on damp asphalt
  const nRipple = vec2(nAsphGrain, nPuddleDetail).mul(mix(float(0.012), float(0.0014), puddleMask));
  const nRefl = planarReflectionSample(planarRefl, nRipple).color.rgb;
  const nNdotV = abs(dot(normalView.normalize(), positionViewDirection.normalize())).clamp(0.0, 1.0);
  const nFresnel = float(0.18).add(pow(float(1.0).sub(nNdotV), 3.0).mul(0.82));

  // Wet dark urban tunnel asphalt + crisp road lane stripes (center double yellow + outer lane dashed white)
  const dampAsph = mix(vec3(0.022, 0.025, 0.032), vec3(0.042, 0.046, 0.056), nAsphGrain.mul(0.5).add(0.5));
  const wetDark = dampAsph.mul(mix(float(1.0), float(0.45), puddleMask)); // standing water darkens asphalt!

  const tDash = smoothstep(0.25, 0.32, sin(positionWorld.z.mul(0.95)));
  const tLaneL = smoothstep(0.075, 0.04, abs(positionWorld.x.add(3.65))).mul(tDash);
  const tLaneR = smoothstep(0.075, 0.04, abs(positionWorld.x.sub(3.65))).mul(tDash);
  const tEdgeL = smoothstep(0.08, 0.04, abs(positionWorld.x.add(6.05)));
  const tEdgeR = smoothstep(0.08, 0.04, abs(positionWorld.x.sub(6.05)));

  let tRoadCol = mix(wetDark, vec3(0.55, 0.58, 0.64), max(tLaneL, tLaneR).mul(0.75));
  tRoadCol = mix(tRoadCol, vec3(0.75, 0.48, 0.12), max(tEdgeL, tEdgeR).mul(0.82));

  neonRoadMat.colorNode = tRoadCol;
  neonRoadMat.roughnessNode = mix(float(0.52).add(nAsphGrain.mul(0.10)), float(0.04), puddleMask).clamp(0.03, 0.72);
  neonRoadMat.clearcoatRoughnessNode = mix(float(0.42), float(0.03), puddleMask);
  // Puddles reflect brilliantly (0.68), damp asphalt holds subtle diffuse sheen (0.14)!
  const puddleReflGain = mix(float(0.14), float(0.68), puddleMask);
  neonRoadMat.emissiveNode = nRefl.mul(puddleReflGain).mul(nFresnel);

  const neonRoadMesh = new THREE.Mesh(new THREE.PlaneGeometry(14.8, 160), neonRoadMat);
  neonRoadMesh.rotation.x = -Math.PI / 2;
  neonRoadMesh.receiveShadow = true;
  neonRoot.add(neonRoadMesh);

  // 3B. Heavy Architectural Concrete & Acoustic-Panel City Tunnel Enclosure
  //     Clear span X in [-7.35, +7.35], ceiling height Y = 5.45m (cameras fit safely inside!)
  const tunWallMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.76, metalness: 0.25 });
  const panelGroove = smoothstep(0.92, 0.99, abs(sin(positionWorld.z.mul(1.8))));
  const wallSeamH = smoothstep(0.95, 0.995, abs(sin(positionWorld.y.mul(2.8))));
  tunWallMat.colorNode = mix(vec3(0.042, 0.046, 0.058), vec3(0.018, 0.020, 0.026), max(panelGroove, wallSeamH));

  const tunConcreteMat = new THREE.MeshStandardNodeMaterial({ color: 0x161922, roughness: 0.85, metalness: 0.12 });
  const tunSteelMat = new THREE.MeshStandardNodeMaterial({ color: 0x1e232e, roughness: 0.42, metalness: 0.78 });

  // Continuous side walls, chamfered upper haunches, and coffered ceiling deck
  const sideWallGeo = new THREE.BoxGeometry(0.35, 3.6, 160);
  const wallL = new THREE.Mesh(sideWallGeo, tunWallMat);
  wallL.position.set(-7.52, 1.8, 0);
  const wallR = new THREE.Mesh(sideWallGeo, tunWallMat);
  wallR.position.set(+7.52, 1.8, 0);

  const haunchGeo = new THREE.BoxGeometry(0.35, 2.75, 160);
  const haunchL = new THREE.Mesh(haunchGeo, tunConcreteMat);
  haunchL.position.set(-6.45, 4.55, 0);
  haunchL.rotation.z = -Math.PI * 0.24;
  const haunchR = new THREE.Mesh(haunchGeo, tunConcreteMat);
  haunchR.position.set(+6.45, 4.55, 0);
  haunchR.rotation.z = Math.PI * 0.24;

  const ceilingDeck = new THREE.Mesh(new THREE.BoxGeometry(11.6, 0.4, 160), tunConcreteMat);
  ceilingDeck.position.set(0, 5.65, 0);
  neonRoot.add(wallL, wallR, haunchL, haunchR, ceilingDeck);

  // Raised Concrete Maintenance Walkways / Sidewalks + Stainless Emergency Handrails
  const walkGeo = new THREE.BoxGeometry(1.05, 0.24, 160);
  const walkL = new THREE.Mesh(walkGeo, tunConcreteMat);
  walkL.position.set(-6.82, 0.12, 0);
  const walkR = new THREE.Mesh(walkGeo, tunConcreteMat);
  walkR.position.set(+6.82, 0.12, 0);

  const handRailGeo = new THREE.CylinderGeometry(0.025, 0.025, 160, 8);
  handRailGeo.rotateX(Math.PI / 2);
  const hrL = new THREE.Mesh(handRailGeo, tunSteelMat);
  hrL.position.set(-6.42, 1.05, 0);
  const hrR = new THREE.Mesh(handRailGeo, tunSteelMat);
  hrR.position.set(+6.42, 1.05, 0);
  neonRoot.add(walkL, walkR, hrL, hrR);

  // 3C. 20 Heavy Reinforced Portal Frame Ribs + Industrial Overhead Jet Ventilation Fans (InstancedMesh)
  const ribCount = 20;
  const colGeo = new THREE.BoxGeometry(0.46, 3.65, 0.52);
  const beamTopGeo = new THREE.BoxGeometry(11.6, 0.44, 0.54);
  const diagGeo = new THREE.BoxGeometry(0.44, 2.65, 0.52);

  const ribColInst = new THREE.InstancedMesh(colGeo, tunConcreteMat, ribCount * 2);
  const ribBeamInst = new THREE.InstancedMesh(beamTopGeo, tunConcreteMat, ribCount);
  const ribDiagInst = new THREE.InstancedMesh(diagGeo, tunConcreteMat, ribCount * 2);

  // Architectural Neon LED Lighting Materials
  const neonCyanMat = new THREE.MeshStandardNodeMaterial({ color: 0x00dcff, roughness: 0.1 });
  neonCyanMat.emissiveNode = vec3(0.22, 2.5, 4.4);

  const neonPinkMat = new THREE.MeshStandardNodeMaterial({ color: 0xff2c78, roughness: 0.1 });
  neonPinkMat.emissiveNode = vec3(4.2, 0.45, 1.65);

  const neonWhiteMat = new THREE.MeshStandardNodeMaterial({ color: 0xf4f8ff, roughness: 0.12 });
  neonWhiteMat.emissiveNode = vec3(2.8, 3.0, 3.35);

  const neonAmberMat = new THREE.MeshStandardNodeMaterial({ color: 0xff981a, roughness: 0.15 });
  neonAmberMat.emissiveNode = vec3(2.8, 1.2, 0.12);

  // Recessed LED accent strips inlaid into every portal rib (left cyan, right magenta, top dual linear battens!)
  const ribStripVGeo = new THREE.BoxGeometry(0.06, 2.35, 0.08);
  const ribStripCInst = new THREE.InstancedMesh(ribStripVGeo, neonCyanMat, ribCount);
  const ribStripMInst = new THREE.InstancedMesh(ribStripVGeo, neonPinkMat, ribCount);

  const battenGeo = new THREE.BoxGeometry(0.18, 0.06, 4.6);
  const battenInst = new THREE.InstancedMesh(battenGeo, neonWhiteMat, ribCount * 2);

  // Roadway cat's-eye amber reflective studs along both lane curbs
  const catEyeGeo = new THREE.BoxGeometry(0.08, 0.03, 0.12);
  const catEyeInst = new THREE.InstancedMesh(catEyeGeo, neonAmberMat, ribCount * 2);

  for (let i = 0; i < ribCount; i++) {
    const z = -72 + i * 7.4;
    tmpQ.identity();
    // Columns L/R
    tmpP.set(-7.18, 1.85, z); ribColInst.setMatrixAt(i * 2, tmpM.compose(tmpP, tmpQ, tmpS));
    tmpP.set(+7.18, 1.85, z); ribColInst.setMatrixAt(i * 2 + 1, tmpM.compose(tmpP, tmpQ, tmpS));
    // Ceiling structural beam
    tmpP.set(0, 5.26, z); ribBeamInst.setMatrixAt(i, tmpM.compose(tmpP, tmpQ, tmpS));
    // Chamfered diagonal haunches L/R
    tmpP.set(-6.28, 4.42, z);
    tmpQ.setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI * 0.24);
    ribDiagInst.setMatrixAt(i * 2, tmpM.compose(tmpP, tmpQ, tmpS));
    tmpP.set(+6.28, 4.42, z);
    tmpQ.setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI * 0.24);
    ribDiagInst.setMatrixAt(i * 2 + 1, tmpM.compose(tmpP, tmpQ, tmpS));

    // Inlaid diagonal neon accent strips on portal haunches
    tmpP.set(-6.08, 4.30, z);
    tmpQ.setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI * 0.24);
    ribStripCInst.setMatrixAt(i, tmpM.compose(tmpP, tmpQ, tmpS));
    tmpP.set(+6.08, 4.30, z);
    tmpQ.setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI * 0.24);
    ribStripMInst.setMatrixAt(i, tmpM.compose(tmpP, tmpQ, tmpS));

    // Dual overhead linear white LED ceiling battens between ribs
    tmpQ.identity();
    tmpP.set(-2.15, 5.42, z + 3.7); battenInst.setMatrixAt(i * 2, tmpM.compose(tmpP, tmpQ, tmpS));
    tmpP.set(+2.15, 5.42, z + 3.7); battenInst.setMatrixAt(i * 2 + 1, tmpM.compose(tmpP, tmpQ, tmpS));

    // Curb cat's-eye guide studs
    tmpP.set(-6.22, 0.02, z + 2.0); catEyeInst.setMatrixAt(i * 2, tmpM.compose(tmpP, tmpQ, tmpS));
    tmpP.set(+6.22, 0.02, z + 2.0); catEyeInst.setMatrixAt(i * 2 + 1, tmpM.compose(tmpP, tmpQ, tmpS));
  }
  neonRoot.add(ribColInst, ribBeamInst, ribDiagInst, ribStripCInst, ribStripMInst, battenInst, catEyeInst);

  // Continuous low curb cove neon light tubes (cyan left, magenta right)
  const coveGeo = new THREE.BoxGeometry(0.055, 0.045, 152);
  const coveL = new THREE.Mesh(coveGeo, neonCyanMat);
  coveL.position.set(-6.32, 0.27, 0);
  const coveR = new THREE.Mesh(coveGeo, neonPinkMat);
  coveR.position.set(+6.32, 0.27, 0);
  neonRoot.add(coveL, coveR);

  // Industrial Overhead Tunnel Jet Ventilation Fans (every 22m!)
  const fanGeo = new THREE.CylinderGeometry(0.42, 0.42, 1.85, 18, 1, true);
  fanGeo.rotateX(Math.PI / 2);
  const fanMat = new THREE.MeshStandardNodeMaterial({ color: 0x202530, metalness: 0.8, roughness: 0.35, side: THREE.DoubleSide });
  const fanZs = [-52, -30, -8, 14, 36];
  const fanInst = new THREE.InstancedMesh(fanGeo, fanMat, fanZs.length * 2);
  fanZs.forEach((fz, idx) => {
    tmpQ.identity();
    tmpP.set(-1.05, 4.78, fz); fanInst.setMatrixAt(idx * 2, tmpM.compose(tmpP, tmpQ, tmpS));
    tmpP.set(+1.05, 4.78, fz); fanInst.setMatrixAt(idx * 2 + 1, tmpM.compose(tmpP, tmpQ, tmpS));
  });
  neonRoot.add(fanInst);

  // Neon Tunnel Local Accent Lights (soft wide atmospheric cyan/magenta fill without pinpoint glare!)
  const neonPtL = new THREE.PointLight(0x14c6ff, 4.2, 22, 1.5);
  neonPtL.position.set(-5.8, 3.6, 3.2);
  scene.add(neonPtL);

  const neonPtR = new THREE.PointLight(0xff2e84, 3.6, 22, 1.5);
  neonPtR.position.set(+5.8, 3.6, -3.2);
  scene.add(neonPtR);

  // =========================================================================
  // Environment Mode Switching, Light Sweep & Per-Frame Reflection/Wave Update
  // =========================================================================
  let currentMode = 'studio';
  let currentAngle = 0.0;
  let lightsEnabled = true;

  function setMode(mode) {
    if (!ENV_MODES[mode]) return;
    // Keep the light layout constant so the car shaders are reusable on scene changes.
    neonPtL.intensity = mode === 'neon' ? 4.2 : 0;
    neonPtR.intensity = mode === 'neon' ? 3.6 : 0;
    currentMode = mode;
    const cfg = ENV_MODES[mode];

    scene.environment = envMaps[mode];
    scene.environmentIntensity = cfg.envIntensity;
    scene.background = new THREE.Color(cfg.bgHex);
    scene.fog = new THREE.Fog(cfg.fogHex, cfg.fogNear, cfg.fogFar);
    renderer.toneMappingExposure = cfg.exposure;

    // Strictly isolate each complete 3D environment & its dedicated floor!
    studioRoot.visible = mode === 'studio';
    studioCeilingRig.visible = mode === 'studio';
    sunsetRoot.visible = mode === 'sunset';
    neonRoot.visible = mode === 'neon';

    if (mode === 'studio') {
      keyLight.color.setHex(0xf8fbff);
      keyLight.intensity = 1.48;
      keyLight.position.set(5.4, 7.2, 5.2);
      rimLight.color.setHex(0xa8c8f5);
      rimLight.intensity = 0.85;
      rimLight.position.set(-6.4, 6.8, -1.8);
      hemiLight.color.setHex(0xb8c6da);
      hemiLight.groundColor.setHex(0x161922);
      hemiLight.intensity = 0.28;
    } else if (mode === 'sunset') {
      keyLight.color.setHex(0xffb066);
      keyLight.intensity = 2.35;
      keyLight.position.set(-11.0, 2.8, -7.2);
      rimLight.color.setHex(0x74a4ff);
      rimLight.intensity = 1.05;
      rimLight.position.set(7.2, 5.0, 6.4);
      hemiLight.color.setHex(0xd49678);
      hemiLight.groundColor.setHex(0x1e202a);
      hemiLight.intensity = 0.46;
    } else if (mode === 'neon') {
      keyLight.color.setHex(0xe2f3ff);
      keyLight.intensity = 1.25;
      keyLight.position.set(3.2, 5.2, 3.8);
      rimLight.color.setHex(0xff52a8);
      rimLight.intensity = 0.85;
      rimLight.position.set(-4.4, 3.4, -4.8);
      hemiLight.color.setHex(0x4a76ba);
      hemiLight.groundColor.setHex(0x0f0a18);
      hemiLight.intensity = 0.34;
    }
    setLightAngle(currentAngle);
    setCarLights(lightsEnabled);
  }

  function setLightAngle(rad) {
    currentAngle = rad;
    scene.environmentRotation.y = rad;
    lightRig.rotation.y = rad;

    const rotSun = SUNSET_BASE_SUN.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), rad);
    uSunDir.value.copy(rotSun);
  }

  function setCarLights(on) {
    lightsEnabled = on;
    const headMul = currentMode === 'neon' ? 16.0 : (currentMode === 'sunset' ? 6.5 : 3.2);
    headSpotL.intensity = on ? headMul : 0;
    headSpotR.intensity = on ? headMul : 0;
    tailGlow.intensity = on && currentMode === 'neon' ? 0.65 : 0;
  }

  function update(elapsed) {
    uTime.value = elapsed;
  }

  function renderReflection(camera) {
    // Hide the currently active ground road/floor + AO plate before mirroring about Y = 0
    const activeFloor = currentMode === 'studio' ? studioFloor
      : (currentMode === 'sunset' ? sunsetRoadMesh : neonRoadMesh);
    planarRefl.render(scene, camera, 0.0, [activeFloor, aoPlane]);
  }

  // Per-environment camera spatial anti-clipping bounds!
  function clampCamera(camera, controls) {
    if (camera.position.y < 0.22) camera.position.y = 0.22;

    if (currentMode === 'studio') {
      const r = Math.hypot(camera.position.x, camera.position.z);
      if (r > 13.0) {
        const s = 13.0 / r;
        camera.position.x *= s;
        camera.position.z *= s;
      }
      if (camera.position.y > 5.8) camera.position.y = 5.8;
    } else if (currentMode === 'sunset') {
      // Keep camera safely off the basalt cliff wall (+7.55) and inside/above the ocean guardrail (-5.6)
      if (camera.position.x > 6.65) camera.position.x = 6.65;
      if (camera.position.x < -5.10 && camera.position.y < 1.25) camera.position.x = -5.10;
      if (camera.position.y > 8.5) camera.position.y = 8.5;
    } else if (currentMode === 'neon') {
      // Keep camera safely inside tunnel walls (±7.35), walkways (±6.35), and below ceiling/jet fans (4.65)!
      camera.position.x = Math.max(-6.20, Math.min(6.20, camera.position.x));
      camera.position.z = Math.max(-24.0, Math.min(24.0, camera.position.z));
      if (camera.position.y > 4.35) camera.position.y = 4.35;
    }
    controls.target.y = Math.max(0.15, Math.min(2.2, controls.target.y));
  }

  setMode('studio');

  return {
    setMode,
    setLightAngle,
    setCarLights,
    update,
    renderReflection,
    clampCamera,
    getMode: () => currentMode,
    getAngle: () => currentAngle,
  };
}
