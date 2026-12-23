/**
 * Mercedes-AMG GT3 — WebGPU Real-Time Interactive Showcase Engine
 * Three.js 0.187.0 WebGPURenderer + TSL RenderPipeline Bloom + PlanarReflection
 */
import * as THREE from 'three/webgpu';
import { pass } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createAMGMaterials, AMG_PAINTS } from './materials.js';
import { createShowroomEnvironments, ENV_MODES } from './environments.js';

// Camera Presets (Three.js Y-up: +Z = Front nose, -Z = Rear tail, +Y = Up)
const CAMERA_PRESETS = {
  hero: {
    label: '前 45° 主视觉',
    pos: [3.68, 1.29, 4.47],
    target: [-0.10, 0.61, 0.15],
    fov: 34,
  },
  opposite: {
    label: '另一侧前视',
    pos: [-3.90, 1.42, 4.04],
    target: [0, 0.68, 0.12],
    fov: 35,
  },
  front: {
    label: '直瀑格栅前脸',
    pos: [0.38, 0.67, 4.15],
    target: [0.045, 0.49, 1.95],
    fov: 34,
  },
  side: {
    label: '宽体赛道侧面',
    pos: [5.92, 0.87, 0],
    target: [0.0, 0.62, 0.0],
    fov: 34,
  },
  rear: {
    label: '碳纤尾翼扩散器',
    pos: [2.85, 1.12, -4.03],
    target: [0, 0.63, -0.56],
    fov: 34,
  },
  wheel: {
    label: '中锁轮毂卡钳',
    pos: [2.28, 0.475, 1.91],
    target: [0.88, 0.36, 1.395],
    fov: 33,
  },
  tour: {
    label: '电影巡礼',
    pos: [4.15, 1.18, 3.98],
    target: [0.0, 0.58, 0.0],
    fov: 38,
    autoOrbit: true,
  },
};

