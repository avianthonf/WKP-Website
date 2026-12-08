'use client';

import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { PerformanceMonitor } from '@react-three/drei';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { StudioLights } from './hero-scene';
import { BlobShadow, PizzaModel } from './pizza-model';
import type { BuildStages, PizzaRecipe } from './pizza-recipe';

/*
 * The signature-pizza stage: a finished pizza on a wooden peel that the
 * visitor spins by dragging. Switching pizzas re-drops the toppings.
 */

function makeWoodTexture() {
  if (typeof document === 'undefined') return null;
  const width = 512;
  const height = 128;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) return null;
  const base = context.createLinearGradient(0, 0, 0, height);
  base.addColorStop(0, '#a26b3a');
  base.addColorStop(0.5, '#b97f47');
  base.addColorStop(1, '#94602f');
  context.fillStyle = base;
  context.fillRect(0, 0, width, height);
  let seed = 7;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let line = 0; line < 70; line += 1) {
    const y = random() * height;
    context.strokeStyle = `rgba(${70 + random() * 30}, ${38 + random() * 20}, 18, ${0.12 + random() * 0.2})`;
    context.lineWidth = 0.6 + random() * 1.6;
    context.beginPath();
    context.moveTo(0, y);
    for (let x = 0; x <= width; x += 32) {
      context.lineTo(x, y + Math.sin(x * 0.02 + line) * (2 + random() * 3));
    }
    context.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function Peel() {
  const texture = useMemo(() => makeWoodTexture(), []);
  const material = useMemo(
    () => new THREE.MeshStandardMaterial({ map: texture, roughness: 0.72, color: '#ffffff' }),
    [texture]
  );
  useEffect(
    () => () => {
      texture?.dispose();
      material.dispose();
    },
    [texture, material]
  );

  return (
    <group position={[0, -0.035, 0]}>
      <mesh material={material}>
        <cylinderGeometry args={[1.14, 1.16, 0.035, 96]} />
      </mesh>
      <mesh material={material} position={[0, 0, 1.62]}>
        <boxGeometry args={[0.22, 0.035, 1.05]} />
      </mesh>
      <mesh material={material} position={[0, 0, 1.06]}>
        <boxGeometry args={[0.42, 0.035, 0.22]} />
      </mesh>
    </group>
  );
}

function CarouselRig({
  recipe,
  rotationRef,
}: {
  recipe: PizzaRecipe;
  rotationRef: React.RefObject<number>;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const stagesRef = useRef<BuildStages>({ knead: 1, sauce: 1, cheese: 1, toppings: 1, bake: 1 });
  const dropStart = useRef<number | null>(null);
  const shownRotation = useRef(0);
  const swap = useRef(1);
  const { camera, size, clock } = useThree();

  useEffect(() => {
    dropStart.current = clock.elapsedTime;
    swap.current = 0;
  }, [recipe.key, clock]);

  useFrame((state, delta) => {
    const time = state.clock.elapsedTime;
    const stages = stagesRef.current;
    if (dropStart.current !== null) {
      const local = (time - dropStart.current) / 1.1;
      stages.toppings = Math.min(1, Math.max(0, local));
      if (local >= 1) dropStart.current = null;
    }
    swap.current = Math.min(1, swap.current + delta * 2.6);

    const target = rotationRef.current ?? 0;
    shownRotation.current += (target - shownRotation.current) * (1 - Math.exp(-Math.min(delta, 0.1) * 10));

    if (groupRef.current) {
      groupRef.current.rotation.y = shownRotation.current;
      // A little hop when a new pizza slides onto the peel.
      const hop = Math.sin(swap.current * Math.PI) * 0.08;
      groupRef.current.position.y = hop;
      const scale = 0.9 + 0.1 * (1 - Math.pow(1 - swap.current, 3));
      groupRef.current.scale.setScalar(scale);
    }

    const narrow = size.width / Math.max(1, size.height) < 0.85;
    const distance = narrow ? 4.6 : 3.7;
    const elevation = 0.92 + state.pointer.y * 0.06;
    camera.position.set(
      Math.sin(state.pointer.x * 0.12) * Math.cos(elevation) * distance,
      Math.sin(elevation) * distance,
      Math.cos(state.pointer.x * 0.12) * Math.cos(elevation) * distance
    );
    camera.lookAt(0, -0.05, 0.25);
  });

  return (
    <>
      <group ref={groupRef}>
        <Peel />
        <PizzaModel recipe={recipe} stagesRef={stagesRef} showSteam={false} />
      </group>
      <group position={[0, -0.06, 0]}>
        <BlobShadow radius={1.35} opacity={0.6} />
      </group>
    </>
  );
}

export default function CarouselScene({
  recipe,
  rotationRef,
  active,
}: {
  recipe: PizzaRecipe;
  rotationRef: React.RefObject<number>;
  active: boolean;
}) {
  const [dpr, setDpr] = useState(1.5);

  return (
    <Canvas
      className="wkp-exp__canvas"
      frameloop={active ? 'always' : 'never'}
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
      <StudioLights warm={0.9} />
      <CarouselRig recipe={recipe} rotationRef={rotationRef} />
    </Canvas>
  );
}
