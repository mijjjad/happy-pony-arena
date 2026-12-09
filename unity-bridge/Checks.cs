// UnityBridge/Editor/Checks.cs
//
// 一条命令跑完的工程体检器。它存在的理由：AI 看不到你的画面，也点不了 Play。
// 这个脚本把「上一次点开 Play 才发现的问题」提前变成一份 JSON 报告。
//
// 放到：Assets/Editor/UnityBridge/Checks.cs
// 跑：  apply.ps1   （或手动 Unity -batchmode -quit -executeMethod UnityBridge.Checks.RunAll）
//
// 只算诊断、不改工程：唯一的写操作是生成 .meta（Unity 自己也会做）。
//
// 可选自定义参数：
//   -bridgeReport <path>      报告 JSON 输出路径
//   -bridgeGuidIndex <path>   GUID 索引 TSV 输出路径（含被 .gitignore 的资源，用于查引用）
//   -bridgeProject <path>     工程根，默认取当前工程
//   -bridgeScenes             把 Build Settings 里每个场景逐个打开再体检（慢，但查得全）

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;
using Debug = UnityEngine.Debug;
using Object = UnityEngine.Object;

namespace UnityBridge
{
    public static class Checks
    {
        static string ProjectRoot => Directory.GetParent(Application.dataPath).FullName;

        // 新增检查 = 写一个 static Check_xxx(List<Finding> f) 然后加进 Registry，不需要改别处。
        static readonly Action<List<Finding>>[] Registry =
        {
            Check_ScriptTypeNames,
            Check_MissingScripts,
            Check_Materials,
            Check_Meshes,
            Check_Textures,
            Check_Animators,
            Check_DuplicateGuids,
            Check_BuildScenes,
        };

        public static void RunAll()
        {
            var t0 = DateTime.UtcNow;
            var findings = new List<Finding>();
            var report = new Report { ranAt = t0.ToString("o") };

            foreach (var check in Registry)
            {
                var name = check.Method.Name;
                var sw = Stopwatch.StartNew();
                int before = findings.Count;
                try { check(findings); }
                catch (Exception e)
                {
                    findings.Add(Finding.Fatal(name, e.GetType().Name + ": " + e.Message + "\n" + e.StackTrace));
                }
                sw.Stop();
                report.timings.Add(new Timing { check = name, ms = sw.ElapsedMilliseconds, found = findings.Count - before });
                Debug.Log("[bridge] " + name + " -> " + (findings.Count - before) + " finding(s) in " + sw.ElapsedMilliseconds + "ms");
            }

            // 场景级检查：默认只看当前已加载的场景；-bridgeScenes 时逐个打开 Build Settings 里的场景
            report.scenePasses = RunScenePasses(findings);

            report.findings = findings;
            report.durationMs = (long)(DateTime.UtcNow - t0).TotalMilliseconds;
            report.projectPath = GetArg("-bridgeProject") ?? ProjectRoot;
            report.unityVersion = Application.unityVersion;
            report.gitHead = TryGitHead(report.projectPath);
            report.summary = Summarize(findings);

            var jsonPath = GetArg("-bridgeReport") ?? Path.Combine(report.projectPath, "bridge-report.json");
            WriteText(jsonPath, JsonUtility.ToJson(report, true));
            Debug.Log("[bridge] report -> " + jsonPath);

            var idxPath = GetArg("-bridgeGuidIndex");
            if (!string.IsNullOrEmpty(idxPath)) WriteGuidIndex(idxPath);

            bool fatal = findings.Any(x => x.severity == "error");
            EditorApplication.Exit(fatal ? 1 : (findings.Count > 0 ? 2 : 0));
        }

        // ------------------------------------------------------------------ asset checks