function decodeBase64ToArrayBuffer(b64) {
  const bin = atob(b64);
  const len = bin.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

async function init() {
  const canvas = document.getElementById('viewport');
  const loaderEl = document.getElementById('loader');
  const loaderMsg = document.getElementById('loader-msg');
  const errorEl = document.getElementById('webgpu-error');

  if (!navigator.gpu) {
    loaderEl.classList.add('hidden');
    errorEl.classList.add('visible');
    return;
  }

  loaderMsg.textContent = '初始化 WebGPU 渲染管线与 TSL 节点着色器...';

  const renderer = new THREE.WebGPURenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.88;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  await renderer.init();

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(CAMERA_PRESETS.hero.fov, window.innerWidth / window.innerHeight, 0.08, 360);
  // Preserve the horizontal framing for tall viewports.
  const fitFov = fov => THREE.MathUtils.radToDeg(2 * Math.atan(
    Math.tan(THREE.MathUtils.degToRad(fov * 0.5)) * Math.max(1, 1.53 / camera.aspect)
  ));
  camera.fov = fitFov(CAMERA_PRESETS.hero.fov);
  camera.updateProjectionMatrix();
  camera.position.set(...CAMERA_PRESETS.hero.pos);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.target.set(...CAMERA_PRESETS.hero.target);
  controls.minDistance = 1.35;
  controls.maxDistance = 12.5;
  controls.maxPolarAngle = Math.PI * 0.488; // keep camera above mirror floor
  controls.minPolarAngle = 0.14;
  controls.update();

  // WebGPU RenderPipeline + High-Threshold Optical Bloom (ONLY emissive LEDs & neons glow — never paint!)
  const renderPipeline = new THREE.RenderPipeline(renderer);
  const scenePass = pass(scene, camera);
  const scenePassColor = scenePass.getTextureNode('output');
  const bloomNode = bloom(scenePassColor, 0.22, 0.36, 1.55);
  renderPipeline.outputNode = scenePassColor.add(bloomNode);

  // Build TSL Materials & 3 Dynamic Environments
  loaderMsg.textContent = '构建多层清漆金属车漆与动态影棚反射...';
  const matSystem = createAMGMaterials();
  const envSystem = createShowroomEnvironments(renderer, scene);

  // Load Mercedes-AMG GT3 GLB (embedded base64 in single-file offline build, or ./assets/mercedes_amg_gt3.glb in dev!)
  loaderMsg.textContent = '装配 Mercedes-AMG GT3 车身与内饰...';
  const gltfLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  let gltf;
  if (typeof window.__AMG_GT3_GZIP_B64__ === 'string' && window.__AMG_GT3_GZIP_B64__.length > 100) {
    const packed = decodeBase64ToArrayBuffer(window.__AMG_GT3_GZIP_B64__);
    const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'));
    const ab = await new Response(stream).arrayBuffer();
    delete window.__AMG_GT3_GZIP_B64__;
    gltf = await gltfLoader.parseAsync(ab, '');
  } else {
    gltf = await gltfLoader.loadAsync('./assets/mercedes_amg_gt3.glb');
  }

  const carRoot = gltf.scene;
  let meshCount = 0;
  let triCount = 0;

  // Bind every mesh slot to our bespoke WebGPU TSL Node Materials!
  carRoot.traverse((obj) => {
    if (!obj.isMesh) return;
    meshCount++;
    const geom = obj.geometry;
    if (geom.index) triCount += geom.index.count / 3;
    else if (geom.attributes.position) triCount += geom.attributes.position.count / 3;

    obj.material = matSystem.resolve(obj.material);
    obj.castShadow = obj.receiveShadow = !obj.material.transparent;
    if (obj.material.transparent) obj.renderOrder = obj.material.name === 'EXT_Windows' ? 5 : 4;
  });
  const contacts = [];
  carRoot.traverse(obj => {
    if(obj.material?.name === 'amg_gt3_tyres') contacts.push(new THREE.Box3().setFromObject(obj,true).min.y);
  });
  scene.add(carRoot);

  // -------------------------------------------------------------------------
  // Smooth Camera Transitions & Interactive State
  // -------------------------------------------------------------------------
  let camAnim = null;
  let autoOrbit = false;
  let autoSweep = false;
  let lightAngleDeg = 0;
  let lightsOn = true;
  let currentPreset = 'hero';
  let currentPaint = 'livery';

  function flyToPreset(key, immediate = false) {
    const p = CAMERA_PRESETS[key];
    if (!p) return;
    currentPreset = key;
    autoOrbit = !!p.autoOrbit;

    document.querySelectorAll('[data-cam]').forEach((b) => {
      b.classList.toggle('active', b.dataset.cam === key);
    });

    if (immediate) {
      camAnim = null;
      camera.position.set(...p.pos);
      controls.target.set(...p.target);
      camera.fov = fitFov(p.fov);
      camera.updateProjectionMatrix();
      controls.update();
      return;
    }

    camAnim = {
      t: 0,
      dur: 0.95,
      fromPos: camera.position.clone(),
      toPos: new THREE.Vector3(...p.pos),
      fromTgt: controls.target.clone(),
      toTgt: new THREE.Vector3(...p.target),
      fromFov: camera.fov,
      toFov: fitFov(p.fov),
    };
  }

  // Stop auto-orbit cleanly if user grabs the canvas
  controls.addEventListener('start', () => {
    camAnim = null;
    if (autoOrbit) {
      autoOrbit = false;
      document.querySelectorAll('[data-cam="tour"]').forEach((b) => b.classList.remove('active'));
    }
  });

  // -------------------------------------------------------------------------
  // HUD Wiring
  // -------------------------------------------------------------------------
  const paintRow = document.getElementById('paint-swatches');
  const paintLabel = document.getElementById('paint-name');
  for (const [key, cfg] of Object.entries(AMG_PAINTS)) {
    const btn = document.createElement('button');
    btn.className = 'swatch' + (key === currentPaint ? ' active' : '');
    btn.dataset.paint = key;
    btn.setAttribute('aria-label',cfg.name);
    btn.title = `${cfg.name} · ${cfg.en}`;
    btn.style.setProperty('--swatch-color', cfg.swatch);
    btn.addEventListener('click', () => selectPaint(key));
    paintRow.appendChild(btn);
  }

  function selectPaint(key) {
    if (!AMG_PAINTS[key]) return;
    currentPaint = key;
    matSystem.setPaint(key);
    paintLabel.textContent = `${AMG_PAINTS[key].name} · ${AMG_PAINTS[key].en}`;
    document.querySelectorAll('.swatch').forEach((b) => b.classList.toggle('active', b.dataset.paint === key));
  }

  function selectEnv(mode) {
    if (!ENV_MODES[mode]) return;
    envSystem.setMode(mode);
    matSystem.uniforms.studioOn.value = mode === "studio" ? 1 : 0;
    // Tune bloom subtly per lighting mood (keep threshold > 1.35 so paint never glows!)
    if (mode === 'neon') {
      bloomNode.strength.value = 0.34;
      bloomNode.threshold.value = 1.35;
    } else if (mode === 'sunset') {
      bloomNode.strength.value = 0.22;
      bloomNode.threshold.value = 1.55;
    } else {
      bloomNode.strength.value = 0.22;
      bloomNode.threshold.value = 1.55;
    }
    document.querySelectorAll('[data-env]').forEach((b) => b.classList.toggle('active', b.dataset.env === mode));
  }

  document.querySelectorAll('[data-env]').forEach((btn) => {
    btn.addEventListener('click', () => selectEnv(btn.dataset.env));
  });

  document.querySelectorAll('[data-cam]').forEach((btn) => {
    btn.addEventListener('click', () => flyToPreset(btn.dataset.cam));
  });

  const sweepSlider = document.getElementById('light-angle');
  const sweepVal = document.getElementById('light-angle-val');
  const btnAutoSweep = document.getElementById('btn-autosweep');
  const btnLights = document.getElementById('btn-lights');
  const btnHud = document.getElementById('btn-hud');
  const btnRec = document.getElementById('btn-rec');
  const hudEl = document.getElementById('hud');
  const toastEl = document.getElementById('toast');

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => toastEl.classList.remove('show'), 2200);
  }

  function setSweepDeg(deg) {
    lightAngleDeg = ((deg % 360) + 360) % 360;
    sweepSlider.value = Math.round(lightAngleDeg);
    sweepVal.textContent = `${Math.round(lightAngleDeg)}°`;
    matSystem.uniforms.rigAngle.value = THREE.MathUtils.degToRad(lightAngleDeg);
    envSystem.setLightAngle(matSystem.uniforms.rigAngle.value);
  }

  sweepSlider.addEventListener('input', (e) => {
    autoSweep = false;
    btnAutoSweep.classList.remove('active');
    setSweepDeg(parseFloat(e.target.value));
  });

  btnAutoSweep.addEventListener('click', () => {
    autoSweep = !autoSweep;
    btnAutoSweep.classList.toggle('active', autoSweep);
    showToast(autoSweep ? '已开启光影自动扫掠' : '已暂停光影扫掠');
  });

  function toggleLights(forceState) {
    lightsOn = typeof forceState === 'boolean' ? forceState : !lightsOn;
    matSystem.setLights(lightsOn);
    envSystem.setCarLights(lightsOn);
    btnLights.classList.toggle('active', lightsOn);
    btnLights.textContent = lightsOn ? '车灯：开启' : '车灯：关闭';
  }
  btnLights.addEventListener('click', () => toggleLights());

  function toggleHud(forceHidden) {
    const hide = typeof forceHidden === 'boolean' ? forceHidden : !hudEl.classList.contains('hidden');
    hudEl.classList.toggle('hidden', hide);
    if (hide) showToast('按 H 或双击画面恢复界面');
  }
  const compactButton = document.getElementById('compact-settings');
  compactButton.addEventListener('click', () => {
    const open = hudEl.classList.toggle('expanded');
    compactButton.setAttribute('aria-expanded', String(open));
    compactButton.textContent = open ? '收起' : '调节';
  });
  canvas.addEventListener('dblclick', () => { if (hudEl.classList.contains('hidden')) toggleHud(false); });
  btnHud.addEventListener('click', () => toggleHud());

  // WebM Canvas Video Recording (C key or button)
  let recorder = null;
  let recChunks = [];
  function toggleRecord() {
    if (recorder && recorder.state === 'recording') {
      recorder.stop();
      btnRec.classList.remove('recording');
      btnRec.textContent = '录制短片 (C)';
      showToast('录制完成，正在保存 WebM 视频...');
      return;
    }
    try {
      const stream = canvas.captureStream(60);
      const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9') ? 'video/webm;codecs=vp9' : 'video/webm';
      recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 14_000_000 });
      recChunks = [];
      recorder.ondataavailable = (ev) => { if (ev.data.size > 0) recChunks.push(ev.data); };
      recorder.onstop = () => {
        stream.getTracks().forEach(track => track.stop());
        const blob = new Blob(recChunks, { type: mime });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `mercedes-amg-gt3-webgpu-${Date.now()}.webm`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
      };
      recorder.start();
      btnRec.classList.add('recording');
      btnRec.textContent = '停止录制';
      showToast('正在录制 Mercedes-AMG GT3 短片…');
    } catch (err) {
      showToast('当前环境不支持 canvas 录屏');
    }
  }
  btnRec.addEventListener('click', toggleRecord);

  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT') return;
    const k = e.key.toLowerCase();
    if (k === 'h') toggleHud();
    else if (k === 'c') toggleRecord();
    else if (k === 'l') toggleLights();
    else if (k === '1') flyToPreset('hero');
    else if (k === '2') flyToPreset('front');
    else if (k === '3') flyToPreset('side');
    else if (k === '4') flyToPreset('rear');
    else if (k === '5') flyToPreset('wheel');
    else if (k === '6') flyToPreset('tour');
  });

  window.addEventListener('resize', () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / h;
    const fov = fitFov(CAMERA_PRESETS[currentPreset].fov);
    if (camAnim) camAnim.toFov = fov;
    else camera.fov = fov;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  });

  // -------------------------------------------------------------------------
  // Render Loop (PlanarReflection top-level pass -> WebGPU RenderPipeline)
  // -------------------------------------------------------------------------
  const timer = new THREE.Timer();
  timer.connect(document);

  const fpsEl = document.getElementById('fps-val');
  const triEl = document.getElementById('tri-val');
  triEl.textContent = `${Math.round(triCount).toLocaleString()} tris`;

  let fpsFrames = 0, renderedFrames = 0;
  let fpsAccum = 0;
  let lastMeasuredFps = 0;

  // Expose deterministic QA & automation API on window
  window.__AMG_SHOWCASE__ = {
    ready: false,
    setPaint: (k) => selectPaint(k),
    setEnv: (m) => selectEnv(m),
    setCamera: (k) => flyToPreset(k, true),
    setLightAngle: (deg) => { autoSweep = false; setSweepDeg(deg); },
    setLights: (on) => toggleLights(on),
    setHudHidden: (hidden) => { hudEl.classList.toggle('hidden', hidden); toastEl.classList.remove('show'); },
    getStats: () => ({
      fps: lastMeasuredFps,
      webgpu: !!renderer.backend.isWebGPUBackend,
      frames: renderedFrames,
      lights: lightsOn,
      meshes: meshCount, contacts,
      triangles: Math.round(triCount),
      paint: currentPaint,
      env: envSystem.getMode(),
      preset: currentPreset,
    }),
  };

  // Prime scene-specific floor and reflection pipelines while the loader covers the canvas.
  for (const [mode,label] of [['sunset','海岸'],['neon','隧道'],['studio','影棚']]) {
    loaderMsg.textContent = '正在准备' + label + '光照与路面反射…';
    selectEnv(mode);
    envSystem.renderReflection(camera);
    renderPipeline.render();
    if (renderer.backend.isWebGPUBackend) await renderer.backend.device.queue.onSubmittedWorkDone();
    await new Promise(resolve => requestAnimationFrame(resolve));
  }
  timer.reset();
  envSystem.renderReflection(camera);
  renderPipeline.render();
  window.__AMG_SHOWCASE__.ready = true;
  loaderEl.classList.add('hidden');

  renderer.setAnimationLoop(() => {
    timer.update();
    const dt = Math.min(timer.getDelta(), 0.05);

    // Smooth cubic-in-out camera flight
    if (camAnim) {
      camAnim.t = Math.min(1.0, camAnim.t + dt / camAnim.dur);
      const u = camAnim.t < 0.5
        ? 4 * camAnim.t * camAnim.t * camAnim.t
        : 1 - Math.pow(-2 * camAnim.t + 2, 3) / 2;
      // Arc around the vehicle instead of crossing the cabin on front-to-rear moves.
      const from = camAnim.fromPos, to = camAnim.toPos;
      const a = Math.atan2(from.x, from.z), b = Math.atan2(to.x, to.z);
      const arc = a + Math.atan2(Math.sin(b-a), Math.cos(b-a)) * u;
      const radius = THREE.MathUtils.lerp(Math.hypot(from.x,from.z), Math.hypot(to.x,to.z), u);
      camera.position.set(radius*Math.sin(arc), THREE.MathUtils.lerp(from.y,to.y,u), radius*Math.cos(arc));
      controls.target.lerpVectors(camAnim.fromTgt, camAnim.toTgt, u);
      camera.fov = THREE.MathUtils.lerp(camAnim.fromFov, camAnim.toFov, u);
      camera.updateProjectionMatrix();
      if (camAnim.t >= 1.0) camAnim = null;
    } else if (autoOrbit) {
      const offset = camera.position.clone().sub(controls.target);
      offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), dt * 0.24);
      camera.position.copy(controls.target).add(offset);
    }

    if (autoSweep) {
      setSweepDeg(lightAngleDeg + dt * 22.0);
    }

    controls.update();
    envSystem.clampCamera(camera, controls);
    envSystem.update(timer.getElapsed());

    // 1) Top-level planar floor/road mirror pass
    envSystem.renderReflection(camera);
    // 2) Main WebGPU RenderPipeline (scene + HDR Bloom)
    renderPipeline.render();

    // FPS counter
    renderedFrames++;
    fpsFrames++;
    fpsAccum += timer.getDelta();
    if (fpsAccum >= 0.45) {
      lastMeasuredFps = Math.round(fpsFrames / fpsAccum);
      fpsEl.textContent = `${lastMeasuredFps} FPS`;
      fpsFrames = 0;
      fpsAccum = 0;
    }
  });
}

init().catch((err) => {
  console.error('[Mercedes-AMG GT3 WebGPU] Init error:', err);
  document.getElementById('loader').classList.add('hidden');
  const errEl = document.getElementById('webgpu-error');
  errEl.classList.add('visible');
  const msg = document.getElementById('webgpu-error-detail');
  if (msg) msg.textContent = String(err?.message || err);
});
