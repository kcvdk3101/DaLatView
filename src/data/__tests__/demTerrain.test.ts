import { describe, expect, it } from 'vitest';
import { DALAT_DEM, sampleDemMeters } from '../dalatDemData';
import {
  CENTER_LAT,
  CENTER_LNG,
  DALAT_LAKES,
  LAT_HALF_SPAN,
  LNG_HALF_SPAN,
  MAX_ELEV_M,
  MIN_ELEV_M,
  sampleElevationMeters,
} from '../dalatGeodata';

describe('Real Đà Lạt DEM heightmap', () => {
  it('exposes valid 200x200 metadata synced with geodata elevation bounds', () => {
    expect(DALAT_DEM.width).toBe(200);
    expect(DALAT_DEM.height).toBe(200);
    expect(DALAT_DEM.minElevM).toBeGreaterThan(1000);
    expect(DALAT_DEM.maxElevM).toBeLessThan(1800);
    expect(DALAT_DEM.maxElevM).toBeGreaterThan(DALAT_DEM.minElevM + 200);
    expect(MIN_ELEV_M).toBe(Math.floor(DALAT_DEM.minElevM));
    expect(MAX_ELEV_M).toBe(Math.ceil(DALAT_DEM.maxElevM));
    expect(DALAT_DEM.dataBase64.length).toBeGreaterThan(80_000);
  });

  it('samples synchronously with clamped bilinear smoothness', () => {
    const center = sampleDemMeters(CENTER_LAT, CENTER_LNG);
    const fineStep = sampleDemMeters(CENTER_LAT + 0.0001, CENTER_LNG + 0.0001);
    const neighbor = sampleDemMeters(CENTER_LAT + 0.0004, CENTER_LNG + 0.0004);
    expect(center).toBeGreaterThanOrEqual(MIN_ELEV_M);
    expect(center).toBeLessThanOrEqual(MAX_ELEV_M);
    expect(Math.abs(fineStep - center)).toBeLessThan(8);
    expect(Math.abs(neighbor - center)).toBeLessThan(30);

    // Out-of-bounds clamps safely without NaN
    const clamped = sampleDemMeters(CENTER_LAT + LAT_HALF_SPAN * 2, CENTER_LNG - LNG_HALF_SPAN * 2);
    expect(Number.isFinite(clamped)).toBe(true);
    expect(clamped).toBeGreaterThanOrEqual(MIN_ELEV_M);
    expect(clamped).toBeLessThanOrEqual(MAX_ELEV_M);
  });

  it('carves lake basins smoothly below configured water levels', () => {
    const xh = DALAT_LAKES.find((l) => l.id === 'lake-xuan-huong')!;
    const tl = DALAT_LAKES.find((l) => l.id === 'lake-tuyen-lam')!;
    const tt = DALAT_LAKES.find((l) => l.id === 'lake-than-tho')!;

    expect(sampleElevationMeters(11.9445, 108.445)).toBeLessThan(xh.waterLevelM);
    expect(sampleElevationMeters(11.9022, 108.4265)).toBeLessThan(tl.waterLevelM);
    expect(sampleElevationMeters(11.9585, 108.4778)).toBeLessThan(tt.waterLevelM);
  });

  it('preserves real Đà Lạt highland topography (eastern ridge & Dinh III > Xuân Hương > Tuyền Lâm > Prenn valley)', () => {
    const tuiMoTo = sampleDemMeters(11.9462, 108.4812);
    const dinh3 = sampleDemMeters(11.9301, 108.4295);
    const xuanHuong = sampleDemMeters(11.9441, 108.4455);
    const tuyenLam = sampleDemMeters(11.9022, 108.4265);
    const prennValley = sampleDemMeters(11.8995, 108.4677);

    expect(tuiMoTo).toBeGreaterThan(xuanHuong);
    expect(dinh3).toBeGreaterThan(xuanHuong);
    expect(xuanHuong).toBeGreaterThan(tuyenLam);
    expect(tuyenLam).toBeGreaterThan(prennValley);
  });
});
