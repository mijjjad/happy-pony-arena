/**
 * Curated v8.5 Spatial Voice Packs: Lu Bu (吕布 79), Zhang Fei (张飞 58), Zhang Liao (张辽 79), Ma Chao (马超 50) = 266 clips!
 * Transcribed via SenseVoiceSmall (sherpa-ncnn), cleaned (highpass 65Hz + afftdn + loudnorm -14.5 LUFS),
 * zero section headings / meta prompts, strict lore & hero-presence filters.
 */

export interface NewHeroClipEntry {
  id: string;
  speaker: '吕布' | '张飞' | '张辽' | '马超';
  pack: 'lubu' | 'zhangfei' | 'zhangliao' | 'machao';
  zh: string;
  dur: number;
  requiresHero?: string;
  battleOnly?: string;
}

export interface HeroPackBuckets {
  intro: NewHeroClipEntry[];
  attack: NewHeroClipEntry[];
  skill: NewHeroClipEntry[];
  parry: NewHeroClipEntry[];
  hurt: NewHeroClipEntry[];
  army: NewHeroClipEntry[];
  lowhp: NewHeroClipEntry[];
  victory: NewHeroClipEntry[];
  defeat: NewHeroClipEntry[];
  banter: NewHeroClipEntry[];
}

const mk = (
  id: string,
  speaker: '吕布' | '张飞' | '张辽' | '马超',
  pack: 'lubu' | 'zhangfei' | 'zhangliao' | 'machao',
  zh: string,
  dur: number,
  requiresHero?: string,
  battleOnly?: string
): NewHeroClipEntry => ({ id, speaker, pack, zh, dur, ...(requiresHero ? { requiresHero } : {}), ...(battleOnly ? { battleOnly } : {}) });

