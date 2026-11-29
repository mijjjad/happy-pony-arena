#!/usr/bin/env node
/**
 * Curate real meme samples into public/sfx/real/ and build public/manifest.json.
 *
 * Sources are fetched from GitHub by fetch-sources.sh into .sources/ (gitignored).
 * Every clip keeps its provenance: source repo, licence, original path, and a
 * risk flag. Music-based memes are deliberately EXCLUDED — a 3-second SFX is
 * essentially never fingerprinted by Content ID, a song excerpt is.
 *
 *   node curate.mjs            # copy + write manifest
 *   node curate.mjs --dry      # report only, write nothing
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)));
const SRC = path.join(ROOT, '.sources');
const REAL_DIR = path.join(ROOT, 'public/sfx/real');
const SYNTH_JSON = path.join(ROOT, 'public/synth.json');
const MANIFEST = path.join(ROOT, 'public/manifest.json');
const DRY = process.argv.includes('--dry');

/* ------------------------------------------------------------------ */
/* Where each pack came from, and under what licence                    */
/* ------------------------------------------------------------------ */

const PACKS = {
  fdroid: { dir: 'THEbluefirestudios_memeboard-fdroid/app/src/main/res/raw', repo: 'THEbluefirestudios/memeboard-fdroid', license: 'MIT', url: 'https://github.com/THEbluefirestudios/memeboard-fdroid' },
  avt: { dir: 'AVTAVANTTOUT2_meme-sound-effects/tracks', repo: 'AVTAVANTTOUT2/meme-sound-effects', license: 'no license stated', url: 'https://github.com/AVTAVANTTOUT2/meme-sound-effects' },
  deck: { dir: 'Samifaisal54_MemeDeck/app/src/main/res/raw', repo: 'Samifaisal54/MemeDeck', license: 'no license stated', url: 'https://github.com/Samifaisal54/MemeDeck' },
  cc0: { dir: 'cc0-brainrot', repo: 'balaboom123/awesome-italian-brainrot', license: 'CC0-1.0', url: 'https://github.com/balaboom123/awesome-italian-brainrot' },
  onion: { dir: 'onion-board', repo: 'Onion-Alien/onion-board', license: 'GPL-3.0', url: 'https://github.com/Onion-Alien/onion-board' },
  womp: { dir: 'AryaanSheth_womp-womp/assets', repo: 'AryaanSheth/womp-womp', license: 'MIT', url: 'https://github.com/AryaanSheth/womp-womp' },
  oof: { dir: 'Burkino_roblox-return-oof-sound/src', repo: 'Burkino/roblox-return-oof-sound', license: 'Unlicense', url: 'https://github.com/Burkino/roblox-return-oof-sound' },
  vine: { dir: 'mearnest-dev_Vine-Boom-Plugin/addons/vine_boom/assets', repo: 'mearnest-dev/Vine-Boom-Plugin', license: 'MIT', url: 'https://github.com/mearnest-dev/Vine-Boom-Plugin' },
  villager: { dir: 'mc-villager-dork', repo: 'DorkMurderer/MinecraftVillagerSounds', license: 'no license stated', url: 'https://github.com/DorkMurderer/MinecraftVillagerSounds' },
  bruh2: { dir: 'bruh-packs/pedroka', repo: 'pedroka-dev/Bruh-Sound-Effect-Exception', license: 'MIT', url: 'https://github.com/pedroka-dev/Bruh-Sound-Effect-Exception' },
  bruh1: { dir: 'bruh-packs/boingo', repo: 'boingo-00/bruh', license: 'MIT', url: 'https://github.com/boingo-00/bruh' },
};

/* ------------------------------------------------------------------ */
/* The curation table. `db` is the level it should sit at in your mix.  */
/* ------------------------------------------------------------------ */

const C = []; // collected below by group
const add = (cat, catZh, rows) => rows.forEach((r) => C.push({ cat, catZh, ...r }));

