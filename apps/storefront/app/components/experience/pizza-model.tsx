'use client';

import { useFrame } from '@react-three/fiber';
import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import {
  dropCurve,
  placeToppings,
  type BuildStages,
  type PizzaRecipe,
  type SauceTone,
  type ToppingKind,
  type ToppingPlacement,
} from './pizza-recipe';

/*
 * A procedural pizza. Everything is generated in code (no photos, no model
 * files), so it loads instantly and every pizza on the menu gets its own look.
 * Units: the pizza has a radius of about 1.
 */

const BASE_TOP = 0.07;
const SAUCE_Y = BASE_TOP + 0.004;
const CHEESE_Y = BASE_TOP + 0.009;
const TOPPING_Y = BASE_TOP + 0.03;
const PROFILE_POINTS = 56;
const LATHE_SEGMENTS = 96;

const SAUCE_COLORS: Record<SauceTone, string> = {
  tomato: '#b8301b',
  cafreal: '#3f6b26',
  periPeri: '#c4421d',
  bbq: '#6b2a17',
  pesto: '#4d7a2a',
};

/* ------------------------------------------------------------------ */
/* Dough: one mesh that morphs from a kneaded ball into a flat base.   */
/* ------------------------------------------------------------------ */

function resample(points: THREE.Vector2[], count: number) {
  const lengths = [0];
  for (let index = 1; index < points.length; index += 1) {
    lengths.push(lengths[index - 1] + points[index].distanceTo(points[index - 1]));
  }
  const total = lengths[lengths.length - 1];
  const result: THREE.Vector2[] = [];
  const params: number[] = [];
  let segment = 1;
  for (let index = 0; index < count; index += 1) {
    const target = (index / (count - 1)) * total;
    while (segment < lengths.length - 1 && lengths[segment] < target) segment += 1;
    const span = lengths[segment] - lengths[segment - 1] || 1;
    const t = (target - lengths[segment - 1]) / span;
    result.push(points[segment - 1].clone().lerp(points[segment], t));
    params.push(target / total);
  }
  return { points: result, params };
}

function buildDoughGeometry() {
  // Base profile: flat top, puffed crust at the edge, flat underside.
  const control: THREE.Vector2[] = [new THREE.Vector2(0.0001, BASE_TOP)];
  for (let index = 1; index <= 10; index += 1) control.push(new THREE.Vector2((index / 10) * 0.84, BASE_TOP));
  const rimCenter = new THREE.Vector2(0.925, 0.085);
  for (let index = 0; index <= 18; index += 1) {
    const angle = Math.PI * 0.95 - (index / 18) * Math.PI * 1.45;
    control.push(new THREE.Vector2(rimCenter.x + Math.cos(angle) * 0.085, rimCenter.y + Math.sin(angle) * 0.07));
  }
  control.push(new THREE.Vector2(0.9, 0.0));
  for (let index = 1; index <= 8; index += 1) control.push(new THREE.Vector2(0.9 * (1 - index / 8) + 0.0001, 0));

  // Lathe profiles run bottom to top so the faces point outward.
  control.reverse();
  const { points: discProfile, params } = resample(control, PROFILE_POINTS);

  // Ball profile: a sphere whose surface parameter lines up with the disc's,
  // so vertex i on the ball becomes vertex i on the base.
  const ballRadius = 0.46;
  const ballProfile = params.map((t) => {
    const theta = Math.PI - t * Math.PI;
    return new THREE.Vector2(Math.max(0.0001, Math.sin(theta) * ballRadius), ballRadius * (1 + Math.cos(theta)));
  });

  const ball = new THREE.LatheGeometry(ballProfile, LATHE_SEGMENTS);
  const disc = new THREE.LatheGeometry(discProfile, LATHE_SEGMENTS);

  // aRim marks the crust so the bake can brown it more than the middle.
  const rimValues = new Float32Array(ball.attributes.position.count);
  for (let segment = 0; segment <= LATHE_SEGMENTS; segment += 1) {
    for (let index = 0; index < PROFILE_POINTS; index += 1) {
      const point = discProfile[index];
      const rim = point.x > 0.82 && point.y > 0.02 ? Math.min(1, (point.x - 0.82) / 0.08) : point.y < 0.01 ? 0.5 : 0;
      rimValues[segment * PROFILE_POINTS + index] = rim;
    }
  }
  ball.setAttribute('aRim', new THREE.BufferAttribute(rimValues, 1));
  ball.morphAttributes.position = [disc.attributes.position];
  ball.morphAttributes.normal = [disc.attributes.normal];
  disc.dispose();
  return ball;
}

