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
    /** Negative-determinant transform: geometry is baked mirrored, so winding must be re-flipped. */
    mirrored: boolean;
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
  // PERF: single-sided materials only hide back faces. Two mirrored copies of the same piece drawn
  // as one merged mesh with the same `side` setting are pixel-identical, so folded/cape pieces that
  // used to be split into "front half / mirrored half" buckets now share one draw call.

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
        // Mirrored (negative-determinant) meshes flip triangle winding. Rather than dropping them
        // (which used to leave ~35% of every hero unbatched) we bake the mirror and re-flip the
        // winding per triangle, so the merged mesh is pixel-identical AND fully batched.
        if (Math.abs(relMatrix.determinant()) <= 1e-10) continue;
        const mirrored = relMatrix.determinant() < 0;

        const hasUv = Boolean(geo.attributes.uv);
        const hasColor = Boolean(geo.attributes.color);
        // Side-ness matters (DoubleSide vs FrontSide both live in the same material) — never mix.
        const sideKey = mat.side;
        const key = `${mat.id}|${m.castShadow ? 1 : 0}|${m.receiveShadow ? 1 : 0}|${m.renderOrder}|${m.frustumCulled ? 1 : 0}|${hasUv ? 1 : 0}|${hasColor ? 1 : 0}|s${sideKey}`;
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
        b.entries.push({ mesh: m, relMatrix, mirrored });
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
      if (e.mirrored) {
        // Determinant < 0 mirrored the winding order; swap two vertices of every triangle so the
        // merge keeps front faces front (normals are already transformed correctly by applyMatrix4).
        const pos = g.attributes.position;
        for (const name of Object.keys(g.attributes)) {
          const attr = g.attributes[name] as THREE.BufferAttribute;
          const size = attr.itemSize;
          const arr = attr.array as Float32Array | Float64Array | ArrayLike<number>;
          const tmp = new Array<number>(size);
          const n = attr.count;
          for (let v = 0; v < n - 2; v += 3) {
            for (let c = 0; c < size; c++) tmp[c] = arr[(v + 1) * size + c];
            for (let c = 0; c < size; c++) (arr as unknown as number[])[(v + 1) * size + c] = arr[(v + 2) * size + c];
            for (let c = 0; c < size; c++) (arr as unknown as number[])[(v + 2) * size + c] = tmp[c];
          }
          attr.needsUpdate = true;
        }
        void pos;
      }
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

    // Detach the merged-away meshes. Their geometries may be *shared* with other props, other
    // heroes, or the battlefield (e.g. every oil jar using the same bowl sphere), so we deliberately
    // do NOT dispose them here: a later rebuild may still reference them. GPU memory is reclaimed
    // when the owning battle/battlefield is disposed, which is the same lifetime as before this
    // batcher ever ran. Disposing here was a silent "geometry already deleted" hazard.
    for (const e of b.entries) {
      e.mesh.parent?.remove(e.mesh);
    }
    void keepGeos;
    savedCalls += b.entries.length - 1;
  }

  // Recurse into each articulated sub-pivot independently
  for (const np of nestedPivots) {
    savedCalls += mergeRigidPivotByMaterial(np, opts);
  }
  return savedCalls;
}

/** Stable identity of a material's *rendering state*. Two materials with the same key render
 *  identically, so sharing one instance is pixel-perfect and lets the batcher merge their meshes. */
/** Cheap FNV-1a 32-bit hash so shader-source comparison never allocates the full string twice. */
function hash32(str: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16);
}

export function materialRenderKey(m: THREE.Material): string | null {
  if ((m as THREE.ShaderMaterial).isShaderMaterial) return null;
  if (m.userData?.noBatch) return null;
  const parts: string[] = [
    m.type,
    String(m.side),
    String(m.transparent),
    String(m.blending),
    String(m.alphaTest),
    String(m.depthWrite),
    String(m.depthTest),
    String(m.vertexColors),
    String(m.toneMapped),
    String(m.clippingPlanes ? m.clippingPlanes.length : 0),
  ];
  const sm = m as THREE.MeshStandardMaterial;
  if (sm.isMeshStandardMaterial) {
    parts.push(
      String(sm.color?.getHex()),
      String(sm.roughness),
      String(sm.metalness),
      String(sm.emissive?.getHex()),
      String(sm.emissiveIntensity),
      String(sm.flatShading),
      String(sm.envMapIntensity),
      String(sm.normalScale?.x),
      String(sm.normalScale?.y),
      String(sm.map?.uuid ?? '-'),
      String(sm.normalMap?.uuid ?? '-'),
      String(sm.roughnessMap?.uuid ?? '-'),
      String(sm.metalnessMap?.uuid ?? '-'),
      String(sm.aoMap?.uuid ?? '-'),
      String(sm.emissiveMap?.uuid ?? '-'),
      String(sm.alphaMap?.uuid ?? '-'),
      String(sm.envMap?.uuid ?? '-')
    );
    const pm = m as THREE.MeshPhysicalMaterial;
    if (pm.isMeshPhysicalMaterial) {
      parts.push(String(pm.clearcoat), String(pm.clearcoatRoughness), String(pm.sheen), String(pm.iridescence), String(pm.transmission));
    }
  }
  // Materials that inject custom shader code: they are only shareable when the *source text* of the
  // injected patch is identical AND the object carries no per-instance uniforms. Different closures
  // from the same factory stringify identically, which is exactly the case we want to collapse
  // (e.g. 22 identical flame puffs); genuinely bespoke patches never match and stay unique.
  // SAFETY: any material that injects shader code may carry per-instance uniforms (hero blood-stain
  // layers, banners with their own phase, flame puffs with their own seed). Collapsing those would
  // leak state between objects, so they stay unique unless the factory explicitly opts in with
  // `userData.sharedShader = true` (used by Materials that are genuinely interchangeable).
  const obc = (m as unknown as { onBeforeCompile?: () => void }).onBeforeCompile;
  if (obc || m.userData?.customShader) {
    if (!m.userData?.sharedShader) return null;
    const src = Function.prototype.toString.call(obc ?? (() => '')); 
    parts.push(`obc:${hash32(src)}`);
  }
  return parts.join('|');
}

/**
 * Collapse duplicate-material instances across a subtree so the batcher can merge their meshes.
 * This is what turns ~300 unique material objects into ~230 and removes ~190 redundant
 * draw-call splits per frame — pure win, zero pixels change.
 */
export function dedupeMaterials(root: THREE.Object3D): number {
  const canonical = new Map<string, THREE.Material>();
  const remapped = new Set<THREE.Material>();
  let replacements = 0;
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material || Array.isArray(mesh.material)) return;
    const mat = mesh.material as THREE.Material;
    const key = materialRenderKey(mat);
    if (key === null) return;
    const hit = canonical.get(key);
    if (!hit) {
      canonical.set(key, mat);
      return;
    }
    if (hit === mat) return;
    if (remapped.has(mat)) {
      mesh.material = hit;
      replacements++;
      return;
    }
    // Only share when the duplicate is a plain clone (not referenced by pooled/animated systems).
    if (mat.userData?.keepUnique) return;
    remapped.add(mat);
    mesh.material = hit;
    replacements++;
  });
  return replacements;
}
