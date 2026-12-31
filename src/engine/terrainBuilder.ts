import * as THREE from 'three';
import {
  BOARD_HALF_SIZE,
  DALAT_LAKES,
  DALAT_LANDMARKS,
  DALAT_ROADS,
  MAX_ELEV_M,
  MAX_WORLD_Y,
  MIN_ELEV_M,
  MIN_WORLD_Y,
  TERRAIN_HALF_SIZE,
  latLngToWorld,
  sampleElevationMeters,
  sampleWorldHeight,
  worldToLatLng,
} from '../data/dalatGeodata';
import { Landmark, RoadmapSummary } from '../types';

export interface TerrainBuildResult {
  terrainGroup: THREE.Group;
  terrainMesh: THREE.Mesh;
  blueprintMesh: THREE.Mesh;
  updateBlueprintTexture: (stops: Landmark[], summary: RoadmapSummary | null) => void;
  dispose: () => void;
}

const BOARD_THICKNESS = 6.2;

function getHypsometricColor(elevM: number, slope: number, x: number, z: number): THREE.Color {
  const t = Math.max(0, Math.min(1, (elevM - MIN_ELEV_M) / (MAX_ELEV_M - MIN_ELEV_M)));

  // Soft poetic Đà Lạt highland palette: emerald valley -> pine olive -> golden sage -> stone peak
  const cValley = new THREE.Color('#285a43');
  const cLower = new THREE.Color('#346d49');
  const cMid = new THREE.Color('#477d50');
  const cHigh = new THREE.Color('#6a8e58');
  const cRidge = new THREE.Color('#8e9c63');
  const cPeak = new THREE.Color('#c2b595');
  const cBasalt = new THREE.Color('#9a5f42'); // Iconic red-earth Lâm Đồng basalt cliffs

  const col = new THREE.Color();
  if (t < 0.22) col.copy(cValley).lerp(cLower, t / 0.22);
  else if (t < 0.48) col.copy(cLower).lerp(cMid, (t - 0.22) / 0.26);
  else if (t < 0.7) col.copy(cMid).lerp(cHigh, (t - 0.48) / 0.22);
  else if (t < 0.86) col.copy(cHigh).lerp(cRidge, (t - 0.7) / 0.16);
  else col.copy(cRidge).lerp(cPeak, (t - 0.86) / 0.14);

  // Subtle basalt earth exposure on steeper slopes
  if (slope > 0.34) {
    const rockFactor = Math.min(0.62, (slope - 0.34) * 1.6);
    col.lerp(cBasalt, rockFactor);
  }

  // Subtle urban terrace warmth around Hồ Xuân Hương & central city
  const urbanDist = Math.hypot(x + 2, z + 6);
  if (urbanDist < 42 && elevM >= 1473 && elevM <= 1545) {
    const cityBlend = Math.max(0, 1 - urbanDist / 42) * 0.34;
    col.lerp(new THREE.Color('#9e9d89'), cityBlend);
  }

  return col;
}

