// Narrative data: main arc, side stories, and survivor dialogue.
// P20 (day 41) — the world ended 41 days ago. Nobody knows why.
// Tone: no grimdark posturing. People are tired, practical, and occasionally kind.

export const MAIN_QUEST = {
  id: 'main',
  title: '第十一封录音',
  desc: '白桦山中继站的黎说，她收到了"车队"的信号。如果那是真的，就意味着北边还有人活着，还有一个有围墙的地方能去。',
  stages: [
    {
      id: 'signal', title: '听见外面的声音',
      desc: '收音机在凌晨三点会重复一段杂音。你需要一台能用的收音机，或者去一趟白桦山中继站。',
      objectives: [{ type: 'talk', target: 'dawn', text: '去白桦山中继站找信号源' }],
      reward: { xp: 60, morale: 8 },
    },
    {
      id: 'parts', title: '中继站的心脏',
      desc: '黎说主机烧了三个电容。她需要一盒收音机零件——最好是从镇上的电器行，或者任何一具还带着收音机的尸体身上。',
      objectives: [{ type: 'collect', item: 'battery_radio', count: 1, text: '找到收音机零件（battery_radio）' }],
      reward: { xp: 80, trust: { dawn: 10 } },
    },
    {
      id: 'map', title: '被撕掉的路线',
      desc: '零件拼好了，信号却指向北岸的一片空白。黎说，地图原来挂在检查站的指挥室里。有人把它撕走了。',
      objectives: [{ type: 'collect', item: 'map_hwy', count: 1, text: '在检查站找到公路地图' }],
      reward: { xp: 70, trust: { dawn: 8 } },
    },
    {
      id: 'nurse', title: '医院里的还有药',
      desc: '小梅愿意告诉你去车队的事，但她要你先把圣玛丽医院三楼的药柜带回来。那层楼，她说，"最近有动静"。',
      objectives: [{ type: 'collect', item: 'medkit', count: 2, text: '从圣玛丽医院取回 2 个急救包' }],
      reward: { xp: 100, trust: { may: 15 }, items: { antibiotics: 2 } },
    },
    {
      id: 'convoy', title: '北岸的车队',
      desc: '路线通向溃坝电站。车队最后的位置在电站下游。带上足够的水和子弹。',
      objectives: [{ type: 'reach', x: -560, z: -600, r: 120, text: '抵达溃坝电站' }],
      reward: { xp: 120, flags: { convoyFound: true } },
    },
    {
      id: 'truth', title: '第十一封',
      desc: '车队留下的录音带里有答案。关于为什么疫情没有真正的解药，关于那些"被留下"的人，关于为什么北边还有人在等。',
      objectives: [{ type: 'collect', item: 'recorder', count: 1, text: '找到车队留下的录音带' }],
      reward: { xp: 150, items: { necklace: 1 } },
    },
  ],
  finale: {
    title: '路的尽头',
    desc: '录音带说，北岸的车队不是去逃生的。他们是去把最后的围墙打开。你可以在营地守着你的火，也可以带着人上路。',
    choices: [
      { id: 'stay', text: '留下。这座营地是你的了。', desc: '你选择守住已经有的东西。北边的车队会自己消失，像所有未回的信。' },
      { id: 'leave', text: '带上愿意跟你走的人，向北。', desc: '你把门锁上，把钥匙交给留下的人。这是你第一次主动走向未知。' },
    ],
  },
};

