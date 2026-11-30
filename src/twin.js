import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { SEV } from './knowledge.js';

// X = East-West, Y = vertical (negative = down), Z = North-South.
// Presentation scale (vertical compressed, horizontal exaggerated) – not physical.
export const V_SCALE = 0.08;
export const H_SCALE = 2.5;

const HOME_CAM = new THREE.Vector3(1050, 650, 1350);
const HOME_TARGET = new THREE.Vector3(0, -280, 0);

export const mapPoint = (x, y, z) => new THREE.Vector3(x * H_SCALE, y * V_SCALE, z * H_SCALE);

function labelSprite(text, { color = '#cfe0f5', size = 64, scale = 70 } = {}) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.font = `600 ${size * 0.5}px ui-monospace, Menlo, Consolas, monospace`;
  g.fillStyle = color;
  g.textBaseline = 'middle';
  g.fillText(text, 6, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  s.scale.set(scale, scale / 4, 1);
  return s;
}

export function createTwin({ canvas, D, traj, events, npt = [], wds = [] }) {
  // ---------------------------------------------------------------- renderer
  const scene = new THREE.Scene();
  // lighter sky gradient so the dark-teal wellbore and drill string stand out
  {
    const c = document.createElement('canvas'); c.width = 4; c.height = 256;
    const g = c.getContext('2d'); const gr = g.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0, '#3f5f85'); gr.addColorStop(0.55, '#7e9cba'); gr.addColorStop(1, '#b4c6d6');
    g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    scene.background = t;
  }
  scene.fog = new THREE.Fog(0x8aa6c0, 3200, 8000);

  const camera = new THREE.PerspectiveCamera(45, 1, 0.5, 16000);
  camera.position.copy(HOME_CAM);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.target.copy(HOME_TARGET);
  controls.maxPolarAngle = Math.PI * 0.92;
  controls.minDistance = 40;
  controls.maxDistance = 5000;

  scene.add(new THREE.HemisphereLight(0xb8d8ff, 0x3a3027, 2));
  const sun = new THREE.DirectionalLight(0xffffff, 3);
  sun.position.set(500, 1200, 700);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -600, right: 600, top: 600, bottom: -600, far: 3000 });
  scene.add(sun);

  // --------------------------------------------------------------- materials
  const mat = (color, roughness = 0.8, metalness = 0) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const steel = mat(0x8295a8, 0.45, 0.75);
  const darkSteel = mat(0x34465b, 0.55, 0.7);
  const yellow = mat(0xf0b82f, 0.55);
  const concrete = mat(0x59616b);

  // ----------------------------------------------------------------- terrain
  // Rolling heightfield (visual only – NOT surveyed topography). Flat at the block
  // edges and around the excavation so the skirt walls and rim line up.
  const BLOCK_W = 1500, BLOCK_D = 1500, BLOCK_H = 807;
  const PIT = { x: 0, z: 0, r: 450 };   // circular excavation in a square block
  const hash = (i, j) => { const n = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return n - Math.floor(n); };
  const vnoise = (x, y) => {
    const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v;
  };
  const fbm = (x, y) => 0.55 * vnoise(x, y) + 0.28 * vnoise(x * 2.1, y * 2.1) + 0.17 * vnoise(x * 4.3, y * 4.3);
  const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

  let terrain;
  {
    const SX = 150, SZ = 150;
    const geo = new THREE.PlaneGeometry(BLOCK_W, BLOCK_D, SX, SZ);
    geo.rotateX(-Math.PI / 2);
    const p = geo.attributes.position;
    const col = new Float32Array(p.count * 3);
    const inside = new Uint8Array(p.count);
    const lo = new THREE.Color(0x8c8466), hi = new THREE.Color(0xc2a878), gr = new THREE.Color(0x7f8d62), tmp = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i), z = p.getZ(i);
      const dx = x - PIT.x, dz = z - PIT.z, d = Math.hypot(dx, dz);
      const edge = Math.min(sstep(0, 140, BLOCK_W / 2 - Math.abs(x)), sstep(0, 140, BLOCK_D / 2 - Math.abs(z)));
      const pitFade = sstep(PIT.r, PIT.r + 240, d);
      const n = fbm((x + 900) * 0.0042, (z + 900) * 0.0042);
      const h = Math.max(0, (n - 0.28)) * 190 * edge * pitFade;
      if (d < PIT.r) {                       // snap inner vertices onto a clean circular rim
        inside[i] = 1;
        const k = d > 1e-6 ? PIT.r / d : 0;
        x = PIT.x + (d > 1e-6 ? dx * k : PIT.r); z = PIT.z + (d > 1e-6 ? dz * k : 0);
      }
      p.setXYZ(i, x, h, z);
      tmp.copy(lo).lerp(hi, Math.min(1, h / 70)).lerp(gr, sstep(0.45, 0.7, n) * 0.35 * (h > 2 ? 1 : 0));
      const j = 0.92 + 0.16 * hash(i, 7);
      col[i * 3] = tmp.r * j; col[i * 3 + 1] = tmp.g * j; col[i * 3 + 2] = tmp.b * j;
    }
    const idx = geo.index.array, keep = [];
    for (let t = 0; t < idx.length; t += 3) {
      if (inside[idx[t]] && inside[idx[t + 1]] && inside[idx[t + 2]]) continue;
      keep.push(idx[t], idx[t + 1], idx[t + 2]);
    }
    geo.setIndex(keep);
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.computeVertexNormals();
    terrain = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 1, flatShading: true, side: THREE.DoubleSide, transparent: true, opacity: 1
    }));
    terrain.receiveShadow = true;
    terrain.castShadow = true;
    scene.add(terrain);
  }

  // banded strata texture shared by the block skirt and the excavation wall
  const bandColors = ['#b19470', '#8f7a5d', '#8996a0', '#6c6785', '#947f63', '#6a707c', '#9a6f58', '#7d7390', '#957b66'];
  function bandTexture() {
    const c = document.createElement('canvas'); c.width = 8; c.height = 807;
    const g = c.getContext('2d');
    bandColors.forEach((col, i) => { g.fillStyle = col; g.fillRect(0, i * 90, 8, 90); g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(0, i * 90 + 87, 8, 3); });
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  const bandTex = bandTexture();

  const skirtMat = new THREE.MeshStandardMaterial({ map: bandTex, roughness: 1, transparent: true, opacity: 1 });
  const hidden = new THREE.MeshBasicMaterial({ visible: false });
  const bottomMat = new THREE.MeshStandardMaterial({ color: 0x8a8794, roughness: 1, transparent: true, opacity: 0.1, depthWrite: false });
  const skirt = new THREE.Mesh(new THREE.BoxGeometry(BLOCK_W, BLOCK_H, BLOCK_D),
    [skirtMat, skirtMat, hidden, bottomMat, skirtMat, skirtMat]);
  skirt.position.set(0, -BLOCK_H / 2, 0);
  scene.add(skirt);

  // thin ring marking the circular excavation
  const pitGroup = new THREE.Group();
  const rim = new THREE.Mesh(new THREE.RingGeometry(PIT.r - 2, PIT.r + 5, 128), new THREE.MeshBasicMaterial({ color: 0xe6edf5, side: THREE.DoubleSide }));
  rim.rotation.x = -Math.PI / 2; rim.position.set(PIT.x, 1.5, PIT.z);
  pitGroup.add(rim);
  scene.add(pitGroup);

  // -------------------------------------------- illustrative geological strata
  // NOT measured formations – a visual depth reference only.
  const strataDefs = [
    ['Illustrative strata 01', -44, 0x967b59], ['Illustrative strata 02', -134, 0x77634c],
    ['Illustrative strata 03', -224, 0x687078], ['Illustrative strata 04', -314, 0x514c60],
    ['Illustrative strata 05', -404, 0x77664e], ['Illustrative strata 06', -494, 0x50535d],
    ['Illustrative strata 07', -584, 0x745444], ['Illustrative strata 08', -674, 0x635a6a],
    ['Illustrative strata 09', -764, 0x776050]
  ];
  const strata = strataDefs.map(([name, y, color], index) => {
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(BLOCK_W - 10, 86, BLOCK_D - 10),
      new THREE.MeshStandardMaterial({ color, roughness: 1, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false })
    );
    m.position.set(0, y, 0);
    m.userData = { layerIndex: index, name };
    scene.add(m);
    return m;
  });

  // ---------------------------------------------------------- surface facility
  const add = (mesh, shadow = true) => { mesh.castShadow = shadow; scene.add(mesh); return mesh; };
  add(new THREE.Mesh(new THREE.BoxGeometry(300, 18, 260), concrete)).position.set(0, 10, 0);
  add(new THREE.Mesh(new THREE.BoxGeometry(210, 16, 190), darkSteel)).position.set(0, 30, 0);

  function beam(a, b, radius, material) {
    const s = new THREE.Vector3(...a), e = new THREE.Vector3(...b);
    const dir = e.clone().sub(s);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, dir.length(), 8), material);
    m.position.copy(s).add(e).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    m.castShadow = true;
    scene.add(m);
  }
  const bottom = [[-55, 38, -55], [55, 38, -55], [55, 38, 55], [-55, 38, 55]];
  const top = [[-18, 195, -18], [18, 195, -18], [18, 195, 18], [-18, 195, 18]];
  for (let i = 0; i < 4; i++) beam(bottom[i], top[i], 4, yellow);
  for (let level = 0; level < 5; level++) {
    const t = level / 5, y = 38 + t * 157, w = 55 - t * 37;
    const c = [[-w, y, -w], [w, y, -w], [w, y, w], [-w, y, w]];
    const t2 = (level + 1) / 5, y2 = 38 + t2 * 157, w2 = 55 - t2 * 37;
    const n = [[-w2, y2, -w2], [w2, y2, -w2], [w2, y2, w2], [-w2, y2, w2]];
    for (let i = 0; i < 4; i++) {
      beam(c[i], c[(i + 1) % 4], 2, steel);
      beam(c[i], n[(i + 1) % 4], 1.5, darkSteel);
    }
  }
  add(new THREE.Mesh(new THREE.BoxGeometry(55, 16, 55), yellow)).position.set(0, 200, 0);
  add(new THREE.Mesh(new THREE.BoxGeometry(35, 35, 35), darkSteel)).position.set(0, 170, 0);
  add(new THREE.Mesh(new THREE.CylinderGeometry(13, 18, 30, 20), yellow)).position.set(0, 5, 0);
  for (let i = 0; i < 3; i++) add(new THREE.Mesh(new THREE.BoxGeometry(90, 30, 55), steel)).position.set(220, 10, -130 + i * 65);
  add(new THREE.Mesh(new THREE.BoxGeometry(90, 55, 65), mat(0x71869a))).position.set(-210, 30, 100);
  const cabinWindow = new THREE.Mesh(
    new THREE.BoxGeometry(92, 20, 3),
    new THREE.MeshStandardMaterial({ color: 0x1c6a85, metalness: 0.4, roughness: 0.2 })
  );
  cabinWindow.position.set(-210, 38, 66);
  scene.add(cabinWindow);

  // EWS beacon on top of the derrick – the rig itself shows the alert level.
  const beaconMat = new THREE.MeshBasicMaterial({ color: SEV[0].hex });
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(11, 20, 20), beaconMat);
  beacon.position.set(0, 222, 0);
  scene.add(beacon);
  const beaconHalo = new THREE.Mesh(
    new THREE.SphereGeometry(20, 20, 20),
    new THREE.MeshBasicMaterial({ color: SEV[0].hex, transparent: true, opacity: 0.18, depthWrite: false })
  );
  beaconHalo.position.copy(beacon.position);
  scene.add(beaconHalo);
  const beaconLight = new THREE.PointLight(SEV[0].hex, 3, 500);
  beaconLight.position.copy(beacon.position);
  scene.add(beaconLight);

  // -------------------------------------------------------------- wellbore
  const st = traj.trajectory;
  const stationMD = st.map(s => s.md_ft ?? s.MD_ft);
  const pts = st.map(s => mapPoint(s.x_ft, s.y_ft, s.z_ft));
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');

  const boreMat = new THREE.MeshStandardMaterial({
    color: 0x1fb8d8, emissive: 0x0b6f8c, emissiveIntensity: 1, roughness: 0.35, metalness: 0.2,
    transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false
  });
  scene.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 400, 14, 14, false), boreMat));

  // bright inner core = planned well path (always readable against rock and sky)
  const lineMat = new THREE.MeshBasicMaterial({ color: 0x7df3ff, transparent: true, opacity: 1 });
  const coreGeo = new THREE.TubeGeometry(curve, 400, 1.4, 8, false);
  scene.add(new THREE.Mesh(coreGeo, lineMat));
  // "x-ray" ghost: the same path drawn through rock so it never disappears behind the ground
  const ghostMat = new THREE.MeshBasicMaterial({ color: 0x7df3ff, transparent: true, opacity: 0.6, depthTest: false, depthWrite: false });
  const ghost = new THREE.Mesh(new THREE.TubeGeometry(curve, 400, 1.8, 8, false), ghostMat);
  ghost.renderOrder = 3;
  scene.add(ghost);

  const wellheadMarker = new THREE.Mesh(new THREE.SphereGeometry(15, 24, 24), mat(0xfacc15, 0.3, 0.5));
  scene.add(wellheadMarker);

  // depth ruler
  const ruler = new THREE.Group();
  [0, 2000, 4000, 6000, 8000, 9500].forEach(md => {
    // find the point on the survey for this MD
    let k = stationMD.findIndex(m => m >= md);
    if (k < 0) k = stationMD.length - 1;
    const p = pts[k];
    const tick = new THREE.Mesh(new THREE.BoxGeometry(46, 1.2, 1.2), new THREE.MeshBasicMaterial({ color: 0x6d86a3 }));
    tick.position.set(p.x - 38, p.y, p.z);
    ruler.add(tick);
    const sp = labelSprite(md === 9500 ? 'TD 9,500 ft' : `${md.toLocaleString()} ft`);
    sp.position.set(p.x - 108, p.y, p.z);
    ruler.add(sp);
  });
  scene.add(ruler);

  // high dogleg stations (static risk context)
  const dlsGroup = new THREE.Group();
  st.forEach((s, i) => {
    if ((s.dls ?? 0) >= 2.5) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(24, 1.6, 8, 40),
        new THREE.MeshBasicMaterial({ color: 0xfb923c, transparent: true, opacity: 0.9, depthTest: false })
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.copy(pts[i]);
      ring.renderOrder = 5;
      dlsGroup.add(ring);
    }
  });
  scene.add(dlsGroup);

  // -------------------------------------------------- drill string + bit
  const pipeMat = new THREE.MeshStandardMaterial({ color: 0xf4f8fc, emissive: 0x2c3a4a, metalness: 0.5, roughness: 0.4, transparent: true, opacity: 1 });
  const pipeGeo = new THREE.CylinderGeometry(5, 5, 1, 10);
  const yAxis = new THREE.Vector3(0, 1, 0);
  const segs = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const m = new THREE.Mesh(pipeGeo, pipeMat);
    m.visible = false;
    m.castShadow = true;
    scene.add(m);
    segs.push(m);
  }

  const bit = new THREE.Group();
  const bitBodyMat = new THREE.MeshStandardMaterial({ color: 0xff6333, emissive: 0x7a2208, roughness: 0.35, metalness: 0.5 });
  bit.add(new THREE.Mesh(new THREE.CylinderGeometry(7, 12, 18, 8), bitBodyMat));
  const cutterMat = mat(0xd9e3ec, 0.3, 0.85);
  for (let i = 0; i < 3; i++) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(3, 11, 9), cutterMat);
    const a = (i * Math.PI * 2) / 3;
    b.position.set(Math.cos(a) * 7, -2, Math.sin(a) * 7);
    b.rotation.y = -a;
    b.rotation.z = -0.3;
    bit.add(b);
  }
  bit.scale.setScalar(1.35);
  scene.add(bit);

  const bitLight = new THREE.PointLight(0xff6333, 2, 140);
  scene.add(bitLight);

  // pulsing alert ring around the bit
  const alertRing = new THREE.Mesh(
    new THREE.TorusGeometry(20, 1.6, 8, 48),
    new THREE.MeshBasicMaterial({ color: SEV[2].hex, transparent: true, opacity: 0.9, depthTest: false })
  );
  alertRing.rotation.x = Math.PI / 2;
  alertRing.renderOrder = 6;
  alertRing.visible = false;
  scene.add(alertRing);

  // ---------------------------------------------------- EWS event markers
  const markerGroup = new THREE.Group();
  const markers = [];
  events.forEach(ev => {
    const r = 3.5 + ev.severity * 1.3;
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(r, 14, 14),
      new THREE.MeshBasicMaterial({ color: SEV[ev.severity].hex, transparent: true, opacity: 0.9, depthTest: false })
    );
    m.position.copy(mapPoint(D.x[ev.peak] ?? 0, D.y[ev.peak] ?? 0, D.z[ev.peak] ?? 0));
    m.renderOrder = 7;
    m.userData.eventId = ev.id;
    markerGroup.add(m);
    markers.push(m);
  });
  scene.add(markerGroup);

  // ----------------------------------------- confirmed NPT episodes (DDR)
  const nptGroup = new THREE.Group();
  const nptMarkers = [];
  npt.forEach(ep => {
    const m = new THREE.Mesh(
      new THREE.OctahedronGeometry(10, 0),
      new THREE.MeshBasicMaterial({ color: 0xa78bfa, transparent: true, opacity: 0.95, depthTest: false })
    );
    const p = mapPoint(ep.x ?? 0, ep.y ?? 0, ep.z ?? 0);
    m.position.set(p.x + 22, p.y, p.z);
    m.renderOrder = 8;
    m.userData.nptId = ep.id;
    nptGroup.add(m);
    nptMarkers.push(m);
    const lbl = labelSprite(ep.id, { color: '#c4b5fd', scale: 46 });
    lbl.position.set(p.x + 52, p.y + 12, p.z);
    nptGroup.add(lbl);
  });
  scene.add(nptGroup);

  // ---------------------------------------- withdrawal episodes (notebook 02)
  const wdGroup = new THREE.Group();
  const wdMarkers = [];
  wds.forEach(wd => {
    const m = new THREE.Mesh(
      new THREE.ConeGeometry(5, 13, 10),
      new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.95, depthTest: false })
    );
    const p = mapPoint(wd.x ?? 0, wd.y ?? 0, wd.z ?? 0);
    m.position.set(p.x - 20, p.y + (wd.id % 3) * 7, p.z);
    m.renderOrder = 8;
    m.userData.wdId = wd.id;
    wdGroup.add(m);
    wdMarkers.push(m);
  });
  scene.add(wdGroup);

  // ---------------------------------------------------------- view modes
  let viewMode = 'excavation';
  let selectedLayer = null;
  let layerInfoCb = () => {};

  function applyViewMode() {
    strata.forEach((m, i) => {
      m.material.opacity = viewMode === 'excavation' ? 0.05
        : selectedLayer !== null ? (i === selectedLayer ? 0.72 : 0.055) : 0.24;
    });
    const ex = viewMode === 'excavation';
    boreMat.opacity = ex ? 0.5 : 0.3;
    lineMat.color.set(ex ? 0x7df3ff : 0x4fb6d0);
    lineMat.opacity = ex ? 1 : 0.8;
    pipeMat.opacity = ex ? 1 : 0.7;
    ghostMat.opacity = ex ? 0.6 : 0.35;
    terrain.material.opacity = ex ? 1 : 0.16;
    terrain.material.depthWrite = ex;
    skirtMat.opacity = ex ? 0.1 : 1;
    bottomMat.opacity = ex ? 0.08 : 0.3;
    skirtMat.depthWrite = !ex;
  }
  function setViewMode(mode) {
    viewMode = mode;
    selectedLayer = null;
    applyViewMode();
    layerInfoCb(mode === 'excavation' ? 'Excavation highlighted' : 'Click a stratum to highlight it');
  }
  applyViewMode();

  // ----------------------------------------------------------- picking
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let down = null;
  let pickCb = () => {};
  let pickNptCb = () => {};
  let pickWdCb = () => {};

  canvas.addEventListener('pointerdown', e => { if (e.button === 0) down = { x: e.clientX, y: e.clientY }; });
  canvas.addEventListener('pointerleave', () => { down = null; });
  canvas.addEventListener('pointerup', e => {
    if (!down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    down = null;
    if (moved > 5) return;
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);

    const pool = [...(markerGroup.visible ? markers : []), ...(nptGroup.visible ? nptMarkers : []), ...(wdGroup.visible ? wdMarkers : [])];
    const hit = raycaster.intersectObjects(pool, false)[0];
    if (hit) {
      if (hit.object.userData.wdId) pickWdCb(hit.object.userData.wdId);
      else if (hit.object.userData.nptId) pickNptCb(hit.object.userData.nptId);
      else pickCb(hit.object.userData.eventId);
      return;
    }
    if (viewMode === 'layers') {
      const hit = raycaster.intersectObjects(strata, false)[0];
      if (hit) {
        selectedLayer = hit.object.userData.layerIndex;
        applyViewMode();
        layerInfoCb('Selected: ' + hit.object.userData.name);
      }
    }
  });

  // ----------------------------------------------------- frame update
  const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3();
  function updateString(md) {
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      const m0 = stationMD[i], m1 = stationMD[i + 1];
      if (md <= m0) { s.visible = false; continue; }
      const f = THREE.MathUtils.clamp((Math.min(md, m1) - m0) / (m1 - m0), 0, 1);
      tmpA.copy(pts[i]);
      tmpB.copy(pts[i]).lerp(pts[i + 1], f);
      const dir = tmpB.clone().sub(tmpA);
      const len = dir.length();
      if (len < 0.001) { s.visible = false; continue; }
      s.visible = true;
      s.position.copy(tmpA).add(tmpB).multiplyScalar(0.5);
      s.quaternion.setFromUnitVectors(yAxis, dir.normalize());
      s.scale.set(1, len, 1);
    }
  }
  function tangentAt(md) {
    for (let i = 0; i < pts.length - 1; i++) {
      if (md <= stationMD[i + 1]) return pts[i + 1].clone().sub(pts[i]).normalize();
    }
    return pts.at(-1).clone().sub(pts.at(-2)).normalize();
  }

  const bitQuat = new THREE.Quaternion();
  const bitPos = new THREE.Vector3();
  const prevBit = new THREE.Vector3();
  let spin = 0, rpm = 0, curSev = 0, follow = false;

  function setFrame(i) {
    prevBit.copy(bitPos);
    bitPos.copy(mapPoint(D.x[i] ?? 0, D.y[i] ?? 0, D.z[i] ?? 0));
    if (follow) {
      const delta = bitPos.clone().sub(prevBit);
      controls.target.add(delta);
      camera.position.add(delta);
      if (goal) { goal.target.add(delta); goal.cam.add(delta); }
    }
    updateString(D.md[i]);
    bitQuat.setFromUnitVectors(yAxis, tangentAt(D.md[i]));
    bit.position.copy(bitPos);
    bitLight.position.copy(bitPos);
    alertRing.position.copy(bitPos);
    rpm = Math.max(0, D.rpm[i] ?? 0);

    curSev = D.sev[i];
    const col = SEV[curSev].hex;
    beaconMat.color.setHex(col);
    beaconHalo.material.color.setHex(col);
    beaconLight.color.setHex(col);
    alertRing.material.color.setHex(col);
    alertRing.visible = curSev > 0;
    bitBodyMat.emissive.setHex(curSev > 1 ? col : 0x000000);
    bitBodyMat.emissiveIntensity = curSev > 1 ? 0.55 : 0;
  }

  // camera tween
  let goal = null;
  controls.addEventListener('start', () => { goal = null; });
  function focusOn(point, dist = 260) {
    const target = point.clone();
    const offset = camera.position.clone().sub(controls.target).normalize().multiplyScalar(dist);
    goal = { target, cam: target.clone().add(offset) };
  }
  function focusBit(dist) { focusOn(bitPos, dist); }
  function home() {
    goal = { target: HOME_TARGET.clone(), cam: HOME_CAM.clone() };
  }

  // ---------------------------------------------------------- render loop
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  let selectedMarker = null, selectedNpt = null, selectedWd = null;
  function selectWd(id) { selectedWd = id; }
  function selectMarker(id) { selectedMarker = id; }
  function selectNpt(id) { selectedNpt = id; }

  function render(dtMs, now, playing) {
    if (playing && rpm > 0) spin += rpm * (Math.PI / 30) * (Math.min(dtMs, 100) / 1000) * 0.5;
    bit.quaternion.copy(bitQuat).multiply(new THREE.Quaternion().setFromAxisAngle(yAxis, spin));

    const pulse = 0.5 + 0.5 * Math.sin(now / (curSev === 3 ? 120 : 260));
    if (curSev > 0) {
      alertRing.scale.setScalar(1 + pulse * (0.35 + curSev * 0.15));
      alertRing.material.opacity = 0.35 + 0.6 * pulse;
    }
    beaconHalo.scale.setScalar(1 + (curSev > 0 ? pulse * 0.9 : 0.1));
    beaconLight.intensity = curSev > 0 ? 2 + 4 * pulse : 2;

    markers.forEach(m => {
      const sel = m.userData.eventId === selectedMarker;
      // keep markers a readable on-screen size at any zoom level
      const k = THREE.MathUtils.clamp(camera.position.distanceTo(m.position) / 1100, 0.35, 1.4);
      m.scale.setScalar(k * (sel ? 1.6 + 0.4 * pulse : 1));
      m.material.opacity = sel ? 1 : 0.75;
    });

    wdMarkers.forEach(m => {
      const sel = m.userData.wdId === selectedWd;
      const k = THREE.MathUtils.clamp(camera.position.distanceTo(m.position) / 1100, 0.3, 1.2);
      m.scale.setScalar(k * (sel ? 1.7 + 0.3 * pulse : 1));
    });
    nptMarkers.forEach(m => {
      const sel = m.userData.nptId === selectedNpt;
      const k = THREE.MathUtils.clamp(camera.position.distanceTo(m.position) / 1100, 0.4, 1.5);
      m.scale.setScalar(k * (sel ? 1.5 + 0.3 * pulse : 1));
      m.rotation.y += 0.01;
    });

    if (goal) {
      controls.target.lerp(goal.target, 0.08);
      camera.position.lerp(goal.cam, 0.08);
      if (controls.target.distanceTo(goal.target) < 1 && camera.position.distanceTo(goal.cam) < 2) goal = null;
    }
    controls.update();
    renderer.render(scene, camera);
  }

  return {
    setFrame, render, resize,
    setViewMode,
    onLayerInfo: cb => { layerInfoCb = cb; },
    onPickEvent: cb => { pickCb = cb; },
    onPickNpt: cb => { pickNptCb = cb; },
    onPickWd: cb => { pickWdCb = cb; },
    selectWd,
    selectNpt,
    selectMarker, focusBit, home,
    setFollow: on => { follow = on; },
    toggle: (what, on) => {
      if (what === 'markers') markerGroup.visible = on;
      if (what === 'npt') nptGroup.visible = on;
      if (what === 'wd') wdGroup.visible = on;
      if (what === 'dls') dlsGroup.visible = on;
      if (what === 'ruler') ruler.visible = on;
    },
    markerCount: markers.length
  };
}
