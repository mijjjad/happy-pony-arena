// Zombie & survivor AI. Zombies are slow, loud, and dangerous in groups.
// Survivors are human: they talk, get scared, argue, and can betray you.
import * as THREE from 'three';
import { RNG, clamp, damp, lerp, angleLerp, dist2, smoothstep } from '../core/rng.js';
import { terrainHeight, terrainNormal, siteAt, isWater, BUILDINGS, SITES } from '../world/layout.js';
import { makeHumanoid } from '../world/models.js';
import { BUILDING_COLLIDERS, LOOT_SITES } from '../world/compiler.js';

const ZOMBIE_TYPES = {
  walker: { hp: 78, speed: 1.15, sprint: 2.4, dmg: 14, sight: 26, hear: 30, name: '行尸', desc: '慢，但从不休息。' },
  runner: { hp: 55, speed: 2.8, sprint: 4.6, dmg: 10, sight: 34, hear: 40, name: '疾行尸', desc: '小腿肌肉还没烂干净。会跑。' },
  crawler: { hp: 40, speed: 0.55, sprint: 0.9, dmg: 8, sight: 16, hear: 18, name: '爬尸', desc: '腰以下没有了，但它还在爬。' },
  bloater: { hp: 160, speed: 0.7, sprint: 1.1, dmg: 26, sight: 18, hear: 26, name: '胀尸', desc: '皮肤一碰就会裂开，里面全是腐气。' },
};

export class Zombie {
  constructor(scene, x, z, type = 'walker', seed = 1) {
    this.scene = scene;
    this.type = type;
    this.stats = ZOMBIE_TYPES[type] || ZOMBIE_TYPES.walker;
    this.rng = new RNG(seed * 31 + 7);
    this.body = makeHumanoid({ zombie: true, seed: seed });
    this.root = this.body.root;
    scene.add(this.root);
    this.pos = new THREE.Vector3(x, terrainHeight(x, z), z);
    this.yaw = this.rng.next() * 6.28;
    this.targetYaw = this.yaw;
    this.hp = this.stats.hp * (0.8 + this.rng.next() * 0.5);
    this.state = 'wander';
    this.stateT = 0;
    this.walkPhase = this.rng.next() * 6;
    this.speedMul = 0.8 + this.rng.next() * 0.5;
    this.alertT = 0;
    this.attackT = 0;
    this.attackCooldown = 0;
    this.dead = false;
    this.deadT = 0;
    this.lungeT = 0;
    this.target = null;
    this.hunting = false;
    this.lastSeen = null;
    this.moanT = this.rng.range(2, 9);
    this.armOffset = this.rng.range(-0.2, 0.2);
    this.crawler = type === 'crawler';
    this.dismembered = { l: false, r: false };
    this.groanCb = null;
    this.hitCb = null;
    this.stuckT = 0;
    this.wanderTarget = this.pickWander(x, z);
    this.soundMemory = 0;
    this.visibleToPlayer = false;
  }

  pickWander(x, z) {
    const a = this.rng.next() * 6.28, r = this.rng.range(5, 28);
    return new THREE.Vector3(x + Math.cos(a) * r, 0, z + Math.sin(a) * r);
  }

  hear(x, z, radius) {
    if (this.dead) return;
    const d = dist2(this.pos.x, this.pos.z, x, z);
    if (d < radius) {
      this.lastSeen = new THREE.Vector3(x, 0, z);
      this.hunting = true;
      this.soundMemory = 6;
      if (this.state === 'wander' || this.state === 'feed') this.setState('alert');
    }
  }

  setState(s) { this.state = s; this.stateT = 0; }

  damage(amount, dir = null, hitPoint = null) {
    if (this.dead) return;
    this.hp -= amount;
    if (this.hitCb) this.hitCb(this, amount, hitPoint);
    // knockback
    if (dir) {
      this.pos.x += dir.x * 0.18; this.pos.z += dir.z * 0.18;
      this.stunT = 0.35;
    }
    if (this.hp <= 0) this.die(dir);
    else {
      if (this.state === 'wander' || this.state === 'feed') { this.setState('alert'); this.hunting = true; this.lastSeen = new THREE.Vector3(this.pos.x, 0, this.pos.z); }
    }
  }

