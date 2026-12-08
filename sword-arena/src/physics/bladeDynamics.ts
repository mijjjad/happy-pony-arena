import type { WeaponSpec } from '../weapons/specs.ts';

export interface Vec2 {
  x: number;
  y: number;
}

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface FeelParams {
  /** Scales player muscle torque (higher = faster acceleration) */
  muscleTorqueScale: number;
  /** Scales weapon rotational inertia (higher = heavier startup & carry) */
  inertiaWeightScale: number;
  /** Braking envelope safety factor (0.65..0.92, <1 guarantees zero overshoot) */
  brakeEnvelopeSafety: number;
  /** Heavy follow-through carry when mouse stops mid-swing */
  followThroughScale: number;
  /** Mouse-to-stance sensitivity */
  mouseSensitivity: number;
  /** Chronos (SUPERHOT) minimum time scale when player stands still */
  chronosMinScale: number;
  /** Slow-motion time scale during heavy parry / shatter */
  clashSlowMoScale: number;
  /** Multiplier on structural blade fracture stress */
  swordBreakRate: number;
}

export const DEFAULT_FEEL_PARAMS: FeelParams = {
  muscleTorqueScale: 1.0,
  inertiaWeightScale: 1.0,
  brakeEnvelopeSafety: 0.80,
  followThroughScale: 1.0,
  mouseSensitivity: 1.0,
  chronosMinScale: 0.30,
  clashSlowMoScale: 0.10,
  swordBreakRate: 1.0,
};

export interface BladeActuatorState {
  /** Desired stance target in normalized martial hemisphere [-1.1, 1.1] */
  target: Vec2;
  /** Actual physical blade stance angles driven by muscle torque & inertia */
  pos: Vec2;
  /** Instantaneous angular velocity in stance space (rad/s equivalent) */
  vel: Vec2;
  /** Smoothed cutting edge alignment roll angle (radians) */
  edgeRoll: number;
  /** Current swing unit direction in 2D screen/martial plane */
  swingDir: Vec2;
  /** Thrust forward extension [0..1] */
  thrustPos: number;
  thrustVel: number;
  thrustTarget: number;
  /** Power grip charge / commitment [0..1] */
  powerCommit: number;
  /** Stagger / deflection recovery timer after heavy collision */
  recoilTimer: number;
  /** Instantaneous kinetic energy metric (Joules equivalent) */
  kineticEnergy: number;
  /** Instantaneous tip speed (m/s) */
  tipSpeed: number;
  /** Instantaneous Mouse input speed for follow-through detection */
  recentMouseSpeed: number;
  /** Blade structural durability */
  durability: number;
  isBroken: boolean;
  /** Half-Swording stance [X]: left hand grips mid-blade for precision armor-gap thrusts & iron defense */
  halfSwording: boolean;
  /** Blood coating level on blade [0..1], builds on flesh cuts & flings off on fast air whips */
  bloodCoat: number;
  /** True-edge alignment ratio [0..1] on current swing (1.0 = clean edge cut, <0.58 = flat-blade slap) */
  edgeAlignment: number;
  /** Viscous flesh/armor bite drag timer & multiplier (eliminates ghosting through bodies!) */
  hitDragTimer: number;
  hitDragFactor: number;
  /** Spear/thrust impale pin timer (holds blade embedded briefly before bloody yank-out) */
  impaleTimer: number;
  /** High-frequency wrist/steel shock vibration amplitude on impact */
  handVibAmp: number;
  /** Last stable settled grip roll angle (prevents 180° flipping when stopping mouse!) */
  settledRoll: number;
  /** v8.5 Delayed blade-head whip lag (v8.6: resistive concentric startup only — zero rubber reversal!) */
  headLagX: number;
  headLagY: number;
  /** v8.5 Active kinetic swing-boost surge [0..1] (peaks during fast committed cleave for audio/trail/FOV!) */
  swingSurge: number;
  /** v8.6 Heavy two-handed catch-settle downward dip on swing stop (grounded gravity heft, zero wobble!) */
  stopCatchY: number;
  /** v8.6 Active directional impact freeze recoil (pushes blade visibly against armor during hitstop!) */
  impactHoldX: number;
  impactHoldY: number;
  /** V10.0 Continuous committed arc-length in current swing direction (stance-units; rejects tiny mouse wiggles!) */
  committedArc: number;
  /** V10.0 Rapid direction-reversal wiggle heat [0..6] (decays smoothly on steady arcs) */
  reversalHeat: number;
  /** V10.0 Last sustained stroke unit vector for reversal / feint detection */
  strokeDirX: number;
  strokeDirY: number;
  /** V10.0 Feint window timer (>0 briefly after single deliberate direction change following real windup!) */
  feintTimer: number;
}