/* --- A · punctuation & stingers: the sounds that never date --------- */
add('punct', '标点/重锤', [
  { out: 'vine-boom.mp3', src: 'fdroid:vine_boom.mp3', tier: 'A', name: 'Vine Boom', nameZh: '低音爆（真采样）', db: '−6 dB',
    use: 'The freeze-frame punchline. The single most recognizable cue on the internet — one per clip, on the freeze, then hold the silence.',
    useZh: '定格笑点。全网辨识度最高的一记。一个片段一次，压在定格上，然后让安静待着。' },
  { out: 'vine-boom-alt.mp3', src: 'vine:vine-boom sfx.mp3', tier: 'A', name: 'Vine Boom (alt take)', nameZh: '低音爆（另一版本）', db: '−6 dB',
    use: 'A second, longer take of the same boom. Use one or the other consistently so it becomes your signature.',
    useZh: '同一个 boom 的另一版（更长）。固定用其中一个，它才会变成你的招牌。' },
  { out: 'airhorn.mp3', src: 'onion:horn.mp3', tier: 'A', name: 'Airhorn', nameZh: '气喇叭', db: '−6 dB',
    use: 'A win you earned on camera. Once per video. Three in a row is 2013 MLG and reads as dated instantly.',
    useZh: '镜头前真赢下来的胜利。每条一次。连放三遍就是 2013 MLG 味，立刻显老。' },
  { out: 'sad-trombone.mp3', src: 'womp:trombone.wav', tier: 'A', name: 'Sad trombone', nameZh: '悲伤长号', db: '−9 dB',
    use: 'A slow, embarrassing failure over a 60% replay. Do not stack it with crickets and a crowd aww — pick one.',
    useZh: '盖在 60% 慢放上的"慢慢丢脸"。不要和蟋蟀、观众叹息三连——选一个。' },
  { out: 'boo-womp.mp3', src: 'avt:06_boo-womp.mp3', tier: 'A', name: 'Womp womp', nameZh: 'womp womp', db: '−10 dB',
    use: 'A small failure you are not even mad about. Stay deadpan; if you laugh over it, it dies.',
    useZh: '你都没生气的小失败。全程冷脸；你一盖着它笑就废了。' },
  { out: 'rimshot.mp3', src: 'onion:rimshot.mp3', tier: 'A', name: 'Rimshot (ba-dum tss)', nameZh: '鼓边收尾', db: '−11 dB',
    use: 'After your own bad joke. It tells the audience the joke was on purpose.',
    useZh: '你自己讲了个烂梗之后。它等于告诉观众"这个梗是我故意的"。' },
  { out: 'bass-drop.mp3', src: 'avt:04_bass_drop.mp3', tier: 'A', name: 'Bass drop', nameZh: '低音下坠', db: '−7 dB',
    use: 'The frame before the chaos starts: a push, a 1v4, opening the loadout you are committed to.',
    useZh: '混乱开始前的那一帧：一次推进、一个 1v4、亮出你豁出去的配装。' },
  { out: 'buzzer.mp3', src: 'onion:buzzer.mp3', tier: 'A', name: 'Wrong-answer buzzer', nameZh: '错误蜂鸣', db: '−9 dB',
    use: 'After you admit a mistake out loud. Never before the admission.',
    useZh: '你大声承认失误之后。绝不放在承认之前。' },
  { out: 'boom.mp3', src: 'onion:boom.mp3', tier: 'A', name: 'Explosion boom', nameZh: '爆炸重击', db: '−7 dB',
    use: 'Chapter slams and cold-open hits. Cheaper than an impact hit with a white flash.',
    useZh: '章节重击和冷开场。比"重击+白闪"更省。' },
  { out: 'edp-bell.mp3', src: 'avt:10_edp_bell.mp3', tier: 'A', name: 'EDP bell', nameZh: 'EDP 铃', db: '−10 dB',
    use: 'A dramatic "we need to talk" beat: reading a patch note, opening the ranking page.',
    useZh: '"我们得谈谈"式的戏剧节拍：念更新公告、打开排名页。' },
  { out: 'undertaker-bell.mp3', src: 'deck:undertakersbell.mp3', tier: 'A', name: "Undertaker's bell", nameZh: '丧钟', db: '−8 dB',
    use: 'A streak, a run, or a whole weekend dies. One strike, then 2 s of held footage with no commentary.',
    useZh: '一段连胜、一次冲分、或整个周末"死了"。敲一记，然后画面停 2 秒不说话。' },
  { out: 'alarm.mp3', src: 'avt:02_alarm.mp3', tier: 'A', name: 'Alarm', nameZh: '警报', db: '−11 dB',
    use: 'The moment you realize the circle is closing on the wrong side, or the enemy is behind you.',
    useZh: '意识到缩圈缩错边、或者敌人在你身后的一刻。' },
  { out: 'zelda-bell.mp3', src: 'avt:37_zelda_majoras_mask_bell_sound.mp3', tier: 'A', name: 'Zelda bell', nameZh: '塞尔达铃', db: '−12 dB',
    use: 'A quiet "something is wrong here" beat. Works under a slow zoom on a suspicious teammate.',
    useZh: '安静的"这里不对劲"。配可疑队友的缓慢推镜很好用。' },
  { out: 'clap.mp3', src: 'onion:clap.mp3', tier: 'A', name: 'Applause', nameZh: '鼓掌', db: '−12 dB',
    use: 'Genuine respect for a play — yours or an opponent\'s. Keep it short and quiet or it becomes sarcasm.',
    useZh: '对一个操作的真心佩服（你的或对手的）。要短、要小声，否则就变成讽刺。' },
]);

/* --- A · game-native: the layer shooter audiences feel physically ---- */
add('game', '游戏原生', [
  { out: 'roblox-oof.ogg', src: 'oof:ouch.ogg', tier: 'A', name: 'Roblox oof', nameZh: 'Roblox oof', db: '−8 dB',
    use: 'A dumb, low-energy death. Exactly on the death frame, then 0.5 s of nothing.',
    useZh: '蠢而没力气的死法。正压在死亡帧，然后留 0.5 秒空白。' },
  { out: 'villager-greet.mp3', src: 'villager:mc-greet.mp3', tier: 'A', name: 'Villager hmm (greeting)', nameZh: '村民"嗯"（打招呼）', db: '−10 dB',
    use: 'Deadpan judgement of a loadout, a teammate, or an update. Freeze the frame, hold 1 s, cut without commenting.',
    useZh: '冷面审视配装/队友/版本。定格停 1 秒，不评论直接切走。' },
  { out: 'villager-annoyed.mp3', src: 'villager:mc-annoyed.mp3', tier: 'A', name: 'Villager hmm (annoyed)', nameZh: '村民"嗯"（不耐烦）', db: '−10 dB',
    use: 'The version with an attitude — a nerf, a camper, a teammate who did nothing all match.',
    useZh: '带态度的版本：削弱、蹲点、一整局啥也没干的队友。' },
  { out: 'villager-happy.mp3', src: 'villager:mc-happy.mp3', tier: 'A', name: 'Villager hmm (happy)', nameZh: '村民"嗯"（开心）', db: '−10 dB',
    use: 'Satisfied hmm for a plan that actually worked. Alternate with the other takes so a repeating bit never sounds stuck.',
    useZh: '计划真奏效时那声满意的"嗯"。和其他版本交替用，重复段落才不会像卡带。' },
  { out: 'villager-ouch.mp3', src: 'villager:mc-ouch.mp3', tier: 'A', name: 'Villager ouch', nameZh: '村民 ouch', db: '−10 dB',
    use: 'Taking a hit you walked into on purpose. Pair with your own flinch, not with a scream cue.',
    useZh: '自己撞上去挨的那一下。配你自己的抽气，不要配尖叫音效。' },
  { out: 'among-us-reveal.mp3', src: 'deck:amongusrolerevealsound.mp3', tier: 'A', name: 'Impostor reveal', nameZh: '内鬼揭晓', db: '−9 dB',
    use: 'The frame you find out who the traitor is — a camper, a hacker, the teammate who left.',
    useZh: '发现"内鬼"那一帧：蹲点的、开挂的、跑路的队友。' },
  { out: 'fnaf-scare.mp3', src: 'fdroid:fnaf.mp3', tier: 'B', name: 'Jumpscare', nameZh: '惊吓尖啸', db: '−10 dB',
    use: 'One per video maximum, on a genuine surprise. Use it twice and it becomes background noise.',
    useZh: '每条最多一次，用在真的被吓到的地方。用两次就成了背景噪音。' },
]);

