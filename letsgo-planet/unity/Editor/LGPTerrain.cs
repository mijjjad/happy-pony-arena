// LET GO — build the playable Unity Terrain from the exported heightmap.
//
// The planet is exported twice: a full planet mesh for orbit/skybox, and the
// playable basin as a 64 m tile with a 16-bit heightmap. This tool turns the
// tile into a real Unity Terrain with the four terrain layers our splat map
// expects, so the player can walk on it with standard physics, painting and
// grass/detail systems.
using System.IO;
using UnityEditor;
using UnityEngine;

namespace LetsGo.EditorTools
{
    public static class LGPTerrain
    {
        [MenuItem("LET GO/Build playable terrain")]
        public static void Build()
        {
            const string root = "Assets/LetsGo/planet";
            var sizeJson = Path.Combine(root, "planet_meta.json");
            if (!File.Exists(sizeJson))
            {
                Debug.LogError("[LET GO] planet_meta.json missing — run tools/build_all first.");
                return;
            }
            var meta = SimpleJson.Parse(File.ReadAllText(sizeJson));

            float radius = meta.GetFloat("radius_m", 150f);
            float hmin = meta.GetFloat("height_min_m", -25f);
            float hmax = meta.GetFloat("height_max_m", 50f);
            var basin = meta.GetNode("basin");
            float size = basin != null ? basin.GetFloat("size_m", 64f) : 64f;
            // the basin block writes hmin / hmax (metres, local frame)
            float bhmin = basin != null ? basin.GetFloat("hmin", hmin) : hmin;
            float bhmax = basin != null ? basin.GetFloat("hmax", hmax) : hmax;

            var data = new TerrainData();
            data.heightmapResolution = 513;
            data.size = new Vector3(size, bhmax - bhmin, size);

            // The tile has its own heightmap in its own local frame. Using
            // heightmap_r16.png (the whole planet, equirectangular) here would
            // squash every continent into 64 metres.
            string hmName = basin != null ? basin.GetString("heightmap", "basin_heightmap_r16.png")
                                          : "basin_heightmap_r16.png";
            var tex = AssetDatabase.LoadAssetAtPath<Texture2D>(
                Path.Combine(root, hmName).Replace("\\", "/"));
            // the PNG must be imported as a single-channel, non-sRGB, no-compression
            // texture or the heights come back gamma-encoded and quantised
            if (tex != null && tex.isReadable)
            {
                var cols = tex.GetPixels();
                int n = Mathf.Min(513, tex.width);
                var h = new float[n, n];
                for (int y = 0; y < n; y++)
                    for (int x = 0; x < n; x++)
                        h[y, x] = cols[(y * tex.width / n) * tex.width + (x * tex.width / n)].r;
                data.SetHeights(0, 0, h);
            }
            else
            {
                Debug.LogWarning("[LET GO] basin heightmap missing or not readable — " +
                                 "set Read/Write and format R16 in its import settings.");
            }

            // terrain layers (in the order of biomes_raw channels)
            string[] layerNames = { "rock", "dry_grass", "lush_grass", "churn_mud" };
            var layers = new TerrainLayer[layerNames.Length];
            for (int i = 0; i < layerNames.Length; i++)
            {
                var l = new TerrainLayer();
                l.diffuseTexture = AssetDatabase.LoadAssetAtPath<Texture2D>(
                    $"Assets/LetsGo/textures/{layerNames[i]}_basecolor.jpg") ??
                    AssetDatabase.LoadAssetAtPath<Texture2D>(
                    $"Assets/LetsGo/textures/{layerNames[i]}_basecolor.png");
                l.normalMapTexture = AssetDatabase.LoadAssetAtPath<Texture2D>(
                    $"Assets/LetsGo/textures/{layerNames[i]}_normal.jpg") ??
                    AssetDatabase.LoadAssetAtPath<Texture2D>(
                    $"Assets/LetsGo/textures/{layerNames[i]}_normal.png");
                l.tileSize = new Vector2(8, 8);
                layers[i] = l;
            }
            data.terrainLayers = layers;
            data.alphamapResolution = 512;

            // splat: biomes_raw.png channels are R rock, G dry grass, B lush,
            // A mud. Unity Terrain wants an alphamap in exactly that order.
            // only the tile's own splat is in the right frame; biomes_raw.png is
            // the whole planet and would paint a continent onto 64 metres
            string splatName = basin != null ? basin.GetString("splat", "basin_splat.png")
                                             : "basin_splat.png";
            var splat = AssetDatabase.LoadAssetAtPath<Texture2D>(
                Path.Combine(root, splatName).Replace("\\", "/"));
            if (splat != null && splat.isReadable)
            {
                int res = data.alphamapResolution;
                int src = splat.width;
                var px = splat.GetPixels();
                var alpha = new float[res, res, layerNames.Length];
                for (int y = 0; y < res; y++)
                    for (int x = 0; x < res; x++)
                    {
                        var c = px[(y * src / res) * src + (x * src / res)];
                        alpha[y, x, 0] = c.r; alpha[y, x, 1] = c.g;
                        alpha[y, x, 2] = c.b; alpha[y, x, 3] = c.a;
                    }
                data.SetAlphamaps(0, 0, alpha);
            }

            var go = new GameObject("LGP_PlayableBasin");
            var terrain = go.AddComponent<Terrain>();
            terrain.terrainData = data;
            var col = go.AddComponent<TerrainCollider>();
            col.terrainData = data;

            Directory.CreateDirectory("Assets/LetsGo/terrain");
            AssetDatabase.CreateAsset(data, "Assets/LetsGo/terrain/BasinTerrain.asset");
            foreach (var l in layers) AssetDatabase.AddObjectToAsset(l, data);
            AssetDatabase.SaveAssets();
            Selection.activeGameObject = go;
            Debug.Log($"[LET GO] terrain {size:0} m built from {root} (planet radius {radius:0} m)");
        }
    }

