import * as THREE from 'three';

/**
 * In-engine cutscene camera.
 *
 * Not a slideshow: the shots are played on the real 3D scene with the real
 * lights, so dust, lantern flicker and long shadows keep moving under the
 * camera. A shot is a move from A to B with its own framing, duration and
 * ease; a handheld layer keeps the move from looking like a robot arm.
 */

export interface Shot {
  /** camera start and end positions */
  from: [number, number, number];
  to: [number, number, number];
  /** what the camera is looking at, start and end */
  lookFrom: [number, number, number];
  lookTo: [number, number, number];
  fov?: number;
  fovTo?: number;
  dur: number;
  ease?: 'inout' | 'out' | 'in' | 'linear';
  /** handheld amount, 0 = locked off on sticks */
  shake?: number;
  /** OPTIONAL per-shot look: 0 = normal grade, 1 = dialogue focus falloff. */
  gradeFocus?: number;
}

export interface Cue {
  /** seconds from the start of the whole sequence */
  at: number;
  zh: string;
  en: string;
  who?: string;
}

const easeFn = (k: number, kind: Shot['ease']): number => {
  switch (kind) {
    case 'out':
      return 1 - Math.pow(1 - k, 3);
    case 'in':
      return k * k * k;
    case 'linear':
      return k;
    default:
      return k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
  }
};

export class Cinematic {
  private camera: THREE.PerspectiveCamera;
  private shots: Shot[] = [];
  private cues: Cue[] = [];
  private total = 0;
  private t = 0;
  private running = false;
  private done: (() => void) | null = null;
  private cueIndex = -1;
  private lookAt = new THREE.Vector3();
  private pos = new THREE.Vector3();
  private savedFov = 60;
  private savedPos = new THREE.Vector3();
  private savedQuat = new THREE.Quaternion();
  private noiseT = 0;

  /** called with the cue to display, or null to clear */
  onCue: ((cue: Cue | null) => void) | null = null;
  /** called every frame with the active shot's requested focus (0..1) */
  onFocus: ((amount: number) => void) | null = null;
  onFinish: (() => void) | null = null;

  constructor(camera: THREE.PerspectiveCamera) {
    this.camera = camera;
  }

  get playing(): boolean {
    return this.running;
  }

  get progress(): number {
    return this.total > 0 ? Math.min(1, this.t / this.total) : 0;
  }

  play(shots: Shot[], cues: Cue[], onDone?: () => void): void {
    if (shots.length === 0) {
      onDone?.();
      return;
    }
    this.shots = shots;
    this.cues = [...cues].sort((a, b) => a.at - b.at);
    this.total = shots.reduce((s, x) => s + x.dur, 0);
    this.t = 0;
    this.cueIndex = -1;
    this.done = onDone ?? null;
    this.running = true;
    this.savedFov = this.camera.fov;
    this.savedPos.copy(this.camera.position);
    this.savedQuat.copy(this.camera.quaternion);
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    this.camera.fov = this.savedFov;
    this.camera.updateProjectionMatrix();
    this.onFocus?.(0);
    this.onCue?.(null);
    const cb = this.done;
    this.done = null;
    cb?.();
  }

  /** Jump the sequence to a time (QA/renders); cues fire on the next update. */
  seek(seconds: number): void {
    if (!this.running) return;
    this.t = THREE.MathUtils.clamp(seconds, 0, this.total);
    this.noiseT = this.t;
    // arm the cue that should be speaking at this time so the next update
    // fires it exactly once — a seek must not leave the scene silent
    let idx = -1;
    for (let i = 0; i < this.cues.length; i++) {
      if (this.cues[i].at <= this.t) idx = i;
    }
    this.cueIndex = idx - 1;
    if (idx < 0) this.onCue?.(null);
  }

  /** Advance the sequence. Returns true while a cutscene owns the camera. */
  update(dt: number): boolean {
    if (!this.running) return false;
    this.t += dt;
    this.noiseT += dt;

    // find the active shot
    let acc = 0;
    let shot = this.shots[this.shots.length - 1];
    let local = shot.dur;
    for (const s of this.shots) {
      if (this.t < acc + s.dur) {
        shot = s;
        local = this.t - acc;
        break;
      }
      acc += s.dur;
    }
    const k = easeFn(THREE.MathUtils.clamp(local / Math.max(0.001, shot.dur), 0, 1), shot.ease);

    this.pos.set(
      THREE.MathUtils.lerp(shot.from[0], shot.to[0], k),
      THREE.MathUtils.lerp(shot.from[1], shot.to[1], k),
      THREE.MathUtils.lerp(shot.from[2], shot.to[2], k)
    );
    this.lookAt.set(
      THREE.MathUtils.lerp(shot.lookFrom[0], shot.lookTo[0], k),
      THREE.MathUtils.lerp(shot.lookFrom[1], shot.lookTo[1], k),
      THREE.MathUtils.lerp(shot.lookFrom[2], shot.lookTo[2], k)
    );

    // handheld: a couple of incommensurate sines, never a straight line
    const sh = shot.shake ?? 0.035;
    const n1 = Math.sin(this.noiseT * 1.7) * 0.6 + Math.sin(this.noiseT * 3.3 + 1.2) * 0.4;
    const n2 = Math.sin(this.noiseT * 2.1 + 0.7) * 0.6 + Math.sin(this.noiseT * 4.7 + 2.4) * 0.4;
    this.pos.x += n1 * sh;
    this.pos.y += n2 * sh * 0.7;

    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.lookAt);

    this.onFocus?.(shot.gradeFocus ?? 0);

    if (shot.fov !== undefined || shot.fovTo !== undefined) {
      const a = shot.fov ?? this.camera.fov;
      const b = shot.fovTo ?? a;
      this.camera.fov = THREE.MathUtils.lerp(a, b, k);
      this.camera.updateProjectionMatrix();
    }

    // subtitles: the latest cue whose time has passed, fired exactly once
    let idx = -1;
    for (let i = 0; i < this.cues.length; i++) {
      if (this.t >= this.cues[i].at) idx = i;
    }
    if (idx !== this.cueIndex) {
      this.cueIndex = idx;
      this.onCue?.(idx >= 0 ? this.cues[idx] : null);
    }

    if (this.t >= this.total) {
      // a cue written past the last frame still gets said, never silently lost
      if (this.cueIndex < this.cues.length - 1) {
        this.cueIndex = this.cues.length - 1;
        this.onCue?.(this.cues[this.cueIndex]);
      }
      this.running = false;
      this.camera.fov = this.savedFov;
      this.camera.updateProjectionMatrix();
      // release any per-shot look before handing the frame back to gameplay
      this.onFocus?.(0);
      this.onCue?.(null);
      const cb = this.done;
      this.done = null;
      cb?.();
    }
    return true;
  }
}
