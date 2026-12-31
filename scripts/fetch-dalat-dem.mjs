import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const CENTER_LAT = 11.9325;
const CENTER_LNG = 108.4550;
const LAT_HALF_SPAN = 0.0355;
const LNG_HALF_SPAN = 0.0365;

const MIN_LAT = CENTER_LAT - LAT_HALF_SPAN; // 11.8970
const MAX_LAT = CENTER_LAT + LAT_HALF_SPAN; // 11.9680
const MIN_LNG = CENTER_LNG - LNG_HALF_SPAN; // 108.4185
const MAX_LNG = CENTER_LNG + LNG_HALF_SPAN; // 108.4915

const ZOOM = 12;
const TILE_SIZE = 256;
const GRID_W = 200;
const GRID_H = 200;
const OUTPUT_PATH = path.resolve('src/data/dalatDemData.ts');

const LAKES_CHECK = [
  {
    id: 'lake-xuan-huong',
    name: 'Hồ Xuân Hương',
    configuredLevelM: 1475,
    points: [
      [11.9462, 108.4362],
      [11.9479, 108.4392],
      [11.9486, 108.4426],
      [11.9479, 108.4464],
      [11.9463, 108.4502],
      [11.9438, 108.4541],
      [11.9412, 108.4569],
      [11.9393, 108.4565],
      [11.9384, 108.4541],
      [11.9403, 108.4507],
      [11.9422, 108.4470],
      [11.9426, 108.4430],
      [11.9415, 108.4396],
      [11.9410, 108.4371],
      [11.9431, 108.4357],
    ],
  },
  {
    id: 'lake-tuyen-lam',
    name: 'Hồ Tuyền Lâm',
    configuredLevelM: 1396,
    points: [
      [11.9068, 108.4192],
      [11.9096, 108.4262],
      [11.9064, 108.4326],
      [11.9025, 108.4362],
      [11.8982, 108.4354],
      [11.8972, 108.4288],
      [11.8974, 108.4215],
      [11.9005, 108.4162],
      [11.9044, 108.4164],
    ],
  },
  {
    id: 'lake-than-tho',
    name: 'Hồ Than Thở',
    configuredLevelM: 1502,
    points: [
      [11.9612, 108.4748],
      [11.9617, 108.4796],
      [11.9585, 108.4819],
      [11.9554, 108.4795],
      [11.9559, 108.4752],
      [11.9588, 108.4735],
    ],
  },
];

const LANDMARKS_CHECK = [
  { name: 'Greenview Hotel', lat: 11.9356, lng: 108.4622 },
  { name: 'Tháp Truyền Hình (Đồi Robin)', lat: 11.9218, lng: 108.4408 },
  { name: 'Dinh I', lat: 11.9318, lng: 108.4775 },
  { name: 'Dinh III', lat: 11.9301, lng: 108.4295 },
  { name: 'Đồi Cù', lat: 11.9498, lng: 108.4442 },
  { name: 'Hồ Xuân Hương center', lat: 11.9441, lng: 108.4455 },
  { name: 'Hồ Tuyền Lâm center', lat: 11.9022, lng: 108.4265 },
  { name: 'Hồ Than Thở center', lat: 11.9585, lng: 108.4778 },
  { name: 'Túi Mơ To', lat: 11.9462, lng: 108.4812 },
];

