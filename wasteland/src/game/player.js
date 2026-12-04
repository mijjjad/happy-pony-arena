// First-person player: locomotion, stamina, injuries, survival meters, camera feel.
// Deliberately heavy and a little slow — this is not a power fantasy.
import * as THREE from 'three';
import { RNG, clamp, damp, lerp, smoothstep } from '../core/rng.js';
import { terrainHeight, terrainNormal, slopeAt, isWater, siteAt } from '../world/layout.js';
import { BUILDING_COLLIDERS, COLLIDERS } from '../world/compiler.js';

export class Player {
  constructor(camera, world) {
    this.camera = camera;
    this.world = world;
    this.pos = new THREE.Vector3(0, 0, 0);
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.eye = 1.68;
    this.crouch = 0;
    this.grounded = true;
    this.jumpVel = 0;
    this.sprinting = false;
    this.exhausted = false;
    this.stamina = 100;
    this.health = 100;
    this.maxHealth = 100;
    this.hunger = 100;
    this.thirst = 100;
    this.energy = 100;
    this.morale = 80;
    this.pain = 0;
    this.infection = 0;
    this.bleeding = 0;
    this.fracture = false;
    this.sick = 0;
    this.radiation = 0;
    this.bob = 0;
    this.bobAmount = 0;
    this.stepDist = 0;
    this.noise = 0; // meters heard by zombies
    this.carry = { maxWeight: 38, weight: 0 };
    this.weapon = 'fists';
    this.weaponCooldown = 0;
    this.swinging = 0;
    this.reloading = false;
    this.reloadT = 0;
    this.aiming = false;
    this.zoomFov = 66;
    this.baseFov = 72;
    this.flashlightOn = false;
    this.input = { f: 0, b: 0, l: 0, r: 0, run: false, crouch: false };
    this.lookDelta = { x: 0, y: 0 };
    this.breath = 0;
    this.hurtFlash = 0;
    this.shake = 0;
    this.lastSafePos = new THREE.Vector3();
    this.walkPhase = 0;
    this.rng = new RNG(31);
    this.waterSoundT = 0;
    this.fallVel = 0;
    this.lastDamageCause = null;
    this.deathT = 0;
    this.dead = false;
    this.footstepCb = null;
    this.painDrop = 0;
    this.adrenaline = 0;
    this.sprainT = 0;
    this.skillWarmth = 0;
  }

  spawn(x, z, yaw = 0) {
    this.pos.set(x, terrainHeight(x, z) + 0.02, z);
    this.yaw = yaw;
    this.pitch = 0;
    this.vel.set(0, 0, 0);
    this.jumpVel = 0;
    this.grounded = true;
    // snap the camera immediately so the first rendered frame is not a stale view
    if (this.camera) {
      this.camera.position.set(this.pos.x, this.pos.y + this.eye, this.pos.z);
      this.camera.rotation.set(this.pitch, this.yaw, 0);
    }
  }

  eyePosition() {
    return new THREE.Vector3(this.pos.x, this.pos.y + this.eye - this.crouchEase() * 0.55 + Math.sin(this.bob) * this.bobAmount * 0.03, this.pos.z);
  }
  crouchEase() { return this.crouch; }

  forwardVec(flat = true) {
    const v = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    if (!flat) {
      v.y = Math.tan(this.pitch);
      v.normalize();
    }
    return v;
  }

  applyLook(dx, dy, sensitivity = 1) {
    this.yaw -= dx * 0.0022 * sensitivity;
    this.pitch = clamp(this.pitch - dy * 0.0022 * sensitivity, -1.45, 1.45);
  }