/* --- A · crowd beds -------------------------------------------------- */
add('crowd', '人群', [
  { out: 'kids-yay.mp3', src: 'deck:kidssayingyaysoundeffect3.mp3', tier: 'A', name: 'Kids cheering', nameZh: '小孩欢呼', db: '−11 dB',
    use: 'A warm, slightly pathetic cheer — funnier than a stadium roar for a small win. Layer under your voice.',
    useZh: '温暖又有点可怜的欢呼——小胜利时比体育场咆哮好笑。垫在你人声下面。' },
  { out: 'crowd-ambience.ogg', src: 'onion:crowd.ogg', tier: 'A', name: 'Crowd ambience', nameZh: '人群底噪', db: '−20 dB',
    use: 'A continuous bed under a "big moment" so the room feels full. Loop it, do not spike it.',
    useZh: '铺在"大场面"下面的连续底噪，让现场听起来是满的。循环用，不要突出来。' },
]);

/* --- B · meme voice lines (this is where recognizability lives) ------ */
add('voicememe', '梗口播', [
  { out: 'six-seven.mp3', src: 'fdroid:six_seven.mp3', tier: 'B', name: 'Six Seven (67)', nameZh: 'Six Seven（67）', db: '−9 dB', risk: 'hot',
    use: 'The current chant meme. Once per video, deadpan or hyped, never twice — the joke is that it is pointless.',
    useZh: '当下最响的齐喊梗。每条一次，冷脸或炸都行，绝不两次——笑点就在于它毫无意义。' },
  { out: 'bruh.mp3', src: 'fdroid:bruh.mp3', tier: 'A', name: 'Bruh', nameZh: 'Bruh', db: '−10 dB',
    use: 'Flat, no energy, for a mistake too boring to deserve a reaction. Never louder than your own voice.',
    useZh: '平、冷、没情绪，给"无聊到不值得反应"的失误。音量绝不超过你自己的人声。' },
  { out: 'emotional-damage.mp3', src: 'deck:emotionaldamage.mp3', tier: 'A', name: 'Emotional damage', nameZh: '精神伤害', db: '−9 dB',
    use: 'After a loss that hurt personally. Deadpan delivery only; if you laugh, it stops working.',
    useZh: '一次伤到自尊的失败之后。只能冷面用；你一笑就失效。' },
  { out: 'anime-wow.mp3', src: 'deck:wowsoundeffect.mp3', tier: 'A', name: 'Anime wow', nameZh: '动漫 wow', db: '−11 dB',
    use: 'Genuine amazement at a shot you did not expect. Best on a slow-motion replay.',
    useZh: '对没预料到的一枪真心惊叹。配慢放回放最好。' },
  { out: 'rizz.mp3', src: 'fdroid:rizz.mp3', tier: 'B', name: 'Rizz', nameZh: 'Rizz', db: '−11 dB',
    use: 'When you talk your way out of something, or a smooth rotation saves you. Pair with on-screen text.',
    useZh: '你靠嘴皮子蒙混过关，或一次丝滑转点救了你。配屏幕文字。' },
  { out: 'fahhh.mp3', src: 'fdroid:fah.mp3', tier: 'A', name: 'FAHHH', nameZh: 'FAHHH', db: '−8 dB',
    use: 'The loud disbelief scream. Use it at your own peak volume, once or twice per video.',
    useZh: '大声的不敢置信尖叫。用在你自己的音量峰值，每条一到两次。' },
  { out: 'hehehe-haw.mp3', src: 'avt:17_heheheha.mp3', tier: 'B', name: 'Hehehe haw', nameZh: '嘿嘿嘿豪（goofy 笑）', db: '−12 dB',
    use: 'The mocking goofy laugh. Self-directed only — aimed at another player it reads as toxic.',
    useZh: '嘲讽式 goofy 笑。只用于自嘲——对着别人用会显得有毒。' },
  { out: 'what-the-hell-boy.mp3', src: 'avt:07_boy_what_the_hell_boy.mp3', tier: 'A', name: 'Boy, what the hell boy', nameZh: 'Boy what the hell boy', db: '−10 dB',
    use: 'An inexplicable decision by you or the game. Cut away within 1.5 s, do not explain.',
    useZh: '你或游戏做出的无法理解的决定。1.5 秒内切走，不要解释。' },
  { out: 'what-the-hell-oh-ma-gawd.mp3', src: 'avt:34_what_the_hell_oh_ma_gawd.mp3', tier: 'A', name: 'What the hell, oh ma gawd', nameZh: 'What the hell oh ma gawd', db: '−9 dB',
    use: 'Escalation of the above — two beats of disbelief instead of one.',
    useZh: '上一条的升级版——两拍不敢置信而不是一拍。' },
  { out: 'omg-bruh-oh-hell-nah.mp3', src: 'avt:23_omg_bruh_oh_hell_nah_man_wtf_man.mp3', tier: 'A', name: 'OMG bruh, oh hell nah', nameZh: 'OMG bruh oh hell nah', db: '−9 dB',
    use: 'Refusing a situation: a 1v4, a camper in the last circle, a spawn that should be illegal.',
    useZh: '拒绝某个局面：1v4、最后圈里的蹲点、离谱的出生点。' },
  { out: 'oh-my-god-bro.mp3', src: 'deck:ohmygodbroohhellnahman.mp3', tier: 'A', name: 'Oh my god bro, oh hell nah', nameZh: 'Oh my god bro', db: '−9 dB',
    use: 'Same family as above; keep only one of the two in a video or it sounds like a soundboard dump.',
    useZh: '同上系列；一条视频里只用其中一个，否则听起来像在倒音效库。' },
  { out: 'quandale-wassup.mp3', src: 'avt:26_quandale_dingle_wassup.mp3', tier: 'B', name: 'Quandale Dingle wassup', nameZh: 'Quandale Dingle wassup', db: '−11 dB',
    use: 'Absurd greeting for an absurd moment — a glitch, a weird spawn, a nonsense kill.',
    useZh: '给荒谬 moment 的荒谬问候：穿模、怪出生点、莫名其妙的击杀。' },
  { out: 'yeet.mp3', src: 'avt:36_yeet.mp3', tier: 'A', name: 'Yeet', nameZh: 'Yeet', db: '−11 dB',
    use: 'On the frame something gets thrown away: your weapon, your position, your lead.',
    useZh: '有东西被"扔出去"那一帧：你的枪、你的位置、你的领先。' },
  { out: 'gah-dayum.mp3', src: 'avt:15_gah_dayum.mp3', tier: 'A', name: 'Gah dayum', nameZh: 'Gah dayum', db: '−10 dB',
    use: 'Impressed-and-annoyed at the same time. Good for an opponent\'s genuinely good shot.',
    useZh: '又佩服又难受。适合对手真的打得漂亮的一枪。' },
  { out: 'nah-nah-nah-now.mp3', src: 'avt:21_nah_nah_nahnah_now.mp3', tier: 'A', name: 'Nah nah nah, now', nameZh: 'Nah nah nah now', db: '−11 dB',
    use: 'Catching yourself before a bad decision — the audible version of a plan change.',
    useZh: '在做出坏决定前抓住自己——"改变计划"的声音版。' },
  { out: 'eh-eh-ehh.mp3', src: 'avt:11_eh_eh_ehh.mp3', tier: 'A', name: 'Eh eh ehh', nameZh: 'Eh eh ehh', db: '−12 dB',
    use: 'A dismissive "not even worth reacting to" beat. Very quiet, very short.',
    useZh: '"懒得反应"的一拍。很小声、很短。' },
  { out: 'ah-fade.mp3', src: 'avt:01_ah_fade.mp3', tier: 'A', name: 'Ah… (fade out)', nameZh: '啊…（渐弱）', db: '−11 dB',
    use: 'A death that fades to black — pair with a slow desaturation of the picture.',
    useZh: '渐黑式死亡——配画面缓慢去色。' },
  { out: 'rhaarw.mp3', src: 'avt:28_RHAARW.mp3', tier: 'B', name: 'RHAARW', nameZh: 'RHAARW', db: '−9 dB',
    use: 'Pure animal aggression. Best on a push you committed to before thinking.',
    useZh: '纯野兽式攻击性。配"没想就冲"的那次推进最好。' },
  { out: 'woooeah-baby.mp3', src: 'avt:35_WOOOOO_YEAH_BABY.mp3', tier: 'B', name: 'WOOOOO yeah baby', nameZh: 'WOOOOO yeah baby', db: '−8 dB',
    use: 'Over-the-top celebration for a small win. Irony only works if your face stays dead.',
    useZh: '对小胜利的夸张庆祝。只有你面无表情，反讽才成立。' },
  { out: 'nerd-emoji.mp3', src: 'avt:22_nerd_emoji.mp3', tier: 'B', name: 'Nerd emoji', nameZh: 'Nerd emoji', db: '−12 dB',
    use: 'When you do something technically correct and extremely uncool — a perfect stat readout.',
    useZh: '你做了一件技术上完全正确但极不帅的事——比如念出精确数据。' },
  { out: 'get-out.mp3', src: 'fdroid:get_out.mp3', tier: 'A', name: 'Get out', nameZh: 'Get out', db: '−10 dB',
    use: 'Disbelief at a shot that should not have landed. Also works for kicking a camper out of your head.',
    useZh: '对"不该命中"的一枪的不敢置信。也适合把蹲点的人从你脑子里赶出去。' },
  { out: 'dial-up.mp3', src: 'fdroid:dial_up.mp3', tier: 'A', name: 'Dial-up modem', nameZh: '拨号上网音', db: '−13 dB',
    use: 'Your brain buffering: a loading screen, a long pause before a bad decision, lag.',
    useZh: '你的大脑在缓冲：读条、坏决定前的长停顿、卡顿。' },
  { out: 'yo-phone-linging.mp3', src: 'fdroid:yo_phone_linging.mp3', tier: 'B', name: 'Yo phone linging', nameZh: 'Yo phone linging', db: '−11 dB',
    use: 'Something demands attention right now — the circle, the timer, an enemy on your six.',
    useZh: '有东西现在必须处理：缩圈、倒计时、身后的敌人。' },
  { out: 'suspend.mp3', src: 'avt:31_suspend.mp3', tier: 'B', name: 'Suspend', nameZh: 'Suspend', db: '−11 dB',
    use: 'The beat after someone says something disqualifying. Freeze the frame, then cut.',
    useZh: '有人说了"该封号"的话之后的那一拍。定格，然后切走。' },
  { out: 'random-beeping.mp3', src: 'avt:27_random_beeping_noises.mp3', tier: 'A', name: 'Random beeping', nameZh: '乱哔声', db: '−14 dB',
    use: 'Censored-speech substitute: bleep out your own Chinese swearing for the English track.',
    useZh: '消音替代：把你中文里的脏话哔掉，给英文轨让位。' },
  { out: 'brain-fart.mp3', src: 'avt:08_brain_fart.mp3', tier: 'B', name: 'Brain fart', nameZh: 'Brain fart', db: '−12 dB',
    use: 'You forgot something obvious mid-fight: no ammo, wrong gun, forgot the circle.',
    useZh: '交火中忘了明显的事：没子弹、拿错枪、忘了缩圈。' },
  { out: 'dolphin-laugh.mp3', src: 'avt:13_flightreacts_dolphin_laugh.mp3', tier: 'B', name: 'Dolphin laugh', nameZh: '海豚笑', db: '−11 dB', risk: 'person',
    use: 'A laugh that is not yours, for a moment too funny to narrate. Real-person clip — keep it short.',
    useZh: '不是你的笑声，用在"好笑得没法解说"的瞬间。真人片段，要短。' },
  { out: 'screaming.mp3', src: 'avt:14_flightreacts_screaming.mp3', tier: 'B', name: 'Screaming', nameZh: '尖叫', db: '−8 dB', risk: 'person',
    use: 'Panic layer when your own take is not loud enough. Never on top of your own scream.',
    useZh: '你自己那条不够炸时的恐慌层。绝不叠在你自己的尖叫上。' },
  { out: 'keemstar-screaming.mp3', src: 'avt:18_keemstar_screaming.mp3', tier: 'B', name: 'Keemstar screaming', nameZh: 'Keemstar 尖叫', db: '−9 dB', risk: 'person',
    use: 'Drama-channel energy for a fake scandal: "the devs nerfed my chest points".',
    useZh: '给假丑闻加"八卦频道"能量："官方削了我的宝箱分"。' },
  { out: 'legalize-nuclear-bombs.mp3', src: 'avt:19_legalize_nuclear_bombs.mp3', tier: 'B', name: 'Legalize nuclear bombs', nameZh: 'Legalize nuclear bombs', db: '−11 dB', risk: 'person',
    use: 'An absurd overreaction to a nerf or a balance change. Works as a cold-open line.',
    useZh: '对削弱/平衡改动的荒谬过度反应。适合当冷开场。' },
  { out: 'max-verstappen.mp3', src: 'fdroid:max_verstrappen.mp3', tier: 'B', name: 'Max Verstappen clip', nameZh: 'Max Verstappen 片段', db: '−11 dB', risk: 'person',
    use: 'For "simply lovely" deadpan after a disaster. Sports-clip energy, keep it under 2 s.',
    useZh: '灾难之后的"simply lovely"冷面。体育片段能量，控制在 2 秒内。' },
  { out: 'kim-jong-goon.mp3', src: 'fdroid:kim_jong_goon.mp3', tier: 'B', name: 'Kim Jong goon', nameZh: 'Kim Jong goon', db: '−12 dB', risk: 'person',
    use: 'Absurdist insert, no context. Use once, never explain it.',
    useZh: '无上下文的抽象插入。用一次，永不解释。' },
  { out: 'five-hundred-cigarettes.mp3', src: 'fdroid:fivehundred_cigarettes.mp3', tier: 'B', name: 'Five hundred cigarettes', nameZh: 'Five hundred cigarettes', db: '−11 dB', risk: 'person',
    use: 'A complaint bit: your loadout, the matchmaking, the trophy system.',
    useZh: '吐槽段落：你的配装、匹配、奖杯系统。' },
  { out: 'mom-kinda-homeless.mp3', src: 'fdroid:my_mom_is_kinda_homeless.mp3', tier: 'B', name: 'My mom is kinda homeless', nameZh: 'My mom is kinda homeless', db: '−12 dB', risk: 'person',
    use: 'Deadpan nonsense for a moment that has no logical explanation.',
    useZh: '冷面胡话，用在毫无逻辑解释的时刻。' },
  { out: 'rip-my-granny.mp3', src: 'fdroid:rip_my_granny.mp3', tier: 'B', name: 'RIP my granny', nameZh: 'RIP my granny', db: '−12 dB', risk: 'person',
    use: 'Mock-funeral for a dead streak or a dead loadout. Pair with the undertaker bell or the gong.',
    useZh: '给死掉的连胜或废掉的配装办假葬礼。配丧钟或锣。' },
  { out: 'chicken-tree.mp3', src: 'fdroid:chicken_tree.mp3', tier: 'B', name: 'Chicken tree', nameZh: 'Chicken tree', db: '−12 dB',
    use: 'Pure absurd insert. Best on a glitch or a physics fail you refuse to comment on.',
    useZh: '纯抽象插入。配你拒绝评论的穿模或物理鬼畜最好。' },
  { out: 'gop-gop-gop.mp3', src: 'fdroid:gopgopgop.mp3', tier: 'B', name: 'Gop gop gop', nameZh: 'Gop gop gop', db: '−13 dB',
    use: 'Fast little rhythm for a quick sequence: three fast cuts, three reloads, three misses.',
    useZh: '给快速连续动作的小节奏：三个快切、三次换弹、三次打空。' },
  { out: 'wait-what-the-hail.mp3', src: 'fdroid:wait_what_the_hail.mp3', tier: 'B', name: 'Wait, what the hail', nameZh: 'Wait what the hail', db: '−11 dB',
    use: 'Interrupting yourself mid-sentence when the game does something unexpected.',
    useZh: '游戏做出意外事情时，你说到一半打断自己。' },
  { out: 'wobbly-wiggly.mp3', src: 'fdroid:wobbly_wiggly.mp3', tier: 'B', name: 'Wobbly wiggly', nameZh: 'Wobbly wiggly', db: '−13 dB',
    use: 'Wobbly cartoon energy for a shaky aim or a jittery camera.',
    useZh: '抖动的卡通能量，配发抖的瞄准或抖动的镜头。' },
  { out: 'ack.mp3', src: 'fdroid:ack.mp3', tier: 'A', name: 'Ack', nameZh: 'Ack', db: '−12 dB',
    use: 'The tiny disgusted noise. Cheaper than a word, faster than a reaction shot.',
    useZh: '那声小小的"恶"。比说一个字便宜，比切反应镜头快。' },
]);