export const LUBU_PACK: HeroPackBuckets = {
  intro: [
    mk('lb_intro_01', '吕布', 'lubu', '吾乃吕布，谁来送死！', 2.43),
    mk('lb_intro_02', '吕布', 'lubu', '挡我者死！', 1.62),
    mk('lb_intro_03', '吕布', 'lubu', '尔等也配与我交手？', 1.82),
    mk('lb_intro_04', '吕布', 'lubu', '天下英雄，不过如此！', 2.27),
    mk('lb_intro_05', '吕布', 'lubu', '一群乌合之众！', 1.57),
    mk('lb_intro_06', '吕布', 'lubu', '奉先在此，谁敢上前！', 2.37),
    mk('lb_intro_07', '吕布', 'lubu', '终于来了个像样的！', 2.14),
    mk('lb_intro_08', '吕布', 'lubu', '拔出你的兵器，别让我失望！', 2.55),
    mk('lb_intro_09', '吕布', 'lubu', '今日便让你们见识何谓天下无双！', 3.39),
  ],
  attack: [
    mk('lb_atk_01', '吕布', 'lubu', '滚开！', 0.66),
    mk('lb_atk_02', '吕布', 'lubu', '太慢了！', 1.02),
    mk('lb_atk_03', '吕布', 'lubu', '斩！', 0.65),
    mk('lb_atk_04', '吕布', 'lubu', '不堪一击！', 1.12),
    mk('lb_atk_05', '吕布', 'lubu', '弱者！', 0.88),
    mk('lb_atk_06', '吕布', 'lubu', '不够！', 0.85),
    mk('lb_atk_07', '吕布', 'lubu', '凭你？', 1.09),
    mk('lb_atk_08', '吕布', 'lubu', '受死！', 0.97),
  ],
  skill: [
    mk('lb_skill_01', '吕布', 'lubu', '破！', 0.61),
    mk('lb_skill_02', '吕布', 'lubu', '让你见识真正的力量——横扫千军！', 3.24),
    mk('lb_skill_03', '吕布', 'lubu', '给我碎！', 0.92),
    mk('lb_skill_04', '吕布', 'lubu', '没有人能挡住这一戟，灭！', 2.57),
    mk('lb_skill_05', '吕布', 'lubu', '结束了！', 0.83),
    mk('lb_skill_06', '吕布', 'lubu', '这就是你的极限？', 1.5),
    mk('lb_skill_07', '吕布', 'lubu', '让你们看看何谓真正的天下无双！', 3.13),
    mk('lb_skill_08', '吕布', 'lubu', '方天画戟，饮血吧！哈哈哈，来！', 4.09),
    mk('lb_skill_09', '吕布', 'lubu', '天下无双！', 1.32),
    mk('lb_skill_10', '吕布', 'lubu', '死！死！死！让你们见识鬼神之力！', 4.48),
    mk('lb_skill_11', '吕布', 'lubu', '天命在我面前，不过是笑话！', 3.03),
  ],
  parry: [
    mk('lb_parry_01', '吕布', 'lubu', '无用！', 0.6),
    mk('lb_parry_02', '吕布', 'lubu', '你的动作我早已看穿！', 2.17),
    mk('lb_parry_03', '吕布', 'lubu', '到我了！', 0.95),
    mk('lb_parry_04', '吕布', 'lubu', '这也算攻击？', 1.21),
    mk('lb_parry_05', '吕布', 'lubu', '还要继续挣扎？', 1.35),
    mk('lb_parry_06', '吕布', 'lubu', '可笑！', 0.93),
  ],
  hurt: [
    mk('lb_hurt_01', '吕布', 'lubu', '你竟敢伤我！', 1.21),
    mk('lb_hurt_02', '吕布', 'lubu', '看来我小看你了！', 1.56),
    mk('lb_hurt_03', '吕布', 'lubu', '很好，终于有些意思了！', 2.2),
    mk('lb_hurt_04', '吕布', 'lubu', '你成功激怒我了！', 1.61),
    mk('lb_hurt_05', '吕布', 'lubu', '一股蛮力！', 1.21),
    mk('lb_hurt_06', '吕布', 'lubu', '竟能破我招式！', 1.42),
    mk('lb_hurt_07', '吕布', 'lubu', '你竟能看穿我的招式？', 1.68),
  ],
  army: [
    mk('lb_army_01', '吕布', 'lubu', '一群废物！', 1.17),
    mk('lb_army_02', '吕布', 'lubu', '来得再多，也不过是送死！', 2.55),
    mk('lb_army_03', '吕布', 'lubu', '哈，终于有些乐趣了！', 2.18),
    mk('lb_army_04', '吕布', 'lubu', '你逃得掉吗？', 1.95),
    mk('lb_army_05', '吕布', 'lubu', '挡住他们！', 0.79),
    mk('lb_army_06', '吕布', 'lubu', '我看看你能撑几招！', 2.27),
    mk('lb_army_07', '吕布', 'lubu', '下一个！', 1.57),
    mk('lb_army_08', '吕布', 'lubu', '赤兔，随我冲阵！', 1.73),
    mk('lb_army_09', '吕布', 'lubu', '驾！破阵！', 1.43),
    mk('lb_army_10', '吕布', 'lubu', '好，既然如此，便下来与你们一战！', 3.07),
    mk('lb_army_11', '吕布', 'lubu', '接下来，一个也别想活！', 2.11),
    mk('lb_army_12', '吕布', 'lubu', '既然你们执意寻死，我便成全你们！', 2.89),
    mk('lb_army_13', '吕布', 'lubu', '够了，你们已经让我失去耐心！', 2.51),
  ],
  lowhp: [
    mk('lb_low_01', '吕布', 'lubu', '不可能……我怎会败在这里！', 2.64),
    mk('lb_low_02', '吕布', 'lubu', '不！我绝不会败！', 1.71),
    mk('lb_low_03', '吕布', 'lubu', '你们兄弟，倒是有些能耐！', 3.15, 'guanyu'),
  ],
  victory: [
    mk('lb_win_01', '吕布', 'lubu', '哼，算你跑得快！', 1.82),
    mk('lb_win_02', '吕布', 'lubu', '无趣！', 0.7),
    mk('lb_win_03', '吕布', 'lubu', '不过如此！', 1.06),
  ],
  defeat: [
    mk('lb_def_01', '吕布', 'lubu', '不可能……', 0.83),
    mk('lb_def_02', '吕布', 'lubu', '天下无双……怎会败……', 2.25),
    mk('lb_def_03', '吕布', 'lubu', '这世上，竟真有人能胜我……', 2.58),
    mk('lb_def_04', '吕布', 'lubu', '今日之败，我记住了！', 2.2),
  ],
  banter: [
    mk('lb_vs_gy_01', '吕布', 'lubu', '美髯长刀，你便是关羽？', 2.61, 'guanyu'),
    mk('lb_vs_gy_02', '吕布', 'lubu', '云长，听闻你武艺不凡，莫要让我失望！', 3.58, 'guanyu'),
    mk('lb_vs_gy_03', '吕布', 'lubu', '云长，你值得我认真一战！', 2.29, 'guanyu'),
    mk('lb_vs_gy_04', '吕布', 'lubu', '云长，听闻你斩将如探囊取物，今日我倒要看看！', 4.44, 'guanyu'),
    mk('lb_vs_gy_05', '吕布', 'lubu', '好！这才配得上你的名号！', 2.3, 'guanyu'),
    mk('lb_vs_zf_01', '吕布', 'lubu', '黑脸大汉，你便是张飞？', 2.22, 'zhangfei'),
    mk('lb_vs_zf_02', '吕布', 'lubu', '聒噪！只会叫嚷！', 1.77, 'zhangfei'),
    mk('lb_vs_zf_03', '吕布', 'lubu', '你们兄弟二人一起来吧！', 2.1, 'zhangfei'),
    mk('lb_vs_zf_04', '吕布', 'lubu', '好一条硬汉！', 1.28, 'zhangfei'),
    mk('lb_vs_zf_05', '吕布', 'lubu', '你的怒吼，已经没有先前那么响亮了！', 2.85, 'zhangfei'),
    mk('lb_vs_zy_01', '吕布', 'lubu', '白袍银甲，你是谁？', 1.96, 'zhaoyun'),
    mk('lb_vs_zy_02', '吕布', 'lubu', '好快的枪！', 1.06, 'zhaoyun'),
    mk('lb_vs_zy_03', '吕布', 'lubu', '白袍小将，你的枪法倒是特别！', 2.82, 'zhaoyun'),
    mk('lb_vs_zy_04', '吕布', 'lubu', '好枪法！你究竟师从何人？', 2.4, 'zhaoyun'),
    mk('lb_vs_zy_05', '吕布', 'lubu', '你这杆枪，倒真是麻烦！', 2.0, 'zhaoyun'),
  ],
};