function makeSpeckleTexture(base: string, speck: string, density: number) {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.fillStyle = base;
  context.fillRect(0, 0, size, size);
  for (let index = 0; index < density; index += 1) {
    context.globalAlpha = 0.08 + Math.random() * 0.18;
    context.fillStyle = speck;
    const radius = 0.4 + Math.random() * 1.8;
    context.beginPath();
    context.arc(Math.random() * size, Math.random() * size, radius, 0, Math.PI * 2);
    context.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(4, 1);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

type ShaderUniforms = Record<string, THREE.IUniform>;

function useDoughMaterial() {
  return useMemo(() => {
    const uniforms: ShaderUniforms = { uBake: { value: 0 } };
    const material = new THREE.MeshStandardMaterial({
      color: '#f1dcb3',
      roughness: 0.82,
      side: THREE.DoubleSide,
      metalness: 0,
      map: makeSpeckleTexture('#ffffff', '#b88a52', 1400),
    });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uBake = uniforms.uBake;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aRim;\nvarying float vRim;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRim = aRim;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uBake;\nvarying float vRim;')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          vec3 toasted = vec3(0.86, 0.55, 0.27);
          vec3 charred = vec3(0.45, 0.25, 0.12);
          float browning = uBake * (0.28 + 0.72 * vRim);
          diffuseColor.rgb *= mix(vec3(1.0), toasted, browning);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * charred * 1.6, browning * vRim * 0.35);`
        );
    };
    return { material, uniforms };
  }, []);
}

/* ------------------------------------------------------------------ */
/* Sauce and cheese: discs revealed by a shader as the stage advances. */
/* ------------------------------------------------------------------ */

const NOISE_GLSL = `
float wkpHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
float wkpNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(wkpHash(i), wkpHash(i + vec2(1.0, 0.0)), u.x), mix(wkpHash(i + vec2(0.0, 1.0)), wkpHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float wkpFbm(vec2 p) {
  float value = 0.0;
  float amplitude = 0.5;
  for (int octave = 0; octave < 4; octave++) {
    value += amplitude * wkpNoise(p);
    p *= 2.03;
    amplitude *= 0.5;
  }
  return value;
}`;

function useRevealMaterial(kind: 'sauce' | 'cheese', color: string) {
  return useMemo(() => {
    const uniforms: ShaderUniforms = {
      uReveal: { value: 0 },
      uBake: { value: 0 },
      uRadius: { value: kind === 'sauce' ? 0.86 : 0.83 },
    };
    const material = new THREE.MeshStandardMaterial({
      color,
      roughness: kind === 'sauce' ? 0.38 : 0.5,
      metalness: 0,
      side: THREE.DoubleSide,
    });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vLocal;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLocal = position.xy;');
      const reveal =
        kind === 'sauce'
          ? `
          float r = length(vLocal) / uRadius;
          float a = atan(vLocal.y, vLocal.x) / 6.2831853 + 0.5;
          float spiral = fract(a - r * 2.6);
          float order = r * 0.9 + spiral * 0.08 + (wkpFbm(vLocal * 9.0) - 0.5) * 0.06;
          if (order > uReveal * 1.08) discard;
          float edge = 0.96 + (wkpFbm(vec2(a * 24.0, 1.0)) - 0.5) * 0.08;
          if (r > edge) discard;
          diffuseColor.rgb *= 0.88 + wkpFbm(vLocal * 14.0) * 0.24;
          diffuseColor.rgb *= mix(1.0, 0.78, uBake);`
          : `
          float r = length(vLocal) / uRadius;
          float blob = wkpFbm(vLocal * 5.5);
          float order = r * 0.55 + blob * 0.55;
          if (order > uReveal * 1.12) discard;
          float edge = 0.97 + (wkpFbm(vLocal * 7.0) - 0.5) * 0.12;
          if (r > edge) discard;
          float spots = smoothstep(0.58, 0.8, wkpFbm(vLocal * 11.0 + 3.0));
          vec3 golden = vec3(0.93, 0.66, 0.3);
          vec3 blister = vec3(0.6, 0.33, 0.12);
          diffuseColor.rgb = mix(diffuseColor.rgb, golden * diffuseColor.rgb * 1.15, uBake * 0.55);
          diffuseColor.rgb = mix(diffuseColor.rgb, blister, uBake * spots * 0.75);`;
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>\nuniform float uReveal;\nuniform float uBake;\nuniform float uRadius;\nvarying vec2 vLocal;\n${NOISE_GLSL}`
        )
        .replace('#include <color_fragment>', `#include <color_fragment>\n${reveal}`);
    };
    return { material, uniforms };
  }, [kind, color]);
}

