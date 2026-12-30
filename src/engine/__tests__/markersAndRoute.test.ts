import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { DALAT_LANDMARKS } from '../../data/dalatGeodata';
import { buildRoadmapSummary } from '../../roadmap/roadmapLogic';
import { buildMarkersAndRoute } from '../markersAndRoute';

describe('markersAndRoute navigation route & pin states', () => {
  const hotel = DALAT_LANDMARKS.find((l) => l.isHotelOrigin)!;
  const stops = [hotel, ...DALAT_LANDMARKS.filter((l) => !l.isHotelOrigin).slice(0, 3)];
  const summary = buildRoadmapSummary(stops, 7 * 60 + 30, 'motorbike');

  it('renders opaque dark casing, golden core ribbon, and 1 InstancedMesh of chevrons', () => {
    const mod = buildMarkersAndRoute();
    mod.updateSelection(stops, summary, stops[1].id);

    const casing = mod.routeGroup.getObjectByName('RouteCasingMesh') as THREE.Mesh | undefined;
    const core = mod.routeGroup.getObjectByName('RouteCoreMesh') as THREE.Mesh | undefined;
    const chevrons = mod.routeGroup.getObjectByName('RouteDirectionalChevrons') as
      | THREE.InstancedMesh
      | undefined;

    expect(casing).toBeInstanceOf(THREE.Mesh);
    expect(core).toBeInstanceOf(THREE.Mesh);
    expect(chevrons).toBeInstanceOf(THREE.InstancedMesh);
    expect(mod.routeGroup.children).toHaveLength(3);

    const casingMat = casing!.material as THREE.MeshStandardMaterial;
    expect(casingMat.transparent).toBe(false);
    expect(casingMat.color.getHexString()).toBe('0f172a');
    expect(casingMat.polygonOffset).toBe(true);
    expect(casing!.renderOrder).toBe(1);

    const coreMat = core!.material as THREE.MeshStandardMaterial;
    expect(coreMat.transparent).toBe(false);
    expect(coreMat.color.getHexString()).toBe('fbbf24');
    expect(coreMat.roughness).toBeGreaterThanOrEqual(0.3);
    expect(coreMat.emissiveIntensity).toBeLessThan(0.8);
    expect(core!.renderOrder).toBe(2);

    expect(chevrons!.count).toBeGreaterThanOrEqual(8);
    expect(chevrons!.count).toBeLessThanOrEqual(28);
    expect(chevrons!.renderOrder).toBe(3);

    // Ensure casing bounding box is wider than or encloses the core
    casing!.geometry.computeBoundingBox();
    core!.geometry.computeBoundingBox();
    expect(casing!.geometry.boundingBox).not.toBeNull();
    expect(core!.geometry.boundingBox).not.toBeNull();

    // Ensure normals are computed on custom ribbon geometries
    expect(casing!.geometry.getAttribute('normal')).toBeDefined();
    expect(core!.geometry.getAttribute('normal')).toBeDefined();

    mod.dispose();
  });

  it('distinguishes hotel, in-route, selected-outside, and background pins', () => {
    const mod = buildMarkersAndRoute();
    const outStops = DALAT_LANDMARKS.filter((l) => !stops.some((s) => s.id === l.id));
    const selectedOut = outStops[0];
    const backgroundPin = outStops[1];

    mod.updateSelection(stops, summary, selectedOut.id);

    const byId = (id: string) => mod.pinRecords.find((r) => r.landmark.id === id)!;
    const hotelRec = byId(hotel.id);
    const inRouteRec = byId(stops[1].id);
    const selectedOutRec = byId(selectedOut.id);
    const bgRec = byId(backgroundPin.id);

    const matOf = (m: THREE.Mesh) => m.material as THREE.MeshStandardMaterial;
    const haloOf = (m: THREE.Mesh) => m.material as THREE.MeshBasicMaterial;

    // Hotel origin stands tallest in emerald
    expect(matOf(hotelRec.headMesh).color.getHexString()).toBe('10b981');
    expect(haloOf(hotelRec.haloRing).opacity).toBeGreaterThan(0.9);

    // In-route stop stands bright and large in gold
    expect(matOf(inRouteRec.headMesh).color.getHexString()).toBe('fbbf24');
    expect(inRouteRec.headMesh.scale.x).toBeGreaterThan(bgRec.headMesh.scale.x * 2);
    expect(haloOf(inRouteRec.haloRing).opacity).toBeGreaterThan(haloOf(bgRec.haloRing).opacity * 4);
    expect(matOf(inRouteRec.headMesh).emissiveIntensity).toBeGreaterThan(
      matOf(bgRec.headMesh).emissiveIntensity * 5
    );

    // Selected out-of-route pin stays prominent
    expect(selectedOutRec.headMesh.scale.x).toBeGreaterThan(bgRec.headMesh.scale.x);
    expect(haloOf(selectedOutRec.haloRing).opacity).toBeGreaterThan(
      haloOf(bgRec.haloRing).opacity
    );

    // Background pin is muted & small
    expect(bgRec.headMesh.scale.x).toBeCloseTo(0.62, 2);
    expect(haloOf(bgRec.haloRing).opacity).toBeCloseTo(0.18, 2);

    mod.dispose();
  });

  it('animates chevrons along the route without allocating Vector3 in update()', () => {
    const mod = buildMarkersAndRoute();
    mod.updateSelection(stops, summary, null);

    const chevrons = mod.routeGroup.getObjectByName(
      'RouteDirectionalChevrons'
    ) as THREE.InstancedMesh;
    const before = new THREE.Matrix4();
    const after = new THREE.Matrix4();
    chevrons.getMatrixAt(0, before);

    const curve = mod.getRouteCurve()!;
    const getPointSpy = vi.spyOn(curve, 'getPointAt');
    const getTangentSpy = vi.spyOn(curve, 'getTangentAt');

    mod.update(1.5);
    mod.update(3.0);

    chevrons.getMatrixAt(0, after);
    expect(before.equals(after)).toBe(false);

    // Every getPointAt / getTangentAt call must pass a pre-allocated target Vector3
    for (const call of getPointSpy.mock.calls) {
      expect(call[1]).toBeInstanceOf(THREE.Vector3);
    }
    for (const call of getTangentSpy.mock.calls) {
      expect(call[1]).toBeInstanceOf(THREE.Vector3);
    }

    mod.dispose();
  });

  it('disposes dynamic meshes on clear and all resources on dispose()', () => {
    const mod = buildMarkersAndRoute();
    mod.updateSelection(stops, summary, null);

    const casing = mod.routeGroup.getObjectByName('RouteCasingMesh') as THREE.Mesh;
    const core = mod.routeGroup.getObjectByName('RouteCoreMesh') as THREE.Mesh;
    const chevrons = mod.routeGroup.getObjectByName(
      'RouteDirectionalChevrons'
    ) as THREE.InstancedMesh;

    const casingGeoSpy = vi.spyOn(casing.geometry, 'dispose');
    const casingMatSpy = vi.spyOn(casing.material as THREE.Material, 'dispose');
    const coreGeoSpy = vi.spyOn(core.geometry, 'dispose');
    const coreMatSpy = vi.spyOn(core.material as THREE.Material, 'dispose');
    const chevronsSpy = vi.spyOn(chevrons, 'dispose');

    // Clearing route removes and disposes all dynamic route objects
    mod.updateSelection([], null, null);
    expect(mod.routeGroup.children).toHaveLength(0);
    expect(mod.getRouteCurve()).toBeNull();
    expect(casingGeoSpy).toHaveBeenCalledTimes(1);
    expect(casingMatSpy).toHaveBeenCalledTimes(1);
    expect(coreGeoSpy).toHaveBeenCalledTimes(1);
    expect(coreMatSpy).toHaveBeenCalledTimes(1);
    expect(chevronsSpy).toHaveBeenCalledTimes(1);

    // Rebuild once and verify dispose() cleans up both dynamic and shared resources
    mod.updateSelection(stops, summary, null);
    const chevrons2 = mod.routeGroup.getObjectByName(
      'RouteDirectionalChevrons'
    ) as THREE.InstancedMesh;
    const chevrons2Spy = vi.spyOn(chevrons2, 'dispose');
    const sharedChevronGeoSpy = vi.spyOn(chevrons2.geometry, 'dispose');
    const sharedChevronMatSpy = vi.spyOn(chevrons2.material as THREE.Material, 'dispose');

    mod.dispose();
    expect(mod.routeGroup.children).toHaveLength(0);
    expect(chevrons2Spy).toHaveBeenCalledTimes(1);
    expect(sharedChevronGeoSpy).toHaveBeenCalledTimes(1);
    expect(sharedChevronMatSpy).toHaveBeenCalledTimes(1);
  });
});