export const ZHANGFEI_PACK: HeroPackBuckets = {
  intro: [
    mk('zf_intro_01', '张飞', 'zhangfei', '燕人张翼德在此，谁敢上前送死！', 3.32),
    mk('zf_intro_02', '张飞', 'zhangfei', '磨磨蹭蹭作甚！', 1.32),
    mk('zf_intro_03', '张飞', 'zhangfei', '有胆量便过来！', 1.27),
    mk('zf_intro_04', '张飞', 'zhangfei', '哈哈哈哈！今日便让你们见识见识俺张飞的厉害！', 4.49),
    mk('zf_intro_05', '张飞', 'zhangfei', '丈八蛇矛已经饥渴难耐了！', 2.79),
    mk('zf_intro_06', '张飞', 'zhangfei', '来看看你们究竟有几斤几两！', 2.53),
    mk('zf_intro_07', '张飞', 'zhangfei', '今日总算遇上几个像样的对手！', 2.38),
    mk('zf_intro_08', '张飞', 'zhangfei', '管他千军万马，俺自一矛杀过去！', 2.98),
  ],
  attack: [
    mk('zf_atk_01', '张飞', 'zhangfei', '吃俺一矛！', 1.09),
    mk('zf_atk_02', '张飞', 'zhangfei', '滚开！', 0.68),
    mk('zf_atk_03', '张飞', 'zhangfei', '给俺倒下！', 1.12),
    mk('zf_atk_04', '张飞', 'zhangfei', '再来！再来！', 1.22),
    mk('zf_atk_05', '张飞', 'zhangfei', '挡得住这一矛吗！', 1.43),
    mk('zf_atk_06', '张飞', 'zhangfei', '杀！', 0.8),
    mk('zf_atk_07', '张飞', 'zhangfei', '接招！', 0.79),
  ],
  skill: [
    mk('zf_skill_01', '张飞', 'zhangfei', '吃俺这一击！', 1.42),
    mk('zf_skill_02', '张飞', 'zhangfei', '给俺碎！', 0.95),
    mk('zf_skill_03', '张飞', 'zhangfei', '破阵！', 0.77),
    mk('zf_skill_04', '张飞', 'zhangfei', '吃俺一记重击！', 1.59),
    mk('zf_skill_05', '张飞', 'zhangfei', '哈哈，这才叫打仗！', 2.02),
    mk('zf_skill_06', '张飞', 'zhangfei', '燕人张飞在此，谁敢挡我！', 2.89),
    mk('zf_skill_07', '张飞', 'zhangfei', '给俺趴下！', 1.13),
    mk('zf_skill_08', '张飞', 'zhangfei', '这厮竟还有如此本事！好，俺奉陪到底！', 4.19),
  ],
  parry: [
    mk('zf_parry_01', '张飞', 'zhangfei', '来得好！', 0.85),
    mk('zf_parry_02', '张飞', 'zhangfei', '就这点力气？', 1.4),
    mk('zf_parry_03', '张飞', 'zhangfei', '给俺挡回去！', 1.24),
    mk('zf_parry_04', '张飞', 'zhangfei', '太慢了！', 0.99),
    mk('zf_parry_05', '张飞', 'zhangfei', '一直躲，算什么英雄！', 1.67),
  ],
  hurt: [
    mk('zf_hurt_01', '张飞', 'zhangfei', '俺还没倒呢，再来！', 1.88),
    mk('zf_hurt_02', '张飞', 'zhangfei', '你这厮，倒有些本事！', 1.82),
    mk('zf_hurt_03', '张飞', 'zhangfei', '有两下子！', 0.95),
    mk('zf_hurt_04', '张飞', 'zhangfei', '好大的力气！', 1.38),
    mk('zf_hurt_05', '张飞', 'zhangfei', '竟被你逼到这一步！', 1.47),
  ],
  army: [
    mk('zf_army_01', '张飞', 'zhangfei', '哈哈哈，杀得痛快！', 2.27),
    mk('zf_army_02', '张飞', 'zhangfei', '都跟紧俺，今日谁也别想越过这道防线！', 3.17),
    mk('zf_army_03', '张飞', 'zhangfei', '兄弟们稳住，只要还有一口气就不能退！', 3.58),
    mk('zf_army_04', '张飞', 'zhangfei', '咱们一同杀出条血路！', 1.77),
  ],
  lowhp: [
    mk('zf_low_01', '张飞', 'zhangfei', '岂会倒在这里！', 1.47),
    mk('zf_low_02', '张飞', 'zhangfei', '有本事就把俺彻底打倒！', 1.97),
    mk('zf_low_03', '张飞', 'zhangfei', '来呀！俺张飞还没怕过谁！', 2.4),
  ],
  victory: [
  ],
  defeat: [
    mk('zf_def_01', '张飞', 'zhangfei', '今日竟败在你手里……', 1.76),
  ],
  banter: [
    mk('zf_vs_lb_01', '张飞', 'zhangfei', '好一个吕布！', 1.22, 'lubu'),
    mk('zf_vs_lb_02', '张飞', 'zhangfei', '听闻你天下无敌，俺倒要亲自试试！', 3.03, 'lubu'),
    mk('zf_vs_lb_03', '张飞', 'zhangfei', '俺倒要看看你还能逞强多久！', 2.24, 'lubu'),
    mk('zf_vs_lb_04', '张飞', 'zhangfei', '好个滑头！', 1.08, 'lubu'),
    mk('zf_vs_lb_05', '张飞', 'zhangfei', '有本事别只顾着挡！', 1.62, 'lubu'),
    mk('zf_vs_gy_01', '张飞', 'zhangfei', '好刀法，不愧是二哥！', 2.13, 'guanyu'),
    mk('zf_vs_gy_02', '张飞', 'zhangfei', '那吕布不好对付，切莫大意！', 2.19, 'lubu'),
    mk('zf_vs_gy_03', '张飞', 'zhangfei', '今日咱们兄弟又能并肩作战了！', 2.31, 'guanyu'),
    mk('zf_vs_gy_04', '张飞', 'zhangfei', '二哥退后，先让俺来挡住这厮！', 2.68, 'guanyu'),
    mk('zf_vs_gy_05', '张飞', 'zhangfei', '哈哈，二哥这一刀当真漂亮！', 2.57, 'guanyu'),
    mk('zf_vs_gy_06', '张飞', 'zhangfei', '二哥，咱们左右夹击，看看这吕布如何招架！', 3.52, 'lubu'),
    mk('zf_vs_gy_07', '张飞', 'zhangfei', '二哥不必管俺，先顾好自己！', 2.26, 'guanyu'),
    mk('zf_vs_zy_01', '张飞', 'zhangfei', '子龙，好样的！', 1.26, 'zhaoyun'),
    mk('zf_vs_zy_02', '张飞', 'zhangfei', '今日又能并肩杀敌了！', 1.75, 'zhaoyun'),
    mk('zf_vs_zy_03', '张飞', 'zhangfei', '好枪法！这枪使得漂亮！', 2.14, 'zhaoyun'),
    mk('zf_vs_zy_04', '张飞', 'zhangfei', '子龙，你来得正好，咱们一同杀敌！', 2.76, 'zhaoyun'),
    mk('zf_vs_zy_05', '张飞', 'zhangfei', '好身手，这枪法真是越来越厉害了！', 2.9, 'zhaoyun'),
  ],
};