export function applyTerrainContourShader(mat: THREE.MeshStandardMaterial): void {
  mat.customProgramCacheKey = () => 'dalat-terrain-contour-hillshade-v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uMinElevM = { value: MIN_ELEV_M };
    shader.uniforms.uMaxElevM = { value: MAX_ELEV_M };
    shader.uniforms.uMinWorldY = { value: MIN_WORLD_Y };
    shader.uniforms.uMaxWorldY = { value: MAX_WORLD_Y };
    shader.uniforms.uMinorIntervalM = { value: 50.0 };
    shader.uniforms.uMajorIntervalM = { value: 150.0 };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uMinElevM;
uniform float uMaxElevM;
uniform float uMinWorldY;
uniform float uMaxWorldY;
varying float vTerrainElevM;
varying vec3 vTerrainLocalNormal;
varying vec3 vTerrainLocalPos;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vTerrainElevM = uMinElevM + ((position.y - uMinWorldY) / (uMaxWorldY - uMinWorldY)) * (uMaxElevM - uMinElevM);
vTerrainLocalNormal = normalize(objectNormal);
vTerrainLocalPos = position;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uMinorIntervalM;
uniform float uMajorIntervalM;
varying float vTerrainElevM;
varying vec3 vTerrainLocalNormal;
varying vec3 vTerrainLocalPos;

float terrainContourMask(float elev, float interval, float widthPx) {
  float scaled = elev / interval;
  float dist = abs(fract(scaled - 0.5) - 0.5);
  float fw = max(fwidth(scaled), 1e-5);
  float linePx = dist / fw;
  float antiMoire = 1.0 - smoothstep(0.28, 0.52, fw);
  return (1.0 - smoothstep(widthPx * 0.5 - 0.5, widthPx * 0.5 + 0.5, linePx)) * antiMoire;
}`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
vec3 tNorm = normalize(vTerrainLocalNormal);
float tSlope = length(tNorm.xz);
float tSlopeMask = smoothstep(0.03, 0.38, tSlope);

// Cartographic dual-azimuth hillshade & subtle sunlit ridge warmth for real DEM relief
float hillPrimary = dot(tNorm, normalize(vec3(0.55, 0.58, 0.60)));
float hillCross = dot(tNorm, normalize(vec3(-0.62, 0.50, 0.45)));
float hillNdl = hillPrimary * 0.72 + hillCross * 0.28;
float hillFactor = clamp(1.0 + (hillNdl - 0.52) * 0.62 * tSlopeMask, 0.70, 1.24);
float micro = sin(vTerrainLocalPos.x * 0.65 + cos(vTerrainLocalPos.z * 0.58) * 1.4)
            * cos(vTerrainLocalPos.z * 0.72 - sin(vTerrainLocalPos.x * 0.51) * 1.2);
diffuseColor.rgb *= hillFactor * (1.0 + micro * 0.032 * tSlopeMask);
float ridgeWarmth = smoothstep(0.56, 0.88, hillPrimary) * smoothstep(1485.0, 1620.0, vTerrainElevM) * tSlopeMask;
diffuseColor.rgb += vec3(0.045, 0.034, 0.015) * ridgeWarmth;

// Pixel-sharp two-tier topographic contours (50m minor, 150m major index)
float contourSlopeGate = smoothstep(0.008, 0.035, tSlope);
float minorContour = terrainContourMask(vTerrainElevM, uMinorIntervalM, 1.05) * contourSlopeGate;
float majorContour = terrainContourMask(vTerrainElevM, uMajorIntervalM, 1.75) * contourSlopeGate;
diffuseColor.rgb *= mix(1.0, 0.72, minorContour);
diffuseColor.rgb *= mix(1.0, 0.44, majorContour);`
      );
  };
}

