import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { TreeMode } from '../types';
import { branchRadius, CROWN_BASE, CROWN_HEIGHT, scatterPosition } from './Foliage';
import { GIFT_COUNT } from '../blessings';

const BALL_COUNT = 110;
const LIGHT_COUNT = 220;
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
  return Array.from({ length: GIFT_COUNT }, (_, slot) => {
    const inner = slot >= 12;
    const angle = slot === 0 ? Math.PI / 2 : Math.PI / 2 + (inner
      ? (slot - 12 + 0.5) * Math.PI / 3
      : slot * Math.PI / 6);
    const radius = inner ? 2.55 : 4.45 + Math.random() * 0.23;
    const width = slot === 0 ? 1.16 : 0.70 + Math.random() * 0.35;
    const height = slot === 0 ? 0.86 : 0.51 + Math.random() * 0.22;
    const depth = slot === 0 ? 0.91 : 0.61 + Math.random() * 0.23;
    return {
      target: new THREE.Vector3(Math.cos(angle) * radius, height / 2, Math.sin(angle) * radius),
      size: new THREE.Vector3(width, height, depth),
      yaw: angle + Math.random() * 0.48,
      color: slot === 0 ? new THREE.Color('#ffd584') : giftColors[(slot - 1) % giftColors.length],
      ribbon: slot === 0 ? new THREE.Color('#b51e36') : ribbonColors[(slot - 1) % ribbonColors.length],
      phase: slot * GOLDEN_ANGLE,
    };
  });
}

type GiftPointer = ThreeEvent<PointerEvent>;

interface OrnamentsProps {
  mode: TreeMode;
  filledSlots: ReadonlySet<number>;
  interactive: boolean;
  beginTap: (event: GiftPointer, slot: number) => void;
  finishTap: (event: GiftPointer, slot: number) => boolean;
  onGiftSelect: (slot: number) => void;
}