function buildCheeseGeometry() {
  const geometry = new THREE.RingGeometry(0.0001, 0.83, 160, 36);
  const position = geometry.attributes.position;
  const random = (x: number, y: number) => {
    const value = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
    return value - Math.floor(value);
  };
  for (let index = 0; index < position.count; index += 1) {
    const x = position.getX(index);
    const y = position.getY(index);
    const radius = Math.hypot(x, y);
    const bubble = Math.sin(x * 23) * Math.cos(y * 19) * 0.004 + random(Math.round(x * 30), Math.round(y * 30)) * 0.004;
    position.setZ(index, bubble * (1 - radius * 0.6));
  }
  geometry.computeVertexNormals();
  return geometry;
}

/* ------------------------------------------------------------------ */
/* Toppings                                                            */
/* ------------------------------------------------------------------ */

function flatShape(shape: THREE.Shape, depth: number) {
  const geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.003, bevelSegments: 1 });
  geometry.center();
  geometry.rotateX(-Math.PI / 2);
  return geometry;
}

function mushroomShape() {
  const shape = new THREE.Shape();
  shape.moveTo(-0.02, -0.05);
  shape.lineTo(0.02, -0.05);
  shape.lineTo(0.022, -0.005);
  shape.quadraticCurveTo(0.075, -0.002, 0.07, 0.02);
  shape.quadraticCurveTo(0.05, 0.065, 0, 0.065);
  shape.quadraticCurveTo(-0.05, 0.065, -0.07, 0.02);
  shape.quadraticCurveTo(-0.075, -0.002, -0.022, -0.005);
  shape.lineTo(-0.02, -0.05);
  return shape;
}

function leafShape() {
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.07);
  shape.quadraticCurveTo(0.05, -0.02, 0, 0.07);
  shape.quadraticCurveTo(-0.05, -0.02, 0, -0.07);
  return shape;
}

