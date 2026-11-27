/**
 * Behaviour tests for server/scoring.js.
 *
 * These assert the product contract, not implementation details:
 *   - a high-tier win with zero kills must LOSE points
 *   - a high-tier loss with a big frag count must lose less than a passive loss
 *   - each tier has a different curve
 *   - placement follows performance, not win count
 *
 * Run: node scripts/test-scoring.mjs
 * No database, no server, no network.
 */
import { matchDelta, placementRating, PLACEMENT_COUNT, PLACEMENT_REF, SCORING } from '../server/scoring.js';
import { tierSummary } from '../server/ranks.js';

let pass = 0;
let fail = 0;

function check(label, condition, detail) {
  if (condition) {
    pass++;
    console.log(`  PASS  ${label}${detail ? `  — ${detail}` : ''}`);
  } else {
    fail++;
    console.log(`  FAIL  ${label}${detail ? `  — ${detail}` : ''}`);
  }
}

function show(label, input) {
  const r = matchDelta(input);
  const t = tierSummary(r.before);
  console.log(
    `  ${label.padEnd(30)} ${String(r.before).padStart(4)} (${t.name.padEnd(8)})  ` +
      `${input.won ? '胜' : '负'} ${String(input.kills).padStart(2)}杀 ${String(input.score).padStart(4)}分  ` +
      `→ ${r.delta >= 0 ? '+' : ''}${r.delta}  = ${r.after}`
  );
  return r;
}

console.log('\n=== 1. 高段位躺赢必须扣分 ===');
const legendCarry = show('Legend 大胜', { rating: 1850, won: true, kills: 65, score: 4355 });
const legendZero = show('Legend 赢但零杀', { rating: 1850, won: true, kills: 0, score: 0 });
const legendLow = show('Legend 赢但低输出', { rating: 1850, won: true, kills: 12, score: 700 });
check('Legend 零杀赢 → 扣分', legendZero.delta < 0, `delta=${legendZero.delta}`);
check('Legend 低输出赢 → 扣分', legendLow.delta < 0, `delta=${legendLow.delta}`);
check('Legend 高输出赢 → 加分', legendCarry.delta > 0, `delta=${legendCarry.delta}`);

console.log('\n=== 2. 低段位保护：同样零杀，不该被劝退 ===');
const bronzeZero = show('Bronze 赢但零杀', { rating: 900, won: true, kills: 0, score: 0 });
const goldZero = show('Gold 赢但零杀', { rating: 1200, won: true, kills: 0, score: 0 });
const masterZero = show('Master 赢但零杀', { rating: 1700, won: true, kills: 0, score: 0 });
check('Bronze 零杀赢 → 仍加分', bronzeZero.delta > 0, `delta=${bronzeZero.delta}`);
check('零杀赢的惩罚随段位递增', bronzeZero.delta > goldZero.delta && goldZero.delta > masterZero.delta && masterZero.delta > legendZero.delta,
  `${bronzeZero.delta} > ${goldZero.delta} > ${masterZero.delta} > ${legendZero.delta}`);

console.log('\n=== 3. 虽败犹荣：高击杀输球少扣 ===');
const legendLossFrag = show('Legend 输但65杀', { rating: 1850, won: false, kills: 65, score: 4355 });
const legendLossZero = show('Legend 输且零杀', { rating: 1850, won: false, kills: 0, score: 0 });
check('高击杀输 < 零杀输 的扣分', legendLossFrag.delta > legendLossZero.delta,
  `${legendLossFrag.delta} vs ${legendLossZero.delta}`);

console.log('\n=== 4. 每个分段曲线不同（同样 30 杀赢局）===');
const curve = [900, 1050, 1200, 1350, 1500, 1700, 1850].map((rating) => {
  const r = matchDelta({ rating, won: true, kills: 30, score: 1800 });
  console.log(`  ${String(rating).padStart(4)} ${tierSummary(rating).name.padEnd(9)} → ${r.delta >= 0 ? '+' : ''}${r.delta}`);
  return r.delta;
});
check('加分随段位单调递减', curve.every((v, i) => i === 0 || v <= curve[i - 1]), curve.join(' > '));
check('七个分段参数互不相同', new Set(Object.values(SCORING).map((c) => `${c.winBase}/${c.killTarget}/${c.killWeight}`)).size === 7);

