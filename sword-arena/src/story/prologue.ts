import * as THREE from 'three';
import type { Shot, Cue } from './cinematic.ts';

/**
 * 序章 · 园中 — the camera drifts through the training courtyard at dusk while
 * the elder brother talks. The shots are deliberately slow and low: the place
 * should feel lived in before anyone swings a stick in it.
 */
export const PROLOGUE_SHOTS: Shot[] = [
  {
    // wide, from outside the gate, looking in; framed so the plum crown and
    // the well both sit inside the first image, not an empty apron of stone
    from: [7.6, 6.3, -12.4],
    to: [2.0, 3.7, -7.2],
    lookFrom: [-1.6, 2.4, -1.2],
    lookTo: [0.2, 1.8, -3.0],
    fov: 34,
    fovTo: 40,
    dur: 6.2,
    ease: 'out',
    shake: 0.05,
  },
  {
    // low dolly through the open gate leaves
    from: [0.1, 1.34, -23.6],
    to: [0.5, 1.58, -12.9],
    lookFrom: [1.9, 1.5, -2.2],
    lookTo: [2.2, 1.4, -1.4],
    fov: 44,
    fovTo: 40,
    dur: 4.8,
    ease: 'inout',
    shake: 0.03,
  },
  {
    // the pell, raked by the low sun — kept on the right third so the brother
    // standing beyond it is not hidden behind the post
    from: [3.6, 1.74, -6.2],
    to: [3.1, 1.5, -4.6],
    lookFrom: [1.4, 1.5, -1.6],
    lookTo: [0.4, 1.2, -1.2],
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
    from: [-0.1, 1.86, 12.6],
    to: [-1.4, 1.58, 10.9],
    lookFrom: [-1.1, 1.05, 8.8],
    lookTo: [-2.3, 0.92, 8.4],
    fov: 40,
    fovTo: 46,
    dur: 4.4,
    ease: 'inout',
    shake: 0.03,
  },
  {
    // push in on his face at his own eye height. He is turned to sight this
    // lens in stageBrother; the flower crown sits behind his head, not the wall
    from: [2.8, 1.62, 3.4],
    to: [0.16, 1.06, 0.18],
    lookFrom: [-0.55, 1.05, -0.42],
    lookTo: [-0.7, 1.0, -0.4],
    fov: 38,
    fovTo: 26,
    dur: 8.8,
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
    at: 10.3,
    who: '兄长',
    zh: '力从地起，顺着腰走，到棍尖才散。',
    en: 'Power starts at the ground, travels through the waist, and only lets go at the tip.',
  },
  {
    at: 15.9,
    who: '兄长',
    zh: '你打的是这根木头，心里要打的是木头后面的人。',
    en: 'You’re striking this post. In your head you must strike the man behind it.',
  },
  {
    at: 20.6,
    who: '',
    zh: '教我的人是我兄长。那年他二十七岁，已经是大将军。',
    en: 'The man teaching me was my brother. Twenty-seven that year, already a general.',
  },
  {
    at: 26.4,
    who: '兄长',
    zh: '记住这一下。总有一天，你要用它来杀我。',
    en: 'Remember this one. One day you’ll need it to kill me.',
  },
  {
    at: 31.1,
    who: '',
    zh: '那时我以为他在开玩笑。',
    en: 'I thought he was joking.',
  },
];

/** Measured MP3 durations used to keep every recorded line inside its cue window. */
export const PROLOGUE_VOICE_SECONDS = [5.20, 2.38, 4.99, 4.05, 5.15, 3.92, 1.57] as const;

/**
 * The final close-up, framed from the actor rather than from magic numbers.
 *
 * A hand-written camera height is how a shot ends up looking at a breastplate:
 * the rig's eye line moved and the constant did not. Given the brother's actual
 * head position and facing, the lens sits slightly off his sight line, 1.05 m
 * out, and arrives from 3.4 m away so the push is still a move.
 */
export function closeUpShot(head: THREE.Vector3, facingYaw: number): Shot {
  const off = facingYaw + 0.16;
  const dx = Math.sin(off);
  const dz = Math.cos(off);
  // a few centimetres above his eyes, looking slightly down: the pauldrons
  // then fall out of frame instead of becoming two dark domes under his chin
  return {
    from: [head.x + dx * 3.9 + 0.72, head.y + 0.62, head.z + dz * 3.9 + 0.2],
    to: [head.x + dx * 1.98, head.y + 0.2, head.z + dz * 1.98],
    lookFrom: [head.x, head.y - 0.145, head.z],
    lookTo: [head.x, head.y - 0.02, head.z],
    fov: 38,
    fovTo: 29,
    dur: 8.8,
    ease: 'out',
    shake: 0.02,
    // only the face shot gets the falloff: the wide shots are about the place
    gradeFocus: 1,
  };
}
