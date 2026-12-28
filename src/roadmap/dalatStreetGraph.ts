import {
  DALAT_LAKES,
  getLakeAtLatLng,
  getLakeDistanceDeg,
  haversineKm,
} from '../data/dalatGeodata';
import { Landmark } from '../types';

interface GraphNode {
  id: string;
  lat: number;
  lng: number;
}

/**
 * Real Đà Lạt street intersection & shoreline graph.
 * Every edge traces strictly on dry land (outside Hồ Xuân Hương, Hồ Tuyền Lâm, and Hồ Than Thở)
 * so motorbike/car routes wrap authentically around lakes instead of cutting across water.
 */
const GRAPH_NODES: GraphNode[] = [
  // East: Khe Sanh · Yên Thế · Hùng Vương · Trần Quang Diệu · Sào Nam
  { id: 'greenview', lat: 11.9356, lng: 108.4622 },
  { id: 'in_forest', lat: 11.9364, lng: 108.4602 },
  { id: 'khe_sanh_west', lat: 11.9377, lng: 108.4555 },
  { id: 'dong_cafe', lat: 11.9340, lng: 108.4648 },
  { id: 'dinh_1', lat: 11.9318, lng: 108.4775 },
  { id: 'tqd_mid', lat: 11.9365, lng: 108.4698 },
  { id: 'hung_vuong_1', lat: 11.9396, lng: 108.4628 },
  { id: 'hung_vuong_2', lat: 11.9422, lng: 108.4702 },
  { id: 'hung_vuong_3', lat: 11.9442, lng: 108.4778 },
  { id: 'tui_mo_to', lat: 11.9462, lng: 108.4812 },
  { id: 'cheo_veooo', lat: 11.9438, lng: 108.4855 },

  // Hồ Xuân Hương Perimeter Loop (Trần Quốc Toản — strictly on shore!)
  { id: 'hxh_e_south', lat: 11.9376, lng: 108.4545 }, // Đầu Trần Hưng Đạo / 3/4
  { id: 'hxh_e_mid', lat: 11.9388, lng: 108.4584 },
  { id: 'hxh_e_north', lat: 11.9430, lng: 108.4580 },
  { id: 'hxh_ne', lat: 11.9468, lng: 108.4535 },
  { id: 'hxh_n_mid', lat: 11.9496, lng: 108.4465 },
  { id: 'hxh_nw', lat: 11.9496, lng: 108.4400 },
  { id: 'hxh_w', lat: 11.9466, lng: 108.4342 },
  { id: 'hxh_sw', lat: 11.9418, lng: 108.4340 },
  { id: 'hxh_s_west', lat: 11.9396, lng: 108.4388 },
  { id: 'ho_xuan_huong', lat: 11.9403, lng: 108.4455 }, // Bờ Nam / Quảng Trường – Thủy Tạ
  { id: 'hxh_s_east', lat: 11.9391, lng: 108.4512 },

  // North & Center streets
  { id: 'sua_kem_brazil', lat: 11.9434, lng: 108.4340 }, // 09 Khu Hòa Bình
  { id: 'cau_ong_dao', lat: 11.9422, lng: 108.4346 },
  { id: 'a_little', lat: 11.9464, lng: 108.4342 }, // 38 Nguyễn Văn Trỗi
  { id: 'ha_phuong', lat: 11.9508, lng: 108.4368 }, // Đặng Thùy Trâm
  { id: 'ri_79', lat: 11.9538, lng: 108.4408 }, // 02 Thông Thiên Học
  { id: 'nga_nam', lat: 11.9542, lng: 108.4458 }, // Ngã Năm Đại Học
  { id: 'yersin_east', lat: 11.9508, lng: 108.4590 }, // Yersin – Quang Trung
  { id: 'quang_trung_w', lat: 11.9548, lng: 108.4702 }, // Strictly west of Hồ Than Thở
  { id: 'than_tho_n', lat: 11.9642, lng: 108.4785 }, // Strictly north of Hồ Than Thở

  // West: Trần Phú · Yết Kiêu · Dinh III
  { id: 'tran_phu_mid', lat: 11.9368, lng: 108.4372 },
  { id: 'tran_phu_west', lat: 11.9355, lng: 108.4302 },
  { id: 'yet_kieu', lat: 11.9395, lng: 108.4238 }, // Bánh căn 41 Yết Kiêu
  { id: 'hoang_dieu_sw', lat: 11.9340, lng: 108.4265 },
  { id: 'dinh_3', lat: 11.9301, lng: 108.4295 },

  // South: Đường 3/4 · Đống Đa · Tháp Truyền Hình · Tuyền Lâm
  { id: 'ba_thang_tu_mid', lat: 11.9318, lng: 108.4488 },
  { id: 'tuong_hoa', lat: 11.9255, lng: 108.4435 }, // Hẻm 63 Đống Đa
  { id: 'thap_tv', lat: 11.9218, lng: 108.4408 }, // Tháp Truyền Hình
  { id: 'robin_south', lat: 11.9145, lng: 108.4418 },
  { id: 'trieu_vv_mid', lat: 11.9215, lng: 108.4310 },
  { id: 'tuyen_lam_gate', lat: 11.9112, lng: 108.4368 },
  { id: 'ho_tuyen_lam', lat: 11.9048, lng: 108.4374 }, // Bờ Đông bến thuyền Hồ Tuyền Lâm
];

