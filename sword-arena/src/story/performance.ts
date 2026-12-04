import * as THREE from 'three';

/**
 * Face performance for the cutscene.
 *
 * The duelist already owns a real head rig (jaw, eyes, expression morph), so a
 * close-up does not have to fake a face with textures: while a line is being
 * said the jaw opens on the syllables, the brow tightens when the line is hard,
 * and the head turns to the person being spoken to instead of staring past him.
 */

export interface FaceRig {
  setMouthOpen(v: number): void;
  setExpression(v: number): void;
}

export class FacePerformance {
  private rig: FaceRig | null;
  private headGroup: THREE.Object3D | null;
  private speakLeft = 0;
  private speakTotal = 0;
  private t = 0;
  private expression = 0;
  private expressionTarget = 0;
  private yaw = 0;
  private pitch = 0;

  constructor(rig: FaceRig | null, headGroup: THREE.Object3D | null = null) {
    this.rig = rig;
    this.headGroup = headGroup;
  }

  /** Start a line: the jaw runs for roughly as long as the words take. */
  speak(seconds: number, hardness = 0): void {
    this.speakLeft = Math.max(0.4, seconds);
    this.speakTotal = this.speakLeft;
    this.expressionTarget = THREE.MathUtils.clamp(hardness, 0, 1);
  }

  get speaking(): boolean {
    return this.speakLeft > 0;
  }

  /** Turn the head toward a world point, within the range a neck has. */
  lookAt(target: THREE.Vector3, headWorld: THREE.Vector3, headYawBase = 0): void {
    const dx = target.x - headWorld.x;
    const dz = target.z - headWorld.z;
    const want = Math.atan2(dx, dz);
    let d = want - headYawBase;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    this.yaw = THREE.MathUtils.clamp(d, -0.62, 0.62);
    const dy = target.y - headWorld.y;
    const flat = Math.hypot(dx, dz);
    this.pitch = THREE.MathUtils.clamp(Math.atan2(dy, Math.max(0.2, flat)), -0.35, 0.4);
  }

  update(dt: number, audioLevel: number | null = null): void {
    this.t += dt;
    this.expression += (this.expressionTarget - this.expression) * Math.min(1, dt * 3.2);

    if (this.speakLeft > 0) {
      this.speakLeft = Math.max(0, this.speakLeft - dt);
      // syllable-shaped envelope: a fast flutter inside a slower phrase rhythm
      const phrase = 0.55 + 0.45 * Math.sin(this.t * 3.1);
      const syl = Math.abs(Math.sin(this.t * 13.7)) * (0.55 + 0.45 * Math.sin(this.t * 27.3));
      const tail = Math.min(1, this.speakLeft / Math.max(0.2, this.speakTotal * 0.35));
      this.rig?.setMouthOpen(audioLevel === null ? THREE.MathUtils.clamp(syl * phrase * tail * 1.15, 0, 1) : THREE.MathUtils.clamp(audioLevel, 0, 1));
    } else {
      this.rig?.setMouthOpen(0);
    }
    this.rig?.setExpression(this.expression);

    if (this.headGroup) {
      const k = Math.min(1, dt * 4.5);
      this.headGroup.rotation.y += (this.yaw - this.headGroup.rotation.y) * k;
      this.headGroup.rotation.x += (this.pitch - this.headGroup.rotation.x) * k;
    }
  }
}
