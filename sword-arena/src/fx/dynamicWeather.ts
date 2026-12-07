/**
 * C2 · Dynamic Battlefield Weather & Atmospheric Evolution
 * Lightweight GPU Points system (1 draw call, 0 extra lights, soft radial particle sprite texture!).
 * Adapts to each of the 6 Three Kingdoms maps + battle intensity/act progression!
 */

import * as THREE from 'three';
import type { BattleId } from '../data/threeKingdoms.ts';
import { getSoftParticleSpriteTexture } from '../scene/tkMaterials.ts';

export type WeatherStyle = 'rain' | 'snow' | 'embers' | 'mist_petals' | 'river_mist';

export class DynamicWeatherSystem {
  public readonly group = new THREE.Group();
  private points: THREE.Points | null = null;
  private geo: THREE.BufferGeometry | null = null;
  private mat: THREE.PointsMaterial | null = null;
  private posArr: Float32Array | null = null;
  private seedArr: Float32Array | null = null;
  private count = 0;
  private maxCount = 0;
  private style: WeatherStyle = 'embers';
  private lightningTimer = 9.0;
  private lightningFlash = 0;

  constructor(battleId: BattleId, densityScale = 1.0) {
    this.group.name = 'dynamic-weather';
    this.style =
      battleId === 'fancheng'
        ? 'rain'
        : battleId === 'tongguan'
          ? 'snow'
          : battleId === 'changban'
            ? 'mist_petals'
            : battleId === 'xiaoyaojin'
              ? 'river_mist'
              : 'embers';

    const baseCount =
      this.style === 'rain'
        ? 520
        : this.style === 'snow'
          ? 420
          : this.style === 'embers'
            ? 240
            : 210;
    this.maxCount = Math.max(40, Math.round(baseCount * Math.max(0.25, Math.min(1.4, densityScale))));
    this.count = this.maxCount;

    const pos = new Float32Array(this.maxCount * 3);
    const col = new Float32Array(this.maxCount * 3);
    const seed = new Float32Array(this.maxCount * 3);
    const tmpC = new THREE.Color();
    const palette =
      this.style === 'rain'
        ? [0xcadcf0, 0xa8c6e4, 0xdfeefa]
        : this.style === 'snow'
          ? [0xf0f6ff, 0xffffff, 0xd8e8f8]
          : this.style === 'embers'
            ? battleId === 'guandu'
              ? [0xff6a24, 0xffaa3a, 0xff3b14, 0xffe094]
              : [0xffc978, 0xff9438, 0xf2d6a2, 0xe87b2e] // Hulao golden backlit dust motes + warm embers!
            : this.style === 'mist_petals'
              ? [0xf9dce2, 0xfff4e8, 0xe4f0d0, 0xf6c4cf] // Changban drifting peach blossoms + sunlit pollen!
              : [0xd6e6df, 0xf4ecd2, 0xbcd4cc];
    for (let i = 0; i < this.maxCount; i++) {
      pos[i * 3 + 0] = (Math.random() - 0.5) * 62;
      pos[i * 3 + 1] = Math.random() * 24 + 0.4;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 62;
      tmpC.setHex(palette[i % palette.length]);
      col[i * 3 + 0] = tmpC.r;
      col[i * 3 + 1] = tmpC.g;
      col[i * 3 + 2] = tmpC.b;
      seed[i * 3 + 0] = 0.65 + Math.random() * 0.75; // speed variance
      seed[i * 3 + 1] = Math.random() * Math.PI * 2; // sway phase
      seed[i * 3 + 2] = 0.5 + Math.random() * 1.0; // drift variance
    }
    this.posArr = pos;
    this.seedArr = seed;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.geo = geo;

    const sprite = getSoftParticleSpriteTexture();
    const size =
      this.style === 'rain'
        ? 0.24
        : this.style === 'snow'
          ? 0.34
          : this.style === 'embers'
            ? 0.36
            : 0.42;
    const mat = new THREE.PointsMaterial({
      color: 0xffffff,
      vertexColors: true,
      size,
      map: sprite,
      transparent: true,
      opacity: this.style === 'embers' ? 0.76 : this.style === 'rain' ? 0.44 : this.style === 'snow' ? 0.66 : 0.42,
      depthWrite: false,
      blending: this.style === 'embers' ? THREE.AdditiveBlending : THREE.NormalBlending,
      sizeAttenuation: true,
    });
    this.mat = mat;

    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    pts.renderOrder = 3;
    this.points = pts;
    this.group.add(pts);
  }

