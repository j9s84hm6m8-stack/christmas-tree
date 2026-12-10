import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { TreeMode } from '../types';
import { CROWN_BASE, CROWN_HEIGHT } from './Foliage';

const STAR_Y = CROWN_BASE + CROWN_HEIGHT + 0.23;
const STAR_POSITION = new THREE.Vector3(0, STAR_Y, 0);
const extrudeSettings: THREE.ExtrudeGeometryOptions = {
  depth: 0.12,
  bevelEnabled: true,
  bevelThickness: 0.045,
  bevelSize: 0.045,
  bevelSegments: 2,
};

const haloVertex = `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    vec4 viewPosition = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    viewPosition.xy += position.xy;
    gl_Position = projectionMatrix * viewPosition;
  }
`;

const haloFragment = `
  uniform float uPulse;
  varying vec2 vUv;

  void main() {
    float radius = length(vUv * 2.0 - 1.0);
    float glow = exp(-5.9 * radius * radius) * (1.0 - smoothstep(0.47, 1.0, radius));
    gl_FragColor = vec4(vec3(1.1, 0.57, 0.20), glow * uPulse);
    #include <colorspace_fragment>
  }
`;

export function TreeStar({ mode }: { mode: TreeMode }) {
  const star = useRef<THREE.Group>(null);
  const core = useRef<THREE.Mesh>(null);
  const material = useRef<THREE.MeshStandardMaterial>(null);
  const halo = useRef<THREE.ShaderMaterial>(null);
  const light = useRef<THREE.PointLight>(null);
  const target = useMemo(() => new THREE.Vector3(), []);
  const chaos = useMemo(() => new THREE.Vector3(4.1, 10.3, -2.4), []);
  const uniforms = useMemo(() => ({ uPulse: { value: 0.15 } }), []);
  const starShape = useMemo(() => {
    const vertices = Array.from({ length: 10 }, (_, i) => {
      const angle = Math.PI / 2 - i * Math.PI / 5;
      const radius = i % 2 === 0 ? 0.67 : 0.31;
      return new THREE.Vector2(Math.cos(angle) * radius, Math.sin(angle) * radius);
    });
    const shape = new THREE.Shape(vertices);
    shape.closePath();
    return shape;
  }, []);

  useFrame(({ clock, camera }, delta) => {
    if (!star.current || !core.current) return;
    const time = clock.elapsedTime;
    const formed = mode === TreeMode.FORMED;
    const step = 1 - Math.exp(-2.3 * delta);
    target.copy(formed ? STAR_POSITION : chaos);
    target.y += Math.sin(time * 1.5) * (formed ? 0.055 : 0.48);
    star.current.position.lerp(target, step);

    core.current.rotation.x = THREE.MathUtils.damp(core.current.rotation.x, formed ? 0.05 : Math.sin(time * 2.1) * 1.2, 4, delta);
    if (formed) {
      const azimuth = Math.atan2(camera.position.x - star.current.position.x, camera.position.z - star.current.position.z);
      const difference = azimuth + Math.sin(time * 0.75) * 0.23 - core.current.rotation.y;
      core.current.rotation.y += Math.atan2(Math.sin(difference), Math.cos(difference)) * step;
    } else {
      core.current.rotation.y = (core.current.rotation.y + delta * 2.2) % (2 * Math.PI);
    }

    const flicker = 0.5 + 0.5 * Math.sin(time * 2.4);
    if (material.current) material.current.emissiveIntensity = 1.05 + 0.35 * flicker;
    if (halo.current) halo.current.uniforms.uPulse.value = 0.14 + 0.065 * flicker;
    if (light.current) light.current.intensity = 2.1 + 0.7 * flicker;
  });

  return (
    <group ref={star} position={STAR_POSITION}>
      <mesh ref={core} position={[0, 0, -0.06]}>
        <extrudeGeometry args={[starShape, extrudeSettings]} />
        <meshStandardMaterial ref={material} color="#ffd47e" emissive="#ffb337"
          emissiveIntensity={1.25} metalness={0.54} roughness={0.29} toneMapped={false} />
      </mesh>
      <mesh renderOrder={2} frustumCulled={false}>
        <planeGeometry args={[3.1, 3.1]} />
        <shaderMaterial ref={halo} uniforms={uniforms} vertexShader={haloVertex}
          fragmentShader={haloFragment} transparent depthWrite={false}
          blending={THREE.AdditiveBlending} />
      </mesh>
      <pointLight ref={light} color="#ffcb72" intensity={2.5} distance={4} decay={2} />
    </group>
  );
}
