/**
 * Campaign shell smoke test in a real DOM (jsdom).
 * Drives the interface the way a player does: open the board, click the
 * command bar, open a settlement, build, open an encounter and press FIGHT.
 *   node --experimental-strip-types scripts/test-campaign-ui.mjs
 */
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body><canvas id="c"></canvas></body></html>', {
  pretendToBeVisual: true,
});
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.HTMLElement = dom.window.HTMLElement;


import { MockContext } from './canvas-mock.mjs';

// jsdom ships no canvas backend; the terrain build only needs the 2D API to
// exist, never to produce pixels.
const ctx = new MockContext();
dom.window.HTMLCanvasElement.prototype.getContext = () => ctx;

const { WorldMap } = await import('../src/campaign/worldMap.ts');
const { CampaignUI } = await import('../src/campaign/campaignUI.ts');

const canvas = document.getElementById('c');
canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1280, height: 720 });
const map = new WorldMap(canvas, true);
const calls = { battle: 0, assault: 0 };
const ui = new CampaignUI(map, {
  onBattle: () => {
    calls.battle++;
  },
  onRetreat: () => {},
  onOpenBattlefield: () => {},
});

const fail = (m) => {
  console.log('FAIL: ' + m);
  process.exit(1);
};

ui.setActive(true);
const root = document.querySelector('.camp-ui');
if (!root || root.classList.contains('hidden')) fail('campaign shell did not open');

// --- command bar ---
ui.tick(1 / 60);
const stats = [...document.querySelectorAll('.camp-stat-val')].map((n) => n.textContent);
if (stats.length !== 4) fail(`expected 4 resource chips, got ${stats.length}`);
if (stats[0] !== String(map.gold)) fail(`gold chip shows ${stats[0]}, map says ${map.gold}`);
if (!document.querySelector('.camp-brand-zh')?.textContent) fail('kingdom name missing');
if (!document.querySelector('.camp-date')) fail('date missing');

// --- speed buttons keep working after a refresh ---
const speedBtn = [...document.querySelectorAll('.camp-speed-btn')].find((b) => b.dataset.v === '4');
ui.tick(1 / 60);
speedBtn.click();
if (map.timeScale !== 4) fail('speed button did not change the clock');
if (!speedBtn.classList.contains('on')) fail('speed button did not light up');

// --- diplomacy strip ---
const diplo = document.querySelectorAll('.camp-diplo-row');
if (diplo.length !== 2) fail(`expected 2 rival factions, got ${diplo.length}`);
diplo[0].click();
if (!document.querySelector('.camp-modal') || document.querySelector('.camp-modal').classList.contains('hidden')) {
  fail('diplomacy sheet did not open');
}
if (!map.paused) fail('opening a sheet should pause the board');
ui.closeSheet();
if (map.paused) fail('closing a sheet should unpause the board');

// --- settlement card + build ---
const mine = map.settlements.find((s) => s.owner === 0);
map.gold = 3000;
ui.openSettlement(map.settlementView(mine.id));
const buildBtns = [...document.querySelectorAll('.camp-build .camp-btn')];
if (buildBtns.length !== 3) fail('settlement sheet should offer three buildings');
const taxBefore = map.settlementView(mine.id).income;
buildBtns[1].click(); // market
if (map.settlementView(mine.id).income <= taxBefore) fail('market button did not raise taxes');
if (!document.querySelector('.camp-build')) fail('sheet did not refresh after building');

// --- hostile settlement offers an assault ---
const enemySt = map.settlements.find((s) => s.owner !== 0);
let assaulted = null;
map.onAssault = (st) => {
  assaulted = st.id;
};
ui.openSettlement(map.settlementView(enemySt.id));
const assaultBtn = [...document.querySelectorAll('.camp-sheet-acts .camp-btn')].find((b) =>
  /强攻|STORM THE WALLS/i.test(b.textContent)
);
if (!assaultBtn) fail('hostile settlement has no assault option');
assaultBtn.click();
if (assaulted !== enemySt.id) fail('assault did not reach the board');

// --- encounter sheet: banners, odds, FIGHT ---
ui.closeSheet();
const foe = map.armies.find((a) => a.alive && !a.isPlayer);
let fought = 0;
ui.showEncounter(
  map.armyView(foe.id),
  () => {
    fought++;
  },
  () => {},
  () => {}
);
const nums = [...document.querySelectorAll('.camp-versus-num')].map((n) => n.textContent);
if (nums.length !== 2) fail('encounter sheet needs both headcounts');
const oddsText = document.querySelector('.camp-versus-odds')?.textContent ?? '';
if (!/优势|ADVANTAGE/i.test(oddsText)) fail('odds line missing');
const fightBtn = [...document.querySelectorAll('.camp-sheet-acts .camp-btn')].find((b) =>
  /开战|FIGHT/i.test(b.textContent)
);
if (!fightBtn) fail('no FIGHT button');
fightBtn.click();
if (fought !== 1) fail('FIGHT did not call back');

// --- closing the board ---
ui.setActive(false);
if (!document.querySelector('.camp-ui').classList.contains('hidden')) fail('board did not close');

console.log(`ui: 4 chips · 2 factions · settlement/build/assault/encounter sheets all live`);
console.log('PASS: campaign shell drives the kingdom layer end to end');
