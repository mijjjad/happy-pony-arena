// Weapons: ballistics, melee arcs, first-person view models, and the small
// violent details that sell realism (recoil, casings, blood, muzzle smoke).
import * as THREE from 'three';
import { RNG, clamp, lerp, damp } from '../core/rng.js';
import { itemMaterial } from '../render/materials.js';

export const WEAPONS = {
  fists: { name: '拳头', type: 'melee', dmg: 9, reach: 1.5, rate: 1.6, stamina: 4, noise: 2, desc: '至少你还有手。' },
  knife: { name: '猎刀', type: 'melee', dmg: 34, reach: 1.6, rate: 1.5, stamina: 6, noise: 2, bleed: true, desc: '安静、快速，但要贴上去。' },
  machete: { name: '砍刀', type: 'melee', dmg: 52, reach: 1.9, rate: 1.15, stamina: 10, noise: 3, bleed: true },
  crowbar: { name: '撬棍', type: 'melee', dmg: 44, reach: 1.9, rate: 1.0, stamina: 12, noise: 4 },
  pipe: { name: '钢管', type: 'melee', dmg: 36, reach: 2.0, rate: 1.1, stamina: 11, noise: 4 },
  bat: { name: '钉棒球棍', type: 'melee', dmg: 48, reach: 2.1, rate: 0.9, stamina: 13, noise: 5, stagger: true },
  axe: { name: '消防斧', type: 'melee', dmg: 68, reach: 1.9, rate: 0.7, stamina: 17, noise: 5, stagger: true },
  pistol: { name: 'M1911', type: 'gun', dmg: 46, rpm: 210, mag: 7, ammo: 'pistol_ammo', reload: 1.9, spread: 0.018, recoil: 1.7, noise: 55, range: 85, headMult: 3.2, desc: '可靠的老伙计。子弹不多。' },
  smg: { name: '冲锋枪', type: 'gun', dmg: 27, rpm: 620, mag: 30, ammo: 'pistol_ammo', reload: 2.4, spread: 0.04, recoil: 1.0, noise: 60, range: 60, headMult: 2.4 },
  shotgun: { name: '泵动霰弹枪', type: 'gun', dmg: 26, pellets: 8, rpm: 62, mag: 5, ammo: 'shotgun_shells', reload: 3.0, spread: 0.06, recoil: 4.2, noise: 75, range: 30, headMult: 2.0, pump: true },
  rifle: { name: '栓动步枪', type: 'gun', dmg: 115, rpm: 42, mag: 5, ammo: 'rifle_ammo', reload: 2.8, spread: 0.006, recoil: 3.4, noise: 90, range: 260, headMult: 4.0, bolt: true, zoom: 2.4 },
};

