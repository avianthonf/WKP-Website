import { getConfigValue, getHomeFeaturedPizzas, getHomeHeroPizza, getStorefrontState } from '../../lib/catalog';
import type { Pizza, StorefrontBundle } from '../../lib/types';
import { activeStageIndex } from './pizza-recipe';

/**
 * Pure helpers for the 3D homepage: which mode to show, the copy for each
 * build stage (overridable from admin), and which pizzas the carousel shows.
 */

export type ExperienceMode = 'pending' | 'immersive' | 'classic';

export interface ExperienceStage {
  word: string;
  title: string;
  copy: string;
}

export const DEFAULT_STAGES: ExperienceStage[] = [
  { word: 'KNEAD', title: 'It starts as dough', copy: 'A soft ball of dough, rested and ready to stretch.' },
  { word: 'SAUCE', title: 'Sauce, edge to edge', copy: 'Spread in a spiral from the middle out.' },
  { word: 'MELT', title: 'Cheese goes on', copy: 'A generous layer, right up to the crust.' },
  { word: 'LOAD', title: 'Toppings land', copy: 'Every piece in its place.' },
  { word: 'BAKE', title: 'Into the oven', copy: 'Until the crust is golden and the cheese blisters.' },
];

/** Decide between the 3D homepage and the classic one. */
export function decideExperienceMode({
  configMode,
  reducedMotion,
  webgl,
}: {
  configMode: string;
  reducedMotion: boolean;
  webgl: boolean;
}): Exclude<ExperienceMode, 'pending'> {
  if (configMode.trim().toLowerCase() === 'classic') return 'classic';
  if (reducedMotion || !webgl) return 'classic';
  return 'immersive';
}

function cleanText(value: unknown, fallback: string, max = 140) {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : fallback;
}

/**
 * Stage copy from the `home_experience_stages` config key: a JSON array of up
 * to five `{ word, title, copy }` objects. Anything missing or malformed falls
 * back to the defaults, stage by stage, so a typo in admin never breaks the page.
 */
export function parseStages(raw: string | null | undefined, toppingsLine?: string): ExperienceStage[] {
  let overrides: unknown[] = [];
  if (raw && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) overrides = parsed;
    } catch {
      overrides = [];
    }
  }

  return DEFAULT_STAGES.map((stage, index) => {
    const entry = overrides[index];
    const override = entry && typeof entry === 'object' ? (entry as Record<string, unknown>) : {};
    const defaultCopy = index === 3 && toppingsLine ? toppingsLine : stage.copy;
    return {
      word: cleanText(override.word, stage.word, 14).toUpperCase(),
      title: cleanText(override.title, stage.title, 60),
      copy: cleanText(override.copy, defaultCopy, 180),
    };
  });
}

/** "Chorizo, onion and capsicum." from the hero pizza's linked toppings. */
export function describeToppings(pizza: Pizza | null | undefined, limit = 4) {
  const names = (pizza?.pizza_toppings || [])
    .map((entry) => entry.toppings?.name?.trim())
    .filter((name): name is string => Boolean(name));
  if (!names.length) return '';
  const shown = names.slice(0, limit).map((name, index) => (index === 0 ? name : name.toLowerCase()));
  if (shown.length === 1) return `${shown[0]}.`;
  return `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}.`;
}

/**
 * Carousel order: the hero pizza, then the featured picks, then the rest of
 * the menu in its admin order. Sold-out pizzas still show (marked) but go last.
 */
export function carouselPizzas(bundle: StorefrontBundle, limit = 24): Pizza[] {
  const ordered: Pizza[] = [];
  const seen = new Set<string>();
  const push = (pizza: Pizza | null | undefined) => {
    if (!pizza || seen.has(pizza.id) || pizza.is_active === false) return;
    seen.add(pizza.id);
    ordered.push(pizza);
  };

  push(getHomeHeroPizza(bundle));
  getHomeFeaturedPizzas(bundle).forEach(push);
  [...bundle.pizzas].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)).forEach(push);

  const available = ordered.filter((pizza) => !pizza.is_sold_out);
  const soldOut = ordered.filter((pizza) => pizza.is_sold_out);
  return [...available, ...soldOut].slice(0, limit);
}

export function experienceModeFromConfig(bundle: StorefrontBundle) {
  return getConfigValue(bundle.config, 'home_experience_mode', 'immersive');
}

export function formatCounter(index: number, total: number) {
  const width = Math.max(2, String(total).length);
  return `${String(index + 1).padStart(width, '0')} / ${String(total).padStart(width, '0')}`;
}

/** True when the browser can create a WebGL context. */
export function supportsWebGL() {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('webgl2') || canvas.getContext('webgl');
    return Boolean(context);
  } catch {
    return false;
  }
}

/**
 * The main "order" button, matching the classic homepage: checkout when the
 * cart has items, the menu otherwise, and live status while ordering is paused.
 */
export function primaryOrderAction(bundle: StorefrontBundle, hasItemsInCart: boolean) {
  const state = getStorefrontState(bundle);
  const menuLabel = getConfigValue(bundle.config, 'home_hero_menu_label', 'Browse the menu');
  const pausedLabel = getConfigValue(bundle.config, 'home_feature_paused_label', 'View live status');
  if (!state.orderingEnabled) return { href: '/status', label: pausedLabel };
  if (!hasItemsInCart) return { href: '/menu', label: menuLabel };
  if (state.mode === 'after_hours') {
    return { href: '/cart', label: getConfigValue(bundle.config, 'home_hero_after_hours_label', 'Schedule order') };
  }
  if (state.mode === 'open') {
    return { href: '/cart', label: getConfigValue(bundle.config, 'home_hero_checkout_label', 'Checkout now') };
  }
  return { href: '/status', label: pausedLabel };
}

export interface HeroPhase {
  stage: number;
  intro: boolean;
  finale: boolean;
}

/** Which overlay the hero shows at a given scroll progress. */
export function heroPhase(progress: number): HeroPhase {
  return { stage: activeStageIndex(progress), intro: progress < 0.05, finale: progress > 0.94 };
}