  die(dir) {
    this.dead = true;
    this.deadT = 0;
    this.hunting = false;
    this.body.inner.rotation.x = 0;
    if (this.groanCb) this.groanCb(this, 'die');
    // fall direction
    this.fallDir = dir ? Math.sign(dir.x || 1) : 1;
    this.body.inner.rotation.z = this.fallDir * 0.15;
  }

  update(dt, player, world, zombies) {
    if (this.dead) {
      this.deadT += dt;
      const k = Math.min(1, this.deadT * 2.6);
      this.body.inner.rotation.x = -k * Math.PI / 2 * 0.92;
      this.root.position.set(this.pos.x, this.pos.y + k * 0.12, this.pos.z);
      this.root.rotation.y = this.yaw;
      if (this.deadT > 90) { this.scene.remove(this.root); }
      return;
    }
    this.stateT += dt;
    if (this.stunT > 0) { this.stunT -= dt; return; }
    const playerDist = player ? dist2(this.pos.x, this.pos.z, player.pos.x, player.pos.z) : 999;
    const canSee = player && !player.dead && playerDist < this.stats.sight && this.canSeePlayer(player);
    if (canSee) {
      this.lastSeen = new THREE.Vector3(player.pos.x, 0, player.pos.z);
      this.hunting = true;
      this.alertT = 2.5;
      if (this.state !== 'chase' && this.state !== 'attack') this.setState('chase');
    }
    if (this.soundMemory > 0) this.soundMemory -= dt;

    // state logic
    let desiredSpeed = 0;
    let lookAt = this.yaw;
    switch (this.state) {
      case 'wander': {
        const d = dist2(this.pos.x, this.pos.z, this.wanderTarget.x, this.wanderTarget.z);
        if (d < 2) this.wanderTarget = this.pickWander(this.pos.x, this.pos.z);
        else moveToward(this, this.wanderTarget.x, this.wanderTarget.z, this.stats.speed * this.speedMul * 0.5);
        desiredSpeed = this.stats.speed * this.speedMul * 0.5;
        if (this.rng.chance(dt * 0.3)) this.setState('idle');
        break;
      }
      case 'idle': {
        this.stateT += dt;
        if (this.rng.chance(dt * 0.05)) this.yaw += this.rng.range(-0.4, 0.4);
        if (this.stateT > this.rng.range(3, 8)) this.setState('wander');
        if (playerDist < 5 && player && !player.dead) { this.hunting = true; this.lastSeen = new THREE.Vector3(player.pos.x, 0, player.pos.z); this.setState('alert'); }
        break;
      }
      case 'alert': {
        desiredSpeed = 0;
        this.alertT -= dt;
        if (this.lastSeen) {
          const dx = this.lastSeen.x - this.pos.x, dz = this.lastSeen.z - this.pos.z;
          this.targetYaw = Math.atan2(dx, dz);
        }
        if (this.stateT > 1.0) this.setState(this.hunting ? 'chase' : 'wander');
        break;
      }
      case 'chase': {
        if (this.lastSeen) {
          const d = dist2(this.pos.x, this.pos.z, this.lastSeen.x, this.lastSeen.z);
          if (d > 1.6) {
            const speed = (playerDist < 9 ? this.stats.sprint : this.stats.speed) * this.speedMul;
            moveToward(this, this.lastSeen.x, this.lastSeen.z, speed);
            desiredSpeed = speed;
          } else if (!canSee) {
            this.hunting = false;
            this.setState('wander');
          }
        }
        if (canSee && playerDist < (this.stats.type === 'bloater' ? 2.2 : 1.8)) {
          this.setState('attack');
          this.attackT = 0;
        }
        if (!canSee && this.soundMemory <= 0) {
          if (this.rng.chance(dt * 0.3)) { this.hunting = false; this.setState('wander'); }
        }
        break;
      }
      case 'attack': {
        this.attackT += dt;
        if (player) {
          const dx = player.pos.x - this.pos.x, dz = player.pos.z - this.pos.z;
          this.targetYaw = Math.atan2(dx, dz);
        }
        if (this.attackT > 0.45 && this.attackT < 0.6 && !this.hitDone) {
          this.hitDone = true;
          if (player && playerDist < 2.3 && !player.dead) {
            const dmg = this.stats.dmg * (0.7 + this.rng.next() * 0.6);
            player.damage(dmg, this.type === 'bloater' ? 'bite' : this.rng.chance(0.6) ? 'bite' : 'scratch');
            this.hitCb && this.hitCb(this, 0, player.eyePosition());
            if (player.damageCb) player.damageCb(dmg, this.type);
          }
        }
        if (this.attackT > 0.9) { this.hitDone = false; this.setState('chase'); }
        break;
      }
      case 'feed': {
        desiredSpeed = 0;
        if (this.stateT > this.rng.range(6, 14)) this.setState('wander');
        if (playerDist < 7 && player && !player.dead) { this.hunting = true; this.lastSeen = new THREE.Vector3(player.pos.x, 0, player.pos.z); this.setState('alert'); }
        break;
      }
    }
    // group up: nearby zombies pull toward player if one is chasing
    if (this.state !== 'chase' && this.state !== 'attack' && this.state !== 'feed' && playerDist < 42) {
      for (const z of zombies) {
        if (z !== this && !z.dead && z.state === 'chase' && dist2(this.pos.x, this.pos.z, z.pos.x, z.pos.z) < 15) {
          this.hunting = true;
          this.lastSeen = z.lastSeen ? z.lastSeen.clone() : null;
          this.setState('chase');
          break;
        }
      }
    }

    // steering & locomotion
    this.yaw = angleLerp(this.yaw, this.targetYaw, Math.min(1, dt * (this.state === 'chase' ? 4.5 : 1.8)));
    const moveSpeed = desiredSpeed;
    this.root.position.set(this.pos.x, this.pos.y, this.pos.z);
    this.root.rotation.y = this.yaw;
    this.root.position.y = terrainHeight(this.pos.x, this.pos.z);

    // animation
    this.walkPhase += dt * (moveSpeed > 0.2 ? clamp(moveSpeed * 3.2, 2, 10) : 0.8);
    const bp = this.body;
    const swing = Math.sin(this.walkPhase);
    const swing2 = Math.sin(this.walkPhase + Math.PI);
    if (this.crawler) {
      bp.legL.hip.rotation.x = 0.2; bp.legR.hip.rotation.x = -0.2;
      bp.hips.position.y = 0.32; bp.hips.rotation.x = -1.2;
    } else {
      bp.hips.position.y = 0.95;
      bp.legL.hip.rotation.x = swing * 0.55;
      bp.legR.hip.rotation.x = swing2 * 0.55;
      bp.legL.knee.rotation.x = Math.max(0, -swing) * 0.5;
      bp.legR.knee.rotation.x = Math.max(0, -swing2) * 0.5;
      bp.hips.position.y = 0.95 + Math.abs(Math.sin(this.walkPhase * 2)) * 0.03;
      // zombie reach arms
      const armBase = this.state === 'attack' ? -2.0 : -1.1;
      bp.armL.shoulder.rotation.x = armBase + Math.sin(this.walkPhase) * 0.08 + this.armOffset;
      bp.armR.shoulder.rotation.x = armBase + Math.sin(this.walkPhase + 1) * 0.08 - this.armOffset;
      bp.armL.shoulder.rotation.z = 0.25;
      bp.armR.shoulder.rotation.z = -0.25;
      bp.armL.elbow.rotation.x = -0.5;
      bp.armR.elbow.rotation.x = -0.5;
      // head loll
      bp.headPivot.rotation.z = Math.sin(this.walkPhase * 0.4) * 0.14;
      bp.headPivot.rotation.x = this.state === 'chase' ? -0.1 : 0.12;
    }
    if (this.state === 'feed') {
      bp.headPivot.rotation.x = 0.7 + Math.sin(this.stateT * 6) * 0.14;
      bp.hips.position.y = 0.6;
    }
    if (this.state === 'attack') {
      const t = clamp(this.attackT / 0.5, 0, 1);
      bp.armR.shoulder.rotation.x = -1.2 - t * 1.2;
      bp.armL.shoulder.rotation.x = -1.2 - t * 1.0;
      bp.inner.position.z = t * 0.25;
    } else {
      bp.inner.position.z = 0;
    }

    // disable limbs when dismembered
    if (this.dismembered.l) bp.armL.shoulder.visible = false;
    if (this.dismembered.r) bp.armR.shoulder.visible = false;

    // death cleanup timers

    // sound
    this.moanT -= dt;
    if (this.moanT < 0) {
      this.moanT = this.rng.range(3, 10) * (this.state === 'chase' ? 0.5 : 1);
      if (this.groanCb) this.groanCb(this, this.state === 'chase' ? 'snarl' : 'moan');
    }
    // stuck avoidance
    if (moveSpeed > 0.1 && Math.abs(this.walkPhase - (this._lastPhase || 0)) < 0.001) {
      this.stuckT += dt;
      if (this.stuckT > 1.2) { this.targetYaw += 1.4; this.stuckT = 0; }
    }
    this._lastPhase = this.walkPhase;
  }

