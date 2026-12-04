// Item registry. Rarity gates how often junk appears vs. real supplies.
// "真实" rule: nothing gives you +10% damage from thin air; numbers stay small and physical.
export const ITEMS = {
  // ----- food & water -----
  canned_food: { name: '罐头', en: 'Canned Food', type: 'food', stack: 8, value: 12, weight: 0.4, rarity: 'common',
    use: { hunger: 38, health: 2 }, desc: '标签早被泡烂了，好在铁皮还没鼓。闻起来像番茄和铁锈。' },
  beans: { name: '干豆', en: 'Dried Beans', type: 'food', stack: 12, value: 8, weight: 0.3, rarity: 'common',
    use: { hunger: 22 }, desc: '生的。得煮，或者硬嚼。' },
  jerky: { name: '肉干', en: 'Jerky', type: 'food', stack: 10, value: 18, weight: 0.2, rarity: 'uncommon',
    use: { hunger: 45, thirst: 6 }, desc: '没人问是什么肉。最好别问。' },
  dog_food: { name: '狗粮罐头', en: 'Dog Food', type: 'food', stack: 6, value: 5, weight: 0.5, rarity: 'common',
    use: { hunger: 30, morale: -4 }, desc: '保质期到 2029 年。也许这就是它还在这里的原因。' },
  water_bottle: { name: '瓶装水', en: 'Water Bottle', type: 'drink', stack: 6, value: 14, weight: 0.9, rarity: 'common',
    use: { thirst: 55 }, desc: '塑料瓶上印着一家早已停产的水厂。' },
  dirty_water: { name: '浑水', en: 'Dirty Water', type: 'drink', stack: 6, value: 2, weight: 0.9, rarity: 'common',
    use: { thirst: 45, health: -9 }, desc: '河水的味道。喝完最好有抗生素。' },
  clean_water: { name: '净水', en: 'Purified Water', type: 'drink', stack: 6, value: 20, weight: 0.9, rarity: 'uncommon',
    use: { thirst: 60 }, desc: '烧开过、滤过。这年头，干净的水比子弹金贵。' },
  coffee: { name: '速溶咖啡', en: 'Instant Coffee', type: 'food', stack: 10, value: 16, weight: 0.15, rarity: 'uncommon',
    use: { energy: 35, thirst: 5 }, desc: '粉末结块了，但泡开还是那个味。' },
  // ----- medicine -----
  bandage: { name: '绷带', en: 'Bandage', type: 'med', stack: 10, value: 9, weight: 0.1, rarity: 'common',
    use: { health: 18 }, stopsBleed: true, time: 2.5, desc: '干净的那一种。用完还能洗、煮、再用。' },
  painkillers: { name: '止痛药', en: 'Painkillers', type: 'med', stack: 10, value: 12, weight: 0.05, rarity: 'common',
    use: { health: 8, pain: -60, energy: 10 }, time: 1.5, desc: '瓶底剩三颗。止痛，但也让人反应变慢。' },
  antibiotics: { name: '抗生素', en: 'Antibiotics', type: 'med', stack: 6, value: 55, weight: 0.08, rarity: 'rare',
    use: { health: 15 }, curesInfection: true, time: 2, desc: '过了期，但比发烧到抽筋强。' },
  medkit: { name: '急救包', en: 'Med Kit', type: 'med', stack: 3, value: 95, weight: 2.2, rarity: 'rare',
    use: { health: 55 }, stopsBleed: true, time: 5, desc: '缝合线、碘伏、纱布。医院的味道。' },
  alcohol: { name: '医用酒精', en: 'Alcohol', type: 'med', stack: 4, value: 22, weight: 0.4, rarity: 'uncommon',
    use: { health: 6 }, curesInfection: true, time: 2, desc: '倒伤口上会疼得你眼前发白。但有用。' },
  // ----- ammo -----
  pistol_ammo: { name: '.45 手枪弹', en: '.45 Rounds', type: 'ammo', stack: 120, value: 2.2, weight: 0.02, rarity: 'uncommon', ammoFor: 'pistol',
    desc: '铜壳氧化发绿了，枪膛里还能点着。' },
  rifle_ammo: { name: '7.62 步枪弹', en: '7.62 Rounds', type: 'ammo', stack: 90, value: 3.4, weight: 0.03, rarity: 'uncommon', ammoFor: 'rifle',
    desc: '军绿色的铁盒里，子弹一颗颗插在桥夹上。' },
  shotgun_shells: { name: '12 号霰弹', en: '12ga Shells', type: 'ammo', stack: 40, value: 4.5, weight: 0.05, rarity: 'uncommon', ammoFor: 'shotgun',
    desc: '近身，一枪换一个。声音会把周围的东西都引过来。' },
  // ----- materials -----
  scrap: { name: '废金属', en: 'Scrap Metal', type: 'mat', stack: 40, value: 4, weight: 0.6, rarity: 'common',
    desc: '锈铁皮、弯钉子、几段钢筋。修墙的命根子。' },
  wood: { name: '木料', en: 'Wood', type: 'mat', stack: 40, value: 2, weight: 0.8, rarity: 'common',
    desc: '拆一条栅栏，能得三根能用的。' },
  cloth: { name: '布料', en: 'Cloth', type: 'mat', stack: 40, value: 3, weight: 0.3, rarity: 'common',
    desc: '窗帘、床单、旧衣服。能做成绷带，也能做成绷带以外的东西。' },
  fuel: { name: '燃料', en: 'Fuel', type: 'mat', stack: 12, value: 30, weight: 1.2, rarity: 'uncommon',
    desc: '发电机、汽车、燃烧瓶。一切现代文明的遗言。' },
  electronics: { name: '电子元件', en: 'Electronics', type: 'mat', stack: 20, value: 18, weight: 0.2, rarity: 'uncommon',
    desc: '收音机的心脏、炸药的引线、台灯的灯丝。' },
  battery: { name: '电池', en: 'Battery', type: 'mat', stack: 12, value: 9, weight: 0.2, rarity: 'common',
    desc: '手电筒越用越暗，天色也是。' },
  concreate: { name: '水泥', en: 'Cement', type: 'mat', stack: 20, value: 6, weight: 1.6, rarity: 'common',
    desc: '结了块，砸开还能用一半。' },
  nails: { name: '钉子', en: 'Nails', type: 'mat', stack: 60, value: 1, weight: 0.1, rarity: 'common',
    desc: '钉进木板，也钉进过别的东西。' },
  // ----- valuables / barter -----
  cigarettes: { name: '香烟', en: 'Cigarettes', type: 'barter', stack: 10, value: 18, weight: 0.05, rarity: 'uncommon',
    desc: '硬通货。有人用一包烟换过一个晚上的安全。' },
  whiskey: { name: '威士忌', en: 'Whiskey', type: 'barter', stack: 4, value: 32, weight: 0.9, rarity: 'uncommon',
    use: { morale: 12, thirst: -6 }, desc: '半瓶。标签上的人还在笑。' },
  watch: { name: '手表', en: 'Watch', type: 'barter', stack: 3, value: 40, weight: 0.05, rarity: 'rare',
    desc: '还在走。不知道给谁看。' },
  battery_radio: { name: '收音机零件', en: 'Radio Parts', type: 'quest', stack: 4, value: 60, weight: 0.8, rarity: 'rare',
    desc: '一段真空管、半块电路板。中继站的老人说，拼起来就能听见外面的声音。' },
  fuel_filter: { name: '滤芯', en: 'Fuel Filter', type: 'quest', stack: 2, value: 45, weight: 0.5, rarity: 'rare',
    desc: '车队需要的那个东西。油里有水，没有它，引擎撑不过十公里。' },
  letter: { name: '家书', en: 'Letters', type: 'quest', stack: 8, value: 25, weight: 0.05, rarity: 'uncommon',
    desc: '写给已经不会回信的人的。有人愿意为这种东西付出很多。' },
  photo: { name: '照片', en: 'Photograph', type: 'barter', stack: 8, value: 15, weight: 0.02, rarity: 'uncommon',
    desc: '一家四口，站在还没塌的房子前。' },
  wedding_ring: { name: '婚戒', en: 'Wedding Ring', type: 'barter', stack: 3, value: 70, weight: 0.02, rarity: 'rare',
    desc: '戒圈内侧刻着日期。手指已经不在了。' },
  // ----- weapons (loose, not equipped) -----
  knife: { name: '猎刀', en: 'Hunting Knife', type: 'weapon', stack: 1, value: 40, weight: 0.4, rarity: 'uncommon', weapon: 'knife',
    desc: '刀柄缠着胶布。安静，但需要贴得很近。' },
  bat: { name: '钉棒球棍', en: 'Nail Bat', type: 'weapon', stack: 1, value: 45, weight: 1.4, rarity: 'common', weapon: 'bat',
    desc: '棒球棍上钉着七八根长钉。挥起来带走风声。' },
  crowbar: { name: '撬棍', en: 'Crowbar', type: 'weapon', stack: 1, value: 50, weight: 1.8, rarity: 'common', weapon: 'crowbar',
    desc: '能撬开门，也能撬开头骨。' },
  pipe: { name: '钢管', en: 'Pipe', type: 'weapon', stack: 1, value: 25, weight: 1.6, rarity: 'common', weapon: 'pipe',
    desc: '沉，直，没有花招。' },
  machete: { name: '砍刀', en: 'Machete', type: 'weapon', stack: 1, value: 80, weight: 0.9, rarity: 'uncommon', weapon: 'machete',
    desc: '农场里砍甘蔗的那种。现在砍别的。' },
  axe: { name: '消防斧', en: 'Fire Axe', type: 'weapon', stack: 1, value: 95, weight: 2.3, rarity: 'uncommon', weapon: 'axe',
    desc: '木头柄，红色漆掉了一半。劈木头和别的都行。' },
  pistol: { name: 'M1911', en: 'M1911', type: 'weapon', stack: 1, value: 160, weight: 1.1, rarity: 'rare', weapon: 'pistol',
    desc: '上一任主人的血还留在握把上。' },
  shotgun: { name: '泵动霰弹枪', en: 'Pump Shotgun', type: 'weapon', stack: 1, value: 220, weight: 3.2, rarity: 'rare', weapon: 'shotgun',
    desc: '泵动的声音比枪声更让人安心。' },
  rifle: { name: '栓动步枪', en: 'Bolt Rifle', type: 'weapon', stack: 1, value: 260, weight: 3.8, rarity: 'epic', weapon: 'rifle',
    desc: '猎鹿的。看得很远，也看得很清楚。' },
  smg: { name: '冲锋枪', en: 'SMG', type: 'weapon', stack: 1, value: 200, weight: 2.6, rarity: 'rare', weapon: 'smg',
    desc: '三十发。三十声。然后就是安静。' },
  // ----- tools -----
  flashlight: { name: '手电筒', en: 'Flashlight', type: 'tool', stack: 1, value: 35, weight: 0.3, rarity: 'uncommon',
    desc: '灯罩裂了，但光圈还很实。电池会耗尽，省着点。' },
  lockpick: { name: '撬锁工具', en: 'Lockpick', type: 'tool', stack: 6, value: 25, weight: 0.05, rarity: 'uncommon',
    desc: '两根弯铁丝和一点耐心。' },
  map_hwy: { name: '公路地图', en: 'Road Map', type: 'tool', stack: 1, value: 20, weight: 0.1, rarity: 'uncommon',
    desc: '纸上用红笔圈了几处。有一处被重重划掉。' },
  radio: { name: '便携收音机', en: 'Portable Radio', type: 'tool', stack: 1, value: 55, weight: 0.6, rarity: 'rare',
    desc: '要电池。偶尔能收到一段重复的声音。' },
  // ----- quest -----
  necklace: { name: '小玉坠', en: 'Jade Pendant', type: 'quest', stack: 1, value: 0, weight: 0.05, rarity: 'unique',
    desc: '一块磨得很圆的玉，背面用刀刻着"平安"。' },
  recorder: { name: '录音带', en: 'Cassette', type: 'quest', stack: 1, value: 0, weight: 0.1, rarity: 'unique',
    desc: '标签上写着日期——瘟疫爆发的第一天。' },
  dog_tags: { name: '军牌', en: 'Dog Tags', type: 'quest', stack: 4, value: 20, weight: 0.03, rarity: 'rare',
    desc: '名字被磨掉了一半，只看得见一个姓。' },
  fuel_can: { name: '油桶', en: 'Fuel Can', type: 'quest', stack: 2, value: 40, weight: 4.0, rarity: 'rare',
    desc: '满的。沉得让人不想跑。' },
};

