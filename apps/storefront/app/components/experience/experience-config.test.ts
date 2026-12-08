import { describe, expect, it } from 'vitest';
import type { Pizza, StorefrontBundle } from '../../lib/types';
import {
  DEFAULT_STAGES,
  carouselPizzas,
  decideExperienceMode,
  describeToppings,
  formatCounter,
  heroPhase,
  parseStages,
  primaryOrderAction,
} from './experience-config';

function pizza(id: string, overrides: Partial<Pizza> = {}): Pizza {
  return {
    id,
    slug: id,
    name: id,
    category_id: 'c1',
    price_small: 200,
    price_medium: 300,
    price_large: 400,
    is_veg: true,
    is_bestseller: false,
    is_spicy: false,
    is_new: false,
    is_active: true,
    is_sold_out: false,
    sort_order: 1,
    ...overrides,
  };
}

function bundle(pizzas: Pizza[], config: Record<string, string> = {}): StorefrontBundle {
  return {
    categories: [],
    pizzas,
    toppings: [],
    extras: [],
    addons: [],
    desserts: [],
    notifications: [],
    config: { opening_time: '00:00', closing_time: '23:59', is_open: 'true', ...config },
    isOpen: true,
    maintenanceMode: false,
  };
}

describe('decideExperienceMode', () => {
  it('shows the 3D homepage when the browser can run it', () => {
    expect(decideExperienceMode({ configMode: 'immersive', reducedMotion: false, webgl: true })).toBe('immersive');
  });

  it('falls back to the classic homepage for reduced motion, no WebGL, or the admin switch', () => {
    expect(decideExperienceMode({ configMode: 'immersive', reducedMotion: true, webgl: true })).toBe('classic');
    expect(decideExperienceMode({ configMode: 'immersive', reducedMotion: false, webgl: false })).toBe('classic');
    expect(decideExperienceMode({ configMode: ' Classic ', reducedMotion: false, webgl: true })).toBe('classic');
  });
});

describe('parseStages', () => {
  it('uses the defaults when the config is empty or broken', () => {
    expect(parseStages('')).toEqual(DEFAULT_STAGES);
    expect(parseStages('{not json')).toEqual(DEFAULT_STAGES);
    expect(parseStages('{"word":"x"}')).toEqual(DEFAULT_STAGES);
  });

  it('overrides only the stages and fields that are given', () => {
    const stages = parseStages(JSON.stringify([{ word: 'massa' }, null, { title: 'Queijo', copy: '' }]));
    expect(stages[0]).toEqual({ ...DEFAULT_STAGES[0], word: 'MASSA' });
    expect(stages[1]).toEqual(DEFAULT_STAGES[1]);
    expect(stages[2]).toEqual({ ...DEFAULT_STAGES[2], title: 'Queijo' });
    expect(stages).toHaveLength(5);
  });

  it('names the hero toppings in the toppings stage unless admin wrote its own copy', () => {
    expect(parseStages('', 'Chorizo and onion.')[3].copy).toBe('Chorizo and onion.');
    expect(parseStages(JSON.stringify([{}, {}, {}, { copy: 'Mine' }]), 'Chorizo and onion.')[3].copy).toBe('Mine');
  });
});

describe('describeToppings', () => {
  it('lists linked toppings in a sentence', () => {
    const withToppings = pizza('a', {
      pizza_toppings: ['Chorizo', 'Onion', 'Capsicum'].map((name, index) => ({
        topping_id: String(index),
        toppings: { name } as never,
      })),
    });
    expect(describeToppings(withToppings)).toBe('Chorizo, onion and capsicum.');
    expect(describeToppings(pizza('b'))).toBe('');
  });
});

describe('carouselPizzas', () => {
  it('puts the hero first, then featured, then the rest, with sold-out last', () => {
    const list = carouselPizzas(
      bundle(
        [
          pizza('a', { sort_order: 1 }),
          pizza('b', { sort_order: 2, is_sold_out: true }),
          pizza('c', { sort_order: 3 }),
          pizza('d', { sort_order: 4, is_active: false }),
        ],
        { home_hero_pizza_id: 'c' }
      )
    );
    expect(list.map((item) => item.id)).toEqual(['c', 'a', 'b']);
  });

  it('is empty when the menu is empty', () => {
    expect(carouselPizzas(bundle([]))).toEqual([]);
  });
});

describe('formatCounter', () => {
  it('pads to two digits like 01 / 06', () => {
    expect(formatCounter(0, 6)).toBe('01 / 06');
    expect(formatCounter(10, 120)).toBe('011 / 120');
  });
});

describe('primaryOrderAction', () => {
  it('sends people to the menu, or checkout once the cart has items', () => {
    const open = bundle([pizza('a')]);
    expect(primaryOrderAction(open, false).href).toBe('/menu');
    expect(primaryOrderAction(open, true).href).toBe('/cart');
  });

  it('points at live status while ordering is paused', () => {
    const paused = bundle([pizza('a')], { site_maintenance_mode: 'true' });
    paused.maintenanceMode = true;
    expect(primaryOrderAction(paused, true).href).toBe('/status');
  });
});

describe('heroPhase', () => {
  it('shows the intro at the top and the finale at the end', () => {
    expect(heroPhase(0)).toEqual({ stage: 0, intro: true, finale: false });
    expect(heroPhase(0.5).intro).toBe(false);
    expect(heroPhase(0.99)).toEqual({ stage: 4, intro: false, finale: true });
  });
});
