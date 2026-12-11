/**
 * Zero-dependency WebGL2/WebGL1 Cook-Torrance GGX PBR glTF 2.0 (.glb) 3D Viewport
 * for Hi0 Computer inline Hybrid Apps (runs on Host GPU at native display refresh rate).
 */

export type ViewportShadingMode = 'studio' | 'clay' | 'wire';

export interface GlbLoadStats {
  triangles: number;
  meshes: number;
  materials: number;
  bytes: number;
}

interface ParsedMaterial {
  baseColor: [number, number, number, number];
  metallic: number;
  roughness: number;
  emissive: [number, number, number];
  blend: boolean;
  doubleSided: boolean;
}

interface ParsedPrimitive {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
  material: ParsedMaterial;
  worldMatrix: Float32Array;
  normalMatrix: Float32Array;
  triangleCount: number;
}

interface ParsedGlbScene {
  primitives: ParsedPrimitive[];
  min: [number, number, number];
  max: [number, number, number];
  center: [number, number, number];
  radius: number;
  triangles: number;
  materialCount: number;
}

interface GpuPrimitive {
  posBuf: WebGLBuffer;
  normBuf: WebGLBuffer;
  idxBuf: WebGLBuffer;
  wireBuf: WebGLBuffer | null;
  indexCount: number;
  wireCount: number;
  indexType: number; // UNSIGNED_SHORT or UNSIGNED_INT
  material: ParsedMaterial;
  worldMatrix: Float32Array;
  normalMatrix: Float32Array;
}

// ---------- Minimal 4x4 / 3x3 column-major matrix math ----------

function mat4Identity(): Float32Array {
  const m = new Float32Array(16);
  m[0] = 1;
  m[5] = 1;
  m[10] = 1;
  m[15] = 1;
  return m;
}

