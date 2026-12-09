// LET GO — animal coat shader (URP + Built-in compatible surface).
//
// Two passes are not needed: the whole animal is one material graph driven by
// the exported glTF maps (base colour / normal / ORM) plus the fur-card alpha.
//
// Properties map 1:1 to what tools/export.py writes into the GLB materials, so
// Unity's glTF importer fills them in automatically:
//   _BaseMap        {coat}_basecolor.jpg
//   _BumpMap        {coat}_normal.jpg
//   _OcclusionMap   {coat}_orm.jpg  (G = roughness, B = metallic)
//   _FurMask        {coat}_fur_shell.png (alpha = strand mask, RGB = tint)
//
// Extra behaviour (all optional, zero cost if off):
//   _WindStrength  sways the fur cards on the vertex level using world noise
//   _Wetness       darkens and glosses the coat (rain, marsh, after the lake
//                  comes back)
//   _RimColor      thin cold rim light — the look we gave the wolves
Shader "LGP/Fur"
{
    Properties
    {
        _BaseMap ("Coat (RGB)", 2D) = "white" {}
        _Color ("Coat Tint", Color) = (1,1,1,1)
        _BumpMap ("Coat Normal", 2D) = "bump" {}
        _BumpScale ("Normal Scale", Float) = 1.0
        _OcclusionMap ("ORM (G rough / B metal)", 2D) = "white" {}
        _FurMask ("Fur Card (A mask)", 2D) = "white" {}
        _Cutoff ("Card Alpha Cutoff", Range(0,1)) = 0.42
        _IsCard ("Is Fur Card", Range(0,1)) = 1
        _Smoothness ("Smoothness", Range(0,1)) = 0.18
        _Wetness ("Wetness", Range(0,1)) = 0
        _WindStrength ("Fur Wind", Range(0,0.3)) = 0.02
        _WindSpeed ("Wind Speed", Float) = 1.4
        [HDR] _RimColor ("Rim Colour", Color) = (0.42,0.55,0.75,1)
        _RimPower ("Rim Power", Range(0.5,8)) = 3.0
        _RimStrength ("Rim Strength", Range(0,2)) = 0.25
    }
    SubShader
    {
        Tags { "RenderType"="Opaque" "Queue"="Geometry" "RenderPipeline"="UniversalPipeline" }
        Cull Off               // fur cards are single sided planes
        ZWrite On

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"

        TEXTURE2D(_BaseMap);      SAMPLER(sampler_BaseMap);
        TEXTURE2D(_BumpMap);      SAMPLER(sampler_BumpMap);
        TEXTURE2D(_OcclusionMap); SAMPLER(sampler_OcclusionMap);
        TEXTURE2D(_FurMask);      SAMPLER(sampler_FurMask);

        CBUFFER_START(UnityPerMaterial)
            float4 _BaseMap_ST;
            float4 _Color;
            float  _BumpScale;
            float  _Cutoff;
            float  _IsCard;
            float  _Smoothness;
            float  _Wetness;
            float  _WindStrength;
            float  _WindSpeed;
            float4 _RimColor;
            float  _RimPower;
            float  _RimStrength;
        CBUFFER_END

        // cheap 3D value noise for the wind offset
        float hash31(float3 p)
        {
            p = frac(p * 0.3183099 + float3(0.1, 0.2, 0.3));
            p *= 17.0;
            return frac(p.x * p.y * p.z * (p.x + p.y + p.z));
        }
        float noise31(float3 x)
        {
            float3 i = floor(x);
            float3 f = frac(x);
            f = f * f * (3.0 - 2.0 * f);
            return lerp(lerp(lerp(hash31(i + float3(0,0,0)), hash31(i + float3(1,0,0)), f.x),
                             lerp(hash31(i + float3(0,1,0)), hash31(i + float3(1,1,0)), f.x), f.y),
                        lerp(lerp(hash31(i + float3(0,0,1)), hash31(i + float3(1,0,1)), f.x),
                             lerp(hash31(i + float3(0,1,1)), hash31(i + float3(1,1,1)), f.x), f.y), f.z);
        }
        ENDHLSL

        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode"="UniversalForward" }

            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE
            #pragma multi_compile _ _ADDITIONAL_LIGHTS
            #pragma multi_compile_fragment _ _SHADOWS_SOFT

            struct Attributes
            {
                float4 positionOS : POSITION;
                float3 normalOS   : NORMAL;
                float4 tangentOS  : TANGENT;
                float2 uv         : TEXCOORD0;
                float4 color      : COLOR;
            };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float2 uv         : TEXCOORD0;
                float3 normalWS   : TEXCOORD1;
                float3 tangentWS  : TEXCOORD2;
                float3 bitangentWS: TEXCOORD3;
                float3 positionWS : TEXCOORD4;
                float4 shadowCoord: TEXCOORD5;
                float4 color      : COLOR;
            };

            Varyings vert (Attributes v)
            {
                Varyings o = (Varyings)0;
                float3 posWS = TransformObjectToWorld(v.positionOS.xyz);
                // Fur cards carry their strand mask in UV; the v coordinate runs
                // root->tip, so we only displace the outer half.
                float strand = saturate(v.uv.y);
                if (_WindStrength > 0.0001)
                {
                    float t = _Time.y * _WindSpeed;
                    float n = noise31(posWS * 1.7 + float3(t, 0, t * 0.6));
                    float3 dir = normalize(float3(n - 0.5, 0.15, n * 0.7 - 0.35));
                    posWS += dir * (strand * _WindStrength);
                }
                o.positionWS = posWS;
                o.positionCS = TransformWorldToHClip(posWS);
                o.uv = TRANSFORM_TEX(v.uv, _BaseMap);
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                float3 tangentWS = TransformObjectToWorldDir(v.tangentOS.xyz);
                o.tangentWS = tangentWS;
                o.bitangentWS = cross(o.normalWS, tangentWS) * v.tangentOS.w;
                o.color = v.color;
                o.shadowCoord = TransformWorldToShadowCoord(posWS);
                return o;
            }

            half4 frag (Varyings i, half facing : VFACE) : SV_Target
            {
                half4 coat = SAMPLE_TEXTURE2D(_BaseMap, sampler_BaseMap, i.uv) * _Color;
                half4 mask = SAMPLE_TEXTURE2D(_FurMask, sampler_FurMask, i.uv);
                // Body and card meshes share this shader. The body material is
                // exported with _Cutoff = 0 (nothing clipped); the card material
                // with _Cutoff = 0.42, so the strand holes punch through.
                clip(mask.a - _Cutoff);
                // cards carry the coat colour in RGB; the body ignores it
                half3 tint = lerp(half3(1, 1, 1), mask.rgb, _IsCard);

                half3 nTS = UnpackNormalScale(SAMPLE_TEXTURE2D(_BumpMap, sampler_BumpMap, i.uv), _BumpScale);
                half3 nWS = normalize(i.tangentWS * nTS.x + i.bitangentWS * nTS.y + i.normalWS * nTS.z);
                nWS *= facing > 0 ? 1.0 : -1.0;   // two-sided cards light correctly

                half4 orm = SAMPLE_TEXTURE2D(_OcclusionMap, sampler_OcclusionMap, i.uv);
                half smooth = saturate(_Smoothness * (1.0 - _Wetness * 0.7) + _Wetness * 0.35);
                half3 albedo = coat.rgb * tint;
                // wet fur darkens and desaturates a little
                albedo = lerp(albedo, albedo * half3(0.62, 0.66, 0.72), _Wetness);

                InputData inputData = (InputData)0;
                inputData.positionWS = i.positionWS;
                inputData.normalWS = nWS;
                inputData.viewDirectionWS = SafeNormalize(_WorldSpaceCameraPos - i.positionWS);
                inputData.shadowCoord = i.shadowCoord;
                inputData.fogCoord = 0;
                inputData.vertexLighting = 0;
                inputData.bakedGI = SampleSH(nWS);
                inputData.normalizedScreenSpaceUV = GetNormalizedScreenSpaceUV(i.positionCS);

                SurfaceData surface = (SurfaceData)0;
                surface.albedo = albedo;
                surface.metallic = orm.b * 0.1;
                surface.specular = half3(0.04, 0.04, 0.04);
                surface.smoothness = smooth;
                surface.normalTS = nTS;
                surface.occlusion = lerp(1.0, orm.r, 0.85);
                surface.alpha = 1.0;

                half4 color = UniversalFragmentPBR(inputData, surface);

                // cold rim light: this is what makes the wolves read as "blue"
                half rim = pow(1.0 - saturate(dot(nWS, inputData.viewDirectionWS)), _RimPower);
                color.rgb += _RimColor.rgb * rim * _RimStrength * surface.occlusion;
                return color;
            }
            ENDHLSL
        }

        UsePass "Universal Render Pipeline/Lit/ShadowCaster"
    }
    FallBack "Universal Render Pipeline/Lit"
}