        // 1. .cs 里有 MonoBehaviour 类，但文件名不匹配 → Unity 挂不上脚本（最隐蔽的一类）
        static void Check_ScriptTypeNames(List<Finding> f)
        {
            foreach (var path in AllFiles("Assets", "*.cs"))
            {
                string file = Path.GetFileNameWithoutExtension(path);
                string text;
                try { text = File.ReadAllText(path); } catch { continue; }

                bool behaviour = text.Contains("MonoBehaviour") || text.Contains("ScriptableObject") ||
                                 text.Contains("StateMachineBehaviour") || text.Contains("EditorWindow") ||
                                 text.Contains("PropertyDrawer") || text.Contains("ScriptedImporter");
                if (!behaviour) continue;

                if (text.IndexOf("class " + file, StringComparison.Ordinal) >= 0) continue;
                if (text.IndexOf("struct " + file, StringComparison.Ordinal) >= 0) continue;

                f.Add(Finding.Error("script-name-mismatch",
                    Rel(path) + ": 文件名是 " + file + ".cs，但里面没有同名类型。美术/策划把这个脚本拖到对象上会显示 Missing。"));
            }
        }

        // 2. 所有 Prefab 里的 Missing Script 槽位
        static void Check_MissingScripts(List<Finding> f)
        {
            foreach (var guid in SafeFind("t:GameObject"))
            {
                var path = AssetDatabase.GUIDToAssetPath(guid);
                if (!path.EndsWith(".prefab", StringComparison.OrdinalIgnoreCase)) continue;
                var go = AssetDatabase.LoadAssetAtPath<GameObject>(path);
                if (go == null) continue;
                foreach (var t in go.GetComponentsInChildren<Transform>(true))
                {
                    int missing = t.GetComponents<Component>().Count(c => c == null);
                    if (missing > 0)
                        f.Add(Finding.Error("missing-script", path + " :: " + Hierarchy(t) + " 有 " + missing + " 个 Missing Script。"));
                }
            }
        }

        // 3. 材质：空 shader / 落到 error shader / 内置 shader 在 SRP 工程里（粉色）
        static void Check_Materials(List<Finding> f)
        {
            bool srp = CurrentRenderPipeline() is Object;
            foreach (var guid in SafeFind("t:Material"))
            {
                var path = AssetDatabase.GUIDToAssetPath(guid);
                var mat = AssetDatabase.LoadAssetAtPath<Material>(path);
                if (mat == null) { f.Add(Finding.Error("material-unloadable", path)); continue; }

                if (mat.shader == null)
                {
                    f.Add(Finding.Error("material-null-shader", path + " 的 shader 为 null（画出来是粉色）。"));
                    continue;
                }
                var n = mat.shader.name;
                if (n.IndexOf("InternalErrorShader", StringComparison.Ordinal) >= 0)
                    f.Add(Finding.Error("shader-error", path + " 落到 Hidden/InternalErrorShader。"));
                else if (srp && (n.StartsWith("Standard") || n.StartsWith("Legacy Shaders") || n == "Diffuse" || n == "Sprites/Default"))
                    f.Add(Finding.Warn("shader-pipeline-mismatch",
                        path + " 用内置 shader '" + n + "'，但工程接了 SRP（URP/HDRP）。实机多半是粉色。"));
            }
        }

        // 4. 网格：0 顶点、缺 UV、UV 全零、缺法线
        static void Check_Meshes(List<Finding> f)
        {
            foreach (var guid in SafeFind("t:Mesh"))
            {
                var path = AssetDatabase.GUIDToAssetPath(guid);
                var mesh = AssetDatabase.LoadAssetAtPath<Mesh>(path);
                if (mesh == null) continue;

                if (mesh.vertexCount == 0) { f.Add(Finding.Error("mesh-empty", path + ": 0 顶点。")); continue; }

                var uv = mesh.uv;
                if (uv == null || uv.Length == 0)
                    f.Add(Finding.Warn("mesh-no-uv", path + ": 没有 UV0（" + mesh.vertexCount + " 顶点），贴图对不上。"));
                else if (uv.Length > 0 && uv.All(c => c.x == 0f && c.y == 0f))
                    f.Add(Finding.Warn("mesh-uv-zero", path + ": UV0 全是 (0,0)，模型会是单色。"));
                else if (uv.Length != mesh.vertexCount)
                    f.Add(Finding.Warn("mesh-uv-mismatch", path + ": UV0 长度 " + uv.Length + " ≠ 顶点数 " + mesh.vertexCount + "。"));

                if (mesh.normals == null || mesh.normals.Length == 0)
                    f.Add(Finding.Warn("mesh-no-normals", path + ": 没有法线，光照会是一块平板。"));
            }
        }

