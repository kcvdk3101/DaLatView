import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MAX_ELEV_M, MAX_WORLD_Y, MIN_ELEV_M, MIN_WORLD_Y } from '../../data/dalatGeodata';
import { applyTerrainContourShader } from '../terrainBuilder';

describe('applyTerrainContourShader', () => {
  it('sets customProgramCacheKey and injects fwidth contour + hillshade GLSL into ShaderLib.standard', () => {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true });
    applyTerrainContourShader(mat);

    expect(mat.customProgramCacheKey()).toBe('dalat-terrain-contour-hillshade-v1');

    const mockShader: THREE.WebGLProgramParametersWithUniforms = {
      uniforms: THREE.UniformsUtils.clone(THREE.ShaderLib.standard.uniforms),
      vertexShader: THREE.ShaderLib.standard.vertexShader,
      fragmentShader: THREE.ShaderLib.standard.fragmentShader,
    } as THREE.WebGLProgramParametersWithUniforms;

    mat.onBeforeCompile(mockShader, {} as THREE.WebGLRenderer);

    // Uniforms configured from geodata elevation bounds & two-tier intervals
    expect(mockShader.uniforms.uMinElevM.value).toBe(MIN_ELEV_M);
    expect(mockShader.uniforms.uMaxElevM.value).toBe(MAX_ELEV_M);
    expect(mockShader.uniforms.uMinWorldY.value).toBe(MIN_WORLD_Y);
    expect(mockShader.uniforms.uMaxWorldY.value).toBe(MAX_WORLD_Y);
    expect(mockShader.uniforms.uMinorIntervalM.value).toBe(50.0);
    expect(mockShader.uniforms.uMajorIntervalM.value).toBe(150.0);

    // Vertex shader computes local-space elevation & normal varyings (invariant under 180° flip)
    expect(mockShader.vertexShader).toContain('varying float vTerrainElevM;');
    expect(mockShader.vertexShader).toContain('varying vec3 vTerrainLocalNormal;');
    expect(mockShader.vertexShader).toContain('varying vec3 vTerrainLocalPos;');
    expect(mockShader.vertexShader).toContain('vTerrainLocalNormal = normalize(objectNormal);');

    // Fragment shader uses fwidth() for pixel-sharp 50m / 150m contours + hillshade before lighting/shadows
    expect(mockShader.fragmentShader).toContain('float terrainContourMask(');
    expect(mockShader.fragmentShader).toContain('fwidth(scaled)');
    expect(mockShader.fragmentShader).toContain('uMinorIntervalM');
    expect(mockShader.fragmentShader).toContain('uMajorIntervalM');
    expect(mockShader.fragmentShader).toContain('hillFactor');
    expect(mockShader.fragmentShader).toContain('antiMoire');

    // Ensure contour/hillshade code sits strictly after color_fragment (before shadows & lights)
    const colorIdx = mockShader.fragmentShader.indexOf('#include <color_fragment>');
    const contourIdx = mockShader.fragmentShader.indexOf('float minorContour =');
    const lightsIdx = mockShader.fragmentShader.indexOf('#include <lights_fragment_begin>');
    expect(colorIdx).toBeGreaterThan(-1);
    expect(contourIdx).toBeGreaterThan(colorIdx);
    expect(lightsIdx).toBeGreaterThan(contourIdx);

    mat.dispose();
  });
});