const GRAPH_EDGES: Array<[string, string]> = [
  // Khe Sanh / Đông / Sào Nam
  ['greenview', 'in_forest'],
  ['in_forest', 'khe_sanh_west'],
  ['khe_sanh_west', 'hxh_e_south'],
  ['khe_sanh_west', 'hxh_e_mid'],
  ['greenview', 'dong_cafe'],
  ['dong_cafe', 'tqd_mid'],
  ['tqd_mid', 'dinh_1'],
  ['greenview', 'hung_vuong_1'],
  ['hung_vuong_1', 'tqd_mid'],
  ['hung_vuong_1', 'hung_vuong_2'],
  ['hung_vuong_1', 'hxh_e_north'],
  ['hung_vuong_2', 'hung_vuong_3'],
  ['hung_vuong_3', 'tui_mo_to'],
  ['hung_vuong_3', 'cheo_veooo'],
  ['tui_mo_to', 'cheo_veooo'],
  ['quang_trung_w', 'than_tho_n'],
  ['quang_trung_w', 'yersin_east'],
  ['yersin_east', 'hxh_ne'],
  ['yersin_east', 'hung_vuong_2'],

  // Hồ Xuân Hương Perimeter Loop (strictly encircles the lake!)
  ['hxh_e_south', 'hxh_e_mid'],
  ['hxh_e_mid', 'hxh_e_north'],
  ['hxh_e_north', 'hxh_ne'],
  ['hxh_ne', 'hxh_n_mid'],
  ['hxh_n_mid', 'hxh_nw'],
  ['hxh_nw', 'hxh_w'],
  ['hxh_w', 'cau_ong_dao'],
  ['cau_ong_dao', 'hxh_sw'],
  ['hxh_sw', 'hxh_s_west'],
  ['hxh_s_west', 'ho_xuan_huong'],
  ['ho_xuan_huong', 'hxh_s_east'],
  ['hxh_s_east', 'hxh_e_south'],

  // Center & North
  ['hxh_sw', 'sua_kem_brazil'],
  ['cau_ong_dao', 'sua_kem_brazil'],
  ['sua_kem_brazil', 'a_little'],
  ['hxh_w', 'a_little'],
  ['a_little', 'ha_phuong'],
  ['ha_phuong', 'ri_79'],
  ['ri_79', 'nga_nam'],
  ['ri_79', 'hxh_nw'],
  ['nga_nam', 'hxh_n_mid'],
  ['hxh_nw', 'ha_phuong'],

  // West
  ['hxh_s_west', 'tran_phu_mid'],
  ['sua_kem_brazil', 'tran_phu_mid'],
  ['tran_phu_mid', 'tran_phu_west'],
  ['cau_ong_dao', 'yet_kieu'],
  ['tran_phu_west', 'yet_kieu'],
  ['yet_kieu', 'hoang_dieu_sw'],
  ['hoang_dieu_sw', 'tran_phu_west'],
  ['hoang_dieu_sw', 'dinh_3'],
  ['tran_phu_west', 'dinh_3'],

  // South
  ['hxh_e_south', 'ba_thang_tu_mid'],
  ['khe_sanh_west', 'ba_thang_tu_mid'],
  ['ba_thang_tu_mid', 'tuong_hoa'],
  ['tuong_hoa', 'thap_tv'],
  ['thap_tv', 'robin_south'],
  ['robin_south', 'tuyen_lam_gate'],
  ['tuyen_lam_gate', 'ho_tuyen_lam'],
  ['dinh_3', 'trieu_vv_mid'],
  ['trieu_vv_mid', 'tuyen_lam_gate'],
  ['trieu_vv_mid', 'thap_tv'],
  ['tran_phu_mid', 'ba_thang_tu_mid'],
];

