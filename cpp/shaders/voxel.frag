#version 330 core

in vec2 vLocalUV;
in vec2 vTileOrigin;
in vec3 vNormal;
in float vAO;
in float vEmissive;
in float vViewDist;

uniform sampler2D uAtlas;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uAmbientColor;
uniform vec3 uFogColor;
uniform float uFogStart;
uniform float uFogEnd;

out vec4 fragColor;

const float TILE_SIZE = 1.0 / 16.0;
const float TILE_PAD = 0.0006;
const float TILE_INNER = TILE_SIZE - TILE_PAD * 2.0;

void main() {
  vec2 uv = vTileOrigin + TILE_PAD + fract(vLocalUV) * TILE_INNER;
  vec4 tex = textureGrad(uAtlas, uv, dFdx(vLocalUV) * TILE_INNER, dFdy(vLocalUV) * TILE_INNER);
  if (tex.a < 0.15) discard;

  float nDotL = max(dot(vNormal, uSunDir), 0.0);
  float faceShade = 0.88;
  if (vNormal.y > 0.5) faceShade = 1.0;
  else if (vNormal.y < -0.5) faceShade = 0.55;
  else if (abs(vNormal.x) > 0.5) faceShade = 0.78;

  float ao = mix(0.42, 1.0, vAO);
  vec3 lit = tex.rgb * (uAmbientColor * faceShade + uSunColor * nDotL * 0.72) * ao;
  vec3 color = max(lit, tex.rgb * vEmissive * 1.15);

  float fogFactor = clamp((vViewDist - uFogStart) / max(uFogEnd - uFogStart, 1.0), 0.0, 1.0);
  color = mix(color, uFogColor, fogFactor * fogFactor);

  fragColor = vec4(color, tex.a);
}