/* --- B · cartoon / absurd ------------------------------------------- */
add('cartoon', '卡通/抽象', [
  { out: 'metal-pipe.mp3', src: 'avt:20_metal_pipe_falling.mp3', tier: 'A', name: 'Metal pipe falling', nameZh: '金属管掉落', db: '−9 dB',
    use: 'Something happened with no explanation. Drop it, say nothing, cut away within 1.5 s.',
    useZh: '发生了完全无法解释的事。扔下管子、一句话别说、1.5 秒内切走。' },
  { out: 'bone-crack.mp3', src: 'fdroid:bone_crack.mp3', tier: 'A', name: 'Bone crack', nameZh: '骨头脆响', db: '−11 dB',
    use: 'Locking in before a clutch, or the sound of a plan breaking. One per video.',
    useZh: '关键局前"进入状态"，或者计划断掉的声音。每条一次。' },
  { out: 'lego-breaking.mp3', src: 'fdroid:lego_breaking.mp3', tier: 'B', name: 'Lego bricks smashing', nameZh: '乐高碎砖', db: '−12 dB',
    use: 'A chaotic pile-up: three deaths in five seconds, a full squad collapsing.',
    useZh: '混乱堆叠：五秒三死、一整队崩盘。' },
  { out: 'spongebob-disappointed.mp3', src: 'avt:29_spongebob_disappointed.mp3', tier: 'A', name: 'SpongeBob disappointed', nameZh: '海绵宝宝失望', db: '−12 dB',
    use: 'Quiet disappointment, no words. Good after a loss you already expected.',
    useZh: '安静的失望，不说话。适合"早就料到"的失败之后。' },
  { out: 'spongebob-disgusting.mp3', src: 'avt:30_spongebob_disgusting.mp3', tier: 'A', name: 'SpongeBob disgusting', nameZh: '海绵宝宝恶心', db: '−12 dB',
    use: 'Reacting to something gross: a pay-to-win loadout, a hacker, a secret nerf.',
    useZh: '对恶心东西的反应：氪金配装、外挂、偷偷削弱。' },
  { out: 'spongebob-fail.mp3', src: 'deck:spongebobfail.mp3', tier: 'A', name: 'SpongeBob fail', nameZh: '海绵宝宝失败', db: '−12 dB',
    use: 'The small-fail sting. Lighter than a sad trombone, so you can use it more often.',
    useZh: '小失败的音效。比悲伤长号轻，所以可以用得更频繁。' },
  { out: 'fart-with-reverb.mp3', src: 'avt:12_fart_with_reverb.mp3', tier: 'B', name: 'Fart with reverb', nameZh: '带混响的屁', db: '−10 dB',
    use: 'Total absurdity, self-directed only. The reverb tail IS the joke — do not cut it short.',
    useZh: '纯抽象，只用于自嘲。混响尾巴就是笑点，别剪短。' },
  { out: 'wet-fart.mp3', src: 'avt:33_wet_fart.mp3', tier: 'B', name: 'Wet fart', nameZh: '湿屁', db: '−11 dB',
    use: 'A landing, a drop, a deflating moment. Short version of the above.',
    useZh: '落地、掉落、泄气的一刻。上面那条的短版。' },
]);