console.log('\n=== 5. 定级赛：看表现，不看胜场 ===');
const allLossStrong = Array.from({ length: PLACEMENT_COUNT }, () => ({ won: false, kills: 40, score: 2400 }));
const allWinZero = Array.from({ length: PLACEMENT_COUNT }, () => ({ won: true, kills: 0, score: 0 }));
const allWinStrong = Array.from({ length: PLACEMENT_COUNT }, () => ({ won: true, kills: 65, score: 4000 }));
const mixed = [
  { won: true, kills: 30, score: 1800 },
  { won: false, kills: 35, score: 2100 },
  { won: true, kills: 20, score: 1200 },
  { won: false, kills: 44, score: 2600 },
  { won: true, kills: 28, score: 1700 }
];
for (const [label, set] of [['5局全输·场均40杀', allLossStrong], ['5局全胜·全程零杀', allWinZero], ['5局全胜·场均65杀', allWinStrong], ['3胜2负·中等输出', mixed]]) {
  const p = placementRating(set);
  console.log(`  ${label.padEnd(22)} index=${String(p.avgIndex).padEnd(6)} → ${p.rating} (${tierSummary(p.rating).name})`);
}
const pLoss = placementRating(allLossStrong);
const pZero = placementRating(allWinZero);
const pStrong = placementRating(allWinStrong);
check('全输但数据好（40杀/1800分×5）→ 至少 Silver', pLoss.rating >= 1000, `rating=${pLoss.rating}`);
check('全赢但零杀 → 定到 1000 以下', pZero.rating < 1000, `rating=${pZero.rating}`);
check('全赢且数据强 → 定到近顶格', pStrong.rating >= 1400, `rating=${pStrong.rating}`);
check('全输强数据 > 全赢零数据', pLoss.rating > pZero.rating, `${pLoss.rating} > ${pZero.rating}`);
check('定级硬上限 1500，不得空降 Master/Legend', pStrong.rating <= 1500, `rating=${pStrong.rating}`);
check('全输即便数据好也不得进 Master', pLoss.rating < 1600, `rating=${pLoss.rating}`);
check('定级下限不低于 850', placementRating([{ won: false, kills: 0, score: 0 }]).rating >= 850);

console.log('\n=== 5b. 同数据下胜负必须可感知（0.30 权重回归）===');
const sameNumbers = (won, kills = 40, score = 2400) =>
  placementRating(Array.from({ length: PLACEMENT_COUNT }, () => ({ won, kills, score }))).rating;
const gap = sameNumbers(true) - sameNumbers(false);
check('同数据 5胜 比 0胜 至少高 80 分', gap >= 80, `差 ${gap} 分`);
check('同样数据的 0–5 不得定到 Diamond 以上', tierSummary(sameNumbers(false)).key !== 'diamond' && tierSummary(sameNumbers(false)).key !== 'master' && tierSummary(sameNumbers(false)).key !== 'legend', `0–5 → ${sameNumbers(false)} (${tierSummary(sameNumbers(false)).name})`);
check('爆杀全败（65杀/4000分）也不得空降 Diamond', placementRating(Array.from({ length: PLACEMENT_COUNT }, () => ({ won: false, kills: 65, score: 4000 }))).rating < 1450, `rating=${placementRating(Array.from({ length: PLACEMENT_COUNT }, () => ({ won: false, kills: 65, score: 4000 }))).rating}`);
check('胜负权重确实落在 0.30', Math.abs(PLACEMENT_REF.weights.win - 0.3) < 1e-9, `win=${PLACEMENT_REF.weights.win}`);
check('权重合计为 1', Math.abs(PLACEMENT_REF.weights.kills + PLACEMENT_REF.weights.score + PLACEMENT_REF.weights.win - 1) < 1e-9);

console.log('\n=== 6. 真实数据回放（本机注册表今日 10 场）===');
const real = [
  { won: true, kills: 26, score: 1370 },
  { won: true, kills: 52, score: 3460 },
  { won: true, kills: 55, score: 3950 },
  { won: false, kills: 36, score: 2159 },
  { won: true, kills: 40, score: 2424 },
  { won: true, kills: 47, score: 2540 },
  { won: false, kills: 24, score: 1450 },
  { won: true, kills: 65, score: 4355 },
  { won: true, kills: 16, score: 910 },
  { won: true, kills: 38, score: 2190 }
];
const placed = placementRating(real.slice(0, PLACEMENT_COUNT));
console.log(`  定级（前5场）→ ${placed.rating} (${tierSummary(placed.rating).name})  index=${placed.avgIndex}`);
let rating = placed.rating;
real.slice(PLACEMENT_COUNT).forEach((m, i) => {
  const r = matchDelta({ rating, ...m });
  console.log(
    `  第${i + 6}场 ${m.won ? '胜' : '负'} ${String(m.kills).padStart(2)}杀 ${String(m.score).padStart(4)}分  ` +
      `${r.before} → ${r.after}  (${r.delta >= 0 ? '+' : ''}${r.delta}, ${tierSummary(r.before).name})`
  );
  rating = r.after;
});
check('真实回放后分数仍在合理区间', rating >= 100 && rating <= 2500, `final=${rating}`);
check('真实数据定级不得空降 Master', placed.rating < 1600, `placed=${placed.rating}`);

console.log(`\n──────── ${pass} passed, ${fail} failed ────────\n`);
process.exit(fail === 0 ? 0 : 1);