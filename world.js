// Locations, trains, signboards and pickup models.
// Har model ke saade hisse ek hi "vertex colour" mesh mein judte hain, isliye draw calls kam rehte hain.
import * as THREE from 'three';

export const SEGS_PER_PLACE = 6;          // 6 x 40m = har location 240m
export const TRAIN_TOP = 3.52;

export const PLACES = [
  { name: '🏔️ Snow Mountains', sky: 0x5b86c4, horizon: 0xdcecfa, fog: 0xc9dcef, sun: 0xf2f7ff, sunI: 2.1, hemi: 1.1, fogNear: 50, fogFar: 175, ground: 0xeef4fb, bed: 0xdfe8f2, snow: true , expo: 1.16, sat: 0.05, hemiSky: 0xdceeff, hemiGnd: 0x8fa8c4 },
  { name: '🌲 Green Forest', sky: 0x4a8fd0, horizon: 0xcdeccb, fog: 0x9cc7a0, sun: 0xfff0c8, sunI: 2.3, hemi: 0.95, fogNear: 40, fogFar: 155, ground: 0x3f7a34, bed: 0xc2b59a , expo: 1.13, sat: 0.10, hemiSky: 0xcfe8ff, hemiGnd: 0x2e5c2a },
  { name: '🏙️ Neon City', sky: 0x2b4a8f, horizon: 0xf6a56b, fog: 0xd9a37e, sun: 0xffd9a0, sunI: 2.0, hemi: 0.85, fogNear: 45, fogFar: 165, ground: 0x454b57, bed: 0xffffff , expo: 1.10, sat: 0.12, hemiSky: 0xbfd4ff, hemiGnd: 0x3a3040 },
  { name: '🏘️ Purani Galiyan', sky: 0x4f86c9, horizon: 0xffd9a8, fog: 0xd8b48c, sun: 0xffd49a, sunI: 2.1, hemi: 0.9, fogNear: 38, fogFar: 140, ground: 0x8a6f58, bed: 0xe6d2bd , expo: 1.12, sat: 0.09, hemiSky: 0xffe2bc, hemiGnd: 0x6b4a30 },
  { name: '🕳️ Dark Cave', sky: 0x07060c, horizon: 0x1a1020, fog: 0x17111f, sun: 0xaa8cff, sunI: 0.9, hemi: 0.75, fogNear: 28, fogFar: 115, ground: 0x2a2430, bed: 0x8d8498, dry: true , expo: 1.20, sat: 0.14, hemiSky: 0x8f7dff, hemiGnd: 0x1c1426 },
  { name: '🏜️ Desert', sky: 0x3b8ad8, horizon: 0xffe1a6, fog: 0xecc88a, sun: 0xfff0c0, sunI: 2.8, hemi: 1.0, fogNear: 55, fogFar: 190, ground: 0xd9ac62, bed: 0xf0cc90, dry: true , expo: 1.08, sat: 0.07, hemiSky: 0xd8ecff, hemiGnd: 0xc98f4e },
  { name: '🌉 River Bridge', sky: 0x2f79c8, horizon: 0xc4ecff, fog: 0xa9d6ee, sun: 0xfff6dd, sunI: 2.5, hemi: 1.05, fogNear: 55, fogFar: 190, ground: null, bed: 0xd8d8d8 , expo: 1.14, sat: 0.09, hemiSky: 0xd4f0ff, hemiGnd: 0x2e6b6b },
  { name: '🏭 Station & Factory', sky: 0x506684, horizon: 0xf0b98a, fog: 0xb59a8a, sun: 0xffd2a0, sunI: 1.8, hemi: 0.9, fogNear: 42, fogFar: 155, ground: 0x55524e, bed: 0xbfb6ad , expo: 1.06, sat: 0.04, hemiSky: 0xc4cfe0, hemiGnd: 0x4a3c30 },
  { name: '🌋 Volcano World', sky: 0x2a1220, horizon: 0xff7a3c, fog: 0x6b3428, sun: 0xffb37a, sunI: 1.7, hemi: 0.65, fogNear: 36, fogFar: 145, ground: 0x2b2326, bed: 0x4a3a36, dry: true, expo: 1.05, sat: 0.12, hemiSky: 0xff9a6b, hemiGnd: 0x2a1410 },
  { name: '🏛️ Ancient Temple', sky: 0x3f7fc4, horizon: 0xffe3b0, fog: 0xd8c49a, sun: 0xffe0ae, sunI: 2.4, hemi: 0.95, fogNear: 42, fogFar: 160, ground: 0x7d8a4a, bed: 0xcbb98f, expo: 1.14, sat: 0.08, hemiSky: 0xcfe6ff, hemiGnd: 0x6b5a38 },
  { name: '🌃 Futuristic Neon City', sky: 0x070b2e, horizon: 0x3b1d6e, fog: 0x1c1a4a, sun: 0x8fd8ff, sunI: 0.8, hemi: 0.55, fogNear: 36, fogFar: 150, ground: 0x161a2e, bed: 0x9aa8d8, expo: 1.18, sat: 0.16, hemiSky: 0x5a7dff, hemiGnd: 0x1a1030 },
];