  canSeePlayer(player) {
    const d = dist2(this.pos.x, this.pos.z, player.pos.x, player.pos.z);
    if (d > this.stats.sight) return false;
    if (player.crouch > 0.6 && d > this.stats.sight * 0.45) return false;
    if (this.state === 'feed' && d > 8) return false;
    // simple LOS against colliders
    const steps = Math.min(10, Math.ceil(d / 3));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const x = lerp(this.pos.x, player.pos.x, t);
      const z = lerp(this.pos.z, player.pos.z, t);
      for (const c of this._colliders || BUILDING_COLLIDERS) {
        if (c.ry === undefined) continue;
        const h = Math.abs(x - c.cx) < c.hw + 0.2 && Math.abs(z - c.cz) < c.hd + 0.2;
        if (h && c.cy - c.hh < 1.4 && c.cy + c.hh > 0.2) return false;
      }
    }
    return true;
  }

  dismember() {
    if (!this.dismembered.l) { this.dismembered.l = true; return 'arm_l'; }
    if (!this.dismembered.r) { this.dismembered.r = true; return 'arm_r'; }
    return null;
  }
}

function moveToward(entity, tx, tz, speed) {
  const dx = tx - entity.pos.x, dz = tz - entity.pos.z;
  const d = Math.sqrt(dx * dx + dz * dz);
  if (d < 0.01) return;
  entity.targetYaw = Math.atan2(dx, dz);
  const step = Math.min(speed * 0.0166, d);
  entity.pos.x += (dx / d) * step;
  entity.pos.z += (dz / d) * step;
}

