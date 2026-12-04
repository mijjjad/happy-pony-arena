export type Lang = 'zh' | 'en';

export interface ForgeVowDef {
  id: string;
  icon: string;
  nameZh: string;
  nameEn: string;
  descZh: string;
  descEn: string;
}

export const FORGE_VOW_POOL: ForgeVowDef[] = [
  {
    id: 'anvil_breaker',
    icon: '⚒',
    nameZh: '碎钢重砧之誓',
    nameEn: 'VOW OF THE ANVIL BREAKER',
    descZh: '击碎敌方板甲与砸断敌剑的破坏力提升 +45%',
    descEn: '+45% structural damage to enemy plate armor and sword blades',
  },
  {
    id: 'quicksilver_sinew',
    icon: '⚡',
    nameZh: '疾风腕力之誓',
    nameEn: 'VOW OF QUICKSILVER SINEW',
    descZh: '肌肉发力扭矩 +28%，重兵器起手与变向大幅加快',
    descEn: '+28% muscle torque — swing heavy greatswords with lethal speed',
  },
  {
    id: 'bloodthirsty_edge',
    icon: '🩸',
    nameZh: '饮血寒锋之誓',
    nameEn: 'VOW OF THE CRIMSON THIRST',
    descZh: '每次砍中无甲血肉回复 +9 生命，斩首/断肢额外回复 +20 生命',
    descEn: 'Restore +9 HP on flesh cuts and +20 HP on decapitations',
  },
  {
    id: 'buckler_saint',
    icon: '🛡',
    nameZh: '圣堂拳盾宗师',
    nameEn: 'VOW OF THE IRON BUCKLER',
    descZh: '[E] 副手拳盾弹反窗口扩大 +40%，弹反瞬间震裂敌方随机护甲',
    descEn: '+40% [E] Buckler parry window & shockwave cracks enemy plate',
  },
  {
    id: 'viper_greaves',
    icon: '🐍',
    nameZh: '影袭毒牙胫甲',
    nameEn: 'VOW OF VIPER GREAVES',
    descZh: '闪步距离 +24%、耗体减半，潜身低刺 [Ctrl+右键] 伤害 +35%',
    descEn: '+24% dash speed, -50% dash stamina, +35% crouch-lunge pierce',
  },
  {
    id: 'forge_lung',
    icon: '🔥',
    nameZh: '不灭炉心之誓',
    nameEn: 'VOW OF THE FORGE HEART',
    descZh: '体力恢复速度 +45%，且气竭时不再降低挥剑速度',
    descEn: '+45% Stamina recovery & full swing speed even when exhausted',
  },
  {
    id: 'halbschwert_master',
    icon: '🗡',
    nameZh: '半剑破甲秘传',
    nameEn: 'VOW OF HALBSCHWERT',
    descZh: '[X] 半剑架势突刺无视 40% 板甲减伤，且全姿态暴击伤害 +20%',
    descEn: '[X] Half-sword thrusts pierce 40% plate & +20% all strike damage',
  },
  {
    id: 'executioner_zeal',
    icon: '👑',
    nameZh: '处决连斩狂热',
    nameEn: 'VOW OF THE EXECUTIONER',
    descZh: '每次真弹反自动修复我方剑刃 +25% 耐久，处决斩首线提高至 22% 血量',
    descEn: 'Active Parries repair +25% blade integrity; execute threshold raised to 22%',
  },
];
