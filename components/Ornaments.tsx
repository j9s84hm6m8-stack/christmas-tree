import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { TreeMode } from '../types';
import { branchRadius, CROWN_BASE, CROWN_HEIGHT, scatterPosition } from './Foliage';

const BALL_COUNT = 110;
const LIGHT_COUNT = 220;
const GIFT_COUNT = 14;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

const ballColors = ['#e8bd73', '#be2f45', '#f5e9d0', '#eac690', '#bd3548', '#bed3e2'].map(
  (color) => new THREE.Color(color),
);
const lightColors = ['#ffca71', '#ffeabf', '#f9ad57', '#fff1d7'].map(
  (color) => new THREE.Color(color),
);
const giftColors = ['#a6233d', '#c89141', '#11604e', '#1c3a65', '#ba3142'].map(
  (color) => new THREE.Color(color),
);
const ribbonColors = ['#ffe0a3', '#a53142', '#eac57d', '#d2deec', '#f7d399'].map(
  (color) => new THREE.Color(color),
);

function sampleChaos(radius: number) {
  const coordinates = new Float32Array(3);
  scatterPosition(coordinates, 0, radius);
  return new THREE.Vector3().fromArray(coordinates);
}

function makeTreeDecorations(count: number, light: boolean) {
  return Array.from({ length: count }, (_, i) => {
    const height = 0.035 + 0.88 * ((i + Math.random()) / count) ** 1.33;
    const angle = i * GOLDEN_ANGLE + 0.37 * Math.random();
    const radius = branchRadius(height, angle) + (light ? 0.07 : 0.16);
    return {
      chaos: sampleChaos(22),
      target: new THREE.Vector3(Math.cos(angle) * radius, CROWN_BASE + CROWN_HEIGHT * height, Math.sin(angle) * radius),
      size: light ? 0.05 + Math.random() * 0.03 : 0.13 + Math.random() * 0.08,
      color: light ? lightColors[i % lightColors.length] : ballColors[i % ballColors.length],
      phase: Math.random() * Math.PI * 2,
      speed: 0.73 + Math.random() * 0.48,
    };
  });
}

function makeGifts() {
  return Array.from({ length: GIFT_COUNT }, (_, i) => {
    const ring = Math.floor(i / 7);
    const angle = (i % 7) * Math.PI * 2 / 7 + ring * 0.44;
    const radius = 1.68 + ring * 1.26 + Math.random() * 0.17;
    const width = 0.63 + Math.random() * 0.47;
    const height = 0.41 + Math.random() * 0.42;
    const depth = 0.54 + Math.random() * 0.38;
    return {
      chaos: sampleChaos(17),
      target: new THREE.Vector3(Math.cos(angle) * radius, height / 2, Math.sin(angle) * radius),
      size: new THREE.Vector3(width, height, depth),
      yaw: angle + Math.random() * 0.48,
      color: giftColors[i % giftColors.length],
      ribbon: ribbonColors[i % ribbonColors.length],
      phase: Math.random() * Math.PI * 2,
    };
  });
}