        // 5. 贴图：非 2 的幂且有 mip、过大
        static void Check_Textures(List<Finding> f)
        {
            foreach (var guid in SafeFind("t:Texture2D"))
            {
                var path = AssetDatabase.GUIDToAssetPath(guid);
                var imp = AssetImporter.GetAtPath(path) as TextureImporter;
                var tex = AssetDatabase.LoadAssetAtPath<Texture2D>(path);
                if (imp == null || tex == null) continue;

                bool pot = IsPow2(tex.width) && IsPow2(tex.height);
                if (!pot && imp.textureType == TextureImporterType.Default && imp.mipmapEnabled)
                    f.Add(Finding.Info("tex-not-pot", path + ": " + tex.width + "x" + tex.height + " 非 2 的幂且开了 mipmap。"));
                if ((long)tex.width * tex.height > 4096L * 4096L)
                    f.Add(Finding.Warn("tex-huge", path + ": " + tex.width + "x" + tex.height + "，显存压力大。"));
            }
        }

        // 6. Animator：state 的 motion 为空、空 clip
        static void Check_Animators(List<Finding> f)
        {
            foreach (var guid in SafeFind("t:AnimatorController"))
            {
                var path = AssetDatabase.GUIDToAssetPath(guid);
                var ctrl = AssetDatabase.LoadAssetAtPath<UnityEditor.Animations.AnimatorController>(path);
                if (ctrl == null) continue;

                foreach (var layer in ctrl.layers)
                {
                    if (layer.stateMachine == null) continue;
                    foreach (var st in layer.stateMachine.states)
                    {
                        if (st.state == null) continue;
                        if (st.state.motion == null)
                            f.Add(Finding.Error("anim-null-motion",
                                path + " / " + layer.name + " / " + st.state.name + ": motion 是 null（进这个 state 会 T-pose 或不动）。"));
                        else
                        {
                            var clip = st.state.motion as AnimationClip;
                            if (clip != null && clip.empty)
                                f.Add(Finding.Info("anim-empty-clip", path + " / " + layer.name + " / " + st.state.name + ": 空动画。"));
                        }
                    }
                }
            }
        }

        // 7. 重复 GUID（复制资源、手工合并 .meta 后会撞）
        static void Check_DuplicateGuids(List<Finding> f)
        {
            var map = new Dictionary<string, List<string>>();
            foreach (var meta in AllFiles("Assets", "*.meta"))
            {
                var g = ReadGuidFromMeta(meta);
                if (string.IsNullOrEmpty(g)) continue;
                if (!map.TryGetValue(g, out var list)) map[g] = list = new List<string>();
                list.Add(Rel(meta.Substring(0, meta.Length - 5)));
            }
            foreach (var kv in map.Where(kv => kv.Value.Count > 1))
                f.Add(Finding.Error("duplicate-guid",
                    "GUID " + kv.Key + " 被 " + kv.Value.Count + " 个资源使用：" + string.Join(" | ", kv.Value.Take(6))));
        }

        // 8. Build Settings 里的场景文件是否存在 / 是否被移出列表
        static void Check_BuildScenes(List<Finding> f)
        {
            var scenes = EditorBuildSettings.scenes;
            if (scenes == null || scenes.Length == 0)
            {
                f.Add(Finding.Warn("no-build-scenes", "Build Settings 里没有任何场景，打包出来是空的。"));
                return;
            }
            foreach (var s in scenes)
            {
                if (!s.enabled) continue;
                if (!File.Exists(Path.Combine(ProjectRoot, s.path)))
                    f.Add(Finding.Error("build-scene-missing", "Build Settings 引用的场景不存在：" + s.path));
            }
        }

        // ------------------------------------------------------------------ scene passes

