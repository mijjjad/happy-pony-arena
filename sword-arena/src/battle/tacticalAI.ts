import { FORMATION_DEFS, TROOP_DEFS, troopCounterMult } from '../data/threeKingdoms.ts';
import type { FormationId, OrderId, Side, TroopType } from '../data/threeKingdoms.ts';

/**
 * Pure, deterministic Three Kingdoms formation geometry & high-IQ army commander AI.
 * Zero Three.js / DOM coupling so it is 100% unit-testable headless (`npm run test:tactics`).
 */

export interface Vec2XZ {
  x: number;
  z: number;
}

export interface SquadSnapshot {
  id: number;
  side: Side;
  nameZh: string;
  type: TroopType;
  alive: number;
  initial: number;
  x: number;
  z: number;
  facing: number;
  targetX: number;
  targetZ: number;
  formation: FormationId;
  order: OrderId;
  morale: number;
  routing: boolean;
  underArrowFire: number; // recent arrow hit intensity [0..1+]
  engagedCount: number;
  elevation: number;
  markedTimer: number;
}

export interface CommanderDecision {
  squadId: number;
  order: OrderId;
  formation: FormationId;
  targetX: number;
  targetZ: number;
  facing: number;
  focusEnemySquadId: number | null;
  reasonZh?: string;
  reasonEn?: string;
}

export interface CommanderPlan {
  posture: 'hold_pass' | 'advance_line' | 'double_envelop' | 'all_out_charge' | 'rally_defense';
  decisions: CommanderDecision[];
  alertZh: string | null;
  alertEn: string | null;
}

/**
 * Generates exact relative (x, z) local offsets for `count` soldiers in a historic Three Kingdoms formation.
 * Local +Z is the direction the squad faces!
 */
export function computeFormationOffsets(
  count: number,
  formation: FormationId
): Vec2XZ[] {
  const out: Vec2XZ[] = [];
  if (count <= 0) return out;
  const f = FORMATION_DEFS[formation];
  const sx = f.spacingX;
  const sz = f.spacingZ;

  if (formation === 'wedge') {
    // 锋矢阵: tight V-shaped spearhead pointing toward +Z
    let placed = 0;
    let row = 0;
    while (placed < count) {
      const cols = Math.min(row * 2 + 1, count - placed);
      for (let c = 0; c < cols; c++) {
        const lx = (c - (cols - 1) * 0.5) * sx;
        const lz = -row * sz + 1.5;
        out.push({ x: lx, z: lz });
        placed++;
      }
      row++;
    }
    return recenter(out);
  }

  if (formation === 'crane') {
    // 鹤翼阵: concave enveloping arc — wings curve FORWARD (+Z) to wrap enemy flanks!
    const rows = count > 8 ? 2 : 1;
    const perRow = Math.ceil(count / rows);
    let placed = 0;
    for (let r = 0; r < rows; r++) {
      const cols = Math.min(perRow, count - placed);
      for (let c = 0; c < cols; c++) {
        const norm = cols <= 1 ? 0 : (c / (cols - 1)) * 2 - 1; // [-1..1]
        const lx = norm * (cols - 1) * 0.5 * sx;
        const wingForward = norm * norm * Math.min(4.2, cols * 0.45);
        const lz = wingForward - r * sz;
        out.push({ x: lx, z: lz });
        placed++;
      }
    }
    return recenter(out);
  }

  if (formation === 'shieldwall') {
    // 方圆铁壁阵: compact deep 2-to-3-rank interlocked phalanx
    const cols = Math.max(3, Math.ceil(Math.sqrt(count * 2.1)));
    const rows = Math.ceil(count / cols);
    let placed = 0;
    for (let r = 0; r < rows; r++) {
      const inRow = Math.min(cols, count - placed);
      for (let c = 0; c < inRow; c++) {
        const stagger = (r % 2) * (sx * 0.25);
        const lx = (c - (inRow - 1) * 0.5) * sx + stagger;
        const lz = -r * sz;
        out.push({ x: lx, z: lz });
        placed++;
      }
    }
    return recenter(out);
  }

  // 'line' (一字长蛇阵) & 'loose' (偃月散兵阵)
  const cols = Math.max(3, Math.ceil(count / (count > 9 ? 2 : 1)));
  const rows = Math.ceil(count / cols);
  let placed = 0;
  for (let r = 0; r < rows; r++) {
    const inRow = Math.min(cols, count - placed);
    for (let c = 0; c < inRow; c++) {
      const stagger = formation === 'loose' && r % 2 === 1 ? sx * 0.45 : 0;
      const lx = (c - (inRow - 1) * 0.5) * sx + stagger;
      const lz = -r * sz;
      out.push({ x: lx, z: lz });
      placed++;
    }
  }
  return recenter(out);
}

