/**
 * 像真布的显卡画法用的着色器（WebGL2）。算法与 swatch2d.ts 的两遍一一对应：
 *
 * 几何：每一小段纱画一个矩形，片元里用竖直向下的视线与这段圆柱（两端为球）求最高的交点，
 * 深度缓冲留下最上面的一层，记下法线、偏哪一侧、纱的方向、是哪根纱；再画一遍，跳过最上面那根纱，
 * 得到它底下压着的是哪根（透光用）。
 *
 * 上色：一个铺满画面的三角形，逐个取样点读回这些量，打光、分丝高光、染色、透光、影子，按取样数合并。
 * 光和颜色只在这一遍里用，所以换光的方向只用重做这一遍。
 */

import { FLAT, NODE_TEXELS, YARN_TEXELS } from './clothmesh';

/** 细丝绕着纱轴转的相位按这个数取余再存（存成 16 位整数）；必须是整数，取余前后落在第几根细丝才对得上。 */
export const PHASE_WRAP = 60;
const PHASE_SCALE = 512;

const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp isampler2D;
precision highp usampler2D;
`;

/** 由整数得到 [0, 1] 的伪随机数（与 swatch2d 的 hash 同一个算法），以及“第几块里的第几根纱”的编号。 */
const HASH = `
float hash(uint n) {
  uint x = (n ^ 0x9e3779b9u) * 0x85ebca6bu;
  x ^= x >> 13;
  x *= 0xc2b2ae35u;
  x ^= x >> 16;
  return float(x) / 4294967296.0;
}
uint yarnKey(uint yarn, uint tx, uint tz) {
  return yarn + 65536u * (tx + 256u * tz);
}
vec4 texel(sampler2D t, int i) {
  int w = textureSize(t, 0).x;
  return texelFetch(t, ivec2(i % w, i / w), 0);
}
`;

/** 画一小段纱的矩形。实例编号 = 第几块 × 段数 + 第几段。 */
export const SEGMENT_VERT = `${HEAD}
uniform sampler2D uNodes;
uniform sampler2D uSegs;
uniform sampler2D uYarns;
uniform int uSegCount;
uniform ivec2 uTiles;
uniform ivec2 uTile0;
uniform vec2 uCell;
uniform vec2 uSize;
uniform float uScale;
uniform float uThickness;
uniform float uUneven;
uniform float uTwist;
flat out vec3 vA;
flat out vec3 vB;
flat out vec4 vR;
flat out vec3 vDirA;
flat out vec3 vDirB;
flat out uvec4 vId;
${HASH}
void main() {
  int seg = gl_InstanceID % uSegCount;
  int tile = gl_InstanceID / uSegCount;
  int tx = tile % uTiles.x;
  int tz = tile / uTiles.x;
  vec4 s = texel(uSegs, seg);
  int ia = int(s.x);
  int ib = int(s.y);
  vec4 a0 = texel(uNodes, ia * ${NODE_TEXELS});
  vec4 a1 = texel(uNodes, ia * ${NODE_TEXELS} + 1);
  vec4 b0 = texel(uNodes, ib * ${NODE_TEXELS});
  vec4 b1 = texel(uNodes, ib * ${NODE_TEXELS} + 1);
  int yi = int(a1.w);
  vec4 y0 = texel(uYarns, yi * ${YARN_TEXELS});
  vec4 y1 = texel(uYarns, yi * ${YARN_TEXELS} + 1);
  int wrap = int(y0.w);
  vec3 off = vec3(float(tx + uTile0.x) * uCell.x, 0.0, float(tz + uTile0.y) * uCell.y);
  vec3 A = a0.xyz + off;
  vec3 B = b0.xyz + vec3(s.z * uCell.x, 0.0, s.w * uCell.y) + off;
  // 同一根纱穿过好几块：沿着它首尾相接的方向，各块里是同一根。
  uint itx = wrap == 0 ? 0u : uint(tx);
  uint itz = wrap == 1 ? 0u : uint(tz);
  uint key = yarnKey(uint(yi), itx, itz);
  float fv = y0.y;
  float fh = y0.z;
  float k = fh / fv;
  // 不匀：每根纱粗细差一点，经纱左右、纬纱前后偏一点。
  float R = y0.x * uThickness * uScale * fh * (1.0 + uUneven * 0.3 * (hash(key * 3u) - 0.5));
  float shift = uUneven * 0.06 * (hash(key * 3u + 1u) - 0.5) * uScale;
  vec2 sh = y1.y > 0.5 ? vec2(0.0, shift) : vec2(shift, 0.0);
  // 取样格里的坐标：x 向右，y 沿经向往后，第三个分量是放大 k 倍的高度（截面按圆来求交）。
  vec3 pa = vec3(A.x * uScale + sh.x, A.z * uScale + sh.y, A.y * uThickness * uScale * k);
  vec3 pb = vec3(B.x * uScale + sh.x, B.z * uScale + sh.y, B.y * uThickness * uScale * k);
  vec2 d = pb.xy - pa.xy;
  float len = length(d);
  vec2 dir = len > 1e-6 ? d / len : vec2(1.0, 0.0);
  vec2 nrm = vec2(-dir.y, dir.x);
  float u = float(gl_VertexID & 1);
  float v = float(gl_VertexID >> 1);
  float pad = R + 1.0;
  vec2 p = mix(pa.xy, pb.xy, u) + dir * pad * (2.0 * u - 1.0) + nrm * pad * (2.0 * v - 1.0);
  gl_Position = vec4(p / uSize * 2.0 - 1.0, 0.0, 1.0);
  // 细丝的相位顺着纱一路接下去：这一块之前已经走过几个循环。
  float along = wrap == 1 ? float(tz + uTile0.y) : wrap == 0 ? float(tx + uTile0.x) : 0.0;
  vA = pa;
  vB = pb;
  vR = vec4(R, k, (a0.w + along * y1.z) * uTwist, length(B.xz - A.xz) * uTwist);
  vDirA = a1.xyz;
  vDirB = b1.xyz;
  vId = uvec4(uint(yi) & 255u, uint(yi) >> 8, itx, itz);
}
`;

/** 视线与一小段圆柱求交：与 swatch2d 的 rasterizeGeometry 里的算式相同。 */
const CAST = `
flat in vec3 vA;
flat in vec3 vB;
flat in vec4 vR;
flat in vec3 vDirA;
flat in vec3 vDirB;
flat in uvec4 vId;
uniform float uScale;
uniform float uThickness;
bool hit(vec2 c, out float best, out vec3 n, out float hc, out float tt) {
  float R2 = vR.x * vR.x;
  vec3 D = vB - vA;
  vec2 e = c - vA.xy;
  float e2 = dot(e, e);
  best = -1e30;
  n = vec3(0.0);
  hc = 0.0;
  tt = 0.0;
  // 两端的球。
  if (e2 < R2) {
    float up = sqrt(R2 - e2);
    best = vA.z + up;
    n = vec3(e, up);
    hc = vA.z;
  }
  vec2 f = c - vB.xy;
  float f2 = dot(f, f);
  if (f2 < R2) {
    float up = sqrt(R2 - f2);
    if (vB.z + up > best) {
      best = vB.z + up;
      n = vec3(f, up);
      hc = vB.z;
      tt = 1.0;
    }
  }
  // 圆柱身。
  float L2 = dot(D, D);
  float a = L2 > 1e-9 ? dot(D.xy, D.xy) / L2 : 0.0;
  if (a > 1e-6) {
    float ed = dot(e, D.xy);
    float qb = ed * D.z / L2;
    float qc = e2 - ed * ed / L2 - R2;
    float disc = qb * qb - a * qc;
    if (disc >= 0.0) {
      float s = (qb + sqrt(disc)) / a;
      float t = (ed + s * D.z) / L2;
      if (t >= 0.0 && t <= 1.0 && vA.z + s > best) {
        best = vA.z + s;
        n = vec3(e - t * D.xy, s - t * D.z);
        hc = vA.z + t * D.z;
        tt = t;
      }
    }
  }
  return best > -1e29;
}
// 高度（模型单位大约在 ±0.5 之内）换成深度：越高越靠前。
float depthOf(float best) {
  return clamp(0.5 - best / (vR.y * uThickness * uScale) * 0.5, 0.0, 1.0);
}
`;

/** 几何第一遍：最上面一层。 */
export const TOP_FRAG = `${HEAD}
${CAST}
layout(location = 0) out ivec4 oA;
layout(location = 1) out vec4 oB;
layout(location = 2) out uvec4 oC;
void main() {
  float best;
  float hc;
  float tt;
  vec3 n;
  if (!hit(gl_FragCoord.xy, best, n, hc, tt)) discard;
  float k = vR.y;
  // 纱在平面上的横向单位向量，用来定“偏哪一侧”。
  vec2 D = vB.xy - vA.xy;
  float fl = length(D);
  vec2 side = fl > 0.0 ? vec2(-D.y, D.x) / fl : vec2(0.0);
  float across = clamp(dot(n.xy, side) / vR.x, -1.0, 1.0);
  // 丝纱是扁的：整块布沿高度压扁，法线随之变化。
  vec3 nn = normalize(vec3(n.xy, n.z * k / ${FLAT.toFixed(2)}));
  // 纱轴越低越暗：模型高度大约在 ±0.11 之间。
  float ao = clamp((hc / k / (uThickness * uScale) + 0.11) / 0.22, 0.0, 1.0);
  float phase = mod(vR.z + tt * vR.w, ${PHASE_WRAP.toFixed(1)});
  oA = ivec4(
    int(round(nn.x * 32767.0)),
    int(round(nn.y * 32767.0)),
    int(round(across * 32767.0)),
    int(round(phase * ${PHASE_SCALE.toFixed(1)}))
  );
  oB = vec4(mix(vDirA, vDirB, tt) * 0.5 + 0.5, ao);
  oC = vId;
  gl_FragDepth = depthOf(best);
}
`;

/** 几何第二遍：跳过最上面那根纱，剩下的里面最上面的一层。 */
export const UNDER_FRAG = `${HEAD}
${CAST}
uniform usampler2D uTop;
layout(location = 0) out uvec4 oU;
void main() {
  float best;
  float hc;
  float tt;
  vec3 n;
  if (!hit(gl_FragCoord.xy, best, n, hc, tt)) discard;
  if (texelFetch(uTop, ivec2(gl_FragCoord.xy), 0) == vId) discard;
  oU = vId;
  gl_FragDepth = depthOf(best);
}
`;

/** 铺满画面的一个三角形。 */
export const SCREEN_VERT = `${HEAD}
void main() {
  gl_Position = vec4(float((gl_VertexID & 1) * 4 - 1), float((gl_VertexID >> 1) * 4 - 1), 0.0, 1.0);
}
`;

/** 由“是哪根纱”查出它的颜色等。 */
const YARN = `
uniform sampler2D uYarns;
uniform ivec2 uTile0;
uniform ivec2 uLanes;
uniform vec3 uWarp;
uniform vec3 uWeft;
uniform int uPattern;
${HASH}
bool isYarn(uvec4 id) {
  return !(id.x == 255u && id.y == 255u);
}
int yarnIndex(uvec4 id) {
  return int(id.x | (id.y << 8));
}
// 颜色（0 到 255）。条、格：经线每 6 个绞组、纬线每 6 梭换一次颜色（见 dyes.ts）。
vec3 yarnColor(uvec4 id) {
  int yi = yarnIndex(id);
  vec4 y1 = texel(uYarns, yi * ${YARN_TEXELS} + 1);
  int how = int(y1.y);
  if (how == 2) return texel(uYarns, yi * ${YARN_TEXELS} + 2).rgb;
  bool weft = how == 1;
  int lane = weft
    ? (int(id.w) + uTile0.y) * uLanes.y + int(y1.x)
    : (int(id.z) + uTile0.x) * uLanes.x + int(y1.x);
  bool striped = uPattern == 3 || uPattern == (weft ? 2 : 1);
  bool other = striped && (int(floor(float(lane) / 6.0)) & 1) == 1;
  return weft != other ? uWeft : uWarp;
}
`;

/**
 * 影子的底稿：每一小块里“有纱”的取样点占多少（a），以及这些纱的颜色（rgb，按占的多少加权，0 到 1）。
 * 底稿比画面粗 uBlock 倍（影子本来就是糊的），之后再横竖各抹一遍。
 */
export const COVER_FRAG = `${HEAD}
uniform usampler2D uC;
uniform int uBlock;
${YARN}
out vec4 o;
void main() {
  ivec2 size = textureSize(uC, 0);
  ivec2 base = ivec2(gl_FragCoord.xy) * uBlock;
  vec4 sum = vec4(0.0);
  float n = 0.0;
  for (int y = 0; y < uBlock; y++) {
    for (int x = 0; x < uBlock; x++) {
      ivec2 p = base + ivec2(x, y);
      if (p.x >= size.x || p.y >= size.y) continue;
      n += 1.0;
      uvec4 id = texelFetch(uC, p, 0);
      if (isYarn(id)) sum += vec4(yarnColor(id) / 255.0, 1.0);
    }
  }
  o = n > 0.0 ? sum / n : vec4(0.0);
}
`;

/** 沿一个方向抹开（前后各 uRadius 个纹素求平均，边缘取最近的值）。 */
export const BLUR_FRAG = `${HEAD}
uniform sampler2D uSrc;
uniform ivec2 uDir;
uniform int uRadius;
out vec4 o;
void main() {
  ivec2 size = textureSize(uSrc, 0);
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 sum = vec4(0.0);
  for (int d = -uRadius; d <= uRadius; d++)
    sum += texelFetch(uSrc, clamp(p + uDir * d, ivec2(0), size - 1), 0);
  o = sum / float(2 * uRadius + 1);
}
`;

/** 上色。与 swatch2d 的 shadeSwatch 里“像真布”那一支相同。 */
export const SHADE_FRAG = `${HEAD}
uniform isampler2D uA;
uniform sampler2D uB;
uniform usampler2D uC;
uniform usampler2D uU;
uniform sampler2D uCover;
uniform vec2 uOut;
uniform vec2 uCoverSpan;
uniform int uSamples;
uniform float uPerUnit;
uniform float uThickness;
uniform vec3 uL;
uniform vec3 uH;
uniform vec2 uShadowShift;
uniform vec3 uBacking;
uniform float uSheen;
uniform float uShadow;
uniform float uLift;
uniform float uUneven;
uniform float uTransl;
uniform float uDrape;
uniform int uFilaments;
${YARN}
out vec4 o;