// ---------------------------------------------------------------------------
// Survivors (community NPCs) — humans with needs, opinions, and a breaking point
// ---------------------------------------------------------------------------
export const SURVIVOR_STATS = {
  shen: { name: '沈队', en: 'Shen', role: '前急救员', desc: '瘟疫爆发时在医院值夜班。他说他救过二十个人，也放弃过两个。现在他说话很少。', skills: { medicine: 3, combat: 1 } },
  liangzi: { name: '亮子', en: 'Liangzi', role: '修车工', desc: '二十四岁，嘴比手快。手里有一把从工地上偷来的锤子，跟了他三年。', skills: { building: 2, scavenging: 1 } },
  zhou: { name: '老周', en: 'Lao Zhou', role: '退伍侦察兵', desc: '六十岁了，眼睛仍然比任何人都尖。他说他见过更糟的世道，只是每次说这话的时候都在笑。', skills: { combat: 2, scavenging: 2 } },
  xiaoyu: { name: '小雨', en: 'Xiaoyu', role: '孤儿', desc: '十一岁。她不太说话，但会在你出门时站在门口等。她姐姐是跟着难民车队走的。', skills: {} },
  gu: { name: '阿骨', en: 'Gu', role: '来路不明', desc: '他从不提自己是干什么的。背包里总有别人找不到的东西。', skills: { scavenging: 3 }, trust: 20 },
  oldchen: { name: '陈叔', en: 'Old Chen', role: '行商', desc: '推着一辆吱呀作响的独轮车。他的秤从来都是偏向自己那一头。', skills: { scavenging: 2 } },
  sister_an: { name: '安修女', en: 'Sister An', role: '教堂守墓人', desc: '她在钟楼里给每一个死者念名字，不管他们信不信。', skills: { medicine: 2 } },
  hao: { name: '郝警官', en: 'Officer Hao', role: '前警察', desc: '还在遵守一套已经不存在的法律。', skills: { combat: 2, building: 1 } },
  may: { name: '小梅', en: 'May', role: '护士', desc: '手上永远沾着碘伏。她说医院里还剩着药，但没人敢回去拿。', skills: { medicine: 3 } },
  jack: { name: '杰克', en: 'Jack', role: '加油站老板', desc: '把便利店的罐头卖了三十年，现在还是卖。', skills: { scavenging: 1, building: 1 } },
  howard: { name: '霍华德', en: 'Howard', role: '农民', desc: '农场是他的命根子。他不会离开，也不会让任何人白拿。', skills: { cooking: 1, building: 1 } },
  dawn: { name: '黎', en: 'Dawn', role: '中继站值机员', desc: '声音沙哑，像是在黑暗里坐了很久。', skills: { scavenging: 2 } },
  frank: { name: '弗兰克', en: 'Frank', role: '流浪者', desc: '他的背包里有一张十年前的寻人启事。', skills: {} },
  scrapper: { name: '拾荒者', en: 'Scrapper', role: '匪徒', desc: '他把活人叫“两脚羊”。', skills: { combat: 2 }, hostile: true },
};