// Side stories — chain + standalone. Each has stages and a human outcome.
export const SIDE_QUESTS = {
  jade: {
    id: 'jade', title: '玉坠', giver: 'shen', site: 'hospital',
    desc: '沈队托你找一块玉坠。他说那是他妻子的，"最后一次见她的时候她在抢救室，我连她手上戴没戴都记不清了"。',
    stages: [
      { id: 'find', objectives: [{ type: 'collect', item: 'necklace', count: 1, text: '在圣玛丽医院找到玉坠' }], reward: { xp: 40 } },
      { id: 'return', objectives: [{ type: 'talk', target: 'shen', text: '把玉坠带回给沈队' }], reward: { xp: 60, trust: { shen: 20 }, morale: 10 } },
    ],
    twist: '沈队拿到玉坠后会沉默很久。然后他说："这不是她的。" 但他还是把它收进了上衣口袋。',
  },
  medicine: {
    id: 'medicine', title: '抗生素', giver: 'may', site: 'hospital',
    desc: '小梅需要抗生素。她的孩子发着烧，"不是被咬的那种，就是普通的发烧，普通的、以前一针就能好的那种"。',
    stages: [
      { id: 'get', objectives: [{ type: 'collect', item: 'antibiotics', count: 2, text: '找到 2 盒抗生素' }], reward: { xp: 50 } },
      { id: 'give', objectives: [{ type: 'talk', target: 'may', text: '把药带给小梅' }], reward: { xp: 80, trust: { may: 25 }, items: { medkit: 1 } } },
    ],
    twist: '药送到了，孩子没救活。小梅把自己的那份活干得比谁都仔细，只是不再说话。',
  },
  radio: {
    id: 'radio', title: '中继站的孩子', giver: 'dawn', site: 'radio',
    desc: '黎需要一个收音机零件盒。她不肯说她在等谁，只说她每天都会把频道调到同一个频率。',
    stages: [
      { id: 'parts', objectives: [{ type: 'collect', item: 'battery_radio', count: 1, text: '找到收音机零件盒' }], reward: { xp: 50 } },
      { id: 'return', objectives: [{ type: 'talk', target: 'dawn', text: '把零件盒给黎' }], reward: { xp: 70, trust: { dawn: 20 } } },
    ],
    twist: '她拼好收音机，守了一整夜。频道那头只有电流声。她说："他也可能在赶路。"',
  },
  betray: {
    id: 'betray', title: '来路不明', giver: 'gu', site: 'base',
    desc: '阿骨说他知道一个仓库，里面"全是好东西"。他要你有车，还说你得信任他。他说话的时候一直没看你眼睛。',
    stages: [
      { id: 'trust', objectives: [{ type: 'trust', target: 'gu', value: 45, text: '让阿骨信任你（信任 ≥ 45）' }], reward: { xp: 30 } },
      { id: 'trip', objectives: [{ type: 'reach', x: 70, z: 270, r: 90, text: '和阿骨一起去南岭物流园' }], reward: { xp: 40 } },
    ],
    twist: '仓库里没有货物，只有另外四个人。阿骨在门口停住，说："我欠他们三条命，你一个人，算得过来。" 你可以跑、可以打，也可以问他："那小雨呢？"',
    branches: ['run', 'fight', 'remind'],
  },
  letter: {
    id: 'letter', title: '最后一封', giver: 'frank', site: 'motel',
    desc: '弗兰克要你找一个送信的人。他背包里的信写了十年，地址是"日落旅馆 12 号房"。',
    stages: [
      { id: 'find', objectives: [{ type: 'collect', item: 'letter', count: 3, text: '收集 3 封家书' }], reward: { xp: 40 } },
      { id: 'deliver', objectives: [{ type: 'talk', target: 'frank', text: '把信给弗兰克' }], reward: { xp: 70, trust: { frank: 25 }, items: { whiskey: 1 } } },
    ],
  },
  orphan: {
    id: 'orphan', title: '站在门口的等', giver: 'xiaoyu', site: 'base',
    desc: '小雨问你能不能找到她姐姐。她说姐姐跟着难民车队走了，走的时候说"最多三天"。已经二十八天了。',
    stages: [
      { id: 'clue', objectives: [{ type: 'collect', item: 'photo', count: 1, text: '在难民帐篷城找到一张照片' }], reward: { xp: 30 } },
      { id: 'ask', objectives: [{ type: 'talk', target: 'oldchen', text: '问陈叔车队去了哪里' }], reward: { xp: 50 } },
      { id: 'choice', objectives: [{ type: 'talk', target: 'xiaoyu', text: '告诉小雨你知道的事' }], reward: { xp: 100, morale: -15 }, choices: true },
    ],
    tip: '你可以撒谎。她会信。孩子总是会信。',
  },
  dam: {
    id: 'dam', title: '溃坝的闸门', giver: 'hao', site: 'police',
    desc: '郝警官说电站的闸门卡住了，下游正在被淹。如果你能修好，"那些人"就不用死。他说"那些人"的语气像是第一次意识到自己也在其中。',
    stages: [
      { id: 'reach', objectives: [{ type: 'reach', x: -560, z: -589, r: 100, text: '抵达溃坝电站' }], reward: { xp: 40 } },
      { id: 'fix', objectives: [{ type: 'interact', target: 'damGate', text: '修理闸门（需要 2 个电子元件、1 桶燃料）' }], reward: { xp: 100, trust: { hao: 20 } } },
    ],
  },
};