float unevenLight(vec2 p, float amount) {
  float a = sin(p.x * 0.19 + 1.3) * sin(p.y * 0.23 + 0.4);
  float b = sin(p.x * 0.071 - p.y * 0.053 + 2.1);
  return 1.0 + amount * (0.025 * a + 0.02 * b);
}

const float DRAPE_K = 6.283185307179586 / 13.0;
const vec2 DRAPE_U = vec2(0.955336489125606, 0.29552020666133955);
// 起伏的高度（z 分量）和坡度（x、y 分量）：一道道平行的缓褶，顺着褶的方向慢慢摆动。
vec3 drape(vec2 p, float amount) {
  float u = DRAPE_U.x * p.x + DRAPE_U.y * p.y;
  float v = -DRAPE_U.y * p.x + DRAPE_U.x * p.y;
  float sway = 0.37 * DRAPE_K * v + 0.7;
  float a = DRAPE_K * u + 1.2 * sin(sway) + 0.9;
  float av = 1.2 * cos(sway) * 0.37 * DRAPE_K;
  float b = 0.45 * DRAPE_K * v + 2.3;
  float hu = 0.8 * cos(a) * DRAPE_K;
  float hv = 0.8 * cos(a) * av + 0.2 * cos(b) * 0.45 * DRAPE_K;
  return amount * vec3(
    hu * DRAPE_U.x - hv * DRAPE_U.y,
    hu * DRAPE_U.y + hv * DRAPE_U.x,
    0.8 * sin(a) + 0.2 * sin(b)
  );
}