export function Ornaments({ mode }: { mode: TreeMode }) {
  const trunk = useRef<THREE.Mesh>(null);
  const barkGeometry = useRef<THREE.CylinderGeometry>(null);
  const balls = useRef<THREE.InstancedMesh>(null);
  const caps = useRef<THREE.InstancedMesh>(null);
  const lights = useRef<THREE.InstancedMesh>(null);
  const boxes = useRef<THREE.InstancedMesh>(null);
  const ribbonsX = useRef<THREE.InstancedMesh>(null);
  const ribbonsZ = useRef<THREE.InstancedMesh>(null);
  const progress = useRef(mode === TreeMode.FORMED ? 1 : 0);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const lightColor = useMemo(() => new THREE.Color(), []);
  const baubles = useMemo(() => makeTreeDecorations(BALL_COUNT, false), []);
  const fairyLights = useMemo(() => makeTreeDecorations(LIGHT_COUNT, true), []);
  const gifts = useMemo(makeGifts, []);

  useLayoutEffect(() => {
    const geometry = barkGeometry.current;
    const position = geometry?.getAttribute('position');
    if (!position || !geometry) return;

    const bark = new THREE.Color('#4a2e1b');
    const color = new THREE.Color();
    const shades = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++) {
      const angle = Math.atan2(position.getZ(i), position.getX(i));
      const grain = 0.84 + 0.25 * Math.sin(angle * 11 + position.getY(i) * 0.8)
        + 0.20 * Math.sin(angle * 23);
      color.copy(bark).multiplyScalar(grain).toArray(shades, i * 3);
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(shades, 3));
  }, []);

  useLayoutEffect(() => {
    const paint = (mesh: THREE.InstancedMesh | null, colors: THREE.Color[]) => {
      if (!mesh) return;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      colors.forEach((color, i) => mesh.setColorAt(i, color));
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    };
    paint(balls.current, baubles.map(({ color }) => color));
    paint(lights.current, fairyLights.map(({ color }) => color));
    lights.current?.instanceColor?.setUsage(THREE.DynamicDrawUsage);
    paint(boxes.current, gifts.map(({ color }) => color));
    const ribbons = gifts.map(({ ribbon }) => ribbon);
    paint(ribbonsX.current, ribbons);
    paint(ribbonsZ.current, ribbons);
    caps.current?.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }, [baubles, fairyLights, gifts]);

  useFrame(({ clock }, delta) => {
    const time = clock.elapsedTime;
    progress.current = THREE.MathUtils.damp(progress.current, mode === TreeMode.FORMED ? 1 : 0, 2.3, delta);
    const formed = THREE.MathUtils.smoothstep(progress.current, 0, 1);
    const scattered = 1 - formed;
    if (trunk.current) {
      trunk.current.visible = formed > 0.003;
      trunk.current.scale.setScalar(formed);
      trunk.current.position.y = formed;
    }

    dummy.rotation.set(0, 0, 0);
    const placeDecoration = (item: (typeof baubles)[number]) => {
      const breeze = Math.sin(time * 1.15 + item.target.y * 0.65) * 0.055 * formed;
      dummy.position.lerpVectors(item.chaos, item.target, formed);
      dummy.position.x += breeze + Math.sin(time * item.speed + item.phase) * 0.32 * scattered;
      dummy.position.y += Math.cos(time * item.speed + item.phase) * 0.25 * scattered;
      dummy.position.z += Math.cos(time * 0.92 + item.target.y * 0.7) * 0.055 * formed;
      dummy.scale.setScalar(item.size);
      dummy.updateMatrix();
    };

    const ballMesh = balls.current;
    const capMesh = caps.current;
    if (ballMesh && capMesh) {
      baubles.forEach((ball, i) => {
        placeDecoration(ball);
        ballMesh.setMatrixAt(i, dummy.matrix);
        dummy.position.y += ball.size * 0.95;
        dummy.scale.set(ball.size * 0.34, ball.size * 0.27, ball.size * 0.34);
        dummy.updateMatrix();
        capMesh.setMatrixAt(i, dummy.matrix);
      });
      ballMesh.instanceMatrix.needsUpdate = true;
      capMesh.instanceMatrix.needsUpdate = true;
    }

    const lightMesh = lights.current;
    if (lightMesh) {
      fairyLights.forEach((light, i) => {
        placeDecoration(light);
        lightMesh.setMatrixAt(i, dummy.matrix);
        const pulse = 0.5 + 0.5 * Math.sin(time * (1.9 + light.speed) + light.phase);
        lightMesh.setColorAt(i, lightColor.copy(light.color).multiplyScalar(0.93 + 1.9 * pulse ** 2));
      });
      lightMesh.instanceMatrix.needsUpdate = true;
      if (lightMesh.instanceColor) lightMesh.instanceColor.needsUpdate = true;
    }

    const boxMesh = boxes.current;
    const ribbonXMesh = ribbonsX.current;
    const ribbonZMesh = ribbonsZ.current;
    if (boxMesh && ribbonXMesh && ribbonZMesh) {
      gifts.forEach((gift, i) => {
        dummy.position.lerpVectors(gift.chaos, gift.target, formed);
        dummy.position.y += 0.4 * Math.sin(time + gift.phase) * scattered;
        dummy.rotation.set(scattered * time * 0.32, gift.yaw + scattered * time * 0.48, 0);
        dummy.scale.copy(gift.size);
        dummy.updateMatrix();
        boxMesh.setMatrixAt(i, dummy.matrix);

        const { x, y, z } = gift.size;
        dummy.scale.set(x + 0.013, y + 0.017, z * 0.20);
        dummy.updateMatrix();
        ribbonXMesh.setMatrixAt(i, dummy.matrix);
        dummy.scale.set(x * 0.20, y + 0.020, z + 0.013);
        dummy.updateMatrix();
        ribbonZMesh.setMatrixAt(i, dummy.matrix);
      });
      boxMesh.instanceMatrix.needsUpdate = true;
      ribbonXMesh.instanceMatrix.needsUpdate = true;
      ribbonZMesh.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <>
      <mesh ref={trunk} position={[0, 1, 0]}>
        <cylinderGeometry ref={barkGeometry} args={[0.22, 0.37, 2, 44, 4]} />
        <meshStandardMaterial vertexColors roughness={0.96} />
      </mesh>
      <instancedMesh ref={balls} args={[undefined, undefined, BALL_COUNT]} frustumCulled={false}>
        <sphereGeometry args={[1, 14, 10]} />
        <meshStandardMaterial metalness={0.60} roughness={0.23} envMapIntensity={0.9} />
      </instancedMesh>
      <instancedMesh ref={caps} args={[undefined, undefined, BALL_COUNT]} frustumCulled={false}>
        <cylinderGeometry args={[0.84, 1, 1, 8]} />
        <meshStandardMaterial color="#dcb77b" metalness={0.58} roughness={0.35} />
      </instancedMesh>
      <instancedMesh ref={lights} args={[undefined, undefined, LIGHT_COUNT]} frustumCulled={false}>
        <sphereGeometry args={[1, 8, 6]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={boxes} args={[undefined, undefined, GIFT_COUNT]} frustumCulled={false}>
        <boxGeometry />
        <meshStandardMaterial roughness={0.53} metalness={0.18} />
      </instancedMesh>
      <instancedMesh ref={ribbonsX} args={[undefined, undefined, GIFT_COUNT]} frustumCulled={false}>
        <boxGeometry />
        <meshStandardMaterial roughness={0.36} metalness={0.43} />
      </instancedMesh>
      <instancedMesh ref={ribbonsZ} args={[undefined, undefined, GIFT_COUNT]} frustumCulled={false}>
        <boxGeometry />
        <meshStandardMaterial roughness={0.36} metalness={0.43} />
      </instancedMesh>
    </>
  );
}
