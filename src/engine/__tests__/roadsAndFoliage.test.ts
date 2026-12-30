import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { DALAT_ROADS, latLngToWorld } from '../../data/dalatGeodata';
import { buildFoliageAndLandmarks } from '../foliageAndLandmarks';
import { buildWaterAndRoads } from '../waterAndRoads';

function pointToSegDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const abx = bx - ax;
  const abz = bz - az;
  const lenSq = abx * abx + abz * abz;
  const t = lenSq > 1e-6 ? Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / lenSq)) : 0;
  return Math.hypot(px - (ax + t * abx), pz - (az + t * abz));
}

describe('waterAndRoads road styling & anti-z-fighting', () => {
  it('applies polygonOffset, world-length UV scaling, night highlight, and clean dispose()', () => {
    const mod = buildWaterAndRoads();

    const roadMeshes = mod.group.children.filter(
      (obj): obj is THREE.Mesh => obj instanceof THREE.Mesh && obj.name.startsWith('Road_')
    );
    expect(roadMeshes).toHaveLength(DALAT_ROADS.length);

    for (const mesh of roadMeshes) {
      const mat = mesh.material as THREE.MeshStandardMaterial;
      expect(mat.polygonOffset).toBe(true);
      expect(mat.polygonOffsetFactor).toBeLessThan(0);
      expect(mat.polygonOffsetUnits).toBeLessThan(0);

      const uv = mesh.geometry.getAttribute('uv');
      expect(uv).toBeDefined();
      expect(uv.count).toBeGreaterThan(0);
      let maxV = -Infinity;
      for (let i = 0; i < uv.count; i++) {
        maxV = Math.max(maxV, uv.getY(i));
      }
      expect(maxV).toBeGreaterThanOrEqual(4);
    }

    const hwRoad = DALAT_ROADS.find((r) => r.kind === 'highway')!;
    const hwMesh = mod.group.getObjectByName(`Road_${hwRoad.id}`) as THREE.Mesh;
    const hwMat = hwMesh.material as THREE.MeshStandardMaterial;
    expect(hwMat.emissiveIntensity).toBe(0);
    mod.setTimeOfDay('night');
    expect(hwMat.emissiveIntensity).toBeCloseTo(0.16, 2);

    const geomSpy = vi.spyOn(hwMesh.geometry, 'dispose');
    const matSpy = vi.spyOn(hwMat, 'dispose');
    mod.dispose();
    expect(geomSpy).toHaveBeenCalledTimes(1);
    expect(matSpy).toHaveBeenCalledTimes(1);
  });
});

describe('foliageAndLandmarks calm architecture & road clearance', () => {
  it('desaturates roofs, keeps houses off highways, casts landmark shadows, and disposes InstancedMesh', () => {
    const mod = buildFoliageAndLandmarks();

    const wallInst = mod.group.getObjectByName('CityHouseWalls') as THREE.InstancedMesh;
    const roofInst = mod.group.getObjectByName('CityHouseRoofs') as THREE.InstancedMesh;
    expect(wallInst).toBeInstanceOf(THREE.InstancedMesh);
    expect(roofInst).toBeInstanceOf(THREE.InstancedMesh);
    expect(wallInst.count).toBe(roofInst.count);
    expect(roofInst.count).toBeGreaterThanOrEqual(800);

    const roofMat = roofInst.material as THREE.MeshStandardMaterial;
    expect(roofMat.roughness).toBeGreaterThanOrEqual(0.8);

    // Every placed roof color has desaturated HSL saturation (< 0.35)
    const color = new THREE.Color();
    const hsl = { h: 0, s: 0, l: 0 };
    for (let i = 0; i < roofInst.count; i++) {
      roofInst.getColorAt(i, color);
      color.getHSL(hsl, THREE.SRGBColorSpace);
      expect(hsl.s).toBeLessThan(0.35);
    }

    // Build sampled highway segments matching foliageAndLandmarks sampling
    const hwSegs: Array<[number, number, number, number]> = [];
    for (const road of DALAT_ROADS.filter((r) => r.kind === 'highway')) {
      const pts = road.points.map(([lat, lng]) => {
        const w = latLngToWorld(lat, lng);
        return new THREE.Vector3(w.x, 0, w.z);
      });
      const sampled = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5).getPoints(24);
      for (let i = 0; i < sampled.length - 1; i++) {
        hwSegs.push([sampled[i].x, sampled[i].z, sampled[i + 1].x, sampled[i + 1].z]);
      }
    }

    const mat4 = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    for (let i = 0; i < wallInst.count; i++) {
      wallInst.getMatrixAt(i, mat4);
      pos.setFromMatrixPosition(mat4);
      for (const [ax, az, bx, bz] of hwSegs) {
        expect(pointToSegDist(pos.x, pos.z, ax, az, bx, bz)).toBeGreaterThanOrEqual(3.3);
      }
    }

    // Landmark miniatures (including Greenview Hotel) cast & receive shadows
    const minis = mod.group.children.filter((obj) => obj.name.startsWith('Mini_'));
    expect(minis.length).toBeGreaterThan(0);
    for (const mini of minis) {
      mini.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          expect(child.castShadow).toBe(true);
          expect(child.receiveShadow).toBe(true);
        }
      });
    }

    // Dispose cleans up InstancedMesh buffers too
    const wallDisposeSpy = vi.spyOn(wallInst, 'dispose');
    const roofDisposeSpy = vi.spyOn(roofInst, 'dispose');
    const roofGeoSpy = vi.spyOn(roofInst.geometry, 'dispose');
    const roofMatSpy = vi.spyOn(roofMat, 'dispose');
    mod.dispose();
    expect(wallDisposeSpy).toHaveBeenCalledTimes(1);
    expect(roofDisposeSpy).toHaveBeenCalledTimes(1);
    expect(roofGeoSpy).toHaveBeenCalledTimes(1);
    expect(roofMatSpy).toHaveBeenCalledTimes(1);
  });
});
