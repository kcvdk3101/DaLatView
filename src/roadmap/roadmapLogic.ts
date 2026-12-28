import {
  HOME_HOTEL_ID,
  LANDMARK_MAP,
  PERIOD_META,
  PRESET_ROADMAPS,
  haversineKm,
  latLngToWorld,
  sampleDrapeWorldY,
  sampleElevationMeters,
  worldToLatLng,
} from '../data/dalatGeodata';
import {
  DayPeriod,
  ElevationSample,
  Landmark,
  PresetStopNote,
  RoadmapLeg,
  RoadmapStopSchedule,
  RoadmapSummary,
  TransportMode,
} from '../types';
import {
  computePolylineDistanceKm,
  ensurePointOutsideLakes,
  findStreetPathLatLng,
} from './dalatStreetGraph';
import type { CachedLiveRoute } from './liveRoutingService';

export function ensureHotelOrigin(stopIds: string[]): string[] {
  const seen = new Set<string>([HOME_HOTEL_ID]);
  const cleaned: string[] = [HOME_HOTEL_ID];
  for (const id of stopIds) {
    if (id && !seen.has(id) && LANDMARK_MAP[id]) {
      seen.add(id);
      cleaned.push(id);
    }
  }
  return cleaned;
}

export function formatMinutesToClock(totalMinutes: number): string {
  const normalized = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatDurationVietnamese(totalMinutes: number): string {
  const mins = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m} phút`;
  if (m === 0) return `${h} giờ`;
  return `${h}g ${m}p`;
}

export function formatCurrencyVnd(amount: number): string {
  if (amount <= 0) return 'Miễn phí';
  return `${new Intl.NumberFormat('vi-VN').format(Math.round(amount))}đ`;
}

/**
 * Generates terrain-draped 3D waypoints strictly following real Đà Lạt streets
 * (or live Google Maps / OSRM geometry when provided), guaranteeing zero lake crossings.
 */
export function generateRouteWaypointsWorld(
  from: Landmark,
  to: Landmark,
  overridePath?: Array<[number, number]>
): Array<{ x: number; y: number; z: number }> {
  const streetPath =
    overridePath && overridePath.length >= 2
      ? overridePath.map(([lat, lng]) => ensurePointOutsideLakes(lat, lng))
      : findStreetPathLatLng(from, to);

  return streetPath.map(([lat, lng]) => {
    const w = latLngToWorld(lat, lng);
    return { x: w.x, y: sampleDrapeWorldY(w.x, w.z, 0.58), z: w.z };
  });
}

export function calculateLegMetrics(
  from: Landmark,
  to: Landmark,
  mode: TransportMode,
  liveOverride?: CachedLiveRoute
): RoadmapLeg {
  const straightDistanceKm = haversineKm(from.lat, from.lng, to.lat, to.lng);
  const elevDelta = to.elevationM - from.elevationM;
  const streetLatLng =
    liveOverride && liveOverride.path.length >= 2
      ? liveOverride.path.map(([lat, lng]) => ensurePointOutsideLakes(lat, lng))
      : findStreetPathLatLng(from, to);

  const distanceKm =
    liveOverride?.distanceKm && liveOverride.distanceKm > 0
      ? liveOverride.distanceKm
      : Math.max(Number(straightDistanceKm.toFixed(2)), computePolylineDistanceKm(streetLatLng));

  const waypointsWorld = streetLatLng.map(([lat, lng]) => {
    const w = latLngToWorld(lat, lng);
    return { x: w.x, y: sampleDrapeWorldY(w.x, w.z, 0.58), z: w.z };
  });

  let gainM = 0;
  let lossM = 0;
  let prevElev = sampleElevationMeters(from.lat, from.lng);
  for (let i = 1; i < streetLatLng.length; i++) {
    const curElev = sampleElevationMeters(streetLatLng[i][0], streetLatLng[i][1]);
    const d = curElev - prevElev;
    if (d > 0) gainM += d;
    else lossM += Math.abs(d);
    prevElev = curElev;
  }

  // Realistic urban Đà Lạt motorbike/car speeds (respect Google duration when available)
  const avgSpeedKmh = mode === 'motorbike' ? 24 : 26;
  const parkingBufferMin = mode === 'car' ? 5 : 2;
  const travelMinutes = liveOverride?.durationMin
    ? Math.max(3, liveOverride.durationMin + parkingBufferMin)
    : Math.max(
        3,
        Math.round((distanceKm / avgSpeedKmh) * 60 + parkingBufferMin + (gainM / 150) * 1.4)
      );

  return {
    fromId: from.id,
    toId: to.id,
    straightDistanceKm: Number(straightDistanceKm.toFixed(2)),
    distanceKm,
    travelMinutes,
    elevationDeltaM: Math.round(elevDelta),
    elevationGainM: Math.round(gainM),
    elevationLossM: Math.round(lossM),
    waypointsWorld,
  };
}

export function sampleRouteElevationProfile(
  stops: Landmark[],
  legs: RoadmapLeg[]
): ElevationSample[] {
  if (stops.length === 0) return [];
  if (stops.length === 1) {
    const s = stops[0];
    const w = latLngToWorld(s.lat, s.lng);
    return [
      {
        progress: 0,
        distanceKm: 0,
        elevationM: s.elevationM,
        worldX: w.x,
        worldY: sampleDrapeWorldY(w.x, w.z, 0.55),
        worldZ: w.z,
        stopId: s.id,
        stopIndex: s.isHotelOrigin ? 0 : 1,
        stopName: s.shortName,
      },
    ];
  }

  const totalDistance = legs.reduce((acc, l) => acc + l.distanceKm, 0) || 1;
  const samples: ElevationSample[] = [];
  let cumDist = 0;

  for (let i = 0; i < legs.length; i++) {
    const leg = legs[i];
    const fromStop = stops[i];
    const toStop = stops[i + 1];
    const pts = leg.waypointsWorld;

    for (let j = 0; j < pts.length; j++) {
      if (i > 0 && j === 0) continue;
      const t = j / (pts.length - 1);
      const d = cumDist + t * leg.distanceKm;
      const pt = pts[j];
      const { lat, lng } = worldToLatLng(pt.x, pt.z);
      let elevM = sampleElevationMeters(lat, lng);
      if (j === 0) elevM = fromStop.elevationM;
      else if (j === pts.length - 1) elevM = toStop.elevationM;
      else {
        const endBlend =
          (1 - t) * (fromStop.elevationM - sampleElevationMeters(fromStop.lat, fromStop.lng)) +
          t * (toStop.elevationM - sampleElevationMeters(toStop.lat, toStop.lng));
        elevM += endBlend * 0.65;
      }

      const isStartOfLeg = j === 0;
      const isEndOfLeg = j === pts.length - 1;
      samples.push({
        progress: Math.min(1, d / totalDistance),
        distanceKm: Number(d.toFixed(2)),
        elevationM: Math.round(elevM),
        worldX: pt.x,
        worldY: pt.y,
        worldZ: pt.z,
        stopId: isStartOfLeg ? fromStop.id : isEndOfLeg ? toStop.id : undefined,
        stopIndex: isStartOfLeg ? i : isEndOfLeg ? i + 1 : undefined,
        stopName: isStartOfLeg ? fromStop.shortName : isEndOfLeg ? toStop.shortName : undefined,
      });
    }
    cumDist += leg.distanceKm;
  }

  return samples;
}

const PERIOD_MIN_CLOCK: Record<Exclude<DayPeriod, 'origin'>, number> = {
  morning: 7 * 60 + 30,
  noon: 11 * 60 + 15,
  afternoon: 14 * 60,
  evening: 17 * 60 + 45,
};

function classifyPeriodByClock(minutes: number): Exclude<DayPeriod, 'origin'> {
  if (minutes < 11 * 60) return 'morning';
  if (minutes < 14 * 60) return 'noon';
  if (minutes < 17 * 60 + 30) return 'afternoon';
  return 'evening';
}

export function buildRoadmapSummary(
  rawStops: Landmark[],
  startMinutes = 7 * 60 + 30,
  mode: TransportMode = 'motorbike',
  presetStopNotes?: Record<string, PresetStopNote>,
  liveCache?: Map<string, CachedLiveRoute>
): RoadmapSummary {
  // Always keep Greenview Hotel (56 Khe Sanh) anchored at index 0
  const hotel = LANDMARK_MAP[HOME_HOTEL_ID];
  const stops: Landmark[] =
    rawStops.length > 0 && rawStops[0].id === HOME_HOTEL_ID
      ? rawStops
      : hotel
        ? [hotel, ...rawStops.filter((s) => s.id !== HOME_HOTEL_ID)]
        : rawStops;

  const legs: RoadmapLeg[] = [];
  for (let i = 0; i < stops.length - 1; i++) {
    const baseKey = `${stops[i].id}->${stops[i + 1].id}`;
    const override = liveCache?.get(baseKey) ?? liveCache?.get(`${baseKey}:${mode}`);
    legs.push(calculateLegMetrics(stops[i], stops[i + 1], mode, override));
  }

  const returnBaseKey =
    hotel && stops.length > 1 ? `${stops[stops.length - 1].id}->${hotel.id}` : '';
  const returnOverride = returnBaseKey
    ? liveCache?.get(returnBaseKey) ?? liveCache?.get(`${returnBaseKey}:${mode}`)
    : undefined;
  const returnToHotelLeg =
    hotel && stops.length > 1 && stops[stops.length - 1].id !== HOME_HOTEL_ID
      ? calculateLegMetrics(stops[stops.length - 1], hotel, mode, returnOverride)
      : null;

  const schedule: RoadmapStopSchedule[] = [];
  let cursor = startMinutes;
  let totalTravelMinutes = 0;
  let totalVisitMinutes = 0;
  let totalDistanceKm = 0;
  let totalElevationGainM = 0;
  let estimatedCostVnd = 0;

  let highest = stops[0];
  let lowest = stops[0];
  let lastPeriod: DayPeriod = 'origin';

  for (let i = 0; i < stops.length; i++) {
    const stop = stops[i];
    const legFromPrev = i > 0 ? legs[i - 1] : null;
    if (legFromPrev) {
      cursor += legFromPrev.travelMinutes;
      totalTravelMinutes += legFromPrev.travelMinutes;
      totalDistanceKm += legFromPrev.distanceKm;
      totalElevationGainM += legFromPrev.elevationGainM;
    }

    let period: DayPeriod = 'origin';
    let activityNote = stop.defaultActivityNote;

    if (i === 0 && stop.isHotelOrigin) {
      period = 'origin';
    } else {
      const override = presetStopNotes?.[stop.id];
      if (override) {
        period = override.period;
        activityNote = override.note;
        // Gently snap clock forward when crossing into Noon / Afternoon / Evening
        const minClock = PERIOD_MIN_CLOCK[override.period];
        if (period !== lastPeriod && cursor < minClock) {
          cursor = minClock;
        }
      } else {
        period = classifyPeriodByClock(cursor);
      }
      lastPeriod = period;
    }

    const arrival = cursor;
    const departure = arrival + stop.durationMin;
    cursor = departure;
    totalVisitMinutes += stop.durationMin;
    estimatedCostVnd += stop.estimatedCostVnd;

    if (!highest || stop.elevationM > highest.elevationM) highest = stop;
    if (!lowest || stop.elevationM < lowest.elevationM) lowest = stop;

    schedule.push({
      index: stop.isHotelOrigin ? 0 : i,
      landmark: stop,
      period,
      activityNote,
      arrivalMinutes: arrival,
      departureMinutes: departure,
      arrivalLabel: formatMinutesToClock(arrival),
      departureLabel: formatMinutesToClock(departure),
      legFromPrev,
    });
  }

  // Add return-to-hotel fuel/distance into overall motorbike tally cleanly
  if (returnToHotelLeg) {
    totalDistanceKm += returnToHotelLeg.distanceKm;
    totalTravelMinutes += returnToHotelLeg.travelMinutes;
    totalElevationGainM += returnToHotelLeg.elevationGainM;
  }

  if (stops.length > 1) {
    estimatedCostVnd += Math.round(totalDistanceKm * (mode === 'car' ? 9500 : 2800));
  }

  return {
    stops,
    schedule,
    legs,
    returnToHotelLeg,
    totalDistanceKm: Number(totalDistanceKm.toFixed(1)),
    totalTravelMinutes,
    totalVisitMinutes,
    totalDurationMinutes: totalTravelMinutes + totalVisitMinutes,
    highestElevationM: highest ? highest.elevationM : 0,
    highestStopName: highest ? highest.shortName : '—',
    lowestElevationM: lowest ? lowest.elevationM : 0,
    lowestStopName: lowest ? lowest.shortName : '—',
    totalElevationGainM,
    estimatedCostVnd,
    mode,
    startMinutes,
    elevationProfile: sampleRouteElevationProfile(stops, legs),
  };
}

function totalRouteCost(order: Landmark[]): number {
  let dist = 0;
  for (let i = 0; i < order.length - 1; i++) {
    const a = order[i];
    const b = order[i + 1];
    dist += haversineKm(a.lat, a.lng, b.lat, b.lng);
  }
  // Prefer routes that loop cleanly back toward Greenview Hotel (index 0)
  if (order.length > 2) {
    dist += haversineKm(order[order.length - 1].lat, order[order.length - 1].lng, order[0].lat, order[0].lng) * 0.5;
  }
  return dist;
}

/**
 * Optimizes visit order using Nearest-Neighbor + 2-Opt while always locking
 * Greenview Hotel (56 Khe Sanh) as the starting origin at index 0.
 */
export function optimizeRoadmapOrder(stops: Landmark[], lockFirstStop = true): Landmark[] {
  const hotel = LANDMARK_MAP[HOME_HOTEL_ID];
  const baseStops =
    stops.length > 0 && stops[0].id === HOME_HOTEL_ID
      ? [...stops]
      : hotel
        ? [hotel, ...stops.filter((s) => s.id !== HOME_HOTEL_ID)]
        : [...stops];

  if (baseStops.length <= 2) return baseStops;

  const remaining = [...baseStops];
  const initialStart = remaining.shift()!;
  const route: Landmark[] = [initialStart];
  while (remaining.length > 0) {
    const last = route[route.length - 1];
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const d = haversineKm(last.lat, last.lng, remaining[i].lat, remaining[i].lng);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    route.push(remaining.splice(bestIdx, 1)[0]);
  }

  const startIdx = lockFirstStop ? 1 : 0;
  let improved = true;
  let guard = 0;
  while (improved && guard < 40) {
    improved = false;
    guard++;
    const currentDist = totalRouteCost(route);
    for (let i = startIdx; i < route.length - 1; i++) {
      for (let j = i + 1; j < route.length; j++) {
        const candidate = [
          ...route.slice(0, i),
          ...route.slice(i, j + 1).reverse(),
          ...route.slice(j + 1),
        ];
        if (totalRouteCost(candidate) + 0.001 < currentDist) {
          route.splice(0, route.length, ...candidate);
          improved = true;
        }
      }
    }
  }

  return route;
}

export function encodeRoadmapHash(
  stopIds: string[],
  mode: TransportMode,
  startMinutes: number,
  presetId?: string | null
): string {
  const params = new URLSearchParams();
  if (presetId) params.set('preset', presetId);
  if (stopIds.length > 0) params.set('stops', ensureHotelOrigin(stopIds).join(','));
  params.set('mode', mode);
  params.set('start', String(Math.round(startMinutes)));
  return `#${params.toString()}`;
}

