import { Landmark, TransportMode } from '../types';
import { computePolylineDistanceKm, ensurePointOutsideLakes } from './dalatStreetGraph';

export type LiveRouteSource = 'ors' | 'osrm';
export type ActiveRoutingSource = 'local' | LiveRouteSource;

export interface CachedLiveRoute {
  path: Array<[number, number]>;
  distanceKm: number;
  durationMin?: number;
  source: LiveRouteSource;
}

export interface RoutingStatus {
  hasOrsKey: boolean;
  activeSource: ActiveRoutingSource;
  cachedLegCount: number;
  orsCachedCount: number;
  orsCallsToday: number;
  orsDailyLimit: number;
  economyPauseOrs: boolean;
  maskedKey: string | null;
  lastError: string | null;
}

interface DailyUsageRecord {
  date: string;
  count: number;
  limit?: number;
}

const STORAGE_KEY = 'dalat_ors_api_key';
const LEGACY_SESSION_CACHE_KEY = 'dalat_live_routes_v2';
const PERSISTENT_CACHE_KEY = 'dalat_ors_route_cache_v3';
const DAILY_USAGE_KEY = 'dalat_ors_daily_usage_v1';
const ECONOMY_PAUSE_KEY = 'dalat_ors_economy_pause';
export const ORS_DAILY_LIMIT = 2000;
export const ORS_DIRECTIONS_GEOJSON_URL =
  'https://api.heigit.org/openrouteservice/v2/directions/driving-car/geojson';
const MAX_CACHE_ENTRIES = 250;

// Lâm Đồng / Đà Lạt bounding sanity check to reject corrupt coordinates
const DALAT_LAT_MIN = 11.7;
const DALAT_LAT_MAX = 12.2;
const DALAT_LNG_MIN = 108.2;
const DALAT_LNG_MAX = 108.7;