function toppingGeometry(kind: ToppingKind): THREE.BufferGeometry {
  switch (kind) {
    case 'pepperoni':
      return new THREE.CylinderGeometry(0.085, 0.082, 0.018, 28);
    case 'sausage':
      return new THREE.CylinderGeometry(0.05, 0.05, 0.024, 18);
    case 'tomato':
      return new THREE.CylinderGeometry(0.07, 0.07, 0.014, 22);
    case 'chicken': {
      const geometry = new THREE.DodecahedronGeometry(0.045, 0);
      geometry.scale(1.1, 0.6, 1.4);
      return geometry;
    }
    case 'mince':
      return new THREE.IcosahedronGeometry(0.026, 0);
    case 'mushroom':
      return flatShape(mushroomShape(), 0.012);
    case 'leaf':
      return flatShape(leafShape(), 0.004);
    case 'onion':
      return new THREE.TorusGeometry(0.075, 0.007, 6, 28, Math.PI * 1.25).rotateX(Math.PI / 2);
    case 'capsicum':
    case 'redPepper':
      return new THREE.TorusGeometry(0.07, 0.012, 6, 22, Math.PI * 0.9).rotateX(Math.PI / 2);
    case 'jalapeno':
      return new THREE.TorusGeometry(0.034, 0.01, 6, 18).rotateX(Math.PI / 2);
    case 'olive':
      return new THREE.TorusGeometry(0.027, 0.013, 8, 18).rotateX(Math.PI / 2);
    case 'corn': {
      const geometry = new THREE.SphereGeometry(0.018, 8, 6);
      geometry.scale(1, 0.75, 1.1);
      return geometry;
    }
    case 'paneer':
      return new THREE.BoxGeometry(0.065, 0.045, 0.065);
    case 'garlic': {
      const geometry = new THREE.SphereGeometry(0.016, 7, 5);
      geometry.scale(1.3, 0.45, 1);
      return geometry;
    }
    case 'pineapple':
      return new THREE.BoxGeometry(0.075, 0.03, 0.04);
    default:
      return new THREE.SphereGeometry(0.03, 8, 6);
  }
}

const TOPPING_LOOK: Record<ToppingKind, { color: string; roughness: number }> = {
  pepperoni: { color: '#a3301c', roughness: 0.45 },
  sausage: { color: '#8c3a1f', roughness: 0.55 },
  chicken: { color: '#c78746', roughness: 0.78 },
  mince: { color: '#6b3a1f', roughness: 0.85 },
  mushroom: { color: '#d8c19c', roughness: 0.7 },
  onion: { color: '#b46b93', roughness: 0.4 },
  capsicum: { color: '#3b8a2c', roughness: 0.3 },
  redPepper: { color: '#c7301c', roughness: 0.3 },
  jalapeno: { color: '#4c8f26', roughness: 0.35 },
  olive: { color: '#1b1714', roughness: 0.25 },
  corn: { color: '#f2c13a', roughness: 0.4 },
  paneer: { color: '#f4ead2', roughness: 0.9 },
  tomato: { color: '#d63c25', roughness: 0.35 },
  leaf: { color: '#2e6b28', roughness: 0.5 },
  garlic: { color: '#efe2bf', roughness: 0.7 },
  pineapple: { color: '#f0c64c', roughness: 0.45 },
};

const tempObject = new THREE.Object3D();