function mat4Mul(a: Float32Array, b: Float32Array): Float32Array {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    const c4 = c * 4;
    const b0 = b[c4];
    const b1 = b[c4 + 1];
    const b2 = b[c4 + 2];
    const b3 = b[c4 + 3];
    out[c4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
    out[c4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
    out[c4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    out[c4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  return out;
}

function mat4FromTRS(
  t?: number[],
  r?: number[],
  s?: number[],
): Float32Array {
  const tx = t?.[0] ?? 0;
  const ty = t?.[1] ?? 0;
  const tz = t?.[2] ?? 0;
  const qx = r?.[0] ?? 0;
  const qy = r?.[1] ?? 0;
  const qz = r?.[2] ?? 0;
  const qw = r?.[3] ?? 1;
  const sx = s?.[0] ?? 1;
  const sy = s?.[1] ?? 1;
  const sz = s?.[2] ?? 1;

  const x2 = qx + qx;
  const y2 = qy + qy;
  const z2 = qz + qz;
  const xx = qx * x2;
  const xy = qx * y2;
  const xz = qx * z2;
  const yy = qy * y2;
  const yz = qy * z2;
  const zz = qz * z2;
  const wx = qw * x2;
  const wy = qw * y2;
  const wz = qw * z2;

  const out = new Float32Array(16);
  out[0] = (1 - (yy + zz)) * sx;
  out[1] = (xy + wz) * sx;
  out[2] = (xz - wy) * sx;
  out[3] = 0;
  out[4] = (xy - wz) * sy;
  out[5] = (1 - (xx + zz)) * sy;
  out[6] = (yz + wx) * sy;
  out[7] = 0;
  out[8] = (xz + wy) * sz;
  out[9] = (yz - wx) * sz;
  out[10] = (1 - (xx + yy)) * sz;
  out[11] = 0;
  out[12] = tx;
  out[13] = ty;
  out[14] = tz;
  out[15] = 1;
  return out;
}

function mat3NormalFromMat4(m: Float32Array): Float32Array {
  const a00 = m[0], a01 = m[1], a02 = m[2];
  const a10 = m[4], a11 = m[5], a12 = m[6];
  const a20 = m[8], a21 = m[9], a22 = m[10];

  const b01 = a22 * a11 - a12 * a21;
  const b11 = -a22 * a10 + a12 * a20;
  const b21 = a21 * a10 - a11 * a20;

  let det = a00 * b01 + a01 * b11 + a02 * b21;
  const out = new Float32Array(9);
  if (Math.abs(det) < 1e-8) {
    out[0] = 1; out[4] = 1; out[8] = 1;
    return out;
  }
  det = 1.0 / det;
  // Transpose of inverse of upper-left 3x3
  out[0] = b01 * det;
  out[1] = b11 * det;
  out[2] = b21 * det;
  out[3] = (-a22 * a01 + a02 * a21) * det;
  out[4] = (a22 * a00 - a02 * a20) * det;
  out[5] = (-a21 * a00 + a01 * a20) * det;
  out[6] = (a12 * a01 - a02 * a11) * det;
  out[7] = (-a12 * a00 + a02 * a10) * det;
  out[8] = (a11 * a00 - a01 * a10) * det;
  return out;
}

function mat4Perspective(fovRad: number, aspect: number, near: number, far: number): Float32Array {
  const f = 1.0 / Math.tan(fovRad * 0.5);
  const nf = 1.0 / (near - far);
  const out = new Float32Array(16);
  out[0] = f / Math.max(aspect, 0.01);
  out[5] = f;
  out[10] = (far + near) * nf;
  out[11] = -1;
  out[14] = 2 * far * near * nf;
  return out;
}

function mat4LookAt(
  eye: [number, number, number],
  target: [number, number, number],
  up: [number, number, number],
): Float32Array {
  let zx = eye[0] - target[0];
  let zy = eye[1] - target[1];
  let zz = eye[2] - target[2];
  let len = Math.hypot(zx, zy, zz) || 1;
  zx /= len; zy /= len; zz /= len;

  let xx = up[1] * zz - up[2] * zy;
  let xy = up[2] * zx - up[0] * zz;
  let xz = up[0] * zy - up[1] * zx;
  len = Math.hypot(xx, xy, xz);
  if (len < 1e-6) {
    xx = 1; xy = 0; xz = 0;
  } else {
    xx /= len; xy /= len; xz /= len;
  }

  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;

  const out = new Float32Array(16);
  out[0] = xx; out[1] = yx; out[2] = zx; out[3] = 0;
  out[4] = xy; out[5] = yy; out[6] = zy; out[7] = 0;
  out[8] = xz; out[9] = yz; out[10] = zz; out[11] = 0;
  out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
  out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
  out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
  out[15] = 1;
  return out;
}

// ---------- glTF 2.0 Binary (.glb) Parser ----------

interface GltfAccessor {
  bufferView?: number;
  byteOffset?: number;
  componentType: number;
  count: number;
  type: string;
}

interface GltfBufferView {
  buffer: number;
  byteOffset?: number;
  byteLength: number;
  byteStride?: number;
}

interface GltfJson {
  scene?: number;
  scenes?: Array<{ nodes?: number[] }>;
  nodes?: Array<{
    mesh?: number;
    children?: number[];
    matrix?: number[];
    translation?: number[];
    rotation?: number[];
    scale?: number[];
  }>;
  meshes?: Array<{
    primitives?: Array<{
      attributes?: Record<string, number>;
      indices?: number;
      material?: number;
      mode?: number;
    }>;
  }>;
  materials?: Array<{
    pbrMetallicRoughness?: {
      baseColorFactor?: number[];
      metallicFactor?: number;
      roughnessFactor?: number;
    };
    emissiveFactor?: number[];
    alphaMode?: string;
    doubleSided?: boolean;
  }>;
  accessors?: GltfAccessor[];
  bufferViews?: GltfBufferView[];
}

function readAccessorFloats(
  gltf: GltfJson,
  bin: DataView,
  accessorIdx: number,
  components: number,
): Float32Array | null {
  const acc = gltf.accessors?.[accessorIdx];
  if (!acc || acc.bufferView === undefined) return null;
  const bv = gltf.bufferViews?.[acc.bufferView];
  if (!bv) return null;
  const baseOffset = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const compSize = acc.componentType === 5126 ? 4 : acc.componentType === 5123 ? 2 : 1;
  const stride = bv.byteStride && bv.byteStride > 0 ? bv.byteStride : compSize * components;
  const out = new Float32Array(acc.count * components);
  for (let i = 0; i < acc.count; i++) {
    const rowOff = baseOffset + i * stride;
    for (let c = 0; c < components; c++) {
      const off = rowOff + c * compSize;
      if (acc.componentType === 5126) {
        out[i * components + c] = bin.getFloat32(off, true);
      } else if (acc.componentType === 5123) {
        out[i * components + c] = bin.getUint16(off, true);
      } else {
        out[i * components + c] = bin.getUint8(off);
      }
    }
  }
  return out;
}

function readAccessorIndices(gltf: GltfJson, bin: DataView, accessorIdx: number): Uint32Array | null {
  const acc = gltf.accessors?.[accessorIdx];
  if (!acc || acc.bufferView === undefined) return null;
  const bv = gltf.bufferViews?.[acc.bufferView];
  if (!bv) return null;
  const baseOffset = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const compSize = acc.componentType === 5125 ? 4 : acc.componentType === 5123 ? 2 : 1;
  const stride = bv.byteStride && bv.byteStride > 0 ? bv.byteStride : compSize;
  const out = new Uint32Array(acc.count);
  for (let i = 0; i < acc.count; i++) {
    const off = baseOffset + i * stride;
    if (acc.componentType === 5125) {
      out[i] = bin.getUint32(off, true);
    } else if (acc.componentType === 5123) {
      out[i] = bin.getUint16(off, true);
    } else {
      out[i] = bin.getUint8(off);
    }
  }
  return out;
}

function computeSmoothNormals(positions: Float32Array, indices: Uint32Array): Float32Array {
  const normals = new Float32Array(positions.length);
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const i0 = indices[i] * 3;
    const i1 = indices[i + 1] * 3;
    const i2 = indices[i + 2] * 3;
    const ax = positions[i1] - positions[i0];
    const ay = positions[i1 + 1] - positions[i0 + 1];
    const az = positions[i1 + 2] - positions[i0 + 2];
    const bx = positions[i2] - positions[i0];
    const by = positions[i2 + 1] - positions[i0 + 1];
    const bz = positions[i2 + 2] - positions[i0 + 2];
    const nx = ay * bz - az * by;
    const ny = az * bx - ax * bz;
    const nz = ax * by - ay * bx;
    normals[i0] += nx; normals[i0 + 1] += ny; normals[i0 + 2] += nz;
    normals[i1] += nx; normals[i1 + 1] += ny; normals[i1 + 2] += nz;
    normals[i2] += nx; normals[i2 + 1] += ny; normals[i2 + 2] += nz;
  }
  for (let i = 0; i < normals.length; i += 3) {
    const l = Math.hypot(normals[i], normals[i + 1], normals[i + 2]) || 1;
    normals[i] /= l;
    normals[i + 1] /= l;
    normals[i + 2] /= l;
  }
  return normals;
}

function parseMaterial(gltf: GltfJson, idx?: number): ParsedMaterial {
  const raw = idx !== undefined ? gltf.materials?.[idx] : undefined;
  const pbr = raw?.pbrMetallicRoughness;
  const bc = pbr?.baseColorFactor;
  const em = raw?.emissiveFactor;
  const alpha = bc && bc.length >= 4 ? bc[3] : 1;
  return {
    baseColor: [
      bc?.[0] ?? 0.78,
      bc?.[1] ?? 0.8,
      bc?.[2] ?? 0.84,
      alpha,
    ],
    metallic: typeof pbr?.metallicFactor === 'number' ? pbr.metallicFactor : 0.1,
    roughness: typeof pbr?.roughnessFactor === 'number' ? Math.max(0.06, pbr.roughnessFactor) : 0.45,
    emissive: [em?.[0] ?? 0, em?.[1] ?? 0, em?.[2] ?? 0],
    blend: raw?.alphaMode === 'BLEND' || alpha < 0.99,
    doubleSided: Boolean(raw?.doubleSided),
  };
}

export function parseGlb(buffer: ArrayBuffer): ParsedGlbScene {
  if (buffer.byteLength < 20) {
    throw new Error('GLB buffer too small');
  }
  const view = new DataView(buffer);
  const magic = view.getUint32(0, true);
  const version = view.getUint32(4, true);
  if (magic !== 0x46546c67 || version !== 2) {
    throw new Error('Invalid glTF 2.0 binary header');
  }

  let offset = 12;
  let gltf: GltfJson | null = null;
  let binView: DataView | null = null;

  while (offset + 8 <= buffer.byteLength) {
    const chunkLen = view.getUint32(offset, true);
    const chunkType = view.getUint32(offset + 4, true);
    const dataStart = offset + 8;
    if (dataStart + chunkLen > buffer.byteLength) break;
    if (chunkType === 0x4e4f534a) {
      const text = new TextDecoder('utf-8').decode(new Uint8Array(buffer, dataStart, chunkLen));
      gltf = JSON.parse(text) as GltfJson;
    } else if (chunkType === 0x004e4942) {
      binView = new DataView(buffer, dataStart, chunkLen);
    }
    offset = dataStart + chunkLen;
  }

  if (!gltf || !binView) {
    throw new Error('Missing JSON or BIN chunk in GLB');
  }

  const primitives: ParsedPrimitive[] = [];
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  let triangles = 0;

  const visitNode = (nodeIdx: number, parentMat: Float32Array) => {
    const node = gltf!.nodes?.[nodeIdx];
    if (!node) return;
    const localMat =
      Array.isArray(node.matrix) && node.matrix.length === 16
        ? new Float32Array(node.matrix)
        : mat4FromTRS(node.translation, node.rotation, node.scale);
    const worldMat = mat4Mul(parentMat, localMat);

    if (node.mesh !== undefined) {
      const mesh = gltf!.meshes?.[node.mesh];
      for (const prim of mesh?.primitives ?? []) {
        // Only TRIANGLES (mode undefined or 4)
        if (prim.mode !== undefined && prim.mode !== 4) continue;
        const posIdx = prim.attributes?.POSITION;
        if (posIdx === undefined) continue;
        const positions = readAccessorFloats(gltf!, binView!, posIdx, 3);
        if (!positions || positions.length < 9) continue;

        let indices: Uint32Array;
        if (prim.indices !== undefined) {
          const parsedIdx = readAccessorIndices(gltf!, binView!, prim.indices);
          if (!parsedIdx || parsedIdx.length < 3) continue;
          indices = parsedIdx;
        } else {
          const vertCount = Math.floor(positions.length / 3);
          indices = new Uint32Array(vertCount);
          for (let i = 0; i < vertCount; i++) indices[i] = i;
        }

        const normIdx = prim.attributes?.NORMAL;
        const normals =
          (normIdx !== undefined ? readAccessorFloats(gltf!, binView!, normIdx, 3) : null) ??
          computeSmoothNormals(positions, indices);

        // Update world AABB
        for (let i = 0; i < positions.length; i += 3) {
          const x = positions[i];
          const y = positions[i + 1];
          const z = positions[i + 2];
          const wx = worldMat[0] * x + worldMat[4] * y + worldMat[8] * z + worldMat[12];
          const wy = worldMat[1] * x + worldMat[5] * y + worldMat[9] * z + worldMat[13];
          const wz = worldMat[2] * x + worldMat[6] * y + worldMat[10] * z + worldMat[14];
          if (wx < min[0]) min[0] = wx;
          if (wy < min[1]) min[1] = wy;
          if (wz < min[2]) min[2] = wz;
          if (wx > max[0]) max[0] = wx;
          if (wy > max[1]) max[1] = wy;
          if (wz > max[2]) max[2] = wz;
        }

        const triCount = Math.floor(indices.length / 3);
        triangles += triCount;
        primitives.push({
          positions,
          normals,
          indices,
          material: parseMaterial(gltf!, prim.material),
          worldMatrix: worldMat,
          normalMatrix: mat3NormalFromMat4(worldMat),
          triangleCount: triCount,
        });
      }
    }

    for (const childIdx of node.children ?? []) {
      visitNode(childIdx, worldMat);
    }
  };

  const rootScene = gltf.scenes?.[gltf.scene ?? 0];
  const rootNodes = rootScene?.nodes ?? gltf.nodes?.map((_, idx) => idx) ?? [];
  const ident = mat4Identity();
  for (const idx of rootNodes) {
    visitNode(idx, ident);
  }

  if (!Number.isFinite(min[0])) {
    min[0] = -1; min[1] = -1; min[2] = -1;
    max[0] = 1; max[1] = 1; max[2] = 1;
  }

  const center: [number, number, number] = [
    (min[0] + max[0]) * 0.5,
    (min[1] + max[1]) * 0.5,
    (min[2] + max[2]) * 0.5,
  ];
  const radius = Math.max(
    0.05,
    Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) * 0.5,
  );

  return {
    primitives,
    min,
    max,
    center,
    radius,
    triangles,
    materialCount: gltf.materials?.length ?? 1,
  };
}

// ---------- Cook-Torrance GGX PBR & Studio Grid Shaders ----------

const PBR_VS = `
precision highp float;
attribute vec3 aPos;
attribute vec3 aNorm;
uniform mat4 uProj;
uniform mat4 uView;
uniform mat4 uModel;
uniform mat3 uNormalMat;
varying vec3 vWorldPos;
varying vec3 vWorldNorm;
void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  vWorldNorm = normalize(uNormalMat * aNorm);
  gl_Position = uProj * uView * wp;
}
`;

const PBR_FS = `
precision highp float;
varying vec3 vWorldPos;
varying vec3 vWorldNorm;

uniform vec3 uCamPos;
uniform vec4 uBaseColor;
uniform float uMetallic;
uniform float uRoughness;
uniform vec3 uEmissive;
uniform int uMode; // 0 = studio PBR, 1 = clay matcap, 2 = wire surface
uniform float uLightTheme;

const float PI = 3.14159265359;

float D_GGX(float NdotH, float rough) {
  float a = rough * rough;
  float a2 = a * a;
  float denom = NdotH * NdotH * (a2 - 1.0) + 1.0;
  return a2 / max(PI * denom * denom, 0.0001);
}

float G_SchlickGGX(float NdotV, float rough) {
  float r = rough + 1.0;
  float k = (r * r) / 8.0;
  return NdotV / max(NdotV * (1.0 - k) + k, 0.0001);
}

float G_Smith(float NdotV, float NdotL, float rough) {
  return G_SchlickGGX(NdotV, rough) * G_SchlickGGX(NdotL, rough);
}

vec3 F_Schlick(float cosTheta, vec3 F0) {
  return F0 + (1.0 - F0) * pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
}

vec3 evalStudioEnv(vec3 R, float rough) {
  float y = clamp(R.y, -1.0, 1.0);
  vec3 skyTop = mix(vec3(0.24, 0.28, 0.36), vec3(0.75, 0.80, 0.88), uLightTheme);
  vec3 horizon = mix(vec3(0.08, 0.10, 0.14), vec3(0.45, 0.49, 0.55), uLightTheme);
  vec3 ground = mix(vec3(0.03, 0.035, 0.045), vec3(0.22, 0.24, 0.28), uLightTheme);
  vec3 env = y >= 0.0 ? mix(horizon, skyTop, pow(y, 0.65)) : mix(horizon, ground, pow(-y, 0.6));

  // Analytical overhead & side studio softboxes for crisp brushed-metal reflections
  float sharp = mix(42.0, 3.0, rough * rough);
  vec3 box1Dir = normalize(vec3(0.35, 0.88, 0.32));
  vec3 box2Dir = normalize(vec3(-0.78, 0.42, 0.46));
  vec3 box3Dir = normalize(vec3(0.18, 0.22, -0.95));
  float b1 = pow(max(dot(R, box1Dir), 0.0), sharp);
  float b2 = pow(max(dot(R, box2Dir), 0.0), sharp * 0.7);
  float b3 = pow(max(dot(R, box3Dir), 0.0), sharp * 0.8);
  env += vec3(1.55, 1.52, 1.48) * b1 * mix(1.0, 0.25, rough);
  env += vec3(0.75, 0.92, 1.25) * b2 * mix(0.85, 0.2, rough);
  env += vec3(1.15, 0.88, 0.68) * b3 * mix(0.75, 0.18, rough);
  return env;
}

vec3 evalLight(vec3 N, vec3 V, vec3 L, vec3 lightCol, vec3 albedo, float metallic, float rough, vec3 F0) {
  vec3 H = normalize(V + L);
  float NdotL = max(dot(N, L), 0.0);
  if (NdotL <= 0.0) return vec3(0.0);
  float NdotV = max(dot(N, V), 0.001);
  float NdotH = max(dot(N, H), 0.0);
  float HdotV = max(dot(H, V), 0.0);

  float D = D_GGX(NdotH, rough);
  float G = G_Smith(NdotV, NdotL, rough);
  vec3 F = F_Schlick(HdotV, F0);
  vec3 spec = (D * G * F) / max(4.0 * NdotV * NdotL, 0.001);
  vec3 kD = (vec3(1.0) - F) * (1.0 - metallic);
  return (kD * albedo / PI + spec) * lightCol * NdotL;
}

vec3 acesToneMap(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

void main() {
  vec3 N = normalize(vWorldNorm);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(uCamPos - vWorldPos);
  float NdotV = max(dot(N, V), 0.001);

  if (uMode == 2) {
    // Subtle translucent blueprint fill behind crisp wireframe overlay
    float rim = pow(1.0 - NdotV, 2.0);
    vec3 fillCol = mix(vec3(0.07, 0.10, 0.16), vec3(0.16, 0.25, 0.40), rim);
    gl_FragColor = vec4(fillCol, 0.94);
    return;
  }

  vec3 albedo = uBaseColor.rgb;
  float metallic = clamp(uMetallic, 0.0, 1.0);
  float rough = clamp(uRoughness, 0.06, 1.0);
  vec3 emissive = uEmissive;

  if (uMode == 1) {
    // Sculptor's warm studio clay matcap
    albedo = vec3(0.76, 0.72, 0.67);
    metallic = 0.02;
    rough = 0.58;
    emissive = vec3(0.0);
  }

  vec3 F0 = mix(vec3(0.04), albedo, metallic);

  vec3 Lo = vec3(0.0);
  Lo += evalLight(N, V, normalize(vec3(0.52, 0.82, 0.58)), vec3(2.85, 2.78, 2.68), albedo, metallic, rough, F0);
  Lo += evalLight(N, V, normalize(vec3(-0.78, 0.35, 0.45)), vec3(0.95, 1.15, 1.48), albedo, metallic, rough, F0);
  Lo += evalLight(N, V, normalize(vec3(0.12, 0.28, -0.92)), vec3(1.45, 1.22, 0.96), albedo, metallic, rough, F0);

  // Studio IBL specular + hemisphere diffuse
  vec3 R = reflect(-V, N);
  vec3 envSpec = evalStudioEnv(R, rough);
  vec3 F_env = F_Schlick(NdotV, F0) * (1.0 - rough * 0.55);
  vec3 kD_env = (vec3(1.0) - F_env) * (1.0 - metallic);
  vec3 hemi = mix(
    mix(vec3(0.07, 0.08, 0.10), vec3(0.32, 0.34, 0.38), uLightTheme),
    mix(vec3(0.30, 0.34, 0.42), vec3(0.68, 0.72, 0.78), uLightTheme),
    N.y * 0.5 + 0.5
  );
  vec3 ambient = kD_env * albedo * hemi + F_env * envSpec * mix(1.0, 0.35, rough);

  vec3 color = ambient + Lo + emissive;
  color = acesToneMap(color);
  color = pow(color, vec3(1.0 / 2.2));

  float alpha = uBaseColor.a;
  if (alpha < 0.99 && uMode == 0) {
    // Coated optical glass: grazing Fresnel opacity boost
    alpha = clamp(alpha + pow(1.0 - NdotV, 3.0) * 0.65, 0.18, 0.96);
  }
  gl_FragColor = vec4(color, alpha);
}
`;

const WIRE_VS = `
precision highp float;
attribute vec3 aPos;
uniform mat4 uProj;
uniform mat4 uView;
uniform mat4 uModel;
void main() {
  gl_Position = uProj * uView * uModel * vec4(aPos, 1.0);
  gl_Position.z -= 0.0004 * gl_Position.w;
}
`;

const WIRE_FS = `
precision highp float;
uniform vec4 uColor;
void main() {
  gl_FragColor = uColor;
}
`;

const FLOOR_VS = `
precision highp float;
attribute vec2 aQuad;
uniform mat4 uProj;
uniform mat4 uView;
uniform float uFloorY;
uniform float uExtent;
uniform vec2 uCenterXZ;
varying vec2 vLocalXZ;
void main() {
  vec2 xz = uCenterXZ + aQuad * uExtent;
  vLocalXZ = aQuad * uExtent;
  gl_Position = uProj * uView * vec4(xz.x, uFloorY, xz.y, 1.0);
}
`;

const FLOOR_FS = `
precision highp float;
varying vec2 vLocalXZ;
uniform float uRadius;
uniform float uLightTheme;
void main() {
  float dist = length(vLocalXZ);
  float normDist = dist / max(uRadius, 0.05);

  // Soft studio contact shadow directly under model
  float shadow = exp(-normDist * normDist * 1.65) * mix(0.55, 0.24, uLightTheme);

  // Clean subtle metric studio grid
  float stepSize = max(uRadius * 0.45, 0.05);
  vec2 g = abs(fract(vLocalXZ / stepSize - 0.5) - 0.5) / max(vec2(0.012), abs(vLocalXZ * 0.0) + 0.025);
  float line = 1.0 - min(min(g.x, g.y), 1.0);
  float fade = clamp(1.0 - normDist / 3.4, 0.0, 1.0);
  fade = fade * fade;

  vec3 gridCol = mix(vec3(0.45, 0.56, 0.72), vec3(0.25, 0.32, 0.42), uLightTheme);
  float gridAlpha = line * fade * mix(0.22, 0.16, uLightTheme);

  vec3 shadowCol = vec3(0.0, 0.0, 0.02);
  float outAlpha = clamp(shadow + gridAlpha, 0.0, 0.72);
  vec3 outCol = mix(shadowCol, gridCol, gridAlpha / max(outAlpha, 0.0001));
  if (outAlpha < 0.004) discard;
  gl_FragColor = vec4(outCol, outAlpha);
}
`;

function compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type);
  if (!sh) throw new Error('Unable to allocate WebGL shader');
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh) || 'Shader compile error';
    gl.deleteShader(sh);
    throw new Error(log);
  }
  return sh;
}

