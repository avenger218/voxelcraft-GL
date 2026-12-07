export const TERRAIN_VERTEX_SHADER = `#version 300 es
precision highp float;

// Packed 12-byte vertex layout:
// aPosFace:  (lx, ly, lz, faceId 0..5) as UNSIGNED_BYTE
// aTileAttr: (tileIdx 0..255, ao 0..3, emissive 0..255, unused) as UNSIGNED_BYTE
// aQuadUV:   (localU, localV, 0, 0) as UNSIGNED_BYTE (greedy quad dimensions up to 96)
layout(location = 0) in vec4 aPosFace;
layout(location = 1) in vec4 aTileAttr;
layout(location = 2) in vec2 aQuadUV;

uniform mat4 uViewProj;
uniform vec3 uCameraPos;
uniform vec3 uChunkOrigin;

out vec2 vLocalUV;
out vec2 vTileOrigin;
out vec3 vNormal;
out float vAO;
out float vEmissive;
out float vViewDist;

const vec3 NORMALS[6] = vec3[6](
  vec3( 0.0,  1.0,  0.0),
  vec3( 0.0, -1.0,  0.0),
  vec3( 1.0,  0.0,  0.0),
  vec3(-1.0,  0.0,  0.0),
  vec3( 0.0,  0.0,  1.0),
  vec3( 0.0,  0.0, -1.0)
);

const float AO_LUT[4] = float[4](0.22, 0.56, 0.80, 1.0);

void main() {
  vec3 worldPos = uChunkOrigin + aPosFace.xyz;
  int faceId = int(aPosFace.w + 0.5);
  vNormal = NORMALS[clamp(faceId, 0, 5)];

  int tileIdx = int(aTileAttr.x + 0.5);
  float tx = float(tileIdx % 16) / 16.0;
  float ty = float(tileIdx / 16) / 16.0;
  vTileOrigin = vec2(tx, ty);
  vLocalUV = aQuadUV;

  int aoIdx = int(aTileAttr.y + 0.5);
  vAO = AO_LUT[clamp(aoIdx, 0, 3)];
  vEmissive = aTileAttr.z / 255.0;

  vViewDist = length(worldPos - uCameraPos);
  gl_Position = uViewProj * vec4(worldPos, 1.0);
}
`;

export const TERRAIN_FRAGMENT_SHADER = `#version 300 es
precision highp float;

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
uniform float uUseAO;

out vec4 fragColor;

const float TILE_SIZE = 1.0 / 16.0;
const float TILE_PAD = 0.0006;
const float TILE_INNER = TILE_SIZE - TILE_PAD * 2.0;

void main() {
  // Mip-safe greedy quad tiling inside atlas sub-tile
  vec2 wrapped = fract(vLocalUV);
  vec2 uv = vTileOrigin + TILE_PAD + wrapped * TILE_INNER;
  vec2 dx = dFdx(vLocalUV) * TILE_INNER;
  vec2 dy = dFdy(vLocalUV) * TILE_INNER;

  vec4 tex = textureGrad(uAtlas, uv, dx, dy);
  if (tex.a < 0.15) {
    discard;
  }

  float nDotL = max(dot(vNormal, uSunDir), 0.0);
  float faceShade = 0.88;
  if (vNormal.y > 0.5) faceShade = 1.0;
  else if (vNormal.y < -0.5) faceShade = 0.55;
  else if (abs(vNormal.x) > 0.5) faceShade = 0.78;

  float ao = mix(1.0, mix(0.42, 1.0, vAO), uUseAO);
  vec3 lit = tex.rgb * (uAmbientColor * faceShade + uSunColor * nDotL * 0.72) * ao;
  vec3 color = max(lit, tex.rgb * vEmissive * 1.15);

  float fogFactor = clamp((vViewDist - uFogStart) / max(uFogEnd - uFogStart, 1.0), 0.0, 1.0);
  color = mix(color, uFogColor, fogFactor * fogFactor);

  fragColor = vec4(color, tex.a);
}
`;

