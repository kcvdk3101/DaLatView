import {
  ActivityKind,
  CardinalDirection,
  DayPeriod,
  LakePolygon,
  Landmark,
  LandmarkCategory,
  PresetRoadmap,
  RoadPolyline,
} from '../types';

/**
 * Enlarged Đà Lạt 3D sa bàn projection (216×216 terrain units) keeping every landmark
 * and lake comfortably framed while maximizing visual scale on phones and desktops.
 */
export const CENTER_LAT = 11.9325;
export const CENTER_LNG = 108.4550;
export const LAT_HALF_SPAN = 0.0355;
export const LNG_HALF_SPAN = 0.0365;
export const BOARD_HALF_SIZE = 111;
export const TERRAIN_HALF_SIZE = 108;

export const MIN_ELEV_M = 1365;
export const MAX_ELEV_M = 1615;
export const MIN_WORLD_Y = 2.2;
export const MAX_WORLD_Y = 22.0;

export const HOME_HOTEL_ID = 'greenview-hotel';

export const CATEGORY_META: Record<
  LandmarkCategory,
  { label: string; shortLabel: string; icon: string; color: string; badgeBg: string }
> = {
  hotel: {
    label: 'Khách sạn gốc',
    shortLabel: 'Lưu trú',
    icon: '🏨',
    color: '#10b981',
    badgeBg: 'rgba(16, 185, 129, 0.2)',
  },
  visit: {
    label: 'Địa điểm đi',
    shortLabel: 'Đi chơi',
    icon: '📸',
    color: '#38bdf8',
    badgeBg: 'rgba(56, 189, 248, 0.18)',
  },
  eat: {
    label: 'Địa điểm ăn',
    shortLabel: 'Ăn ngon',
    icon: '🍜',
    color: '#fb7185',
    badgeBg: 'rgba(251, 113, 133, 0.18)',
  },
  drink: {
    label: 'Địa điểm uống',
    shortLabel: 'Cà phê',
    icon: '☕',
    color: '#fbbf24',
    badgeBg: 'rgba(251, 191, 36, 0.18)',
  },
};

export const DIRECTION_META: Record<CardinalDirection, { label: string; icon: string; color: string }> = {
  hotel: { label: 'Gốc KS', icon: '🏨', color: '#10b981' },
  center: { label: 'Trung tâm', icon: '◎', color: '#fbbf24' },
  east: { label: 'Hướng Đông', icon: '→', color: '#f97316' },
  west: { label: 'Hướng Tây', icon: '←', color: '#a78bfa' },
  south: { label: 'Hướng Nam', icon: '↓', color: '#34d399' },
  north: { label: 'Hướng Bắc', icon: '↑', color: '#38bdf8' },
};

export const ACTIVITY_META: Record<ActivityKind, { label: string; icon: string; color: string }> = {
  hotel: { label: 'Lưu trú', icon: '🏨', color: '#10b981' },
  heritage: { label: 'Kiến trúc', icon: '🏛', color: '#f59e0b' },
  nature: { label: 'Thiên nhiên', icon: '🌿', color: '#34d399' },
  food: { label: 'Ăn uống', icon: '🍜', color: '#fb7185' },
  cafe: { label: 'Cà phê', icon: '☕', color: '#fbbf24' },
  experience: { label: 'Check-in', icon: '📸', color: '#38bdf8' },
  nightlife: { label: 'Buổi tối', icon: '🌙', color: '#c084fc' },
};

export const PERIOD_META: Record<DayPeriod, { label: string; icon: string; color: string; timeHint: string }> = {
  origin: { label: 'Xuất phát', icon: '🏨', color: '#10b981', timeHint: '56 Khe Sanh' },
  morning: { label: 'Buổi sáng', icon: '🌅', color: '#38bdf8', timeHint: '06:00 – 11:00' },
  noon: { label: 'Buổi trưa', icon: '🍜', color: '#fbbf24', timeHint: '11:15 – 13:45' },
  afternoon: { label: 'Buổi chiều', icon: '🌇', color: '#fb923c', timeHint: '14:00 – 17:30' },
  evening: { label: 'Buổi tối', icon: '🌙', color: '#c084fc', timeHint: '17:45 – 21:30' },
};

export function buildGoogleMapsUrl(landmark: Landmark): string {
  const dest = encodeURIComponent(landmark.googleMapsQuery);
  if (landmark.isHotelOrigin) {
    return `https://www.google.com/maps/search/?api=1&query=${dest}`;
  }
  return `https://www.google.com/maps/dir/?api=1&origin=56+Khe+Sanh,+Da+Lat&destination=${dest}&travelmode=two-wheeler`;
}

export function buildMultiStopGoogleMapsUrl(
  stops: Landmark[],
  mode: 'motorbike' | 'car' = 'motorbike'
): string {
  const travelMode = mode === 'car' ? 'driving' : 'two-wheeler';
  const hotel = LANDMARK_MAP[HOME_HOTEL_ID];
  const originStr = hotel ? `${hotel.lat},${hotel.lng}` : '11.9356,108.4622';
  const visits = stops.filter((s) => !s.isHotelOrigin);
  if (visits.length === 0) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(originStr)}`;
  }
  const waypoints = visits.map((v) => `${v.lat},${v.lng}`).join('|');
  return `https://www.google.com/maps/dir/?api=1&origin=${originStr}&destination=${originStr}&waypoints=${encodeURIComponent(waypoints)}&travelmode=${travelMode}`;
}

export function latLngToWorld(lat: number, lng: number): { x: number; z: number } {
  const x = ((lng - CENTER_LNG) / LNG_HALF_SPAN) * TERRAIN_HALF_SIZE;
  const z = -((lat - CENTER_LAT) / LAT_HALF_SPAN) * TERRAIN_HALF_SIZE;
  return { x, z };
}

export function worldToLatLng(x: number, z: number): { lat: number; lng: number } {
  const lng = CENTER_LNG + (x / TERRAIN_HALF_SIZE) * LNG_HALF_SPAN;
  const lat = CENTER_LAT - (z / TERRAIN_HALF_SIZE) * LAT_HALF_SPAN;
  return { lat, lng };
}