const LANDMARK_TO_NODE_ID: Record<string, string> = {
  'greenview-hotel': 'greenview',
  'tuong-hoa-dong-da': 'tuong_hoa',
  'dinh-1': 'dinh_1',
  'dinh-3': 'dinh_3',
  'ho-xuan-huong': 'ho_xuan_huong',
  'ho-tuyen-lam': 'ho_tuyen_lam',
  'thap-truyen-hinh': 'thap_tv',
  'a-little-da-lat': 'a_little',
  'banh-can-41-yet-kieu': 'yet_kieu',
  'banh-mi-xiu-mai-ri-79': 'ri_79',
  'banh-uot-long-ga-ha-phuong': 'ha_phuong',
  'sua-kem-brazil': 'sua_kem_brazil',
  'tui-mo-to': 'tui_mo_to',
  'cheo-veooo': 'cheo_veooo',
  'in-the-forest': 'in_forest',
  'dong-cafe': 'dong_cafe',
};

const NODE_MAP = new Map<string, GraphNode>(GRAPH_NODES.map((n) => [n.id, n]));
const ADJ = new Map<string, Array<{ to: string; cost: number }>>();
for (const n of GRAPH_NODES) ADJ.set(n.id, []);
for (const [a, b] of GRAPH_EDGES) {
  const na = NODE_MAP.get(a);
  const nb = NODE_MAP.get(b);
  if (!na || !nb) continue;
  const dist = haversineKm(na.lat, na.lng, nb.lat, nb.lng);
  ADJ.get(a)!.push({ to: b, cost: dist });
  ADJ.get(b)!.push({ to: a, cost: dist });
}

function getNearestNodeId(lat: number, lng: number): string {
  let best = GRAPH_NODES[0].id;
  let bestD = Infinity;
  for (const n of GRAPH_NODES) {
    const d = haversineKm(lat, lng, n.lat, n.lng);
    if (d < bestD) {
      bestD = d;
      best = n.id;
    }
  }
  return best;
}

/**
 * Safety net: if any interpolated point falls inside (or too close to) a lake polygon,
 * push it radially outward from that lake's centroid onto dry shoreline land.
 */
export function ensurePointOutsideLakes(lat: number, lng: number, marginDeg = 0.00055): [number, number] {
  let curLat = lat;
  let curLng = lng;
  for (let iter = 0; iter < 6; iter++) {
    const check = getLakeDistanceDeg(curLat, curLng);
    if (check.signedDist >= marginDeg) break;
    const lake = check.lake;
    let cLat = 0;
    let cLng = 0;
    for (const [pLat, pLng] of lake.points) {
      cLat += pLat;
      cLng += pLng;
    }
    cLat /= lake.points.length;
    cLng /= lake.points.length;
    let dLat = curLat - cLat;
    let dLng = curLng - cLng;
    const len = Math.hypot(dLat, dLng);
    if (len < 1e-6) {
      dLat = -1;
      dLng = 0;
    } else {
      dLat /= len;
      dLng /= len;
    }
    const push = Math.max(0.00045, marginDeg - check.signedDist + 0.00025);
    curLat += dLat * push;
    curLng += dLng * push;
  }
  // Double-check fallback against pointInPolygon directly
  if (getLakeAtLatLng(curLat, curLng)) {
    const lake = DALAT_LAKES.find((l) => getLakeAtLatLng(curLat, curLng)?.id === l.id);
    if (lake) {
      const closest = lake.points.reduce((best, p) =>
        Math.hypot(p[0] - curLat, p[1] - curLng) < Math.hypot(best[0] - curLat, best[1] - curLng) ? p : best
      );
      return [closest[0] + (closest[0] >= 11.94 ? -0.001 : 0.001), closest[1] + 0.001];
    }
  }
  return [curLat, curLng];
}