export const ZHANGLIAO_PACK: HeroPackBuckets = {
  intro: [
    mk('zl_intro_01', '张辽', 'zhangliao', '张辽张文远，报上名来！', 2.41),
    mk('zl_intro_02', '张辽', 'zhangliao', '战场不是逞勇的地方。', 2.0),
    mk('zl_intro_03', '张辽', 'zhangliao', '想活着，就拿出真本事！', 2.35),
    mk('zl_intro_04', '张辽', 'zhangliao', '列阵！不要乱，听我号令！', 2.22),
    mk('zl_intro_05', '张辽', 'zhangliao', '我见过真正的强者，你还得让我看看。', 3.78),
    mk('zl_intro_06', '张辽', 'zhangliao', '既然来了，就别想着轻易离开！', 2.65),
    mk('zl_intro_07', '张辽', 'zhangliao', '好，今日便看看你能走到哪一步！', 3.05),
  ],
  attack: [
    mk('zl_atk_01', '张辽', 'zhangliao', '哼，接招！', 1.31),
    mk('zl_atk_02', '张辽', 'zhangliao', '破阵！', 0.75),
    mk('zl_atk_03', '张辽', 'zhangliao', '破绽！', 0.64),
    mk('zl_atk_04', '张辽', 'zhangliao', '到我了！', 0.84),
    mk('zl_atk_05', '张辽', 'zhangliao', '再来！', 0.56),
    mk('zl_atk_06', '张辽', 'zhangliao', '来得好！', 0.87),
  ],
  skill: [
    mk('zl_skill_01', '张辽', 'zhangliao', '随我冲锋！', 1.11),
    mk('zl_skill_02', '张辽', 'zhangliao', '铁骑出阵！', 1.08),
    mk('zl_skill_03', '张辽', 'zhangliao', '冲破敌阵！', 1.04),
    mk('zl_skill_04', '张辽', 'zhangliao', '挡我者退！', 1.24),
    mk('zl_skill_05', '张辽', 'zhangliao', '千军万马又如何！', 1.72),
    mk('zl_skill_06', '张辽', 'zhangliao', '疾如雷霆！', 1.11),
    mk('zl_skill_07', '张辽', 'zhangliao', '看见我的刀时，已经晚了！', 2.16),
    mk('zl_skill_08', '张辽', 'zhangliao', '逍遥津的威名，可不是说出来的！', 2.57, undefined, 'xiaoyaojin'),
    mk('zl_skill_09', '张辽', 'zhangliao', '不求万人敬畏，只求这一刀不负所行！', 3.75),
    mk('zl_skill_10', '张辽', 'zhangliao', '此战就在这里分出胜负！', 2.32),
  ],
  parry: [
    mk('zl_parry_01', '张辽', 'zhangliao', '太慢了！', 0.96),
    mk('zl_parry_02', '张辽', 'zhangliao', '这点力度还不够！', 1.74),
    mk('zl_parry_03', '张辽', 'zhangliao', '攻势已尽！', 1.0),
    mk('zl_parry_04', '张辽', 'zhangliao', '该我了！', 0.72),
    mk('zl_parry_05', '张辽', 'zhangliao', '你胜不了我！', 1.03),
    mk('zl_parry_06', '张辽', 'zhangliao', '总算有些本事！', 1.23),
    mk('zl_parry_07', '张辽', 'zhangliao', '竟能挡下这一击？', 1.57),
  ],
  hurt: [
    mk('zl_hurt_01', '张辽', 'zhangliao', '好大的力气！', 1.32),
    mk('zl_hurt_02', '张辽', 'zhangliao', '竟被逼到这一步！', 1.47),
    mk('zl_hurt_03', '张辽', 'zhangliao', '还没结束！', 1.01),
    mk('zl_hurt_04', '张辽', 'zhangliao', '看来不能再有所保留了！', 2.25),
    mk('zl_hurt_05', '张辽', 'zhangliao', '很好，你终于认真起来了！', 2.51),
    mk('zl_hurt_06', '张辽', 'zhangliao', '我张辽还没有倒下！', 2.39),
  ],
  army: [
    mk('zl_army_01', '张辽', 'zhangliao', '前军稳住，不要被敌阵冲散！', 2.16),
    mk('zl_army_02', '张辽', 'zhangliao', '全军向前，压住他们！', 1.8),
    mk('zl_army_03', '张辽', 'zhangliao', '就是现在，击穿他们的阵线！', 2.2),
    mk('zl_army_04', '张辽', 'zhangliao', '不要慌乱，相互掩护！', 1.62),
    mk('zl_army_05', '张辽', 'zhangliao', '列阵迎敌，长枪准备！', 1.94),
    mk('zl_army_06', '张辽', 'zhangliao', '保持阵形，不许追得太远！', 1.99),
    mk('zl_army_07', '张辽', 'zhangliao', '收拢兵力，重新列阵！', 1.8),
    mk('zl_army_08', '张辽', 'zhangliao', '侧翼有破绽，随我突入！', 1.85),
    mk('zl_army_09', '张辽', 'zhangliao', '战场已经变了，所有人跟上我的判断！', 2.92),
    mk('zl_army_10', '张辽', 'zhangliao', '他们已经乱了，不要给他们喘息的机会！', 2.75),
    mk('zl_army_11', '张辽', 'zhangliao', '找到他们的主将了，随我直取中军！', 2.72),
    mk('zl_army_12', '张辽', 'zhangliao', '不要停，从侧翼杀出去！', 1.97),
    mk('zl_army_13', '张辽', 'zhangliao', '收拢队伍，准备下一轮冲击！', 2.28),
    mk('zl_army_14', '张辽', 'zhangliao', '不要给他们重新振作的机会！', 2.03),
  ],
  lowhp: [
    mk('zl_low_01', '张辽', 'zhangliao', '看来得稍微认真一些了。', 2.31),
    mk('zl_low_02', '张辽', 'zhangliao', '不能再拖下去了！', 1.31),
    mk('zl_low_03', '张辽', 'zhangliao', '只要还能握刀，我就不会退！', 2.28),
  ],
  victory: [
    mk('zl_win_01', '张辽', 'zhangliao', '战事已了。', 1.95),
    mk('zl_win_02', '张辽', 'zhangliao', '不要追得太远，谨防有诈！', 2.16),
    mk('zl_win_03', '张辽', 'zhangliao', '整顿军阵，清点伤亡。', 1.99),
  ],
  defeat: [
    mk('zl_def_01', '张辽', 'zhangliao', '是我技不如人。', 2.05),
    mk('zl_def_02', '张辽', 'zhangliao', '今日一败，我记下了。', 2.02),
    mk('zl_def_03', '张辽', 'zhangliao', '你确实有资格站在这里。', 1.93),
    mk('zl_def_04', '张辽', 'zhangliao', '胜负已分，无需多言。', 2.25),
    mk('zl_def_05', '张辽', 'zhangliao', '若有来日，再战！', 2.25),
  ],
  banter: [
    mk('zl_vs_gy_01', '张辽', 'zhangliao', '你的刀，果然名不虚传！', 2.12, 'guanyu'),
    mk('zl_vs_gy_02', '张辽', 'zhangliao', '好一个关云长！', 1.37, 'guanyu'),
    mk('zl_vs_gy_03', '张辽', 'zhangliao', '天下竟有如此刀法！', 1.86, 'guanyu'),
    mk('zl_vs_gy_04', '张辽', 'zhangliao', '若有机会，倒真想与你痛快一战！', 2.82, 'guanyu'),
    mk('zl_vs_lb_01', '张辽', 'zhangliao', '温侯，没想到会在这里再见。', 3.0, 'lubu'),
    mk('zl_vs_lb_02', '张辽', 'zhangliao', '昔日帐下听命，如今各为其主！', 3.2, 'lubu'),
    mk('zl_vs_lb_03', '张辽', 'zhangliao', '即便是你，也不能让我退后！', 2.37, 'lubu'),
    mk('zl_vs_lb_04', '张辽', 'zhangliao', '今日的胜负，就在此刻了！', 2.03, 'lubu'),
    mk('zl_vs_lb_05', '张辽', 'zhangliao', '我曾追随你的勇武……', 1.63, 'lubu'),
    mk('zl_vs_zf_01', '张辽', 'zhangliao', '好大的力气，但招式未免太急了！', 2.89, 'zhangfei'),
    mk('zl_vs_zf_02', '张辽', 'zhangliao', '这股蛮力，倒不能小看！', 2.07, 'zhangfei'),
    mk('zl_vs_zf_03', '张辽', 'zhangliao', '声势惊人，可惜还不够！', 2.33, 'zhangfei'),
    mk('zl_vs_zf_04', '张辽', 'zhangliao', '还要继续吗？我可不会手下留情！', 2.52, 'zhangfei'),
    mk('zl_vs_zy_01', '张辽', 'zhangliao', '银枪白马，你就是赵子龙？', 2.64, 'zhaoyun'),
    mk('zl_vs_zy_02', '张辽', 'zhangliao', '好快的枪！', 1.04, 'zhaoyun'),
    mk('zl_vs_zy_03', '张辽', 'zhangliao', '速度不错，但还差一点！', 1.93, 'zhaoyun'),
    mk('zl_vs_zy_04', '张辽', 'zhangliao', '漂亮，这一下确实出乎我的意料！', 2.66, 'zhaoyun'),
    mk('zl_vs_zy_05', '张辽', 'zhangliao', '别倒下，我还想见识你的全部本领！', 2.84, 'zhaoyun'),
  ],
};