function latLngToGlobalPixel(lat, lng, zoom) {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const x = ((lng + 180) / 360) * scale;
  const latRad = (lat * Math.PI) / 180;
  const y =
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * scale;
  return { x, y };
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function decodePng(buf) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (!buf.subarray(0, 8).equals(sig)) {
    throw new Error('Invalid PNG signature');
  }

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const idatChunks = [];

  while (offset < buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    const data = buf.subarray(offset + 8, offset + 8 + length);
    offset += 12 + length;

    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data.readUInt8(8);
      colorType = data.readUInt8(9);
      interlace = data.readUInt8(12);
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      break;
    }
  }

  if (bitDepth !== 8 || interlace !== 0) {
    throw new Error(`Unsupported PNG format: bitDepth=${bitDepth}, interlace=${interlace}`);
  }

  let channels = 0;
  if (colorType === 2) channels = 3; // RGB
  else if (colorType === 6) channels = 4; // RGBA
  else if (colorType === 0) channels = 1; // Grayscale
  else if (colorType === 4) channels = 2; // GA
  else throw new Error(`Unsupported PNG colorType=${colorType}`);

  const inflated = zlib.inflateSync(Buffer.concat(idatChunks));
  const stride = width * channels;
  const pixels = new Uint8Array(width * height * channels);

  for (let row = 0; row < height; row++) {
    const rowStart = row * (stride + 1);
    const filterType = inflated[rowStart];
    const dstOffset = row * stride;
    const prevOffset = (row - 1) * stride;

    for (let i = 0; i < stride; i++) {
      const raw = inflated[rowStart + 1 + i];
      const a = i >= channels ? pixels[dstOffset + i - channels] : 0;
      const b = row > 0 ? pixels[prevOffset + i] : 0;
      const c = row > 0 && i >= channels ? pixels[prevOffset + i - channels] : 0;
      let val = raw;
      if (filterType === 1) val = (raw + a) & 0xff;
      else if (filterType === 2) val = (raw + b) & 0xff;
      else if (filterType === 3) val = (raw + Math.floor((a + b) / 2)) & 0xff;
      else if (filterType === 4) val = (raw + paethPredictor(a, b, c)) & 0xff;
      else if (filterType !== 0) throw new Error(`Unknown PNG filter type ${filterType}`);
      pixels[dstOffset + i] = val;
    }
  }

  return { width, height, channels, pixels };
}

function terrariumToMeters(r, g, b) {
  return r * 256 + g + b / 256 - 32768;
}