export function decodeRoadmapHash(hash: string): {
  stopIds: string[];
  mode: TransportMode;
  startMinutes: number;
  presetId: string | null;
} | null {
  if (!hash || hash.length < 2) return null;
  const clean = hash.startsWith('#') ? hash.slice(1) : hash;
  const params = new URLSearchParams(clean);
  const presetRaw = params.get('preset');
  const presetId = presetRaw && PRESET_ROADMAPS.some((p) => p.id === presetRaw) ? presetRaw : null;

  const rawStops = params.get('stops');
  if (!rawStops) return null;

  const stopIds = ensureHotelOrigin(rawStops.split(',').map((s) => s.trim()));
  if (stopIds.length === 0) return null;

  const modeRaw = params.get('mode');
  const mode: TransportMode = modeRaw === 'car' ? 'car' : 'motorbike';
  const startRaw = Number(params.get('start'));
  const startMinutes = Number.isFinite(startRaw) && startRaw >= 0 && startRaw < 1440 ? startRaw : 7 * 60 + 30;

  return { stopIds, mode, startMinutes, presetId };
}

function appendSummarySection(lines: string[], summary: RoadmapSummary, heading: string): void {
  const modeText = summary.mode === 'car' ? 'Ô tô' : 'Xe máy';
  lines.push(`## ${heading}`);
  lines.push(
    `- **Xuất phát & Về nghỉ**: Greenview Hotel (56 Khe Sanh, Phường 10, Đà Lạt)`
  );
  lines.push(
    `- **Phương tiện**: ${modeText} · **Khứ hồi**: ~${summary.totalDistanceKm.toFixed(1)} km · **Chi phí ước tính**: ~${formatCurrencyVnd(summary.estimatedCostVnd)}/người`
  );
  lines.push('');

  let currentPeriod: DayPeriod | null = null;
  for (const item of summary.schedule) {
    if (item.period === 'origin') {
      lines.push(`- 🏨 **${item.arrivalLabel}** — Xuất phát tại **${item.landmark.name}** (*${item.landmark.address}*)`);
      continue;
    }
    if (item.period !== currentPeriod) {
      currentPeriod = item.period;
      const meta = PERIOD_META[item.period];
      lines.push('');
      lines.push(`### ${meta.icon} ${meta.label.toUpperCase()} (${meta.timeHint})`);
    }
    const legStr = item.legFromPrev
      ? ` *(đi ${item.legFromPrev.distanceKm.toFixed(1)} km · ~${item.legFromPrev.travelMinutes} phút)*`
      : '';
    lines.push(
      `- **${item.index}. ${item.landmark.name}** (${item.arrivalLabel} – ${item.departureLabel})${legStr}`
    );
    lines.push(`  - Hoạt động: ${item.activityNote}`);
    lines.push(`  - Địa chỉ: ${item.landmark.address} · ${item.landmark.ticketInfo}`);
  }

  if (summary.returnToHotelLeg) {
    lines.push('');
    lines.push(
      `- ↩ **Quay về nghỉ tại Greenview Hotel (56 Khe Sanh)**: ${summary.returnToHotelLeg.distanceKm.toFixed(1)} km (~${summary.returnToHotelLeg.travelMinutes} phút)`
    );
  }
  lines.push('');
}