function createCardinalLabelTexture(letter: string, vietName: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = 'rgba(227, 189, 108, 0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(24, 48);
  ctx.lineTo(110, 48);
  ctx.moveTo(658, 48);
  ctx.lineTo(744, 48);
  ctx.stroke();

  ctx.fillStyle = '#f2ce78';
  ctx.font = '700 32px "Be Vietnam Pro", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${letter} · ${vietName}`, 384, 49);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createPedestalWoodTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, '#3a2d24');
  grad.addColorStop(0.18, '#2d221c');
  grad.addColorStop(0.85, '#1e1714');
  grad.addColorStop(1, '#15100e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 128);

  // Subtle horizontal strata / wood grain bands
  for (let i = 0; i < 42; i++) {
    const y = (i / 42) * 128;
    ctx.strokeStyle = i % 3 === 0 ? 'rgba(218, 178, 102, 0.08)' : 'rgba(255, 255, 255, 0.025)';
    ctx.lineWidth = i % 5 === 0 ? 1.8 : 1;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(170, y + Math.sin(i) * 3, 340, y - Math.cos(i) * 3, 512, y);
    ctx.stroke();
  }

  // Brass inlay lines near top and bottom
  ctx.fillStyle = 'rgba(227, 189, 108, 0.72)';
  ctx.fillRect(0, 12, 512, 3);
  ctx.fillRect(0, 114, 512, 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.repeat.set(4, 1);
  return tex;
}

function drawBlueprintCanvas(
  canvas: HTMLCanvasElement,
  stops: Landmark[],
  summary: RoadmapSummary | null
): void {
  const ctx = canvas.getContext('2d')!;
  const W = canvas.width;
  const H = canvas.height;

  // Classic architectural cyanotype blueprint backdrop
  const bg = ctx.createRadialGradient(W * 0.5, H * 0.45, 80, W * 0.5, H * 0.5, W * 0.72);
  bg.addColorStop(0, '#103556');
  bg.addColorStop(1, '#091f35');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Fine engineering grid
  ctx.strokeStyle = 'rgba(130, 198, 255, 0.09)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 32; i++) {
    const p = (i / 32) * W;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, H);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(W, p);
    ctx.stroke();
  }

  // Major frame borders
  ctx.strokeStyle = 'rgba(232, 197, 118, 0.65)';
  ctx.lineWidth = 4;
  ctx.strokeRect(42, 42, W - 84, H - 84);
  ctx.strokeStyle = 'rgba(147, 212, 255, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(58, 58, W - 116, H - 116);

  // Header typography
  ctx.fillStyle = '#f1cf82';
  ctx.font = '800 38px "Be Vietnam Pro", system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('SA BÀN TP. ĐÀ LẠT & LỘ TRÌNH XE MÁY', 96, 124);

  ctx.fillStyle = 'rgba(186, 224, 255, 0.88)';
  ctx.font = '500 22px "Be Vietnam Pro", system-ui, sans-serif';
  ctx.fillText('XUẤT PHÁT: GREENVIEW HOTEL (56 KHE SANH, P.10) · MẶT SAU SA BÀN 3D', 96, 166);

  // Map viewport frame on the upper-center blueprint (fitted cleanly inside 1600x1600)
  const mapX = 96;
  const mapY = 205;
  const mapW = W - 192;
  const mapH = 895;

  ctx.strokeStyle = 'rgba(147, 212, 255, 0.32)';
  ctx.lineWidth = 2;
  ctx.strokeRect(mapX, mapY, mapW, mapH);

  const worldToBp = (wx: number, wz: number) => {
    const px = mapX + ((wx + TERRAIN_HALF_SIZE) / (TERRAIN_HALF_SIZE * 2)) * mapW;
    // Flip Z? When underside plane is rotated Math.PI around X, local +Y becomes -Z in board coords.
    // Drawing north at top naturally aligns when flipped!
    const py = mapY + ((wz + TERRAIN_HALF_SIZE) / (TERRAIN_HALF_SIZE * 2)) * mapH;
    return { px, py };
  };

  // Topographic contour isolines sampled on coarse grid
  const cols = 64;
  const rows = 44;
  for (let iy = 0; iy < rows; iy++) {
    for (let ix = 0; ix < cols; ix++) {
      const wx = -TERRAIN_HALF_SIZE + ((ix + 0.5) / cols) * TERRAIN_HALF_SIZE * 2;
      const wz = -TERRAIN_HALF_SIZE + ((iy + 0.5) / rows) * TERRAIN_HALF_SIZE * 2;
      const { lat, lng } = worldToLatLng(wx, wz);
      const e = sampleElevationMeters(lat, lng);
      const band = Math.round(e / 45);
      const right = sampleElevationMeters(
        lat,
        lng + (2 * 0.122) / cols
      );
      const down = sampleElevationMeters(
        lat - (2 * 0.118) / rows,
        lng
      );
      if (Math.round(right / 45) !== band || Math.round(down / 45) !== band) {
        const { px, py } = worldToBp(wx, wz);
        ctx.fillStyle = e > 1750 ? 'rgba(241, 207, 130, 0.42)' : 'rgba(130, 204, 255, 0.25)';
        ctx.fillRect(px - 2, py - 2, 4, 4);
      }
    }
  }

  // Draw lakes on blueprint
  for (const lake of DALAT_LAKES) {
    ctx.beginPath();
    lake.points.forEach(([lat, lng], idx) => {
      const w = latLngToWorld(lat, lng);
      const { px, py } = worldToBp(w.x, w.z);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.fillStyle = 'rgba(56, 189, 248, 0.28)';
    ctx.fill();
    ctx.strokeStyle = '#7dd3fc';
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  // Draw road grid
  for (const road of DALAT_ROADS) {
    ctx.beginPath();
    road.points.forEach(([lat, lng], idx) => {
      const w = latLngToWorld(lat, lng);
      const { px, py } = worldToBp(w.x, w.z);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.setLineDash(road.kind === 'railway' ? [12, 8] : []);
    ctx.strokeStyle = road.kind === 'railway' ? 'rgba(251, 191, 36, 0.55)' : 'rgba(186, 224, 255, 0.34)';
    ctx.lineWidth = road.kind === 'highway' ? 3 : 2;
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Draw all 18 landmark dots lightly
  for (const lm of DALAT_LANDMARKS) {
    const w = latLngToWorld(lm.lat, lm.lng);
    const { px, py } = worldToBp(w.x, w.z);
    ctx.beginPath();
    ctx.arc(px, py, 6, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(186, 224, 255, 0.35)';
    ctx.fill();
  }

  // Active roadmap path
  if (stops.length >= 2) {
    ctx.beginPath();
    if (summary && summary.legs.length > 0) {
      let started = false;
      for (const leg of summary.legs) {
        for (const pt of leg.waypointsWorld) {
          const { px, py } = worldToBp(pt.x, pt.z);
          if (!started) {
            ctx.moveTo(px, py);
            started = true;
          } else {
            ctx.lineTo(px, py);
          }
        }
      }
    } else {
      stops.forEach((s, i) => {
        const w = latLngToWorld(s.lat, s.lng);
        const { px, py } = worldToBp(w.x, w.z);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
    }
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 8;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  // Numbered stop callouts with radial leader-line staggering so downtown labels never pile up
  const labelPlaced: Array<{ x: number; y: number; w: number; h: number }> = [];
  stops.forEach((stop) => {
    const w = latLngToWorld(stop.lat, stop.lng);
    const { px, py } = worldToBp(w.x, w.z);
    labelPlaced.push({ x: px - 24, y: py - 24, w: 48, h: 48 });
  });
  stops.forEach((stop, idx) => {
    const w = latLngToWorld(stop.lat, stop.lng);
    const { px, py } = worldToBp(w.x, w.z);

    ctx.beginPath();
    ctx.arc(px, py, stop.isHotelOrigin ? 24 : 18, 0, Math.PI * 2);
    ctx.fillStyle = stop.isHotelOrigin ? '#10b981' : '#fbbf24';
    ctx.fill();
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = '#091f35';
    ctx.stroke();

    ctx.fillStyle = '#091f35';
    ctx.font = '800 18px "Be Vietnam Pro", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(stop.isHotelOrigin ? '★' : String(idx), px, py + 1);

    // Find non-overlapping anchor slot around this node
    const textW = Math.max(126, stop.shortName.length * 13.5 + 24);
    const textH = 30;
    const offsets: Array<[number, number, CanvasTextAlign]> = [
      [48, -2, 'left'],
      [-48, -2, 'right'],
      [58, -52, 'left'],
      [-58, -52, 'right'],
      [58, 52, 'left'],
      [-58, 52, 'right'],
      [130, -96, 'left'],
      [-130, -96, 'right'],
      [130, 96, 'left'],
      [-130, 96, 'right'],
      [0, -110, 'center'],
      [0, 110, 'center'],
    ];

    let chosen = offsets[0];
    let lx = px + chosen[0];
    let ly = py + chosen[1];
    for (const cand of offsets) {
      const cx = px + cand[0];
      const cy = py + cand[1];
      const left = cand[2] === 'right' ? cx - textW : cand[2] === 'center' ? cx - textW / 2 : cx;
      const box = { x: left, y: cy - textH / 2, w: textW, h: textH };
      const hits = labelPlaced.some(
        (b) => box.x < b.x + b.w && box.x + box.w > b.x && box.y < b.y + b.h && box.y + box.h > b.y
      );
      if (!hits) {
        chosen = cand;
        lx = cx;
        ly = cy;
        labelPlaced.push(box);
        break;
      }
    }

    // Draw subtle leader line if displaced
    if (Math.hypot(lx - px, ly - py) > 42) {
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(lx, ly);
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.55)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    ctx.fillStyle = '#071b2f';
    const bgLeft = chosen[2] === 'right' ? lx - textW + 6 : chosen[2] === 'center' ? lx - textW / 2 : lx - 6;
    ctx.globalAlpha = 0.85;
    ctx.fillRect(bgLeft, ly - 15, textW, 28);
    ctx.globalAlpha = 1;

    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 20px "Be Vietnam Pro", system-ui, sans-serif';
    ctx.textAlign = chosen[2];
    ctx.fillText(stop.shortName, lx, ly);
  });

  // Elevation Cross-Section Box at the bottom (fits cleanly above footer at y=1532)
  const profX = 96;
  const profY = 1138;
  const profW = W - 192;
  const profH = 325;

  ctx.fillStyle = 'rgba(7, 24, 42, 0.72)';
  ctx.fillRect(profX, profY, profW, profH);
  ctx.strokeStyle = 'rgba(241, 207, 130, 0.48)';
  ctx.lineWidth = 2;
  ctx.strokeRect(profX, profY, profW, profH);

  ctx.fillStyle = '#f1cf82';
  ctx.font = '700 26px "Be Vietnam Pro", system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('MẶT CẮT ĐỊA HÌNH LỘ TRÌNH (m)', profX + 26, profY + 42);

  if (summary && summary.stops.length > 0) {
    ctx.fillStyle = '#e0f2fe';
    ctx.font = '600 24px "Be Vietnam Pro", system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(
      `${summary.stops.length} điểm · ${summary.totalDistanceKm.toFixed(1)} km · Đỉnh ${summary.highestElevationM.toLocaleString('vi-VN')}m · +${summary.totalElevationGainM}m dốc`,
      profX + profW - 26,
      profY + 42
    );

    const pts = summary.elevationProfile;
    if (pts.length >= 2) {
      const gx = profX + 34;
      const gy = profY + 86;
      const gw = profW - 68;
      const gh = profH - 134;
      const minE = MIN_ELEV_M - 10;
      const maxE = MAX_ELEV_M + 10;

      ctx.beginPath();
      ctx.moveTo(gx, gy + gh);
      pts.forEach((p) => {
        const x = gx + p.progress * gw;
        const y = gy + gh - ((p.elevationM - minE) / (maxE - minE)) * gh;
        ctx.lineTo(x, y);
      });
      ctx.lineTo(gx + gw, gy + gh);
      ctx.closePath();
      const fillGrad = ctx.createLinearGradient(0, gy, 0, gy + gh);
      fillGrad.addColorStop(0, 'rgba(251, 191, 36, 0.45)');
      fillGrad.addColorStop(1, 'rgba(56, 189, 248, 0.08)');
      ctx.fillStyle = fillGrad;
      ctx.fill();

      ctx.beginPath();
      pts.forEach((p, idx) => {
        const x = gx + p.progress * gw;
        const y = gy + gh - ((p.elevationM - minE) / (maxE - minE)) * gh;
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 4;
      ctx.stroke();
    }
  } else {
    ctx.fillStyle = 'rgba(186, 224, 255, 0.72)';
    ctx.font = '500 24px "Be Vietnam Pro", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      'Chọn ít nhất 2 địa điểm ở mặt trên để khắc bản vẽ mặt cắt độ cao',
      profX + profW / 2,
      profY + profH / 2 + 12
    );
  }

  // Footer signature
  ctx.fillStyle = 'rgba(186, 224, 255, 0.72)';
  ctx.font = '500 22px "Be Vietnam Pro", system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('TỶ LỆ SA BÀN NỘI ĐÔ: 1 : 55.000 (GREENVIEW 56 KHE SANH)', 96, H - 78);
  ctx.textAlign = 'right';
  ctx.fillText('BẮC ▲   ·   TP. ĐÀ LẠT, LÂM ĐỒNG', W - 96, H - 78);
}

export function buildDalatTerrain(options?: { segments?: number }): TerrainBuildResult {
  const terrainGroup = new THREE.Group();
  terrainGroup.name = 'DalatTerrainBase';

  const segs = options?.segments ?? 256;
  const size = TERRAIN_HALF_SIZE * 2;
  const geom = new THREE.PlaneGeometry(size, size, segs, segs);
  geom.rotateX(-Math.PI / 2);

  const posAttr = geom.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);

  // First pass: assign heights
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const y = sampleWorldHeight(x, z);
    posAttr.setY(i, y);
  }
  geom.computeVertexNormals();

  // Second pass: hypsometric vertex colors based on elevation & slope
  const normAttr = geom.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const ny = normAttr.getY(i);
    const slope = 1 - Math.max(0, Math.min(1, ny));
    const { lat, lng } = worldToLatLng(x, z);
    const elevM = sampleElevationMeters(lat, lng);
    const col = getHypsometricColor(elevM, slope, x, z);
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
  }
  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.04,
    flatShading: false,
  });
  applyTerrainContourShader(terrainMat);

  const terrainMesh = new THREE.Mesh(geom, terrainMat);
  terrainMesh.name = 'TerrainSurface';
  terrainMesh.receiveShadow = true;
  terrainMesh.castShadow = true;
  terrainGroup.add(terrainMesh);

  // Architectural carved skirt walls sealing the terrain edges neatly to the maquette pedestal
  const skirtMat = new THREE.MeshStandardMaterial({
    color: '#2c221d',
    roughness: 0.85,
    metalness: 0.1,
    side: THREE.DoubleSide,
  });
  const skirtGeoms: THREE.BufferGeometry[] = [];

  const addSkirtSide = (getEdgeXZ: (t: number) => [number, number]) => {
    const verts: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const steps = segs;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const [x, z] = getEdgeXZ(t);
      const topY = sampleWorldHeight(x, z);
      verts.push(x, topY, z);
      verts.push(x, 0, z);
      uvs.push(t, 1, t, 0);
      if (i < steps) {
        const a = i * 2;
        indices.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
      }
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    sg.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    sg.setIndex(indices);
    sg.computeVertexNormals();
    skirtGeoms.push(sg);
    const sm = new THREE.Mesh(sg, skirtMat);
    sm.castShadow = true;
    sm.receiveShadow = true;
    terrainGroup.add(sm);
  };

  addSkirtSide((t) => [-TERRAIN_HALF_SIZE + t * size, -TERRAIN_HALF_SIZE]); // North
  addSkirtSide((t) => [TERRAIN_HALF_SIZE - t * size, TERRAIN_HALF_SIZE]); // South
  addSkirtSide((t) => [TERRAIN_HALF_SIZE, -TERRAIN_HALF_SIZE + t * size]); // East
  addSkirtSide((t) => [-TERRAIN_HALF_SIZE, TERRAIN_HALF_SIZE - t * size]); // West

  // Heavy walnut architectural base slab with brass rim
  const woodTex = createPedestalWoodTexture();
  const baseGeom = new THREE.BoxGeometry(BOARD_HALF_SIZE * 2, BOARD_THICKNESS, BOARD_HALF_SIZE * 2);
  const sideMat = new THREE.MeshStandardMaterial({
    map: woodTex,
    roughness: 0.58,
    metalness: 0.22,
  });
  const topLipMat = new THREE.MeshStandardMaterial({
    color: '#211a16',
    roughness: 0.65,
    metalness: 0.18,
  });
  const baseMaterials = [sideMat, sideMat, topLipMat, topLipMat, sideMat, sideMat];
  const baseMesh = new THREE.Mesh(baseGeom, baseMaterials);
  baseMesh.position.y = -BOARD_THICKNESS / 2;
  baseMesh.receiveShadow = true;
  baseMesh.castShadow = true;
  terrainGroup.add(baseMesh);

  // Brass corner trim accents
  const brassMat = new THREE.MeshStandardMaterial({
    color: '#d9b15e',
    roughness: 0.3,
    metalness: 0.85,
  });
  const rimGeom = new THREE.BoxGeometry(BOARD_HALF_SIZE * 2 + 0.6, 0.45, BOARD_HALF_SIZE * 2 + 0.6);
  const rimMesh = new THREE.Mesh(rimGeom, brassMat);
  rimMesh.position.y = 0.08;
  terrainGroup.add(rimMesh);

  // Cardinal brass nameplates along the 4 edges of the maquette board
  const cardinalConfigs: Array<{
    letter: string;
    name: string;
    pos: [number, number, number];
    rotY: number;
  }> = [
    { letter: 'B', name: 'BẮC · HỒ XUÂN HƯƠNG & RI 79', pos: [0, -BOARD_THICKNESS * 0.48, -(BOARD_HALF_SIZE + 0.15)], rotY: Math.PI },
    { letter: 'N', name: 'NAM · ĐỐNG ĐA & TUYỀN LÂM', pos: [0, -BOARD_THICKNESS * 0.48, BOARD_HALF_SIZE + 0.15], rotY: 0 },
    { letter: 'Đ', name: 'ĐÔNG · KHE SANH & DINH I', pos: [BOARD_HALF_SIZE + 0.15, -BOARD_THICKNESS * 0.48, 0], rotY: Math.PI / 2 },
    { letter: 'T', name: 'TÂY · DINH III & YẾT KIÊU', pos: [-(BOARD_HALF_SIZE + 0.15), -BOARD_THICKNESS * 0.48, 0], rotY: -Math.PI / 2 },
  ];
  const extraTextures: THREE.Texture[] = [woodTex];
  const extraDisposables: Array<{ dispose: () => void }> = [];
  for (const cfg of cardinalConfigs) {
    const tex = createCardinalLabelTexture(cfg.letter, cfg.name);
    extraTextures.push(tex);
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true });
    const plateGeom = new THREE.PlaneGeometry(54, 6.2);
    extraDisposables.push(plateGeom, mat);
    const plate = new THREE.Mesh(plateGeom, mat);
    plate.position.set(...cfg.pos);
    plate.rotation.y = cfg.rotY;
    terrainGroup.add(plate);
  }

  // Dynamic Reverse-Side Blueprint Plate visible when flipping the 3D board 180°!
  const bpCanvas = document.createElement('canvas');
  bpCanvas.width = 1600;
  bpCanvas.height = 1600;
  drawBlueprintCanvas(bpCanvas, [], null);

  const bpTex = new THREE.CanvasTexture(bpCanvas);
  bpTex.colorSpace = THREE.SRGBColorSpace;
  bpTex.anisotropy = 8;

  const bpGeom = new THREE.PlaneGeometry(BOARD_HALF_SIZE * 1.94, BOARD_HALF_SIZE * 1.94);
  // Rotate so when boardGroup.rotation.x = Math.PI, this plane faces UP (+Y) right-side-up!
  bpGeom.rotateX(Math.PI / 2);
  const bpMat = new THREE.MeshStandardMaterial({
    map: bpTex,
    roughness: 0.48,
    metalness: 0.1,
    emissive: new THREE.Color('#0c2842'),
    emissiveIntensity: 0.25,
  });
  const blueprintMesh = new THREE.Mesh(bpGeom, bpMat);
  blueprintMesh.name = 'BlueprintUnderside';
  blueprintMesh.position.y = -BOARD_THICKNESS - 0.12;
  terrainGroup.add(blueprintMesh);

  const updateBlueprintTexture = (stops: Landmark[], summary: RoadmapSummary | null) => {
    drawBlueprintCanvas(bpCanvas, stops, summary);
    bpTex.needsUpdate = true;
  };

  const dispose = () => {
    geom.dispose();
    terrainMat.dispose();
    skirtGeoms.forEach((sg) => sg.dispose());
    skirtMat.dispose();
    baseGeom.dispose();
    sideMat.dispose();
    topLipMat.dispose();
    brassMat.dispose();
    rimGeom.dispose();
    bpGeom.dispose();
    bpMat.dispose();
    bpTex.dispose();
    extraDisposables.forEach((d) => d.dispose());
    extraTextures.forEach((t) => t.dispose());
  };

  return {
    terrainGroup,
    terrainMesh,
    blueprintMesh,
    updateBlueprintTexture,
    dispose,
  };
}
