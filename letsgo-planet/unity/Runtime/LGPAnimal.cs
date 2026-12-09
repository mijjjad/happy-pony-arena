// LET GO — runtime marker + behaviour hooks for an imported animal.
//
// The GLB carries everything the game needs as glTF extras; this component is
// the place where the project's own logic meets the asset. It deliberately does
// no movement: animal AI lives in the game code, this only exposes the data and
// the animation clip names so designers can wire states in the Animator.
using UnityEngine;

namespace LetsGo
{
    [DisallowMultipleComponent]
    public class LGPAnimal : MonoBehaviour
    {
        [Header("From the asset (glTF extras)")]
        public string species = "";
        public string scaleNote = "";
        public string[] clips = new string[0];

        [Header("Tuning")]
        [Tooltip("Eye height above the root, used to aim the camera-trap raycast.")]
        public float eyeHeight = 0.8f;
        [Tooltip("Body radius used for soft avoidance between animals.")]
        public float bodyRadius = 0.35f;
        [Tooltip("Metres per second this species walks/trots/canters at.")]
        public float walkSpeed = 1.2f, trotSpeed = 2.4f, canterSpeed = 5.0f;

        [Header("Reactions")]
        [Range(0, 1)] public float skittishness = 0.5f;
        [Tooltip("How close the player can get before the animal reacts.")]
        public float comfortRadius = 12f;

        Animator _anim;

        void Awake()
        {
            _anim = GetComponentInChildren<Animator>();
        }

        /// <summary>Play a clip by name if the controller has it.</summary>
        public bool Play(string clip, float crossfade = 0.25f)
        {
            if (_anim == null || string.IsNullOrEmpty(clip)) return false;
            foreach (var c in clips)
                if (c == clip) { _anim.CrossFadeInFixedTime(clip, crossfade); return true; }
            return false;
        }

        /// <summary>Speed that matches the current gait clip, for root motion-free movement.</summary>
        public float SpeedFor(string clip)
        {
            switch (clip)
            {
                case "Walk": return walkSpeed;
                case "Trot": return trotSpeed;
                case "Canter":
                case "Gallop": return canterSpeed;
                default: return 0f;
            }
        }

        void OnDrawGizmosSelected()
        {
            Gizmos.color = new Color(0.35f, 0.7f, 1f, 0.35f);
            Gizmos.DrawWireSphere(transform.position, comfortRadius);
            Gizmos.color = new Color(1f, 0.6f, 0.2f, 0.5f);
            Gizmos.DrawWireSphere(transform.position + Vector3.up * eyeHeight, 0.06f);
        }
    }
}
