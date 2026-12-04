// Crafting, cooking, and base-building knowledge.
// Every recipe is physical: materials you carried, tools you hold, time you spend.
export const RECIPES = [
  // survival basics
  { id: 'bandage', out: { id: 'bandage', n: 2 }, in: { cloth: 2 }, time: 6, skill: 'survival', level: 1, station: null, desc: '把布料撕成长条。做两条备用。' },
  { id: 'clean_water', out: { id: 'clean_water', n: 1 }, in: { dirty_water: 1, wood: 1 }, time: 10, skill: 'cooking', level: 1, station: 'campfire', desc: '烧开、冷却、再烧开。麻烦，但不会让你死在腹泻上。' },
  { id: 'jerky', out: { id: 'jerky', n: 2 }, in: { canned_food: 1, cloth: 1 }, time: 14, skill: 'cooking', level: 2, station: 'campfire', desc: '用盐和烟熏。理论上不会坏。' },
  { id: 'improved_bandage', out: { id: 'bandage', n: 3 }, in: { cloth: 3, alcohol: 1 }, time: 9, skill: 'medicine', level: 1, station: null, desc: '酒精消毒过的布条，感染几率低一半。' },
  { id: 'painkillers', out: { id: 'painkillers', n: 2 }, in: { alcohol: 1, cloth: 1 }, time: 20, skill: 'medicine', level: 2, station: 'workbench', desc: '从柳树皮里煮出来的替代品。苦得像恨。' },
  // ammo & weapons
  { id: 'pistol_ammo', out: { id: 'pistol_ammo', n: 6 }, in: { scrap: 2, electronics: 1 }, time: 18, skill: 'gunsmith', level: 1, station: 'workbench', desc: '掏挖、压药、装弹。手一抖就废一颗。' },
  { id: 'shotgun_shells', out: { id: 'shotgun_shells', n: 4 }, in: { scrap: 2, cloth: 1 }, time: 16, skill: 'gunsmith', level: 2, station: 'workbench', desc: '铁砂加黑火药。打不远，但足够近。' },
  { id: 'rifle_ammo', out: { id: 'rifle_ammo', n: 5 }, in: { scrap: 3, electronics: 1 }, time: 22, skill: 'gunsmith', level: 3, station: 'workbench', desc: '重新装填的子弹有时会卡壳。祈祷你遇到的不是那种时候。' },
  { id: 'bat', out: { id: 'bat', n: 1 }, in: { wood: 3, nails: 6 }, time: 15, skill: 'survival', level: 1, station: 'workbench', desc: '钉在棒球棍上的每一颗钉子都是一种态度。' },
  { id: 'machete', out: { id: 'machete', n: 1 }, in: { scrap: 4, cloth: 1 }, time: 24, skill: 'survival', level: 2, station: 'workbench', desc: '磨一片钢板，绑一圈布。' },
  { id: 'crowbar', out: { id: 'crowbar', n: 1 }, in: { scrap: 5 }, time: 20, skill: 'survival', level: 2, station: 'workbench', desc: '任何一根够直的废铁都能变成撬棍。' },
  { id: 'knife', out: { id: 'knife', n: 1 }, in: { scrap: 2, cloth: 1 }, time: 12, skill: 'survival', level: 1, station: 'workbench', desc: '在磨刀石上磨到你听见它唱歌。' },
  { id: 'molotov', out: { id: 'fuel', n: 1 }, in: { fuel: 1, cloth: 1 }, time: 5, skill: 'survival', level: 2, station: null, desc: '燃烧瓶的半成品。扔出去，世界就安静了。' },
  // tools
  { id: 'lockpick', out: { id: 'lockpick', n: 2 }, in: { scrap: 1, cloth: 1 }, time: 12, skill: 'scavenging', level: 2, station: 'workbench', desc: '两根弯铁丝。开门比开罐头更需要手艺。' },
  { id: 'flashlight', out: { id: 'flashlight', n: 1 }, in: { electronics: 2, battery: 1, scrap: 1 }, time: 25, skill: 'scavenging', level: 3, station: 'workbench', desc: '玻璃碎了的灯罩，用胶带缠住。黑暗里能看见三米远。' },
  { id: 'radio', out: { id: 'battery_radio', n: 1 }, in: { electronics: 4, battery: 2, scrap: 2 }, time: 40, skill: 'scavenging', level: 4, station: 'workbench', desc: '中继站老人要的那种。他说拼起来能听见人声。' },
  // medical
  { id: 'medkit', out: { id: 'medkit', n: 1 }, in: { cloth: 3, alcohol: 1, bandage: 2 }, time: 30, skill: 'medicine', level: 3, station: 'workbench', desc: '缝合线、碘伏、剪刀。关键时刻能救命，也可能救错人。' },
  { id: 'antibiotics', out: { id: 'antibiotics', n: 1 }, in: { alcohol: 2, bandage: 1, electronics: 1 }, time: 35, skill: 'medicine', level: 4, station: 'workbench', desc: '半吊子的提炼。但总好过等死。' },
  // community projects (built at base, stored as materials then constructed)
  { id: 'wall_wood', out: null, build: 'wall_wood', in: { wood: 6, nails: 4 }, time: 20, skill: 'building', level: 1, station: null, desc: '一圈削尖的木桩。挡不住尸群，但能挡住一只。' },
  { id: 'wall_reinforced', out: null, build: 'wall_reinforced', in: { wood: 4, scrap: 6, nails: 6 }, time: 35, skill: 'building', level: 2, station: 'workbench', desc: '铁皮钉在木板上。声音会引来更多的，但这一次它挡得住。' },
  { id: 'watchtower', out: null, build: 'watchtower', in: { wood: 14, scrap: 8, nails: 10 }, time: 60, skill: 'building', level: 2, station: 'workbench', desc: '夜里有人轮班，社区就多活一夜。' },
  { id: 'farm_plot', out: null, build: 'farm_plot', in: { wood: 4, cloth: 2 }, time: 40, skill: 'building', level: 1, station: null, desc: '翻地、下种、等雨。饥饿会教你耐心。' },
  { id: 'water_collector', out: null, build: 'water_collector', in: { scrap: 4, cloth: 2 }, time: 30, skill: 'building', level: 1, station: null, desc: '帆布、铁皮和重力。每天能接一小罐雨水。' },
  { id: 'campfire', out: null, build: 'campfire', in: { wood: 4, scrap: 2 }, time: 15, skill: 'building', level: 1, station: null, desc: '火。有火的地方才算家。' },
  { id: 'storage', out: null, build: 'storage', in: { wood: 5, nails: 3 }, time: 18, skill: 'building', level: 1, station: null, desc: '囤货的地方。人多了，东西就会不见，除非有把锁。' },
];

