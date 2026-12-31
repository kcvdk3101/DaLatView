import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CENTER_LAT,
  CENTER_LNG,
  DALAT_LANDMARKS,
  HOME_HOTEL_ID,
  LANDMARK_MAP,
  PRESET_ROADMAPS,
  buildGoogleMapsUrl,
  buildMultiStopGoogleMapsUrl,
  getLakeAtLatLng,
  latLngToWorld,
  worldToLatLng,
} from '../../data/dalatGeodata';
import {
  LiveRoutingService,
  ORS_DIRECTIONS_GEOJSON_URL,
  parseOrsGeoJsonResponse,
  parseOrsMultiLegGeoJsonResponse,
  sanitizeLiveStreetPath,
} from '../liveRoutingService';
import {
  buildRoadmapSummary,
  decodeRoadmapHash,
  encodeRoadmapHash,
  ensureHotelOrigin,
  formatFull3N2DMarkdown,
  generateRouteWaypointsWorld,
  optimizeRoadmapOrder,
} from '../roadmapLogic';

const EXACT_USER_IDS = [
  'tuong-hoa-dong-da',
  'dinh-1',
  'dinh-3',
  'ho-xuan-huong',
  'ho-tuyen-lam',
  'thap-truyen-hinh',
  'a-little-da-lat',
  'banh-can-41-yet-kieu',
  'banh-mi-xiu-mai-ri-79',
  'banh-uot-long-ga-ha-phuong',
  'sua-kem-brazil',
  'tui-mo-to',
  'cheo-veooo',
  'in-the-forest',
  'dong-cafe',
];

describe('User-curated 15 Đà Lạt places + Greenview Hotel (Đồi Hòn Bồ removed)', () => {
  it('removes Đồi Hòn Bồ completely and keeps exact 16 items on dry land', () => {
    expect(LANDMARK_MAP['doi-hon-bo']).toBeUndefined();
    expect(DALAT_LANDMARKS.length).toBe(16);
    expect(DALAT_LANDMARKS.filter((l) => l.category === 'hotel').length).toBe(1);
    expect(DALAT_LANDMARKS.filter((l) => l.category === 'visit').length).toBe(7);
    expect(DALAT_LANDMARKS.filter((l) => l.category === 'eat').length).toBe(4);
    expect(DALAT_LANDMARKS.filter((l) => l.category === 'drink').length).toBe(4);

    for (const lm of DALAT_LANDMARKS) {
      expect(getLakeAtLatLng(lm.lat, lm.lng)).toBeNull();
    }
    const ids = new Set(DALAT_LANDMARKS.map((l) => l.id));
    expect(ids.has(HOME_HOTEL_ID)).toBe(true);
    for (const id of EXACT_USER_IDS) {
      expect(ids.has(id)).toBe(true);
    }

    for (const preset of PRESET_ROADMAPS) {
      expect(preset.stopIds.includes('doi-hon-bo')).toBe(false);
    }
  });

  it('projects every landmark cleanly inside the enlarged 216×216 terrain board bounds', () => {
    const c = latLngToWorld(CENTER_LAT, CENTER_LNG);
    expect(c.x).toBeCloseTo(0, 5);
    expect(c.z).toBeCloseTo(0, 5);

    for (const lm of DALAT_LANDMARKS) {
      const w = latLngToWorld(lm.lat, lm.lng);
      expect(Math.abs(w.x)).toBeLessThan(106);
      expect(Math.abs(w.z)).toBeLessThan(106);
      const back = worldToLatLng(w.x, w.z);
      expect(back.lat).toBeCloseTo(lm.lat, 5);
      expect(back.lng).toBeCloseTo(lm.lng, 5);
      expect(buildGoogleMapsUrl(lm)).toContain('https://www.google.com/maps/');
    }
  });

  it('never routes across any Đà Lạt lake water polygon for all 240 landmark pairs', () => {
    let checkedPairs = 0;
    for (const a of DALAT_LANDMARKS) {
      for (const b of DALAT_LANDMARKS) {
        if (a.id === b.id) continue;
        checkedPairs++;
        const pts = generateRouteWaypointsWorld(a, b);
        expect(pts.length).toBeGreaterThanOrEqual(2);
        for (const p of pts) {
          const { lat, lng } = worldToLatLng(p.x, p.z);
          const lake = getLakeAtLatLng(lat, lng);
          expect(lake, `Route ${a.id} -> ${b.id} crossed ${lake?.name} at (${lat}, ${lng})`).toBeNull();
        }
      }
    }
    expect(checkedPairs).toBe(16 * 15);
  });
});

