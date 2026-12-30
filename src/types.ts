export type LandmarkCategory = 'hotel' | 'visit' | 'eat' | 'drink';

export type TimeOfDay = 'dawn' | 'day' | 'sunset' | 'night';

export type TransportMode = 'motorbike' | 'car';

export type DayPeriod = 'origin' | 'morning' | 'noon' | 'afternoon' | 'evening';

export type CardinalDirection = 'hotel' | 'center' | 'east' | 'west' | 'south' | 'north';

export type ActivityKind =
  | 'hotel'
  | 'heritage'
  | 'nature'
  | 'food'
  | 'cafe'
  | 'experience'
  | 'nightlife';

export type MobileSheetMode = 'peek' | 'half' | 'full';
export type MobileTab = 'roadmap' | 'places' | 'map';

export type LandmarkModelType =
  | 'hotel'
  | 'palace'
  | 'lake'
  | 'tv_tower'
  | 'flower_wall'
  | 'boutique'
  | 'food_street'
  | 'cafe_terrace';

export interface Landmark {
  id: string;
  name: string;
  shortName: string;
  address: string;
  googleMapsQuery: string;
  category: LandmarkCategory;
  direction: CardinalDirection;
  activityKind: ActivityKind;
  recommendedPeriod: Exclude<DayPeriod, 'origin'>;
  defaultActivityNote: string;
  isHotelOrigin?: boolean;
  lat: number;
  lng: number;
  elevationM: number;
  durationMin: number;
  bestTime: string;
  ticketInfo: string;
  estimatedCostVnd: number;
  description: string;
  highlights: string[];
  modelType: LandmarkModelType;
}

export interface LakePolygon {
  id: string;
  name: string;
  waterLevelM: number;
  points: Array<[number, number]>;
}

export interface RoadPolyline {
  id: string;
  name: string;
  kind: 'highway' | 'urban' | 'alley' | 'railway';
  points: Array<[number, number]>;
}

export interface PresetStopNote {
  period: Exclude<DayPeriod, 'origin'>;
  note: string;
}

export interface PresetRoadmap {
  id: string;
  group: 'direction' | '3n2d';
  badge: string;
  dayLabel?: string;
  title: string;
  subtitle: string;
  mode: TransportMode;
  startMinutes: number;
  stopIds: string[];
  stopNotes: Record<string, PresetStopNote>;
}

export interface RoadmapLeg {
  fromId: string;
  toId: string;
  straightDistanceKm: number;
  distanceKm: number;
  travelMinutes: number;
  elevationDeltaM: number;
  elevationGainM: number;
  elevationLossM: number;
  waypointsWorld: Array<{ x: number; y: number; z: number }>;
}

export interface RoadmapStopSchedule {
  index: number;
  landmark: Landmark;
  period: DayPeriod;
  activityNote: string;
  arrivalMinutes: number;
  departureMinutes: number;
  arrivalLabel: string;
  departureLabel: string;
  legFromPrev: RoadmapLeg | null;
}

export interface ElevationSample {
  progress: number;
  distanceKm: number;
  elevationM: number;
  worldX: number;
  worldY: number;
  worldZ: number;
  stopId?: string;
  stopIndex?: number;
  stopName?: string;
}

export interface RoadmapSummary {
  stops: Landmark[];
  schedule: RoadmapStopSchedule[];
  legs: RoadmapLeg[];
  returnToHotelLeg: RoadmapLeg | null;
  totalDistanceKm: number;
  totalTravelMinutes: number;
  totalVisitMinutes: number;
  totalDurationMinutes: number;
  highestElevationM: number;
  highestStopName: string;
  lowestElevationM: number;
  lowestStopName: string;
  totalElevationGainM: number;
  estimatedCostVnd: number;
  mode: TransportMode;
  startMinutes: number;
  elevationProfile: ElevationSample[];
}

export interface ProjectedPinLabel {
  id: string;
  shortName: string;
  x: number;
  y: number;
  visible: boolean;
  category: LandmarkCategory;
  isHotel: boolean;
  stopIndex: number | null;
  isSelected: boolean;
  elevationM: number;
  distanceToCamera: number;
}

export interface ProjectedLegLabel {
  id: string;
  text: string;
  x: number;
  y: number;
  visible: boolean;
}

export type CameraInteractionMode = 'pan' | 'rotate';

export interface CameraTelemetry {
  azimuthDeg: number;
  pitchDeg: number;
  is2D: boolean;
  isFlipped180: boolean;
  isAutoRotate: boolean;
  interactionMode: CameraInteractionMode;
}
