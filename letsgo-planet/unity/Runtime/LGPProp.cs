// LET GO — runtime marker for a placed prop.
//
// The registry in tools/props_registry.py writes footprint, height, allowed
// world states and gameplay tags into each prop's glTF extras; glTFast exposes
// those as userData. This component holds them for the placement and interaction
// systems, plus the three-state visuals the design doc asks for.
using UnityEngine;

namespace LetsGo
{
    public enum LGPWorldState { Dry = 0, Restored = 1, Anomaly = 2 }

    [DisallowMultipleComponent]
    public class LGPProp : MonoBehaviour
    {
        public string family = "misc";
        public float footprint = 0.5f;
        public float height = 1f;
        public string[] states = { "restored" };
        public string[] tags = new string[0];

        [Header("Catalogue")]
        [Tooltip("S = hand scale, M = placeable, L = landmark.")]
        public string sizeClass = "M";

        [Tooltip("Same object in another world state (dry <-> restored <-> anomaly).")]
        public string[] variants = new string[0];

        [Header("States")]
        public LGPWorldState currentState = LGPWorldState.Dry;

        [Tooltip("Optional variant children named _dry / _restored / _anomaly.")]
        public GameObject dryVariant, restoredVariant, anomalyVariant;

        public bool IsActiveIn(LGPWorldState s)
        {
            switch (s)
            {
                case LGPWorldState.Dry: return Has("dry");
                case LGPWorldState.Restored: return Has("restored");
                case LGPWorldState.Anomaly: return Has("anomaly");
            }
            return false;
        }

        public bool Has(string tag)
        {
            foreach (var t in tags) if (t == tag) return true;
            return false;
        }

        /// <summary>Snap the prop onto the terrain or a collider under it.</summary>
        public void SnapToGround(float offset = 0f)
        {
            if (Physics.Raycast(transform.position + Vector3.up * 50f, Vector3.down,
                                out var hit, 200f))
                transform.position = hit.point + Vector3.up * offset;
        }

        void OnDrawGizmosSelected()
        {
            Gizmos.color = new Color(0.5f, 0.9f, 0.5f, 0.4f);
            Gizmos.DrawWireSphere(transform.position, footprint);
            Gizmos.DrawLine(transform.position, transform.position + Vector3.up * height);
        }
    }
}