// Dialogue trees: node => { who, lines[], options[] }
// `check` may gate options on stats; effects mutate game state.
export const DIALOGUES = {
  shen_intro: {
    speaker: 'shen',
    lines: [
      '你醒了。睡了十四个小时，我数着的。',
      '别谢我。你昨晚在门口吐了一地，那样子不像是好人，但也还不像坏人。',
      '这里缺水，缺药，缺一个能站在队伍前面的人。看你的手——以前干过什么？',
    ],
    options: [
      { text: '我当过兵。', effects: { trust: { shen: 5 }, flag: 'veteran_claim' }, next: 'shen_choice' },
      { text: '什么也没干过。这是真的。', effects: { trust: { shen: 8 }, flag: 'honest' }, next: 'shen_choice' },
      { text: '这跟你无关。', effects: { trust: { shen: -6 } }, next: 'shen_choice' },
    ],
  },
  shen_choice: {
    speaker: 'shen',
    lines: [
      '好。那我直说。',
      '营地里有五个人，加上你六个。亮子修得了墙，老周眼睛毒，小雨还小，阿骨……',
      '阿骨别信。',
      '我们要活过冬天，就需要药、水、和能扛住一个晚上尸群的门。你带路，我保你活着。',
    ],
    options: [
      { text: '我需要知道规则。', next: 'shen_rules' },
      { text: '先带我去看看墙。', action: { type: 'startTutorial' } },
      { text: '（收下他递来的水壶，什么也没说）', effects: { trust: { shen: 4 }, thirst: 15 }, next: null },
    ],
  },
  shen_rules: {
    speaker: 'shen',
    lines: [
      '规则只有三条。',
      '一，吃的东西进仓库，不进你口袋。二，有人受伤，先止血，再问原因。',
      '三——',
      '第三条规定大家夜里一起睡，除非守着轮班。因为夜里一个人死，早上就会变成两个死。',
    ],
    options: [
      { text: '那第四条呢？', next: 'shen_rule4' },
      { text: '我记住了。', next: null },
    ],
  },
  shen_rule4: {
    speaker: 'shen',
    lines: ['没有第四条。', '有第四条的时候，就是有人想当老大了。'],
    options: [{ text: '……', next: null }],
  },
  shen_about_jade: {
    speaker: 'shen',
    lines: [
      '你问这个。',
      '她叫沈晚。我们本来约好，在医院地下室碰头。',
      '我到了。她没到。后来我每天都在想，她是不是也到了，只是没等到我。',
      '如果你哪天去圣玛丽医院——地下层，靠近停尸间那一侧——帮我看一眼。',
      '不用带回来什么。看到什么，告诉我就行。',
    ],
    options: [
      { text: '我去。', effects: { acceptQuest: 'jade', trust: { shen: 5 } } },
      { text: '医院那种地方……', next: 'shen_hospital' },
    ],
  },
  shen_hospital: {
    speaker: 'shen',
    lines: ['对。那种地方。', '你要活下去，就得去我不愿意去的地方。', '这很奇怪，我知道。'],
    options: [{ text: '……我去。', effects: { acceptQuest: 'jade' } }, { text: '以后再说。', next: null }],
  },
  liangzi_intro: {
    speaker: 'liangzi',
    lines: [
      '你就是沈队说的那个？',
      '墙东边那截，晚上会响。木头烂了，钉子和钉子之间全是缝。',
      '我需要木料和钉子——多的话，我还能给你弄个瞭望台。虽然没人愿意上去站，上面的风大得像要把耳朵撕下来。',
    ],
    options: [
      { text: '教我怎么修墙。', effects: { trust: { liangzi: 5 }, flag: 'building_tut' } },
      { text: '我找找材料。', effects: { acceptQuest: 'wall' } },
    ],
  },
  gu_intro: {
    speaker: 'gu',
    lines: [
      '你看起来像是能拿枪的人。',
      '镇上往南，仓库区，我知道一个地方——他们都没找到。',
      '条件是，你带我出去，别带别人。',
    ],
    options: [
      { text: '什么条件？', next: 'gu_deal' },
      { text: '我为什么要信你？' },
      { text: '（按住枪套）离我远点。', effects: { trust: { gu: -10 } } },
    ],
  },
  gu_deal: {
    speaker: 'gu',
    lines: ['没什么条件。', '你活着回来，我分你三成。', '……四成。'],
    options: [
      { text: '成交。', effects: { acceptQuest: 'betray', trust: { gu: 5 } } },
      { text: '让我想想。' },
    ],
  },
  xiaoyu_intro: {
    speaker: 'xiaoyu',
    lines: [
      '（她蹲在门口，用小石子玩一种只有她自己懂的规则。）',
      '你是新来的。',
      '姐姐走的时候说三天。',
      '你见过跟着车队走的人吗？',
    ],
    options: [
      { text: '我会帮你找她。', effects: { acceptQuest: 'orphan', trust: { xiaoyu: 10 } } },
      { text: '我没有见过。', effects: { trust: { xiaoyu: -5 } } },
      { text: '（蹲下来，陪她玩了一会儿石子）', effects: { trust: { xiaoyu: 6 }, morale: 4 } },
    ],
  },
  dawn_intro: {
    speaker: 'dawn',
    lines: [
      '（中继站里很暗。一个瘦削的女人背对着你，耳机挂在脖子上。）',
      '别出声。',
      '二十一……二十二……',
      '（她数完一段杂音里的节拍，转过头。）',
      '每晚这个时间，北边会有人发信号。四天前开始的。',
      '我数到十一，就断了。',
    ],
    options: [
      { text: '十一是什么？', next: 'dawn_eleven' },
      { text: '是谁在发？', next: 'dawn_who' },
    ],
  },
  dawn_eleven: {
    speaker: 'dawn',
    lines: [
      '"第十一车已出发"。是这个意思。',
      '数到十一，是因为前面的十辆车，都没到。',
      '帮我修好主机。零件在镇上。',
      '我保证，那会是你听过最像人话的声音。',
    ],
    options: [{ text: '我去找零件。', effects: { acceptQuest: 'radio', advanceMain: 'parts', trust: { dawn: 8 } } }],
  },
  dawn_who: {
    speaker: 'dawn',
    lines: ['我不知道。', '但那个节拍——', '我丈夫打拍子的时候也是这样，右手慢半拍。', '……大概是我记错了。'],
    options: [{ text: '我帮你。', effects: { acceptQuest: 'radio', trust: { dawn: 10 } } }],
  },
  may_intro: {
    speaker: 'may',
    lines: [
      '你身上有血，但不是你的。',
      '坐下。别动。',
      '（她的手很稳，像在做一件做过一万遍的事。）',
      '我需要抗生素。三楼药房有，但三楼有五个……之前是五个人。',
    ],
    options: [
      { text: '我进医院。', effects: { acceptQuest: 'medicine', trust: { may: 10 } } },
      { text: '你为什么不自己去？', next: 'may_why' },
    ],
  },
  may_why: {
    speaker: 'may',
    lines: ['因为三楼有我的同事。', '我不能对着他们开枪。', '你可以。'],
    options: [{ text: '……我明白了。', effects: { acceptQuest: 'medicine' } }],
  },
  hao_intro: {
    speaker: 'hao',
    lines: [
      '第九区派出所，郝军。',
      '虽然现在没什么能管的了。',
      '（他指了指窗外湿漉漉的街。）',
      '电站的闸门卡着，下游的水在涨。我老了，跑不动了。',
    ],
    options: [
      { text: '我去看看闸门。', effects: { acceptQuest: 'dam', trust: { hao: 8 } } },
      { text: '你在这里守着，守什么？', next: 'hao_why' },
    ],
  },
  hao_why: {
    speaker: 'hao',
    lines: ['档案。', '每一起案子，每一个名字。', '有人得记得发生过什么，不然我们就和它们没区别了。'],
    options: [{ text: '……', next: null }],
  },
  oldchen_intro: {
    speaker: 'oldchen',
    lines: [
      '陈叔。收点旧东西，卖点旧东西。',
      '三颗子弹换一罐水，一瓶酒换一晚上安全感。',
      '你看起来像是有东西可以换的人。',
    ],
    options: [
      { text: '看看你的货。', action: { type: 'trade', npc: 'oldchen' } },
      { text: '有消息卖吗？', next: 'oldchen_info' },
      { text: '（沉默地离开）' },
    ],
  },
  oldchen_info: {
    speaker: 'oldchen',
    lines: [
      '消息也要钱。',
      '（他翻了翻手指，像是在算旧账。）',
      '北边电站最近水涨得厉害，淹了不少东西。有人在那里看见活人。',
      '免费的，就当是见面礼。',
    ],
    options: [{ text: '谢谢。', next: null }],
  },
  frank_intro: {
    speaker: 'frank',
    lines: [
      '十二号房。',
      '我订过房，就在我老婆查出病的那天。说要带她来住一晚，看看夕阳。',
      '后来夕阳看了，房没住成。',
      '我想把这封信送出去。地址就是这里。收信人是我。',
    ],
    options: [
      { text: '我帮你找信。', effects: { acceptQuest: 'letter' } },
      { text: '这栋楼里没有邮差了。', next: 'frank_mail' },
    ],
  },
  frank_mail: {
    speaker: 'frank',
    lines: ['我知道。', '所以请你帮我送。', '送信的人，比信本身重要。'],
    options: [{ text: '……好。', effects: { acceptQuest: 'letter' } }],
  },
  howard_intro: {
    speaker: 'howard',
    lines: [
      '别踩田垄。',
      '我种了四十二天。第一批苗上周被什么东西啃光了。',
      '如果你有木料和布，我可以教你搭菜地。不为我，为你们营地。',
    ],
    options: [
      { text: '教我吧。', effects: { flag: 'farm_recipe', trust: { howard: 8 } } },
      { text: '你知道北边的车队吗？' },
    ],
  },
  jack_intro: {
    speaker: 'jack',
    lines: [
      '欢迎光临老杰克。',
      '（柜台后面挂着一把猎枪，枪口朝下。）',
      '油泵还能出油。罐头还能吃，就是发过霉的地方我已经刮掉了。',
      '要买东西？用子弹报价。',
    ],
    options: [
      { text: '看看货。', action: { type: 'trade', npc: 'jack' } },
      { text: '你的枪还在用吗？' },
    ],
  },
  sister_an_intro: {
    speaker: 'sister_an',
    lines: [
      '（钟楼里挂着四十多块木牌，每块上都刻着一个名字。）',
      '主会记得他们。',
      '如果他们不信主，我记得。',
      '你要是受伤了，进来。这里不问你以前做过什么。',
    ],
    options: [
      { text: '谢谢。', effects: { morale: 6 } },
      { text: '你一个人在这里？', next: 'an_alone' },
    ],
  },
  an_alone: {
    speaker: 'sister_an',
    lines: ['以前有四个人。', '两个走了，一个病了。', '（她指了一块木牌。）', '还剩下我和他们。'],
    options: [{ text: '……', next: null }],
  },
  scrapper_intro: {
    speaker: 'scrapper',
    lines: ['呦。', '两脚羊自己走进来了。', '（火堆边站起来三个人。）', '把包留下，人可以走。'],
    options: [
      { text: '（开枪）', action: { type: 'hostile' } },
      { text: '（慢慢放下包，趁他们靠近时跑）', action: { type: 'ambush' } },
      { text: '我先问问——你们饿不饿？', effects: { trust: { scrapper: 4 } }, next: 'scrapper_talk' },
    ],
  },
  scrapper_talk: {
    speaker: 'scrapper',
    lines: [
      '（他愣了一下。）',
      '……你什么意思。',
      '你知道上一个这么说话的人怎么样了？',
      '（他吐了口痰。）',
      '走了。往北走了。据说那边有围墙。',
    ],
    options: [
      { text: '那你们为什么不走？', next: 'scrapper_north' },
      { text: '放我们走，我不开枪。', action: { type: 'intimidate' } },
    ],
  },
  scrapper_north: {
    speaker: 'scrapper',
    lines: ['我们走不了。', '（他露出胳膊上的疤。）', '被咬过的人，进不了围墙。', '你也是。谁知道你身上有没有。'],
    options: [{ text: '……', next: null }],
  },
  base_night: {
    speaker: 'shen',
    lines: [
      '（夜。火堆边只剩你们两个人。）',
      '我问你个事，别嫌烦。',
      '如果哪天我走不动了，你会怎么办？',
    ],
    options: [
      { text: '背你走。', effects: { trust: { shen: 12 }, morale: 6 } },
      { text: '我会给你留着子弹。', effects: { trust: { shen: 6 }, flag: 'hard_truth' } },
      { text: '不会到那一天的。', effects: { trust: { shen: 3 } } },
    ],
  },
};