export function formatRoadmapMarkdown(summary: RoadmapSummary, title = 'Lộ Trình Xe Máy Đà Lạt'): string {
  const lines: string[] = [`# ${title}`, ''];
  appendSummarySection(lines, summary, 'Chi Tiết Lịch Trình Sáng · Trưa · Chiều · Tối');
  lines.push('---');
  lines.push('*Tạo bởi Sa Bàn TP. Đà Lạt 3D · Xuất phát từ Greenview Hotel (56 Khe Sanh)*');
  return lines.join('\n');
}

export function formatFull3N2DMarkdown(): string {
  const lines: string[] = [
    '# Cẩm Nang Du Lịch Đà Lạt 3 Ngày 2 Đêm Bằng Xe Máy',
    '',
    '- **Điểm lưu trú & gốc xuất phát**: Greenview Hotel — 56 Khe Sanh, Phường 10, TP. Đà Lạt',
    '- **Nguyên tắc**: Chỉ dùng đúng 15 địa điểm bạn chọn (7 điểm đi · 4 quán ăn · 4 quán uống), chia buổi Sáng / Trưa / Chiều / Tối xen kẽ hợp lý.',
    '',
  ];

  const days = PRESET_ROADMAPS.filter((p) => p.group === '3n2d');
  for (const day of days) {
    const stops = day.stopIds.map((id) => LANDMARK_MAP[id]).filter(Boolean);
    const sum = buildRoadmapSummary(stops, day.startMinutes, day.mode, day.stopNotes);
    appendSummarySection(lines, sum, `${day.title} — ${day.subtitle}`);
    lines.push('---');
    lines.push('');
  }

  lines.push('# Phụ Lục: Lộ Trình Theo 4 Hướng Đông · Tây · Nam · Bắc');
  lines.push('');
  const dirs = PRESET_ROADMAPS.filter((p) => p.group === 'direction');
  for (const d of dirs) {
    const stops = d.stopIds.map((id) => LANDMARK_MAP[id]).filter(Boolean);
    const sum = buildRoadmapSummary(stops, d.startMinutes, d.mode, d.stopNotes);
    appendSummarySection(lines, sum, `${d.title} — ${d.subtitle}`);
  }

  return lines.join('\n');
}