export class Survivor {
  constructor(scene, x, z, id, seed = 3) {
    this.id = id;
    this.stats = SURVIVOR_STATS[id] || SURVIVOR_STATS.frank;
    this.scene = scene;
    this.rng = new RNG(seed * 13 + 5);
    this.body = makeHumanoid({
      seed: seed, backpack: true,
      hat: this.rng.chance(0.3) ? 0x3a3226 : undefined,
      shirt: this.rng.pick([0x4a4a42, 0x5a4632, 0x3c4a52, 0x6b5a48, 0x46403a, 0x584a3a]),
      gun: this.stats.skills.combat > 0,
      scale: id === 'xiaoyu' ? 0.7 : 1,
    });
    this.root = this.body.root;
    scene.add(this.root);
    this.pos = new THREE.Vector3(x, terrainHeight(x, z), z);
    this.home = { x, z };
    this.yaw = this.rng.next() * 6.28;
    this.targetYaw = this.yaw;
    this.state = 'idle';
    this.trust = this.stats.trust ?? (this.id === 'gu' ? 20 : 55);
    this.loyalty = this.trust;
    this.hp = 100;
    this.dead = false;
    this.following = false;
    this.followTarget = null;
    this.walkPhase = 0;
    this.talkT = 0;
    this.anger = 0;
    this.fear = 0;
    this.fed = 100;
    this.taskT = 0;
    this.wanderTarget = { x, z };
    this.sayCb = null;
    this.interactable = true;
    this.hostile = !!this.stats.hostile;
    this.attackT = 0;
    this.timesTalked = 0;
    this.gaveFood = 0;
  }

