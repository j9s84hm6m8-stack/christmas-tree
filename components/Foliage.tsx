import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { TreeMode } from '../types';

export const CROWN_BASE = 1.2;
export const CROWN_HEIGHT = 11.5;
const TIER_COUNT = 7;
const TAU = Math.PI * 2;
const NEEDLE_COUNT = 28000;

export function crownRadius(height: number) {
  return 4.65 * (1 - height) ** 1.36 + 0.07;
}

export function branchRadius(height: number, angle: number) {
  const layer = height * TIER_COUNT;
  const tier = Math.floor(layer);
  const phase = layer - tier;
  const spread = THREE.MathUtils.smoothstep(phase, 0, 0.19);
  const taper = THREE.MathUtils.smoothstep(phase, 0.22, 1);
  const tierWave = 0.92 + 0.08 * spread - 0.30 * taper;
  const branchLobes = 1 + 0.052 * Math.cos(7 * angle + tier * 1.8)
    + 0.029 * Math.cos(13 * angle - tier * 1.4);
  return crownRadius(height) * tierWave * branchLobes;
}

export function scatterPosition(target: Float32Array, offset: number, radius: number) {
  const distance = radius * Math.cbrt(Math.random());
  const azimuth = Math.random() * TAU;
  const up = Math.random() * 2 - 1;
  const horizontal = distance * Math.sqrt(1 - up * up);
  target[offset] = horizontal * Math.cos(azimuth);
  target[offset + 1] = 6 + distance * up;
  target[offset + 2] = horizontal * Math.sin(azimuth);
}

export const treeMorph = `
  uniform float uTime;
  uniform float uProgress;
  attribute vec3 aChaosPos;
  attribute vec3 aTargetPos;

  float formedAmount(float seed) {
    float progress = clamp(uProgress * 1.16 - seed * 0.16, 0.0, 1.0);
    return smoothstep(0.0, 1.0, progress);
  }

  vec3 morphPosition(float formed, float seed) {
    vec3 position = mix(aChaosPos, aTargetPos, formed);
    vec2 breeze = vec2(sin(uTime * 1.15 + position.y * 0.65),
      cos(uTime * 0.92 + position.y * 0.7));
    position.xz += breeze * mix(0.24 + 0.1 * seed, 0.055, formed);
    return position;
  }
`;

const vertexShader = `
  ${treeMorph}
  uniform float uPointScale;
  attribute vec3 aNeedleColor;
  attribute vec2 aNeedleStyle;
  varying vec3 vColor;
  varying vec2 vDirection;
  varying float vFormed;

  void main() {
    float seed = aNeedleStyle.x;
    vFormed = formedAmount(seed);
    vec3 position = morphPosition(vFormed, seed);
    vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * viewPosition;
    float diameter = mix(0.042 + 0.087 * seed, 0.13 + 0.13 * seed, vFormed);
    gl_PointSize = clamp(diameter * uPointScale / max(-viewPosition.z, 0.1), 1.0, 34.0);

    float angle = aNeedleStyle.y;
    vDirection = vec2(cos(angle), sin(angle));
    float flicker = 0.72 + 0.44 * pow(0.5 + 0.5 * sin(uTime * 2.7 + seed * 70.0), 3.0);
    vec3 chaosColor = mix(vec3(1.5, 0.84, 0.28), vec3(0.14, 0.70, 0.32), step(0.67, seed));
    vColor = mix(chaosColor * flicker, aNeedleColor, vFormed);
  }
`;

