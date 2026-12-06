/// <reference types="vite/client" />

declare module '@swordsmith/index.js' {
  import type * as THREE from 'three';

  export interface SwordsmithSpec {
    id: string;
    name: string;
    nameEn?: string;
    tier: string;
    tierName?: string;
    type: string;
    origin?: string;
    mass: number;
    palette?: string[];
    lore?: string;
    grip: [number, number];
    hand?: { roll?: number };
  }

  export interface BuiltSwordsmithWeapon {
    group: THREE.Group;
    raw: THREE.Group;
    spec: SwordsmithSpec;
    mass: number;
    length: number;
    materialList?: THREE.Material[];
    update: (t: number, dt: number, swing?: number) => void;
    dispose: () => void;
  }

  export function allWeapons(): SwordsmithSpec[];
  export function getWeapon(id: string): SwordsmithSpec | undefined;
  export function buildWeapon(spec: SwordsmithSpec, opts?: { fx?: boolean; textures?: boolean }): BuiltSwordsmithWeapon;
  export function resetMaterials(): void;
  export function tickMaterials(t: number): void;
}