function linkProgram(gl: WebGLRenderingContext, vsSrc: string, fsSrc: string): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  const prog = gl.createProgram();
  if (!prog) throw new Error('Unable to allocate WebGL program');
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(prog) || 'Program link error';
    gl.deleteProgram(prog);
    throw new Error(log);
  }
  return prog;
}

function buildWireIndices(triIndices: Uint32Array): Uint32Array {
  const edges = new Uint32Array(triIndices.length * 2);
  let k = 0;
  for (let i = 0; i + 2 < triIndices.length; i += 3) {
    const a = triIndices[i];
    const b = triIndices[i + 1];
    const c = triIndices[i + 2];
    edges[k++] = a; edges[k++] = b;
    edges[k++] = b; edges[k++] = c;
    edges[k++] = c; edges[k++] = a;
  }
  return edges;
}

export class GlbViewport {
  private readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGLRenderingContext;
  private readonly supportsUint32: boolean;

  private readonly pbrProg: WebGLProgram;
  private readonly wireProg: WebGLProgram;
  private readonly floorProg: WebGLProgram;
  private readonly floorQuadBuf: WebGLBuffer;

  private gpuPrims: GpuPrimitive[] = [];
  private modelCenter: [number, number, number] = [0, 0, 0];
  private modelRadius = 1;
  private modelMinY = -0.5;
  private hasModel = false;

