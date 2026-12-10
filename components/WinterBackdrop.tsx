import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

const PARTICLE_COUNT = 2400;
const SKY_RADIUS = 130;
const SNOW_HEIGHT = 27;

const skyVertex = `
  varying vec3 vDirection;

  void main() {
    vDirection = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const skyFragment = `
  uniform vec3 uZenith;
  uniform vec3 uMidSky;
  uniform vec3 uHorizon;
  uniform vec3 uMist;
  uniform vec3 uFarRidge;
  uniform vec3 uNearRidge;
  varying vec3 vDirection;

  float ridge(float yaw) {
    return 0.018 * sin(3.0 * yaw)
      + 0.026 * abs(sin(5.0 * yaw + 0.3))
      + 0.011 * abs(sin(9.0 * yaw - 0.7))
      + 0.004 * sin(19.0 * yaw);
  }

  void main() {
    vec3 direction = normalize(vDirection);
    float elevation = direction.y;
    float yaw = atan(direction.z, direction.x);

    vec3 color = mix(uHorizon, uMidSky, smoothstep(0.005, 0.28, elevation));
    color = mix(color, uZenith, smoothstep(0.20, 0.67, elevation));
    color = mix(color, uMist, 1.0 - smoothstep(-0.19, -0.018, elevation));

    float cloudHeight = 0.23 + 0.038 * sin(yaw * 3.0) + 0.018 * sin(yaw * 7.0);
    float cloudDistance = (elevation - cloudHeight) * 12.0;
    float cloud = exp(-cloudDistance * cloudDistance);
    float wisps = 0.55 + 0.25 * sin(yaw * 5.0 + elevation * 18.0)
      + 0.14 * sin(yaw * 13.0 - elevation * 32.0);
    color = mix(color, uHorizon, cloud * wisps * 0.21);

    float farPeak = 0.024 + 1.35 * ridge(yaw);
    float nearPeak = -0.005 + 0.8 * ridge(yaw + 1.4);
    float haze = smoothstep(-0.09, 0.038, elevation);
    float farSilhouette = 1.0 - smoothstep(farPeak - 0.004, farPeak + 0.003, elevation);
    float nearSilhouette = 1.0 - smoothstep(nearPeak - 0.004, nearPeak + 0.003, elevation);
    color = mix(color, uFarRidge, farSilhouette * haze * 0.70);
    color = mix(color, uNearRidge, nearSilhouette * haze * 0.80);

    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
  }
`;

const particlesVertex = `
  uniform float uTime;
  uniform float uPointScale;
  uniform vec3 uSnowColor;
  attribute vec3 aMotion;
  varying vec3 vColor;
  varying float vOpacity;
  varying vec2 vRotation;
  varying float vCrystalDetail;
  varying float vFern;
  varying float vCrystal;
  varying float vPointSize;

  void main() {
    float seed = aMotion.x;
    float phase = aMotion.y;
    vec3 p = position;
    p.y = mod(p.y - uTime * aMotion.z, ${SNOW_HEIGHT.toFixed(1)});
    p.x += sin(uTime * (0.35 + 0.45 * seed) + phase) * (0.27 + 0.6 * seed);
    p.z += cos(uTime * 0.45 + phase + p.y * 0.17) * 0.45;

    vec4 viewPosition = modelViewMatrix * vec4(p, 1.0);
    float depth = -viewPosition.z;
    gl_Position = projectionMatrix * viewPosition;

    float crystal = step(0.52, seed);
    vCrystal = crystal;
    float crystalSize = mix(0.46, 0.72, (seed - 0.52) / 0.48);
    float dotSize = 0.035 + 0.125 * seed * seed;
    float viewSize = mix(dotSize, crystalSize, crystal);
    gl_PointSize = clamp(viewSize * uPointScale / max(0.1, depth), 1.0, 34.0);
    vPointSize = gl_PointSize;

    float spin = (0.12 + 0.14 * seed) * (phase < 3.14159265 ? -1.0 : 1.0);
    float angle = phase + uTime * spin;
    vRotation = vec2(cos(angle), sin(angle));
    vCrystalDetail = crystal * smoothstep(6.0, 14.0, vPointSize);
    vFern = step(0.5, fract(phase * 1.27323954));

    float heightFade = smoothstep(0.08, 1.5, p.y)
      * (1.0 - smoothstep(${(SNOW_HEIGHT - 3).toFixed(1)}, ${SNOW_HEIGHT.toFixed(1)}, p.y));
    float depthFade = smoothstep(2.0, 7.5, depth) * (1.0 - smoothstep(45.0, 73.0, depth));
    vOpacity = heightFade * depthFade * mix(0.43 + 0.41 * seed, 0.94, vCrystalDetail);
    vColor = mix(uSnowColor, vec3(1.0), seed);
  }
