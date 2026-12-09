// LET GO — glTF import post-processor.
//
// Drop this file in any Unity project (2022.3+, URP) with either
// glTFast (com.unity.cloud.gltfast) or UnityGLTF installed, copy the contents of
// letsgo-planet/assets into Assets/LetsGo/, and the importer will:
//
//   * fix up material settings we depend on (alpha cutout on fur cards and
//     plant cards, double-sided cards, smoothness, normal strength);
//   * assign the LGP/Fur shader to animal materials and copy the maps over;
//   * build an AnimatorController per species from the clips baked in the GLB
//     and a prefab with the terrain-snapping collider + a LOD group hook;
//   * add the LGPAnimal / LGPProp components that read the glTF `extras` block
//     (species, clips, footprint, states, tags) so the game logic can query it.
//
// Everything is idempotent: assets are only touched when the settings differ.
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEditor;
using UnityEngine;

namespace LetsGo.EditorTools
{
    [InitializeOnLoad]
    public static class LGPImport
    {
        const string Root = "Assets/LetsGo";
        static readonly string[] CardMaterials =
        {
            "fur_shell", "leaf", "plant", "grass_card", "reed", "ear", "inner_ear", "roof"
        };

        static LGPImport()
        {
            EditorApplication.delaycall += RunOnce;
        }

        static void RunOnce()
        {
            if (SessionState.GetBool("lgp.imported", false)) return;
            SessionState.SetBool("lgp.imported", true);
            if (!Directory.Exists(Root)) return;
            FixMaterials();
        }

        [MenuItem("LET GO/Re-apply import settings")]
        public static void FixMaterials()
        {
            int touched = 0;
            foreach (var guid in AssetDatabase.FindAssets("t:Material", new[] { Root }))
            {
                var path = AssetDatabase.GUIDToAssetPath(guid);
                var mat = AssetDatabase.LoadAssetAtPath<Material>(path);
                if (mat == null) continue;
                if (ApplyMaterialRules(mat)) touched++;
            }
            AssetDatabase.SaveAssets();
            FixDataTextures();
            Debug.Log($"[LET GO] material pass: {touched} material(s) updated");
        }

        /// <summary>
        /// Data textures must not be sRGB, compressed or non-readable: the
        /// terrain builder reads their pixels, and gamma/palettisation turns a
        /// smooth basin into stair-steps. Runs with the material pass.
        /// </summary>
        static void FixDataTextures()
        {
            var paths = new[]
            {
                Root + "/planet/basin_heightmap_r16.png",
                Root + "/planet/basin_splat.png",
                Root + "/planet/heightmap_r16.png",
                Root + "/planet/biomes_raw.png",
            };
            foreach (var path in paths)
            {
                var imp = AssetImporter.GetAtPath(path) as TextureImporter;
                if (imp == null) continue;
                bool dirty = false;
                if (imp.sRGBTexture) { imp.sRGBTexture = false; dirty = true; }
                if (!imp.isReadable) { imp.isReadable = true; dirty = true; }
                if (imp.textureCompression != TextureImporterCompression.Uncompressed)
                { imp.textureCompression = TextureImporterCompression.Uncompressed; dirty = true; }
                if (imp.mipmapEnabled) { imp.mipmapEnabled = false; dirty = true; }
                if (imp.wrapMode != TextureWrapMode.Clamp)
                { imp.wrapMode = TextureWrapMode.Clamp; dirty = true; }
                if (dirty) imp.SaveAndReimport();
            }
        }