export function computePolylineDistanceKm(path: Array<[number, number]>): number {
  let km = 0;
  for (let i = 1; i < path.length; i++) {
    km += haversineKm(path[i - 1][0], path[i - 1][1], path[i][0], path[i][1]);
  }
  return Number(km.toFixed(2));
}

export function pathCrossesAnyLake(path: Array<[number, number]>): boolean {
  for (let i = 0; i < path.length; i++) {
    if (getLakeAtLatLng(path[i][0], path[i][1])) return true;
    if (i > 0) {
      const a = path[i - 1];
      const b = path[i];
      for (let s = 1; s <= 4; s++) {
        const t = s / 5;
        if (getLakeAtLatLng(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)) return true;
      }
    }
  }
  return false;
}

/**
 * Finds the shortest real Đà Lạt street path between two landmarks using Dijkstra
 * over the dry-land road network, then subdivides & validates every point stays outside water.
 */
export function findStreetPathLatLng(from: Landmark, to: Landmark): Array<[number, number]> {
  const startId = LANDMARK_TO_NODE_ID[from.id] ?? getNearestNodeId(from.lat, from.lng);
  const endId = LANDMARK_TO_NODE_ID[to.id] ?? getNearestNodeId(to.lat, to.lng);

  if (startId === endId) {
    return [ensurePointOutsideLakes(from.lat, from.lng), ensurePointOutsideLakes(to.lat, to.lng)];
  }

  // Dijkstra shortest path
  const dist = new Map<string, number>();
  const prev = new Map<string, string>();
  const unvisited = new Set<string>(GRAPH_NODES.map((n) => n.id));
  dist.set(startId, 0);

  while (unvisited.size > 0) {
    let u: string | null = null;
    let bestD = Infinity;
    for (const id of unvisited) {
      const d = dist.get(id) ?? Infinity;
      if (d < bestD) {
        bestD = d;
        u = id;
      }
    }
    if (!u || u === endId || !Number.isFinite(bestD)) break;
    unvisited.delete(u);

    for (const edge of ADJ.get(u) ?? []) {
      if (!unvisited.has(edge.to)) continue;
      const alt = bestD + edge.cost;
      if (alt < (dist.get(edge.to) ?? Infinity)) {
        dist.set(edge.to, alt);
        prev.set(edge.to, u);
      }
    }
  }

  const nodeSeq: string[] = [];
  let cur: string | undefined = endId;
  while (cur) {
    nodeSeq.unshift(cur);
    cur = prev.get(cur);
  }
  if (nodeSeq[0] !== startId) {
    return [ensurePointOutsideLakes(from.lat, from.lng), ensurePointOutsideLakes(to.lat, to.lng)];
  }

  const rawPoints: Array<[number, number]> = nodeSeq.map((id) => {
    const n = NODE_MAP.get(id)!;
    return [n.lat, n.lng];
  });
  rawPoints[0] = [from.lat, from.lng];
  rawPoints[rawPoints.length - 1] = [to.lat, to.lng];

  // Subdivide every segment (~75m) and ensure dry land throughout
  const dense: Array<[number, number]> = [];
  for (let i = 0; i < rawPoints.length - 1; i++) {
    const a = rawPoints[i];
    const b = rawPoints[i + 1];
    const segKm = haversineKm(a[0], a[1], b[0], b[1]);
    const steps = Math.max(2, Math.min(12, Math.ceil(segKm / 0.08)));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const lat = a[0] + (b[0] - a[0]) * t;
      const lng = a[1] + (b[1] - a[1]) * t;
      dense.push(ensurePointOutsideLakes(lat, lng));
    }
  }
  dense.push(ensurePointOutsideLakes(to.lat, to.lng));
  return dense;
}