`;

const particlesFragment = `
  varying vec3 vColor;
  varying float vOpacity;
  varying vec2 vRotation;
  varying float vCrystalDetail;
  varying float vFern;
  varying float vCrystal;
  varying float vPointSize;

  float segmentDistance(vec2 p, vec2 start, vec2 end) {
    vec2 arm = end - start;
    vec2 offset = p - start;
    return length(offset - arm * clamp(dot(offset, arm) / dot(arm, arm), 0.0, 1.0));
  }

  float crystalGlow(vec2 p, float radius) {
    vec2 rotated = vec2(dot(p, vRotation), dot(p, vec2(-vRotation.y, vRotation.x)));
    // Mirror each 60-degree sector onto the upper half of one arm.
    const float sector = 1.04719755;
    float angle = atan(abs(rotated.y), max(abs(rotated.x), 0.00001));
    float folded = abs(mod(angle + 0.5 * sector, sector) - 0.5 * sector);
    vec2 arm = radius * vec2(cos(folded), sin(folded));

    float spine = length(vec2(max(arm.x - 0.84, 0.0), arm.y)) - 0.031;
    float innerBranch = segmentDistance(arm, vec2(0.33, 0.0),
      mix(vec2(0.52, 0.145), vec2(0.55, 0.195), vFern)) - 0.023;
    float outerBranch = segmentDistance(arm, vec2(0.57, 0.0),
      mix(vec2(0.72, 0.10), vec2(0.75, 0.14), vFern)) - 0.020;
    float core = abs(dot(arm, vec2(0.8660254, 0.5)) - 0.15) - 0.024;
    float distanceToIce = min(min(spine, core), min(innerBranch, outerBranch));

    float aa = 1.0 / vPointSize;
    float ice = 1.0 - smoothstep(-aa, aa, distanceToIce);
    float halo = 1.0 - smoothstep(aa, 0.10 + aa, distanceToIce);
    return ice + 0.18 * halo * (1.0 - ice);
  }

  float softGlow(float radius, float crystal) {
    float softness = mix(3.5, 10.0, crystal);
    return exp(-softness * radius * radius) * (1.0 - smoothstep(0.6, 1.0, radius));
  }

  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float radius = length(p);
    float glow;
    if (vCrystalDetail > 0.0) {
      // Give subpixel branches a compact, soft silhouette as they recede.
      float distantGlow = softGlow(radius, 1.0);
      glow = mix(distantGlow, crystalGlow(p, radius), vCrystalDetail);
    } else {
      glow = softGlow(radius, vCrystal);
    }
    gl_FragColor = vec4(vColor, vOpacity * glow);
    #include <colorspace_fragment>
  }
