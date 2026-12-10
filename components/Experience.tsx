import { useRef, type ComponentRef } from 'react';
import { Environment, Lightformer, OrbitControls } from '@react-three/drei';
import { Bloom, EffectComposer, Vignette } from '@react-three/postprocessing';
import { useFrame } from '@react-three/fiber';
import { Foliage } from './Foliage';
import { Ornaments } from './Ornaments';
import { Polaroids } from './Polaroids';
import { TreeStar } from './TreeStar';
import { TreeGarland } from './TreeGarland';
import { WinterBackdrop } from './WinterBackdrop';
import { TreeMode } from '../types';

interface ExperienceProps {
  mode: TreeMode;
  handPosition: { x: number; y: number; detected: boolean };
  uploadedPhotos: string[];
  twoHandsDetected: boolean;
  onClosestPhotoChange?: (photoUrl: string | null) => void;
}

const TREE_OFFSET = -5;
const CAMERA_TARGET_Y = TREE_OFFSET + 6.85;
const MIN_POLAR = Math.PI / 4;
const MAX_POLAR = Math.PI / 1.8;

export function Experience({ mode, handPosition, uploadedPhotos, twoHandsDetected, onClosestPhotoChange }: ExperienceProps) {
  const controlsRef = useRef<ComponentRef<typeof OrbitControls>>(null);

  useFrame((_, delta) => {
    const controls = controlsRef.current;
    if (!controls || !handPosition.detected) return;

    const targetAzimuth = (handPosition.x - 0.5) * Math.PI * 3;
    const adjustedY = (handPosition.y - 0.2) * 2;
    const clampedY = Math.max(0, Math.min(1, adjustedY));
    const targetPolar = MIN_POLAR + clampedY * (MAX_POLAR - MIN_POLAR);
    const currentAzimuth = controls.getAzimuthalAngle();
    const currentPolar = controls.getPolarAngle();
    let azimuthDiff = targetAzimuth - currentAzimuth;
    if (azimuthDiff > Math.PI) azimuthDiff -= Math.PI * 2;
    if (azimuthDiff < -Math.PI) azimuthDiff += Math.PI * 2;

    const step = Math.min(1, delta * 8);
    const azimuth = currentAzimuth + azimuthDiff * step;
    const polar = currentPolar + (targetPolar - currentPolar) * step;
    const radius = controls.getDistance();
    const horizontal = radius * Math.sin(polar);

    controls.object.position.set(
      horizontal * Math.sin(azimuth),
      CAMERA_TARGET_Y + radius * Math.cos(polar),
      horizontal * Math.cos(azimuth),
    );
    controls.target.set(0, CAMERA_TARGET_Y, 0);
    controls.update();
  });

  return (
    <>
      <color attach="background" args={['#061124']} />
      <fogExp2 attach="fog" args={['#091a2a', 0.015]} />
      <OrbitControls
        ref={controlsRef}
        target={[0, CAMERA_TARGET_Y, 0]}
        enablePan={false}
        minPolarAngle={MIN_POLAR}
        maxPolarAngle={MAX_POLAR}
        minDistance={20}
        maxDistance={30}
        enableDamping
        dampingFactor={0.05}
      />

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
        <Ornaments mode={mode} />
        <Polaroids mode={mode} uploadedPhotos={uploadedPhotos} twoHandsDetected={twoHandsDetected}
          onClosestPhotoChange={onClosestPhotoChange} />
        <TreeStar mode={mode} />
      </group>

      <EffectComposer enableNormalPass={false} multisampling={0}>
        <Bloom luminanceThreshold={0.85} mipmapBlur intensity={1.15} radius={0.62} />
        <Vignette eskil={false} offset={0.1} darkness={0.45} />
      </EffectComposer>
    </>
  );
}
