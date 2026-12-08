import type { Pizza } from '../../lib/types';

/**
 * Pure, render-free logic for the 3D pizza: which toppings a pizza shows,
 * where they land, and how scroll progress maps onto the build stages.
 * Kept free of three.js so it can be unit tested in jsdom.
 */

export type ToppingKind =
  | 'pepperoni'
  | 'sausage'
  | 'chicken'
  | 'mince'
  | 'mushroom'
  | 'onion'
  | 'capsicum'
  | 'redPepper'
  | 'jalapeno'
  | 'olive'
  | 'corn'
  | 'paneer'
  | 'tomato'
  | 'leaf'
  | 'garlic'
  | 'pineapple';

export type SauceTone = 'tomato' | 'cafreal' | 'periPeri' | 'bbq' | 'pesto';

export interface PizzaRecipe {
  key: string;
  sauce: SauceTone;
  toppings: ToppingKind[];
}

/** Ordered: the first rule that matches a word wins, so specific words come first. */
const KIND_RULES: Array<[RegExp, ToppingKind]> = [
  [/pepperoni|salami/, 'pepperoni'],
  [/chori[sz]o|sausage|frankfurter/, 'sausage'],
  [/kheema|keema|mince|seekh|kebab|kabab/, 'mince'],
  [/chicken|tikka|tandoori|cafreal|beef|pork|ham|bacon|meat|mutton|prawn|shrimp/, 'chicken'],
  [/mushroom/, 'mushroom'],
  [/onion/, 'onion'],
  [/red pepper|paprika|bell pepper red/, 'redPepper'],
  [/capsicum|green pepper|bell pepper/, 'capsicum'],
  [/jalap|chilli|chili/, 'jalapeno'],
  [/olive/, 'olive'],
  [/corn/, 'corn'],
  [/paneer|tofu|feta|cottage/, 'paneer'],
  [/tomato/, 'tomato'],
  [/basil|spinach|palak|rocket|arugula|herb|oregano|coriander|cilantro/, 'leaf'],
  [/garlic/, 'garlic'],
  [/pineapple/, 'pineapple'],
];

export function classifyTopping(name: string): ToppingKind | null {
  const value = name.toLowerCase();
  for (const [pattern, kind] of KIND_RULES) {
    if (pattern.test(value)) return kind;
  }
  return null;
}

export function sauceFor(text: string): SauceTone {
  const value = text.toLowerCase();
  if (/cafreal|green masala/.test(value)) return 'cafreal';
  if (/peri[\s-]?peri|piri/.test(value)) return 'periPeri';
  if (/bbq|barbe/.test(value)) return 'bbq';
  if (/pesto|palak|spinach/.test(value)) return 'pesto';
  return 'tomato';
}

const SHOWCASE_TOPPINGS: ToppingKind[] = ['pepperoni', 'mushroom', 'onion', 'capsicum', 'olive', 'leaf'];
const VEG_FALLBACK: ToppingKind[] = ['onion', 'capsicum', 'corn', 'mushroom', 'leaf'];
const NON_VEG_FALLBACK: ToppingKind[] = ['chicken', 'onion', 'capsicum', 'corn'];
const CHEESE_ONLY = /margh?er+ita|cheese/;

function unique<T>(items: T[]) {
  return Array.from(new Set(items));
}

/**
 * Work out what goes on a pizza. Prefer the toppings linked in the admin,
 * then words in the name and description, then a sensible veg / non-veg mix.
 */
export function recipeForPizza(pizza: Pizza | null | undefined): PizzaRecipe {
  if (!pizza) {
    return { key: 'showcase', sauce: 'tomato', toppings: SHOWCASE_TOPPINGS };
  }

  const text = `${pizza.name} ${pizza.description || ''}`;
  const linked = (pizza.pizza_toppings || [])
    .map((entry) => entry.toppings?.name)
    .filter((name): name is string => Boolean(name))
    .map(classifyTopping)
    .filter((kind): kind is ToppingKind => kind !== null);

  const fromText = text
    .split(/[,&/+]|\band\b|\bwith\b/i)
    .map((part) => classifyTopping(part))
    .filter((kind): kind is ToppingKind => kind !== null);

  let toppings = unique(linked.length ? linked : fromText);

  if (!toppings.length) {
    if (CHEESE_ONLY.test(text.toLowerCase())) {
      toppings = ['leaf'];
    } else {
      toppings = pizza.is_veg ? VEG_FALLBACK : NON_VEG_FALLBACK;
    }
  }

  return { key: pizza.id, sauce: sauceFor(text), toppings: toppings.slice(0, 6) };
}