export const WATER_VERTEX_SHADER = `#version 300 es
precision highp float;

layout(location = 0) in vec4 aPosFace;
layout(location = 1) in vec4 aTileAttr;
layout(location = 2) in vec2 aQuadUV;

uniform mat4 uViewProj;
uniform vec3 uCameraPos;
uniform vec3 uChunkOrigin;
uniform float uTime;
uniform float uAnimateWater;

out vec2 vLocalUV;
out vec2 vTileOrigin;
out vec3 vNormal;
out vec3 vWorldPos;
out float vViewDist;

const vec3 NORMALS[6] = vec3[6](
  vec3( 0.0,  1.0,  0.0),
  vec3( 0.0, -1.0,  0.0),
  vec3( 1.0,  0.0,  0.0),
  vec3(-1.0,  0.0,  0.0),
  vec3( 0.0,  0.0,  1.0),
  vec3( 0.0,  0.0, -1.0)
);

void main() {
  vec3 pos = uChunkOrigin + aPosFace.xyz;
  int faceId = int(aPosFace.w + 0.5);
  vec3 norm = NORMALS[clamp(faceId, 0, 5)];

  if (norm.y > 0.5) {
    pos.y -= 0.12;
    if (uAnimateWater > 0.5) {
      pos.y += sin(pos.x * 1.3 + uTime * 2.1) * 0.03 + cos(pos.z * 1.1 + uTime * 1.7) * 0.03;
    }
  }

  int tileIdx = int(aTileAttr.x + 0.5);
  vTileOrigin = vec2(float(tileIdx % 16) / 16.0, float(tileIdx / 16) / 16.0);
  vLocalUV = aQuadUV + vec2(0.0, uTime * 0.12 * uAnimateWater);
  vWorldPos = pos;
  vNormal = norm;
  vViewDist = length(pos - uCameraPos);
  gl_Position = uViewProj * vec4(pos, 1.0);
}
`;

export const WATER_FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec2 vLocalUV;
in vec2 vTileOrigin;
in vec3 vNormal;
in vec3 vWorldPos;
in float vViewDist;

uniform sampler2D uAtlas;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uAmbientColor;
uniform vec3 uFogColor;
uniform vec3 uCameraPos;
uniform float uFogStart;
uniform float uFogEnd;

out vec4 fragColor;

const float TILE_SIZE = 1.0 / 16.0;
const float TILE_PAD = 0.0006;
const float TILE_INNER = TILE_SIZE - TILE_PAD * 2.0;

void main() {
  vec2 wrapped = fract(vLocalUV);
  vec2 uv = vTileOrigin + TILE_PAD + wrapped * TILE_INNER;
  vec2 dx = dFdx(vLocalUV) * TILE_INNER;
  vec2 dy = dFdy(vLocalUV) * TILE_INNER;
  vec4 tex = textureGrad(uAtlas, uv, dx, dy);

  vec3 viewDir = normalize(uCameraPos - vWorldPos);
  float fresnel = pow(1.0 - max(dot(viewDir, vec3(0.0, 1.0, 0.0)), 0.0), 3.0);

  vec3 halfVec = normalize(uSunDir + viewDir);
  float spec = pow(max(dot(vNormal, halfVec), 0.0), 32.0) * 0.55;

  float nDotL = max(dot(vNormal, uSunDir), 0.0);
  vec3 base = tex.rgb * (uAmbientColor + uSunColor * nDotL * 0.65) + uSunColor * spec;
  base = mix(base, uFogColor, fresnel * 0.35);

  float fogFactor = clamp((vViewDist - uFogStart) / max(uFogEnd - uFogStart, 1.0), 0.0, 1.0);
  base = mix(base, uFogColor, fogFactor * fogFactor);

  fragColor = vec4(base, mix(0.72, 0.90, fresnel));
}
`;

export const LINE_VERTEX_SHADER = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPosition;
uniform mat4 uViewProj;
uniform vec3 uOffset;
uniform float uScale;

void main() {
  vec3 world = aPosition * uScale + uOffset;
  gl_Position = uViewProj * vec4(world, 1.0);
}
`;