function sanitizeApiKey(raw: string): string {
  return raw
    .trim()
    .replace(/^["']|["']$/g, '')
    .replace(/^Bearer\s+/i, '')
    .trim();
}

export function maskApiKey(key: string): string | null {
  const cleaned = sanitizeApiKey(key);
  if (!cleaned) return null;
  if (cleaned.length < 8) return '••••';
  return `${cleaned.slice(0, 4)}••••${cleaned.slice(-4)}`;
}

function getTodayKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function normalizeCacheKey(rawKey: string): string {
  return rawKey.replace(/:(motorbike|car)$/, '');
}

function approxDistKm(a: [number, number], b: [number, number]): number {
  const dLat = (b[0] - a[0]) * 111.32;
  const dLng = (b[1] - a[1]) * 111.32 * Math.cos(((a[0] + b[0]) * Math.PI) / 360);
  return Math.hypot(dLat, dLng);
}

/**
 * Validates coordinates lie in Lâm Đồng and clamps any vertex grazing a simplified
 * lake polygon onto dry shoreline land so valid ORS/OSRM responses are NEVER discarded
 * and re-fetched in a quota-wasting loop.
 */
export function sanitizeLiveStreetPath(
  rawPath: Array<[number, number]>
): Array<[number, number]> | null {
  if (!Array.isArray(rawPath) || rawPath.length < 2) return null;

  const valid: Array<[number, number]> = [];
  for (const pt of rawPath) {
    if (!Array.isArray(pt) || pt.length < 2) continue;
    const lat = Number(pt[0]);
    const lng = Number(pt[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    if (lat < DALAT_LAT_MIN || lat > DALAT_LAT_MAX || lng < DALAT_LNG_MIN || lng > DALAT_LNG_MAX) {
      return null;
    }
    valid.push([lat, lng]);
  }
  if (valid.length < 2) return null;

  const out: Array<[number, number]> = [];
  for (let i = 0; i < valid.length - 1; i++) {
    const a = valid[i];
    const b = valid[i + 1];
    const segKm = approxDistKm(a, b);
    const steps = segKm > 0.12 ? Math.min(24, Math.ceil(segKm / 0.1)) : 1;
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const lat = a[0] + (b[0] - a[0]) * t;
      const lng = a[1] + (b[1] - a[1]) * t;
      out.push(ensurePointOutsideLakes(lat, lng));
    }
  }
  const last = valid[valid.length - 1];
  out.push(ensurePointOutsideLakes(last[0], last[1]));
  return out.length >= 2 ? out : null;
}

/**
 * Parses an OpenRouteService v2 GeoJSON Directions response into a CachedLiveRoute.
 * ORS returns coordinates in [longitude, latitude] order — we swap them to [latitude, longitude].
 */
export function parseOrsGeoJsonResponse(data: unknown): CachedLiveRoute | null {
  if (!data || typeof data !== 'object') return null;
  const features = (data as { features?: unknown[] }).features;
  if (!Array.isArray(features) || features.length === 0) return null;

  const first = features[0] as {
    geometry?: { coordinates?: unknown[] };
    properties?: { summary?: { distance?: unknown; duration?: unknown } };
  };
  const coords = first?.geometry?.coordinates;
  if (!Array.isArray(coords) || coords.length < 2) return null;

  const path: Array<[number, number]> = [];
  for (const item of coords) {
    if (!Array.isArray(item) || item.length < 2) continue;
    const lng = Number(item[0]);
    const lat = Number(item[1]);
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      path.push([lat, lng]);
    }
  }
  if (path.length < 2) return null;

  const summary = first?.properties?.summary;
  const rawDist = typeof summary?.distance === 'number' ? summary.distance : NaN;
  const rawDur = typeof summary?.duration === 'number' ? summary.duration : NaN;

  const distanceKm =
    Number.isFinite(rawDist) && rawDist > 0
      ? Number((rawDist / 1000).toFixed(2))
      : computePolylineDistanceKm(path);
  const durationMin =
    Number.isFinite(rawDur) && rawDur > 0 ? Math.max(3, Math.round(rawDur / 60)) : undefined;

  return { path, distanceKm, durationMin, source: 'ors' };
}

function findNearestCoordIndex(
  fullPath: Array<[number, number]>,
  targetLat: number,
  targetLng: number,
  searchFrom: number
): number {
  let bestIdx = searchFrom;
  let bestDist = Infinity;
  for (let i = searchFrom; i < fullPath.length; i++) {
    const d = approxDistKm(fullPath[i], [targetLat, targetLng]);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return bestIdx;
}

/**
 * Splits a multi-waypoint OpenRouteService POST /v2/directions/driving-car/geojson response
 * into individual cached legs so an entire day's route costs only 1 API credit.
 */
export function parseOrsMultiLegGeoJsonResponse(
  data: unknown,
  chain: Landmark[]
): Array<{ fromId: string; toId: string; route: CachedLiveRoute }> {
  if (!data || typeof data !== 'object' || chain.length < 2) return [];
  const features = (data as { features?: unknown[] }).features;
  if (!Array.isArray(features) || features.length === 0) return [];

  const first = features[0] as {
    geometry?: { coordinates?: unknown[] };
    properties?: {
      way_points?: unknown[];
      segments?: Array<{
        distance?: unknown;
        duration?: unknown;
        steps?: Array<{ way_points?: unknown[] }>;
      }>;
    };
  };

  const coords = first?.geometry?.coordinates;
  if (!Array.isArray(coords) || coords.length < 2) return [];

  const fullPath: Array<[number, number]> = [];
  for (const item of coords) {
    if (!Array.isArray(item) || item.length < 2) continue;
    const lng = Number(item[0]);
    const lat = Number(item[1]);
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      fullPath.push([lat, lng]);
    }
  }
  if (fullPath.length < 2) return [];

  const segments = Array.isArray(first?.properties?.segments) ? first.properties!.segments! : [];
  const propWayPoints = Array.isArray(first?.properties?.way_points)
    ? first.properties!.way_points!.map((n) => Number(n))
    : null;

  const expectedLegs = chain.length - 1;
  const results: Array<{ fromId: string; toId: string; route: CachedLiveRoute }> = [];

  // Fallback waypoint index sequence when segment.steps way_points aren't provided
  let fallbackIndices: number[] | null = null;
  if (
    propWayPoints &&
    propWayPoints.length === chain.length &&
    propWayPoints.every((idx, pos) => Number.isInteger(idx) && idx >= 0 && idx < fullPath.length && (pos === 0 || idx >= propWayPoints[pos - 1]))
  ) {
    fallbackIndices = propWayPoints;
  } else {
    fallbackIndices = [0];
    let cursor = 0;
    for (let i = 1; i < chain.length - 1; i++) {
      const idx = findNearestCoordIndex(fullPath, chain[i].lat, chain[i].lng, cursor);
      fallbackIndices.push(idx);
      cursor = idx;
    }
    fallbackIndices.push(fullPath.length - 1);
  }

  for (let i = 0; i < expectedLegs; i++) {
    const seg = segments[i];
    let startIdx = fallbackIndices[i];
    let endIdx = fallbackIndices[i + 1];

    const steps = seg?.steps;
    if (Array.isArray(steps) && steps.length > 0) {
      const firstWp = steps[0]?.way_points;
      const lastWp = steps[steps.length - 1]?.way_points;
      const s0 = Array.isArray(firstWp) ? Number(firstWp[0]) : NaN;
      const e1 = Array.isArray(lastWp) ? Number(lastWp[1]) : NaN;
      if (
        Number.isInteger(s0) &&
        Number.isInteger(e1) &&
        s0 >= 0 &&
        e1 >= s0 &&
        e1 < fullPath.length
      ) {
        startIdx = s0;
        endIdx = e1;
      }
    }

    const rawSlice = fullPath.slice(startIdx, endIdx + 1);
    const slice: Array<[number, number]> =
      rawSlice.length >= 2
        ? rawSlice
        : [
            [chain[i].lat, chain[i].lng],
            ...rawSlice,
            [chain[i + 1].lat, chain[i + 1].lng],
          ];
    const sanitized = sanitizeLiveStreetPath(slice);
    if (!sanitized) continue;

    const rawDist = typeof seg?.distance === 'number' ? seg.distance : NaN;
    const rawDur = typeof seg?.duration === 'number' ? seg.duration : NaN;

    const distanceKm =
      Number.isFinite(rawDist) && rawDist > 0
        ? Number((rawDist / 1000).toFixed(2))
        : computePolylineDistanceKm(sanitized);
    const durationMin =
      Number.isFinite(rawDur) && rawDur > 0 ? Math.max(3, Math.round(rawDur / 60)) : undefined;

    results.push({
      fromId: chain[i].id,
      toId: chain[i + 1].id,
      route: { path: sanitized, distanceKm, durationMin, source: 'ors' },
    });
  }

  return results;
}

export class LiveRoutingService {
  private cache = new Map<string, CachedLiveRoute>();
  private inflight = new Set<string>();
  private failedLegs = new Set<string>();
  private blockedApiKey: string | null = null;
  private sessionNetworkBlocked = false;
  private economyPauseOrs = false;
  private orsDailyLimit = ORS_DAILY_LIMIT;
  private lastSource: ActiveRoutingSource = 'local';
  private lastError: string | null = null;

  constructor() {
    this.economyPauseOrs = this.loadEconomyPause();
    const usage = this.loadDailyUsage();
    if (usage.limit && usage.limit > 0) this.orsDailyLimit = usage.limit;
    this.hydrateCache();
  }

  private loadEconomyPause(): boolean {
    try {
      return typeof localStorage !== 'undefined' && localStorage.getItem(ECONOMY_PAUSE_KEY) === '1';
    } catch {
      return false;
    }
  }

  private recomputeLastSource(): void {
    let foundOsrm = false;
    for (const v of this.cache.values()) {
      if (v.source === 'ors') {
        this.lastSource = 'ors';
        return;
      }
      if (v.source === 'osrm') foundOsrm = true;
    }
    this.lastSource = foundOsrm ? 'osrm' : 'local';
  }

  private hydrateCache(): void {
    let migratedAny = false;
    try {
      const raw =
        typeof localStorage !== 'undefined' ? localStorage.getItem(PERSISTENT_CACHE_KEY) : null;
      if (raw) {
        const entries = JSON.parse(raw) as Array<[string, CachedLiveRoute]>;
        if (Array.isArray(entries)) {
          for (const [rawKey, v] of entries) {
            if (!rawKey || !v || (v.source !== 'ors' && v.source !== 'osrm')) continue;
            const key = normalizeCacheKey(rawKey);
            const sanitized = sanitizeLiveStreetPath(v.path);
            if (!sanitized) continue;
            const existing = this.cache.get(key);
            if (existing && existing.source === 'ors' && v.source === 'osrm') continue;
            this.cache.set(key, { ...v, path: sanitized });
          }
        }
      }
    } catch {
      // Ignore storage errors (e.g. Node/Vitest or restricted browsers)
    }

    // Migrate any already-fetched ORS legs from legacy sessionStorage so we spend 0 extra quota
    try {
      const legacyRaw =
        typeof sessionStorage !== 'undefined'
          ? sessionStorage.getItem(LEGACY_SESSION_CACHE_KEY)
          : null;
      if (legacyRaw) {
        const entries = JSON.parse(legacyRaw) as Array<[string, CachedLiveRoute]>;
        if (Array.isArray(entries)) {
          for (const [rawKey, v] of entries) {
            if (!rawKey || !v || v.source !== 'ors') continue;
            const key = normalizeCacheKey(rawKey);
            if (this.cache.get(key)?.source === 'ors') continue;
            const sanitized = sanitizeLiveStreetPath(v.path);
            if (!sanitized) continue;
            this.cache.set(key, { ...v, path: sanitized });
            migratedAny = true;
          }
        }
      }
    } catch {
      // ignore
    }

    this.recomputeLastSource();
    if (migratedAny) {
      this.persistCache();
    }
  }

  private persistCache(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      // Keep cache compact (evict oldest non-ORS entries first if ever over cap)
      if (this.cache.size > MAX_CACHE_ENTRIES) {
        for (const [k, v] of this.cache.entries()) {
          if (this.cache.size <= MAX_CACHE_ENTRIES) break;
          if (v.source !== 'ors') this.cache.delete(k);
        }
        for (const k of this.cache.keys()) {
          if (this.cache.size <= MAX_CACHE_ENTRIES) break;
          this.cache.delete(k);
        }
      }
      localStorage.setItem(PERSISTENT_CACHE_KEY, JSON.stringify(Array.from(this.cache.entries())));
    } catch {
      // Ignore quota / storage errors
    }
  }

  private loadDailyUsage(): DailyUsageRecord {
    const today = getTodayKey();
    try {
      const raw =
        typeof localStorage !== 'undefined' ? localStorage.getItem(DAILY_USAGE_KEY) : null;
      if (!raw) return { date: today, count: 0, limit: this.orsDailyLimit };
      const parsed = JSON.parse(raw) as Partial<DailyUsageRecord>;
      if (parsed?.date === today && typeof parsed.count === 'number' && Number.isFinite(parsed.count)) {
        const limit =
          typeof parsed.limit === 'number' && Number.isFinite(parsed.limit) && parsed.limit > 0
            ? Math.floor(parsed.limit)
            : this.orsDailyLimit;
        return { date: today, count: Math.max(0, Math.floor(parsed.count)), limit };
      }
    } catch {
      // ignore
    }
    return { date: today, count: 0, limit: this.orsDailyLimit };
  }

  private saveDailyUsage(record: DailyUsageRecord): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(DAILY_USAGE_KEY, JSON.stringify(record));
      }
    } catch {
      // ignore
    }
  }

  private recordOrsCallFromResponse(resp: Response): void {
    const rawLimit = resp.headers?.get?.('x-ratelimit-limit');
    const rawRemaining = resp.headers?.get?.('x-ratelimit-remaining');
    const parsedLimit = rawLimit !== null && rawLimit !== undefined && rawLimit !== '' ? Number(rawLimit) : NaN;
    const parsedRemaining =
      rawRemaining !== null && rawRemaining !== undefined && rawRemaining !== ''
        ? Number(rawRemaining)
        : NaN;

    if (
      Number.isFinite(parsedLimit) &&
      parsedLimit > 0 &&
      Number.isFinite(parsedRemaining) &&
      parsedRemaining >= 0
    ) {
      const limit = Math.floor(parsedLimit);
      const remaining = Math.floor(parsedRemaining);
      this.orsDailyLimit = limit;
      this.saveDailyUsage({
        date: getTodayKey(),
        count: Math.max(0, limit - remaining),
        limit,
      });
      return;
    }

    const usage = this.loadDailyUsage();
    this.saveDailyUsage({
      date: getTodayKey(),
      count: usage.count + 1,
      limit: this.orsDailyLimit,
    });
  }

  public getApiKey(): string {
    const envKey = sanitizeApiKey(
      (import.meta.env.VITE_ORS_API_KEY as string | undefined) ||
        (import.meta.env.VITE_OPENROUTESERVICE_API_KEY as string | undefined) ||
        ''
    );
    if (envKey) return envKey;
    try {
      return sanitizeApiKey(
        typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) || '' : ''
      );
    } catch {
      return '';
    }
  }

  public getMaskedApiKey(): string | null {
    return maskApiKey(this.getApiKey());
  }

  public setApiKey(key: string): void {
    const cleaned = sanitizeApiKey(key);
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, cleaned);
    } catch {
      // ignore
    }
    // Preserve valid cached ORS legs; evict OSRM fallback legs so the key can upgrade them once
    this.clearCache(true);
  }

  public clearApiKey(): void {
    try {
      if (typeof localStorage !== 'undefined') localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
    this.blockedApiKey = null;
    this.sessionNetworkBlocked = false;
    this.failedLegs.clear();
    this.lastError = null;
    this.recomputeLastSource();
  }

  public setEconomyPause(paused: boolean): void {
    this.economyPauseOrs = paused;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(ECONOMY_PAUSE_KEY, paused ? '1' : '0');
      }
    } catch {
      // ignore
    }
    if (paused) {
      this.lastError = null;
    } else {
      this.sessionNetworkBlocked = false;
    }
  }

  public resetFailuresForRetry(): void {
    this.blockedApiKey = null;
    this.sessionNetworkBlocked = false;
    this.failedLegs.clear();
    this.lastError = null;
  }

  public clearCache(preserveOrs = false): void {
    if (preserveOrs) {
      for (const [k, v] of this.cache.entries()) {
        if (v.source !== 'ors') this.cache.delete(k);
      }
      this.persistCache();
    } else {
      this.cache.clear();
      try {
        if (typeof localStorage !== 'undefined') localStorage.removeItem(PERSISTENT_CACHE_KEY);
        if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(LEGACY_SESSION_CACHE_KEY);
      } catch {
        // ignore
      }
    }
    this.failedLegs.clear();
    this.blockedApiKey = null;
    this.sessionNetworkBlocked = false;
    this.lastError = null;
    this.recomputeLastSource();
  }

  public getStatus(): RoutingStatus {
    const orsKey = this.getApiKey();
    let orsCachedCount = 0;
    for (const v of this.cache.values()) {
      if (v.source === 'ors') orsCachedCount++;
    }
    const usage = this.loadDailyUsage();
    const limit = usage.limit && usage.limit > 0 ? usage.limit : this.orsDailyLimit;
    return {
      hasOrsKey: Boolean(orsKey),
      activeSource: this.lastSource,
      cachedLegCount: this.cache.size,
      orsCachedCount,
      orsCallsToday: usage.count,
      orsDailyLimit: limit,
      economyPauseOrs: this.economyPauseOrs,
      maskedKey: maskApiKey(orsKey),
      lastError: this.lastError,
    };
  }

  private legKey(fromId: string, toId: string): string {
    return `${fromId}->${toId}`;
  }

  public getCachedLeg(
    fromId: string,
    toId: string,
    _mode?: TransportMode
  ): CachedLiveRoute | undefined {
    return this.cache.get(this.legKey(fromId, toId));
  }

  public getCachedMap(): Map<string, CachedLiveRoute> {
    return this.cache;
  }

  public hasUncachedLegs(stops: Landmark[]): boolean {
    if (stops.length < 2) return false;
    const orsKey = this.getApiKey();
    const canUseOrs =
      Boolean(orsKey) &&
      !this.economyPauseOrs &&
      !this.sessionNetworkBlocked &&
      this.blockedApiKey !== orsKey;
    for (let i = 0; i < stops.length - 1; i++) {
      if (stops[i].id === stops[i + 1].id) continue;
      const key = this.legKey(stops[i].id, stops[i + 1].id);
      if (this.inflight.has(key) || this.failedLegs.has(key)) continue;
      const cached = this.cache.get(key);
      if (!cached) return true;
      if (canUseOrs && cached.source === 'osrm') return true;
    }
    return false;
  }

  public async prefetchStops(
    stops: Landmark[],
    _mode: TransportMode,
    onUpdated: () => void
  ): Promise<void> {
    if (stops.length < 2) return;
    const prevError = this.lastError;
    const orsKey = this.getApiKey();
    const isOrsEligible = () =>
      Boolean(orsKey) &&
      !this.economyPauseOrs &&
      !this.sessionNetworkBlocked &&
      this.blockedApiKey !== orsKey &&
      this.loadDailyUsage().count < this.orsDailyLimit;

    const canUseOrsInitial = isOrsEligible();
    if (
      Boolean(orsKey) &&
      !this.economyPauseOrs &&
      !this.sessionNetworkBlocked &&
      this.blockedApiKey !== orsKey &&
      this.loadDailyUsage().count >= this.orsDailyLimit
    ) {
      this.blockedApiKey = orsKey;
      this.lastError = `Đã chạm giới hạn ${this.orsDailyLimit.toLocaleString('vi-VN')} lượt/ngày của OpenRouteService`;
    }

    // Group contiguous legs needing fetch so multi-stop presets cost only 1 batched POST call
    const chains: Landmark[][] = [];
    let currentChain: Landmark[] = [];

    for (let i = 0; i < stops.length - 1; i++) {
      const from = stops[i];
      const to = stops[i + 1];
      if (from.id === to.id) continue;
      const key = this.legKey(from.id, to.id);
      const cached = this.cache.get(key);
      const needsFetch =
        !this.inflight.has(key) &&
        !this.failedLegs.has(key) &&
        (!cached || (canUseOrsInitial && cached.source === 'osrm'));

      if (needsFetch) {
        if (currentChain.length === 0) currentChain = [from, to];
        else if (currentChain[currentChain.length - 1].id === from.id) currentChain.push(to);
        else {
          chains.push(currentChain);
          currentChain = [from, to];
        }
      } else if (currentChain.length > 0) {
        chains.push(currentChain);
        currentChain = [];
      }
    }
    if (currentChain.length > 0) chains.push(currentChain);

    if (chains.length === 0) return;

    let updatedAny = false;

    for (const chain of chains) {
      const chainKeys: string[] = [];
      for (let i = 0; i < chain.length - 1; i++) {
        const key = this.legKey(chain[i].id, chain[i + 1].id);
        chainKeys.push(key);
        this.inflight.add(key);
      }

      try {
        const resolvedOrsKeys = new Set<string>();

        if (isOrsEligible()) {
          const legs = await this.fetchOrsMultiChain(chain, orsKey);
          if (legs.length > 0) {
            for (const item of legs) {
              const k = this.legKey(item.fromId, item.toId);
              this.cache.set(k, item.route);
              resolvedOrsKeys.add(k);
              this.lastSource = 'ors';
              updatedAny = true;
            }
            this.lastError = null;
          }
        }

        // Fill any legs still absent (never overwrite an existing cached leg with OSRM)
        for (let i = 0; i < chain.length - 1; i++) {
          const from = chain[i];
          const to = chain[i + 1];
          const key = this.legKey(from.id, to.id);
          if (resolvedOrsKeys.has(key)) continue;

          if (this.cache.has(key)) {
            // Already has an OSRM fallback cached; avoid retrying ORS for this leg in the same session
            this.failedLegs.add(key);
            continue;
          }

          const osrm = await this.fetchOsrmLeg(from, to);
          if (osrm) {
            this.cache.set(key, osrm);
            if (this.lastSource === 'local') this.lastSource = 'osrm';
            updatedAny = true;
          } else {
            this.failedLegs.add(key);
          }
        }
      } catch {
        for (const k of chainKeys) this.failedLegs.add(k);
      } finally {
        for (const k of chainKeys) this.inflight.delete(k);
      }
    }

    if (updatedAny) {
      this.recomputeLastSource();
      this.persistCache();
    }
    if (updatedAny || this.lastError !== prevError) {
      onUpdated();
    }
  }

  private describeFetchError(err: unknown): string {
    if (err && typeof err === 'object' && 'name' in err && (err as { name?: string }).name === 'AbortError') {
      return 'quá thời gian chờ';
    }
    return 'lỗi mạng hoặc CORS';
  }

  private handleOrsHttpError(status: number, apiKey: string): void {
    if (status === 401 || status === 403) {
      this.blockedApiKey = apiKey;
      this.lastError = `ORS API Key không hợp lệ hoặc chưa kích hoạt (${status})`;
      return;
    }
    if (status === 429) {
      this.blockedApiKey = apiKey;
      this.lastError = `Đã chạm giới hạn ${this.orsDailyLimit.toLocaleString('vi-VN')} lượt/ngày của OpenRouteService (429)`;
      return;
    }
    this.lastError = `OpenRouteService trả về lỗi HTTP ${status}`;
  }

  private async fetchOrsMultiChain(
    chain: Landmark[],
    apiKey: string
  ): Promise<Array<{ fromId: string; toId: string; route: CachedLiveRoute }>> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const resp = await fetch(ORS_DIRECTIONS_GEOJSON_URL, {
        method: 'POST',
        headers: {
          Authorization: apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          coordinates: chain.map((s) => [s.lng, s.lat]),
          instructions: true,
        }),
        signal: controller.signal,
      });
      // Only count calls that actually reached ORS (never local CORS/offline failures)
      this.recordOrsCallFromResponse(resp);
      if (!resp.ok) {
        this.handleOrsHttpError(resp.status, apiKey);
        return [];
      }
      const data = await resp.json();
      const legs = parseOrsMultiLegGeoJsonResponse(data, chain);
      if (legs.length === 0) {
        this.lastError = 'Dữ liệu GeoJSON đa chặng từ OpenRouteService không hợp lệ';
        return [];
      }
      return legs;
    } catch (err) {
      const reason = this.describeFetchError(err);
      this.sessionNetworkBlocked = true;
      this.lastError = `Không kết nối được tới OpenRouteService (${reason}) — đang dùng tuyến dự phòng OSRM`;
      return [];
    } finally {
      clearTimeout(timer);
    }
  }

  private async fetchOsrmLeg(from: Landmark, to: Landmark): Promise<CachedLiveRoute | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    try {
      const url = `https://router.project-osrm.org/route/v1/driving/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson`;
      const resp = await fetch(url, { signal: controller.signal });
      if (!resp.ok) return null;
      const data = (await resp.json()) as {
        routes?: Array<{
          distance: number;
          duration: number;
          geometry?: { coordinates?: Array<[number, number]> };
        }>;
      };
      const route = data.routes?.[0];
      const coords = route?.geometry?.coordinates;
      if (!route || !coords || coords.length < 2) return null;
      const path: Array<[number, number]> = coords.map(([lng, lat]) => [lat, lng]);
      const sanitized = sanitizeLiveStreetPath(path);
      if (!sanitized) return null;
      return {
        path: sanitized,
        distanceKm: Number((route.distance / 1000).toFixed(2)),
        durationMin: Math.max(3, Math.round(route.duration / 60)),
        source: 'osrm',
      };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}

export const liveRoutingService = new LiveRoutingService();