const fragmentShader = `
  varying vec3 vColor;
  varying vec2 vDirection;
  varying float vFormed;

  void main() {
    vec2 uv = gl_PointCoord * 2.0 - 1.0;
    vec2 needle = vec2(dot(uv, vDirection), dot(uv, vec2(-vDirection.y, vDirection.x)));
    float tip = max(0.15, 1.0 - abs(needle.x));
    float needleEdge = max(abs(needle.x), abs(needle.y) / (0.45 * sqrt(tip)));
    float edge = mix(length(uv), needleEdge, vFormed);
    float opacity = 1.0 - smoothstep(0.62, 1.0, edge);
    if (opacity < 0.24) discard;

    gl_FragColor = vec4(vColor * mix(1.0, 0.78 + opacity * 0.22, vFormed), opacity);
    #include <colorspace_fragment>
  }
`;

export function Foliage({ mode }: { mode: TreeMode }) {
  const material = useRef<THREE.ShaderMaterial>(null);
  const uniforms = useMemo(() => ({
    uProgress: { value: mode === TreeMode.FORMED ? 1 : 0 },
    uTime: { value: 0 },
    uPointScale: { value: 1 },
  }), []);

  const { chaos, target, colors, styles } = useMemo(() => {
    const chaos = new Float32Array(NEEDLE_COUNT * 3);
    const target = new Float32Array(NEEDLE_COUNT * 3);
    const colors = new Float32Array(NEEDLE_COUNT * 3);
    const styles = new Float32Array(NEEDLE_COUNT * 2);
    const inner = new THREE.Color('#073b1f');
    const middle = new THREE.Color('#116c37');
    const tips = new THREE.Color('#2da65a');
    const frost = new THREE.Color('#c2e8df');
    const color = new THREE.Color();

    for (let i = 0; i < NEEDLE_COUNT; i++) {
      const offset = i * 3;
      const height = Math.random() ** 1.53;
      const angle = Math.random() * TAU;
      const depth = Math.sqrt(THREE.MathUtils.lerp(0.35 ** 2, 1, Math.random()));
      const radius = branchRadius(height, angle) * depth;
      const droop = Math.sin(9 * angle + Math.floor(height * TIER_COUNT)) * 0.13
        * (1 - height) * depth;

      target[offset] = Math.cos(angle) * radius;
      target[offset + 1] = CROWN_BASE + height * CROWN_HEIGHT + droop;
      target[offset + 2] = Math.sin(angle) * radius;
      scatterPosition(chaos, offset, 23);

      color.copy(inner).lerp(middle, THREE.MathUtils.smoothstep(depth, 0.35, 0.76));
      color.lerp(tips, THREE.MathUtils.smoothstep(depth, 0.73, 1));
      color.multiplyScalar(0.71 + Math.random() * 0.37 + 0.11 * Math.cos(angle - 1.1));
      if (Math.random() < 0.08) color.lerp(frost, 0.12 + depth * 0.21);
      color.toArray(colors, offset);

      styles[i * 2] = Math.random();
      styles[i * 2 + 1] = (Math.random() - 0.5) * Math.PI;
    }
    return { chaos, target, colors, styles };
  }, []);

  useFrame(({ clock, camera, gl, size }, delta) => {
    if (!material.current) return;
    const values = material.current.uniforms;
    values.uTime.value = clock.elapsedTime;
    values.uPointScale.value = size.height * gl.getPixelRatio() * camera.projectionMatrix.elements[5] * 0.5;
    values.uProgress.value = THREE.MathUtils.damp(values.uProgress.value, mode === TreeMode.FORMED ? 1 : 0, 2.3, delta);
  });

  return (
    <points frustumCulled={false} renderOrder={1}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[target, 3]} />
        <bufferAttribute attach="attributes-aTargetPos" args={[target, 3]} />
        <bufferAttribute attach="attributes-aChaosPos" args={[chaos, 3]} />
        <bufferAttribute attach="attributes-aNeedleColor" args={[colors, 3]} />
        <bufferAttribute attach="attributes-aNeedleStyle" args={[styles, 2]} />
      </bufferGeometry>
      <shaderMaterial ref={material} uniforms={uniforms} vertexShader={vertexShader}
        fragmentShader={fragmentShader} transparent />
    </points>
  );
}
