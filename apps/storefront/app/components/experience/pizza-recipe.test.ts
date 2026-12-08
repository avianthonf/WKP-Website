import { describe, expect, it } from 'vitest';
import type { Pizza } from '../../lib/types';
import {
  activeStageIndex,
  builderRecipe,
  classifyTopping,
  dropCurve,
  placeToppings,
  recipeForPizza,
  sauceFor,
  stagesAt,
  wrapIndex,
} from './pizza-recipe';

function pizza(overrides: Partial<Pizza> = {}): Pizza {
  return {
    id: 'p1',
    slug: 'p1',
    name: 'House Special',
    description: '',
    category_id: 'c1',
    price_small: 200,
    price_medium: 300,
    price_large: 400,
    is_veg: false,
    is_bestseller: false,
    is_spicy: false,
    is_new: false,
    is_active: true,
    is_sold_out: false,
    sort_order: 1,
    pizza_toppings: [],
    ...overrides,
  };
}

function linked(...names: string[]) {
  return names.map((name, index) => ({
    topping_id: `t${index}`,
    toppings: { id: `t${index}`, name } as NonNullable<NonNullable<Pizza['pizza_toppings']>[number]['toppings']>,
  }));
}

describe('classifyTopping', () => {
  it('maps menu words to a drawable topping', () => {
    expect(classifyTopping('Goan Chorizo')).toBe('sausage');
    expect(classifyTopping('Chicken Tikka')).toBe('chicken');
    expect(classifyTopping('Red Paprika')).toBe('redPepper');
    expect(classifyTopping('Green Capsicum')).toBe('capsicum');
    expect(classifyTopping('Black Olives')).toBe('olive');
    expect(classifyTopping('Fresh Basil')).toBe('leaf');
  });

  it('returns null for things it cannot draw', () => {
    expect(classifyTopping('Extra cheese')).toBeNull();
    expect(classifyTopping('')).toBeNull();
  });
});

describe('sauceFor', () => {
  it('picks the sauce colour from the name', () => {
    expect(sauceFor('Chicken Cafreal')).toBe('cafreal');
    expect(sauceFor('Peri-Peri Paneer')).toBe('periPeri');
    expect(sauceFor('BBQ Chicken')).toBe('bbq');
    expect(sauceFor('Pesto Veg')).toBe('pesto');
    expect(sauceFor('Margherita')).toBe('tomato');
  });
});

describe('recipeForPizza', () => {
  it('prefers toppings linked in the admin over words in the name', () => {
    const recipe = recipeForPizza(
      pizza({ name: 'Mushroom Delight', pizza_toppings: linked('Onion', 'Olives') })
    );
    expect(recipe.toppings).toEqual(['onion', 'olive']);
  });

  it('falls back to words in the name and description', () => {
    const recipe = recipeForPizza(pizza({ name: 'Chorizo & Onion', description: 'with jalapeno' }));
    expect(recipe.toppings).toEqual(['sausage', 'onion', 'jalapeno']);
  });

  it('gives a cheese pizza just a few leaves', () => {
    expect(recipeForPizza(pizza({ name: 'Margherita' })).toppings).toEqual(['leaf']);
  });

  it('uses a veg or non-veg mix when nothing matches', () => {
    expect(recipeForPizza(pizza({ is_veg: true })).toppings).toContain('corn');
    expect(recipeForPizza(pizza({ is_veg: false })).toppings).toContain('chicken');
  });

  it('shows a showcase pizza when there is no pizza', () => {
    expect(recipeForPizza(null).key).toBe('showcase');
  });

  it('caps the toppings at six and drops duplicates', () => {
    const recipe = recipeForPizza(
      pizza({
        pizza_toppings: linked('Onion', 'Red onion', 'Corn', 'Olive', 'Paneer', 'Tomato', 'Garlic', 'Basil'),
      })
    );
    expect(recipe.toppings).toHaveLength(6);
    expect(new Set(recipe.toppings).size).toBe(6);
  });
});

describe('placeToppings', () => {
  const recipe = { key: 'abc', sauce: 'tomato' as const, toppings: ['pepperoni', 'olive'] as const };

  it('is the same every time for the same pizza', () => {
    expect(placeToppings({ ...recipe, toppings: [...recipe.toppings] })).toEqual(
      placeToppings({ ...recipe, toppings: [...recipe.toppings] })
    );
  });

  it('keeps every piece on the pizza and spaced apart', () => {
    const pieces = placeToppings({ ...recipe, toppings: [...recipe.toppings] }, 0.8);
    expect(pieces.length).toBeGreaterThan(10);
    pieces.forEach((piece) => {
      expect(Math.hypot(piece.x, piece.z)).toBeLessThanOrEqual(0.8 + 1e-9);
      expect(piece.delay).toBeGreaterThanOrEqual(0);
      expect(piece.delay).toBeLessThanOrEqual(0.92);
    });
    const pepperoni = pieces.filter((piece) => piece.kind === 'pepperoni');
    for (let a = 0; a < pepperoni.length; a += 1) {
      for (let b = a + 1; b < pepperoni.length; b += 1) {
        expect(Math.hypot(pepperoni[a].x - pepperoni[b].x, pepperoni[a].z - pepperoni[b].z)).toBeGreaterThanOrEqual(0.11);
      }
    }
  });
});

describe('scroll stages', () => {
  it('starts as dough and ends fully baked', () => {
    expect(stagesAt(0)).toEqual({ knead: 0, sauce: 0, cheese: 0, toppings: 0, bake: 0 });
    expect(stagesAt(1)).toEqual({ knead: 1, sauce: 1, cheese: 1, toppings: 1, bake: 1 });
  });

  it('never goes backwards as you scroll down', () => {
    let previous = stagesAt(0);
    for (let step = 1; step <= 100; step += 1) {
      const next = stagesAt(step / 100);
      (Object.keys(next) as Array<keyof typeof next>).forEach((key) => {
        expect(next[key]).toBeGreaterThanOrEqual(previous[key]);
      });
      previous = next;
    }
  });

  it('maps progress to the right caption', () => {
    expect(activeStageIndex(0)).toBe(0);
    expect(activeStageIndex(0.35)).toBe(1);
    expect(activeStageIndex(0.5)).toBe(2);
    expect(activeStageIndex(0.7)).toBe(3);
    expect(activeStageIndex(1)).toBe(4);
  });

  it('lands a dropped topping exactly in place', () => {
    expect(dropCurve(0)).toBe(0);
    expect(dropCurve(1)).toBeCloseTo(1);
    expect(dropCurve(2)).toBeCloseTo(1);
  });

  it('wraps carousel indexes both ways', () => {
    expect(wrapIndex(-1, 5)).toBe(4);
    expect(wrapIndex(5, 5)).toBe(0);
    expect(wrapIndex(3, 0)).toBe(0);
  });
});

describe('builderRecipe', () => {
  const base = { key: 'b', sauce: 'tomato' as const, toppings: ['onion' as const] };

  it('adds the extras we can draw and ignores the rest', () => {
    expect(builderRecipe(base, ['Extra Cheese', 'Jalapenos', 'Onion']).toppings).toEqual(['onion', 'jalapeno']);
  });

  it('keeps existing toppings where they were when one is added', () => {
    const before = placeToppings({ ...base, toppings: ['onion'] }).filter((piece) => piece.kind === 'onion');
    const after = placeToppings(builderRecipe(base, ['Olives'])).filter((piece) => piece.kind === 'onion');
    expect(after[0]).toMatchObject({ x: before[0].x, z: before[0].z });
  });
});