/* --- B · Italian brainrot (CC0 — the cleanest licence in the pile) --- */
add('brainrot', '意大利 brainrot', [
  { out: 'tung-tung-tung-sahur.mp3', src: 'cc0:tung-tung-tung-sahur.mp3', tier: 'B', name: 'Tung Tung Tung Sahur', nameZh: 'Tung Tung Tung Sahur', db: '−9 dB',
    use: 'Three wood knocks for something absurdly serious: an NPC walk, staring at a menu, a teammate doing nothing.',
    useZh: '三下木敲，给"荒谬地严肃"的事：NPC 式走路、盯着菜单、队友全程不动。' },
  { out: 'tralalero-tralala.mp3', src: 'cc0:tralalero-tralala.mp3', tier: 'B', name: 'Tralalero Tralala', nameZh: 'Tralalero Tralala', db: '−11 dB',
    use: 'The shark-in-sneakers anthem. Use as a walk-in for an over-confident push.',
    useZh: '穿球鞋的鲨鱼主题曲。用作"过度自信推进"的入场乐。' },
  { out: 'bombardiro-crocodilo.mp3', src: 'cc0:bombardiro-crocodilo.mp3', tier: 'B', name: 'Bombardiro Crocodilo', nameZh: 'Bombardiro Crocodilo', db: '−10 dB',
    use: 'For an airstrike moment: a grenade, a rocket, a full-team wipe from nowhere.',
    useZh: '给"空袭"时刻：手雷、火箭、莫名其妙团灭对面。' },
  { out: 'brr-brr-patapim.mp3', src: 'cc0:brr-brr-patapim.mp3', tier: 'B', name: 'Brr Brr Patapim', nameZh: 'Brr Brr Patapim', db: '−11 dB',
    use: 'Forest-creature nonsense for a moment that makes no sense. Do not explain it.',
    useZh: '给完全没意义的时刻。不要解释。' },
  { out: 'cappuccino-assassino.mp3', src: 'cc0:cappuccino-assassino.mp3', tier: 'B', name: 'Cappuccino Assassino', nameZh: 'Cappuccino Assassino', db: '−11 dB',
    use: 'A sneaky kill: a flank, a backstab, a ninja defuse.',
    useZh: '阴险的一杀：绕后、背刺、忍者拆弹。' },
  { out: 'chimpanzini-bananini.mp3', src: 'cc0:chimpanzini-bananini.mp3', tier: 'B', name: 'Chimpanzini Bananini', nameZh: 'Chimpanzini Bananini', db: '−11 dB',
    use: 'Silly-monkey energy for a chaotic, low-skill, high-fun moment.',
    useZh: '傻猴子能量，给混乱、技术含量低但很好玩的瞬间。' },
  { out: 'lirili-larila.mp3', src: 'cc0:lirili-larila.mp3', tier: 'B', name: 'Lirili Larila', nameZh: 'Lirili Larila', db: '−12 dB',
    use: 'The elephant-cactus chant. Best as a walking beat for a slow, doomed rotation.',
    useZh: '大象仙人掌咏唱。配"缓慢而注定失败"的转点当步伐节奏。' },
  { out: 'ballerina-cappuccina.mp3', src: 'cc0:ballerina-cappuccina.mp3', tier: 'B', name: 'Ballerina Cappuccina', nameZh: 'Ballerina Cappuccina', db: '−12 dB',
    use: 'Elegant nonsense: a movement so smooth it should not be legal.',
    useZh: '优雅胡话：一次丝滑到不该合法的走位。' },
  { out: 'trippi-troppi.mp3', src: 'cc0:trippi-troppi.mp3', tier: 'B', name: 'Trippi Troppi', nameZh: 'Trippi Troppi', db: '−12 dB',
    use: 'The shrimp-cat. Use for a small creature-like enemy that keeps escaping you.',
    useZh: '虾猫。给那个一直从你手里逃走的小个子敌人。' },
  { out: 'tric-trac-baraboom.mp3', src: 'cc0:tric-trac-baraboom.mp3', tier: 'B', name: 'Tric Trac Baraboom', nameZh: 'Tric Trac Baraboom', db: '−11 dB',
    use: 'The tank-cat march. For a slow, unstoppable advance — walking into a 1v3 on purpose.',
    useZh: '坦克猫进行曲。配"明知是 1v3 还走进去"的缓慢推进。' },
  { out: 'spaghetti-tualetti.mp3', src: 'cc0:spaghetti-tualetti.mp3', tier: 'B', name: 'Spaghetti Tualetti', nameZh: 'Spaghetti Tualetti', db: '−12 dB',
    use: 'Toilet-spaghetti nonsense for a glitch or a UI that makes no sense.',
    useZh: '给穿模或完全看不懂的界面。' },
  { out: 'ganganzeli-trulala.mp3', src: 'cc0:ganganzeli-trulala.mp3', tier: 'B', name: 'Ganganzeli Trulala', nameZh: 'Ganganzeli Trulala', db: '−12 dB',
    use: 'Second-tier brainrot chant — use when the first-tier ones would be too obvious.',
    useZh: '二线 brainrot 咏唱；一线梗太明显时用。' },
  { out: 'boneca-ambalabu.mp3', src: 'cc0:boneca-ambalabu.mp3', tier: 'B', name: 'Boneca Ambalabu', nameZh: 'Boneca Ambalabu', db: '−11 dB',
    use: 'The frog-doll chant. For a moment that is cute and wrong at the same time.',
    useZh: '蛙娃咏唱。配"又可爱又不对劲"的瞬间。' },
  { out: 'bombombini-gusini.mp3', src: 'cc0:bombombini-gusini.mp3', tier: 'B', name: 'Bombombini Gusini', nameZh: 'Bombombini Gusini', db: '−11 dB',
    use: 'The goose-bomber variant — for a second airstrike joke in the same video.',
    useZh: 'bombardiro 的鹅版；同一条视频里第二次空袭笑点用。' },
]);

