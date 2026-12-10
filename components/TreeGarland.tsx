import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { TreeMode } from '../types';
import { CROWN_BASE, CROWN_HEIGHT, crownRadius, scatterPosition, treeMorph } from './Foliage';

const PARTICLE_COUNT = 3500;

const vertexShader = `
  ${treeMorph}
  uniform float uPointScale;
  attribute vec2 aRibbon;
  varying vec3 vColor;
  varying float vStrength;

  void main() {
    float along = aRibbon.x;
    float seed = aRibbon.y;
    float formed = formedAmount(seed);
    vec4 viewPosition = modelViewMatrix * vec4(morphPosition(formed, seed), 1.0);
    gl_Position = projectionMatrix * viewPosition;
    float wave = 0.5 + 0.5 * cos(6.283185 * (along * 5.5 - uTime * 0.47));
    float crest = pow(wave, 6.0);
    float glint = pow(0.5 + 0.5 * sin(uTime * 3.4 + seed * 56.0), 8.0);
    float diameter = (0.036 + 0.054 * seed) * (1.0 + 0.32 * crest);
    gl_PointSize = clamp(diameter * uPointScale / max(-viewPosition.z, 0.1), 1.0, 18.0);

    vec3 amber = vec3(1.05, 0.47, 0.14);
    vec3 champagne = vec3(1.55, 1.02, 0.57);
    vColor = mix(amber, champagne, 0.64 * seed + 0.35 * crest) * (0.82 + 0.8 * crest + 0.54 * glint);
    vStrength = mix(0.58, 1.0, formed) * (0.49 + 0.32 * crest + 0.19 * glint);
  }
`;

const fragmentShader = `
  varying vec3 vColor;
  varying float vStrength;

  void main() {
    float r = length(gl_PointCoord * 2.0 - 1.0);
    float core = exp(-5.5 * r * r) * (1.0 - smoothstep(0.65, 1.0, r));
    gl_FragColor = vec4(vColor, core * vStrength);
    #include <colorspace_fragment>
  }
`;

export function TreeGarland({ mode }: { mode: TreeMode }) {
  const material = useRef<THREE.ShaderMaterial>(null);
  const uniforms = useMemo(() => ({
    uProgress: { value: mode === TreeMode.FORMED ? 1 : 0 },
    uTime: { value: 0 },
    uPointScale: { value: 1 },
  }), []);
  const { target, chaos, ribbon } = useMemo(() => {
    const target = new Float32Array(PARTICLE_COUNT * 3);
    const chaos = new Float32Array(PARTICLE_COUNT * 3);
    const ribbon = new Float32Array(PARTICLE_COUNT * 2);

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const along = (i + Math.random()) / PARTICLE_COUNT;
      const seed = Math.random();
      const height = THREE.MathUtils.lerp(0.025, 0.975, along);
      const angle = 2 * Math.PI * 4.5 * along + 0.42;
      const spread = (Math.random() - Math.random()) * (0.22 - 0.11 * along);
      const radius = crownRadius(height) * 0.99 + 0.10 + spread;
      const offset = i * 3;

      target[offset] = Math.cos(angle) * radius;
      target[offset + 1] = CROWN_BASE + CROWN_HEIGHT * height + spread * 1.3
        + 0.067 * Math.sin(angle * 2);
      target[offset + 2] = Math.sin(angle) * radius;
      scatterPosition(chaos, offset, 21);
      ribbon[i * 2] = along;
      ribbon[i * 2 + 1] = seed;
    }
    return { target, chaos, ribbon };
  }, []);

  useFrame(({ clock, camera, gl, size }, delta) => {
    if (!material.current) return;
    const values = material.current.uniforms;
    values.uTime.value = clock.elapsedTime;
    values.uPointScale.value = size.height * gl.getPixelRatio() * camera.projectionMatrix.elements[5] * 0.5;
    values.uProgress.value = THREE.MathUtils.damp(values.uProgress.value, mode === TreeMode.FORMED ? 1 : 0, 2.3, delta);
  });

  return (
    <points frustumCulled={false} renderOrder={2}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[target, 3]} />
        <bufferAttribute attach="attributes-aTargetPos" args={[target, 3]} />
        <bufferAttribute attach="attributes-aChaosPos" args={[chaos, 3]} />
        <bufferAttribute attach="attributes-aRibbon" args={[ribbon, 2]} />
      </bufferGeometry>
      <shaderMaterial ref={material} uniforms={uniforms} vertexShader={vertexShader}
        fragmentShader={fragmentShader} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
    </points>
  );
}