export function createBladeActuatorState(spec: WeaponSpec): BladeActuatorState {
  return {
    target: { x: 0.28, y: 0.18 },
    pos: { x: 0.28, y: 0.18 },
    vel: { x: 0, y: 0 },
    edgeRoll: -0.45,
    swingDir: { x: -0.707, y: -0.707 },
    thrustPos: 0,
    thrustVel: 0,
    thrustTarget: 0,
    powerCommit: 0,
    recoilTimer: 0,
    kineticEnergy: 0,
    tipSpeed: 0,
    recentMouseSpeed: 0,
    durability: spec.maxDurability,
    isBroken: false,
    halfSwording: false,
    bloodCoat: 0,
    edgeAlignment: 1.0,
    hitDragTimer: 0,
    hitDragFactor: 1.0,
    impaleTimer: 0,
    handVibAmp: 0,
    settledRoll: -0.45,
    headLagX: 0,
    headLagY: 0,
    swingSurge: 0,
    stopCatchY: 0,
    impactHoldX: 0,
    impactHoldY: 0,
    committedArc: 0,
    reversalHeat: 0,
    strokeDirX: -0.707,
    strokeDirY: -0.707,
    feintTimer: 0,
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Feeds raw mouse delta (pixels) into the martial stance target.
 */
export function feedMouseSwingInput(
  state: BladeActuatorState,
  dxPixels: number,
  dyPixels: number,
  params: FeelParams,
  dt: number,
  massKg = 1.2
): void {
  if (state.recoilTimer > 0.18) {
    dxPixels *= 0.35;
    dyPixels *= 0.35;
  }
  // v8.6 Heavy-iron grip steadiness: damp tiny involuntary 1–2px mouse hand tremors on heavy polearms/axes
  // so 青龙偃月刀 / 方天画戟 sits planted like forged bronze instead of wobbling like plastic!
  // Deliberate mouse swings (>= 4px) pass through at 100% full speed!
  if (massKg >= 2.0) {
    const pxMag = Math.hypot(dxPixels, dyPixels);
    const deadBand = clamp((massKg - 1.8) * 1.15, 0.9, 2.8);
    if (pxMag < deadBand * 2.0) {
      const t = clamp(pxMag / (deadBand * 2.0), 0, 1);
      const steadiness = 0.26 + 0.74 * t * t;
      dxPixels *= steadiness;
      dyPixels *= steadiness;
    }
  }
  const halfSwordTighten = state.halfSwording ? 0.85 : 1.0;
  const sens = 0.0031 * params.mouseSensitivity * halfSwordTighten;
  const dx = dxPixels * sens;
  const dy = -dyPixels * sens;

  const maxX = state.halfSwording ? 0.84 : 1.06;
  const maxY = state.halfSwording ? 0.82 : 1.02;

  state.target.x = clamp(state.target.x + dx, -maxX, maxX);
  state.target.y = clamp(state.target.y + dy, -0.86, maxY);

  const rad = Math.hypot(state.target.x, state.target.y);
  const maxRad = state.halfSwording ? 0.94 : 1.15;
  if (rad > maxRad) {
    const inv = maxRad / rad;
    state.target.x *= inv;
    state.target.y *= inv;
  }

  const instSpeed = Math.hypot(dx, dy) / Math.max(dt, 0.001);
  state.recentMouseSpeed = Math.max(instSpeed, state.recentMouseSpeed * Math.exp(-dt * 18));
}

/**
 * Advances the biomechanical sword actuator by a single fixed sub-step (e.g. 1/240s).
 * Optional `staminaFatigueMult` (0.48..1.0) slows acceleration when the swordsman is exhausted!
 */
export function stepBladeActuator(
  state: BladeActuatorState,
  spec: WeaponSpec,
  params: FeelParams,
  powerGripHeld: boolean,
  thrustHeld: boolean,
  dt: number,
  staminaFatigueMult = 1.0
): number {
  if (state.recoilTimer > 0) {
    state.recoilTimer = Math.max(0, state.recoilTimer - dt);
  }

  const desiredCommit = powerGripHeld ? 1 : 0;
  state.powerCommit += (desiredCommit - state.powerCommit) * Math.min(1, dt * 14);

  // Half-swording shortens lever arm -> lower effective rotational inertia & tighter control!
  const brokenInertiaFactor = state.isBroken ? 0.46 : 1.0;
  const halfSwordInertiaFactor = state.halfSwording ? 0.62 : 1.0;
  const effInertia = Math.max(
    0.08,
    spec.inertia * params.inertiaWeightScale * brokenInertiaFactor * halfSwordInertiaFactor
  );

  const gripTorqueMult = (1.0 + 0.56 * state.powerCommit) * staminaFatigueMult;
  const recoilPenalty = state.recoilTimer > 0 ? 0.55 : 1.0;

  // v8.5 Real-Time Kinetic Swing Boost (顺势助推加速力!):
  // Heavy weapons launch & whip through the strike zone with explosive mass-driven authority
  // instead of drifting sluggishly like cotton! Braking envelope stays strict -> ZERO bounce!
  const baseBoost = spec.swingBoost ?? clamp(1.22 + (spec.massKg - 1.0) * 0.16, 1.18, 1.82);
  const mouseDrive = clamp((state.recentMouseSpeed - 0.85) / 4.2, 0, 1);
  const prevSpeed = Math.hypot(state.vel.x, state.vel.y);
  const midArcMomentum = clamp((prevSpeed - 1.6) / 6.2, 0, 1);
  const boostFactor =
    state.recoilTimer <= 0
      ? 1.0 + (baseBoost - 1.0) * (mouseDrive * 0.62 + midArcMomentum * 0.58 + state.powerCommit * 0.25)
      : 1.0;

  const targetSurge =
    state.recoilTimer <= 0 ? clamp(mouseDrive * 0.55 + midArcMomentum * 0.72, 0, 1) : 0;
  state.swingSurge += (targetSurge - state.swingSurge) * Math.min(1, dt * (targetSurge > state.swingSurge ? 22 : 9));

  const aAccel =
    ((spec.maxTorque * params.muscleTorqueScale * gripTorqueMult * recoilPenalty) / effInertia) *
    boostFactor;
  // Constant eccentric braking floor guarantees mathematically ZERO spring overshoot at every velocity!
  const aBrake =
    ((spec.maxTorque * params.muscleTorqueScale * recoilPenalty) / effInertia) *
    spec.brakeMultiplier;

  // Raised top-speed curve so heavy polearms/axes/greatswords whip fast & hard!
  // V10.0: Stronger exhaustion weight penalty (0.52× floor instead of 0.68×) so managing stamina genuinely matters.
  const maxSpeed =
    clamp(18.8 / Math.pow(effInertia, 0.24), 11.2, 25.5) *
    (1 + 0.24 * state.powerCommit + 0.14 * state.swingSurge) *
    (0.52 + 0.48 * staminaFatigueMult);

  // Heavy Follow-Through Carry when mouse stops mid-cleave
  if (state.recentMouseSpeed < 1.1 && prevSpeed > 0.75 && state.recoilTimer <= 0) {
    const carryRate =
      spec.followThroughCarry *
      params.followThroughScale *
      Math.min(1.65, effInertia) *
      (state.halfSwording ? 0.35 : 0.85);
    state.target.x = clamp(state.target.x + state.vel.x * carryRate * dt, -1.08, 1.08);
    state.target.y = clamp(state.target.y + state.vel.y * carryRate * dt, -0.88, 1.04);
    const r = Math.hypot(state.target.x, state.target.y);
    if (r > 1.16) {
      state.target.x *= 1.16 / r;
      state.target.y *= 1.16 / r;
    }
  }

  state.recentMouseSpeed *= Math.exp(-dt * 22);

  const ex = state.target.x - state.pos.x;
  const ey = state.target.y - state.pos.y;
  const dist = Math.hypot(ex, ey);

  let workDoneImpulse = 0;

  if (dist < 1e-5 && prevSpeed < 1e-3) {
    state.pos.x = state.target.x;
    state.pos.y = state.target.y;
    state.vel.x = 0;
    state.vel.y = 0;
  } else {
    const safeBrakeAccel = aBrake * clamp(params.brakeEnvelopeSafety, 0.5, 0.94);
    const linearZone = 0.065;
    let vEnvelope: number;
    if (dist < linearZone) {
      const slope = Math.sqrt((2 * safeBrakeAccel) / linearZone);
      vEnvelope = slope * dist;
    } else {
      vEnvelope = Math.sqrt(2 * safeBrakeAccel * dist);
    }
    vEnvelope = Math.min(maxSpeed, vEnvelope);

    const ux = dist > 1e-6 ? ex / dist : 0;
    const uy = dist > 1e-6 ? ey / dist : 0;

    const vDesX = ux * vEnvelope;
    const vDesY = uy * vEnvelope;

    const dvX = vDesX - state.vel.x;
    const dvY = vDesY - state.vel.y;
    const dvMag = Math.hypot(dvX, dvY);

    if (dvMag > 1e-7) {
      const velDotChange =
        prevSpeed > 1e-4 ? (state.vel.x * dvX + state.vel.y * dvY) / (prevSpeed * dvMag) : 1;
      // v8.5 Gravity-Assisted Overhead/Diagonal Downward Cleave Boost (ONLY when actively pushing down!)
      const gravityDropBoost =
        state.recoilTimer <= 0 && velDotChange > 0.2 && uy < -0.18 && dist > 0.08
          ? (-uy) * clamp(spec.massKg * 5.2, 2.5, 28.0)
          : 0;
      const allowedAccel = velDotChange > 0.15 ? aAccel + gravityDropBoost : aBrake;
      const maxDv = allowedAccel * dt;
      const scale = dvMag > maxDv ? maxDv / dvMag : 1.0;

      const addVx = dvX * scale;
      const addVy = dvY * scale;
      state.vel.x += addVx;
      state.vel.y += addVy;

      // v8.6 Rigid iron-shaft startup drag ONLY on positive concentric drive — NEVER flips on braking!
      // Eliminates the rubber fishing-rod back-and-forth wobble of earlier headLag!
      if (velDotChange > 0.28 && prevSpeed > 0.45 && state.recoilTimer <= 0) {
        const lagGain = clamp(effInertia * 0.011, 0.003, 0.018);
        state.headLagX = clamp(state.headLagX - addVx * lagGain, -0.052, 0.052);
        state.headLagY = clamp(state.headLagY - addVy * lagGain, -0.044, 0.044);
      }

      // v8.6 Committed planar swing rail for heavy weapons: suppress tiny accidental vertical/cross-axis wobble
      // during fast sweeps so horizontal cleaves carve razor-flat iron arcs!
      if (effInertia >= 0.68 && state.recoilTimer <= 0) {
        const sp = Math.hypot(state.vel.x, state.vel.y);
        if (sp > 2.6 && Math.abs(state.swingDir.x) + Math.abs(state.swingDir.y) > 0.5) {
          const sx = state.swingDir.x;
          const sy = state.swingDir.y;
          const along = state.vel.x * sx + state.vel.y * sy;
          if (along > sp * 0.88) {
            const perp = -state.vel.x * sy + state.vel.y * sx;
            const dampPerp = perp * Math.exp(-dt * clamp(effInertia * 16, 10, 26));
            state.vel.x = sx * along - sy * dampPerp;
            state.vel.y = sy * along + sx * dampPerp;
          }
        }
      }

      // Positive concentric muscle work drains stamina proportionally to weapon mass!
      if (velDotChange > 0.2 && prevSpeed > 1.8) {
        workDoneImpulse = dvMag * scale * spec.massKg * (powerGripHeld ? 0.44 : 0.22);
      }
    }

    const nextX = state.pos.x + state.vel.x * dt;
    const nextY = state.pos.y + state.vel.y * dt;

    const remX = state.target.x - nextX;
    const remY = state.target.y - nextY;
    if (state.recentMouseSpeed < 0.25 && dist > 0 && remX * ex + remY * ey <= 0) {
      state.pos.x = state.target.x;
      state.pos.y = state.target.y;
      state.vel.x = 0;
      state.vel.y = 0;
    } else {
      state.pos.x = nextX;
      state.pos.y = nextY;
    }
  }

  // Thrust dynamics (overdamped linear lunge along blade axis, boosted in Half-Sword stance!)
  state.thrustTarget = thrustHeld ? (state.halfSwording ? 1.12 : 1.0) : 0.0;
  const tErr = state.thrustTarget - state.thrustPos;
  const thrustOmega =
    clamp(15.0 / Math.pow(effInertia, 0.3), 8.5, 20.5) *
    (state.halfSwording ? 1.22 : 1.0) *
    (0.72 + 0.28 * staminaFatigueMult);
  const zeta = 1.22;
  const tAcc = thrustOmega * thrustOmega * tErr - 2 * zeta * thrustOmega * state.thrustVel;
  state.thrustVel += tAcc * dt;
  const nextThrust = state.thrustPos + state.thrustVel * dt;
  if ((state.thrustTarget - nextThrust) * tErr <= 0 && Math.abs(tErr) < 0.08) {
    state.thrustPos = state.thrustTarget;
    state.thrustVel = 0;
  } else {
    state.thrustPos = clamp(nextThrust, 0, 1.15);
  }

  if (thrustHeld && state.thrustVel > 0.6) {
    workDoneImpulse += state.thrustVel * dt * spec.massKg * 1.4;
  }

  // Decay tactile hand vibration, flesh-bite viscous drag, and spear impale pin
  if (state.handVibAmp > 0) {
    state.handVibAmp = Math.max(0, state.handVibAmp * Math.exp(-dt * 26) - dt * 0.04);
  }
  if (state.hitDragTimer > 0) {
    state.hitDragTimer = Math.max(0, state.hitDragTimer - dt);
    const drag = clamp(state.hitDragFactor, 0.14, 0.85);
    const damp = Math.pow(drag, dt * 16);
    state.vel.x *= damp;
    state.vel.y *= damp;
  }
  if (state.impaleTimer > 0) {
    state.impaleTimer = Math.max(0, state.impaleTimer - dt);
    state.thrustVel *= Math.exp(-dt * 42);
    state.vel.x *= Math.exp(-dt * 28);
    state.vel.y *= Math.exp(-dt * 28);
  }

  // Overdamped relaxation for rigid-shaft startup drag, catch-settle dip, & impact freeze recoil
  const lagDecay = Math.exp(-dt * 22.0);
  state.headLagX *= lagDecay;
  state.headLagY *= lagDecay;
  state.stopCatchY *= Math.exp(-dt * 11.5);
  state.impactHoldX *= Math.exp(-dt * 24.0);
  state.impactHoldY *= Math.exp(-dt * 24.0);

  // Rock-steady biomechanical edge alignment (v8.6: heavy single-edge blades refuse tiny micro-roll wobble!)
  const newSpeed = Math.hypot(state.vel.x, state.vel.y);
  const isSymmetricBlade =
    spec.symmetricEdge !== undefined
      ? spec.symmetricEdge
      : spec.id === 'fangtian' ||
        spec.id === 'han_jian' ||
        spec.id === 'silver_spear' ||
        spec.id === 'serpent_spear';

  // V10.0 Track continuous committed swing arc, anti-wiggle reversal heat & deliberate feint switch!
  if (state.feintTimer > 0) state.feintTimer = Math.max(0, state.feintTimer - dt);
  state.reversalHeat = Math.max(0, state.reversalHeat - dt * 1.95);
  if (newSpeed > 1.35 && state.recoilTimer <= 0.02) {
    const ux = state.vel.x / newSpeed;
    const uy = state.vel.y / newSpeed;
    const alignDot = ux * state.strokeDirX + uy * state.strokeDirY;
    if (alignDot >= 0.30) {
      state.committedArc = Math.min(2.6, state.committedArc + newSpeed * dt);
      const blend = Math.min(1, dt * 10);
      const bx = state.strokeDirX + (ux - state.strokeDirX) * blend;
      const by = state.strokeDirY + (uy - state.strokeDirY) * blend;
      const bl = Math.hypot(bx, by) || 1;
      state.strokeDirX = bx / bl;
      state.strokeDirY = by / bl;
    } else {
      // Sharp direction flip: distinguish a TRUE feint (after real windup, low wiggle heat) vs mindless shaking!
      if (state.committedArc >= 0.36 && state.reversalHeat < 1.35) {
        state.feintTimer = 0.46; // Deliberate feint window opens enemy directional guard!
      } else if (state.committedArc < 0.28) {
        state.reversalHeat = Math.min(6.0, state.reversalHeat + 1.05);
      }
      state.committedArc = newSpeed * dt;
      state.strokeDirX = ux;
      state.strokeDirY = uy;
    }
  } else {
    state.committedArc = Math.max(0, state.committedArc - dt * 4.5);
  }

  if (newSpeed > 1.55 && state.recoilTimer <= 0.02) {
    state.swingDir.x = state.vel.x / newSpeed;
    state.swingDir.y = state.vel.y / newSpeed;
    const rawDesired = Math.atan2(state.swingDir.y, state.swingDir.x);

    // Measure current blade true-edge alignment BEFORE wrist corrects (V10.0: sharper penalty for edge sloppiness!)
    const curCos = Math.cos(rawDesired - state.edgeRoll);
    const rawAlign = isSymmetricBlade ? Math.abs(curCos) : Math.max(0, curCos * 0.72 + Math.abs(curCos) * 0.28);
    state.edgeAlignment = clamp(state.edgeAlignment * 0.35 + Math.pow(rawAlign, 0.72) * 0.65, 0.22, 1.0);

    // Only turn grip intentionally on real swings (higher threshold on heavy glaives/axes kills micro-roll wobble!)
    const turnThreshold = isSymmetricBlade ? 1.85 : effInertia >= 0.75 ? 2.45 : 1.85;
    if (newSpeed > turnThreshold) {
      let diff = rawDesired - state.edgeRoll;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;

      // Double-edged / twin-crescent weapons (方天画戟, 汉剑, 枪矛, 双刃斧, 大剑) pick nearest edge (<= 90°!)
      if (isSymmetricBlade) {
        if (diff > Math.PI * 0.5) diff -= Math.PI;
        else if (diff < -Math.PI * 0.5) diff += Math.PI;
      }

      // Snappy authoritative wrist turn so razor edge leads IMMEDIATELY when player swings!
      const wristRate = clamp(21.0 / Math.pow(Math.max(0.35, effInertia), 0.26), 12.5, 24.0);
      const maxTurn = wristRate * dt;
      const step = clamp(diff * Math.min(1, dt * wristRate), -maxTurn, maxTurn);
      state.edgeRoll += step;
      while (state.edgeRoll > Math.PI) state.edgeRoll -= Math.PI * 2;
      while (state.edgeRoll < -Math.PI) state.edgeRoll += Math.PI * 2;
      state.settledRoll = state.edgeRoll;
    }
  } else {
    // At rest / low drift: HOLD steady palm grip (NEVER flip 180° back toward center!)
    let diff = state.settledRoll - state.edgeRoll;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    state.edgeRoll += diff * Math.min(1, dt * 4.5);
    state.edgeAlignment = Math.min(1.0, state.edgeAlignment + dt * 3.5);
  }

  const activeLen =
    spec.bladeLength * (state.isBroken ? 0.44 : 1.0) * (state.halfSwording ? 0.76 : 1.0);
  const angularRadPerSec = newSpeed * 2.15;
  const thrustMetersPerSec = Math.max(0, state.thrustVel) * (state.halfSwording ? 3.2 : 2.6);
  state.tipSpeed = Math.hypot(angularRadPerSec * (activeLen + 0.30), thrustMetersPerSec);
  state.kineticEnergy =
    0.5 * effInertia * angularRadPerSec * angularRadPerSec +
    0.5 * spec.massKg * thrustMetersPerSec * thrustMetersPerSec;

  return workDoneImpulse;
}

export function applyBladeClashImpulse(
  state: BladeActuatorState,
  deflectDirX: number,
  deflectDirY: number,
  impulseStrength: number,
  recoilDuration: number
): void {
  const len = Math.hypot(deflectDirX, deflectDirY) || 1;
  const nx = deflectDirX / len;
  const ny = deflectDirY / len;

  state.vel.x = nx * impulseStrength;
  state.vel.y = ny * impulseStrength;

  state.target.x = clamp(
    state.pos.x + nx * clamp(impulseStrength * 0.085, 0.12, 0.48),
    -1.05,
    1.05
  );
  state.target.y = clamp(
    state.pos.y + ny * clamp(impulseStrength * 0.085, 0.12, 0.48),
    -0.82,
    0.98
  );
  state.thrustVel = Math.min(0, state.thrustVel - 2.5);
  state.recoilTimer = Math.max(state.recoilTimer, recoilDuration);
  state.handVibAmp = Math.max(state.handVibAmp, clamp(impulseStrength * 0.22, 0.35, 1.15));
}

/** True Stop-on-Hit (止刃咬停): blade arrests inside heavy armor / un-killed general / stone wall & kicks back subtly */
export function applyBladeStopOnHit(
  state: BladeActuatorState,
  bounceStrength: number,
  recoilDuration: number,
  vibAmp = 0.85
): void {
  const sp = Math.hypot(state.vel.x, state.vel.y);
  const bx = sp > 0.05 ? -state.vel.x / sp : -Math.sign(state.pos.x || 1);
  const by = sp > 0.05 ? -state.vel.y / sp : 0.25;
  state.vel.x = bx * bounceStrength;
  state.vel.y = by * bounceStrength;
  // Pull target back to contact point so blade doesn't teleport through the body after recoil ends!
  state.target.x = clamp(state.pos.x + bx * clamp(bounceStrength * 0.045, 0.03, 0.16), -1.05, 1.05);
  state.target.y = clamp(state.pos.y + by * clamp(bounceStrength * 0.045, 0.03, 0.16), -0.82, 0.98);
  state.thrustVel = Math.min(0, state.thrustVel * -0.25);
  state.recoilTimer = Math.max(state.recoilTimer, recoilDuration);
  state.handVibAmp = Math.max(state.handVibAmp, vibAmp);
  state.impactHoldX = clamp(bx * 0.042, -0.055, 0.055);
  state.impactHoldY = clamp(by * 0.036, -0.048, 0.048);
}

/** Flesh Bite & Release (咬肉透体顺劈): viscous slowdown mid-cut before breaking cleanly through killed/heavy targets */
export function applyBladeFleshBite(
  state: BladeActuatorState,
  dragFactor: number,
  dragDuration: number,
  vibAmp = 0.65
): void {
  const sp = Math.hypot(state.vel.x, state.vel.y);
  const bx = sp > 0.1 ? -state.vel.x / sp : -state.swingDir.x;
  const by = sp > 0.1 ? -state.vel.y / sp : -state.swingDir.y;
  const f = clamp(dragFactor, 0.16, 0.68);
  state.vel.x *= f;
  state.vel.y *= f;
  state.hitDragFactor = Math.min(state.hitDragFactor, f);
  state.hitDragTimer = Math.max(state.hitDragTimer, dragDuration);
  state.handVibAmp = Math.max(state.handVibAmp, vibAmp);
  state.impactHoldX = clamp(bx * 0.034, -0.048, 0.048);
  state.impactHoldY = clamp(by * 0.028, -0.040, 0.040);
}

/** Spear/Halberd Impale Pin (钉穿停滞): holds thrust briefly embedded in chest before bloody yank extraction */
export function applyBladeImpalePin(
  state: BladeActuatorState,
  pinDuration: number,
  vibAmp = 0.92
): void {
  state.thrustVel = 0;
  state.vel.x *= 0.22;
  state.vel.y *= 0.22;
  state.impaleTimer = Math.max(state.impaleTimer, pinDuration);
  state.handVibAmp = Math.max(state.handVibAmp, vibAmp);
}

export interface SegmentClashResult {
  sA: number;
  sB: number;
  pointA: Vec3Like;
  pointB: Vec3Like;
  midpoint: Vec3Like;
  distance: number;
}

export function closestSegmentPair3D(
  a0: Vec3Like,
  a1: Vec3Like,
  b0: Vec3Like,
  b1: Vec3Like
): SegmentClashResult {
  const d1x = a1.x - a0.x;
  const d1y = a1.y - a0.y;
  const d1z = a1.z - a0.z;

  const d2x = b1.x - b0.x;
  const d2y = b1.y - b0.y;
  const d2z = b1.z - b0.z;

  const rx = a0.x - b0.x;
  const ry = a0.y - b0.y;
  const rz = a0.z - b0.z;

  const a = d1x * d1x + d1y * d1y + d1z * d1z;
  const e = d2x * d2x + d2y * d2y + d2z * d2z;
  const f = d2x * rx + d2y * ry + d2z * rz;

  let s = 0;
  let t = 0;
  const EPS = 1e-8;

  if (a <= EPS && e <= EPS) {
    s = 0;
    t = 0;
  } else if (a <= EPS) {
    s = 0;
    t = clamp(f / e, 0, 1);
  } else {
    const c = d1x * rx + d1y * ry + d1z * rz;
    if (e <= EPS) {
      t = 0;
      s = clamp(-c / a, 0, 1);
    } else {
      const b = d1x * d2x + d1y * d2y + d1z * d2z;
      const denom = a * e - b * b;
      if (denom !== 0) {
        s = clamp((b * f - c * e) / denom, 0, 1);
      } else {
        s = 0;
      }
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = clamp(-c / a, 0, 1);
      } else if (t > 1) {
        t = 1;
        s = clamp((b - c) / a, 0, 1);
      }
    }
  }

  const pointA = {
    x: a0.x + d1x * s,
    y: a0.y + d1y * s,
    z: a0.z + d1z * s,
  };
  const pointB = {
    x: b0.x + d2x * t,
    y: b0.y + d2y * t,
    z: b0.z + d2z * t,
  };
  const midpoint = {
    x: 0.5 * (pointA.x + pointB.x),
    y: 0.5 * (pointA.y + pointB.y),
    z: 0.5 * (pointA.z + pointB.z),
  };
  const distance = Math.hypot(pointA.x - pointB.x, pointA.y - pointB.y, pointA.z - pointB.z);

  return { sA: s, sB: t, pointA, pointB, midpoint, distance };
}