        static string[] RunScenePasses(List<Finding> f)
        {
            var done = new List<string>();

            if (HasArg("-bridgeScenes"))
            {
                foreach (var s in EditorBuildSettings.scenes.Where(s => s.enabled))
                {
                    var abs = Path.Combine(ProjectRoot, s.path);
                    if (!File.Exists(abs)) continue;
                    try
                    {
                        var scene = EditorSceneManager.OpenScene(s.path, OpenSceneMode.Single);
                        ScanLoadedScenes(f, scene.name);
                        done.Add(scene.name);
                    }
                    catch (Exception e)
                    {
                        f.Add(Finding.Fatal("scene-open-failed", s.path + ": " + e.Message));
                    }
                }
            }
            else if (SceneManager.sceneCount > 0)
            {
                ScanLoadedScenes(f, SceneManager.GetSceneAt(0).name);
                done.Add(SceneManager.GetSceneAt(0).name);
            }
            else
            {
                done.Add("(none — 加 -bridgeScenes 可以逐个打开 Build Settings 里的场景)");
            }
            return done.ToArray();
        }

        static void ScanLoadedScenes(List<Finding> f, string sceneName)
        {
            for (int i = 0; i < SceneManager.sceneCount; i++)
            {
                var scene = SceneManager.GetSceneAt(i);
                if (!scene.isLoaded) continue;
                foreach (var root in scene.GetRootGameObjects())
                foreach (var t in root.GetComponentsInChildren<Transform>(true))
                {
                    var go = t.gameObject;

                    int missing = go.GetComponents<Component>().Count(c => c == null);
                    if (missing > 0)
                        f.Add(Finding.Error("scene-missing-script",
                            sceneName + " :: " + Hierarchy(t) + " 有 " + missing + " 个 Missing Script。"));

                    foreach (var c in go.GetComponents<Component>().Where(c => c != null && !(c is Transform)))
                    foreach (var prop in SerializedFields(c))
                    {
                        if (prop.propertyType != SerializedPropertyType.ObjectReference) continue;
                        if (prop.objectReferenceValue != null || prop.hasMultipleDifferentValues) continue;
                        if (prop.propertyPath.Contains(".Array.data[")) continue; // 空数组槽不算丢引用
                        f.Add(Finding.Warn("scene-empty-ref",
                            sceneName + " :: " + Hierarchy(t) + " → " + c.GetType().Name + "." + prop.displayName +
                            " 为空（" + prop.propertyPath + "）。"));
                    }
                }
            }
        }

        static IEnumerable<SerializedProperty> SerializedFields(Component c)
        {
            var so = new SerializedObject(c);
            var it = so.GetIterator();
            while (it.NextVisible(true)) yield return it.Copy();
        }

        // ------------------------------------------------------------------ helpers

        static IEnumerable<string> AllFiles(string relRoot, string pattern)
        {
            var root = Path.Combine(ProjectRoot, relRoot);
            if (!Directory.Exists(root)) yield break;
            IEnumerable<string> all;
            try { all = Directory.EnumerateFiles(root, pattern, SearchOption.AllDirectories); }
            catch { yield break; }

            foreach (var p in all)
            {
                var norm = p.Replace('\\', '/');
                if (norm.Contains("/Library/") || norm.Contains("/Temp/") || norm.Contains("/obj/")) continue;
                yield return p;
            }
        }

        static IEnumerable<string> SafeFind(string filter)
        {
            string[] r;
            try { r = AssetDatabase.FindAssets(filter); } catch { yield break; }
            foreach (var g in r) yield return g;
        }

        static string Rel(string absPath)
        {
            var p = absPath.Replace('\\', '/');
            var root = ProjectRoot.Replace('\\', '/').TrimEnd('/') + "/";
            return p.StartsWith(root, StringComparison.OrdinalIgnoreCase) ? p.Substring(root.Length) : p;
        }

        static string Hierarchy(Transform t)
        {
            var stack = new List<string>();
            for (var c = t; c != null; c = c.parent) stack.Add(c.name);
            stack.Reverse();
            return string.Join("/", stack);
        }

