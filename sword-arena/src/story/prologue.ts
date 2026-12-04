import type { Shot, Cue } from './cinematic.ts';

/**
 * 序章 · 园中 — the camera drifts through the training courtyard at dusk while
 * the elder brother talks. The shots are deliberately slow and low: the place
 * should feel lived in before anyone swings a stick in it.
 */
export const PROLOGUE_SHOTS: Shot[] = [
  {
    // wide, from outside the gate, looking in
    from: [8.4, 7.0, -13.6],
    to: [3.2, 4.3, -8.6],
    lookFrom: [1.4, 1.9, 0.6],
    lookTo: [2.2, 1.5, -1.4],
    fov: 34,
    fovTo: 40,
    dur: 6.2,
    ease: 'out',
    shake: 0.05,
  },
  {
    // low dolly through the gate
    from: [0.1, 1.28, -19.6],
    to: [0.5, 1.58, -12.6],
    lookFrom: [1.9, 1.5, -2.2],
    lookTo: [2.2, 1.4, -1.4],
    fov: 44,
    fovTo: 40,
    dur: 4.8,
    ease: 'inout',
    shake: 0.03,
  },
  {
    // the pell, raked by the low sun
    from: [5.7, 1.72, -5.9],
    to: [4.1, 1.46, -3.5],
    lookFrom: [2.2, 1.48, -1.4],
    lookTo: [2.2, 1.1, -1.4],
    fov: 40,
    fovTo: 46,
    dur: 4.6,
    ease: 'inout',
    shake: 0.025,
  },
  {
    // up into the plum blossoms
    from: [-3.0, 1.55, -9.6],
    to: [-5.6, 1.75, -8.2],
    lookFrom: [-8.2, 2.1, -5.5],
    lookTo: [-8.2, 2.6, -5.2],
    fov: 44,
    fovTo: 38,
    dur: 4.8,
    ease: 'out',
    shake: 0.04,
  },
  {
    // the well and its lantern, water catching the last light
    from: [1.1, 1.62, 12.1],
    to: [-0.5, 1.5, 11.0],
    lookFrom: [-2.4, 0.85, 8.4],
    lookTo: [-2.4, 0.7, 8.4],
    fov: 42,
    fovTo: 46,
    dur: 4.4,
    ease: 'inout',
    shake: 0.03,
  },
  {
    // settle behind the boy's shoulder, facing the training ground
    from: [5.6, 2.05, 4.9],
    to: [0.35, 1.52, 0.3],
    lookFrom: [0.6, 1.48, -0.4],
    lookTo: [-0.7, 1.56, -1.1],
    fov: 46,
    fovTo: 30,
    dur: 7.8,
    ease: 'out',
    shake: 0.02,
  },
];

export const PROLOGUE_CUES: Cue[] = [
  {
    at: 0.9,
    who: '',
    zh: '永昌七年，北境。园子里的梅还没落尽。',
    en: 'The seventh year of Yongchang, in the north. The plums have not finished falling.',
  },
  {
    at: 6.6,
    who: '兄长',
    zh: '握棍的手，先别用力。',
    en: 'Your hand on the stick — don’t grip it yet.',
  },
  {
    at: 11.2,
    who: '兄长',
    zh: '力从地起，顺着腰走，到棍尖才散。',
    en: 'Power starts at the ground, travels through the waist, and only lets go at the tip.',
  },
  {
    at: 16.0,
    who: '兄长',
    zh: '你打的是这根木头，心里要打的是木头后面的人。',
    en: 'You’re striking this post. In your head you must strike the man behind it.',
  },
  {
    at: 21.4,
    who: '',
    zh: '教我的人是我兄长。那年他二十七岁，已经是大将军。',
    en: 'The man teaching me was my brother. Twenty-seven that year, already a general.',
  },
  {
    at: 26.6,
    who: '兄长',
    zh: '记住这一下。总有一天，你要用它来杀我。',
    en: 'Remember this one. One day you’ll need it to kill me.',
  },
  {
    at: 31.6,
    who: '',
    zh: '那时我以为他在开玩笑。',
    en: 'I thought he was joking.',
  },
];