function recenter(pts: Vec2XZ[]): Vec2XZ[] {
  if (pts.length === 0) return pts;
  let mx = 0;
  let mz = 0;
  for (const p of pts) {
    mx += p.x;
    mz += p.z;
  }
  mx /= pts.length;
  mz /= pts.length;
  for (const p of pts) {
    p.x -= mx;
    p.z -= mz;
  }
  return pts;
}

/** Transforms local formation offset into world XZ given anchor & facing yaw (0 = +Z) */
export function localToWorldXZ(
  anchorX: number,
  anchorZ: number,
  facing: number,
  local: Vec2XZ
): Vec2XZ {
  const s = Math.sin(facing);
  const c = Math.cos(facing);
  return {
    x: anchorX + local.x * c + local.z * s,
    z: anchorZ - local.x * s + local.z * c,
  };
}

/**
 * Returns true if an attacker positioned at (ax, az) hits a defender at (dx, dz, defFacing)
 * from the flank or rear (cosine of angle between defender forward and direction-to-attacker < 0.25).
 */
export function computeFlankFactor(
  attackerX: number,
  attackerZ: number,
  defenderX: number,
  defenderZ: number,
  defenderFacing: number
): { isFlank: boolean; isRear: boolean; dmgMult: number; moralePenalty: number } {
  const dx = attackerX - defenderX;
  const dz = attackerZ - defenderZ;
  const len = Math.hypot(dx, dz) || 1;
  const fx = Math.sin(defenderFacing);
  const fz = Math.cos(defenderFacing);
  const dot = (dx * fx + dz * fz) / len; // +1 = dead front, 0 = 90° flank, -1 = direct rear
  if (dot < -0.35) {
    return { isFlank: true, isRear: true, dmgMult: 1.55, moralePenalty: 9.0 };
  }
  if (dot < 0.28) {
    return { isFlank: true, isRear: false, dmgMult: 1.32, moralePenalty: 5.5 };
  }
  return { isFlank: false, isRear: false, dmgMult: 1.0, moralePenalty: 0 };
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * High-IQ Ancient Chinese Military Commander AI (敌军主帅兵法大脑).
 * Evaluates battlefield balance, troop counters, archer vulnerability, exposed flanks,
 * arrow fire pressure, wavering morale, and high ground every tactical tick.
 */
export function evaluateCommanderAI(
  allSquads: SquadSnapshot[],
  aiSide: Side,
  bossPos: Vec2XZ,
  prevPosture: CommanderPlan['posture'],
  elapsedSec: number,
  bounds: { halfW: number; minZ: number; maxZ: number } = { halfW: 34, minZ: -37, maxZ: 37 }
): CommanderPlan {
  const bW = bounds.halfW;
  const bMinZ = bounds.minZ;
  const bMaxZ = bounds.maxZ;
  const mine = allSquads.filter((s) => s.side === aiSide && s.alive > 0);
  const foes = allSquads.filter((s) => s.side !== aiSide && s.alive > 0 && !s.routing);
  const activeFoes = foes.length > 0 ? foes : allSquads.filter((s) => s.side !== aiSide && s.alive > 0);

  if (mine.length === 0 || activeFoes.length === 0) {
    return { posture: prevPosture, decisions: [], alertZh: null, alertEn: null };
  }

  const myTotal = mine.reduce((a, s) => a + s.alive, 0);
  const foeTotal = activeFoes.reduce((a, s) => a + s.alive, 0);
  const ratio = myTotal / Math.max(1, foeTotal);
  const avgMorale = mine.reduce((a, s) => a + s.morale, 0) / mine.length;

  // Center of mass of opposing force
  let foeCx = 0;
  let foeCz = 0;
  for (const f of activeFoes) {
    foeCx += f.x * f.alive;
    foeCz += f.z * f.alive;
  }
  foeCx /= Math.max(1, foeTotal);
  foeCz /= Math.max(1, foeTotal);

  const forwardSign = aiSide === 'foe' ? 1 : -1; // foe starts at -Z and advances toward +Z

  // Identify opposing high-value targets
  const foeArchers = activeFoes.filter((s) => s.type === 'archer');
  const foeVanguards = activeFoes.filter((s) => s.type === 'vanguard');
  const foeMelee = activeFoes.filter((s) => !TROOP_DEFS[s.type].isRanged);

  // Determine macro army posture
  let posture: CommanderPlan['posture'] = 'advance_line';
  if (avgMorale < 42 || ratio < 0.62) {
    posture = 'rally_defense';
  } else if (ratio > 1.28 || (elapsedSec > 55 && foeTotal < 24)) {
    posture = 'all_out_charge';
  } else if (foeArchers.length > 0 && mine.some((s) => s.type === 'vanguard') && elapsedSec > 8) {
    posture = 'double_envelop';
  } else if (elapsedSec < 6) {
    posture = 'advance_line';
  }

  // Decide which flank is weaker (fewer enemy melee guarding it)
  let leftWeight = 0;
  let rightWeight = 0;
  for (const f of foeMelee) {
    if (f.x < foeCx) leftWeight += f.alive;
    else rightWeight += f.alive;
  }
  const weakFlankSign = leftWeight <= rightWeight ? -1 : 1;

  const decisions: CommanderDecision[] = [];
  let flankerIndex = 0;
  let shieldAlert = false;
  let flankAlert = false;
  let braceAlert = false;

  for (const sq of mine) {
    if (sq.routing) continue;

    // 1. Tactical retreat & rally ONLY if squad morale is critically shaken AND took real losses (preserves healthy battle lines!)
    if (sq.morale < 26 && sq.alive / Math.max(1, sq.initial) <= 0.55 && myTotal > 18 && sq.engagedCount < 4) {
      decisions.push({
        squadId: sq.id,
        order: 'fallback',
        formation: 'shieldwall',
        targetX: clamp(bossPos.x + (sq.x >= bossPos.x ? 6 : -6), -bW, bW),
        targetZ: clamp(bossPos.z - forwardSign * 8, bMinZ, bMaxZ),
        facing: Math.atan2(foeCx - sq.x, foeCz - sq.z),
        focusEnemySquadId: null,
        reasonZh: '士气动摇，退回主将身边重整',
        reasonEn: 'Falling back to rally near commander',
      });
      continue;
    }

    // 2. ARCHERS / CROSSBOWMEN: seek elevation/backline, kite if melee closes within 13m, focus spears/vanguards!
    if (sq.type === 'archer') {
      let nearestMeleeDist = Infinity;
      let nearestMelee: SquadSnapshot | null = null;
      for (const fm of foeMelee) {
        const d = Math.hypot(fm.x - sq.x, fm.z - sq.z);
        if (d < nearestMeleeDist) {
          nearestMeleeDist = d;
          nearestMelee = fm;
        }
      }
      // Best ranged target by counter-multiplier (shoot spears/vanguards/unshielded first!)
      let bestTarget = activeFoes[0];
      let bestScore = -1e9;
      for (const f of activeFoes) {
        const d = Math.hypot(f.x - sq.x, f.z - sq.z);
        const cMult = troopCounterMult('archer', f.type);
        const formPenalty = f.formation === 'shieldwall' ? 0.52 : f.formation === 'loose' ? 0.72 : 1.0;
        const score = cMult * formPenalty * 100 - d * 0.9 + (f.alive > 6 ? 12 : 0);
        if (score > bestScore) {
          bestScore = score;
          bestTarget = f;
        }
      }

      if (nearestMelee && nearestMeleeDist < 13.5) {
        // Kite backward behind own infantry line!
        const awayX = sq.x - nearestMelee.x;
        const awayZ = sq.z - nearestMelee.z;
        const al = Math.hypot(awayX, awayZ) || 1;
        decisions.push({
          squadId: sq.id,
          order: 'fallback',
          formation: 'loose',
          targetX: clamp(sq.x + (awayX / al) * 14, -bW, bW),
          targetZ: clamp(sq.z + (awayZ / al) * 14, bMinZ, bMaxZ),
          facing: Math.atan2(bestTarget.x - sq.x, bestTarget.z - sq.z),
          focusEnemySquadId: bestTarget.id,
          reasonZh: '敌步逼近，后撤拉开射界',
          reasonEn: 'Skirmishing back from enemy melee',
        });
      } else {
        const holdZ = clamp(foeCz - forwardSign * 31, bMinZ, bMaxZ);
        // Lean toward high ground ridge if safe
        const rSpan = Math.max(22, bW * 0.65);
        const ridgeX = Math.abs(sq.x) > 10 ? Math.sign(sq.x) * rSpan : clamp(foeCx * 0.4, -rSpan, rSpan);
        decisions.push({
          squadId: sq.id,
          order: 'hold',
          formation: sq.underArrowFire > 0.2 ? 'loose' : 'line',
          targetX: ridgeX,
          targetZ: holdZ,
          facing: Math.atan2(bestTarget.x - ridgeX, bestTarget.z - holdZ),
          focusEnemySquadId: bestTarget.id,
          reasonZh: `集火压制${bestTarget.nameZh}`,
          reasonEn: `Volleying ${bestTarget.nameZh}`,
        });
      }
      continue;
    }

    // 3. SHIELD INFANTRY: raise 方圆铁壁阵 under arrow fire, pin enemy center so flankers can wrap!
    if (sq.type === 'shield') {
      const target = pickClosest(sq, foeMelee.length ? foeMelee : activeFoes);
      const underArrows = sq.underArrowFire > 0.25 || foeArchers.length > 0;
      const dist = Math.hypot(target.x - sq.x, target.z - sq.z);
      const useWall =
        posture === 'rally_defense' ||
        (underArrows && dist > 11 && posture !== 'all_out_charge');
      if (useWall && sq.formation !== 'shieldwall') shieldAlert = true;

      decisions.push({
        squadId: sq.id,
        order:
          posture === 'rally_defense'
            ? 'hold'
            : posture === 'all_out_charge'
              ? 'charge'
              : dist < 11
                ? 'charge'
                : 'advance',
        formation: useWall ? 'shieldwall' : posture === 'all_out_charge' ? 'wedge' : 'line',
        targetX: posture === 'rally_defense' ? clamp(bossPos.x, -bW * 0.8, bW * 0.8) : clamp(target.x * 0.82, -bW * 0.88, bW * 0.88),
        targetZ:
          posture === 'rally_defense'
            ? clamp(bossPos.z + forwardSign * 7, bMinZ, bMaxZ)
            : clamp(target.z - forwardSign * 2, bMinZ, bMaxZ),
        facing: Math.atan2(target.x - sq.x, target.z - sq.z),
        focusEnemySquadId: target.id,
        reasonZh: useWall ? '举盾结方圆阵顶箭推进' : '正面牵制敌军中线',
        reasonEn: useWall ? 'Advancing in shieldwall vs arrows' : 'Pinning enemy center line',
      });
      continue;
    }

    // 4. SPEAR / HALBERD: intercept enemy vanguards & protect own flanks/archers!
    if (sq.type === 'spear') {
      // Find closest threat to our own backline archers or closest enemy vanguard
      const myArchers = mine.filter((m) => m.type === 'archer');
      let intercept: SquadSnapshot | null = null;
      if (myArchers.length > 0) {
        const a = myArchers[0];
        for (const f of foeMelee) {
          if (Math.hypot(f.x - a.x, f.z - a.z) < 22) {
            intercept = f;
            break;
          }
        }
      }
      if (!intercept && foeVanguards.length > 0) {
        intercept = pickClosest(sq, foeVanguards);
        if (Math.hypot(intercept.x - sq.x, intercept.z - sq.z) < 18) braceAlert = true;
      }
      const target = intercept ?? pickClosest(sq, activeFoes);
      const dist = Math.hypot(target.x - sq.x, target.z - sq.z);
      const brace = target.type === 'vanguard' && dist < 14 && dist > 4.5 && posture !== 'all_out_charge';

      decisions.push({
        squadId: sq.id,
        order: brace ? 'hold' : posture === 'all_out_charge' || dist < 9 ? 'charge' : 'advance',
        formation: brace ? 'shieldwall' : posture === 'double_envelop' ? 'crane' : 'line',
        targetX: brace ? sq.x : clamp(target.x, -bW, bW),
        targetZ: brace ? sq.z : clamp(target.z, bMinZ, bMaxZ),
        facing: Math.atan2(target.x - sq.x, target.z - sq.z),
        focusEnemySquadId: target.id,
        reasonZh: brace ? '拒马架戟反制重甲突击' : '翼侧穿插护阵',
        reasonEn: brace ? 'Bracing halberds vs vanguard' : 'Protecting flanks',
      });
      continue;
    }

    // 5. HEAVY VANGUARD / SHOCK TROOPS: flank wide around the weak wing to crush archers or rear-charge shields!
    const flankSide = flankerIndex % 2 === 0 ? weakFlankSign : -weakFlankSign;
    flankerIndex++;
    const prey = foeArchers.length > 0 ? pickClosest(sq, foeArchers) : pickClosest(sq, activeFoes);
    const notPastCenter = (sq.z - foeCz) * forwardSign < -4;

    if (posture === 'double_envelop' && notPastCenter && Math.abs(sq.x) < bW * 0.65) {
      // Wide flanking waypoint scaled cleanly to valley width!
      const wpX = clamp(flankSide * Math.max(29, bW * 0.78), -bW, bW);
      const wpZ = clamp(foeCz - forwardSign * 2, bMinZ, bMaxZ);
      flankAlert = true;
      decisions.push({
        squadId: sq.id,
        order: 'advance',
        formation: 'wedge',
        targetX: wpX,
        targetZ: wpZ,
        facing: Math.atan2(prey.x - wpX, prey.z - wpZ),
        focusEnemySquadId: prey.id,
        reasonZh: `绕行${flankSide < 0 ? '西' : '东'}翼突袭敌军后阵`,
        reasonEn: `Flanking ${flankSide < 0 ? 'west' : 'east'} toward rear line`,
      });
    } else {
      decisions.push({
        squadId: sq.id,
        order: 'charge',
        formation: 'wedge',
        targetX: clamp(prey.x, -bW, bW),
        targetZ: clamp(prey.z, bMinZ, bMaxZ),
        facing: Math.atan2(prey.x - sq.x, prey.z - sq.z),
        focusEnemySquadId: prey.id,
        reasonZh: `锋矢阵猛凿${prey.nameZh}`,
        reasonEn: `Wedge charging ${prey.nameZh}`,
      });
    }
  }

  let alertZh: string | null = null;
  let alertEn: string | null = null;
  if (posture !== prevPosture) {
    if (posture === 'double_envelop') {
      alertZh = `敌军动向：重甲锐士正绕行${weakFlankSign < 0 ? '左' : '右'}翼包抄我军后阵！`;
      alertEn = `ENEMY TACTIC: Heavy flankers enveloping the ${weakFlankSign < 0 ? 'left' : 'right'} wing!`;
    } else if (posture === 'all_out_charge') {
      alertZh = '敌军动向：号角齐鸣，敌阵全军压上猛攻！';
      alertEn = 'ENEMY TACTIC: War horns sound — full enemy counter-charge!';
    } else if (posture === 'rally_defense') {
      alertZh = '敌军动向：敌阵兵力吃紧，正向中军主将收缩固守！';
      alertEn = 'ENEMY TACTIC: Enemy pulling back to rally around their general!';
    }
  } else if (flankAlert && elapsedSec > 10 && elapsedSec < 14) {
    alertZh = '军师急报：敌军精锐结锋矢阵侧翼迂回，速调长戟拦截！';
    alertEn = 'SCOUT ALERT: Enemy wedge maneuvering to flank — intercept with halberds!';
  } else if (shieldAlert && elapsedSec < 12) {
    alertZh = '敌军动向：前锋举盾结方圆铁壁阵抵御我方箭雨！';
    alertEn = 'ENEMY TACTIC: Enemy frontline raised shieldwall against arrow fire!';
  } else if (braceAlert && elapsedSec > 14 && elapsedSec < 18) {
    alertZh = '敌军动向：敌长戟营架枪拒马，慎用正面硬冲！';
    alertEn = 'ENEMY TACTIC: Enemy halberds bracing — flank them instead!';
  }

  return { posture, decisions, alertZh, alertEn };
}

function pickClosest(from: SquadSnapshot, list: SquadSnapshot[]): SquadSnapshot {
  let best = list[0];
  let bestD = Infinity;
  for (const s of list) {
    const d = Math.hypot(s.x - from.x, s.z - from.z);
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return best;
}