/* --- update 2026-11-28: real versions of cues that were synth-only -------- */
add('punct', '标点/重锤', [
  { out: 'coin.mp3', src: 'onion:coin.mp3', tier: 'A', name: 'Coin blip (real)', nameZh: '金币音（真采样）', db: '−18 dB',
    use: 'The real coin blip for numbers on screen. More recognizable than a synthesized ding.',
    useZh: '真·金币音，配数字上屏。比合成 ding 更耳熟。' },
  { out: 'drop-thud.mp3', src: 'onion:drop.mp3', tier: 'A', name: 'Drop thud', nameZh: '重物落地', db: '−9 dB',
    use: 'Something heavy landing: a body, a crate, your hopes.',
    useZh: '重物落地：一具尸体、一个箱子、或你的希望。' },
  { out: 'sad-trombone-alt.mp3', src: 'onion:trombone.mp3', tier: 'A', name: 'Sad trombone (alt take)', nameZh: '悲伤长号（另一版）', db: '−9 dB',
    use: 'Second take of the sad trombone. Pick one and stay consistent.',
    useZh: '悲伤长号第二版。固定用一个。' },
  { out: 'hoot.mp3', src: 'onion:hoot.mp3', tier: 'B', name: 'Owl hoot', nameZh: '猫头鹰叫', db: '−12 dB',
    use: 'A sneaky, quiet moment — a flank nobody saw coming.',
    useZh: '没人看见的绕后。' },
  { out: 'laser-pew.mp3', src: 'onion:laser.mp3', tier: 'B', name: 'Laser pew', nameZh: '激光 pew', db: '−13 dB',
    use: 'A pew for the shot that missed by one pixel.',
    useZh: '配差一像素没中的那一枪。' },
]);
add('voicememe', '梗口播', [
  { out: 'oh-my-god.mp3', src: 'fdroid:oh_my_god.mp3', tier: 'A', name: 'Oh my god', nameZh: 'Oh my god', db: '−9 dB',
    use: 'Plain disbelief, no escalation. The quiet cousin of FAHHH.',
    useZh: '平的不敢置信，不升级。FAHHH 的安静表亲。' },
  { out: 'error-buzz.mp3', src: 'deck:error.mp3', tier: 'A', name: 'Error buzz', nameZh: '错误蜂鸣（真采样）', db: '−14 dB',
    use: 'Info beats: a failed queue, a rejected trade, a nerf note on screen.',
    useZh: '信息拍：排队失败、交易被拒、屏幕上的削弱公告。' },
  { out: 'brother-ew.mp3', src: 'deck:brotherewwwwwww.mp3', tier: 'B', name: 'Brother, ew', nameZh: 'Brother ew', db: '−11 dB',
    use: 'A drawn-out disgust for something gross on screen: a paywall popup, a hacker loadout.',
    useZh: '拉长的"呕"，配屏幕上恶心的东西：氪金弹窗、外挂配装。' },
  { out: 'bruh-2.wav', src: 'bruh2:bruhSoundEffect2.wav', tier: 'A', name: 'Bruh #2 (the classic)', nameZh: 'Bruh 二号（经典版）', db: '−10 dB',
    use: 'The flat, dead, Windows-voiced bruh — the original punctuation bruh. Use it when the modern take would feel try-hard.',
    useZh: '平、死、Windows 嗓的经典 bruh，原版标点 bruh。现代版显得用力过猛时用它。' },
  { out: 'bruh-alt.wav', src: 'bruh1:bruh.wav', tier: 'A', name: 'Bruh (alt take)', nameZh: 'Bruh（另一版）', db: '−10 dB',
    use: 'A second bruh take so a repeating bit never sounds like one stuck file.',
    useZh: '第二个 bruh 版本，重复段落才不会像卡带。' },
  { out: 'rizz-alt.mp3', src: 'deck:rizzsoundeffect.mp3', tier: 'B', name: 'Rizz (alt take)', nameZh: 'Rizz（另一版）', db: '−11 dB',
    use: 'The longer rizz take. Pick one and stay consistent.',
    useZh: '更长的 rizz 版本；固定用一个。' },
  { out: 'fahhh-long.mp3', src: 'deck:fahhhhhhhhhhhhhh.mp3', tier: 'A', name: 'FAHHH (long take)', nameZh: 'FAHHH（长版）', db: '−8 dB',
    use: 'The extended scream for a disaster that keeps getting worse. Do not cut the tail.',
    useZh: '灾难持续恶化时的加长尖叫。别剪尾巴。' },
]);