export const SKILL_NAMES = {
  survival: { name: '生存', en: 'Survival', desc: '拾荒、开锁、用刀。' },
  medicine: { name: '医术', en: 'Medicine', desc: '包扎、感染、手术。' },
  cooking: { name: '烹饪', en: 'Cooking', desc: '做饭、净水、腌制。' },
  gunsmith: { name: '枪械', en: 'Gunsmith', desc: '装弹、维护、修理枪械。' },
  building: { name: '建造', en: 'Building', desc: '修墙、搭棚、加固。' },
  scavenging: { name: '拾荒', en: 'Scavenging', desc: '翻箱倒柜、拆电子件。' },
  combat: { name: '战斗', en: 'Combat', desc: '近战、射击、活下来的直觉。' },
};

export const PROFESSIONS = {
  none: { name: '幸存者', en: 'Survivor', desc: '什么都干过一点。', bonus: {} },
  mechanic: { name: '机械师', en: 'Mechanic', desc: '车、油、和一切会响的东西。', bonus: { building: 2, gunsmith: 1 }, start: { scrap: 6, fuel: 2 } },
  nurse: { name: '护士', en: 'Nurse', desc: '绷带、退烧、和不该看的伤口。', bonus: { medicine: 3 }, start: { bandage: 4, painkillers: 2 } },
  cook: { name: '厨子', en: 'Cook', desc: '能把腐烂的东西做得能吃。', bonus: { cooking: 2, survival: 1 }, start: { canned_food: 3, clean_water: 2 } },
  hunter: { name: '猎人', en: 'Hunter', desc: '安静，准，知道血的味道。', bonus: { combat: 2, survival: 2 }, start: { rifle: 1, rifle_ammo: 10 } },
  scout: { name: '侦察兵', en: 'Scout', desc: '跑得快，眼睛毒。', bonus: { scavenging: 2 }, start: { map_hwy: 1, flashloser: 0, lockpick: 2 } },
  guard: { name: '退伍军人', en: 'Veteran', desc: '站过岗，也失去过。', bonus: { combat: 2, building: 1 }, start: { pistol: 1, pistol_ammo: 12 } },
};

// Base building catalog (visual spec + collider + gameplay hook)
export const BUILDABLES = {
  wall_wood: { name: '木桩墙', hp: 260, w: 3.2, h: 2.2, d: 0.4, cost: { scrap: 0 }, mats: 0 },
  wall_reinforced: { name: '加固墙', hp: 700, w: 3.2, h: 2.4, d: 0.5 },
  watchtower: { name: '瞭望塔', hp: 500, w: 3, h: 6.2, d: 3 },
  farm_plot: { name: '菜地', hp: 100, w: 3, h: 0.3, d: 2 },
  water_collector: { name: '集雨器', hp: 120, w: 2, h: 2, d: 1.2 },
  campfire: { name: '营火', hp: 150, w: 1.6, h: 1, d: 1.6 },
  storage: { name: '储物箱', hp: 200, w: 1.4, h: 1.1, d: 0.8 },
  gate: { name: '大门', hp: 900, w: 5, h: 3, d: 0.5 },
};

export const BUILD_ORDER = ['wall_wood', 'wall_reinforced', 'watchtower', 'farm_plot', 'water_collector', 'campfire', 'storage'];