// ---------------------------------------------------------------------------
// First-person view model
// ---------------------------------------------------------------------------
export function buildViewModel(weaponId) {
  const g = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0x3b3d3a, roughness: 0.55, metalness: 0.75 });
  const metalWorn = new THREE.MeshStandardMaterial({ color: 0x4a4a44, roughness: 0.72, metalness: 0.55 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x5a432c, roughness: 0.9, metalness: 0.05 });
  const tape = new THREE.MeshStandardMaterial({ color: 0x2c2a24, roughness: 1 });
  // Work gloves, not bare skin. A smooth tan ellipsoid this close to the camera
  // reads as a lump of dough; dark scuffed leather reads as a hand.
  const glove = new THREE.MeshStandardMaterial({ color: 0x4a3d31, roughness: 0.92, metalness: 0.02 });
  const gloveDark = new THREE.MeshStandardMaterial({ color: 0x33291f, roughness: 0.95, metalness: 0.02 });
  const skin = glove;
  const sleeve = new THREE.MeshStandardMaterial({ color: 0x33362f, roughness: 1 });
  const rig = new THREE.Group();
  g.add(rig);
  const box = (w, h, d, mat, x, y, z, rx = 0, ry = 0, rz = 0, parent = rig) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z); m.rotation.set(rx, ry, rz); parent.add(m); return m;
  };
  const cyl = (r, h, mat, x, y, z, rx = 0, rz = 0, parent = rig) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 10), mat);
    m.position.set(x, y, z); m.rotation.set(rx, 0, rz); parent.add(m); return m;
  };
  const cap = (r, len, mat, x, y, z, rx = 0, rz = 0, parent = rig) => {
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 3, 10), mat);
    m.position.set(x, y, z); m.rotation.set(rx, 0, rz); parent.add(m); return m;
  };
  // A hand wrapped around a grip: palm mass plus four curled fingers and a
  // thumb. Built into a sub-group so it can be parented to the weapon.
  const gripHand = (parent, x, y, z, side = 1, rx = 0.25) => {
    const h = new THREE.Group();
    h.position.set(x, y, z);
    h.rotation.x = rx;
    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.030, 12, 9), glove);
    palm.scale.set(1.30, 0.92, 0.80);
    h.add(palm);
    // knuckle panel and wrist strap break up the silhouette
    const knuck = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.016, 0.030), gloveDark);
    knuck.position.set(0, 0.019, 0.026);
    h.add(knuck);
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.014, 0.036), gloveDark);
    strap.position.set(0, -0.026, -0.020);
    h.add(strap);
    for (let i = 0; i < 4; i++) {
      const f = new THREE.Mesh(new THREE.CapsuleGeometry(0.0098, 0.034, 3, 6), glove);
      f.position.set(side * 0.006, 0.010 - i * 0.016, 0.030);
      f.rotation.x = -1.15;
      h.add(f);
    }
    const th = new THREE.Mesh(new THREE.CapsuleGeometry(0.0110, 0.028, 3, 6), glove);
    th.position.set(side * -0.026, -0.012, 0.012);
    th.rotation.z = side * 0.6;
    h.add(th);
    parent.add(h);
    return h;
  };

  // One anchor rules everything: handRight holds the weapon, the weapon holds
  // the support hand. Aligning the gun and the hands independently is what was
  // making them drift apart and read as floating mitts.
  const WX = 0.078, WY = -0.175, WZ = -0.415;
  const gun = new THREE.Group();
  gun.position.set(WX, WY, WZ);
  gun.rotation.set(0.035, 0.045, 0);
  gun.add(new THREE.Group());
  g.add(gun);

  // right hand wraps the grip — parented to the weapon, so it can never drift
  const handR = gripHand(gun, 0, 0, 0, 1, 0.42);
  let handL = null;

  // sleeves come in from the bottom of the frame toward the gun
  const slvR = cap(0.048, 0.42, sleeve, 0.145, -0.30, -0.075, Math.PI * 0.42, 0.22, g);
  const cuffR = cyl(0.054, 0.09, sleeve, 0.098, -0.165, -0.245, 0.30, 0.16, g);
  const slvL = cap(0.043, 0.38, sleeve, -0.10, -0.33, -0.065, Math.PI * 0.44, -0.24, g);
  const cuffL = cyl(0.048, 0.08, sleeve, -0.055, -0.195, -0.245, 0.34, -0.20, g);

  if (weaponId === 'fists') {
    handR.position.set(-0.005, 0.010, 0.055);
    handR.rotation.x = 1.15;
    handR.scale.setScalar(1.45);
    handL = gripHand(gun, -0.135, -0.005, 0.062, -1, 1.15);
    handL.scale.setScalar(1.45);
    gun.position.set(0.040, -0.168, -0.360);
  } else if (['knife', 'machete', 'axe', 'crowbar', 'pipe', 'bat'].includes(weaponId)) {
    // Melee: the haft passes THROUGH the fist, so the blade has to start at the
    // anchor and extend forward. (It used to start 5 cm ahead of an already
    // offset origin, which left the knife hovering in mid-air.)
    const len = weaponId === 'knife' ? 0.19 : weaponId === 'machete' ? 0.44 : weaponId === 'axe' ? 0.40 : weaponId === 'bat' ? 0.50 : 0.48;
    const gripFwd = 0.055;                     // how far past the fist the blade begins
    const bh = weaponId === 'bat' ? 0.033 : 0.036;
    const zStart = -gripFwd;
    const zMid = zStart - len / 2;
    const zTip = zStart - len;
    // haft inside the fist
    box(0.022, 0.020, 0.10, gloveDark, 0.000, 0.004, 0.012, 0, 0, 0, gun);
    if (weaponId === 'knife' || weaponId === 'machete' || weaponId === 'axe') {
      // flat blade, thin in X, tall in Y
      box(0.009, 0.040, len, metalWorn, 0.000, 0.016, zMid, -0.02, 0.06, 0, gun);
      // spine highlight
      box(0.011, 0.008, len * 0.94, metal, 0.000, 0.036, zMid, -0.02, 0.06, 0, gun);
      // guard
      box(0.030, 0.012, 0.014, metalWorn, 0.000, 0.010, zStart + 0.004, 0, 0, 0, gun);
      if (weaponId === 'axe') {
        box(0.012, 0.10, 0.115, metalWorn, 0.000, 0.062, zTip + 0.055, 0, 0.06, 0, gun);
        box(0.024, 0.024, len, wood, 0.000, 0.012, zMid, -0.02, 0.06, 0, gun);
      }
    } else if (weaponId === 'bat') {
      box(0.032, 0.032, len, wood, 0.000, 0.010, zMid, -0.02, 0.06, 0, gun);
      box(0.038, 0.038, 0.085, metal, 0.000, 0.010, zTip - 0.030, 0, 0.06, 0.4, gun);
      box(0.038, 0.038, 0.085, metal, 0.000, 0.010, zTip - 0.085, 0, 0.06, -0.34, gun);
    } else {
      // pipe / crowbar
      box(0.020, 0.020, len, metalWorn, 0.000, 0.010, zMid, -0.02, 0.06, 0, gun);
      if (weaponId === 'crowbar') box(0.020, 0.062, 0.020, metalWorn, 0.000, 0.052, zTip - 0.012, 0, 0.06, 0, gun);
    }
    if (len > 0.40) handL = gripHand(gun, -0.014, -0.014, zMid + 0.055, -1, 0.98);
    handR.rotation.x = 0.45;
  } else if (weaponId === 'pistol') {
    // Slide sits at the height of the web of the hand, grip hangs below it and
    // rakes back. Everything is measured from the fist anchor at the origin.
    box(0.032, 0.048, 0.150, metalWorn, 0.000, 0.036, -0.058, 0, 0, 0, gun);   // slide
    box(0.034, 0.014, 0.148, metal, 0.000, 0.060, -0.058, 0, 0, 0, gun);       // slide top rib
    box(0.026, 0.070, 0.040, gloveDark, 0.000, -0.016, 0.014, 0.30, 0, 0, gun); // grip
    box(0.020, 0.030, 0.018, metal, 0.000, 0.020, 0.030, 0.30, 0, 0, gun);     // hammer
    box(0.007, 0.007, 0.022, metal, 0.000, 0.036, -0.138, 0, 0, 0, gun);       // muzzle
    box(0.014, 0.010, 0.030, metal, 0.000, 0.004, -0.040, 0, 0, 0, gun);       // trigger guard front
    handL = gripHand(gun, -0.024, -0.006, -0.028, -1, 0.60);
    handL.scale.setScalar(0.94);
    handR.rotation.x = 0.32;
  } else if (weaponId === 'shotgun') {
    box(0.040, 0.050, 0.42, metalWorn, 0.002, 0.026, -0.155, 0, 0, 0, gun);
    box(0.034, 0.034, 0.26, metal, 0.002, -0.012, -0.200, 0, 0, 0, gun);
    box(0.052, 0.056, 0.20, wood, 0.002, -0.014, 0.045, 0, 0, 0, gun);
    box(0.046, 0.064, 0.14, wood, 0.002, -0.046, 0.180, 0.3, 0, 0, gun);
    handL = gripHand(gun, -0.014, -0.026, -0.150, -1, 0.62);
  } else if (weaponId === 'rifle') {
    box(0.036, 0.042, 0.56, metal, 0.002, 0.026, -0.150, 0, 0, 0, gun);
    box(0.056, 0.054, 0.24, wood, 0.002, -0.002, 0.075, 0, 0, 0, gun);
    box(0.017, 0.017, 0.14, metal, 0.002, 0.058, -0.230, 0, 0, 0, gun);
    handL = gripHand(gun, -0.014, 0.004, -0.150, -1, 0.62);
  } else if (weaponId === 'smg') {
    box(0.040, 0.052, 0.26, metal, 0.002, 0.026, -0.115, 0, 0, 0, gun);
    box(0.025, 0.104, 0.034, metal, 0.002, -0.044, -0.072, 0, 0, 0, gun);
    box(0.021, 0.021, 0.115, metal, 0.002, 0.050, -0.240, 0, 0, 0, gun);
    handL = gripHand(gun, -0.014, -0.024, -0.140, -1, 0.62);
  }
  g.traverse(o => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; o.frustumCulled = false; } });
  // Authored directly in camera space: no global scale, so limb lengths and
  // the near plane stay predictable no matter which weapon is out.
  g.position.set(0.155, -0.145, -0.10);
  g.rotation.set(0.02, 0.035, 0);
  return g;
}

