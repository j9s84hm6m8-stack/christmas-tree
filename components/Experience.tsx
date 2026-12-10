import { useEffect, useLayoutEffect, useMemo, useRef, type ComponentRef } from 'react';
import { Environment, Lightformer, OrbitControls } from '@react-three/drei';
import { Bloom, EffectComposer, Vignette } from '@react-three/postprocessing';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { branchRadius, CROWN_BASE, CROWN_HEIGHT, Foliage } from './Foliage';
import { Ornaments } from './Ornaments';
import { TreeStar } from './TreeStar';
import { TreeGarland } from './TreeGarland';
import { WinterBackdrop } from './WinterBackdrop';
import { TreeMode } from '../types';

interface ExperienceProps {
  mode: TreeMode;
  filledSlots: ReadonlySet<number>;
  cardOpen: boolean;
  onToggle: () => void;
  onGiftSelect: (slot: number) => void;
}

type TapTarget = number | 'surface';
type TapEvent = ThreeEvent<PointerEvent>;

function useSceneTap(canvas: HTMLCanvasElement, blocked: boolean) {
  const tap = useRef<{
    pointer: number;
    x: number;
    y: number;
    started: number;
    target?: TapTarget;
    ended: boolean;
  } | null>(null);

  useEffect(() => {
    tap.current = null;
    if (blocked) return;
    const pointers = new Set<number>();

    function down(event: PointerEvent) {
      pointers.add(event.pointerId);
      tap.current = pointers.size === 1 && event.isPrimary && event.button === 0 && event.target === canvas
        ? { pointer: event.pointerId, x: event.clientX, y: event.clientY, started: event.timeStamp, ended: false }
        : null;
    }

    function move(event: PointerEvent) {
      const current = tap.current;
      if (current?.pointer !== event.pointerId) return;
      if (Math.hypot(event.clientX - current.x, event.clientY - current.y) >= 10) tap.current = null;
    }

    function up(event: PointerEvent) {
      move(event);
      const current = tap.current;
      if (current?.pointer === event.pointerId) {
        current.ended = pointers.size === 1 && event.timeStamp - current.started < 350;
      }
      pointers.delete(event.pointerId);
    }

    function cancel(event: PointerEvent) {
      pointers.delete(event.pointerId);
      tap.current = null;
    }

    function reset() {
      pointers.clear();
      tap.current = null;
    }

    window.addEventListener('pointerdown', down, true);
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', cancel, true);
    window.addEventListener('blur', reset);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', cancel, true);
      window.removeEventListener('blur', reset);
    };
  }, [canvas, blocked]);

  return {
    beginTap(event: TapEvent, target: TapTarget) {
      const current = tap.current;
      if (!blocked && current?.pointer === event.pointerId) current.target = target;
    },
    finishTap(event: TapEvent, target: TapTarget) {
      const current = tap.current;
      if (blocked || current?.pointer !== event.pointerId) return false;
      tap.current = null;
      return current.ended && current.target === target;
    },
  };
}

const TREE_OFFSET = -5;
const CAMERA_TARGET_Y = TREE_OFFSET + 6.85;
const CAMERA_TARGET: [number, number, number] = [0, CAMERA_TARGET_Y, 0];
const CROWN_SEGMENTS = 7 * 8;
const SKY_DEPTH = 64;