    // tiny JSON reader: enough for planet_meta.json, no external dependencies
    public class SimpleJson
    {
        readonly string s;
        int i;
        SimpleJson(string src) { s = src; }

        public static SimpleJson Parse(string src) => new SimpleJson(src);

        public SimpleJson GetNode(string key)
        {
            i = 0;
            return Find(key) ? ParseObject() : null;
        }

        public float GetFloat(string key, float fallback)
        {
            i = 0;
            if (!Find(key)) return fallback;
            while (i < s.Length && (s[i] == ':' || s[i] == ' ')) i++;
            int start = i;
            while (i < s.Length && (char.IsDigit(s[i]) || s[i] == '-' || s[i] == '.' ||
                                    s[i] == 'e' || s[i] == 'E' || s[i] == '+')) i++;
            return float.TryParse(s.Substring(start, i - start),
                                  System.Globalization.NumberStyles.Float,
                                  System.Globalization.CultureInfo.InvariantCulture, out var v)
                ? v : fallback;
        }

        /// <summary>String value of a key, e.g. a file name. Falls back on a miss.</summary>
        public string GetString(string key, string fallback)
        {
            i = 0;
            if (!Find(key)) return fallback;
            int q1 = s.IndexOf('"', i + 1);
            if (q1 < 0) return fallback;
            int q2 = s.IndexOf('"', q1 + 1);
            if (q2 < 0) return fallback;
            return s.Substring(q1 + 1, q2 - q1 - 1);
        }

        bool Find(string key)
        {
            var token = $"\"{key}\"";
            int at = s.IndexOf(token, i, System.StringComparison.Ordinal);
            if (at < 0) return false;
            i = at + token.Length;
            return true;
        }

        SimpleJson ParseObject()
        {
            int depth = 0;
            int start = -1;
            for (int k = i; k < s.Length; k++)
            {
                if (s[k] == '{') { if (depth == 0) start = k; depth++; }
                else if (s[k] == '}') { depth--; if (depth == 0) return new SimpleJson(s.Substring(start, k - start + 1)); }
            }
            return null;
        }
    }
}