describe('3N2Đ TSP-optimized motorbike roadmaps anchored at 56 Khe Sanh', () => {
  it('always locks Greenview Hotel as index 0 origin', () => {
    expect(ensureHotelOrigin(['dinh-1', 'tui-mo-to'])[0]).toBe(HOME_HOTEL_ID);
    const opt = optimizeRoadmapOrder([
      LANDMARK_MAP['dinh-1'],
      LANDMARK_MAP['ho-tuyen-lam'],
      LANDMARK_MAP['banh-mi-xiu-mai-ri-79'],
    ]);
    expect(opt[0].id).toBe(HOME_HOTEL_ID);
  });

  it('keeps only 3N2Đ presets (no Hướng presets), covers all 15 user places, and exports clean markdown', () => {
    expect(PRESET_ROADMAPS.length).toBe(3);
    expect(PRESET_ROADMAPS.every((p) => p.group === '3n2d')).toBe(true);

    const coveredAcross3N2D = new Set<string>();
    for (const d of PRESET_ROADMAPS) d.stopIds.forEach((id) => coveredAcross3N2D.add(id));
    for (const id of EXACT_USER_IDS) expect(coveredAcross3N2D.has(id)).toBe(true);

    for (const preset of PRESET_ROADMAPS) {
      expect(preset.mode).toBe('motorbike');
      expect(preset.stopIds[0]).toBe(HOME_HOTEL_ID);
      const stops = preset.stopIds.map((id) => LANDMARK_MAP[id]);
      const sum = buildRoadmapSummary(stops, preset.startMinutes, preset.mode, preset.stopNotes);
      const periods = new Set(sum.schedule.map((s) => s.period));
      expect(periods.has('origin')).toBe(true);
      expect(periods.has('morning')).toBe(true);
      expect(periods.has('noon')).toBe(true);
      expect(periods.has('afternoon')).toBe(true);
      expect(periods.has('evening')).toBe(true);
      expect(sum.returnToHotelLeg).not.toBeNull();
      expect(buildMultiStopGoogleMapsUrl(stops, 'motorbike')).toContain('travelmode=two-wheeler');

      // Preset stop order matches global street-graph optimum within 0.5 km
      const optimal = optimizeRoadmapOrder(stops, true);
      const optSum = buildRoadmapSummary(optimal, preset.startMinutes, preset.mode, preset.stopNotes);
      expect(Math.abs(sum.totalDistanceKm - optSum.totalDistanceKm)).toBeLessThanOrEqual(0.5);
    }

    const hash = encodeRoadmapHash(['dinh-1', 'tui-mo-to'], 'motorbike', 450, '3n2d-day1');
    const decoded = decodeRoadmapHash(hash);
    expect(decoded).not.toBeNull();
    expect(decoded!.stopIds[0]).toBe(HOME_HOTEL_ID);

    const md = formatFull3N2DMarkdown();
    expect(md).toContain('Greenview Hotel — 56 Khe Sanh');
    expect(md).not.toContain('Hòn Bồ');
    expect(md).not.toContain('Phụ Lục: Lộ Trình Theo 4 Hướng');
    expect(md).toContain('Sữa Kem Brazil');
    expect(md).toContain('Cheo Veooo');
  });

  it('dramatically shortens Day 1 zigzagging route via exact Held-Karp TSP (> 35% reduction)', () => {
    const oldDay1 = [
      HOME_HOTEL_ID,
      'ho-xuan-huong',
      'banh-mi-xiu-mai-ri-79',
      'dinh-1',
      'banh-uot-long-ga-ha-phuong',
      'tui-mo-to',
      'cheo-veooo',
      'sua-kem-brazil',
    ].map((id) => LANDMARK_MAP[id]);
    const before = buildRoadmapSummary(oldDay1, 450, 'motorbike');
    const opt = optimizeRoadmapOrder(oldDay1, true);
    const after = buildRoadmapSummary(opt, 450, 'motorbike');

    expect(opt[0].id).toBe(HOME_HOTEL_ID);
    expect(opt.length).toBe(oldDay1.length);
    expect(after.totalDistanceKm).toBeLessThan(before.totalDistanceKm * 0.65);
  });

  it('optimizes full 16-stop custom route (n = 15 > 12) via Multi-Start NN + 2-Opt + Or-Opt', () => {
    const zigzagIds = [
      HOME_HOTEL_ID,
      'ho-tuyen-lam',
      'banh-mi-xiu-mai-ri-79',
      'cheo-veooo',
      'banh-can-41-yet-kieu',
      'tui-mo-to',
      'thap-truyen-hinh',
      'a-little-da-lat',
      'dinh-1',
      'dinh-3',
      'banh-uot-long-ga-ha-phuong',
      'tuong-hoa-dong-da',
      'ho-xuan-huong',
      'sua-kem-brazil',
      'in-the-forest',
      'dong-cafe',
    ];
    const zigzagStops = zigzagIds.map((id) => LANDMARK_MAP[id]);
    const before = buildRoadmapSummary(zigzagStops, 450, 'motorbike');
    const opt = optimizeRoadmapOrder(zigzagStops, true);
    const after = buildRoadmapSummary(opt, 450, 'motorbike');

    expect(opt[0].id).toBe(HOME_HOTEL_ID);
    expect(opt.length).toBe(16);
    expect(new Set(opt.map((s) => s.id)).size).toBe(16);
    expect(after.totalDistanceKm).toBeLessThan(before.totalDistanceKm * 0.6);
  });
});