export function Experience({ mode, filledSlots, cardOpen, onToggle, onGiftSelect }: ExperienceProps) {
  const controlsRef = useRef<ComponentRef<typeof OrbitControls>>(null);
  const sky = useRef<THREE.Mesh>(null);
  const aspect = useThree(({ size }) => size.width / Math.max(1, size.height));
  const camera = useThree((state) => state.camera) as THREE.PerspectiveCamera;
  const canvas = useThree((state) => state.gl.domElement);
  const { beginTap, finishTap } = useSceneTap(canvas, cardOpen);
  const portrait = aspect < 0.9;
  const tangent = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const minDistance = Math.max(20, 4.8 / (tangent * Math.max(0.1, aspect) * 0.89) + 3.5);
  const defaultDistance = Math.max(25.5, minDistance * 1.05);
  const formed = mode === TreeMode.FORMED;

  const crownProfile = useMemo(() => [
    new THREE.Vector2(0, CROWN_BASE - 0.35),
    ...Array.from({ length: CROWN_SEGMENTS + 1 }, (_, index) => {
      const height = index / CROWN_SEGMENTS;
      return new THREE.Vector2(branchRadius(height, 0) * 1.15 + 0.14, CROWN_BASE + CROWN_HEIGHT * height);
    }),
    new THREE.Vector2(0, CROWN_BASE + CROWN_HEIGHT + 0.2),
  ], []);

  useLayoutEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    const offset = camera.position.clone().sub(controls.target);
    camera.position.copy(controls.target).add(offset.setLength(defaultDistance));
    controls.update();
    camera.updateMatrixWorld();
  }, [camera, defaultDistance]);

  useFrame(() => {
    camera.updateMatrixWorld();
    if (!sky.current) return;
    sky.current.position.set(0, 0, -SKY_DEPTH).applyMatrix4(camera.matrixWorld);
    sky.current.quaternion.copy(camera.quaternion);
    const height = 2 * SKY_DEPTH * tangent;
    sky.current.scale.set(height * aspect, height, 1);
    sky.current.updateMatrixWorld();
  }, -0.5);

  function surfaceDown(event: TapEvent) {
    event.stopPropagation();
    beginTap(event, 'surface');
  }

  function surfaceUp(event: TapEvent) {
    event.stopPropagation();
    if (finishTap(event, 'surface')) onToggle();
  }

  return (
    <>
      <color attach="background" args={['#c6d4e1']} />
      <fogExp2 attach="fog" args={['#c6d4e1', 0.010]} />
      <OrbitControls
        ref={controlsRef}
        target={CAMERA_TARGET}
        enabled={!cardOpen}
        enablePan={false}
        minPolarAngle={portrait ? 1.32 : Math.PI / 4}
        maxPolarAngle={portrait ? 1.62 : Math.PI / 1.8}
        minDistance={minDistance}
        maxDistance={Math.max(30, defaultDistance * 1.4)}
        enableDamping
        dampingFactor={0.05}
      />
      {!formed && !cardOpen && (
        <mesh ref={sky} frustumCulled={false} onPointerDown={surfaceDown} onPointerUp={surfaceUp}>
          <planeGeometry />
          <meshBasicMaterial colorWrite={false} depthWrite={false} />
        </mesh>
      )}

      <Environment resolution={64} frames={1}>
        <Lightformer form="rect" position={[3, 5, 5]} target={[0, 0, 0]}
          scale={4.5} color="#ffe0ac" intensity={2.2} />
        <Lightformer form="rect" position={[-4, 2, 3]} target={[0, 0, 0]}
          scale={3.5} color="#8ce0ff" intensity={1.15} />
        <Lightformer form="circle" position={[1, 5, -5]} target={[0, 0, 0]}
          scale={3} color="#dff9ef" intensity={1.6} />
      </Environment>
      <hemisphereLight args={['#d1e8ff', '#574031', 1.05]} />
      <directionalLight position={[6, 11, 8]} intensity={2.1} color="#ffdfa8" />
      <directionalLight position={[-7, 6, -6]} intensity={0.85} color="#96dde7" />

      <group position={[0, TREE_OFFSET, 0]}>
        <WinterBackdrop />
        <Foliage mode={mode} />
        <TreeGarland mode={mode} />
        <Ornaments mode={mode} filledSlots={filledSlots} interactive={!cardOpen && !formed}
          beginTap={beginTap} finishTap={finishTap} onGiftSelect={onGiftSelect} />
        {formed && !cardOpen && (
          <>
            <mesh onPointerDown={surfaceDown} onPointerUp={surfaceUp}>
              <latheGeometry args={[crownProfile, 40]} />
              <meshBasicMaterial colorWrite={false} depthWrite={false} side={THREE.DoubleSide} />
            </mesh>
            <mesh position={[0, CROWN_BASE + CROWN_HEIGHT + 0.23, 0]}
              onPointerDown={surfaceDown} onPointerUp={surfaceUp}>
              <sphereGeometry args={[0.8, 12, 8]} />
              <meshBasicMaterial colorWrite={false} depthWrite={false} />
            </mesh>
          </>
        )}
        <TreeStar mode={mode} />
      </group>

      <EffectComposer enableNormalPass={false} multisampling={0}>
        <Bloom luminanceThreshold={0.92} mipmapBlur intensity={0.95} radius={0.62} />
        <Vignette eskil={false} offset={0.1} darkness={0.22} />
      </EffectComposer>
    </>
  );
}