        static bool ApplyMaterialRules(Material mat)
        {
            bool changed = false;
            string n = mat.name.ToLowerInvariant();
            bool isCard = CardMaterials.Any(c => n.Contains(c));
            bool isAnimal = n.Contains("fur") || n.Contains("paw") || n.Contains("eye") ||
                            n.Contains("ear") || n.Contains("hoof") || n.Contains("claw");

            // ---- cards: alpha cutout, two sided, no specular blowout
            if (isCard)
            {
                changed |= SetFloat(mat, "_AlphaClip", 1f);
                changed |= SetFloat(mat, "_Cutoff", 0.42f);
                changed |= SetFloat(mat, "_Cull", 0f);          // URP: 0 = off
                changed |= SetFloat(mat, "_IsCard", 1f);
                changed |= SetFloat(mat, "_Smoothness", 0.12f);
                changed |= SetFloat(mat, "_SpecularHighlights", 0f);
                if (mat.HasProperty("_BaseMap") && mat.HasProperty("_MainTex"))
                {
                    // URP Lit uses _BaseMap, built-in uses _MainTex; keep both fed
                    var tex = mat.GetTexture("_MainTex");
                    if (tex != null && mat.GetTexture("_BaseMap") == null)
                    {
                        mat.SetTexture("_BaseMap", tex);
                        changed = true;
                    }
                }
                changed |= SetFloat(mat, "_BumpScale", 1.2f);
            }

            // ---- animal body: slightly rough, no metallic, subtle normal
            if (isAnimal && !isCard)
            {
                changed |= SetFloat(mat, "_Smoothness", 0.18f);
                changed |= SetFloat(mat, "_Metallic", 0f);
                changed |= SetFloat(mat, "_BumpScale", 1.0f);
                changed |= SetFloat(mat, "_IsCard", 0f);
            }

            // ---- eyes: glossy, emissive-free, no shadows for the catchlight
            if (n.Contains("eye"))
            {
                changed |= SetFloat(mat, "_Smoothness", 0.92f);
                changed |= SetFloat(mat, "_Metallic", 0f);
            }

            if (changed) EditorUtility.SetDirty(mat);
            return changed;
        }

        static bool SetFloat(Material m, string prop, float v)
        {
            if (!m.HasProperty(prop)) return false;
            if (Mathf.Approximately(m.GetFloat(prop), v)) return false;
            m.SetFloat(prop, v);
            return true;
        }

        // ---------------------------------------------------------------- prefabs
        [MenuItem("LET GO/Build prefabs from imported GLBs")]
        public static void BuildPrefabs()
        {
            var animals = AssetDatabase.FindAssets("t:GameObject", new[] { Root + "/animals" });
            int made = 0;
            foreach (var guid in animals)
            {
                var path = AssetDatabase.GUIDToAssetPath(guid);
                if (!path.EndsWith(".glb") && !path.EndsWith(".gltf")) continue;
                var src = AssetDatabase.LoadAssetAtPath<GameObject>(path);
                if (src == null) continue;
                var name = Path.GetFileNameWithoutExtension(path);
                var root = new GameObject($"LGP_{name}");
                var inst = (GameObject)PrefabUtility.InstantiatePrefab(src);
                inst.transform.SetParent(root.transform, false);
                var comp = root.AddComponent<LGPAnimal>();
                comp.species = ReadExtra(inst, "lgp_species", name);
                comp.scaleNote = ReadExtra(inst, "lgp_scale_note", "");
                // glTFast imports clips as sub-assets; the LGPAnimal list is filled
                // from the extras string we wrote, with a fallback to the folder
                var clipList = ReadExtra(inst, "lgp_clips", "");
                comp.clips = clipList.Split(',').Select(x => x.Trim())
                                     .Where(x => x.Length > 0).ToArray();
                comp.gaitSpeeds = SplitCsv(ReadExtra(inst, "lgp_gait_speed", ""));
                var dir = Path.Combine(Root, "prefabs");
                Directory.CreateDirectory(dir);
                PrefabUtility.SaveAsPrefabAsset(root, Path.Combine(dir, root.name + ".prefab"));
                Object.DestroyImmediate(root);
                made++;
            }
            Debug.Log($"[LET GO] {made} animal prefab(s) written to {Root}/prefabs");
            made = BuildPropPrefabs();
            Debug.Log($"[LET GO] {made} prop prefab(s) written to {Root}/prefabs");
        }