// Random survivor barks when you get near / danger occurs
export const BARKS = {
  shen: {
    idle: ['绳子松了，晚上会响。', '你脸色不好。睡一会儿，我守。', '别把水放在外面，结冰的瓶子会裂。'],
    danger: ['退到我后面！', '别恋战！跑！', '关门！把门关上！'],
    hungry: ['今天能分到的东西比昨天少。', '我不饿，给你们留着。…我说了不饿。'],
    trust_low: ['你最近做的决定，大家都在看。'],
    trust_high: ['有你在，我晚上能睡踏实一点。'],
  },
  liangzi: {
    idle: ['这墙再撑两场雨就得塌。', '你那枪擦过没有？枪不擦会卡壳。', '我昨晚听见北边有动静。可能是风。'],
    danger: ['抄家伙！', '我去塔上！'],
    hungry: ['我拿皮带煮过汤。真的。别笑。'],
  },
  xiaoyu: {
    idle: ['今天能教我怎么用刀吗？', '你身上有烟味，像我爸。', '我数过了，营地里现在有十一只鸟。'],
    danger: ['（她躲到仓库后面，没有出声。）'],
  },
  gu: {
    idle: ['那种眼神我见过。你也在盘算什么。', '别让沈队派我去站夜岗。'],
    trust_low: ['（他看你的眼神变了。）', '你是不是觉得我拖累你了？'],
  },
};