/* ------------------------------------------------------------------ */
/* Deliberately excluded — and why                                      */
/* ------------------------------------------------------------------ */

const EXCLUDED = [
  { files: ['avt:03_bad_to_the_bone.mp3', 'avt:16_goku_ultra_instinct.mp3', 'avt:05_Ben_Salisbury_and_Geoff_Barrow_-_The_Alien.mp3', 'avt:24_piano_riff.mp3', 'avt:09_creepy_piano.mp3', 'avt:25_prowler.mp3', 'fdroid:john_cena.mp3', 'fdroid:galaxy_meme.mp3', 'fdroid:dexter.mp3', 'deck:dextermeme.mp3', 'deck:spidermanmemesong.mp3', 'deck:sadviolin.mp3', 'deck:romanceeeeeeeeeeeeee.mp3', 'deck:tudumtedev.mp3'],
    why: 'Music / song excerpts. Content ID fingerprints melodies, not sound effects — these are the ones that actually get videos claimed or blocked. Use royalty-free music from the YouTube Audio Library instead.' },
  { files: ['deck:bandydaputrbanja.mp3', 'deck:chaloo.mp3', 'deck:jhinkachikajhinkachika.mp3', 'deck:brotherewwwwwww.mp3', 'deck:geyecho.mp3', 'fdroid:gay_echo.mp3'],
    why: 'Region-specific or name-problematic clips that an international PG3D audience will not recognize.' },
  { files: ['sermuns/silence-interrupter: audio/*.ogg', 'Yanxiyimengya/SmithyLegend: .godot/imported/*.oggvorbisstr'],
    why: 'Upstream Git LFS pointers (129 B) and raw Godot Vorbis streams with no Ogg container — neither is playable in a browser. The authentic Minecraft villager set comes from DorkMurderer/MinecraftVillagerSounds instead.' },
];