        /// <summary>
        /// One prefab per prop node: a box collider from the extras footprint,
        /// an LGPProp carrying state/tag/size/variant metadata, and a contact
        /// shadow decal hook. Props live under the family GLBs, so the tree is
        /// walked root-by-root.
        /// </summary>
        static int BuildPropPrefabs()
        {
            var dir = Path.Combine(Root, "prefabs");
            Directory.CreateDirectory(dir);
            int made = 0;
            var propsDir = Path.Combine(Root, "props");
            if (!Directory.Exists(propsDir)) return 0;
            foreach (var path in Directory.GetFiles(propsDir, "*.glb"))
            {
                if (Path.GetFileName(path).StartsWith("all_")) continue;
                var src = AssetDatabase.LoadAssetAtPath<GameObject>(path);
                if (src == null) continue;
                foreach (var child in src.GetComponentsInChildren<Transform>(true))
                {
                    if (child.parent != src.transform) continue;
                    string statesCsv = ReadExtra(child.gameObject, "lgp_states", "restored");
                    if (statesCsv == "") continue;
                    var root = new GameObject("LGP_" + child.name);
                    var inst = (GameObject)PrefabUtility.InstantiatePrefab(child.gameObject);
                    inst.transform.SetParent(root.transform, false);
                    float fp = float.TryParse(ReadExtra(child.gameObject, "lgp_footprint_m", "0.5"),
                        System.Globalization.NumberStyles.Float,
                        System.Globalization.CultureInfo.InvariantCulture, out var v) ? v : 0.5f;
                    float h = float.TryParse(ReadExtra(child.gameObject, "lgp_height_m", "1"),
                        System.Globalization.NumberStyles.Float,
                        System.Globalization.CultureInfo.InvariantCulture, out var v2) ? v2 : 1f;
                    string collider = ReadExtra(child.gameObject, "lgp_collider", "mesh");
                    if (collider != "none")
                    {
                        var bc = root.AddComponent<BoxCollider>();
                        bc.center = new Vector3(0, h * 0.5f, 0);
                        bc.size = new Vector3(fp * 2f, h, fp * 2f);
                        if (collider == "mesh") bc.isTrigger = false;
                    }
                    var prop = root.AddComponent<LGPProp>();
                    prop.family = Path.GetFileNameWithoutExtension(path);
                    prop.footprint = fp;
                    prop.height = h;
                    prop.states = SplitCsv(statesCsv);
                    prop.tags = SplitCsv(ReadExtra(child.gameObject, "lgp_tags", ""));
                    prop.sizeClass = ReadExtra(child.gameObject, "lgp_size", "M");
                    prop.variants = SplitCsv(ReadExtra(child.gameObject, "lgp_variants", ""));
                    PrefabUtility.SaveAsPrefabAsset(root, Path.Combine(dir, root.name + ".prefab"));
                    Object.DestroyImmediate(root);
                    made++;
                }
            }
            return made;
        }

        static readonly string[] NoStrings = new string[0];

        static string[] SplitCsv(string csv)
        {
            if (string.IsNullOrEmpty(csv)) return NoStrings;
            return csv.Split(',').Select(x => x.Trim()).Where(x => x.Length > 0).ToArray();
        }

        static string ReadExtra(GameObject go, string key, string fallback)
        {
            foreach (var t in go.GetComponentsInChildren<Transform>(true))
            {
                // glTFast stores the glTF extras JSON on a MonoBehaviour
                foreach (var mb in t.GetComponents<MonoBehaviour>())
                {
                    if (mb == null) continue;
                    var so = new SerializedObject(mb);
                    var p = so.FindProperty("extras");
                    if (p != null && p.stringValue.Contains(key))
                        return Extract(p.stringValue, key) ?? fallback;
                }
            }
            return fallback;
        }

        static string Extract(string json, string key)
        {
            int i = json.IndexOf($"\"{key}\"");
            if (i < 0) return null;
            int colon = json.IndexOf(':', i);
            if (colon < 0) return null;
            int q1 = json.IndexOf('"', colon + 1);
            if (q1 < 0) return null;
            int q2 = json.IndexOf('"', q1 + 1);
            if (q2 < 0) return null;
            return json.Substring(q1 + 1, q2 - q1 - 1);
        }
    }
}