/** Small deterministic PRNG so the same pizza always gets the same layout. */
export function seededRandom(seedText: string) {
  let seed = 2166136261;
  for (let index = 0; index < seedText.length; index += 1) {
    seed ^= seedText.charCodeAt(index);
    seed = Math.imul(seed, 16777619);
  }
  return () => {
    seed += 0x6d2b79f5;
    let value = seed;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export interface ToppingPlacement {
  kind: ToppingKind;
  x: number;
  z: number;
  rotation: number;
  tilt: number;
  scale: number;
  /** 0..1, when in the drop sequence this piece falls. */
  delay: number;
  /** Height it falls from. */
  lift: number;
}

const PIECES_PER_KIND: Record<ToppingKind, number> = {
  pepperoni: 14,
  sausage: 16,
  chicken: 22,
  mince: 30,
  mushroom: 16,
  onion: 14,
  capsicum: 14,
  redPepper: 12,
  jalapeno: 14,
  olive: 16,
  corn: 40,
  paneer: 18,
  tomato: 10,
  leaf: 10,
  garlic: 24,
  pineapple: 14,
};

/**
 * Scatter toppings over the cheese with a minimum spacing so pieces don't pile
 * up, and give each piece a staggered drop time.
 */
export function placeToppings(recipe: PizzaRecipe, radius = 0.82): ToppingPlacement[] {
  const placements: ToppingPlacement[] = [];
  const kinds = recipe.toppings.length ? recipe.toppings : SHOWCASE_TOPPINGS;
  const density = kinds.length > 4 ? 0.7 : kinds.length > 2 ? 0.85 : 1;

  kinds.forEach((kind, kindIndex) => {
    // Seeded per topping so adding one in the builder doesn't move the others.
    const random = seededRandom(`${recipe.key}:${kind}`);
    const count = Math.max(4, Math.round(PIECES_PER_KIND[kind] * density));
    const minSpacing = kind === 'corn' || kind === 'mince' || kind === 'garlic' ? 0.05 : 0.11;
    let attempts = 0;
    let placed = 0;

    while (placed < count && attempts < count * 40) {
      attempts += 1;
      // sqrt keeps the distribution even across the disc instead of bunching in the middle
      const distance = Math.sqrt(random()) * radius;
      const angle = random() * Math.PI * 2;
      const x = Math.cos(angle) * distance;
      const z = Math.sin(angle) * distance;
      const crowded = placements.some(
        (other) => other.kind === kind && Math.hypot(other.x - x, other.z - z) < minSpacing
      );
      if (crowded) continue;

      placements.push({
        kind,
        x,
        z,
        rotation: random() * Math.PI * 2,
        tilt: (random() - 0.5) * 0.25,
        scale: 0.85 + random() * 0.3,
        delay: Math.min(0.92, (kindIndex / kinds.length) * 0.7 + random() * 0.25),
        lift: 1.4 + random() * 1.2,
      });
      placed += 1;
    }
  });

  return placements;
}

export function clamp01(value: number) {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

export function smoothstep(edge0: number, edge1: number, value: number) {
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** Ease-out with a small bounce as a piece lands. */
export function dropCurve(t: number) {
  const x = clamp01(t);
  if (x < 0.72) {
    const fall = x / 0.72;
    return fall * fall;
  }
  const settle = (x - 0.72) / 0.28;
  return 1 + Math.sin(settle * Math.PI) * 0.06 * (1 - settle);
}

export interface BuildStages {
  knead: number;
  sauce: number;
  cheese: number;
  toppings: number;
  bake: number;
}

/** Where each build step sits along the hero's scroll. */
export const STAGE_WINDOWS: Record<keyof BuildStages, [number, number]> = {
  knead: [0.06, 0.28],
  sauce: [0.3, 0.46],
  cheese: [0.46, 0.6],
  toppings: [0.6, 0.8],
  bake: [0.8, 0.96],
};

export function stagesAt(progress: number): BuildStages {
  return {
    knead: smoothstep(...STAGE_WINDOWS.knead, progress),
    sauce: smoothstep(...STAGE_WINDOWS.sauce, progress),
    cheese: smoothstep(...STAGE_WINDOWS.cheese, progress),
    toppings: clamp01((progress - STAGE_WINDOWS.toppings[0]) / (STAGE_WINDOWS.toppings[1] - STAGE_WINDOWS.toppings[0])),
    bake: smoothstep(...STAGE_WINDOWS.bake, progress),
  };
}

/** Index of the caption to show (0..4) for a given scroll progress. */
export function activeStageIndex(progress: number) {
  if (progress < STAGE_WINDOWS.sauce[0]) return 0;
  if (progress < STAGE_WINDOWS.cheese[0]) return 1;
  if (progress < STAGE_WINDOWS.toppings[0]) return 2;
  if (progress < STAGE_WINDOWS.bake[0]) return 3;
  return 4;
}

export function wrapIndex(index: number, length: number) {
  if (length <= 0) return 0;
  return ((index % length) + length) % length;
}

/**
 * The builder's pizza: the base recipe plus any extras the customer picks
 * that we know how to draw (extra cheese and the like add nothing visible).
 */
export function builderRecipe(base: PizzaRecipe, extraNames: string[]): PizzaRecipe {
  const extras = extraNames.map(classifyTopping).filter((kind): kind is ToppingKind => kind !== null);
  const toppings = unique([...base.toppings, ...extras]).slice(0, 8);
  return { ...base, toppings };
}