function ToppingLayer({
  kind,
  placements,
  stagesRef,
  dropOnMount,
}: {
  kind: ToppingKind;
  placements: ToppingPlacement[];
  stagesRef: React.RefObject<BuildStages>;
  /** Drop on its own clock when it appears (builder), instead of following the scroll. */
  dropOnMount: boolean;
}) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const lastProgress = useRef(-1);
  const mountedAt = useRef<number | null>(null);
  // On its own clock a layer starts falling at once rather than waiting its turn.
  const baseDelay = useMemo(
    () => (dropOnMount && placements.length ? Math.min(...placements.map((piece) => piece.delay)) : 0),
    [dropOnMount, placements]
  );

  // A new piece count rebuilds the instanced mesh, so its matrices must be written again.
  useLayoutEffect(() => {
    lastProgress.current = -1;
  }, [placements]);
  const geometry = useMemo(() => toppingGeometry(kind), [kind]);
  const material = useMemo(
    () => new THREE.MeshStandardMaterial({ color: TOPPING_LOOK[kind].color, roughness: TOPPING_LOOK[kind].roughness }),
    [kind]
  );

  useLayoutEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material]
  );

  useFrame((state) => {
    const mesh = meshRef.current;
    const stages = stagesRef.current;
    if (!mesh || !stages) return;
    let progress = stages.toppings;
    if (dropOnMount) {
      if (mountedAt.current === null) mountedAt.current = state.clock.elapsedTime;
      progress = Math.min(1, (state.clock.elapsedTime - mountedAt.current) / 1.1);
    }
    if (Math.abs(progress - lastProgress.current) < 0.0005) return;
    lastProgress.current = progress;

    placements.forEach((piece, index) => {
      // Each piece falls in its own short window inside the toppings stage.
      const local = (progress - (piece.delay - baseDelay) * 0.7) / 0.3;
      const landed = dropCurve(local);
      const visible = local > 0;
      const height = TOPPING_Y + piece.lift * (1 - Math.min(1, landed)) + (landed > 1 ? (landed - 1) * 0.4 : 0);
      tempObject.position.set(piece.x, height, piece.z);
      const spin = (1 - Math.min(1, Math.max(0, local))) * 3.2;
      tempObject.rotation.set(piece.tilt + spin * 0.4, piece.rotation + spin, piece.tilt * 0.5);
      const scale = visible ? piece.scale : 0.0001;
      tempObject.scale.setScalar(scale);
      tempObject.updateMatrix();
      mesh.setMatrixAt(index, tempObject.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh
      ref={meshRef}
      args={[geometry, material, placements.length]}
      castShadow={false}
      receiveShadow={false}
      frustumCulled={false}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Steam                                                                */
/* ------------------------------------------------------------------ */

function makeSoftDot() {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext('2d');
  if (!context) return null;
  const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.4, 'rgba(255,255,255,0.35)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

function Steam({ stagesRef, count = 70 }: { stagesRef: React.RefObject<BuildStages>; count?: number }) {
  const pointsRef = useRef<THREE.Points>(null);
  const { geometry, material, seeds } = useMemo(() => {
    const seedValues = Array.from({ length: count }, () => ({
      x: (Math.random() - 0.5) * 1.4,
      z: (Math.random() - 0.5) * 1.4,
      speed: 0.12 + Math.random() * 0.18,
      offset: Math.random(),
      sway: Math.random() * Math.PI * 2,
    }));
    const steamGeometry = new THREE.BufferGeometry();
    steamGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    const steamMaterial = new THREE.PointsMaterial({
      size: 0.32,
      map: makeSoftDot(),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      color: '#fff4e6',
      sizeAttenuation: true,
    });
    return { geometry: steamGeometry, material: steamMaterial, seeds: seedValues };
  }, [count]);

  useLayoutEffect(
    () => () => {
      geometry.dispose();
      material.map?.dispose();
      material.dispose();
    },
    [geometry, material]
  );

  useFrame((state) => {
    const bake = stagesRef.current?.bake ?? 0;
    material.opacity = bake * 0.16;
    if (bake <= 0.01 || !pointsRef.current) return;
    const time = state.clock.elapsedTime;
    const position = geometry.attributes.position as THREE.BufferAttribute;
    seeds.forEach((seed, index) => {
      const life = (time * seed.speed + seed.offset) % 1;
      position.setXYZ(
        index,
        seed.x + Math.sin(time * 0.6 + seed.sway) * 0.08 * life,
        0.12 + life * 1.3,
        seed.z + Math.cos(time * 0.5 + seed.sway) * 0.08 * life
      );
    });
    position.needsUpdate = true;
  });

  return <points ref={pointsRef} geometry={geometry} material={material} frustumCulled={false} />;
}

/* ------------------------------------------------------------------ */
/* The pizza                                                            */
/* ------------------------------------------------------------------ */

export function PizzaModel({
  recipe,
  stagesRef,
  showSteam = true,
  dropOnMount = false,
}: {
  recipe: PizzaRecipe;
  stagesRef: React.RefObject<BuildStages>;
  showSteam?: boolean;
  dropOnMount?: boolean;
}) {
  const doughRef = useRef<THREE.Mesh>(null);
  const sauceRef = useRef<THREE.Mesh>(null);
  const cheeseRef = useRef<THREE.Mesh>(null);
  const doughGeometry = useMemo(() => buildDoughGeometry(), []);
  const cheeseGeometry = useMemo(() => buildCheeseGeometry(), []);
  const sauceGeometry = useMemo(() => new THREE.CircleGeometry(0.86, 128), []);
  const dough = useDoughMaterial();
  const sauce = useRevealMaterial('sauce', SAUCE_COLORS[recipe.sauce]);
  const cheese = useRevealMaterial('cheese', '#f5d88a');
  const placements = useMemo(() => placeToppings(recipe), [recipe]);
  const byKind = useMemo(() => {
    const groups = new Map<ToppingKind, ToppingPlacement[]>();
    placements.forEach((piece) => {
      const list = groups.get(piece.kind) || [];
      list.push(piece);
      groups.set(piece.kind, list);
    });
    return Array.from(groups.entries());
  }, [placements]);

  useLayoutEffect(() => {
    doughRef.current?.updateMorphTargets();
  }, [doughGeometry]);

  useLayoutEffect(
    () => () => {
      doughGeometry.dispose();
      cheeseGeometry.dispose();
      sauceGeometry.dispose();
      dough.material.map?.dispose();
      dough.material.dispose();
    },
    [doughGeometry, cheeseGeometry, sauceGeometry, dough]
  );

  useLayoutEffect(
    () => () => {
      sauce.material.dispose();
      cheese.material.dispose();
    },
    [sauce, cheese]
  );

  useFrame((state) => {
    const stages = stagesRef.current;
    const mesh = doughRef.current;
    if (!stages || !mesh) return;
    const time = state.clock.elapsedTime;

    if (mesh.morphTargetInfluences) mesh.morphTargetInfluences[0] = stages.knead;
    // While it's still a ball the dough breathes, like it's being worked.
    const squash = (1 - stages.knead) * Math.sin(time * 2.4) * 0.035;
    mesh.scale.set(1 + squash, 1 - squash * 1.4, 1 + squash);

    dough.uniforms.uBake.value = stages.bake;
    sauce.uniforms.uReveal.value = stages.sauce;
    sauce.uniforms.uBake.value = stages.bake;
    cheese.uniforms.uReveal.value = stages.cheese;
    cheese.uniforms.uBake.value = stages.bake;

    if (sauceRef.current) sauceRef.current.visible = stages.sauce > 0.001 && stages.knead > 0.98;
    if (cheeseRef.current) {
      cheeseRef.current.visible = stages.cheese > 0.001 && stages.knead > 0.98;
      // Cheese settles as it melts.
      cheeseRef.current.position.y = CHEESE_Y + (1 - stages.cheese) * 0.02;
    }
  });

  return (
    <group>
      <mesh ref={doughRef} geometry={doughGeometry} material={dough.material} />
      <mesh
        ref={sauceRef}
        geometry={sauceGeometry}
        material={sauce.material}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, SAUCE_Y, 0]}
        visible={false}
      />
      <mesh
        ref={cheeseRef}
        geometry={cheeseGeometry}
        material={cheese.material}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, CHEESE_Y, 0]}
        visible={false}
      />
      {byKind.map(([kind, pieces]) => (
        <ToppingLayer
          key={`${recipe.key}-${kind}`}
          kind={kind}
          placements={pieces}
          stagesRef={stagesRef}
          dropOnMount={dropOnMount}
        />
      ))}
      {showSteam ? <Steam stagesRef={stagesRef} /> : null}
    </group>
  );
}

/** Soft round shadow under the pizza; cheaper than real-time shadows. */
export function BlobShadow({ radius = 1.25, opacity = 0.5 }: { radius?: number; opacity?: number }) {
  const texture = useMemo(() => {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const context = canvas.getContext('2d');
    if (!context) return null;
    const gradient = context.createRadialGradient(64, 64, 10, 64, 64, 64);
    gradient.addColorStop(0, 'rgba(0,0,0,0.85)');
    gradient.addColorStop(0.55, 'rgba(0,0,0,0.35)');
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(canvas);
  }, []);

  useLayoutEffect(() => () => texture?.dispose(), [texture]);

  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.005, 0]}>
      <planeGeometry args={[radius * 2.4, radius * 2.4]} />
      <meshBasicMaterial map={texture} transparent opacity={opacity} depthWrite={false} />
    </mesh>
  );
}