// ---------------------------------------------------------------------------
// Transient effects manager (blood, casings, flashes, impacts, smoke)
// ---------------------------------------------------------------------------
export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.rng = new RNG(2024);
    this.pools = { sprites: [], casings: [], decals: [] };
    this.bloodSprites = [];
    this.impactTex = this.makeImpactTex();
    this.flashLight = new THREE.PointLight(0xffcf8a, 0, 18, 2);
    scene.add(this.flashLight);
    this.flashT = 0;
    this.smokePuffs = [];
    this.dyingLights = [];
  }

  makeImpactTex() {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 30);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.4, 'rgba(255,255,255,0.5)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  }

  muzzleFlash(pos, dir) {
    const mat = new THREE.SpriteMaterial({
      map: this.impactTex, color: 0xffd9a0, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const s = new THREE.Sprite(mat);
    s.position.copy(pos).addScaledVector(dir, 0.34);
    // A real muzzle flash is a stubby cone a few centimetres across, not a
    // beach ball: keep it small and let the light do the work.
    s.scale.setScalar(0.11 + this.rng.next() * 0.05);
    s.material.opacity = 0.85;
    this.scene.add(s);
    this.dyingLights.push({ obj: s, t: 0, life: 0.045 });
    this.flashLight.position.copy(pos).addScaledVector(dir, 0.2);
    this.flashLight.intensity = 6.5;
    this.flashLight.distance = 11;
    this.flashT = 0.05;
    // smoke
    for (let i = 0; i < 3; i++) {
      const sm = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.impactTex, color: 0x777066, transparent: true, opacity: 0.35, depthWrite: false }));
      sm.position.copy(pos).addScaledVector(dir, 0.5 + i * 0.2);
      sm.scale.setScalar(0.25);
      this.scene.add(sm);
      this.smokePuffs.push({ s: sm, t: 0, life: 0.9 + i * 0.2, vel: dir.clone().multiplyScalar(0.4).add(new THREE.Vector3(0, 0.3, 0)) });
    }
  }

  blood(pos, dir, amount = 1) {
    if (!pos) return;
    for (let i = 0; i < Math.round(8 * amount); i++) {
      const m = new THREE.SpriteMaterial({
        map: this.impactTex, color: new THREE.Color(0x5a0a06).offsetHSL(0, 0, this.rng.range(-0.05, 0.05)),
        transparent: true, opacity: 0.9, depthWrite: false,
      });
      const s = new THREE.Sprite(m);
      s.position.copy(pos);
      s.scale.setScalar(0.06 + this.rng.next() * 0.12);
      this.scene.add(s);
      const vel = dir.clone().multiplyScalar(this.rng.range(0.5, 3.2));
      vel.x += this.rng.range(-1.6, 1.6); vel.y += this.rng.range(0.2, 2.4); vel.z += this.rng.range(-1.6, 1.6);
      this.bloodSprites.push({ s, vel, t: 0, life: this.rng.range(0.4, 0.9) });
    }
  }

  decalBlood(pos, normal, scale = 1) {
    const geo = new THREE.PlaneGeometry(1.1 * scale, 1.1 * scale);
    const mat = new THREE.MeshBasicMaterial({ color: 0x330605, transparent: true, opacity: 0.75, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, side: THREE.DoubleSide });
    const m = new THREE.Mesh(geo, mat);
    m.position.copy(pos).addScaledVector(normal, 0.02);
    m.lookAt(pos.clone().add(normal));
    m.rotation.z = this.rng.next() * 6.28;
    this.scene.add(m);
    this.bloodDecals ||= [];
    this.bloodDecals.push({ obj: m, t: 0, life: 30 });
    if (this.bloodDecals.length > 80) {
      const old = this.bloodDecals.shift();
      this.scene.remove(old.obj);
      old.obj.geometry.dispose(); old.obj.material.dispose();
    }
  }

  impact(pos, normal, type = 'concrete') {
    if (!pos || !normal) return;
    // Callers can hand us a plain {x,y,z} from the terrain normal helper.
    if (typeof normal.clone !== 'function') normal = new THREE.Vector3(normal.x || 0, normal.y || 1, normal.z || 0);
    for (let i = 0; i < 4; i++) {
      const m = new THREE.SpriteMaterial({
        map: this.impactTex, color: type === 'flesh' ? 0x6a0c08 : type === 'metal' ? 0xffd090 : 0x8a8172,
        transparent: true, opacity: 0.8, depthWrite: false, blending: type === 'metal' ? THREE.AdditiveBlending : THREE.NormalBlending,
      });
      const s = new THREE.Sprite(m);
      s.position.copy(pos);
      s.scale.setScalar(0.05 + this.rng.next() * 0.08);
      this.scene.add(s);
      const vel = normal.clone().multiplyScalar(this.rng.range(0.5, 2.0));
      if (!isFinite(vel.x) || !isFinite(vel.y) || !isFinite(vel.z)) { this.scene.remove(s); m.dispose(); continue; }
      vel.y += this.rng.range(-0.2, 1.2);
      this.bloodSprites.push({ s, vel, t: 0, life: 0.3 + this.rng.next() * 0.3 });
    }
  }

  shellCasing(pos, dir) {
    const geo = new THREE.CylinderGeometry(0.006, 0.006, 0.022, 5);
    const mat = itemMaterial('brass');
    const m = new THREE.Mesh(geo, mat);
    m.position.copy(pos);
    this.scene.add(m);
    const vel = dir.clone().multiplyScalar(-0.4).add(new THREE.Vector3(this.rng.range(0.4, 1.2), this.rng.range(0.6, 1.4), 0));
    this.pools.casings.push({ m, vel, t: 0, life: 2.5, spin: new THREE.Vector3(this.rng.range(-15, 15), this.rng.range(-15, 15), this.rng.range(-15, 15)) });
  }

  update(dt) {
    if (this.flashT > 0) {
      this.flashT -= dt;
      this.flashLight.intensity = Math.max(0, this.flashLight.intensity - dt * 220);
    }
    for (let i = this.dyingLights.length - 1; i >= 0; i--) {
      const d = this.dyingLights[i];
      d.t += dt;
      d.obj.material.opacity = 1 - d.t / d.life;
      if (d.t > d.life) { this.scene.remove(d.obj); d.obj.material.dispose(); this.dyingLights.splice(i, 1); }
    }
    for (let i = this.bloodSprites.length - 1; i >= 0; i--) {
      const b = this.bloodSprites[i];
      b.t += dt;
      b.vel.y -= 9.8 * dt;
      b.s.position.addScaledVector(b.vel, dt);
      b.s.material.opacity = Math.max(0, 0.9 * (1 - b.t / b.life));
      if (b.t > b.life) { this.scene.remove(b.s); b.s.material.dispose(); this.bloodSprites.splice(i, 1); }
    }
    for (let i = this.pools.casings.length - 1; i >= 0; i--) {
      const c = this.pools.casings[i];
      c.t += dt;
      c.vel.y -= 12 * dt;
      c.m.position.addScaledVector(c.vel, dt);
      if (c.m.position.y < 0.01) { c.m.position.y = 0.01; c.vel.multiplyScalar(0.4); c.vel.y = Math.abs(c.vel.y) * 0.35; }
      c.m.rotation.x += c.spin.x * dt; c.m.rotation.y += c.spin.y * dt; c.m.rotation.z += c.spin.z * dt;
      if (c.t > c.life) { this.scene.remove(c.m); this.pools.casings.splice(i, 1); }
    }
    for (let i = this.smokePuffs.length - 1; i >= 0; i--) {
      const p = this.smokePuffs[i];
      p.t += dt;
      p.s.position.addScaledVector(p.vel, dt);
      p.s.scale.setScalar(0.25 + p.t * 0.7);
      p.s.material.opacity = Math.max(0, 0.3 * (1 - p.t / p.life));
      if (p.t > p.life) { this.scene.remove(p.s); p.s.material.dispose(); this.smokePuffs.splice(i, 1); }
    }
    if (this.bloodDecals) {
      for (let i = this.bloodDecals.length - 1; i >= 0; i--) {
        const d = this.bloodDecals[i];
        d.t += dt;
        d.obj.material.opacity = 0.75 * (1 - Math.max(0, d.t - d.life + 5) / 5);
        if (d.t > d.life) { this.scene.remove(d.obj); d.obj.geometry.dispose(); d.obj.material.dispose(); this.bloodDecals.splice(i, 1); }
      }
    }
  }
}