export const MACHAO_PACK: HeroPackBuckets = {
  intro: [
    mk('mc_intro_01', '马超', 'machao', '西凉锦马超在此，谁敢接我一枪！', 3.26),
    mk('mc_intro_02', '马超', 'machao', '银枪白马，锦袍玉狮——马孟起，来取你性命！', 4.7),
    mk('mc_intro_03', '马超', 'machao', '曹贼，你杀我全家，今日可敢出阵？', 3.12),
    mk('mc_intro_04', '马超', 'machao', '西凉铁骑已至，挡者，死。', 2.59),
    mk('mc_intro_05', '马超', 'machao', '我这条枪，专破中原名将。', 2.64),
    mk('mc_intro_06', '马超', 'machao', '让开。我不想杀无名之辈。', 2.61),
  ],
  attack: [
    mk('mc_atk_01', '马超', 'machao', '曹贼，拿命来！', 1.16),
    mk('mc_atk_02', '马超', 'machao', '破！', 0.34),
    mk('mc_atk_03', '马超', 'machao', '这一枪，够不够快？', 2.0),
    mk('mc_atk_04', '马超', 'machao', '让开！', 0.4),
    mk('mc_atk_05', '马超', 'machao', '你还差得远！', 1.05),
    mk('mc_atk_06', '马超', 'machao', '西凉枪，见血！', 1.27),
  ],
  skill: [
    mk('mc_skill_01', '马超', 'machao', '银狮踏雪，千军辟易！', 1.78),
    mk('mc_skill_02', '马超', 'machao', '神威天将军——枪出如龙！', 2.14),
    mk('mc_skill_03', '马超', 'machao', '这一枪，替我马家二百口讨债！', 3.5),
    mk('mc_skill_04', '马超', 'machao', '西凉铁骑，随我破阵！', 2.08),
    mk('mc_skill_05', '马超', 'machao', '曹贼，我看你往哪里逃！', 2.0),
    mk('mc_skill_06', '马超', 'machao', '枪锋所至，万甲皆破！', 1.6),
  ],
  parry: [
    mk('mc_parry_01', '马超', 'machao', '哼，就这点本事？', 1.39),
    mk('mc_parry_02', '马超', 'machao', '看穿了！', 0.73),
    mk('mc_parry_03', '马超', 'machao', '太慢！', 0.58),
    mk('mc_parry_04', '马超', 'machao', '还给你！', 0.65),
  ],
  hurt: [
    mk('mc_hurt_01', '马超', 'machao', '你竟能伤我？', 0.93),
    mk('mc_hurt_02', '马超', 'machao', '这点伤，还不够！', 1.58),
    mk('mc_hurt_03', '马超', 'machao', '我西凉男儿，死战不退！', 2.26),
    mk('mc_hurt_04', '马超', 'machao', '你激怒我了！', 1.02),
  ],
  army: [
    mk('mc_army_01', '马超', 'machao', '西凉铁骑，列阵！', 1.48),
    mk('mc_army_02', '马超', 'machao', '随我冲阵，踏碎他们！', 1.73),
    mk('mc_army_03', '马超', 'machao', '不要恋战，直取中军！', 1.99),
    mk('mc_army_04', '马超', 'machao', '骑射压制，别让他们靠近！', 1.99),
    mk('mc_army_05', '马超', 'machao', '稳住阵脚，不许乱！', 1.76),
    mk('mc_army_06', '马超', 'machao', '曹军已乱，追！', 0.79),
  ],
  lowhp: [
    mk('mc_low_01', '马超', 'machao', '我马孟起，绝不会倒在这里！', 2.44),
    mk('mc_low_02', '马超', 'machao', '还有一口气……就还能战！', 2.55),
    mk('mc_low_03', '马超', 'machao', '马家……不能断在我手里……', 2.56),
  ],
  victory: [
    mk('mc_win_01', '马超', 'machao', '曹贼，你也有今天！', 1.93),
    mk('mc_win_02', '马超', 'machao', '割须弃袍，不过如此。', 1.97),
    mk('mc_win_03', '马超', 'machao', '这一仗，算我替马家收回一点利息。', 3.42),
  ],
  defeat: [
    mk('mc_def_01', '马超', 'machao', '我不甘心……', 1.72),
    mk('mc_def_02', '马超', 'machao', '马家二百口……我对不起你们……', 4.32),
    mk('mc_def_03', '马超', 'machao', '西凉……不会亡。', 1.87),
  ],
  banter: [
    mk('mc_vs_xc_01', '马超', 'machao', '许褚，虎痴之名，今日可敢与我决一死战？', 4.69, 'xuchu'),
    mk('mc_vs_xc_02', '马超', 'machao', '你那双眼睛，倒是有点胆气。', 2.47, 'xuchu'),
    mk('mc_vs_xc_03', '马超', 'machao', '裸衣战马超——来吧，让我看看你有多大胆！', 4.14, 'xuchu'),
    mk('mc_vs_lb_01', '马超', 'machao', '温侯，天下第一之名，今日归我。', 2.92, 'lubu'),
    mk('mc_vs_lb_02', '马超', 'machao', '你的画戟，比我的枪如何？', 2.1, 'lubu'),
    mk('mc_vs_gy_01', '马超', 'machao', '关云长，你的刀重，我的枪快。', 2.67, 'guanyu'),
    mk('mc_vs_gy_02', '马超', 'machao', '都说你义薄云天，今日各为其主。', 3.1, 'guanyu'),
    mk('mc_vs_zf_01', '马超', 'machao', '燕人张飞？来，接我三枪！', 3.07, 'zhangfei'),
    mk('mc_vs_zy_01', '马超', 'machao', '赵子龙，银枪白马，你我不妨比比快。', 3.13, 'zhaoyun'),
  ],
};

export const NEW_HERO_PACKS: Record<'lubu' | 'zhangfei' | 'zhangliao' | 'machao', HeroPackBuckets> = {
  lubu: LUBU_PACK,
  zhangfei: ZHANGFEI_PACK,
  zhangliao: ZHANGLIAO_PACK,
  machao: MACHAO_PACK,
};

export function isNewVoicedHero(id: string): id is 'lubu' | 'zhangfei' | 'zhangliao' | 'machao' {
  return id === 'lubu' || id === 'zhangfei' || id === 'zhangliao' || id === 'machao';
}