export function createWorld(env) {
  const { MAT, TEX, makeTex, stdMat, shared, cachedGeo, glowSprite, rand, pick, PHONE } = env;

  /* ---------- reflection map (chamakdaar train body) ---------- */
  const envTex = makeTex(256, 128, (g, w, h) => {
    const s = g.createLinearGradient(0, 0, 0, h);
    s.addColorStop(0, '#24406e'); s.addColorStop(0.45, '#bfe0ff'); s.addColorStop(0.52, '#ffd9a8'); s.addColorStop(0.62, '#4a4642'); s.addColorStop(1, '#17191f');
    g.fillStyle = s; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,.85)';
    for (let i = 0; i < 6; i++) g.fillRect(i * 44 + 8, 28 + (i % 3) * 7, 16, 22);
  });
  envTex.mapping = THREE.EquirectangularReflectionMapping;

  const matte = () => shared('vcMatte', () => new THREE.MeshLambertMaterial({ vertexColors: true }));
  const gloss = () => shared('vcGloss', () => new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 70, specular: 0x555555, envMap: envTex, reflectivity: 0.18, combine: THREE.MixOperation }));
  const glowing = () => shared('vcGlow', () => new THREE.MeshBasicMaterial({ vertexColors: true }));
  const item = () => shared('vcItem', () => new THREE.MeshPhongMaterial({ vertexColors: true, emissive: 0x2a2a2a, shininess: 90, specular: 0xffffff }));
  const water = () => shared('water', () => new THREE.MeshPhongMaterial({ color: 0x2a86b8, shininess: 120, specular: 0xffffff, envMap: envTex, reflectivity: 0.45, combine: THREE.MixOperation }));

  /* ---------- kit: bahut saare hisse -> ek mesh ---------- */
  const G = {
    box: () => cachedGeo('uBox', () => new THREE.BoxGeometry(1, 1, 1)),
    cyl: (n) => cachedGeo('uCyl' + n, () => new THREE.CylinderGeometry(0.5, 0.5, 1, n)),
    cone: (n) => cachedGeo('uCone' + n, () => new THREE.ConeGeometry(0.5, 1, n)),
    ball: () => cachedGeo('uBall', () => new THREE.SphereGeometry(0.5, 8, 6)),
    rock: () => cachedGeo('uRock', () => new THREE.IcosahedronGeometry(0.5, 0)),
    torus: (arc) => cachedGeo('uTor' + arc, () => new THREE.TorusGeometry(0.5, 0.11, 6, 14, arc)),
  };
  const col = new THREE.Color(), mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), eu = new THREE.Euler(), vp = new THREE.Vector3(), vs = new THREE.Vector3();
  function kit() {
    const parts = [];
    return {
      add(geo, color, x, y, z, sx, sy, sz, rx, ry, rz) {
        const g = geo.clone();
        if (!g.index) { const ix = []; for (let i = 0; i < g.attributes.position.count; i++) ix.push(i); g.setIndex(ix); }
        mtx.compose(vp.set(x, y, z), q.setFromEuler(eu.set(rx || 0, ry || 0, rz || 0)), vs.set(sx, sy, sz));
        g.applyMatrix4(mtx);
        col.set(color);
        const n = g.attributes.position.count, c = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) col.toArray(c, i * 3);
        g.setAttribute('color', new THREE.BufferAttribute(c, 3));
        parts.push(g);
      },
      box(c, x, y, z, w, h, d, rx, ry, rz) { this.add(G.box(), c, x, y, z, w, h, d, rx, ry, rz); },
      cyl(c, x, y, z, r, h, n, rx, ry, rz) { this.add(G.cyl(n || 8), c, x, y, z, r * 2, h, r * 2, rx, ry, rz); },
      cone(c, x, y, z, r, h, n, rx, ry, rz) { this.add(G.cone(n || 7), c, x, y, z, r * 2, h, r * 2, rx, ry, rz); },
      ball(c, x, y, z, sx, sy, sz) { this.add(G.ball(), c, x, y, z, sx, sy || sx, sz || sx); },
      rock(c, x, y, z, sx, sy, sz) { this.add(G.rock(), c, x, y, z, sx, sy, sz, rand(0, 3), rand(0, 3), rand(0, 3)); },
      build(mat, cast) {
        let verts = 0; const index = [];
        parts.forEach((g) => { const a = g.index.array; for (let i = 0; i < a.length; i++) index.push(a[i] + verts); verts += g.attributes.position.count; });
        const out = new THREE.BufferGeometry();
        ['position', 'normal', 'color'].forEach((name) => {
          const arr = new Float32Array(verts * 3); let off = 0;
          parts.forEach((g) => { arr.set(g.attributes[name].array, off); off += g.attributes[name].array.length; });
          out.setAttribute(name, new THREE.BufferAttribute(arr, 3));
        });
        out.setIndex(index);
        parts.forEach((g) => g.dispose());
        const m = new THREE.Mesh(out, mat);
        m.name = 'kit'; m.receiveShadow = true; m.castShadow = !!cast;
        return m;
      },
      get size() { return parts.length; },
    };
  }
  function plane(mat, w, h, x, y, z, rx, ry) {
    const m = new THREE.Mesh(cachedGeo('pl' + w + ',' + h, () => new THREE.PlaneGeometry(w, h)), mat);
    m.position.set(x, y, z); m.rotation.set(rx || 0, ry || 0, 0); m.receiveShadow = true;
    return m;
  }

  /* ---------- textures for buildings and boards ---------- */
  const facadeMat = () => shared('facade', () => {
    const t = makeTex(512, 256, (g, w, h) => {
      const walls = ['#d98c5f', '#e7c36a', '#7fb3a6', '#c97b84'];
      for (let i = 0; i < 4; i++) {
        const x = i * 128;
        g.fillStyle = walls[i]; g.fillRect(x, 0, 128, h);
        g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(x, 0, 4, h); g.fillRect(x, 118, 128, 8);
        [22, 76].forEach((wx) => {
          g.fillStyle = '#5a3a26'; g.fillRect(x + wx - 4, 30, 38, 62);
          g.fillStyle = '#2d4a63'; g.fillRect(x + wx, 34, 30, 54);
          g.fillStyle = '#e9d7b0'; g.fillRect(x + wx + 14, 34, 3, 54); g.fillRect(x + wx, 58, 30, 3);
        });
        g.fillStyle = '#4b2e1c'; g.fillRect(x + 42, 160, 46, 96);
        g.fillStyle = '#d9a441'; g.fillRect(x + 76, 206, 6, 6);
        g.fillStyle = ['#1d4ed8', '#b91c1c', '#15803d', '#7c2d92'][i]; g.fillRect(x + 14, 134, 100, 22);
        g.fillStyle = '#fff'; g.font = '700 16px sans-serif'; g.textAlign = 'center';
        g.fillText(['चाय घर', 'किराना', 'मिठाई', 'कपड़े'][i], x + 64, 151);
      }
    }, 3, 1);
    return stdMat({ map: t });
  });
  // Railway station jaisa peela board
  function boardMat(hindi, english, duck) {
    return shared('board' + english + (duck ? 'D' : ''), () => {
      const t = makeTex(512, 256, (g, w, h) => {
        g.fillStyle = '#f7c51e'; g.fillRect(0, 0, w, h);
        g.strokeStyle = '#111'; g.lineWidth = 12; g.strokeRect(10, 10, w - 20, h - 20);
        g.fillStyle = '#111'; g.textAlign = 'center';
        g.font = '900 66px sans-serif'; g.fillText(hindi, w / 2, 88, w - 50);
        g.font = '900 56px Arial'; g.fillText(english, w / 2, 156, w - 50);
        if (duck) {
          g.fillStyle = '#b91c1c'; g.fillRect(16, 180, w - 32, 60);
          g.fillStyle = '#fff'; g.font = '900 40px sans-serif'; g.fillText('▼  झुकें  •  DUCK  ▼', w / 2, 224, w - 50);
        } else { g.font = '700 30px Arial'; g.fillText('NEON METRO LINE', w / 2, 216); }
      });
      return stdMat({ map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.32 });
    });
  }
  const STATIONS = [['नियॉन सिटी', 'NEON CITY'], ['मेट्रो नगर', 'METRO NAGAR'], ['हिमगिरी', 'HIMGIRI'], ['सूर्य गंज', 'SURYA GANJ']];

  /* ---------- duck signboard (obstacle) ---------- */
  function buildSign(i) {
    const g = new THREE.Group(), k = kit(), [hi, en] = STATIONS[i % STATIONS.length];
    [-1.0, 1.0].forEach((x) => {
      k.cyl('#59636f', x, 1.62, 0, 0.07, 3.24, 10);
      k.box('#2f353d', x, 0.06, 0, 0.3, 0.12, 0.3);
      for (let s = 0; s < 4; s++) k.cyl(s % 2 ? '#111111' : '#f7c51e', x, 0.25 + s * 0.2, 0, 0.082, 0.2, 10);
      k.ball('#cbd2da', x, 3.28, 0, 0.17);
    });
    k.box('#2f353d', 0, 2.15, 0, 2.08, 1.2, 0.12);                 // frame
    k.box('#3b4350', 0, 2.84, -0.06, 2.3, 0.08, 0.34);             // chhajja
    [[-0.94, 2.69], [0.94, 2.69], [-0.94, 1.62], [0.94, 1.62]].forEach(([x, y]) => k.ball('#d6dbe1', x, y, -0.07, 0.06));
    g.add(k.build(gloss(), true));
    [-0.55, 0.55].forEach((x) => { const lamp = plane(MAT.lampOn, 0.3, 0.05, x, 2.79, -0.22, Math.PI / 2, 0); g.add(lamp); });
    g.add(plane(boardMat(hi, en, true), 1.94, 1.07, 0, 2.15, -0.065, 0, Math.PI));
    return g;
  }
  function trackBoard(g, k, x, z, side, i) {
    const [hi, en] = STATIONS[i % STATIONS.length];
    [-1, 1].forEach((d) => k.cyl('#59636f', x, 1.3, z + d * 1.15, 0.06, 2.6, 8));
    k.box('#2f353d', x + side * 0.05, 2.2, z, 0.08, 1.35, 2.7);
    g.add(plane(boardMat(hi, en, false), 2.55, 1.22, x - side * 0.02, 2.2, z, 0, -side * Math.PI / 2));
  }

  /* ---------- scenery per location ---------- */
  function pine(k, x, z, s, snowy) {
    k.cyl('#5b3b22', x, 0.8 * s, z, 0.18 * s, 1.6 * s, 6);
    for (let i = 0; i < 3; i++) {
      k.cone(snowy ? '#2f6b4f' : pick(['#1f6b2c', '#2d7d33', '#165c28']), x, (1.9 + i * 0.95) * s, z, (1.35 - i * 0.3) * s, 1.6 * s, 7);
      if (snowy) k.cone('#f4f9ff', x, (2.42 + i * 0.95) * s, z, (0.62 - i * 0.13) * s, 0.62 * s, 7);
    }
  }
  function platform(k, side, color, edge) {
    k.box(color, side * 5.6, 0.22, 0, 2.6, 0.55, 40);
    k.box(edge, side * 4.45, 0.53, 0, 0.34, 0.06, 40);
  }
  function lampPost(g, k, side, z) {
    k.cyl('#232830', side * 4.9, 2.8, z, 0.07, 4.6, 8);
    k.box('#232830', side * 4.45, 5.05, z, 1.1, 0.09, 0.09);
    const bulb = new THREE.Mesh(cachedGeo('bulb', () => new THREE.SphereGeometry(0.17, 8, 6)), MAT.lampOn);
    bulb.position.set(side * 3.95, 4.95, z); g.add(bulb);
    const glow = glowSprite(0xffe6b0, 3.2, 0.5); glow.position.copy(bulb.position); g.add(glow);
    env.lampGlows.push(glow);
  }

  const SCENERY = [
    // 0 snow mountains
    (g, k, side, v) => {
      for (let z = -18; z < 20; z += 5.5) k.ball('#e3eefb', side * rand(6.4, 7.6), -0.12, z, rand(1.4, 2.2), rand(0.45, 0.8), rand(2.6, 4)); // QA: lane se door, chapte — rukawat jaise na lagein
      for (let i = 0; i < 6; i++) pine(k, side * rand(7.5, 17), -18 + i * 7 + rand(-2, 2), rand(0.8, 1.35), true);
      for (let i = 0; i < 2; i++) {
        const x = side * rand(28, 42), z = -12 + i * 22 + v * 5, h = rand(18, 30), r = h * 0.62;
        k.cone('#6d84a6', x, h / 2 - 1, z, r, h, 7);
        k.cone('#f7fbff', x, h * 0.82 - 1, z, r * 0.37, h * 0.37, 7);
      }
    },
    // 1 forest
    (g, k, side) => {
      for (let i = 0; i < 9; i++) {
        const x = side * rand(5.4, 9), z = -19 + i * 4.4 + rand(-1, 1);
        k.ball(pick(['#2f7d32', '#3f9142', '#256b2a']), x, 0.4, z, rand(1, 2), rand(0.7, 1.3), rand(1, 2));
        if (i % 3 === 0) k.rock('#7b7f78', side * rand(4.8, 6), 0.2, z + 2, rand(0.6, 1.2), 0.6, rand(0.6, 1.1));
      }
      for (let i = 0; i < 9; i++) {
        const x = side * rand(7.5, 20), z = -19 + i * 4.4 + rand(-2, 2), h = rand(3, 6);
        if (i % 2) { pine(k, x, z, rand(1.1, 1.8), false); continue; }
        k.cyl('#6b4426', x, h / 2, z, 0.3, h, 6);
        for (let j = 0; j < 3; j++) k.ball(pick(['#2e8b36', '#3da043', '#1f7030']), x + rand(-1, 1), h + rand(0, 1.3), z + rand(-1, 1), rand(2.4, 3.6));
      }
      for (let i = 0; i < 2; i++) k.ball('#2c6b3a', side * 36, 0, -10 + i * 22, 22, rand(12, 18), 26);
    },
    // 2 neon city
    (g, k, side, v) => {
      platform(k, side, '#8d929c', '#facc15');
      g.add(plane(MAT.wall, 40, 6.4, side * 7.1, 3.2, 0, 0, side > 0 ? -Math.PI / 2 : Math.PI / 2));
      k.box('#5b6675', side * 7.1, 6.55, 0, 0.5, 0.35, 40);
      [-14, 6].forEach((z) => k.box('#9aa0aa', side * 6.75, 3.2, z, 0.55, 6.4, 0.55));
      for (let i = 0; i < 2; i++) {
        const h = rand(13, 27), w = rand(6, 9), x = side * rand(12.5, 17), z = -13 + i * 23 + rand(-3, 3);
        const b = new THREE.Mesh(cachedGeo('uBox', () => new THREE.BoxGeometry(1, 1, 1)), MAT.building);
        b.scale.set(w, h, w); b.position.set(x, h / 2, z); g.add(b);
        k.box('#1f2735', x, h + 0.4, z, w * 0.7, 0.8, w * 0.7);
        k.cyl('#9aa4b2', x, h + 2, z, 0.08, 3, 6);
      }
      lampPost(g, k, side, v ? -6 : 14);
      const neon = kit();
      [-16, -4, 8].forEach((z, i) => neon.box(i % 2 ? '#22d3ee' : '#f472b6', side * 6.82, 5.6, z, 0.1, 0.14, 7));
      neon.box('#facc15', side * 6.82, 1.1, 2, 0.1, 0.12, 30);
      g.add(neon.build(glowing()));
    },
    // 3 purani galiyan
    (g, k, side, v) => {
      platform(k, side, '#9a7b60', '#c9a27a');
      for (let i = 0; i < 4; i++) {
        const z = -15 + i * 10, h = 6 + ((i + v + (side > 0 ? 1 : 0)) % 3) * 1.6, x = side * (7.2 + (i % 2) * 0.35);
        k.box(pick(['#c9855c', '#d9b56a', '#86a89c', '#b97f86']), x + side * 1.6, h / 2, z, 3.1, h, 9.6);
        const f = plane(facadeMat(), 9.6, h - 0.4, x - side * 0.01, (h - 0.4) / 2 + 0.2, z, 0, side > 0 ? -Math.PI / 2 : Math.PI / 2);
        g.add(f);
        k.box('#7a3b2a', x + side * 1.5, h + 0.2, z, 3.6, 0.4, 9.8);
        k.box(pick(['#dc2626', '#2563eb', '#f59e0b', '#16a34a']), x - side * 0.55, 2.95, z - 1.5, 1.1, 0.1, 3.2, 0, 0, side * -0.35);
        k.box('#5a3a26', x - side * 0.4, 3.7, z + 2.4, 0.8, 0.12, 3);
        for (let r = -1; r <= 1; r++) k.box('#3b2a1c', x - side * 0.78, 4.05, z + 2.4 + r * 1.3, 0.07, 0.6, 0.07);
      }
      k.cyl('#6b4a2e', side * 4.9, 3.6, v ? -8 : 8, 0.11, 7.2, 6);
      for (let i = 0; i < 3; i++) k.cyl('#a8432f', side * 5.6, 0.85, -12 + i * 11, 0.32, 0.65, 8);
      if (side > 0) {
        for (let j = 0; j < 2; j++) {
          const z = -10 + j * 20;
          k.box('#333333', 0, 11.6, z, 14, 0.03, 0.03);
          for (let x = -6; x <= 6; x += 1.2) k.cone(pick(['#ef4444', '#facc15', '#22c55e', '#3b82f6', '#ec4899']), x, 11.3, z, 0.28, 0.55, 3, Math.PI);
        }
      }
    },
    // 4 dark cave
    (g, k, side, v) => {
      for (let z = -20; z <= 20; z += 4) {
        k.rock(pick(['#4a3f55', '#3b3346', '#574a61']), side * rand(7.6, 8.8), rand(1, 2.5), z, rand(4, 5.5), rand(4, 7), rand(5, 6.5));
        k.rock(pick(['#3b3346', '#2e2838']), side * rand(8, 9.5), rand(6.5, 9), z + 2, rand(5, 7), rand(5, 7), 6);
        k.rock('#2e2838', side * rand(3, 6), rand(14, 15.5), z + 1, rand(6, 8), rand(3, 4), 6);
        k.cone('#554a63', side * rand(1.5, 6), rand(12.2, 13), z, rand(0.3, 0.7), rand(1.2, 2.6), 6, Math.PI);
      }
      for (let i = 0; i < 3; i++) k.cone('#4a3f55', side * rand(4.7, 5.6), 0.5, -14 + i * 13 + rand(-2, 2), rand(0.3, 0.55), rand(0.9, 1.8), 6);
      const c = kit();
      for (let i = 0; i < 4; i++) {
        const z = -16 + i * 10 + v * 3, color = pick(['#5ff3ff', '#d38bff', '#7dffb0']);
        for (let j = 0; j < 3; j++) c.cone(color, side * (5.5 + j * 0.22), 0.55 + (j % 2) * 0.3 + (i % 2) * 2.2, z + j * 0.3, 0.14, 0.9, 5, 0, 0, side * (0.3 + j * 0.2));
      }
      g.add(c.build(glowing()));
      k.cyl('#6b4a2e', side * 5.3, 2.3, v ? 6 : -10, 0.09, 1.1, 6);
      const fire = glowSprite(0xff9a3c, 2.6, 0.9); fire.position.set(side * 5.3, 3.1, v ? 6 : -10); g.add(fire);
    },
    // 5 desert
    (g, k, side, v) => {
      for (let i = 0; i < 4; i++) k.ball(pick(['#e0b56c', '#d3a35a', '#e9c27c']), side * rand(11, 22), -0.6, -16 + i * 11, rand(9, 14), rand(3, 6.5), rand(10, 16));
      for (let i = 0; i < 3; i++) {
        const x = side * rand(5.4, 9), z = -14 + i * 13 + rand(-3, 3), h = rand(2.2, 3.8);
        k.cyl('#3f7d45', x, h / 2, z, 0.26, h, 8); k.ball('#3f7d45', x, h, z, 0.52);
        [-1, 1].forEach((d) => { k.cyl('#3f7d45', x, h * 0.55, z + d * 0.4, 0.14, 0.8, 6, Math.PI / 2); k.cyl('#3f7d45', x, h * 0.55 + 0.5, z + d * 0.75, 0.15, 1.1, 6); });
        k.rock('#a9794a', side * rand(4.8, 7), 0.1, z + 5, rand(0.6, 1.3), 0.6, rand(0.6, 1.2));
      }
      const x = side * rand(30, 40), h = rand(14, 22);
      k.cone('#c98f4e', x, h / 2 - 1, v ? 8 : -8, h * 0.8, h, 4, 0, Math.PI / 4);
    },
    // 6 river bridge
    (g, k, side, v) => {
      g.add(plane(water(), 60, 40, side * 36, -3.2, 0, -Math.PI / 2));
      k.box('#6b7280', side * 5.3, -0.25, 0, 1.6, 0.5, 40);
      for (let z = -19; z <= 19; z += 3.8) k.box('#d1d5db', side * 5.9, 0.65, z, 0.12, 1.3, 0.12);
      k.box('#e5e7eb', side * 5.9, 1.3, 0, 0.14, 0.12, 40);
      k.box('#b91c1c', side * 6.3, 5.6, 0, 0.3, 0.3, 40);
      for (let z = -20; z < 20; z += 10) {
        k.box('#b91c1c', side * 6.3, 2.8, z, 0.3, 5.6, 0.3);
        k.box('#dc2626', side * 6.3, 2.8, z + 5, 0.2, 11.4, 0.2, (z / 10) % 2 ? 1.06 : -1.06);
      }
      [-10, 10].forEach((z) => k.box('#7c7f86', side * 4.6, -2, z, 1.4, 3.4, 1.8));
      for (let i = 0; i < 6; i++) k.rock('#6f746b', side * rand(10, 30), -3, rand(-18, 18), rand(1, 3), rand(0.6, 1.6), rand(1, 3));
      const glint = kit(); // paani par suraj ki chamak (fake reflection streaks)
      for (let i = 0; i < 9; i++) glint.box(i % 3 ? '#bfe9ff' : '#ffffff', side * rand(9, 34), -3.06, rand(-19, 19), rand(1.2, 3.4), 0.04, 0.22);
      g.add(glint.build(glowing()));
      if (v && side > 0) { k.box('#7a4a2b', 17, -2.8, 4, 2, 0.8, 5); k.cyl('#e5e7eb', 17, -1, 4, 0.06, 3, 6); k.cone('#f8fafc', 17, -0.6, 4.8, 0.9, 2.4, 3); }
      for (let i = 0; i < 2; i++) {
        k.ball('#3e8a45', side * 58, -3, -10 + i * 22, 30, rand(12, 20), 30);
        pine(k, side * rand(42, 46), rand(-18, 18), 1.6, false);
      }
    },
    // 7 station & factory
    (g, k, side, v) => {
      platform(k, side, '#a8a29e', '#facc15');
      for (let z = -15; z <= 15; z += 10) {
        k.cyl('#2563eb', side * 6.5, 2.5, z, 0.11, 5, 8);
        k.box('#475569', side * 5.4, 1.05, z + 4, 0.55, 0.1, 2.2); k.box('#475569', side * 5.7, 1.45, z + 4, 0.1, 0.55, 2.2);
      }
      k.box('#b45309', side * 5.9, 5.15, 0, 3.4, 0.16, 40, 0, 0, side * 0.16);
      k.box('#fde68a', side * 4.35, 4.75, 0, 0.1, 0.35, 40);
      if (side > 0 === !v) trackBoard(g, k, side * 5.9, -6, side, v);
      for (let i = 0; i < 3; i++) k.box(pick(['#c2410c', '#0f766e', '#1d4ed8']), side * 9.5, 1.3 + (i === 1 ? 2.6 : 0), -12 + i * 9, 2.6, 2.6, 6);
      const x = side * rand(15, 19);
      k.box('#8b5e4a', x, 3.5, -8, 8, 7, 14);
      for (let i = 0; i < 2; i++) {
        k.cyl('#a8a29e', x + i * 3, 9, -12 + i * 6, 0.7, 13, 10);
        k.cyl('#b91c1c', x + i * 3, 14.5, -12 + i * 6, 0.76, 1.4, 10);
        k.ball('#d6d3d1', x + i * 3, 17, -11 + i * 6, 2.6, 1.8, 2.6);
      }
      k.cyl('#cbd5e1', x, 3.2, 10, 3.2, 6.4, 14); k.ball('#94a3b8', x, 6.4, 10, 6.4, 2, 6.4);
      lampPost(g, k, side, v ? -6 : 14);
    },
    // 8 volcano world: lava channels, glowing cracks, dead trees
    (g, k, side, v) => {
      for (let i = 0; i < 7; i++) k.rock(pick(['#33262b', '#241a1f', '#40303a']), side * rand(5.2, 14), rand(0, 0.6), -18 + i * 6 + rand(-2, 2), rand(1.2, 3.2), rand(0.8, 2.2), rand(1.2, 3));
      for (let i = 0; i < 3; i++) { // jale hue ped
        const x = side * rand(6, 10), z = -14 + i * 13 + rand(-3, 3), h = rand(2.6, 4);
        k.cyl('#1c1418', x, h / 2, z, 0.14, h, 6);
        k.cyl('#1c1418', x + side * 0.5, h * 0.82, z, 0.07, 1.3, 5, 0, 0, side * 0.8);
        k.cyl('#1c1418', x - side * 0.45, h * 0.7, z + 0.3, 0.06, 1.1, 5, 0, 0, side * -0.9);
      }
      if (v && side > 0) { // door jwalamukhi pahad
        k.cone('#3a242c', 34, 10, -4, 17, 23, 8);
        k.cone('#57404a', 34, 15.5, -4, 8.5, 12, 8);
      }
      const lava = kit();
      lava.box('#ff5a1f', side * 6.4, 0.02, 0, 1.15, 0.07, 40);            // lava naali
      lava.box('#ffb020', side * 6.4, 0.06, 0, 0.5, 0.05, 40);
      for (let i = 0; i < 8; i++) lava.box(i % 2 ? '#ff7a2a' : '#ff3d00', side * rand(8, 15), 0.35, rand(-19, 19), rand(0.7, 1.8), 0.09, 0.16, 0, rand(0, 3));
      if (v && side > 0) { lava.cone('#ff6a1f', 34, 21.6, -4, 3.4, 1.6, 8); lava.box('#ff8a2a', 29.5, 13, -4, 0.8, 13, 0.3, 0, 0, 0.42); }
      g.add(lava.build(glowing()));
      const fire = glowSprite(0xff7a2a, 5.5, 0.55); fire.position.set(side * 6.4, 0.9, v ? -8 : 9); g.add(fire); // lava glow hamesha (lamp list mein nahi)
    },
    // 9 ancient temple: stone pillars, statues, stepped pyramid, vines, torches
    (g, k, side, v) => {
      platform(k, side, '#b8a67e', '#8a7648');
      for (let i = 0; i < 4; i++) {
        const z = -15 + i * 10, x = side * 6.6;
        k.box('#a08c60', x, 0.35, z, 1.5, 0.7, 1.5);
        k.cyl('#c2ae80', x, 3.1, z, 0.52, 4.8, 10);
        k.cyl('#a08c60', x, 1.15, z, 0.62, 0.35, 10); k.cyl('#a08c60', x, 5.05, z, 0.62, 0.35, 10);
        k.box('#8a7648', x, 5.65, z, 1.6, 0.55, 1.6);
        k.ball('#3f7a34', x + side * 0.4, rand(3.4, 5.2), z + rand(-0.4, 0.4), rand(0.7, 1.1)); // bel (vine)
        k.cyl('#2e6b2a', x - side * 0.55, 4.2, z + 0.5, 0.05, 2.2, 5);
      }
      k.box('#8a7648', side * 6.6, 6.15, 0, 1.1, 0.5, 40); // upar ki beam
      if (v) { // sher murti (statue)
        const x = side * 5.4, z = 4;
        k.box('#9a8a66', x, 0.5, z, 1.7, 1, 2.6);
        k.ball('#b3a075', x, 1.55, z, 1.15, 1, 2);
        k.ball('#b3a075', x, 2.15, z - 1.15, 0.95);
        k.ball('#8a7648', x, 2.2, z - 1.3, 1.25, 1.15, 0.7);
        k.cyl('#b3a075', x, 1.5, z + 1.35, 0.09, 1.3, 6, 0.9);
      }
      for (let i = 0; i < 5; i++) { const x = side * rand(8, 13), z = -18 + i * 9; pine(k, x, z, rand(0.9, 1.4), false); }
      const px = side * 30; // seedhi-daar pyramid mandir (door)
      for (let i = 0; i < 4; i++) k.box(i % 2 ? '#a8946c' : '#97855e', px, 2 + i * 3.4, v ? 6 : -8, 22 - i * 4.4, 4, 22 - i * 4.4);
      k.box('#6b5a38', px, 16.4, v ? 6 : -8, 4.5, 3.4, 4.5);
      [-10, 10].forEach((z) => {
        k.cyl('#5a4632', side * 4.9, 1.5, z, 0.08, 3, 6);
        const torch = glowSprite(0xffa03c, 2.6, 0.9); torch.position.set(side * 4.9, 3.15, z); g.add(torch);
        env.lampGlows.push(torch);
      });
    },
    // 10 futuristic neon city: holo towers, neon rings, flying cars
    (g, k, side, v) => {
      platform(k, side, '#232946', '#22d3ee');
      const neon = kit();
      for (let i = 0; i < 3; i++) {
        const h = rand(16, 30), w = rand(5.5, 8), x = side * rand(11.5, 16.5), z = -14 + i * 14 + rand(-2, 2);
        k.box(pick(['#141a33', '#1a2145', '#10162c']), x, h / 2, z, w, h, w);
        k.cone('#232946', x, h + 1.6, z, w * 0.42, 3.2, 4, 0, Math.PI / 4);
        const c = pick(['#22d3ee', '#f472b6', '#a78bfa', '#34d399']);
        for (let y = 2.5; y < h - 1; y += 2.6) neon.box(c, x - side * (w / 2 + 0.06), y, z + rand(-w / 3, w / 3), 0.1, 0.32, rand(1.2, 2.6));
        neon.box(c, x, h + 0.15, z, w + 0.25, 0.16, w + 0.25);
        neon.cyl('#e0f2fe', x, h + 3.6, z, 0.09, 1.4, 6);
      }
      neon.box('#22d3ee', side * 7.4, 6.4, 0, 0.14, 0.14, 40);
      neon.box('#f472b6', side * 7.4, 0.65, 0, 0.14, 0.14, 40);
      // udti car (side mein, raaste se door)
      const cz = v ? -9 : 11, cy = rand(8.5, 11);
      k.ball('#2b3560', side * 9.5, cy, cz, 1.1, 0.55, 2.6);
      neon.box('#22d3ee', side * 9.5, cy - 0.32, cz, 0.9, 0.12, 2.2);
      neon.ball('#f8fafc', side * 9.5, cy + 0.28, cz - 0.2, 0.7, 0.4, 1.1);
      g.add(neon.build(glowing()));
      lampPost(g, k, side, v ? 6 : -14);
    },
  ];

  // Ek 40m ka tukda: location + variant (0/1) + entrance
  function buildSegment(place, v, entrance) {
    const P = PLACES[place], g = new THREE.Group(), k = kit();
    const bedMat = shared('bed' + place, () => { const m = MAT.ballast.clone(); m.color.set(P.bed); return m; });
    g.add(plane(bedMat, 11.5, 40, 0, -0.06, 0, -Math.PI / 2));
    if (P.ground !== null) [-1, 1].forEach((s) => k.box(P.ground, s * 25.75, -0.17, 0, 40, 0.2, 40));
    [-1, 1].forEach((side) => SCENERY[place](g, k, side, v));
    // door ki parat (depth): pahad / sheher ki parchaai, dhundh mein ghulti hui
    const SIL = [0x7d9cc4, 0x2c5c38, 0x2c3a5e, 0x8a6a52, 0x17111f, 0xc98f4e, 0x3e7a8a, 0x4a4238, 0x3a1e28, 0x6b7a4a, 0x141a4a][place];
    const cityish = place === 2 || place === 3 || place === 7 || place === 10;
    [-1, 1].forEach((side) => {
      for (let i = 0; i < 3; i++) {
        const x = side * (52 + i * 9 + (v ? 4 : 0)), z = -16 + i * 15 + (side > 0 ? 6 : 0);
        if (cityish) { const h = 17 + ((i * 7 + v * 5 + (side > 0 ? 3 : 0)) % 16); k.box(SIL, x, h / 2 - 2, z, 11, h, 11); }
        else { const h = 15 + ((i * 6 + v * 4 + (side > 0 ? 5 : 0)) % 13); k.cone(SIL, x, h / 2 - 2, z, h * 0.85, h, 7); }
      }
    });

    const sleepers = new THREE.InstancedMesh(cachedGeo('sleeper', () => new THREE.BoxGeometry(2.1, 0.11, 0.42)), MAT.sleeper, 3 * 26);
    const d = new THREE.Object3D(); let n = 0;
    env.LANES.forEach((lx) => {
      [-0.72, 0.72].forEach((off) => k.box('#aeb9c6', lx + off, 0.13, 0, 0.11, 0.17, 40));
      for (let i = 0; i < 26; i++) { d.position.set(lx, 0.03, -19.2 + i * (40 / 26)); d.updateMatrix(); sleepers.setMatrixAt(n++, d.matrix); }
    });
    sleepers.receiveShadow = true; g.add(sleepers);

    // overhead wires + signal (cave aur galiyon mein bhi train line)
    if (v === 0) {
      const gz = 10;
      // QA: taar upar + patle + halke rang ke — camera ke upar kone mein kaale
      // diagonal bankar na katein. Khambhe bhi raaste se door.
      [-7.4, 7.4].forEach((x) => k.cyl('#5b6675', x, 4.4, gz, 0.15, 8.8, 8));
      k.box('#5b6675', 0, 8.65, gz, 15.4, 0.28, 0.28);
      env.LANES.forEach((lx) => { k.box('#46505e', lx, 8.05, gz, 0.04, 1.0, 0.04); k.box('#46505e', lx, 7.55, 0, 0.024, 0.024, 40); });
      k.box('#232830', 3.85, 3.1, gz - 2, 0.42, 1.05, 0.3);
      [['sigR', 0, 3.38, 0x331111, 0xff2233], ['sigG', 1, 2.86, 0x113311, 0x22ff66]].forEach(([key, i, y, c, e]) => {
        const m = shared(key, () => { const mm = stdMat({ color: c, emissive: e, emissiveIntensity: 1 }); env.signalMats[i] = mm; return mm; });
        const s = new THREE.Mesh(cachedGeo('sigBall', () => new THREE.SphereGeometry(0.14, 8, 6)), m);
        s.position.set(3.85, y, gz - 2.18); g.add(s);
      });
    }
    // nayi location ka darwaza
    if (entrance) {
      const z = -18, cave = place === 4;
      if (cave) {
        for (let a = 0; a <= Math.PI + 0.01; a += Math.PI / 12) k.rock('#4a3f55', Math.cos(a) * 9, 2 + Math.sin(a) * 11.5, z, 4.6, 4.6, 4);
      } else {
        [-6.6, 6.6].forEach((x) => k.box('#334155', x, 5, z, 0.5, 10, 0.5));
        k.box('#334155', 0, 10, z, 13.7, 0.4, 0.4);
        const label = P.name.slice(P.name.indexOf(' ') + 1).toUpperCase();
        const mat = shared('gate' + place, () => {
          const t = makeTex(1024, 160, (c, w, h) => {
            c.fillStyle = '#0f3d8a'; c.fillRect(0, 0, w, h);
            c.strokeStyle = '#fff'; c.lineWidth = 10; c.strokeRect(10, 10, w - 20, h - 20);
            c.fillStyle = '#fff'; c.textAlign = 'center'; c.font = '900 76px Arial'; c.fillText(label, w / 2, 108, w - 60);
          });
          return stdMat({ map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.4 });
        });
        g.add(plane(mat, 9, 1.4, 0, 9.1, z - 0.3, 0, Math.PI));
      }
    }
    g.add(k.build(matte()));
    return g;
  }

  /* ---------- metro train ---------- */
  const LIVERY = [
    { body: '#eef2f7', band: '#0b66c3', trim: '#f97316' },
    { body: '#efe3c0', band: '#8c1d2b', trim: '#8c1d2b' },
    { body: '#1f4e9c', band: '#f6c615', trim: '#f6c615' },
    { body: '#d5dbe2', band: '#c81e2b', trim: '#1f2937' },
  ];
  function sideTex(i) {
    const L = LIVERY[i];
    return shared('tside' + i, () => makeTex(1024, 256, (g, w, h) => {
      g.fillStyle = L.body; g.fillRect(0, 0, w, h);
      g.fillStyle = L.band; g.fillRect(0, 160, w, 46);
      g.fillStyle = L.trim; g.fillRect(0, 214, w, 10); g.fillRect(0, 26, w, 8);
      const glass = (x, y, ww, hh) => {
        const gr = g.createLinearGradient(x, y, x + ww, y + hh);
        gr.addColorStop(0, '#cdeeff'); gr.addColorStop(0.35, '#33536f'); gr.addColorStop(0.7, '#0e1a27'); gr.addColorStop(1, '#4b7a99');
        g.fillStyle = '#1b222c'; g.beginPath(); g.roundRect(x - 5, y - 5, ww + 10, hh + 10, 14); g.fill();
        g.fillStyle = gr; g.beginPath(); g.roundRect(x, y, ww, hh, 10); g.fill();
      };
      [24, 318, 394, 688, 764].forEach((x, n) => glass(x, 54, n === 0 ? 150 : n === 1 || n === 3 ? 62 : 150, 88));
      [200, 570, 934].forEach((x) => {
        g.fillStyle = '#b9c3cf'; g.fillRect(x, 40, 92, 208);
        g.strokeStyle = '#2b3440'; g.lineWidth = 4; g.strokeRect(x, 40, 92, 208); g.beginPath(); g.moveTo(x + 46, 40); g.lineTo(x + 46, 248); g.stroke();
        glass(x + 9, 60, 28, 88); glass(x + 55, 60, 28, 88);
      });
      g.fillStyle = '#fff'; g.font = '900 30px sans-serif'; g.textAlign = 'center';
      g.fillText('NEON METRO', 468, 195); g.fillText('नियॉन मेट्रो', 850, 195);
      const dirt = g.createLinearGradient(0, h - 50, 0, h);
      dirt.addColorStop(0, 'rgba(20,20,26,0)'); dirt.addColorStop(1, 'rgba(20,20,26,.55)');
      g.fillStyle = dirt; g.fillRect(0, h - 50, w, 50);
    }));
  }
  function frontTex(i) {
    const L = LIVERY[i];
    return shared('tfront' + i, () => makeTex(512, 640, (g, w, h) => {
      g.fillStyle = L.body; g.fillRect(0, 0, w, h);
      g.fillStyle = '#0c1118'; g.beginPath(); g.roundRect(100, 18, 312, 66, 12); g.fill();
      g.fillStyle = '#ffb020'; g.font = '900 36px sans-serif'; g.textAlign = 'center'; g.fillText('NEON LOCAL', w / 2, 63, 290);
      const gr = g.createLinearGradient(40, 100, 470, 330);
      gr.addColorStop(0, '#d5f1ff'); gr.addColorStop(0.4, '#2b4a66'); gr.addColorStop(1, '#0a131f');
      g.fillStyle = '#141a22'; g.beginPath(); g.roundRect(30, 98, 452, 252, 40); g.fill();
      g.fillStyle = gr; [46, 262].forEach((x) => { g.beginPath(); g.roundRect(x, 112, 204, 222, 24); g.fill(); });
      g.strokeStyle = '#05080c'; g.lineWidth = 7;
      [[96, 318, 190, 220], [312, 318, 406, 220]].forEach(([a, b, c, d]) => { g.beginPath(); g.moveTo(a, b); g.lineTo(c, d); g.stroke(); });
      g.fillStyle = L.band; g.fillRect(0, 372, w, 120);
      g.fillStyle = L.trim; g.fillRect(0, 492, w, 16);
      g.fillStyle = '#fff'; g.font = '900 44px sans-serif'; g.fillText('4' + (210 + i * 7), w / 2, 448);
      for (let x = -40; x < w; x += 70) { g.fillStyle = '#f6c615'; g.beginPath(); g.moveTo(x, h); g.lineTo(x + 36, h - 70); g.lineTo(x + 70, h - 70); g.lineTo(x + 34, h); g.fill(); }
      [86, 426].forEach((x) => { g.fillStyle = '#121720'; g.beginPath(); g.roundRect(x - 52, 508, 104, 56, 24); g.fill(); });
    }));
  }
  const trainTexMat = (key, map) => shared(key, () => new THREE.MeshPhongMaterial({ map, shininess: 60, specular: 0x444444, envMap: envTex, reflectivity: 0.14, combine: THREE.MixOperation }));
  function roundedShape(w, y0, y1, r) {
    const s = new THREE.Shape(), x = w / 2;
    s.moveTo(-x, y0); s.lineTo(x, y0); s.lineTo(x, y1 - r); s.quadraticCurveTo(x, y1, x - r, y1);
    s.lineTo(-x + r, y1); s.quadraticCurveTo(-x, y1, -x, y1 - r); s.lineTo(-x, y0);
    return s;
  }
  // gol kono wala front: texture pura face par fit
  function faceGeo() {
    return cachedGeo('face', () => {
      const geo = new THREE.ShapeGeometry(roundedShape(2.05, 0.55, 3.47, 0.55), 6);
      const p = geo.attributes.position, uv = geo.attributes.uv;
      for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + 1.025) / 2.05, (p.getY(i) - 0.55) / 2.92);
      return geo;
    });
  }
  function buildTrain(length, livery) {
    const i = livery % LIVERY.length, L = LIVERY[i], g = new THREE.Group(), k = kit();
    const half = length / 2, coach = (length - 0.5) / 2;
    const side = trainTexMat('tsideM' + i, sideTex(i));
    [-1, 1].forEach((end) => {
      const cz = end * (coach / 2 + 0.25);
      const shell = new THREE.ExtrudeGeometry(roundedShape(2.05, 0.55, 3.47, 0.55), { depth: coach, bevelEnabled: false, curveSegments: 5 });
      shell.translate(0, 0, -coach / 2);
      k.add(shell, L.body, 0, 0, cz, 1, 1, 1);
      shell.dispose();
      [-1, 1].forEach((s) => g.add(plane(side, coach - 0.1, 2.3, s * 1.032, 1.75, cz, 0, s * Math.PI / 2)));
      k.box('#8c96a3', 0, 3.5, cz, 1.3, 0.14, coach - 1.2);
      for (let z = -coach / 2 + 2; z < coach / 2 - 1; z += 4) { k.box('#59636f', 0, 3.6, cz + z, 1.1, 0.24, 1.9); k.box('#2b313a', 0, 3.74, cz + z, 0.8, 0.05, 1.5); }
      k.box('#171b22', 0, 0.48, cz, 1.9, 0.2, coach - 0.3);
      k.box('#2b313a', 0, 0.3, cz, 1.5, 0.32, coach * 0.4);
      [-coach / 2 + 1.9, coach / 2 - 1.9].forEach((bz) => {
        k.box('#2b313a', 0, 0.42, cz + bz, 1.75, 0.22, 2.3);
        [-0.7, 0.7].forEach((dz) => [-0.72, 0.72].forEach((x) => {
          k.cyl('#4b5563', x, 0.36, cz + bz + dz, 0.32, 0.14, 12, 0, 0, Math.PI / 2);
          k.cyl('#c3ccd6', x * 1.11, 0.36, cz + bz + dz, 0.12, 0.05, 8, 0, 0, Math.PI / 2);
        }));
      });
    });
    k.box('#15181e', 0, 1.95, 0, 1.75, 2.6, 0.6);                  // coach ke beech ka joint
    // pantograph
    k.box('#2b313a', 0.3, 4.0, half - 4, 0.06, 0.9, 0.06, 0, 0, 0.5);
    k.box('#2b313a', 0.3, 4.6, half - 4, 0.06, 0.8, 0.06, 0, 0, -0.6);
    k.box('#2b313a', 0, 4.98, half - 4, 1.5, 0.07, 0.2);
    // buffers + cowcatcher
    [-half - 0.14, half + 0.14].forEach((z) => {
      const d = Math.sign(z);
      [-0.65, 0.65].forEach((x) => { k.cyl('#9aa4b2', x, 0.7, z, 0.07, 0.3, 8, Math.PI / 2); k.cyl('#3b4350', x, 0.7, z + d * 0.16, 0.17, 0.07, 10, Math.PI / 2); });
      k.box('#20252d', 0, 0.3, z - d * 0.1, 1.9, 0.3, 0.2, d * 0.35);
      k.box('#20252d', 0, 0.6, z, 0.22, 0.16, 0.5);
    });
    g.add(k.build(gloss(), true));
    const front = trainTexMat('tfrontM' + i, frontTex(i));
    g.add(plane(front, 1, 1, 0, 0, 0)); g.children[g.children.length - 1].visible = false;
    const nose = new THREE.Mesh(faceGeo(), front); nose.position.z = -half - 0.012; nose.rotation.y = Math.PI; g.add(nose);
    const tailFace = new THREE.Mesh(faceGeo(), front); tailFace.position.z = half + 0.012; g.add(tailFace);
    [-0.68, 0.68].forEach((x) => {
      const lamp = new THREE.Mesh(cachedGeo('hlamp', () => new THREE.CircleGeometry(0.13, 12)), MAT.lampOn);
      lamp.position.set(x, 0.99, -half - 0.03); lamp.rotation.y = Math.PI; g.add(lamp);
      const glow = glowSprite(0xfff0bd, 2.2, 0.9); glow.position.set(x, 0.99, -half - 0.35); g.add(glow);
      const beam = new THREE.Mesh(cachedGeo('beam', () => new THREE.ConeGeometry(1.4, 13, 10, 1, true)), MAT.beam);
      beam.rotation.x = Math.PI / 2; beam.position.set(x, 0.92, -half - 6.6); g.add(beam);
    });
    const red = glowSprite(0xff4455, 1.1, 0.8); red.position.set(0, 0.99, half + 0.3); g.add(red);
    g.userData = { length, topY: TRAIN_TOP };
    return g;
  }

  /* ---------- pickups ---------- */
  const star = () => cachedGeo('star', () => {
    const s = new THREE.Shape();
    for (let i = 0; i < 10; i++) { const a = Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 0.22 : 0.52; s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
    const geo = new THREE.ExtrudeGeometry(s, { depth: 0.14, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 1 });
    geo.translate(0, 0, -0.07);
    return geo;
  });
  const PICKUP = {
    magnet(k) {
      k.add(G.torus(Math.PI), '#e11d48', 0, 0.05, 0, 0.72, 0.72, 1.3, 0, 0, 0);
      [-0.36, 0.36].forEach((x) => { k.box('#e11d48', x, -0.12, 0, 0.16, 0.34, 0.2); k.box('#f1f5f9', x, -0.36, 0, 0.17, 0.16, 0.21); });
    },
    shield(k) {
      k.box('#0284c7', 0, 0.12, 0, 0.72, 0.5, 0.16); k.cone('#0284c7', 0, -0.33, 0, 0.36, 0.42, 4, Math.PI, Math.PI / 4);
      k.box('#e0f2fe', 0, 0.08, 0, 0.12, 0.48, 0.2); k.box('#e0f2fe', 0, 0.14, 0, 0.46, 0.12, 0.2);
    },
    sneakers(k) {
      [[-0.2, -0.12], [0.2, 0.14]].forEach(([x, y]) => {
        k.box('#f8fafc', x, y - 0.14, 0, 0.3, 0.1, 0.62); k.box('#059669', x, y, 0.06, 0.28, 0.2, 0.48);
        k.box('#059669', x, y + 0.17, -0.1, 0.26, 0.2, 0.22); k.box('#fde047', x, y + 0.02, 0.1, 0.3, 0.05, 0.3);
      });
    },
    jet(k) {
      [-0.22, 0.22].forEach((x) => {
        k.cyl('#dc2626', x, 0.04, 0, 0.18, 0.66, 12); k.ball('#f87171', x, 0.37, 0, 0.36);
        k.cone('#475569', x, -0.37, 0, 0.17, 0.2, 10);
        k.cone('#fb923c', x, -0.62, 0, 0.11, 0.34, 8, Math.PI);
      });
      k.box('#94a3b8', 0, 0.08, 0, 0.18, 0.4, 0.16);
    },
    boost(k) {
      k.box('#06b6d4', 0.08, 0.22, 0, 0.24, 0.55, 0.16, 0, 0, -0.35);
      k.box('#a5f3fc', -0.1, -0.2, 0, 0.24, 0.55, 0.16, 0, 0, -0.35);
      k.box('#fde047', 0, 0, 0, 0.34, 0.16, 0.18, 0, 0, -0.35);
    },
    star(k) { k.add(star(), '#fde047', 0, 0, 0, 1.1, 1.1, 1.4); },
    box(k) {
      k.box('#7c3aed', 0, -0.08, 0, 0.72, 0.56, 0.6); k.box('#a78bfa', 0, 0.27, 0, 0.8, 0.16, 0.68);
      k.box('#fbbf24', 0, -0.02, 0, 0.14, 0.74, 0.7);
      [-0.33, 0.33].forEach((z) => {                                 // chaabi
        k.add(G.torus(Math.PI * 2), '#fde047', 0, 0.05, z * 1.1, 0.2, 0.2, 0.4);
        k.box('#fde047', 0, -0.17, z * 1.1, 0.05, 0.24, 0.04); k.box('#fde047', 0.06, -0.26, z * 1.1, 0.09, 0.05, 0.04);
      });
    },
    double(k) {
      [-0.2, 0.2].forEach((x) => k.add(star(), '#f59e0b', x, x * 0.6, x * 0.2, 0.75, 0.75, 1.3));
    },
    invinc(k) { k.add(star(), '#f59e0b', 0, 0, 0, 1.35, 1.35, 1.5); k.add(G.torus(Math.PI * 2), '#fde047', 0, 0, 0, 0.85, 0.85, 0.5); },
    finder(k) {
      k.add(G.torus(Math.PI * 2), '#22c55e', 0, 0, 0, 0.8, 0.8, 0.45);
      k.box('#f8fafc', 0, 0, 0.06, 0.62, 0.62, 0.08);
      k.cone('#dc2626', 0, 0.17, 0.12, 0.13, 0.36, 4);
      k.cone('#2563eb', 0, -0.17, 0.12, 0.13, 0.36, 4, Math.PI);
    },
    slowmo(k) {
      k.add(G.torus(Math.PI * 2), '#38bdf8', 0, 0, 0, 0.8, 0.8, 0.45);
      k.box('#f0f9ff', 0, 0, 0.05, 0.64, 0.64, 0.08);
      k.box('#0369a1', 0, 0.14, 0.12, 0.07, 0.3, 0.05);
      k.box('#0369a1', 0.11, 0, 0.12, 0.24, 0.07, 0.05);
    },
  };
  function buildPickup(id, color) {
    const g = new THREE.Group(), k = kit();
    PICKUP[id](k);
    g.add(k.build(item(), true));
    const ring = new THREE.Mesh(cachedGeo('ring', () => new THREE.TorusGeometry(0.68, 0.035, 6, 20)),
      shared('ringMat', () => stdMat({ color: 0xfbbf24, emissive: 0xcc8800, emissiveIntensity: 0.7 })));
    ring.name = 'ring'; g.add(ring);
    g.add(glowSprite(new THREE.Color(color).getHex(), 2.2, 0.45));
    return g;
  }
  // runner ki peeth par jetpack
  function buildBackpack() {
    const g = new THREE.Group(), k = kit();
    PICKUP.jet(k);
    g.add(k.build(item()));
    [-0.22, 0.22].forEach((x) => { const f = glowSprite(0xff8a2a, 0.9, 0.95); f.position.set(x, -0.72, 0); f.name = 'flame'; g.add(f); });
    g.scale.setScalar(0.85);
    return g;
  }

  return { buildSegment, buildSign, buildTrain, buildPickup, buildBackpack, SIGN_COUNT: STATIONS.length };
}