// loot tables: [itemId, weight]
export const LOOT_TABLES = {
  house: {
    common: [['bandage', 7], ['canned_food', 10], ['beans', 8], ['water_bottle', 8], ['cloth', 9], ['scrap', 7], ['cigarettes', 5], ['photo', 4], ['battery', 5], ['dog_food', 3]],
    rare: [['painkillers', 4], ['pistol_ammo', 5], ['whiskey', 3], ['jerky', 4], ['watch', 1.4], ['letter', 3], ['knife', 2.4], ['flashlight', 2], ['antibiotics', 0.8], ['wedding_ring', 0.8], ['pistol', 0.6]],
  },
  kitchen: {
    common: [['canned_food', 14], ['beans', 10], ['water_bottle', 6], ['cloth', 6], ['scrap', 4]],
    rare: [['coffee', 4], ['jerky', 4], ['whiskey', 2], ['alcohol', 2]],
  },
  bedroom: {
    common: [['cloth', 10], ['bandage', 6], ['photo', 5], ['cigarettes', 4], ['battery', 4]],
    rare: [['letter', 4], ['watch', 2], ['wedding_ring', 1.2], ['painkillers', 3], ['whiskey', 2.5]],
  },
  garage: {
    common: [['scrap', 12], ['wood', 8], ['nails', 8], ['fuel', 4], ['cloth', 5]],
    rare: [['crowbar', 3], ['pipe', 3], ['machete', 2], ['axe', 2], ['pistol_ammo', 3], ['lockpick', 3], ['bat', 3], ['fuel', 4]],
  },
  toolbox: {
    common: [['scrap', 10], ['nails', 10], ['wood', 4]],
    rare: [['crowbar', 4], ['pipe', 3], ['shotgun_shells', 2], ['battery', 3], ['knife', 3]],
  },
  warehouse: {
    common: [['scrap', 12], ['wood', 10], ['cloth', 8], ['nails', 6], ['electronics', 4]],
    rare: [['fuel', 4], ['gasmask', 0], ['shotgun', 1.4], ['rifle_ammo', 3], ['pistol_ammo', 4], ['medkit', 1.6], ['bat', 3]],
  },
  armory: {
    common: [['pistol_ammo', 10], ['rifle_ammo', 6], ['bandage', 4], ['scrap', 4]],
    rare: [['pistol', 4], ['shotgun', 2.4], ['rifle', 1.4], ['smg', 1.6], ['vest', 0], ['medkit', 2], ['dog_tags', 3]],
  },
  locker: {
    common: [['scrap', 6], ['cloth', 8], ['pistol_ammo', 5], ['photo', 4], ['bandage', 5], ['cigarettes', 3]],
    rare: [['painkillers', 3], ['rifle', 0.8], ['pistol', 1.4], ['letter', 3], ['dog_tags', 2.5], ['watch', 1.5]],
  },
  pharmacy: {
    common: [['bandage', 12], ['cloth', 5], ['painkillers', 6]],
    rare: [['antibiotics', 5], ['medkit', 3], ['alcohol', 4], ['painkillers', 5]],
  },
  gurney: {
    common: [['bandage', 10], ['cloth', 6], ['painkillers', 3]],
    rare: [['medkit', 2.4], ['antibiotics', 2], ['painkillers', 4], ['letter', 2]],
  },
  shelf: {
    common: [['bandage', 6], ['cloth', 8], ['canned_food', 6], ['water_bottle', 5], ['scrap', 6], ['battery', 4]],
    rare: [['coffee', 3], ['jerky', 3], ['whiskey', 2], ['electronics', 3], ['antibiotics', 0.8], ['pistol_ammo', 1.6]],
  },
  counter: {
    common: [['cigarettes', 6], ['canned_food', 5], ['water_bottle', 5], ['scrap', 5], ['photo', 3]],
    rare: [['whiskey', 3], ['pistol', 0.7], ['shotgun', 0.5], ['pistol_ammo', 3], ['jerky', 3]],
  },
  crate: {
    common: [['wood', 8], ['scrap', 8], ['nails', 6], ['cloth', 5]],
    rare: [['fuel', 3], ['electronics', 3], ['canned_food', 4], ['shotgun_shells', 2.5], ['medkit', 1], ['rifle_ammo', 2]],
  },
  barrel: {
    common: [['fuel', 4], ['scrap', 5], ['cloth', 3]],
    rare: [['fuel', 5], ['electronics', 2]],
  },
  fridge: {
    common: [['water_bottle', 6], ['canned_food', 4], ['beans', 4]],
    rare: [['jerky', 3], ['whiskey', 1.6], ['coffee', 2], ['medkit', 0.5]],
  },
  desk: {
    common: [['pistol_ammo', 5], ['cigarettes', 4], ['letter', 3], ['photo', 3], ['scrap', 4], ['battery', 3]],
    rare: [['lockpick', 3], ['map_hwy', 2], ['radio', 0.8], ['watch', 1.2], ['dog_tags', 2]],
  },
  workbench: {
    common: [['scrap', 8], ['wood', 6], ['nails', 6]],
    rare: [['crowbar', 2], ['knife', 3], ['pipe', 3], ['shotgun_shells', 2]],
  },
  storage: {
    common: [['canned_food', 5], ['scrap', 5], ['cloth', 5]],
    rare: [['medkit', 2], ['pistol_ammo', 3], ['letter', 2]],
  },
  tent: {
    common: [['cloth', 8], ['bandage', 4], ['photo', 4]],
    rare: [['letter', 3], ['watch', 1], ['painkillers', 2], ['wedding_ring', 0.8]],
  },
  ambulance: {
    common: [['bandage', 10], ['cloth', 4], ['painkillers', 3]],
    rare: [['medkit', 3.5], ['antibiotics', 2.4], ['alcohol', 3]],
  },
  policecar: {
    common: [['pistol_ammo', 6], ['scrap', 4], ['bandage', 3]],
    rare: [['shotgun', 1.2], ['pistol', 2], ['dog_tags', 2], ['medkit', 1.2]],
  },
  fuelpump: {
    common: [['fuel', 6], ['scrap', 4]],
    rare: [['fuel', 6], ['scrap', 2]],
  },
  gurney: {
    common: [['bandage', 10], ['painkillers', 3]],
    rare: [['medkit', 2.4], ['antibiotics', 2]],
  },
  cage: {
    common: [['cloth', 5], ['letter', 3], ['bone', 0]],
    rare: [['necklace', 2], ['recorder', 1], ['letter', 4], ['painkillers', 2]],
  },
  vending: {
    common: [['water_bottle', 5], ['canned_food', 3]],
    rare: [['cigarettes', 2], ['coffee', 2], ['battery', 2]],
  },
  fridge: {
    common: [['water_bottle', 6], ['beans', 3]],
    rare: [['jerky', 3], ['coffee', 2]],
  },
};

export function rollLoot(lootTableId, rng, richChance = 0.28) {
  const table = LOOT_TABLES[lootTableId] || LOOT_TABLES.crate;
  const rich = rng.chance(richChance);
  const picks = [];
  const pool = rich ? [...table.common, ...table.rare] : table.common;
  const n = rng.int(1, rich ? 3 : 2);
  let used = new Set();
  for (let i = 0; i < n; i++) {
    const total = pool.reduce((s, e) => s + e[1], 0);
    let r = rng.next() * total;
    let choice = pool[0];
    for (const e of pool) { r -= e[1]; if (r <= 0) { choice = e; break; } }
    if (used.has(choice[0])) continue;
    used.add(choice[0]);
    const item = ITEMS[choice[0]];
    if (!item) continue;
    let count = 1;
    if (item.stack && item.stack > 1) {
      if (item.type === 'ammo') count = rng.int(6, 18);
      else if (item.type === 'mat') count = rng.int(1, 4);
      else count = rng.int(1, Math.min(3, item.stack));
    }
    picks.push({ id: choice[0], count });
  }
  return picks;
}