async function fetchTile(z, x, y) {
  const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
  console.log(`Fetching ${url} ...`);
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch ${url}: HTTP ${res.status}`);
  }
  const arrBuf = await res.arrayBuffer();
  return decodePng(Buffer.from(arrBuf));
}

async function main() {
  const nw = latLngToGlobalPixel(MAX_LAT, MIN_LNG, ZOOM);
  const se = latLngToGlobalPixel(MIN_LAT, MAX_LNG, ZOOM);

  const minTileX = Math.floor(nw.x / TILE_SIZE);
  const maxTileX = Math.floor(se.x / TILE_SIZE);
  const minTileY = Math.floor(nw.y / TILE_SIZE);
  const maxTileY = Math.floor(se.y / TILE_SIZE);

  console.log(`Tile range z=${ZOOM}: x=[${minTileX}..${maxTileX}], y=[${minTileY}..${maxTileY}]`);

  const tileMap = new Map();
  for (let ty = minTileY; ty <= maxTileY; ty++) {
    for (let tx = minTileX; tx <= maxTileX; tx++) {
      const tile = await fetchTile(ZOOM, tx, ty);
      tileMap.set(`${tx}_${ty}`, tile);
    }
  }

  const mosaicW = (maxTileX - minTileX + 1) * TILE_SIZE;
  const mosaicH = (maxTileY - minTileY + 1) * TILE_SIZE;
  const mosaicElev = new Float32Array(mosaicW * mosaicH);

  for (let ty = minTileY; ty <= maxTileY; ty++) {
    for (let tx = minTileX; tx <= maxTileX; tx++) {
      const tile = tileMap.get(`${tx}_${ty}`);
      const baseX = (tx - minTileX) * TILE_SIZE;
      const baseY = (ty - minTileY) * TILE_SIZE;
      for (let py = 0; py < TILE_SIZE; py++) {
        for (let px = 0; px < TILE_SIZE; px++) {
          const sIdx = (py * tile.width + px) * tile.channels;
          const r = tile.pixels[sIdx];
          const g = tile.pixels[sIdx + 1];
          const b = tile.pixels[sIdx + 2];
          mosaicElev[(baseY + py) * mosaicW + (baseX + px)] = terrariumToMeters(r, g, b);
        }
      }
    }
  }

  const sampleMosaicBilinear = (gx, gy) => {
    const lx = Math.max(0, Math.min(mosaicW - 1.001, gx - minTileX * TILE_SIZE));
    const ly = Math.max(0, Math.min(mosaicH - 1.001, gy - minTileY * TILE_SIZE));
    const x0 = Math.floor(lx);
    const y0 = Math.floor(ly);
    const fx = lx - x0;
    const fy = ly - y0;
    const v00 = mosaicElev[y0 * mosaicW + x0];
    const v10 = mosaicElev[y0 * mosaicW + x0 + 1];
    const v01 = mosaicElev[(y0 + 1) * mosaicW + x0];
    const v11 = mosaicElev[(y0 + 1) * mosaicW + x0 + 1];
    const v0 = v00 + (v10 - v00) * fx;
    const v1 = v01 + (v11 - v01) * fx;
    return v0 + (v1 - v0) * fy;
  };

  // Resample to 200x200 (row 0 = north MAX_LAT, col 0 = west MIN_LNG)
  const rawGrid = new Float32Array(GRID_W * GRID_H);
  for (let row = 0; row < GRID_H; row++) {
    const v = row / (GRID_H - 1);
    const lat = MAX_LAT - v * (MAX_LAT - MIN_LAT);
    for (let col = 0; col < GRID_W; col++) {
      const u = col / (GRID_W - 1);
      const lng = MIN_LNG + u * (MAX_LNG - MIN_LNG);
      const g = latLngToGlobalPixel(lat, lng, ZOOM);
      rawGrid[row * GRID_W + col] = sampleMosaicBilinear(g.x, g.y);
    }
  }

  // Light 3x3 Gaussian smoothing pass ([1,2,1; 2,4,2; 1,2,1] / 16)
  const smoothGrid = new Float32Array(GRID_W * GRID_H);
  const kernel = [1, 2, 1, 2, 4, 2, 1, 2, 1];
  for (let row = 0; row < GRID_H; row++) {
    for (let col = 0; col < GRID_W; col++) {
      let sum = 0;
      let wSum = 0;
      let k = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const rr = Math.max(0, Math.min(GRID_H - 1, row + dy));
        for (let dx = -1; dx <= 1; dx++) {
          const cc = Math.max(0, Math.min(GRID_W - 1, col + dx));
          const w = kernel[k++];
          sum += rawGrid[rr * GRID_W + cc] * w;
          wSum += w;
        }
      }
      smoothGrid[row * GRID_W + col] = sum / wSum;
    }
  }

  let minElevM = Infinity;
  let maxElevM = -Infinity;
  for (let i = 0; i < smoothGrid.length; i++) {
    if (smoothGrid[i] < minElevM) minElevM = smoothGrid[i];
    if (smoothGrid[i] > maxElevM) maxElevM = smoothGrid[i];
  }

  minElevM = Math.floor(minElevM);
  maxElevM = Math.ceil(maxElevM);
  const span = Math.max(1, maxElevM - minElevM);

  const quantized = new Uint16Array(GRID_W * GRID_H);
  for (let i = 0; i < smoothGrid.length; i++) {
    const q = Math.round(((smoothGrid[i] - minElevM) / span) * 65535);
    quantized[i] = Math.max(0, Math.min(65535, q));
  }

  // Little-endian bytes -> Base64
  const byteBuf = Buffer.allocUnsafe(quantized.length * 2);
  for (let i = 0; i < quantized.length; i++) {
    byteBuf.writeUInt16LE(quantized[i], i * 2);
  }
  const dataBase64 = byteBuf.toString('base64');

  const sampleOut = (lat, lng) => {
    const u = Math.max(0, Math.min(1, (lng - MIN_LNG) / (MAX_LNG - MIN_LNG)));
    const v = Math.max(0, Math.min(1, (MAX_LAT - lat) / (MAX_LAT - MIN_LAT)));
    const fx = u * (GRID_W - 1);
    const fy = v * (GRID_H - 1);
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const x1 = Math.min(GRID_W - 1, x0 + 1);
    const y1 = Math.min(GRID_H - 1, y0 + 1);
    const tx = fx - x0;
    const ty = fy - y0;
    const e = (r, c) => minElevM + (quantized[r * GRID_W + c] / 65535) * span;
    const top = e(y0, x0) + (e(y0, x1) - e(y0, x0)) * tx;
    const bot = e(y1, x0) + (e(y1, x1) - e(y1, x0)) * tx;
    return top + (bot - top) * ty;
  };

  console.log(`\nDEM baked: ${GRID_W}x${GRID_H}, minElevM=${minElevM}m, maxElevM=${maxElevM}m, span=${span}m`);
  console.log(`Base64 length: ${dataBase64.length} bytes (raw: ${byteBuf.length} bytes, gzip: ${zlib.gzipSync(byteBuf).length} bytes)`);
  console.log('\nLandmark elevations:');
  for (const lm of LANDMARKS_CHECK) {
    console.log(`  ${lm.name}: ${sampleOut(lm.lat, lm.lng).toFixed(1)} m`);
  }
  console.log('\nLake shoreline elevations vs configured waterLevelM:');
  for (const lake of LAKES_CHECK) {
    const elevs = lake.points.map(([lat, lng]) => sampleOut(lat, lng));
    const avg = elevs.reduce((a, b) => a + b, 0) / elevs.length;
    const min = Math.min(...elevs);
    const max = Math.max(...elevs);
    console.log(
      `  ${lake.name}: configured=${lake.configuredLevelM}m | DEM shore avg=${avg.toFixed(1)}m (min=${min.toFixed(1)}m, max=${max.toFixed(1)}m, diff=${(avg - lake.configuredLevelM).toFixed(1)}m)`
    );
  }

  const tsContent = `// Auto-generated by scripts/fetch-dalat-dem.mjs from AWS Terrarium SRTM tiles (zoom ${ZOOM}).
// Grid: ${GRID_W}x${GRID_H} Uint16LE quantized, row 0 = north (maxLat), col 0 = west (minLng).

export interface DalatDemMetadata {
  width: number;
  height: number;
  minElevM: number;
  maxElevM: number;
  centerLat: number;
  centerLng: number;
  latHalfSpan: number;
  lngHalfSpan: number;
  dataBase64: string;
}

export const DALAT_DEM: DalatDemMetadata = {
  width: ${GRID_W},
  height: ${GRID_H},
  minElevM: ${minElevM},
  maxElevM: ${maxElevM},
  centerLat: ${CENTER_LAT},
  centerLng: ${CENTER_LNG},
  latHalfSpan: ${LAT_HALF_SPAN},
  lngHalfSpan: ${LNG_HALF_SPAN},
  dataBase64: '${dataBase64}',
};

let cachedHeights: Float32Array | null = null;

function decodeBase64ToBytes(b64: string): Uint8Array {
  if (typeof atob === 'function') {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  }
  const nodeBuffer = (globalThis as { Buffer?: { from(input: string, enc: string): Uint8Array } }).Buffer;
  if (!nodeBuffer) {
    throw new Error('No Base64 decoder available in this environment');
  }
  const buf = nodeBuffer.from(b64, 'base64');
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

function getDemFloatGrid(): Float32Array {
  if (cachedHeights) return cachedHeights;
  const bytes = decodeBase64ToBytes(DALAT_DEM.dataBase64);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = DALAT_DEM.width * DALAT_DEM.height;
  const out = new Float32Array(count);
  const span = DALAT_DEM.maxElevM - DALAT_DEM.minElevM;
  for (let i = 0; i < count; i++) {
    const q = view.getUint16(i * 2, true);
    out[i] = DALAT_DEM.minElevM + (q / 65535) * span;
  }
  cachedHeights = out;
  return out;
}

/**
 * Synchronously samples real Đà Lạt DEM elevation in meters with clamped bilinear interpolation.
 */
export function sampleDemMeters(lat: number, lng: number): number {
  const grid = getDemFloatGrid();
  const { width, height, centerLat, centerLng, latHalfSpan, lngHalfSpan } = DALAT_DEM;
  const minLng = centerLng - lngHalfSpan;
  const maxLat = centerLat + latHalfSpan;
  const u = Math.max(0, Math.min(1, (lng - minLng) / (lngHalfSpan * 2)));
  const v = Math.max(0, Math.min(1, (maxLat - lat) / (latHalfSpan * 2)));

  const fx = u * (width - 1);
  const fy = v * (height - 1);
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = Math.min(width - 1, x0 + 1);
  const y1 = Math.min(height - 1, y0 + 1);
  const tx = fx - x0;
  const ty = fy - y0;

  const h00 = grid[y0 * width + x0];
  const h10 = grid[y0 * width + x1];
  const h01 = grid[y1 * width + x0];
  const h11 = grid[y1 * width + x1];

  const top = h00 + (h10 - h00) * tx;
  const bottom = h01 + (h11 - h01) * tx;
  return top + (bottom - top) * ty;
}
`;

  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, tsContent, 'utf8');
  console.log(`\nWrote ${OUTPUT_PATH}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