float lobe(float c, float power) {
  float c2 = c * c;
  return c2 >= 1.0 ? 0.0 : pow(1.0 - c2, power);
}

void main() {
  // 画面左上角是 (0, 0)。
  ivec2 P = ivec2(int(gl_FragCoord.x), int(uOut.y) - 1 - int(gl_FragCoord.y));
  vec2 m = (vec2(P) + 0.5) / uPerUnit;
  float wave = unevenLight(m, uUneven);
  vec3 dr = uDrape > 0.0 ? drape(m, uDrape) : vec3(0.0);
  vec2 g = dr.xy;
  float tilt = inversesqrt(1.0 + dot(g, g));
  // 衬底在这一处被遮掉多少、透下来的光带什么颜色。
  vec3 lit = vec3(wave);
  if (uShadow > 0.0) {
    // 布鼓起来的地方离衬底远，影子偏得多。
    float lift = uLift + (uDrape > 0.0 ? 0.5 * (dr.z + uDrape) : 0.0);
    vec2 q = clamp(vec2(P) - round(uShadowShift * lift), vec2(0.0), uOut - 1.0);
    vec4 cv = texture(uCover, (q + 0.5) / uCoverSpan);
    float dark = cv.a * uShadow;
    if (uTransl > 0.0 && cv.a > 1e-6) {
      // 透光：穿过纱的光带着纱的颜色落下来，那个颜色的分量就遮得少一些。
      lit *= 1.0 - dark * (1.0 - (uTransl * 0.7 / cv.a) * cv.rgb);
    } else {
      lit *= 1.0 - dark;
    }
  }
  vec3 sum = vec3(0.0);
  for (int sy = 0; sy < uSamples; sy++) {
    for (int sx = 0; sx < uSamples; sx++) {
      ivec2 S = P * uSamples + ivec2(sx, sy);
      uvec4 id = texelFetch(uC, S, 0);
      if (!isYarn(id)) {
        sum += uBacking * lit;
        continue;
      }
      ivec4 ga = texelFetch(uA, S, 0);
      vec4 gb = texelFetch(uB, S, 0);
      vec3 n = vec3(vec2(ga.xy) / 32767.0, 0.0);
      n.z = sqrt(max(0.0, 1.0 - dot(n.xy, n.xy)));
      float across = float(ga.z) / 32767.0;
      float ao = 0.62 + 0.38 * gb.a;
      vec3 t = gb.xyz * 2.0 - 1.0;
      if (uDrape > 0.0) {
        // 把法线和纱的方向一起转到歪着的布面上。
        n = vec3(n.xy - g * n.z, n.z + dot(g, n.xy)) * tilt;
        t = vec3(t.xy - g * t.z, t.z + dot(g, t.xy)) * tilt;
      }
      float lam = max(0.0, dot(n, uL));
      int yi = yarnIndex(id);
      vec4 y0 = texel(uYarns, yi * ${YARN_TEXELS});
      bool gold = texel(uYarns, yi * ${YARN_TEXELS} + 1).w > 0.5;
      uint key = yarnKey(uint(yi), id.z, id.w);
      // 纱在画面上太细时纹路只会变成摩尔纹，就不画了。
      float radius = y0.x * uThickness * uPerUnit * float(uSamples) * y0.z
        * (1.0 + uUneven * 0.3 * (hash(key * 3u) - 0.5));
      float fiberAmp = 0.11 * clamp((radius - 3.0) / 6.0, 0.0, 1.0);
      float turn = hash(key * 3u + 5u) * 6.2831853;
      float fiber = 1.0 + fiberAmp * (sin(across * 30.0 + turn) + 0.6 * sin(across * 11.0 + turn * 1.7));
      float tone = 1.0 + uUneven * 0.16 * (hash(key * 3u + 2u) - 0.5);
      vec3 c = yarnColor(id);
      // 分了丝的纱高光强，底色就压暗一些，亮带才显得出来。金线是金属箔，不分丝。
      bool split = uFilaments > 0 && !gold;
      float d = (split ? 0.5 + 0.34 * lam : 0.66 + 0.36 * lam) * ao * fiber * tone * wave;
      // 分丝：这一点落在第几根细丝上（细丝绕着纱轴慢慢转）。细丝之间有一点明暗差。
      uint f = 0u;
      if (split) {
        float at = (across * 0.5 + 0.5) * float(uFilaments) + float(ga.w) / ${PHASE_SCALE.toFixed(1)};
        f = uint(int(floor(at)) % ${PHASE_WRAP});
        d *= 1.0 + 0.1 * (hash(key * 7919u + f * 2u) - 0.5);
      }
      // 高光顺着纱铺开成一条亮带（纱边上淡下去）。
      float tH = dot(t, uH);
      float edge = n.z * n.z * ao;
      float white = 0.0;
      float tint = 0.0;
      if (uSheen > 0.0) {
        if (split) {
          // 每根细丝的朝向差一点，亮带就碎成一丝一丝的。
          float nH = dot(n, uH);
          float s1 = -0.1 + 0.26 * (hash(key * 7919u + f * 2u + 1u) - 0.5);
          float s2 = 0.14 + 0.26 * (hash(key * 7919u + f * 2u + 2u) - 0.5);
          white = uSheen * lobe((tH + s1 * nH) * inversesqrt(1.0 + s1 * s1), 40.0) * edge;
          tint = uSheen * 0.85 * lobe((tH + s2 * nH) * inversesqrt(1.0 + s2 * s2), 9.0) * edge;
        } else {
          float band = pow(max(0.0, 1.0 - tH * tH), 10.0) * edge;
          if (gold) {
            // 片金是金属的：亮带比丝纱强得多，而且大半带着金属自己的颜色。
            float gg = min(uSheen, 0.22) * 3.5 * band;
            tint = 0.8 * gg;
            white = 0.2 * gg;
          } else {
            white = uSheen * band;
          }
        }
      }
      vec3 yc = c * (d + tint * 1.25) + white * 255.0;
      // 亮过头时先按比例压回去保住色相，超出的部分再匀一些给三个分量。
      float peak = max(yc.r, max(yc.g, yc.b));
      if (peak > 255.0) yc = yc * (255.0 / peak) + (peak - 255.0) * 0.3;
      if (uTransl > 0.0 && !gold) {
        // 透光：纱的边缘薄，透出底下那一层（另一根纱，或衬底）的颜色，并染上这根纱自己的颜色。
        float a2 = across * across;
        float thin = uTransl * a2 * a2;
        vec3 under = uBacking * lit;
        uvec4 uid = texelFetch(uU, S, 0);
        if (isYarn(uid)) {
          uint ukey = yarnKey(uint(yarnIndex(uid)), uid.z, uid.w);
          float utone = 1.0 + uUneven * 0.16 * (hash(ukey * 3u + 2u) - 0.5);
          under = yarnColor(uid) * (0.7 * utone * wave);
        }
        yc += thin * (under * (128.0 + c / 2.0) / 255.0 - yc);
      }
      sum += yc;
    }
  }
  o = vec4(sum / float(uSamples * uSamples) / 255.0, 1.0);
}
`;