export function Ornaments({ mode, filledSlots, interactive, beginTap, finishTap, onGiftSelect }: OrnamentsProps) {
  const trunk = useRef<THREE.Mesh>(null);
  const barkGeometry = useRef<THREE.CylinderGeometry>(null);
  const balls = useRef<THREE.InstancedMesh>(null);
  const caps = useRef<THREE.InstancedMesh>(null);
  const lights = useRef<THREE.InstancedMesh>(null);
  const boxes = useRef<THREE.InstancedMesh>(null);
  const ribbonsX = useRef<THREE.InstancedMesh>(null);
  const ribbonsZ = useRef<THREE.InstancedMesh>(null);
  const bows = useRef<THREE.InstancedMesh>(null);
  const giftHits = useRef<THREE.InstancedMesh>(null);
  const giftGroup = useRef<THREE.Group>(null);
  const progress = useRef(mode === TreeMode.FORMED ? 1 : 0);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const giftPoint = useMemo(() => new THREE.Vector3(), []);
  const partOffset = useMemo(() => new THREE.Vector3(), []);
  const groupInverse = useMemo(() => new THREE.Matrix4(), []);
  const floatingEuler = useMemo(() => new THREE.Euler(), []);
  const facingCamera = useMemo(() => new THREE.Quaternion(), []);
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
    boxes.current?.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    giftHits.current?.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const ribbons = gifts.map(({ ribbon }) => ribbon);
    paint(ribbonsX.current, ribbons);
    paint(ribbonsZ.current, ribbons);
    paint(bows.current, [...ribbons, ...ribbons]);
    caps.current?.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }, [baubles, fairyLights, gifts]);

  useFrame(({ clock, camera, size }, delta) => {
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
    const bowMesh = bows.current;
    const hitMesh = giftHits.current;
    const group = giftGroup.current;
    if (!boxMesh || !ribbonXMesh || !ribbonZMesh || !bowMesh || !hitMesh || !group) return;

    const aspect = size.width / Math.max(size.height, 1);
    const columns = aspect < 0.9 ? 3 : 6;
    const rows = GIFT_COUNT / columns;
    const mainColumn = Math.floor((columns - 1) / 2);
    const perspective = camera as THREE.PerspectiveCamera;
    const tangent = Math.tan(THREE.MathUtils.degToRad(perspective.fov / 2));
    const distance = THREE.MathUtils.clamp(camera.position.length() * 0.57, 11, 26);
    const halfSpan = Math.min(0.96, 1.2 / Math.max(0.1, aspect));
    const verticalSpan = 0.69;
    group.updateWorldMatrix(true, false);
    groupInverse.copy(group.matrixWorld).invert();

    gifts.forEach((gift, slot) => {
      // Offset each row subtly while keeping a separate touch area for each gift.
      const index = slot === 0 ? mainColumn : slot === mainColumn ? 0 : slot;
      const row = Math.floor(index / columns);
      const col = index % columns;
      const filled = filledSlots.has(slot);
      const float = Math.sin(time * 0.95 + gift.phase);
      const depth = distance + Math.sin(gift.phase) * 1.35;
      const halfHeight = depth * tangent;
      const cellW = 2 * halfHeight * aspect * halfSpan / columns;
      const cellH = 2 * halfHeight * verticalSpan / rows;
      giftPoint.set(
        (col - (columns - 1) / 2 + (row % 2 ? 0.08 : -0.08)) * cellW,
        ((rows - 1) / 2 - row + float * (filled ? 0.075 : 0.04)) * cellH,
        -depth,
      ).applyMatrix4(camera.matrixWorld).applyMatrix4(groupInverse);
      dummy.position.lerpVectors(giftPoint, gift.target, formed);
      floatingEuler.set(0.08 * float, 0.52 * Math.sin(time * 0.55 + gift.phase) + 0.25, 0.1 * float);
      facingCamera.setFromEuler(floatingEuler).premultiply(camera.quaternion);
      dummy.rotation.set(0, gift.yaw, 0);
      dummy.quaternion.slerp(facingCamera, scattered);

      const { x, y, z } = gift.size;
      const openScale = Math.min(1.2, cellW * 0.64 / Math.max(x, z), cellH * 0.71 / (y + 0.29));
      const scale = THREE.MathUtils.lerp(1, openScale, scattered);
      dummy.scale.set(x * scale, y * scale, z * scale);
      dummy.updateMatrix();
      boxMesh.setMatrixAt(slot, dummy.matrix);
      boxMesh.setColorAt(slot, lightColor.copy(gift.color).multiplyScalar(
        filled ? 1 + scattered * (slot === 0 ? 0.56 : 0.29) : 1 - scattered * 0.22,
      ));

      dummy.scale.set((x + 0.013) * scale, (y + 0.017) * scale, z * 0.20 * scale);
      dummy.updateMatrix();
      ribbonXMesh.setMatrixAt(slot, dummy.matrix);
      dummy.scale.set(x * 0.20 * scale, (y + 0.020) * scale, (z + 0.013) * scale);
      dummy.updateMatrix();
      ribbonZMesh.setMatrixAt(slot, dummy.matrix);

      // Match the animated ribbon and bow with the same per-instance touch volume.
      partOffset.set(0, 0.08 * scale, 0).applyQuaternion(dummy.quaternion);
      dummy.position.add(partOffset);
      dummy.scale.set((x + 0.055) * scale, (y + 0.2) * scale, (z + 0.055) * scale);
      dummy.updateMatrix();
      hitMesh.setMatrixAt(slot, dummy.matrix);
      dummy.position.sub(partOffset);

      dummy.scale.set(0.13 * scale, 0.083 * scale, 0.105 * scale);
      for (let loop = 0; loop < 2; loop++) {
        const side = loop === 0 ? -1 : 1;
        partOffset.set(side * 0.12 * scale, (y / 2 + 0.07) * scale, 0).applyQuaternion(dummy.quaternion);
        dummy.position.add(partOffset);
        dummy.rotateZ(side * 0.28);
        dummy.updateMatrix();
        bowMesh.setMatrixAt(slot + loop * GIFT_COUNT, dummy.matrix);
        dummy.rotateZ(-side * 0.28);
        dummy.position.sub(partOffset);
      }
    });
    for (const mesh of [boxMesh, ribbonXMesh, ribbonZMesh, bowMesh, hitMesh]) {
      mesh.instanceMatrix.needsUpdate = true;
    }
    if (boxMesh.instanceColor) boxMesh.instanceColor.needsUpdate = true;
    if (interactive) hitMesh.computeBoundingSphere();
  });

  function giftDown(event: GiftPointer) {
    event.stopPropagation();
    if (event.instanceId !== undefined) beginTap(event, event.instanceId);
  }

  function giftUp(event: GiftPointer) {
    event.stopPropagation();
    if (event.instanceId !== undefined && finishTap(event, event.instanceId)) onGiftSelect(event.instanceId);
  }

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
      <group ref={giftGroup}>
        <instancedMesh ref={boxes} args={[undefined, undefined, GIFT_COUNT]} frustumCulled={false}>
          <boxGeometry />
          <meshStandardMaterial roughness={0.46} metalness={0.28} />
        </instancedMesh>
        <instancedMesh ref={ribbonsX} args={[undefined, undefined, GIFT_COUNT]} frustumCulled={false}>
          <boxGeometry />
          <meshStandardMaterial roughness={0.36} metalness={0.43} />
        </instancedMesh>
        <instancedMesh ref={ribbonsZ} args={[undefined, undefined, GIFT_COUNT]} frustumCulled={false}>
          <boxGeometry />
          <meshStandardMaterial roughness={0.36} metalness={0.43} />
        </instancedMesh>
        <instancedMesh ref={bows} args={[undefined, undefined, GIFT_COUNT * 2]} frustumCulled={false}>
          <torusGeometry args={[1, 0.19, 6, 14]} />
          <meshStandardMaterial roughness={0.39} metalness={0.43} />
        </instancedMesh>
        <instancedMesh ref={giftHits} args={[undefined, undefined, GIFT_COUNT]} frustumCulled={false}
          onPointerDown={interactive ? giftDown : undefined} onPointerUp={interactive ? giftUp : undefined}>
          <boxGeometry />
          <meshBasicMaterial colorWrite={false} depthWrite={false} />
        </instancedMesh>
      </group>
    </>
  );
}
