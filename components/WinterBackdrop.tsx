import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

const PARTICLE_COUNT = 1200;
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
  uniform float uTime;
  uniform vec3 uZenith;
  uniform vec3 uTeal;
  uniform vec3 uAurora;
  uniform vec3 uHorizon;
  varying vec3 vDirection;

  void main() {
    vec3 direction = normalize(vDirection);
    float elevation = direction.y;
    float yaw = atan(direction.z, direction.x);
    vec3 color = mix(uHorizon, uTeal, smoothstep(-0.28, 0.18, elevation));
    color = mix(color, uZenith, smoothstep(0.17, 0.57, elevation));
    color = mix(color, uZenith * 0.55, 0.73 * (1.0 - smoothstep(-0.74, -0.15, elevation)));

    float fold = 0.18 + 0.09 * sin(yaw * 2.0 + uTime * 0.058)
      + 0.033 * sin(yaw * 5.0 - uTime * 0.077);
    float band = (elevation - fold) * 9.5;
    float curtain = exp(-band * band);
    float wisps = 0.51 + 0.24 * sin(yaw * 11.0 + elevation * 21.0 + uTime * 0.12)
      + 0.12 * sin(yaw * 27.0 + elevation * 57.0);
    float rim = (elevation - fold - 0.11) * 15.0;
    float ribbon = exp(-rim * rim);
    color = mix(color, uAurora * 1.65, curtain * wisps * 0.63);
    color += vec3(0.008, 0.019, 0.028) * ribbon * wisps;
    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
  }
`;

const particlesVertex = `
  uniform float uTime;
  uniform float uPointScale;
  uniform bool uSnow;
  attribute vec3 aMotion;
  varying vec3 vColor;
  varying float vOpacity;

  void main() {
    float seed = aMotion.x;
    float phase = aMotion.y;
    vec3 p = position;
    if (uSnow) {
      p.y = mod(p.y - uTime * aMotion.z, ${SNOW_HEIGHT.toFixed(1)});
      p.x += sin(uTime * (0.35 + 0.45 * seed) + phase) * (0.27 + 0.6 * seed);
      p.z += cos(uTime * 0.45 + phase + p.y * 0.17) * 0.45;
    }

    vec4 viewPosition = modelViewMatrix * vec4(p, 1.0);
    float depth = -viewPosition.z;
    gl_Position = projectionMatrix * viewPosition;
    if (uSnow) {
      float flakeSize = 0.035 + 0.125 * seed * seed;
      gl_PointSize = clamp(flakeSize * uPointScale / max(0.1, depth), 1.0, 17.0);
      float heightFade = smoothstep(0.08, 1.5, p.y) * (1.0 - smoothstep(24.0, 27.0, p.y));
      float depthFade = smoothstep(2.0, 7.5, depth) * (1.0 - smoothstep(45.0, 73.0, depth));
      vOpacity = heightFade * depthFade * (0.31 + 0.31 * seed);
      vColor = mix(vec3(0.44, 0.66, 0.83), vec3(0.88, 0.93, 1.0), seed);
    } else {
      gl_PointSize = clamp((0.12 + 0.45 * seed * seed) * uPointScale / max(0.1, depth), 1.0, 9.0);
      float twinkle = 0.65 + 0.35 * sin(uTime * aMotion.z + phase);
      vOpacity = (0.21 + 0.66 * seed) * twinkle;
      vColor = mix(vec3(0.51, 0.72, 1.0), vec3(1.0, 0.83, 0.62), seed);
    }
  }
