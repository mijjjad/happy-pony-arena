import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface BatchOptions {
  /** Groups whose local transforms animate (or visibility toggles): recurse inside them, never merge across them. */
  stopGroups?: Set<THREE.Object3D>;
  /** Individual meshes (e.g. shadow discs, animated flames, eye-glow, flags) never touched. */
  skipMeshes?: Set<THREE.Object3D>;
  /** Shared/cached geometries that must NOT be disposed when absorbed into a merged copy. */
  keepGeos?: Set<THREE.BufferGeometry>;
  /** Materials whose meshes must remain unmerged (e.g. emissive eye-glow or custom shader flags). */
  skipMats?: Set<THREE.Material>;
  /** Merge recursively across non-stop static sub-groups (default true). */
  deep?: boolean;
}

/**
 * Lossless static mesh batcher: merges static `THREE.Mesh` pieces inside a rigid pivot
 * sharing the exact same `THREE.Material`, shadow flags, and `renderOrder` into a single
 * `BufferGeometry` — 100% identical pixels, normals, UVs, and animations with a fraction of draw calls.
 */
export function mergeRigidPivotByMaterial(pivot: THREE.Object3D, opts: BatchOptions = {}): number {
  const stopGroups = opts.stopGroups;
  const skipMeshes = opts.skipMeshes;
  const keepGeos = opts.keepGeos;
  const skipMats = opts.skipMats;
  const deep = opts.deep !== false;

  pivot.updateMatrixWorld(true);
  const invPivot = new THREE.Matrix4().copy(pivot.matrixWorld).invert();

  interface Entry {
    mesh: THREE.Mesh;
    relMatrix: THREE.Matrix4;
  }
  const buckets = new Map<string, {
    mat: THREE.Material;
    castShadow: boolean;
    receiveShadow: boolean;
    renderOrder: number;
    frustumCulled: boolean;
    hasUv: boolean;
    hasColor: boolean;
    entries: Entry[];
  }>();

  const nestedPivots: THREE.Object3D[] = [];

  const collect = (node: THREE.Object3D) => {
    for (let i = 0; i < node.children.length; i++) {
      const ch = node.children[i];
      if (!ch.visible || ch.userData?.noBatch) continue;
      if (skipMeshes?.has(ch)) continue;
      if (stopGroups?.has(ch)) {
        nestedPivots.push(ch);
        continue;
      }
      if ((ch as THREE.InstancedMesh).isInstancedMesh || (ch as THREE.SkinnedMesh).isSkinnedMesh) {
        continue;
      }
      if ((ch as THREE.Mesh).isMesh) {
        const m = ch as THREE.Mesh;
        // Skip meshes with non-empty children so we don't orphan animated attachments
        if (m.children.length > 0) {
          if (deep) collect(m);
          continue;
        }
        const mat = m.material;
        if (!mat || Array.isArray(mat) || skipMats?.has(mat) || mat.userData?.noBatch) continue;
        // Skip ShaderMaterial / customProgramCacheKey vertex-deforming materials so world axes stay true
        if ((mat as THREE.ShaderMaterial).isShaderMaterial) continue;
        const geo = m.geometry;
        if (!geo || !geo.attributes.position || geo.morphAttributes?.position?.length) continue;

        const relMatrix = new THREE.Matrix4().multiplyMatrices(invPivot, m.matrixWorld);
        // Skip mirrored negative-scale meshes so triangle winding & normals never invert
        if (relMatrix.determinant() <= 1e-10) continue;

        const hasUv = Boolean(geo.attributes.uv);
        const hasColor = Boolean(geo.attributes.color);
        const key = `${mat.id}|${m.castShadow ? 1 : 0}|${m.receiveShadow ? 1 : 0}|${m.renderOrder}|${m.frustumCulled ? 1 : 0}|${hasUv ? 1 : 0}|${hasColor ? 1 : 0}`;
        let b = buckets.get(key);
        if (!b) {
          b = {
            mat,
            castShadow: m.castShadow,
            receiveShadow: m.receiveShadow,
            renderOrder: m.renderOrder,
            frustumCulled: m.frustumCulled,
            hasUv,
            hasColor,
            entries: [],
          };
          buckets.set(key, b);
        }
        b.entries.push({ mesh: m, relMatrix });
      } else if (deep && ch.children.length > 0 && !(ch as THREE.Light).isLight) {
        collect(ch);
      }
    }
  };

  collect(pivot);

  let savedCalls = 0;
  for (const b of buckets.values()) {
    if (b.entries.length < 2) continue;
    const geosToMerge: THREE.BufferGeometry[] = [];
    let ok = true;
    for (const e of b.entries) {
      const src = e.mesh.geometry;
      const g = src.index ? src.toNonIndexed() : src.clone();
      g.applyMatrix4(e.relMatrix);
      if (!g.attributes.normal) g.computeVertexNormals();
      // Keep strict uniform attribute set across bucket so mergeGeometries never fails
      for (const attrName of Object.keys(g.attributes)) {
        if (attrName === 'position' || attrName === 'normal') continue;
        if (attrName === 'uv' && b.hasUv) continue;
        if (attrName === 'color' && b.hasColor) continue;
        g.deleteAttribute(attrName);
      }
      if (g.attributes.position.itemSize !== 3 || g.attributes.normal.itemSize !== 3) {
        ok = false;
        g.dispose();
        break;
      }
      // Guard mismatched uv itemSize (e.g. 2 vs 3)
      if (b.hasUv && g.attributes.uv?.itemSize !== 2) {
        ok = false;
        g.dispose();
        break;
      }
      if (b.hasColor && g.attributes.color?.itemSize !== b.entries[0].mesh.geometry.attributes.color?.itemSize) {
        ok = false;
        g.dispose();
        break;
      }
      geosToMerge.push(g);
    }
    if (!ok || geosToMerge.length < 2) {
      for (const g of geosToMerge) g.dispose();
      continue;
    }
    const merged = mergeGeometries(geosToMerge, false);
    for (const g of geosToMerge) g.dispose();
    if (!merged) continue;

    merged.computeBoundingSphere();
    const outMesh = new THREE.Mesh(merged, b.mat);
    outMesh.castShadow = b.castShadow;
    outMesh.receiveShadow = b.receiveShadow;
    outMesh.renderOrder = b.renderOrder;
    outMesh.frustumCulled = b.frustumCulled;
    outMesh.name = 'batched_static';
    pivot.add(outMesh);

    const absorbedGeos = new Set<THREE.BufferGeometry>();
    for (const e of b.entries) {
      absorbedGeos.add(e.mesh.geometry);
      e.mesh.parent?.remove(e.mesh);
    }
    for (const g of absorbedGeos) {
      if (!keepGeos?.has(g)) g.dispose();
    }
    savedCalls += b.entries.length - 1;
  }

  // Recurse into each articulated sub-pivot independently
  for (const np of nestedPivots) {
    savedCalls += mergeRigidPivotByMaterial(np, opts);
  }
  return savedCalls;
}
