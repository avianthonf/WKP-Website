'use client';

import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer, PerformanceMonitor } from '@react-three/drei';
import { useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { BlobShadow, PizzaModel } from './pizza-model';
import { stagesAt, type BuildStages, type PizzaRecipe } from './pizza-recipe';

/*
 * The hero canvas. Scroll progress comes in through a ref (no React renders
 * per frame); this scene eases toward it so even a jumpy wheel feels smooth.
 */

function OvenStone({ stagesRef }: { stagesRef: React.RefObject<BuildStages> }) {
  const glowRef = useRef<THREE.MeshBasicMaterial>(null);
  const lightRef = useRef<THREE.PointLight>(null);
  const rimLightRef = useRef<THREE.PointLight>(null);
  const emberRing = useEmberRing();

  useFrame((state) => {
    const bake = stagesRef.current?.bake ?? 0;
    const flicker = 0.85 + Math.sin(state.clock.elapsedTime * 7.3) * 0.08 + Math.sin(state.clock.elapsedTime * 13.1) * 0.05;
    if (glowRef.current) glowRef.current.opacity = bake * 0.85 * flicker;
    if (lightRef.current) lightRef.current.intensity = bake * 9 * flicker;
    if (rimLightRef.current) rimLightRef.current.intensity = bake * 5 * flicker;
  });

  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.012, 0]}>
        <ringGeometry args={[1.02, 1.75, 96]} />
        <meshBasicMaterial
          ref={glowRef}
          color="#ff7a2a"
          transparent
          opacity={0}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          alphaMap={emberRing}
        />
      </mesh>
      <pointLight ref={lightRef} position={[0, 0.9, 1.2]} color="#ff8a3c" intensity={0} distance={6} decay={2} />
      <pointLight ref={rimLightRef} position={[-1.4, 0.4, -1.2]} color="#ff5a1f" intensity={0} distance={5} decay={2} />
    </group>
  );
}

function useEmberRing() {
  return useMemo(() => {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const context = canvas.getContext('2d');
    if (!context) return null;
    const gradient = context.createRadialGradient(128, 128, 60, 128, 128, 128);
    gradient.addColorStop(0, 'rgba(255,255,255,1)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, 256, 256);
    return new THREE.CanvasTexture(canvas);
  }, []);
}

function HeroRig({
  recipe,
  progressRef,
  stagesRef,
}: {
  recipe: PizzaRecipe;
  progressRef: React.RefObject<number>;
  stagesRef: React.RefObject<BuildStages>;
}) {
  const pizzaRef = useRef<THREE.Group>(null);
  const eased = useRef(progressRef.current ?? 0);
  const { camera, size } = useThree();
  const lookAt = useMemo(() => new THREE.Vector3(0, 0.05, 0), []);

  useFrame((state, delta) => {
    const target = progressRef.current ?? 0;
    // Frame-rate independent easing toward the scroll position.
    eased.current += (target - eased.current) * (1 - Math.exp(-Math.min(delta, 0.1) * 7));
    const progress = eased.current;
    const stages = stagesAt(progress);
    Object.assign(stagesRef.current as BuildStages, stages);

    const time = state.clock.elapsedTime;
    const pointer = state.pointer;
    const narrow = size.width / Math.max(1, size.height) < 0.85;

    // Camera: low and close for the dough, up high to watch toppings land,
    // then settle into a three-quarter view for the finished pizza.
    const elevation = THREE.MathUtils.lerp(
      THREE.MathUtils.lerp(0.42, 1.08, stages.sauce),
      0.78,
      stages.bake
    );
    const distance = (THREE.MathUtils.lerp(2.75, 3.25, stages.knead) - stages.bake * 0.15) * (narrow ? 1.45 : 1);
    const orbit = pointer.x * 0.18;
    camera.position.set(
      Math.sin(orbit) * Math.cos(elevation) * distance,
      Math.sin(elevation) * distance + pointer.y * 0.12,
      Math.cos(orbit) * Math.cos(elevation) * distance
    );
    // Wide screens: pizza sits right of the captions. Narrow: a little higher, above them.
    lookAt.set(narrow ? 0 : -0.55, narrow ? -0.32 : 0.05, 0);
    camera.lookAt(lookAt);

    if (pizzaRef.current) {
      // Turns with the scroll, plus a slow idle drift so it never feels frozen.
      pizzaRef.current.rotation.y = progress * Math.PI * 2.4 + time * 0.06;
      const float = Math.sin(time * 1.1) * 0.02 * (1 - stages.knead * 0.6);
      pizzaRef.current.position.y = float + (1 - stages.knead) * 0.05;
      pizzaRef.current.rotation.z = pointer.x * 0.04 * stages.knead;
      pizzaRef.current.rotation.x = -pointer.y * 0.04 * stages.knead;
    }
  });

  return (
    <group>
      <group ref={pizzaRef}>
        <PizzaModel recipe={recipe} stagesRef={stagesRef} />
      </group>
      <BlobShadow radius={1.15} opacity={0.55} />
      <OvenStone stagesRef={stagesRef} />
    </group>
  );
}

export function StudioLights({ warm = 1 }: { warm?: number }) {
  return (
    <>
      <ambientLight intensity={0.35} color="#fff1dd" />
      <directionalLight position={[3, 5, 2]} intensity={2.1 * warm} color="#ffe2b8" />
      <directionalLight position={[-4, 2.5, -3]} intensity={0.7} color="#9fc7ff" />
      <Environment resolution={128} frames={1}>
        <Lightformer form="rect" intensity={2.2} color="#ffd9a8" position={[0, 4, 2]} scale={[6, 2, 1]} rotation-x={Math.PI / 2.4} />
        <Lightformer form="ring" intensity={1.4} color="#ff9b54" position={[-4, 1, -2]} scale={2.5} />
        <Lightformer form="rect" intensity={0.8} color="#cde4ff" position={[4, 1, 0]} scale={[2, 4, 1]} rotation-y={-Math.PI / 2} />
      </Environment>
    </>
  );
}

export default function HeroScene({
  recipe,
  progressRef,
  active,
}: {
  recipe: PizzaRecipe;
  progressRef: React.RefObject<number>;
  active: boolean;
}) {
  const stagesRef = useRef<BuildStages>(stagesAt(progressRef.current ?? 0));
  const [dpr, setDpr] = useState(1.5);

  return (
    <Canvas
      className="wkp-exp__canvas"
      frameloop={active ? 'always' : 'never'}
      dpr={[1, dpr]}
      camera={{ position: [0, 1.4, 2.6], fov: 36, near: 0.05, far: 40 }}
      gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.05;
      }}
      aria-hidden="true"
    >
      <PerformanceMonitor onDecline={() => setDpr(1)} onIncline={() => setDpr(1.75)} />
      <StudioLights />
      <HeroRig recipe={recipe} progressRef={progressRef} stagesRef={stagesRef} />
    </Canvas>
  );
}