  update(dt, input, colliders) {
    if (this.dead) {
      this.deathT += dt;
      this.camera.position.x = this.pos.x;
      this.camera.position.z = this.pos.z;
      this.camera.position.y = damp(this.camera.position.y, this.pos.y + 0.35, 6, dt);
      this.camera.rotation.z = damp(this.camera.rotation.z, 1.1, 4, dt);
      this.camera.rotation.x = damp(this.camera.rotation.x, 0.4, 4, dt);
      return;
    }
    const wantSprint = input.run && this.stamina > 10 && !this.exhausted;
    const crouching = input.crouch;
    this.crouch = damp(this.crouch, crouching ? 1 : 0, 10, dt);

    // movement direction
    const f = (input.f ? 1 : 0) - (input.b ? 1 : 0);
    const s = (input.r ? 1 : 0) - (input.l ? 1 : 0);
    const move = new THREE.Vector3();
    const sinY = Math.sin(this.yaw), cosY = Math.cos(this.yaw);
    // forward is -Z rotated by yaw
    move.x += (-sinY) * f + (cosY) * s;
    move.z += (-cosY) * f + (-sinY) * s;
    if (move.lengthSq() > 0) move.normalize();

    const injuredLeg = this.fracture || this.sprainT > 0;
    let speed = crouching ? 2.1 : 4.1;
    if (injuredLeg) speed *= 0.55;
    if (this.health < 30) speed *= 0.82;
    this.sprinting = wantSprint && f > 0 && !crouching && !injuredLeg;
    if (this.sprinting) speed = 7.2;
    if (this.aiming && !this.sprinting) speed = 2.4;

    // stamina
    if (this.sprinting) this.stamina -= dt * 14;
    else if (move.lengthSq() > 0) this.stamina += dt * (crouching ? 5 : 2.5);
    else this.stamina += dt * 9;
    if (this.stamina <= 0) { this.stamina = 0; this.exhausted = true; }
    if (this.exhausted && this.stamina > 24) this.exhausted = false;
    this.stamina = clamp(this.stamina, 0, 100);

    // acceleration
    const accel = this.grounded ? 34 : 8;
    const targetVx = move.x * speed, targetVz = move.z * speed;
    this.vel.x = damp(this.vel.x, targetVx, accel * 0.32, dt);
    this.vel.z = damp(this.vel.z, targetVz, accel * 0.32, dt);
    if (move.lengthSq() === 0) {
      this.vel.x = damp(this.vel.x, 0, 11, dt);
      this.vel.z = damp(this.vel.z, 0, 11, dt);
    }

    // gravity & jump
    const groundY = this.world.groundHeight(this.pos.x, this.pos.z);
    if (this.grounded && input.jump && this.stamina > 12) {
      this.jumpVel = 4.6;
      this.grounded = false;
      this.stamina -= 10;
    }
    this.jumpVel -= 15 * dt;
    this.pos.y += this.jumpVel * dt;

    // horizontal movement + collision
    const next = this.pos.clone();
    next.x += this.vel.x * dt;
    next.z += this.vel.z * dt;
    this.resolveCollisions(next);
    this.pos.x = next.x;
    this.pos.z = next.z;

    // ground follow with slope limit
    const gY = this.world.groundHeight(this.pos.x, this.pos.z);
    if (this.pos.y <= gY + 0.02) {
      if (!this.grounded && this.jumpVel < -7) {
        // fall damage
        const dmg = clamp((-this.jumpVel - 8) * 6, 0, 60);
        if (dmg > 4) this.damage(dmg, 'fall');
        this.sprainT = this.rng.chance(0.12) ? 18 : this.sprainT;
        this.shake = Math.min(1, this.shake + 0.4);
      }
      this.pos.y = gY;
      this.jumpVel = 0;
      this.grounded = true;
    } else {
      this.grounded = false;
    }
    // step up small ledges (stairs feel)
    if (this.grounded) {
      const slope = slopeAt(this.pos.x, this.pos.z);
      if (slope > 0.55) {
        // slide back down steep slopes
        const n = terrainNormal(this.pos.x, this.pos.z);
        this.vel.x += n.x * 9 * dt;
        this.vel.z += n.z * 9 * dt;
      }
    }

    // water
    const th = terrainHeight(this.pos.x, this.pos.z);
    const inWater = th < 4.6 && this.pos.y < 4.7;
    if (inWater) { this.vel.x *= 0.9; this.vel.z *= 0.9; this.thirst += dt * 0.3; }

    // camera
    const eyeY = this.pos.y + this.eye - this.crouchEase() * 0.6;
    const dxCam = this.camera.position.x - this.pos.x;
    const dyCam = this.camera.position.y - eyeY;
    const dzCam = this.camera.position.z - this.pos.z;
    if (dxCam * dxCam + dzCam * dzCam > 25 || Math.abs(dyCam) > 8) {
      // teleport: snap instead of gliding across the map
      this.camera.position.set(this.pos.x, eyeY, this.pos.z);
    }
    this.camera.position.x = this.pos.x;
    this.camera.position.y = damp(this.camera.position.y, eyeY, 14, dt);
    this.camera.position.z = this.pos.z;

    const moving = move.lengthSq() > 0 && this.grounded;
    this.bobAmount = damp(this.bobAmount, moving ? (this.sprinting ? 1.5 : crouching ? 0.4 : 1) : 0, 8, dt);
    if (moving) {
      this.walkPhase += dt * (this.sprinting ? 11.5 : 7.2);
      this.bob += dt * (this.sprinting ? 12 : 7.5) * (moving ? 1 : 0);
      this.stepDist += Math.sqrt(this.vel.x * this.vel.x + this.vel.z * this.vel.z) * dt;
      if (this.stepDist > (this.sprinting ? 2.0 : 1.7)) {
        this.stepDist = 0;
        this.onFootstep();
      }
    }
    const bobX = Math.sin(this.bob) * 0.028 * this.bobAmount;
    const bobY = Math.abs(Math.cos(this.bob)) * 0.035 * this.bobAmount;
    const sway = damp(0, 0, 1, dt);
    this.camera.position.x += bobX;
    this.camera.position.y += bobY;
    // roll from strafing
    const strafeRoll = -this.vel.dot(new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw))) * 0.006;
    this.camera.rotation.z = damp(this.camera.rotation.z, strafeRoll, 6, dt);
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;

    // breathing & pain sway
    this.breath += dt;
    const breathSway = Math.sin(this.breath * 1.6) * 0.0025 * (this.exhausted ? 2.2 : 1);
    this.painDrop = Math.max(0, this.painDrop - dt * 8);
    const painSway = Math.sin(this.breath * 0.7) * 0.006 * clamp((100 - this.health) / 100, 0, 1);
    this.camera.rotation.z += breathSway + painSway;

    // shake decay
    this.shake = Math.max(0, this.shake - dt * 3);
    if (this.shake > 0.01) {
      this.camera.position.x += (this.rng.next() - 0.5) * this.shake * 0.06;
      this.camera.position.y += (this.rng.next() - 0.5) * this.shake * 0.06;
    }
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 1.6);

    // survival meters
    this.hunger = clamp(this.hunger - dt * (0.11 + (this.sprinting ? 0.06 : 0)), 0, 100);
    this.thirst = clamp(this.thirst - dt * (0.16 + (this.sprinting ? 0.08 : 0)), 0, 100);
    if (this.hunger <= 0) this.damage(dt * 0.6, 'starvation', true);
    else if (this.hunger < 20) this.stamina = Math.min(this.stamina, 65);
    if (this.thirst <= 0) this.damage(dt * 0.9, 'dehydration', true);
    if (this.infection > 0) {
      this.infection = clamp(this.infection + dt * 0.035, 0, 100);
      if (this.infection > 35) this.damage(dt * (this.infection / 100) * 0.5, 'infection', true);
    }
    if (this.bleeding > 0) {
      this.bleeding = Math.max(0, this.bleeding - dt * 0.12);
      this.damage(dt * 0.28, 'bleeding', true);
    }
    if (this.sick > 0) { this.sick = Math.max(0, this.sick - dt * 0.06); this.energy = Math.min(this.energy, 60); }
    if (this.sprainT > 0) this.sprainT -= dt;

    // energy: needs rest/sleep
    this.energy = clamp(this.energy - dt * 0.02, 0, 100);
    if (this.energy < 15) this.stamina = Math.min(this.stamina, 40);

    // pain affects aim/vision
    this.pain = clamp((100 - this.health) * 0.7 + (this.bleeding > 0 ? 10 : 0), 0, 100);

    // sanity: dark + hunger + isolation
    if (this.hunger < 25 || this.thirst < 25) this.morale -= dt * 0.02;
    this.careful = true;
  }

  onFootstep() {
    // material detection: road, wood floor, gravel, grass, water
    const site = siteAt(this.pos.x, this.pos.z);
    let surf = 'dirt';
    const th = terrainHeight(this.pos.x, this.pos.z);
    if (th < 4.8) surf = 'water';
    else if (site && (site.type === 'town' || site.type === 'industrial')) surf = 'gravel';
    if (this.footstepCb) this.footstepCb(surf, this.sprinting);
    this.noise = this.sprinting ? 26 : 9;
  }

  resolveCollisions(next) {
    const r = 0.35;
    const eyeLow = next.y + 0.15, eyeHigh = next.y + 1.75 - this.crouch * 0.6;
    const colliders = this.world.colliders();
    for (const c of colliders) {
      if (c.br) continue;
      if (eyeHigh < c.cy - c.hh || eyeLow > c.cy + c.hh) continue;
      // transform point into collider local space
      const dx = next.x - c.cx, dz = next.z - c.cz;
      const cos = Math.cos(-c.ry), sin = Math.sin(-c.ry);
      const lx = dx * cos - dz * sin;
      const lz = dx * sin + dz * cos;
      const px = clamp(lx, -c.hw, c.hw), pz = clamp(lz, -c.hd, c.hd);
      const ddx = lx - px, ddz = lz - pz;
      const d2 = ddx * ddx + ddz * ddz;
      if (d2 < r * r) {
        let nx, nz;
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2);
          nx = ddx / d; nz = ddz / d;
          const push = r - d;
          const wx = nx * cos + nz * sin, wz = -nx * sin + nz * cos;
          next.x += wx * push;
          next.z += wz * push;
        } else {
          // inside: push along smallest axis
          const ox = c.hw - Math.abs(lx), oz = c.hd - Math.abs(lz);
          if (ox < oz) {
            const push = ox + r;
            const sgn = Math.sign(lx) || 1;
            next.x += (sgn * push) * cos;
            next.z += -(sgn * push) * sin;
          } else {
            const push = oz + r;
            const sgn = Math.sign(lz) || 1;
            next.x += (sgn * push) * sin;
            next.z += (sgn * push) * cos;
          }
        }
        this.vel.x *= 0.7; this.vel.z *= 0.7;
      }
    }
  }

  damage(amount, cause = 'unknown', silent = false) {
    if (this.dead) return;
    this.health = clamp(this.health - amount, 0, this.maxHealth);
    this.hurtFlash = Math.min(1, this.hurtFlash + amount * 0.02);
    if (!silent) {
      this.shake = Math.min(1, this.shake + amount * 0.012);
      this.lastDamageCause = cause;
    }
    if (cause === 'bite' || cause === 'scratch') {
      if (this.rng.chance(cause === 'bite' ? 0.35 : 0.12)) this.infection = Math.max(this.infection, 12);
      this.bleeding = Math.min(3, this.bleeding + (cause === 'bite' ? 1 : 0.5));
    }
    if (cause === 'fall' && amount > 18) this.fracture = true;
    if (this.health <= 0) { this.health = 0; this.dead = true; this.deathT = 0; }
  }

  heal(amount) { this.health = clamp(this.health + amount, 0, this.maxHealth); }
  feed(food = {}) {
    if (food.hunger) this.hunger = clamp(this.hunger + food.hunger, 0, 100);
    if (food.thirst) this.thirst = clamp(this.thirst + food.thirst, 0, 100);
    if (food.health) this.health = clamp(this.health + food.health, 0, this.maxHealth);
    if (food.energy) this.energy = clamp(this.energy + food.energy, 0, 100);
    if (food.morale) this.morale = clamp(this.morale + food.morale, 0, 100);
  }

  speedFactor() {
    let f = 1;
    if (this.health < 35) f *= 0.85;
    if (this.exhausted) f *= 0.7;
    if (this.energy < 25) f *= 0.85;
    return f;
  }
}
