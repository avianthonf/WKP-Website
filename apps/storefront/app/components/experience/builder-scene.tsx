'use client';

import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { PerformanceMonitor } from '@react-three/drei';
import { useRef, useState } from 'react';
import * as THREE from 'three';
import { StudioLights } from './hero-scene';
import { BlobShadow, PizzaModel } from './pizza-model';
import type { BuildStages, PizzaRecipe } from './pizza-recipe';

/*
 * Live preview in the pizza builder: toppings land as they're picked and the
 * pizza grows or shrinks with the chosen size.
 */

function BuilderRig({ recipe, size }: { recipe: PizzaRecipe; size: number }) {
  const groupRef = useRef<THREE.Group>(null);
  const stagesRef = useRef<BuildStages>({ knead: 1, sauce: 1, cheese: 1, toppings: 1, bake: 1 });
  const shownSize = useRef(size);
  const { camera, size: viewport } = useThree();

  useFrame((state, delta) => {
    shownSize.current += (size - shownSize.current) * (1 - Math.exp(-Math.min(delta, 0.1) * 8));
    if (groupRef.current) {
      groupRef.current.scale.setScalar(shownSize.current);
      groupRef.current.rotation.y += delta * 0.18;
    }
    const narrow = viewport.width / Math.max(1, viewport.height) < 0.85;
    const distance = narrow ? 4.2 : 3.5;
    const elevation = 0.95 + state.pointer.y * 0.06;
    camera.position.set(
      Math.sin(state.pointer.x * 0.15) * Math.cos(elevation) * distance,
      Math.sin(elevation) * distance,
      Math.cos(state.pointer.x * 0.15) * Math.cos(elevation) * distance
    );
    camera.lookAt(0, 0, 0);
  });

  return (
    <>
      <group ref={groupRef}>
        <PizzaModel recipe={recipe} stagesRef={stagesRef} showSteam={false} dropOnMount />
      </group>
      <BlobShadow radius={1.2 * size} opacity={0.4} />
    </>
  );
}

export default function BuilderScene({ recipe, size }: { recipe: PizzaRecipe; size: number }) {
  const [dpr, setDpr] = useState(1.5);

  return (
    <Canvas
      className="wkp-builder__canvas"
      dpr={[1, dpr]}
      camera={{ position: [0, 3, 2], fov: 34, near: 0.05, far: 40 }}
      gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.05;
      }}
      aria-hidden="true"
    >
      <PerformanceMonitor onDecline={() => setDpr(1)} onIncline={() => setDpr(1.75)} />
      <StudioLights />
      <BuilderRig recipe={recipe} size={size} />
    </Canvas>
  );
}