/* ------------------------------------------------------------------ */
/* run                                                                  */
/* ------------------------------------------------------------------ */

const errors = [];
const copied = [];
for (const e of C) {
  const [packKey, rel] = e.src.split(':');
  const pack = PACKS[packKey];
  if (!pack) { errors.push(`unknown pack "${packKey}" for ${e.out}`); continue; }
  const from = path.join(SRC, pack.dir, rel);
  if (!fs.existsSync(from)) { errors.push(`missing source: ${packKey}:${rel}`); continue; }
  const to = path.join(REAL_DIR, e.out);
  const bytes = fs.statSync(from).size;
  if (bytes < 2048) { errors.push(`suspiciously small (${bytes}B): ${e.out}`); continue; }
  if (!DRY) {
    fs.mkdirSync(REAL_DIR, { recursive: true });
    fs.copyFileSync(from, to);
  }
  copied.push({ ...e, file: `sfx/real/${e.out}`, kb: Math.round(bytes / 1024), source: pack.repo, license: pack.license, url: pack.url, srcPath: rel });
}

const synth = JSON.parse(fs.readFileSync(SYNTH_JSON, 'utf8'));
const voiceDir = path.join(ROOT, 'public/sfx/voice');
const voices = fs.existsSync(voiceDir) ? fs.readdirSync(voiceDir).filter((f) => /\.(mp3|wav|ogg|m4a)$/i.test(f)).sort() : [];

const manifest = {
  generated: new Date().toISOString(),
  counts: { real: copied.length, synth: synth.sfx.length, voice: voices.length },
  sources: PACKS,
  excluded: EXCLUDED,
  real: copied,
  synth: synth.sfx.map((s) => ({ ...s, file: `sfx/synth/${s.id}.wav` })),
  voice: voices.map((f) => ({ file: `sfx/voice/${f}`, id: f.replace(/\.[a-z0-9]+$/i, '') })),
};

if (!DRY) fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2));

const kb = copied.reduce((a, c) => a + c.kb, 0);
console.log(`${DRY ? '[dry] ' : ''}real → public/sfx/real/  ${copied.length} clips, ${(kb / 1024).toFixed(1)} MB`);
const byLic = {};
for (const c of copied) byLic[c.license] = (byLic[c.license] || 0) + 1;
console.log('  licences:', Object.entries(byLic).map(([k, v]) => `${k} ×${v}`).join(' · '));
const byCat = {};
for (const c of copied) byCat[c.cat] = (byCat[c.cat] || 0) + 1;
console.log('  categories:', Object.entries(byCat).map(([k, v]) => `${k} ×${v}`).join(' · '));
console.log(`manifest → public/manifest.json  (real ${copied.length} + synth ${synth.sfx.length} + voice ${voices.length})`);
if (errors.length) { console.log(`\n⚠ ${errors.length} problem(s):`); errors.forEach((e) => console.log('   -', e)); }
else console.log('\n✓ every curated source resolved');