        static string ReadGuidFromMeta(string metaPath)
        {
            try
            {
                using (var r = new StreamReader(metaPath))
                {
                    for (int i = 0; i < 8; i++)
                    {
                        var line = r.ReadLine();
                        if (line == null) break;
                        if (line.StartsWith("guid:", StringComparison.Ordinal)) return line.Substring(5).Trim();
                    }
                }
            }
            catch { }
            return null;
        }

        // 反射读，避免在没有装 SRP 包的工程里编译失败
        static object CurrentRenderPipeline()
        {
            try
            {
                var t = Type.GetType("UnityEngine.Rendering.GraphicsSettings, UnityEngine.CoreModule");
                var p = t?.GetProperty("currentRenderPipeline", BindingFlags.Public | BindingFlags.Static);
                return p?.GetValue(null);
            }
            catch { return null; }
        }

        static bool IsPow2(int v) { return v > 0 && (v & (v - 1)) == 0; }

        static bool HasArg(string name)
        {
            var a = Environment.GetCommandLineArgs();
            return a.Any(x => string.Equals(x, name, StringComparison.OrdinalIgnoreCase));
        }

        static string GetArg(string name)
        {
            var a = Environment.GetCommandLineArgs();
            for (int i = 0; i < a.Length - 1; i++)
                if (string.Equals(a[i], name, StringComparison.OrdinalIgnoreCase)) return a[i + 1];
            return null;
        }

        static string TryGitHead(string project)
        {
            try
            {
                var headFile = Path.Combine(project, ".git", "HEAD");
                if (!File.Exists(headFile)) return null;
                var h = File.ReadAllText(headFile).Trim();
                if (!h.StartsWith("ref: ", StringComparison.Ordinal)) return h;
                var refPath = Path.Combine(project, ".git", h.Substring(5).Replace('/', Path.DirectorySeparatorChar));
                return File.Exists(refPath) ? File.ReadAllText(refPath).Trim() : h;
            }
            catch { return null; }
        }

        static string Summarize(List<Finding> f)
        {
            return "error=" + f.Count(x => x.severity == "error") +
                   " warn=" + f.Count(x => x.severity == "warn") +
                   " info=" + f.Count(x => x.severity == "info");
        }

        static void WriteText(string path, string text)
        {
            var dir = Path.GetDirectoryName(path);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            File.WriteAllText(path, text, new UTF8Encoding(false));
        }

        static void WriteGuidIndex(string path)
        {
            var sb = new StringBuilder();
            sb.AppendLine("guid\tassetPath");
            int n = 0;
            foreach (var meta in AllFiles("Assets", "*.meta"))
            {
                var g = ReadGuidFromMeta(meta);
                if (string.IsNullOrEmpty(g)) continue;
                sb.AppendLine(g + "\t" + Rel(meta.Substring(0, meta.Length - 5)));
                n++;
            }
            WriteText(path, sb.ToString());
            Debug.Log("[bridge] guid index -> " + path + " (" + n + " entries, 含被 .gitignore 的资源)");
        }

        // ------------------------------------------------------------------ data

        [Serializable]
        public class Finding
        {
            public string severity;
            public string code;
            public string message;

            public static Finding Error(string c, string m) { return new Finding { severity = "error", code = c, message = m }; }
            public static Finding Warn(string c, string m) { return new Finding { severity = "warn", code = c, message = m }; }
            public static Finding Info(string c, string m) { return new Finding { severity = "info", code = c, message = m }; }
            public static Finding Fatal(string c, string m) { return new Finding { severity = "error", code = "fatal:" + c, message = m }; }
        }

        [Serializable]
        public class Timing
        {
            public string check;
            public long ms;
            public int found;
        }

        [Serializable]
        public class Report
        {
            public string ranAt;
            public string projectPath;
            public string unityVersion;
            public string gitHead;
            public string summary;
            public long durationMs;
            public string[] scenePasses = new string[0];
            public List<Finding> findings = new List<Finding>();
            public List<Timing> timings = new List<Timing>();
        }
    }
}