  // Smooth inertial orbit camera
  private yaw = 0.62;
  private pitch = 0.28;
  private distance = 2.9;
  private targetYaw = 0.62;
  private targetPitch = 0.28;
  private targetDistance = 2.9;
  private panOffset: [number, number, number] = [0, 0, 0];
  private targetPanOffset: [number, number, number] = [0, 0, 0];

  private shadingMode: ViewportShadingMode = 'studio';
  private autoSpin = false;
  private dragging: 'orbit' | 'pan' | null = null;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private rafId: number | null = null;
  private lastFrameMs = 0;
  private fpsSamples = 0;
  private fpsWindowStart = 0;
  private lastReportedFps = 0;
  private destroyed = false;
  private readonly onStats?: (stats: { fps: number; triangles: number }) => void;
  private currentTriangles = 0;
  private readonly resizeObserver: ResizeObserver | null;

  constructor(
    canvas: HTMLCanvasElement,
    options?: { onStats?: (stats: { fps: number; triangles: number }) => void },
  ) {
    this.canvas = canvas;
    this.onStats = options?.onStats;

    const attrs: WebGLContextAttributes = {
      antialias: true,
      alpha: false,
      depth: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    };
    const gl2 = canvas.getContext('webgl2', attrs);
    const gl = gl2 ?? canvas.getContext('webgl', attrs);
    if (!gl) {
      throw new Error('WebGL unavailable');
    }
    this.gl = gl;
    this.supportsUint32 = Boolean(gl2) || Boolean(gl.getExtension('OES_element_index_uint'));

    this.pbrProg = linkProgram(gl, PBR_VS, PBR_FS);
    this.wireProg = linkProgram(gl, WIRE_VS, WIRE_FS);
    this.floorProg = linkProgram(gl, FLOOR_VS, FLOOR_FS);

    const floorBuf = gl.createBuffer();
    if (!floorBuf) throw new Error('Unable to create floor buffer');
    gl.bindBuffer(gl.ARRAY_BUFFER, floorBuf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW,
    );
    this.floorQuadBuf = floorBuf;

    this.bindInputListeners();
    this.resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => this.requestRender())
        : null;
    this.resizeObserver?.observe(canvas);
  }

  private bindInputListeners(): void {
    const c = this.canvas;
    c.addEventListener('contextmenu', (e) => e.preventDefault());

    c.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.button !== 2) return;
      e.preventDefault();
      c.setPointerCapture(e.pointerId);
      this.dragging = e.button === 2 || e.shiftKey ? 'pan' : 'orbit';
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      this.autoSpin = false;
      this.requestRender();
    });

    c.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;

      if (this.dragging === 'orbit') {
        this.targetYaw -= dx * 0.0085;
        this.targetPitch = Math.max(-1.42, Math.min(1.42, this.targetPitch + dy * 0.0075));
      } else {
        const panScale = this.targetDistance * 0.0016;
        const cosY = Math.cos(this.yaw);
        const sinY = Math.sin(this.yaw);
        this.targetPanOffset[0] -= dx * cosY * panScale;
        this.targetPanOffset[2] += dx * sinY * panScale;
        this.targetPanOffset[1] += dy * panScale;
      }
      this.requestRender();
    });

    const endDrag = (e: PointerEvent) => {
      if (!this.dragging) return;
      this.dragging = null;
      if (c.hasPointerCapture(e.pointerId)) {
        c.releasePointerCapture(e.pointerId);
      }
    };
    c.addEventListener('pointerup', endDrag);
    c.addEventListener('pointercancel', endDrag);

    c.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const factor = Math.exp(e.deltaY * 0.0014);
        const minDist = this.modelRadius * 1.15;
        const maxDist = this.modelRadius * 7.5;
        this.targetDistance = Math.max(minDist, Math.min(maxDist, this.targetDistance * factor));
        this.requestRender();
      },
      { passive: false },
    );

    c.addEventListener('dblclick', () => {
      this.resetCamera();
    });
  }

  setShadingMode(mode: ViewportShadingMode): void {
    this.shadingMode = mode;
    this.requestRender();
  }

  getShadingMode(): ViewportShadingMode {
    return this.shadingMode;
  }

  setAutoSpin(enabled: boolean): void {
    this.autoSpin = enabled;
    this.requestRender();
  }

  getAutoSpin(): boolean {
    return this.autoSpin;
  }

  resetCamera(): void {
    this.targetYaw = 0.62;
    this.targetPitch = 0.28;
    this.targetDistance = this.modelRadius * 2.75;
    this.targetPanOffset = [0, 0, 0];
    this.requestRender();
  }

  loadGlb(buffer: ArrayBuffer, preserveCamera = true): GlbLoadStats {
    const parsed = parseGlb(buffer);
    this.clearGpuPrimitives();

    const gl = this.gl;
    for (const prim of parsed.primitives) {
      const posBuf = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
      gl.bufferData(gl.ARRAY_BUFFER, prim.positions, gl.STATIC_DRAW);

      const normBuf = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, normBuf);
      gl.bufferData(gl.ARRAY_BUFFER, prim.normals, gl.STATIC_DRAW);

      const maxIdx = prim.positions.length / 3;
      const useUint32 = maxIdx > 65535 && this.supportsUint32;
      const idxBuf = gl.createBuffer()!;
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
      gl.bufferData(
        gl.ELEMENT_ARRAY_BUFFER,
        useUint32 ? prim.indices : new Uint16Array(prim.indices),
        gl.STATIC_DRAW,
      );

      let wireBuf: WebGLBuffer | null = null;
      let wireCount = 0;
      if (prim.indices.length <= 180_000) {
        const wireIdx = buildWireIndices(prim.indices);
        wireBuf = gl.createBuffer();
        if (wireBuf) {
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, wireBuf);
          gl.bufferData(
            gl.ELEMENT_ARRAY_BUFFER,
            useUint32 ? wireIdx : new Uint16Array(wireIdx),
            gl.STATIC_DRAW,
          );
          wireCount = wireIdx.length;
        }
      }

      this.gpuPrims.push({
        posBuf,
        normBuf,
        idxBuf,
        wireBuf,
        indexCount: prim.indices.length,
        wireCount,
        indexType: useUint32 ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT,
        material: prim.material,
        worldMatrix: prim.worldMatrix,
        normalMatrix: prim.normalMatrix,
      });
    }

    const firstLoad = !this.hasModel;
    this.hasModel = true;
    this.modelCenter = parsed.center;
    this.modelRadius = parsed.radius;
    this.modelMinY = parsed.min[1];
    this.currentTriangles = parsed.triangles;

    if (firstLoad || !preserveCamera) {
      this.yaw = 0.62;
      this.pitch = 0.28;
      this.distance = parsed.radius * 2.75;
      this.targetYaw = this.yaw;
      this.targetPitch = this.pitch;
      this.targetDistance = this.distance;
      this.panOffset = [0, 0, 0];
      this.targetPanOffset = [0, 0, 0];
    }

    this.requestRender();
    return {
      triangles: parsed.triangles,
      meshes: parsed.primitives.length,
      materials: parsed.materialCount,
      bytes: buffer.byteLength,
    };
  }

  requestRender(): void {
    if (this.destroyed || this.rafId !== null) return;
    this.lastFrameMs = performance.now();
    this.rafId = window.requestAnimationFrame((ts) => this.tick(ts));
  }

  private tick(nowMs: number): void {
    this.rafId = null;
    if (this.destroyed) return;

    const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;

    if (this.autoSpin && !this.dragging) {
      this.targetYaw += dt * 0.42;
    }

    const damp = 1 - Math.exp(-dt * 16);
    this.yaw += (this.targetYaw - this.yaw) * damp;
    this.pitch += (this.targetPitch - this.pitch) * damp;
    this.distance += (this.targetDistance - this.distance) * damp;
    this.panOffset[0] += (this.targetPanOffset[0] - this.panOffset[0]) * damp;
    this.panOffset[1] += (this.targetPanOffset[1] - this.panOffset[1]) * damp;
    this.panOffset[2] += (this.targetPanOffset[2] - this.panOffset[2]) * damp;

    this.drawFrame();

    // Update live FPS indicator while animating
    this.fpsSamples += 1;
    if (this.fpsWindowStart === 0) {
      this.fpsWindowStart = nowMs;
    } else if (nowMs - this.fpsWindowStart >= 450) {
      const fps = Math.round((this.fpsSamples * 1000) / (nowMs - this.fpsWindowStart));
      this.fpsSamples = 0;
      this.fpsWindowStart = nowMs;
      if (fps !== this.lastReportedFps) {
        this.lastReportedFps = fps;
        this.onStats?.({ fps, triangles: this.currentTriangles });
      }
    }

    const stillMoving =
      this.autoSpin ||
      this.dragging !== null ||
      Math.abs(this.targetYaw - this.yaw) > 0.0005 ||
      Math.abs(this.targetPitch - this.pitch) > 0.0005 ||
      Math.abs(this.targetDistance - this.distance) > 0.0005 * this.modelRadius ||
      Math.hypot(
        this.targetPanOffset[0] - this.panOffset[0],
        this.targetPanOffset[1] - this.panOffset[1],
        this.targetPanOffset[2] - this.panOffset[2],
      ) > 0.0005 * this.modelRadius;

    if (stillMoving) {
      this.rafId = window.requestAnimationFrame((ts) => this.tick(ts));
    } else {
      this.fpsSamples = 0;
      this.fpsWindowStart = 0;
    }
  }

  private drawFrame(): void {
    const gl = this.gl;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = Math.max(1, this.canvas.clientWidth || 640);
    const cssH = Math.max(1, this.canvas.clientHeight || 360);
    const w = Math.round(cssW * dpr);
    const h = Math.round(cssH * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }

    const isLight = document.documentElement.dataset.hi0Theme === 'light';
    gl.viewport(0, 0, w, h);
    if (isLight) {
      gl.clearColor(0.945, 0.955, 0.972, 1.0);
    } else {
      gl.clearColor(0.055, 0.068, 0.095, 1.0);
    }
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);

    if (!this.hasModel || this.gpuPrims.length === 0) return;

    const target: [number, number, number] = [
      this.modelCenter[0] + this.panOffset[0],
      this.modelCenter[1] + this.panOffset[1],
      this.modelCenter[2] + this.panOffset[2],
    ];
    const cosP = Math.cos(this.pitch);
    const eye: [number, number, number] = [
      target[0] + Math.sin(this.yaw) * cosP * this.distance,
      target[1] + Math.sin(this.pitch) * this.distance,
      target[2] + Math.cos(this.yaw) * cosP * this.distance,
    ];

    const proj = mat4Perspective((38 * Math.PI) / 180, w / h, this.modelRadius * 0.04, this.modelRadius * 45);
    const view = mat4LookAt(eye, target, [0, 1, 0]);

    // 1. Studio floor grid + soft contact shadow
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.useProgram(this.floorProg);
    const aQuad = gl.getAttribLocation(this.floorProg, 'aQuad');
    gl.bindBuffer(gl.ARRAY_BUFFER, this.floorQuadBuf);
    gl.enableVertexAttribArray(aQuad);
    gl.vertexAttribPointer(aQuad, 2, gl.FLOAT, false, 0, 0);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.floorProg, 'uProj'), false, proj);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.floorProg, 'uView'), false, view);
    gl.uniform1f(gl.getUniformLocation(this.floorProg, 'uFloorY'), this.modelMinY - this.modelRadius * 0.004);
    gl.uniform1f(gl.getUniformLocation(this.floorProg, 'uExtent'), this.modelRadius * 4.5);
    gl.uniform2f(gl.getUniformLocation(this.floorProg, 'uCenterXZ'), this.modelCenter[0], this.modelCenter[2]);
    gl.uniform1f(gl.getUniformLocation(this.floorProg, 'uRadius'), this.modelRadius);
    gl.uniform1f(gl.getUniformLocation(this.floorProg, 'uLightTheme'), isLight ? 1.0 : 0.0);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.disableVertexAttribArray(aQuad);
    gl.depthMask(true);

    // 2. Opaque PBR pass, then translucent optical/glass pass
    const modeInt = this.shadingMode === 'clay' ? 1 : this.shadingMode === 'wire' ? 2 : 0;
    gl.useProgram(this.pbrProg);
    const aPos = gl.getAttribLocation(this.pbrProg, 'aPos');
    const aNorm = gl.getAttribLocation(this.pbrProg, 'aNorm');
    const uProj = gl.getUniformLocation(this.pbrProg, 'uProj');
    const uView = gl.getUniformLocation(this.pbrProg, 'uView');
    const uModel = gl.getUniformLocation(this.pbrProg, 'uModel');
    const uNormalMat = gl.getUniformLocation(this.pbrProg, 'uNormalMat');
    const uCamPos = gl.getUniformLocation(this.pbrProg, 'uCamPos');
    const uBaseColor = gl.getUniformLocation(this.pbrProg, 'uBaseColor');
    const uMetallic = gl.getUniformLocation(this.pbrProg, 'uMetallic');
    const uRoughness = gl.getUniformLocation(this.pbrProg, 'uRoughness');
    const uEmissive = gl.getUniformLocation(this.pbrProg, 'uEmissive');
    const uMode = gl.getUniformLocation(this.pbrProg, 'uMode');
    const uLightTheme = gl.getUniformLocation(this.pbrProg, 'uLightTheme');

    gl.uniformMatrix4fv(uProj, false, proj);
    gl.uniformMatrix4fv(uView, false, view);
    gl.uniform3f(uCamPos, eye[0], eye[1], eye[2]);
    gl.uniform1i(uMode, modeInt);
    gl.uniform1f(uLightTheme, isLight ? 1.0 : 0.0);

    const drawList = (transparentPass: boolean) => {
      if (transparentPass) {
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
      } else {
        gl.disable(gl.BLEND);
        gl.depthMask(true);
      }
      for (const p of this.gpuPrims) {
        const isBlend = p.material.blend && modeInt === 0;
        if (isBlend !== transparentPass) continue;

        if (p.material.doubleSided || isBlend) {
          gl.disable(gl.CULL_FACE);
        } else {
          gl.enable(gl.CULL_FACE);
          gl.cullFace(gl.BACK);
        }

        gl.uniformMatrix4fv(uModel, false, p.worldMatrix);
        gl.uniformMatrix3fv(uNormalMat, false, p.normalMatrix);
        gl.uniform4fv(uBaseColor, p.material.baseColor);
        gl.uniform1f(uMetallic, p.material.metallic);
        gl.uniform1f(uRoughness, p.material.roughness);
        gl.uniform3fv(uEmissive, p.material.emissive);

        gl.bindBuffer(gl.ARRAY_BUFFER, p.posBuf);
        gl.enableVertexAttribArray(aPos);
        gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);

        gl.bindBuffer(gl.ARRAY_BUFFER, p.normBuf);
        gl.enableVertexAttribArray(aNorm);
        gl.vertexAttribPointer(aNorm, 3, gl.FLOAT, false, 0, 0);

        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, p.idxBuf);
        gl.drawElements(gl.TRIANGLES, p.indexCount, p.indexType, 0);
      }
    };

    drawList(false);
    drawList(true);
    gl.depthMask(true);
    gl.disableVertexAttribArray(aPos);
    gl.disableVertexAttribArray(aNorm);

    // 3. Optional crisp wireframe pass
    if (this.shadingMode === 'wire') {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.disable(gl.CULL_FACE);
      gl.useProgram(this.wireProg);
      const wPos = gl.getAttribLocation(this.wireProg, 'aPos');
      gl.uniformMatrix4fv(gl.getUniformLocation(this.wireProg, 'uProj'), false, proj);
      gl.uniformMatrix4fv(gl.getUniformLocation(this.wireProg, 'uView'), false, view);
      gl.uniform4f(
        gl.getUniformLocation(this.wireProg, 'uColor'),
        0.46,
        0.74,
        1.0,
        0.52,
      );
      const wModel = gl.getUniformLocation(this.wireProg, 'uModel');
      for (const p of this.gpuPrims) {
        if (!p.wireBuf || p.wireCount === 0) continue;
        gl.uniformMatrix4fv(wModel, false, p.worldMatrix);
        gl.bindBuffer(gl.ARRAY_BUFFER, p.posBuf);
        gl.enableVertexAttribArray(wPos);
        gl.vertexAttribPointer(wPos, 3, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, p.wireBuf);
        gl.drawElements(gl.LINES, p.wireCount, p.indexType, 0);
      }
      gl.disableVertexAttribArray(wPos);
    }
  }

  private clearGpuPrimitives(): void {
    const gl = this.gl;
    for (const p of this.gpuPrims) {
      gl.deleteBuffer(p.posBuf);
      gl.deleteBuffer(p.normBuf);
      gl.deleteBuffer(p.idxBuf);
      if (p.wireBuf) gl.deleteBuffer(p.wireBuf);
    }
    this.gpuPrims = [];
  }

  destroy(): void {
    this.destroyed = true;
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.resizeObserver?.disconnect();
    this.clearGpuPrimitives();
    this.gl.deleteBuffer(this.floorQuadBuf);
    this.gl.deleteProgram(this.pbrProg);
    this.gl.deleteProgram(this.wireProg);
    this.gl.deleteProgram(this.floorProg);
  }
}