export function elevationMetersToWorldY(elevM: number): number {
  const t = Math.max(0, Math.min(1, (elevM - MIN_ELEV_M) / (MAX_ELEV_M - MIN_ELEV_M)));
  return MIN_WORLD_Y + t * (MAX_WORLD_Y - MIN_WORLD_Y);
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export const DALAT_LAKES: LakePolygon[] = [
  {
    id: 'lake-xuan-huong',
    name: 'Hồ Xuân Hương',
    waterLevelM: 1475,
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
    waterLevelM: 1396,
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
    waterLevelM: 1502,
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

function pointInPolygon(lat: number, lng: number, polygon: Array<[number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const yi = polygon[i][0];
    const xi = polygon[i][1];
    const yj = polygon[j][0];
    const xj = polygon[j][1];
    const intersect = yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function distToSegment(
  py: number,
  px: number,
  ay: number,
  ax: number,
  by: number,
  bx: number
): number {
  const dy = by - ay;
  const dx = bx - ax;
  const lenSq = dy * dy + dx * dx;
  if (lenSq === 0) return Math.hypot(py - ay, px - ax);
  let t = ((py - ay) * dy + (px - ax) * dx) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(py - (ay + t * dy), px - (ax + t * dx));
}

function distanceToPolygonEdge(lat: number, lng: number, polygon: Array<[number, number]>): number {
  let minD = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    const d = distToSegment(lat, lng, a[0], a[1], b[0], b[1]);
    if (d < minD) minD = d;
  }
  return minD;
}

export function getLakeAtLatLng(lat: number, lng: number): LakePolygon | null {
  for (const lake of DALAT_LAKES) {
    if (pointInPolygon(lat, lng, lake.points)) return lake;
  }
  return null;
}

export function getLakeDistanceDeg(lat: number, lng: number): { lake: LakePolygon; signedDist: number } {
  let bestLake = DALAT_LAKES[0];
  let bestSigned = Infinity;
  for (const lake of DALAT_LAKES) {
    const d = distanceToPolygonEdge(lat, lng, lake.points);
    const inside = pointInPolygon(lat, lng, lake.points);
    const signed = inside ? -d : d;
    if (signed < bestSigned) {
      bestSigned = signed;
      bestLake = lake;
    }
  }
  return { lake: bestLake, signedDist: bestSigned };
}

interface GaussianPeak {
  lat: number;
  lng: number;
  ampM: number;
  sigmaLat: number;
  sigmaLng: number;
}

const TERRAIN_FEATURES: GaussianPeak[] = [
  // Đồi Robin / Tháp Truyền Hình / Hẻm 63 Đống Đa
  { lat: 11.9222, lng: 108.4415, ampM: 94, sigmaLat: 0.0085, sigmaLng: 0.0095 },
  // Đồi Khe Sanh / Yên Thế / Dinh I (Trần Quang Diệu)
  { lat: 11.9325, lng: 108.4762, ampM: 68, sigmaLat: 0.011, sigmaLng: 0.012 },
  // Sào Nam / Túi Mơ To / 116 Hùng Vương (Cheo Veooo ridge)
  { lat: 11.9455, lng: 108.4832, ampM: 62, sigmaLat: 0.012, sigmaLng: 0.011 },
  // Đồi Dinh III
  { lat: 11.9301, lng: 108.4295, ampM: 54, sigmaLat: 0.010, sigmaLng: 0.0105 },
  // Đồi Cù gentle lawn
  { lat: 11.9498, lng: 108.4442, ampM: 20, sigmaLat: 0.0065, sigmaLng: 0.008 },
  // Hồ Tuyền Lâm depression
  { lat: 11.9022, lng: 108.4265, ampM: -92, sigmaLat: 0.011, sigmaLng: 0.014 },
];

export function sampleElevationMeters(lat: number, lng: number): number {
  let h = 1480;
  h += (lat - CENTER_LAT) * 165;
  h += (lng - CENTER_LNG) * 215;

  for (const feat of TERRAIN_FEATURES) {
    const dLat = lat - feat.lat;
    const dLng = lng - feat.lng;
    const q =
      (dLat * dLat) / (2 * feat.sigmaLat * feat.sigmaLat) +
      (dLng * dLng) / (2 * feat.sigmaLng * feat.sigmaLng);
    h += feat.ampM * Math.exp(-q);
  }

  h += Math.sin(lat * 185 + lng * 120) * Math.cos(lng * 160 - lat * 105) * 9;
  h += Math.sin(lat * 320 - lng * 280) * 3.5;

  for (const lake of DALAT_LAKES) {
    const edgeDist = distanceToPolygonEdge(lat, lng, lake.points);
    const inside = pointInPolygon(lat, lng, lake.points);
    if (inside) {
      const depth = Math.min(18, 6 + edgeDist * 2600);
      h = Math.min(h, lake.waterLevelM - depth);
    } else if (edgeDist < 0.0042) {
      const t = edgeDist / 0.0042;
      const smooth = t * t * (3 - 2 * t);
      const shore = lake.waterLevelM + 3.5;
      h = shore + (h - shore) * smooth;
    }
  }

  return Math.max(MIN_ELEV_M, Math.min(MAX_ELEV_M, h));
}

export function sampleWorldHeight(x: number, z: number): number {
  const { lat, lng } = worldToLatLng(x, z);
  return elevationMetersToWorldY(sampleElevationMeters(lat, lng));
}

export function sampleDrapeWorldY(x: number, z: number, clearance = 0.24): number {
  const { lat, lng } = worldToLatLng(x, z);
  const groundY = elevationMetersToWorldY(sampleElevationMeters(lat, lng));
  const lake = getLakeAtLatLng(lat, lng);
  if (lake) {
    return Math.max(groundY, elevationMetersToWorldY(lake.waterLevelM)) + clearance + 0.14;
  }
  return groundY + clearance;
}

export const DALAT_ROADS: RoadPolyline[] = [
  {
    id: 'road-xuan-huong-loop',
    name: 'Vòng Hồ Xuân Hương',
    kind: 'highway',
    points: [
      [11.9467, 108.4357],
      [11.9488, 108.4408],
      [11.9487, 108.4465],
      [11.9462, 108.4525],
      [11.9426, 108.4568],
      [11.9390, 108.4578],
      [11.9377, 108.4545],
      [11.9397, 108.4508],
      [11.9418, 108.4468],
      [11.9421, 108.4424],
      [11.9403, 108.4383],
      [11.9427, 108.4350],
      [11.9467, 108.4357],
    ],
  },
  {
    id: 'road-khe-sanh-yen-the',
    name: 'Đường Khe Sanh – Yên Thế (Greenview / In The Forest / Đông Cafe)',
    kind: 'highway',
    points: [
      [11.9377, 108.4545],
      [11.9364, 108.4602], // 31D Khe Sanh
      [11.9356, 108.4622], // 56 Khe Sanh
      [11.9340, 108.4648], // 08 Yên Thế
      [11.9318, 108.4692],
      [11.9245, 108.4730],
    ],
  },
  {
    id: 'road-hung-vuong-dinh1',
    name: 'Trần Hưng Đạo – Hùng Vương – Sào Nam',
    kind: 'highway',
    points: [
      [11.9377, 108.4545],
      [11.9396, 108.4628],
      [11.9422, 108.4702],
      [11.9445, 108.4775],
      [11.9462, 108.4812], // Túi Mơ To (31 Phan Sào Nam)
      [11.9438, 108.4855], // Cheo Veooo (116 Hùng Vương)
    ],
  },
  {
    id: 'road-tran-quang-dieu',
    name: 'Trần Quang Diệu (Dinh I)',
    kind: 'urban',
    points: [
      [11.9396, 108.4628],
      [11.9358, 108.4705],
      [11.9318, 108.4775], // Dinh I
    ],
  },
  {
    id: 'road-dong-da-robin',
    name: 'Đường 3/4 – Đống Đa (Hẻm 63 & Tháp Truyền Hình)',
    kind: 'highway',
    points: [
      [11.9377, 108.4545],
      [11.9328, 108.4485],
      [11.9255, 108.4435], // Hẻm 63 Đống Đa
      [11.9218, 108.4408], // Tháp Truyền Hình
      [11.9145, 108.4425],
      [11.9042, 108.4352],
    ],
  },
  {
    id: 'road-nguyen-van-troi-hoa-binh',
    name: 'Khu Hòa Bình – Nguyễn Văn Trỗi – Đặng Thùy Trâm – Thông Thiên Học',
    kind: 'urban',
    points: [
      [11.9434, 108.4372], // 09 Khu Hòa Bình
      [11.9464, 108.4366], // 38 Nguyễn Văn Trỗi
      [11.9508, 108.4368], // Đặng Thùy Trâm
      [11.9538, 108.4408], // 02 Thông Thiên Học
      [11.9488, 108.4445],
    ],
  },
  {
    id: 'road-yet-kieu-dinh3',
    name: 'Trần Phú – Yết Kiêu – Triệu Việt Vương (Dinh III – Tuyền Lâm)',
    kind: 'urban',
    points: [
      [11.9403, 108.4383],
      [11.9395, 108.4238], // 41 Yết Kiêu
      [11.9335, 108.4272],
      [11.9301, 108.4295], // Dinh III
      [11.9225, 108.4285],
      [11.9095, 108.4328],
      [11.9035, 108.4290], // Hồ Tuyền Lâm
    ],
  },
];

/**
 * STRICTLY user-provided 16 Đà Lạt locations + Greenview Hotel (56 Khe Sanh).
 * Zero legacy/unrequested landmarks!
 */
export const DALAT_LANDMARKS: Landmark[] = [
  // ==================== KHÁCH SẠN XUẤT PHÁT (1) ====================
  {
    id: HOME_HOTEL_ID,
    name: 'Greenview Hotel (Điểm xuất phát)',
    shortName: 'Greenview · 56 Khe Sanh',
    address: '56 Khe Sanh, Phường 10, TP. Đà Lạt',
    googleMapsQuery: '56 Khe Sanh, Phuong 10, Da Lat, Lam Dong',
    category: 'hotel',
    direction: 'hotel',
    activityKind: 'hotel',
    recommendedPeriod: 'morning',
    defaultActivityNote: 'Nhận xe máy & xuất phát từ khách sạn Greenview',
    isHotelOrigin: true,
    lat: 11.9356,
    lng: 108.4622,
    elevationM: 1515,
    durationMin: 0,
    bestTime: 'Điểm xuất phát & nghỉ ngơi mỗi ngày',
    ticketInfo: 'Khách sạn lưu trú 3N2Đ',
    estimatedCostVnd: 0,
    description:
      'Điểm gốc xuất phát cho toàn bộ lịch trình xe máy 3N2Đ và 4 hướng Đông – Tây – Nam – Bắc. Rất gần In The Forest (31D Khe Sanh), Đông Cafe (08 Yên Thế) và Dinh I.',
    highlights: ['56 Khe Sanh, P.10', 'Gần trục Đông & Nam', 'Khứ hồi về KS mỗi tối'],
    modelType: 'hotel',
  },

  // ==================== ĐỊA ĐIỂM ĐI (7) ====================
  {
    id: 'tuong-hoa-dong-da',
    name: 'Tường Hoa (Hẻm 63 Đống Đa)',
    shortName: 'Tường Hoa Đống Đa',
    address: 'Hẻm 63 Đống Đa, Phường 3, Đà Lạt',
    googleMapsQuery: 'Hem 63 Dong Da, Phuong 3, Da Lat',
    category: 'visit',
    direction: 'south',
    activityKind: 'experience',
    recommendedPeriod: 'morning',
    defaultActivityNote: 'Check-in con hẻm tường hoa đầy màu sắc dưới nắng sớm',
    lat: 11.9255,
    lng: 108.4435,
    elevationM: 1556,
    durationMin: 35,
    bestTime: '07:30 – 10:00 (nắng đẹp, ít người)',
    ticketInfo: 'Miễn phí chụp ảnh',
    estimatedCostVnd: 0,
    description:
      'Góc hẻm 63 Đống Đa nổi tiếng với bức tường hoa leo rực rỡ theo mùa, nằm ngay trên đường lên Đồi Robin và Tháp Truyền Hình.',
    highlights: ['Check-in tường hoa', 'Gần Tháp Truyền Hình', 'Dễ đi từ Khe Sanh'],
    modelType: 'flower_wall',
  },
  {
    id: 'dinh-1',
    name: 'Dinh I Bảo Đại',
    shortName: 'Dinh I',
    address: '01 Trần Quang Diệu, Phường 10, Đà Lạt',
    googleMapsQuery: 'Dinh 1 Bao Dai, 1 Tran Quang Dieu, Da Lat',
    category: 'visit',
    direction: 'east',
    activityKind: 'heritage',
    recommendedPeriod: 'noon',
    defaultActivityNote: 'Dạo hàng cây cổ thụ dẫn lối & tham quan biệt điện hoàng gia vàng cổ',
    lat: 11.9318,
    lng: 108.4775,
    elevationM: 1550,
    durationMin: 60,
    bestTime: '08:30 – 15:30',
    ticketInfo: 'Xem tình trạng mở cửa / vé ~50.000đ–90.000đ',
    estimatedCostVnd: 70000,
    description:
      'Tòa dinh thự Pháp cổ đẹp nhất trong ba dinh Bảo Đại nằm giữa đồi thông Trần Quang Diệu, chỉ cách Greenview Hotel khoảng 1.8 km về phía Đông.',
    highlights: ['Hàng cây đại thụ', 'Kiến trúc Pháp vàng', 'Cách KS 5–7 phút xe'],
    modelType: 'palace',
  },
  {
    id: 'dinh-3',
    name: 'Dinh III Bảo Đại',
    shortName: 'Dinh III',
    address: '01 Triệu Việt Vương, Phường 4, Đà Lạt',
    googleMapsQuery: 'Dinh 3 Bao Dai, 1 Trieu Viet Vuong, Da Lat',
    category: 'visit',
    direction: 'west',
    activityKind: 'heritage',
    recommendedPeriod: 'afternoon',
    defaultActivityNote: 'Khám phá biệt điện mùa hè Art Deco & vườn thông Ái Ân',
    lat: 11.9301,
    lng: 108.4295,
    elevationM: 1538,
    durationMin: 50,
    bestTime: '14:00 – 16:30',
    ticketInfo: '40.000đ/người lớn',
    estimatedCostVnd: 40000,
    description:
      'Biệt điện mùa hè phong cách Art Deco giữa đồi thông Ái Ân phía Tây Nam trung tâm, rất thuận tuyến kết hợp Hồ Tuyền Lâm và 41 Yết Kiêu.',
    highlights: ['Nội thất nguyên bản', 'Đồi thông Ái Ân', 'Tiện nối Hồ Tuyền Lâm'],
    modelType: 'palace',
  },
  {
    id: 'ho-xuan-huong',
    name: 'Hồ Xuân Hương (Bờ Nam Trần Quốc Toản)',
    shortName: 'Hồ Xuân Hương',
    address: 'Đường Trần Quốc Toản, Phường 1, Đà Lạt',
    googleMapsQuery: 'Ho Xuan Huong, Tran Quoc Toan, Da Lat',
    category: 'visit',
    direction: 'center',
    activityKind: 'nature',
    recommendedPeriod: 'afternoon',
    defaultActivityNote: 'Chạy xe máy vòng hồ đón gió & ngắm hoàng hôn soi mặt nước',
    lat: 11.9403,
    lng: 108.4455,
    elevationM: 1479,
    durationMin: 50,
    bestTime: '06:30 – 08:30 & 16:30 – 18:00',
    ticketInfo: 'Miễn phí dạo hồ',
    estimatedCostVnd: 20000,
    description:
      'Mặt hồ hình trăng lưỡi liềm ngay trái tim Đà Lạt, lý tưởng cho những vòng xe máy đón sương sớm hoặc buổi chiều lộng gió.',
    highlights: ['Vòng hồ 5km thơ mộng', 'Trung tâm nối 4 hướng', 'Hoàng hôn tuyệt đẹp'],
    modelType: 'lake',
  },
  {
    id: 'ho-tuyen-lam',
    name: 'Hồ Tuyền Lâm (Bến Thuyền Bờ Đông)',
    shortName: 'Hồ Tuyền Lâm',
    address: 'Phường 3 – Phường 4, TP. Đà Lạt',
    googleMapsQuery: 'Ben thuyen Ho Tuyen Lam, Da Lat',
    category: 'visit',
    direction: 'south',
    activityKind: 'nature',
    recommendedPeriod: 'afternoon',
    defaultActivityNote: 'Chạy xe ven hồ ngắm rừng thông xanh ngọc, nghỉ trưa / chèo SUP',
    lat: 11.9048,
    lng: 108.4374,
    elevationM: 1404,
    durationMin: 80,
    bestTime: '13:30 – 16:30',
    ticketInfo: 'Miễn phí (chèo SUP ~250.000đ)',
    estimatedCostVnd: 100000,
    description:
      'Mặt hồ xanh ngọc lớn nhất vùng phía Nam Đà Lạt được ôm trọn bởi rừng thông bạt ngàn — cực kỳ thư giãn để dạo xe máy và ngắm cảnh.',
    highlights: ['Cung đường ven hồ', 'Chèo SUP / chụp ảnh', 'Không khí trong lành'],
    modelType: 'lake',
  },
  {
    id: 'thap-truyen-hinh',
    name: 'Tháp Truyền Hình Đà Lạt',
    shortName: 'Tháp Truyền Hình',
    address: 'Đường Đống Đa (Đồi Robin), Phường 3, Đà Lạt',
    googleMapsQuery: 'Thap Truyen Hinh Lam Dong, Dong Da, Da Lat',
    category: 'visit',
    direction: 'south',
    activityKind: 'experience',
    recommendedPeriod: 'morning',
    defaultActivityNote: 'Ngắm tháp cao 98,5m trên đỉnh Đồi Robin & toàn cảnh phố núi',
    lat: 11.9218,
    lng: 108.4408,
    elevationM: 1578,
    durationMin: 35,
    bestTime: '08:00 – 10:30 & 16:30 – 17:30',
    ticketInfo: 'Miễn phí (chụp từ điểm công cộng)',
    estimatedCostVnd: 0,
    description:
      'Ngọn tháp phát thanh truyền hình cao 98,5m nổi bật trên đồi Đống Đa – Đồi Robin, chỉ cách Tường Hoa Hẻm 63 Đống Đa vài phút chạy xe.',
    highlights: ['Tháp cao 98,5m', 'View từ đường Đống Đa', 'Sát Hẻm 63 Đống Đa'],
    modelType: 'tv_tower',
  },
  {
    id: 'a-little-da-lat',
    name: 'A Little Đà Lạt',
    shortName: 'A Little Đà Lạt',
    address: '38 Nguyễn Văn Trỗi, Phường 1, Đà Lạt',
    googleMapsQuery: '38 Nguyen Van Troi, Phuong 1, Da Lat',
    category: 'visit',
    direction: 'west',
    activityKind: 'experience',
    recommendedPeriod: 'afternoon',
    defaultActivityNote: 'Ghé không gian nhỏ xinh & mua quà lưu niệm phố Nguyễn Văn Trỗi',
    lat: 11.9464,
    lng: 108.4342,
    elevationM: 1492,
    durationMin: 45,
    bestTime: '10:00 – 17:30',
    ticketInfo: 'Tham quan / mua sắm tùy nhu cầu',
    estimatedCostVnd: 80000,
    description:
      'Góc nhỏ xinh xắn ngay trục trung tâm Nguyễn Văn Trỗi, rất tiện kết hợp sau bữa trưa ở Đặng Thùy Trâm hoặc trước khi sang Khu Hòa Bình ăn Sữa Kem Brazil.',
    highlights: ['38 Nguyễn Văn Trỗi', 'Gần Khu Hòa Bình', 'Check-in & quà lưu niệm'],
    modelType: 'boutique',
  },

  // ==================== ĐỊA ĐIỂM ĂN (4) ====================
  {
    id: 'banh-can-41-yet-kieu',
    name: 'Bánh Căn 41 Yết Kiêu',
    shortName: 'Bánh Căn 41 Yết Kiêu',
    address: '41 Yết Kiêu, Phường 5, Đà Lạt',
    googleMapsQuery: 'Banh Can 41 Yet Kieu, Da Lat',
    category: 'eat',
    direction: 'west',
    activityKind: 'food',
    recommendedPeriod: 'morning',
    defaultActivityNote: 'Thưởng thức bánh căn nóng giòn trứng lòng đào & chén xíu mại cay',
    lat: 11.9395,
    lng: 108.4238,
    elevationM: 1476,
    durationMin: 45,
    bestTime: '06:30 – 13:00 (quán bán sáng & trưa)',
    ticketInfo: '35.000đ – 55.000đ/phần',
    estimatedCostVnd: 50000,
    description:
      'Quán bánh căn & bánh mì xíu mại lâu đời trên đường Yết Kiêu, nổi bật với vỏ bánh giòn rụm ăn kèm xíu mại nóng hổi và chả Huế.',
    highlights: ['Bánh căn lòng đào', 'Nước lèo xíu mại', 'Mở 06:30 – 13:00'],
    modelType: 'food_street',
  },
  {
    id: 'banh-mi-xiu-mai-ri-79',
    name: 'Bánh Mì Xíu Mại Ri 79',
    shortName: 'Ri 79 (02 Thông Thiên Học)',
    address: '02 Thông Thiên Học, Phường 2, Đà Lạt',
    googleMapsQuery: 'Banh Mi Xiu Mai Ri 79, Thong Thien Hoc, Da Lat',
    category: 'eat',
    direction: 'north',
    activityKind: 'food',
    recommendedPeriod: 'morning',
    defaultActivityNote: 'Ăn sáng bánh mì giòn chấm chén xíu mại nóng hổi đậm vị',
    lat: 11.9538,
    lng: 108.4408,
    elevationM: 1502,
    durationMin: 40,
    bestTime: '06:30 – 11:00 (nên đi sớm)',
    ticketInfo: '25.000đ – 35.000đ/chén',
    estimatedCostVnd: 35000,
    description:
      'Quán bánh mì xíu mại bình dân trứ danh khu Thông Thiên Học, nước súp ninh xương ngọt thanh, viên xíu mại mềm thơm ăn cùng sa tế cay nhẹ.',
    highlights: ['Xíu mại nước súp nóng', 'Giá bình dân', 'Cực hợp ăn sáng'],
    modelType: 'food_street',
  },
  {
    id: 'banh-uot-long-ga-ha-phuong',
    name: 'Bánh Ướt Lòng Gà Hà Phương',
    shortName: 'Hà Phương (Đặng Thùy Trâm)',
    address: 'Lô F5 Đặng Thùy Trâm, TP. Đà Lạt',
    googleMapsQuery: 'Banh uot long ga Ha Phuong, Dang Thuy Tram, Da Lat',
    category: 'eat',
    direction: 'north',
    activityKind: 'food',
    recommendedPeriod: 'noon',
    defaultActivityNote: 'Ăn trưa bánh ướt nóng dẻo trộn gà xé, lòng gà & nước mắm chua ngọt',
    lat: 11.9508,
    lng: 108.4368,
    elevationM: 1495,
    durationMin: 50,
    bestTime: '11:00 – 14:00 & 16:30 – 19:30',
    ticketInfo: '30.000đ – 50.000đ/tô',
    estimatedCostVnd: 50000,
    description:
      'Địa chỉ quen thuộc để thưởng thức bánh ướt lòng gà chuẩn vị Đà Lạt tại Lô F5 Đặng Thùy Trâm — ngay giữa Ri 79 và A Little Đà Lạt.',
    highlights: ['Bánh ướt mềm dẻo', 'Gà xé & lòng gà tươi', 'Rất tiện đường Bắc'],
    modelType: 'food_street',
  },
  {
    id: 'sua-kem-brazil',
    name: 'Sữa Kem Brazil (09 Khu Hòa Bình)',
    shortName: 'Sữa Kem Brazil',
    address: '09 Khu Hòa Bình, Phường 1, Đà Lạt',
    googleMapsQuery: '09 Khu Hoa Binh, Phuong 1, Da Lat',
    category: 'eat',
    direction: 'center',
    activityKind: 'nightlife',
    recommendedPeriod: 'evening',
    defaultActivityNote: 'Ăn kem bơ / sữa nóng béo ngậy & dạo phố Khu Hòa Bình về đêm',
    lat: 11.9434,
    lng: 108.4340,
    elevationM: 1488,
    durationMin: 50,
    bestTime: '17:30 – 21:30',
    ticketInfo: '25.000đ – 50.000đ/ly',
    estimatedCostVnd: 45000,
    description:
      'Điểm dừng tráng miệng & ăn tối nhẹ ngay trung tâm Khu Hòa Bình nhộn nhịp, cực hợp kết thúc ngày giữa không khí se lạnh ban đêm Đà Lạt.',
    highlights: ['09 Khu Hòa Bình', 'Sữa & kem mát lạnh', 'Ngay trung tâm đêm'],
    modelType: 'food_street',
  },

  // ==================== ĐỊA ĐIỂM UỐNG (4) ====================
  {
    id: 'tui-mo-to',
    name: 'Tiệm Cà Phê Túi Mơ To',
    shortName: 'Túi Mơ To',
    address: '31 Phan Sào Nam, Phường 11, Đà Lạt',
    googleMapsQuery: 'Tiem ca phe Tui Mo To, 31 Sao Nam, Da Lat',
    category: 'drink',
    direction: 'east',
    activityKind: 'cafe',
    recommendedPeriod: 'afternoon',
    defaultActivityNote: 'Thưởng trà/cà phê giữa vườn cúc họa mi & nhà kính đón nắng chiều',
    lat: 11.9462,
    lng: 108.4812,
    elevationM: 1542,
    durationMin: 60,
    bestTime: '15:00 – 17:30',
    ticketInfo: '55.000đ – 80.000đ/món',
    estimatedCostVnd: 75000,
    description:
      'Tiệm cà phê gỗ & nhà kính nổi tiếng tại hẻm 31 Sào Nam với vườn cúc họa mi trắng và góc nhìn thoáng đãng về thung lũng phía Đông.',
    highlights: ['31 Phan Sào Nam', 'Vườn cúc họa mi', 'Gần Cheo Veooo'],
    modelType: 'cafe_terrace',
  },
  {
    id: 'cheo-veooo',
    name: 'Tiệm Cà Phê Cheo Veooo',
    shortName: 'Cheo Veooo',
    address: '116 Hùng Vương (Hẻm Dã Chiến), P.11, Đà Lạt',
    googleMapsQuery: 'Tiem ca phe Cheo Veooo, 116 Hung Vuong, Da Lat',
    category: 'drink',
    direction: 'east',
    activityKind: 'cafe',
    recommendedPeriod: 'afternoon',
    defaultActivityNote: 'Ngồi hiên gỗ cheo leo săn hoàng hôn thung lũng đèn phía Đông',
    lat: 11.9438,
    lng: 108.4855,
    elevationM: 1548,
    durationMin: 65,
    bestTime: '16:15 – 18:15 (giờ vàng)',
    ticketInfo: '35.000đ – 65.000đ/món',
    estimatedCostVnd: 60000,
    description:
      'Ngôi nhà gỗ mộc mạc nằm sâu trong hẻm Dã Chiến 116 Hùng Vương, lý tưởng để nhâm nhi cà phê nóng ngắm hoàng hôn buông dần xuống rừng thông.',
    highlights: ['View hoàng hôn đỉnh', 'Không gian gỗ 90s', 'Tiện nối Túi Mơ To'],
    modelType: 'cafe_terrace',
  },
  {
    id: 'in-the-forest',
    name: 'In The Forest',
    shortName: 'In The Forest',
    address: '31D Khe Sanh, Phường 10, Đà Lạt',
    googleMapsQuery: 'In The Forest, 31D Khe Sanh, Da Lat',
    category: 'drink',
    direction: 'east',
    activityKind: 'cafe',
    recommendedPeriod: 'morning',
    defaultActivityNote: 'Nhâm nhi cà phê muối giữa góc vườn gỗ & hoa cúc ngay sát khách sạn',
    lat: 11.9364,
    lng: 108.4602,
    elevationM: 1512,
    durationMin: 55,
    bestTime: '08:00 – 10:30',
    ticketInfo: '35.000đ – 60.000đ/món',
    estimatedCostVnd: 55000,
    description:
      'Quán cà phê xanh mát tông gỗ ở 31D Khe Sanh — chỉ cách Greenview Hotel (56 Khe Sanh) chừng 250m đi xe/bộ, mở đầu buổi sáng cực chill.',
    highlights: ['Sát Greenview Hotel', 'Cà phê muối & trà trái cây', 'Góc gương ngoài trời'],
    modelType: 'cafe_terrace',
  },
  {
    id: 'dong-cafe',
    name: 'Đông Cafe',
    shortName: 'Đông Cafe',
    address: '08 Yên Thế, Phường 10, Đà Lạt',
    googleMapsQuery: 'Dong Cafe, 08 Yen The, Da Lat',
    category: 'drink',
    direction: 'south',
    activityKind: 'cafe',
    recommendedPeriod: 'evening',
    defaultActivityNote: 'Uống trà nóng yên tĩnh buổi tối ngay gần đường Khe Sanh về KS',
    lat: 11.9340,
    lng: 108.4648,
    elevationM: 1522,
    durationMin: 55,
    bestTime: '08:00 – 21:00',
    ticketInfo: '35.000đ – 65.000đ/món',
    estimatedCostVnd: 55000,
    description:
      'Không gian cà phê ấm cúng ngay tại 08 Yên Thế sát đồi Khe Sanh, cách Greenview Hotel chỉ ~350m — cực tiện ghé thư giãn buổi tối hoặc sáng sớm.',
    highlights: ['08 Yên Thế, P.10', 'Cách KS 350m', 'Ấm áp, yên tĩnh'],
    modelType: 'cafe_terrace',
  },
];

export const LANDMARK_MAP: Record<string, Landmark> = Object.fromEntries(
  DALAT_LANDMARKS.map((l) => [l.id, l])
);

/**
 * 3N2Đ Master Motorbike Plan + 4 Cardinal Direction Loops.
 * Strictly built from Greenview Hotel (56 Khe Sanh) + the user's EXACT 15 locations.
 * Across Day 1 + Day 2 + Day 3, ALL 15 places are covered with alternating Đi ↔ Ăn ↔ Uống.
 */
export const PRESET_ROADMAPS: PresetRoadmap[] = [
  // ==================== 3 NGÀY 2 ĐÊM ====================
  {
    id: '3n2d-day1',
    group: '3n2d',
    badge: 'Ngày 1',
    dayLabel: 'Ngày 1 · Trung tâm & Hướng Đông',
    title: 'Ngày 1 · Hồ & Đông',
    subtitle: 'Hồ Xuân Hương → Ri 79 → Dinh I → Hà Phương → Túi Mơ To → Cheo Veooo → Sữa Kem Brazil',
    mode: 'motorbike',
    startMinutes: 7 * 60 + 30,
    stopIds: [
      HOME_HOTEL_ID,
      'ho-xuan-huong',
      'banh-mi-xiu-mai-ri-79',
      'dinh-1',
      'banh-uot-long-ga-ha-phuong',
      'tui-mo-to',
      'cheo-veooo',
      'sua-kem-brazil',
    ],
    stopNotes: {
      'ho-xuan-huong': { period: 'morning', note: '[Đi] Dạo xe vòng bờ Hồ Xuân Hương đón nắng sớm' },
      'banh-mi-xiu-mai-ri-79': { period: 'morning', note: '[Ăn] Ăn sáng bánh mì xíu mại Ri 79 nóng hổi' },
      'dinh-1': { period: 'noon', note: '[Đi] Tham quan Dinh I Bảo Đại mát rượi dưới rừng thông' },
      'banh-uot-long-ga-ha-phuong': { period: 'noon', note: '[Ăn] Ăn trưa bánh ướt lòng gà Hà Phương' },
      'tui-mo-to': { period: 'afternoon', note: '[Uống] Thưởng trà chiều giữa vườn cúc họa mi' },
      'cheo-veooo': { period: 'afternoon', note: '[Uống] Ngồi hiên gỗ Cheo Veooo đón hoàng hôn Đông' },
      'sua-kem-brazil': { period: 'evening', note: '[Ăn tối nhẹ] Sữa kem Brazil & dạo Khu Hòa Bình' },
    },
  },
  {
    id: '3n2d-day2',
    group: '3n2d',
    badge: 'Ngày 2',
    dayLabel: 'Ngày 2 · Hướng Nam & Tây',
    title: 'Ngày 2 · Nam & Tây',
    subtitle: 'In The Forest → Tháp TH → Tường Hoa → Bánh căn 41 → Tuyền Lâm → Dinh III → Đông Cafe',
    mode: 'motorbike',
    startMinutes: 7 * 60 + 30,
    stopIds: [
      HOME_HOTEL_ID,
      'in-the-forest',
      'thap-truyen-hinh',
      'tuong-hoa-dong-da',
      'banh-can-41-yet-kieu',
      'ho-tuyen-lam',
      'dinh-3',
      'dong-cafe',
    ],
    stopNotes: {
      'in-the-forest': { period: 'morning', note: '[Uống] Cà phê muối sáng sát KS tại 31D Khe Sanh' },
      'thap-truyen-hinh': { period: 'morning', note: '[Đi] Check-in Tháp Truyền Hình 98,5m Đồi Robin' },
      'tuong-hoa-dong-da': { period: 'morning', note: '[Đi] Chụp ảnh Tường Hoa Hẻm 63 Đống Đa' },
      'banh-can-41-yet-kieu': { period: 'noon', note: '[Ăn] Ăn trưa Bánh căn 41 Yết Kiêu (bán tới 13h)' },
      'ho-tuyen-lam': { period: 'afternoon', note: '[Đi] Dạo xe ven Hồ Tuyền Lâm xanh ngọc & nghỉ trưa' },
      'dinh-3': { period: 'afternoon', note: '[Đi] Tản bộ Dinh III Bảo Đại dưới nắng chiều' },
      'dong-cafe': { period: 'evening', note: '[Uống] Trà nóng chill tối tại 08 Yên Thế sát KS' },
    },
  },
  {
    id: '3n2d-day3',
    group: '3n2d',
    badge: 'Ngày 3',
    dayLabel: 'Ngày 3 · Trung Tâm & Thong thả',
    title: 'Ngày 3 · Trung tâm',
    subtitle: 'Hồ Xuân Hương → Ri 79 → Hà Phương → A Little Đà Lạt → Đông Cafe → Sữa Kem Brazil',
    mode: 'motorbike',
    startMinutes: 7 * 60 + 30,
    stopIds: [
      HOME_HOTEL_ID,
      'ho-xuan-huong',
      'banh-mi-xiu-mai-ri-79',
      'banh-uot-long-ga-ha-phuong',
      'a-little-da-lat',
      'in-the-forest',
      'sua-kem-brazil',
    ],
    stopNotes: {
      'ho-xuan-huong': { period: 'morning', note: '[Đi] Vòng xe máy quanh Hồ Xuân Hương đón sương' },
      'banh-mi-xiu-mai-ri-79': { period: 'morning', note: '[Ăn] Bữa sáng nóng hổi 02 Thông Thiên Học' },
      'banh-uot-long-ga-ha-phuong': { period: 'noon', note: '[Ăn] Bánh ướt lòng gà Hà Phương trước giờ chiều' },
      'a-little-da-lat': { period: 'afternoon', note: '[Đi] Check-in & chọn quà ở 38 Nguyễn Văn Trỗi' },
      'in-the-forest': { period: 'afternoon', note: '[Uống] Cà phê thư giãn chiều tại 31D Khe Sanh' },
      'sua-kem-brazil': { period: 'evening', note: '[Ăn] Ly sữa/kem tối ở 09 Khu Hòa Bình trước khi về' },
    },
  },

  // ==================== 4 HƯỚNG ĐÔNG · TÂY · NAM · BẮC ====================
  {
    id: 'dir-east',
    group: 'direction',
    badge: 'Đông',
    title: '🧭 Hướng Đông',
    subtitle: 'In The Forest → Dinh I → Ri 79 → Túi Mơ To → Cheo Veooo → Đông Cafe',
    mode: 'motorbike',
    startMinutes: 7 * 60 + 30,
    stopIds: [
      HOME_HOTEL_ID,
      'in-the-forest',
      'dinh-1',
      'banh-mi-xiu-mai-ri-79',
      'tui-mo-to',
      'cheo-veooo',
      'dong-cafe',
    ],
    stopNotes: {
      'in-the-forest': { period: 'morning', note: '[Uống] Cà phê sáng tại 31D Khe Sanh (sát KS)' },
      'dinh-1': { period: 'morning', note: '[Đi] Tham quan Dinh I Bảo Đại (01 Trần Quang Diệu)' },
      'banh-mi-xiu-mai-ri-79': { period: 'noon', note: '[Ăn] Ghé Ri 79 ăn xíu mại nóng nạp năng lượng' },
      'tui-mo-to': { period: 'afternoon', note: '[Uống] Trà chiều tại 31 Phan Sào Nam' },
      'cheo-veooo': { period: 'afternoon', note: '[Uống] Săn hoàng hôn tại 116 Hùng Vương' },
      'dong-cafe': { period: 'evening', note: '[Uống] Chill tối ấm cúng tại 08 Yên Thế gần KS' },
    },
  },
  {
    id: 'dir-west',
    group: 'direction',
    badge: 'Tây',
    title: '🧭 Hướng Tây',
    subtitle: 'Bánh căn 41 Yết Kiêu → Dinh III → Hà Phương → A Little Đà Lạt → Sữa Kem Brazil',
    mode: 'motorbike',
    startMinutes: 7 * 60 + 30,
    stopIds: [
      HOME_HOTEL_ID,
      'banh-can-41-yet-kieu',
      'dinh-3',
      'banh-uot-long-ga-ha-phuong',
      'a-little-da-lat',
      'ho-xuan-huong',
      'sua-kem-brazil',
    ],
    stopNotes: {
      'banh-can-41-yet-kieu': { period: 'morning', note: '[Ăn] Ăn sáng bánh căn giòn rụm 41 Yết Kiêu' },
      'dinh-3': { period: 'morning', note: '[Đi] Tham quan Dinh III Bảo Đại đồi thông Tây' },
      'banh-uot-long-ga-ha-phuong': { period: 'noon', note: '[Ăn] Ăn trưa bánh ướt lòng gà Hà Phương' },
      'a-little-da-lat': { period: 'afternoon', note: '[Đi] Dạo A Little Đà Lạt (38 Nguyễn Văn Trỗi)' },
      'ho-xuan-huong': { period: 'afternoon', note: '[Đi] Chạy xe ngắm hoàng hôn Hồ Xuân Hương' },
      'sua-kem-brazil': { period: 'evening', note: '[Ăn] Thưởng thức sữa kem Brazil (09 Khu Hòa Bình)' },
    },
  },
  {
    id: 'dir-south',
    group: 'direction',
    badge: 'Nam',
    title: '🧭 Hướng Nam',
    subtitle: 'Đông Cafe → Tường Hoa → Tháp TH → Bánh căn 41 → Tuyền Lâm → Dinh III → Sữa Kem',
    mode: 'motorbike',
    startMinutes: 7 * 60 + 30,
    stopIds: [
      HOME_HOTEL_ID,
      'dong-cafe',
      'tuong-hoa-dong-da',
      'thap-truyen-hinh',
      'banh-can-41-yet-kieu',
      'ho-tuyen-lam',
      'dinh-3',
      'sua-kem-brazil',
    ],
    stopNotes: {
      'dong-cafe': { period: 'morning', note: '[Uống] Cà phê sáng yên tĩnh tại 08 Yên Thế' },
      'tuong-hoa-dong-da': { period: 'morning', note: '[Đi] Check-in Tường Hoa Hẻm 63 Đống Đa' },
      'thap-truyen-hinh': { period: 'morning', note: '[Đi] Ngắm Tháp Truyền Hình trên Đồi Robin' },
      'banh-can-41-yet-kieu': { period: 'noon', note: '[Ăn] Ăn trưa sớm tại 41 Yết Kiêu (tới 13h)' },
      'ho-tuyen-lam': { period: 'afternoon', note: '[Đi] Dạo xe & thư giãn mặt Hồ Tuyền Lâm' },
      'dinh-3': { period: 'afternoon', note: '[Đi] Ghé Dinh III Bảo Đại trên đường về trung tâm' },
      'sua-kem-brazil': { period: 'evening', note: '[Ăn] Sữa kem Brazil 09 Khu Hòa Bình về tối' },
    },
  },
  {
    id: 'dir-north',
    group: 'direction',
    badge: 'Bắc',
    title: '🧭 Hướng Bắc',
    subtitle: 'Ri 79 → Hồ Xuân Hương → Hà Phương → A Little Đà Lạt → Túi Mơ To → Sữa Kem',
    mode: 'motorbike',
    startMinutes: 7 * 60 + 30,
    stopIds: [
      HOME_HOTEL_ID,
      'banh-mi-xiu-mai-ri-79',
      'ho-xuan-huong',
      'banh-uot-long-ga-ha-phuong',
      'a-little-da-lat',
      'tui-mo-to',
      'sua-kem-brazil',
    ],
    stopNotes: {
      'banh-mi-xiu-mai-ri-79': { period: 'morning', note: '[Ăn] Ăn sáng bánh mì xíu mại Ri 79 nóng hổi' },
      'ho-xuan-huong': { period: 'morning', note: '[Đi] Vòng xe đón gió bờ Hồ Xuân Hương' },
      'banh-uot-long-ga-ha-phuong': { period: 'noon', note: '[Ăn] Ăn trưa bánh ướt lòng gà Hà Phương' },
      'a-little-da-lat': { period: 'afternoon', note: '[Đi] Ghé 38 Nguyễn Văn Trỗi chụp ảnh, mua quà' },
      'tui-mo-to': { period: 'afternoon', note: '[Uống] Cà phê chiều giữa vườn cúc họa mi' },
      'sua-kem-brazil': { period: 'evening', note: '[Ăn] Sữa kem Brazil (09 Khu Hòa Bình) buổi tối' },
    },
  },
];