`;

const particlesFragment = `
  varying vec3 vColor;
  varying float vOpacity;

  void main() {
    float r = length(gl_PointCoord * 2.0 - 1.0);
    float glow = exp(-3.5 * r * r) * (1.0 - smoothstep(0.6, 1.0, r));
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
  varying vec2 vGround;

  void main() {
    float radius = length(vGround);
    float edge = 1.0 - smoothstep(4.5, 17.5, radius);
    float warmth = exp(-0.09 * dot(vGround, vGround));
    float contact = exp(-radius * radius * 0.68);
    float ripples = sin(vGround.x * 3.2 + vGround.y * 1.5) * cos(vGround.y * 3.8 - vGround.x);
    float grain = fract(52.9829 * fract(dot(gl_FragCoord.xy, vec2(0.06711, 0.00584)))) - 0.5;
    vec3 color = mix(vec3(0.024, 0.069, 0.104), vec3(0.185, 0.147, 0.089), warmth);
    color *= 1.0 - 0.47 * contact;
    color += (ripples * 0.005 + grain * 0.012) * edge;
    gl_FragColor = vec4(color, edge * 0.97);
    #include <colorspace_fragment>
  }
`;

function NightParticles({ snow }: { snow: boolean }) {
  const material = useRef<THREE.ShaderMaterial>(null);
  const uniforms = useMemo(() => ({
    uTime: { value: 0 },
    uPointScale: { value: 1 },
    uSnow: { value: snow },
  }), [snow]);
  const { positions, motion } = useMemo(() => {
    const positions = new Float32Array(PARTICLE_COUNT * 3);
    const motion = new Float32Array(PARTICLE_COUNT * 3);
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const offset = i * 3;
      if (snow) {
        positions[offset] = (Math.random() - 0.5) * 69;
        positions[offset + 1] = Math.random() * SNOW_HEIGHT;
        positions[offset + 2] = (Math.random() - 0.5) * 69;
      } else {
        const angle = Math.random() * Math.PI * 2;
        const elevation = THREE.MathUtils.lerp(-0.19, 1, Math.random());
        const radius = 117 * Math.sqrt(1 - elevation * elevation);
        positions[offset] = radius * Math.cos(angle);
        positions[offset + 1] = 6 + 117 * elevation;
        positions[offset + 2] = radius * Math.sin(angle);
      }
      motion[offset] = Math.random();
      motion[offset + 1] = Math.random() * Math.PI * 2;
      motion[offset + 2] = (snow ? 0.48 : 0.3) + Math.random() * (snow ? 1.05 : 0.95);
    }
    return { positions, motion };
  }, [snow]);

  useFrame(({ clock, gl, size, camera }) => {
    if (!material.current) return;
    material.current.uniforms.uTime.value = clock.elapsedTime;
    material.current.uniforms.uPointScale.value = size.height * gl.getPixelRatio()
      * camera.projectionMatrix.elements[5] * 0.5;
  });

  return (
    <points frustumCulled={false} renderOrder={snow ? 3 : -2}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
        <bufferAttribute attach="attributes-aMotion" args={[motion, 3]} />
      </bufferGeometry>
      <shaderMaterial ref={material} uniforms={uniforms} vertexShader={particlesVertex}
        fragmentShader={particlesFragment} transparent depthWrite={false}
        blending={THREE.AdditiveBlending} />
    </points>
  );
}

export function WinterBackdrop() {
  const skyMaterial = useRef<THREE.ShaderMaterial>(null);
  const skyUniforms = useMemo(() => ({
    uTime: { value: 0 },
    uZenith: { value: new THREE.Color('#061124') },
    uTeal: { value: new THREE.Color('#0c2a36') },
    uAurora: { value: new THREE.Color('#10343a') },
    uHorizon: { value: new THREE.Color('#14243a') },
  }), []);

  useFrame(({ clock }) => {
    if (skyMaterial.current) skyMaterial.current.uniforms.uTime.value = clock.elapsedTime;
  });

  return (
    <>
      <mesh position={[0, 6, 0]} renderOrder={-3} frustumCulled={false}>
        <sphereGeometry args={[SKY_RADIUS, 40, 24]} />
        <shaderMaterial ref={skyMaterial} uniforms={skyUniforms} vertexShader={skyVertex}
          fragmentShader={skyFragment} side={THREE.BackSide} depthWrite={false} depthTest={false} />
      </mesh>
      <NightParticles snow={false} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={-1}>
        <planeGeometry args={[36, 36]} />
        <shaderMaterial vertexShader={groundVertex} fragmentShader={groundFragment}
          transparent depthWrite={false} side={THREE.DoubleSide} forceSinglePass />
      </mesh>
      <NightParticles snow />
    </>
  );
}