export const LINE_FRAGMENT_SHADER = `#version 300 es
precision highp float;

uniform vec4 uColor;
out vec4 fragColor;

void main() {
  fragColor = uColor;
}
`;

export const PARTICLE_VERTEX_SHADER = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec3 aColor;

uniform mat4 uViewProj;

out vec3 vColor;

void main() {
  vColor = aColor;
  gl_Position = uViewProj * vec4(aPosition, 1.0);
  gl_PointSize = 7.0;
}
`;

export const PARTICLE_FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec3 vColor;
out vec4 fragColor;

void main() {
  fragColor = vec4(vColor, 1.0);
}
`;

export const SKY_VERTEX_SHADER = `#version 300 es
precision highp float;

layout(location = 0) in vec2 aPosition;
out vec2 vNdc;

void main() {
  vNdc = aPosition;
  gl_Position = vec4(aPosition, 0.9999, 1.0);
}
`;

export const SKY_FRAGMENT_SHADER = `#version 300 es
precision mediump float;

in vec2 vNdc;

uniform vec3 uCameraForward;
uniform vec3 uCameraRight;
uniform vec3 uCameraUp;
uniform float uTanHalfFov;
uniform float uAspect;
uniform vec3 uSunDir;
uniform vec3 uZenithColor;
uniform vec3 uHorizonColor;
uniform vec3 uSunDiskColor;

out vec4 fragColor;

void main() {
  vec3 rayDir = normalize(
    uCameraForward +
    uCameraRight * (vNdc.x * uAspect * uTanHalfFov) +
    uCameraUp * (vNdc.y * uTanHalfFov)
  );

  float h = clamp(rayDir.y, 0.0, 1.0);
  vec3 sky = mix(uHorizonColor, uZenithColor, pow(h, 0.55));

  if (rayDir.y < 0.0) {
    sky = mix(uHorizonColor, uHorizonColor * 0.55, clamp(-rayDir.y * 2.5, 0.0, 1.0));
  }

  float sunCos = dot(rayDir, normalize(uSunDir));
  if (sunCos > 0.994 && uSunDir.y > -0.15) {
    sky = mix(sky, uSunDiskColor, smoothstep(0.994, 0.9965, sunCos));
  } else if (sunCos > 0.96 && uSunDir.y > -0.15) {
    float glow = pow((sunCos - 0.96) / 0.034, 2.0) * 0.35;
    sky += uSunDiskColor * glow;
  }

  float moonCos = dot(rayDir, -normalize(uSunDir));
  if (moonCos > 0.995 && -uSunDir.y > -0.15) {
    sky = mix(sky, vec3(0.84, 0.90, 0.98), smoothstep(0.995, 0.997, moonCos));
  }

  fragColor = vec4(sky, 1.0);
}
`;

export function compileShaderProgram(
  gl: WebGL2RenderingContext,
  vertexSrc: string,
  fragmentSrc: string,
): WebGLProgram {
  const vs = gl.createShader(gl.VERTEX_SHADER)!;
  gl.shaderSource(vs, vertexSrc);
  gl.compileShader(vs);
  if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(vs);
    gl.deleteShader(vs);
    throw new Error(`Vertex shader compile error: ${info}`);
  }

  const fs = gl.createShader(gl.FRAGMENT_SHADER)!;
  gl.shaderSource(fs, fragmentSrc);
  gl.compileShader(fs);
  if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(fs);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    throw new Error(`Fragment shader compile error: ${info}`);
  }

  const program = gl.createProgram()!;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw new Error(`Shader link error: ${info}`);
  }

  gl.deleteShader(vs);
  gl.deleteShader(fs);
  return program;
}