describe('OpenRouteService (ORS) live routing integration', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('parses ORS GeoJSON swapping [lng, lat] to [lat, lng] with distance & duration', () => {
    const sample = {
      type: 'FeatureCollection',
      features: [
        {
          geometry: {
            type: 'LineString',
            coordinates: [
              [108.4622, 11.9356],
              [108.4602, 11.9364],
              [108.4555, 11.9377],
            ],
          },
          properties: {
            summary: { distance: 1240, duration: 240 },
          },
        },
      ],
    };
    const parsed = parseOrsGeoJsonResponse(sample);
    expect(parsed).not.toBeNull();
    expect(parsed!.source).toBe('ors');
    expect(parsed!.distanceKm).toBe(1.24);
    expect(parsed!.durationMin).toBe(4);
    expect(parsed!.path[0]).toEqual([11.9356, 108.4622]);
    expect(parsed!.path[2]).toEqual([11.9377, 108.4555]);
  });

  it('fetches ORS via api.heigit.org POST and falls back to OSRM on ORS 429 error', async () => {
    const svc = new LiveRoutingService();
    vi.spyOn(svc, 'getApiKey').mockReturnValue('test-ors-key');

    const mockFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url === ORS_DIRECTIONS_GEOJSON_URL) {
        expect(init?.method).toBe('POST');
        return new Response(
          JSON.stringify({
            features: [
              {
                geometry: {
                  coordinates: [
                    [108.4622, 11.9356],
                    [108.4602, 11.9364],
                  ],
                },
                properties: {
                  way_points: [0, 1],
                  segments: [{ distance: 350, duration: 60, steps: [{ way_points: [0, 1] }] }],
                },
              },
            ],
          }),
          {
            status: 200,
            headers: {
              'Content-Type': 'application/json',
              'x-ratelimit-limit': '2000',
              'x-ratelimit-remaining': '1993',
            },
          }
        );
      }
      return new Response('', { status: 404 });
    });
    vi.stubGlobal('fetch', mockFetch);

    let updated = 0;
    await svc.prefetchStops(
      [LANDMARK_MAP['greenview-hotel'], LANDMARK_MAP['in-the-forest']],
      'motorbike',
      () => {
        updated++;
      }
    );
    expect(updated).toBe(1);
    expect(svc.getStatus().activeSource).toBe('ors');
    expect(mockFetch.mock.calls[0][0]).toBe(ORS_DIRECTIONS_GEOJSON_URL);
    expect(svc.getStatus().orsDailyLimit).toBe(2000);

    // Verify localStorage syncs real server quota headers when localStorage is available
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
    const svcWithStorage = new LiveRoutingService();
    vi.spyOn(svcWithStorage, 'getApiKey').mockReturnValue('test-ors-key');
    await svcWithStorage.prefetchStops(
      [LANDMARK_MAP['greenview-hotel'], LANDMARK_MAP['in-the-forest']],
      'motorbike',
      () => {}
    );
    expect(svcWithStorage.getStatus().orsCallsToday).toBe(7);

    // Now simulate ORS 429 quota hit -> automatic OSRM fallback
    svc.clearCache();
    const fallbackFetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url === ORS_DIRECTIONS_GEOJSON_URL) {
        return new Response('', { status: 429 });
      }
      return new Response(
        JSON.stringify({
          routes: [
            {
              distance: 360,
              duration: 65,
              geometry: {
                coordinates: [
                  [108.4622, 11.9356],
                  [108.4602, 11.9364],
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });
    vi.stubGlobal('fetch', fallbackFetch);

    await svc.prefetchStops(
      [LANDMARK_MAP['greenview-hotel'], LANDMARK_MAP['in-the-forest']],
      'motorbike',
      () => {}
    );
    expect(svc.getStatus().activeSource).toBe('osrm');
    expect(svc.getStatus().lastError).toContain('429');
  });

  it('reuses mode-independent cache across motorbike and car with 0 extra ORS calls', async () => {
    const svc = new LiveRoutingService();
    vi.spyOn(svc, 'getApiKey').mockReturnValue('test-ors-key');

    const mockFetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          features: [
            {
              geometry: {
                coordinates: [
                  [108.4622, 11.9356],
                  [108.4602, 11.9364],
                ],
              },
              properties: {
                way_points: [0, 1],
                segments: [{ distance: 350, duration: 60, steps: [{ way_points: [0, 1] }] }],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });
    vi.stubGlobal('fetch', mockFetch);

    const stops = [LANDMARK_MAP['greenview-hotel'], LANDMARK_MAP['in-the-forest']];
    await svc.prefetchStops(stops, 'motorbike', () => {});
    await svc.prefetchStops(stops, 'car', () => {});
    expect(mockFetch).toHaveBeenCalledTimes(1);

    const carSummary = buildRoadmapSummary(stops, 450, 'car', undefined, svc.getCachedMap());
    expect(carSummary.legs[0].distanceKm).toBe(0.35);
    expect(svc.getCachedLeg('greenview-hotel', 'in-the-forest', 'car')?.source).toBe('ors');
  });

  it('batches a 4-stop chain into 1 single POST /v2/directions/driving-car/geojson call', async () => {
    const svc = new LiveRoutingService();
    vi.spyOn(svc, 'getApiKey').mockReturnValue('test-ors-key');

    const chain = [
      LANDMARK_MAP['greenview-hotel'],
      LANDMARK_MAP['in-the-forest'],
      LANDMARK_MAP['ho-xuan-huong'],
      LANDMARK_MAP['dinh-1'],
    ];

    const multiGeoJson = {
      type: 'FeatureCollection',
      features: [
        {
          geometry: {
            type: 'LineString',
            coordinates: [
              [108.4622, 11.9356], // 0: greenview
              [108.4612, 11.936], // 1
              [108.4602, 11.9364], // 2: in-the-forest
              [108.4555, 11.9377], // 3
              [108.4455, 11.9403], // 4: ho-xuan-huong
              [108.462, 11.936], // 5
              [108.4775, 11.9318], // 6: dinh-1
            ],
          },
          properties: {
            way_points: [0, 2, 4, 6],
            segments: [
              { distance: 350, duration: 60, steps: [{ way_points: [0, 2] }] },
              { distance: 1850, duration: 240, steps: [{ way_points: [2, 4] }] },
              { distance: 3900, duration: 480, steps: [{ way_points: [4, 6] }] },
            ],
          },
        },
      ],
    };

    const parsedLegs = parseOrsMultiLegGeoJsonResponse(multiGeoJson, chain);
    expect(parsedLegs.length).toBe(3);

    const mockFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      expect(String(input)).toBe(ORS_DIRECTIONS_GEOJSON_URL);
      expect(init?.method).toBe('POST');
      return new Response(JSON.stringify(multiGeoJson), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', mockFetch);

    let updated = 0;
    await svc.prefetchStops(chain, 'motorbike', () => {
      updated++;
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(updated).toBe(1);
    expect(svc.getStatus().orsCachedCount).toBe(3);
    expect(svc.getCachedLeg('greenview-hotel', 'in-the-forest')?.distanceKm).toBe(0.35);
    expect(svc.getCachedLeg('in-the-forest', 'ho-xuan-huong')?.distanceKm).toBe(1.85);
    expect(svc.getCachedLeg('ho-xuan-huong', 'dinh-1')?.distanceKm).toBe(3.9);
  });

  it('clamps shoreline ORS points onto dry land instead of discarding and re-fetching', async () => {
    // 11.9430, 108.4455 sits inside the simplified Hồ Xuân Hương polygon
    const clamped = sanitizeLiveStreetPath([
      [11.9403, 108.4455],
      [11.943, 108.4455],
      [11.9496, 108.4465],
    ]);
    expect(clamped).not.toBeNull();
    for (const [lat, lng] of clamped!) {
      expect(getLakeAtLatLng(lat, lng)).toBeNull();
    }

    const svc = new LiveRoutingService();
    vi.spyOn(svc, 'getApiKey').mockReturnValue('test-ors-key');
    const mockFetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          features: [
            {
              geometry: {
                coordinates: [
                  [108.4455, 11.9403],
                  [108.4455, 11.943],
                  [108.4465, 11.9496],
                ],
              },
              properties: { summary: { distance: 1200, duration: 180 } },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });
    vi.stubGlobal('fetch', mockFetch);

    const stops = [LANDMARK_MAP['ho-xuan-huong'], LANDMARK_MAP['banh-mi-xiu-mai-ri-79']];
    await svc.prefetchStops(stops, 'motorbike', () => {});
    await svc.prefetchStops(stops, 'motorbike', () => {});
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(svc.getStatus().orsCachedCount).toBe(1);
    for (const [lat, lng] of svc.getCachedLeg('ho-xuan-huong', 'banh-mi-xiu-mai-ri-79')!.path) {
      expect(getLakeAtLatLng(lat, lng)).toBeNull();
    }
  });

  it('respects economyPauseOrs lock, 401 circuit breaker, and CORS/network breaker without inflating count', async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });

    const svc = new LiveRoutingService();
    vi.spyOn(svc, 'getApiKey').mockReturnValue('bad-key-1234');

    const mockFetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url === ORS_DIRECTIONS_GEOJSON_URL) {
        return new Response('', { status: 401 });
      }
      return new Response('', { status: 503 });
    });
    vi.stubGlobal('fetch', mockFetch);

    // 401 on first pair trips circuit breaker -> second pair does NOT call ORS again
    await svc.prefetchStops([LANDMARK_MAP['greenview-hotel'], LANDMARK_MAP['dinh-1']], 'motorbike', () => {});
    await svc.prefetchStops([LANDMARK_MAP['dinh-1'], LANDMARK_MAP['tui-mo-to']], 'motorbike', () => {});
    const orsCallsAfter401 = mockFetch.mock.calls.filter(([u]) =>
      String(u) === ORS_DIRECTIONS_GEOJSON_URL
    ).length;
    expect(orsCallsAfter401).toBe(1);
    expect(svc.getStatus().lastError).toContain('401');

    // Reset and simulate CORS/network TypeError -> 0 count increment & trips sessionNetworkBlocked
    svc.resetFailuresForRetry();
    const callsBeforeCors = svc.getStatus().orsCallsToday;
    const corsFetch = vi.fn(async (input: string | URL | Request) => {
      if (String(input) === ORS_DIRECTIONS_GEOJSON_URL) {
        throw new TypeError('Failed to fetch');
      }
      return new Response('', { status: 503 });
    });
    vi.stubGlobal('fetch', corsFetch);

    let notifiedError = 0;
    await svc.prefetchStops([LANDMARK_MAP['greenview-hotel'], LANDMARK_MAP['tui-mo-to']], 'motorbike', () => {
      notifiedError++;
    });
    await svc.prefetchStops([LANDMARK_MAP['greenview-hotel'], LANDMARK_MAP['dinh-3']], 'motorbike', () => {});
    const orsCorsCalls = corsFetch.mock.calls.filter(([u]) =>
      String(u) === ORS_DIRECTIONS_GEOJSON_URL
    ).length;
    expect(orsCorsCalls).toBe(1);
    expect(svc.getStatus().orsCallsToday).toBe(callsBeforeCors);
    expect(notifiedError).toBe(1);

    // Now reset circuit breaker but turn on economyPauseOrs -> 0 ORS calls
    svc.resetFailuresForRetry();
    svc.setEconomyPause(true);
    mockFetch.mockClear();
    vi.stubGlobal('fetch', mockFetch);
    await svc.prefetchStops([LANDMARK_MAP['greenview-hotel'], LANDMARK_MAP['cheo-veooo']], 'motorbike', () => {});
    const orsCallsPaused = mockFetch.mock.calls.filter(([u]) =>
      String(u) === ORS_DIRECTIONS_GEOJSON_URL
    ).length;
    expect(orsCallsPaused).toBe(0);
    expect(svc.getStatus().economyPauseOrs).toBe(true);
  });
});