  public getStyle(): WeatherStyle {
    return this.style;
  }

  public setDensityScale(scale: number): void {
    if (!this.geo) return;
    this.count = Math.max(0, Math.min(this.maxCount, Math.round(this.maxCount * scale)));
    this.geo.setDrawRange(0, this.count);
  }

  /** Trigger a dramatic lightning flash (e.g. when Fancheng sluice floods!). Returns flash intensity [0..1]. */
  public triggerLightningFlash(strength = 1.0): void {
    this.lightningFlash = Math.max(this.lightningFlash, strength);
  }

  /**
   * Advances weather particles centered around the player camera so full 360° atmosphere
   * covers the entire field with only ~200-500 GPU sprites!
   * Returns current lightning sky boost [0..1] (non-zero in Fancheng storm!).
   */
  public update(
    dt: number,
    simTime: number,
    anchorX: number,
    anchorY: number,
    anchorZ: number,
    intensity: number,
    comfortMode = false
  ): number {
    if (!this.geo || !this.posArr || !this.seedArr || !this.mat || this.count <= 0) return 0;
    const pos = this.posArr;
    const seed = this.seedArr;
    const span = 58;
    const half = span * 0.5;
    const maxH = 24;
    const storm = 0.8 + intensity * 0.75;

    for (let i = 0; i < this.count; i++) {
      const i3 = i * 3;
      const spd = seed[i3];
      const ph = seed[i3 + 1];
      const dr = seed[i3 + 2];
      let x = pos[i3];
      let y = pos[i3 + 1];
      let z = pos[i3 + 2];

      if (this.style === 'rain') {
        x += (2.8 + intensity * 2.5) * dt * spd;
        y -= 19.5 * storm * dt * spd;
        z += 1.6 * dt;
      } else if (this.style === 'snow') {
        x += (Math.sin(simTime * 1.1 + ph) * 1.8 + 2.4 * storm) * dt * dr;
        y -= 2.9 * storm * dt * spd;
        z += Math.cos(simTime * 0.9 + ph) * 1.4 * dt * dr;
      } else if (this.style === 'embers') {
        x += Math.sin(simTime * 1.6 + ph) * 1.9 * dt * dr + 1.1 * dt;
        y += (2.1 + intensity * 1.8) * dt * spd;
        z += Math.cos(simTime * 1.3 + ph) * 1.5 * dt * dr;
      } else {
        // sunlit meadow petals / river mist motes
        x += (Math.sin(simTime * 0.8 + ph) * 1.4 + 1.8 * storm) * dt * dr;
        y -= (0.45 + Math.sin(simTime * 1.4 + ph) * 0.35) * dt * spd;
        z += Math.cos(simTime * 0.7 + ph) * 1.1 * dt * dr;
      }

      // Wrap smoothly in player-centered box
      if (x - anchorX > half) x -= span;
      else if (x - anchorX < -half) x += span;
      if (z - anchorZ > half) z -= span;
      else if (z - anchorZ < -half) z += span;
      if (this.style === 'embers') {
        if (y > anchorY + maxH) y = Math.max(0.2, anchorY - 1.5);
      } else {
        if (y < Math.max(-1.0, anchorY - 2.5)) y = anchorY + maxH * (0.75 + 0.25 * (spd - 0.65));
      }

      pos[i3] = x;
      pos[i3 + 1] = y;
      pos[i3 + 2] = z;
    }

    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;

    const baseOp = this.style === 'embers' ? 0.68 : this.style === 'rain' ? 0.36 : this.style === 'snow' ? 0.58 : 0.28;
    this.mat.opacity = Math.min(0.92, baseOp + intensity * 0.22);

    // Occasional distant thunder-lightning pulse on Fancheng storm!
    if (this.style === 'rain') {
      this.lightningTimer -= dt * (1 + intensity * 0.5);
      if (this.lightningTimer <= 0) {
        this.lightningTimer = 11 + Math.random() * 14;
        this.lightningFlash = 0.75 + Math.random() * 0.25;
      }
    }
    if (this.lightningFlash > 0) {
      this.lightningFlash = Math.max(0, this.lightningFlash - dt * 3.8);
    }
    return comfortMode ? this.lightningFlash * 0.25 : this.lightningFlash;
  }

  public dispose(): void {
    if (this.points) this.group.remove(this.points);
    this.geo?.dispose();
    this.mat?.dispose();
    this.points = null;
    this.geo = null;
    this.mat = null;
    this.posArr = null;
    this.seedArr = null;
  }
}