export const WORLD_NOTES = [
  { id: 'note1', title: '病房的便签', text: '3床的老人今天又问护士他女儿来没来。我们骗他说来了，在走廊。他把头转过去，对着空气说了很久的话。我没敢听。' },
  { id: 'note2', title: '教堂的登记本', text: '第 39 天，11 人。第 40 天，9 人。第 41 天，8 人。我数得很慢，怕数错。' },
  { id: 'note3', title: '检查站命令', text: '所有越过警戒线的人，无论伤情，就地隔离。不服从者按感染者处理。——D 连代理连长' },
  { id: 'note4', title: '汽车旅馆留言', text: '如果有人看见这张纸：12号房的行李箱别动。里面的钱你用得着，但照片给我留着。——F' },
  { id: 'note5', title: '学生的作业', text: '我的愿望是当宇航员。妈妈说天上没有丧尸。我不信，但我没说。' },
  { id: 'note6', title: '谷仓里的字', text: '我们吃了那头牛。吃完以后谁也没有再提它的名字。' },
  { id: 'note7', title: '拾荒者的规矩', text: '一：见血就分。二：有人喊停就停。三：不碰小孩。四：……见上面。' },
  { id: 'note8', title: '电台记录（片段）', text: '……第十一车已出发。重复，第十一车已出发。沿途按红色标记行进。带上所有还活着的人。' },
];