`;

const groundVertex = `
  varying vec2 vGround;

  void main() {
    vGround = position.xy;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const groundFragment = `
  uniform vec3 uSnow;
  uniform vec3 uSnowShade;
  uniform vec3 uWarmSnow;
  varying vec2 vGround;

  void main() {
    float distanceSquared = dot(vGround, vGround);
    float radius = sqrt(distanceSquared);
    float groundFade = 1.0 - smoothstep(13.0, 60.0, radius);
    float warmth = exp(-0.075 * distanceSquared);
    float contact = exp(-0.85 * distanceSquared);
    float drifts = 0.5 + 0.5 * sin(vGround.x * 0.65 + vGround.y * 0.32)
      * cos(vGround.y * 0.58 - vGround.x * 0.24);
    float grain = fract(52.9829 * fract(dot(gl_FragCoord.xy, vec2(0.06711, 0.00584)))) - 0.5;
    vec3 color = mix(uSnow, uSnowShade, drifts * 0.6);
    color = mix(color, uWarmSnow, warmth);
    color *= 1.0 - 0.25 * contact;
    color += grain * 0.012;
    gl_FragColor = vec4(color, groundFade);
    #include <colorspace_fragment>
  }
`;

function Snowfall() {
  const material = useRef<THREE.ShaderMaterial>(null);
  const uniforms = useMemo(() => ({
    uTime: { value: 0 },
    uPointScale: { value: 1 },
    uSnowColor: { value: new THREE.Color('#f2f7fc') },
  }), []);
  const { positions, motion } = useMemo(() => {
    const positions = new Float32Array(PARTICLE_COUNT * 3);
    const motion = new Float32Array(PARTICLE_COUNT * 3);
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const offset = i * 3;
      positions[offset] = (Math.random() - 0.5) * 69;
      positions[offset + 1] = Math.random() * SNOW_HEIGHT;
      positions[offset + 2] = (Math.random() - 0.5) * 69;
      motion[offset] = (i + Math.random()) / PARTICLE_COUNT;
      motion[offset + 1] = Math.random() * Math.PI * 2;
      motion[offset + 2] = 0.48 + Math.random() * 1.05;
    }
    return { positions, motion };
  }, []);

  useFrame(({ clock, gl, size, camera }) => {
    if (!material.current) return;
    material.current.uniforms.uTime.value = clock.elapsedTime;
    material.current.uniforms.uPointScale.value = size.height * gl.getPixelRatio()
      * camera.projectionMatrix.elements[5] * 0.5;
  });

  return (
    <points frustumCulled={false} renderOrder={3}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
        <bufferAttribute attach="attributes-aMotion" args={[motion, 3]} />
      </bufferGeometry>
      <shaderMaterial ref={material} uniforms={uniforms} vertexShader={particlesVertex}
        fragmentShader={particlesFragment} transparent depthWrite={false} />
    </points>
  );
}

export function WinterBackdrop() {
  const skyUniforms = useMemo(() => ({
    uZenith: { value: new THREE.Color('#798ea6') },
    uMidSky: { value: new THREE.Color('#a2b4c5') },
    uHorizon: { value: new THREE.Color('#dde6ee') },
    uMist: { value: new THREE.Color('#c6d4e1') },
    uFarRidge: { value: new THREE.Color('#aebdca') },
    uNearRidge: { value: new THREE.Color('#edf2f5') },
  }), []);
  const groundUniforms = useMemo(() => ({
    uSnow: { value: new THREE.Color('#dce5ed') },
    uSnowShade: { value: new THREE.Color('#cfd9e2') },
    uWarmSnow: { value: new THREE.Color('#efeae0') },
  }), []);

  return (
    <>
      <mesh position={[0, 6, 0]} renderOrder={-3} frustumCulled={false}>
        <sphereGeometry args={[SKY_RADIUS, 40, 24]} />
        <shaderMaterial uniforms={skyUniforms} vertexShader={skyVertex}
          fragmentShader={skyFragment} side={THREE.BackSide} depthWrite={false} depthTest={false} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={-1}>
        <planeGeometry args={[120, 120]} />
        <shaderMaterial uniforms={groundUniforms} vertexShader={groundVertex} fragmentShader={groundFragment}
          transparent depthWrite={false} />
      </mesh>
      <Snowfall />
    </>
  );
}