  update(dt, player, zombies, world) {
    if (this.dead) return;
    const playerDist = player ? dist2(this.pos.x, this.pos.z, player.pos.x, player.pos.z) : 999;
    // fear from nearby zombies
    let nearestZ = 999;
    for (const z of zombies) {
      if (z.dead) continue;
      const d = dist2(this.pos.x, this.pos.z, z.pos.x, z.pos.z);
      if (d < nearestZ) nearestZ = d;
    }
    this.fear = clamp(this.fear + (nearestZ < 16 ? dt * 2 : -dt * 0.4), 0, 100);
    this.fed = clamp(this.fed - dt * 0.05, 0, 100);
    if (this.fed < 20) this.trust -= dt * 0.05;

    let moving = false;
    if (this.hostile && player && !player.dead && playerDist < 30) {
      // raider
      if (playerDist < 1.9) {
        this.attackT += dt;
        if (this.attackT > 0.5 && !this.hitDone) {
          this.hitDone = true;
          if (playerDist < 2.2) player.damage(12, 'melee');
        }
        if (this.attackT > 1.1) { this.attackT = 0; this.hitDone = false; }
      } else {
        const speed = 3.0;
        const dx = player.pos.x - this.pos.x, dz = player.pos.z - this.pos.z;
        const d = Math.hypot(dx, dz);
        this.pos.x += dx / d * speed * dt; this.pos.z += dz / d * speed * dt;
        this.targetYaw = Math.atan2(dx, dz);
        moving = true;
      }
    } else if (this.following && this.followTarget) {
      const d = dist2(this.pos.x, this.pos.z, this.followTarget.x, this.followTarget.z);
      if (d > 3.2) {
        const speed = clamp(3.6 * (1 + this.fear / 200), 2.4, 4.8);
        const dx = this.followTarget.x - this.pos.x, dz = this.followTarget.z - this.pos.z;
        const dd = Math.hypot(dx, dz);
        this.pos.x += dx / dd * speed * dt; this.pos.z += dz / dd * speed * dt;
        this.targetYaw = Math.atan2(dx, dz);
        moving = true;
      }
    } else if (this.fear > 45 && nearestZ < 12) {
      // flee toward home
      const dx = this.home.x - this.pos.x, dz = this.home.z - this.pos.z;
      const dd = Math.hypot(dx, dz);
      if (dd > 1) {
        this.pos.x += dx / dd * 3.2 * dt; this.pos.z += dz / dd * 3.2 * dt;
        this.targetYaw = Math.atan2(dx, dz);
        moving = true;
      }
    } else {
      // idle wander near home
      if (this.rng.chance(dt * 0.15)) {
        const a = this.rng.next() * 6.28, r = this.rng.range(1, 8);
        this.wanderTarget = { x: this.home.x + Math.cos(a) * r, z: this.home.z + Math.sin(a) * r };
      }
      const d = dist2(this.pos.x, this.pos.z, this.wanderTarget.x, this.wanderTarget.z);
      if (d > 1) {
        const dx = this.wanderTarget.x - this.pos.x, dz = this.wanderTarget.z - this.pos.z;
        this.pos.x += dx / d * 1.1 * dt; this.pos.z += dz / d * 1.1 * dt;
        this.targetYaw = Math.atan2(dx, dz);
        moving = true;
      }
    }

    // face the player when they're close
    if (playerDist < 5 && player) {
      const dx = player.pos.x - this.pos.x, dz = player.pos.z - this.pos.z;
      this.targetYaw = Math.atan2(dx, dz);
    }
    this.yaw = angleLerp(this.yaw, this.targetYaw, dt * 3.5);
    this.pos.y = terrainHeight(this.pos.x, this.pos.z);
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.yaw;

    // animate
    this.walkPhase += dt * (moving ? 6.5 : 1.2);
    const b = this.body;
    const sw = Math.sin(this.walkPhase);
    b.legL.hip.rotation.x = moving ? sw * 0.45 : 0;
    b.legR.hip.rotation.x = moving ? -sw * 0.45 : 0;
    b.legL.knee.rotation.x = moving ? Math.max(0, -sw) * 0.5 : 0;
    b.legR.knee.rotation.x = moving ? Math.max(0, sw) * 0.5 : 0;
    b.armL.shoulder.rotation.x = moving ? -sw * 0.4 : Math.sin(this.walkPhase * 0.6) * 0.03;
    b.armR.shoulder.rotation.x = moving ? sw * 0.4 : Math.sin(this.walkPhase * 0.6 + 1) * 0.03;
    // idle sway + fear trembling
    if (!moving) {
      b.hips.position.y = 0.95 + Math.sin(this.walkPhase * 0.6) * 0.008;
      b.headPivot.rotation.y = Math.sin(this.walkPhase * 0.25) * 0.3;
    }
    if (this.fear > 40) {
      b.armL.shoulder.rotation.z = 0.1 + Math.sin(this.walkPhase * 4) * 0.05;
      b.headPivot.rotation.z = Math.sin(this.walkPhase * 5) * 0.05;
    } else {
      b.armL.shoulder.rotation.z = 0.06;
    }
    if (this.state === 'talking') {
      b.headPivot.rotation.y = Math.sin(this.talkT * 9) * 0.1;
      b.armR.shoulder.rotation.x = -0.4 + Math.sin(this.talkT * 6) * 0.15;
    }
    b.root.position.y = 0;

    // ambient talk when player near
    this.talkT += dt;
    if (playerDist < 6 && this.talkT > 14 + this.rng.next() * 10) {
      this.talkT = 0;
      if (this.sayCb && !this.state === 'talking') this.sayCb(this, 'idle');
    }
    this.trust = clamp(this.trust, 0, 100);
    this.loyalty = this.trust;
    // betrayal check
    if (this.trust < 12 && this.id === 'gu' && !this._warnedBetray) {
      this._warnedBetray = true;
      this.sayCb && this.sayCb(this, 'threat');
    }
  }
}
