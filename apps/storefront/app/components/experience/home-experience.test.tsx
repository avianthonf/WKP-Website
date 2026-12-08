import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Pizza, StorefrontBundle } from '../../lib/types';
import { CartProvider } from '../cart-provider';

// The 3D scenes need WebGL, which jsdom doesn't have; stub them out.
vi.mock('next/dynamic', () => ({ default: () => () => null }));

const webgl = vi.hoisted(() => ({ value: false }));
vi.mock('./experience-config', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./experience-config')>();
  return { ...actual, supportsWebGL: () => webgl.value };
});

import { HomeExperience } from './home-experience';

function pizza(id: string, name: string): Pizza {
  return {
    id,
    slug: id,
    name,
    description: `${name} description`,
    category_id: 'c1',
    price_small: 250,
    price_medium: 350,
    price_large: 450,
    is_veg: true,
    is_bestseller: false,
    is_spicy: false,
    is_new: false,
    is_active: true,
    is_sold_out: false,
    sort_order: 1,
    pizza_toppings: [],
  };
}

function bundle(config: Record<string, string> = {}): StorefrontBundle {
  return {
    categories: [],
    pizzas: [pizza('p1', 'Chorizo Fiesta'), pizza('p2', 'Paneer Cafreal')],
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

function renderHome(config: Record<string, string> = {}) {
  return render(
    <CartProvider>
      <HomeExperience
        bundle={bundle(config)}
        storeName="We Knead Pizza"
        heroTitle="Pizza, built as you scroll"
        heroSubtitle="Goan flavours"
        announcement=""
      />
    </CartProvider>
  );
}

afterEach(() => {
  webgl.value = false;
});

describe('HomeExperience', () => {
  it('falls back to the classic homepage when WebGL is missing', async () => {
    webgl.value = false;
    const { container } = renderHome();
    await act(async () => {});
    expect(container.querySelector('.immersive-home')).not.toBeNull();
    expect(container.querySelector('.wkp-exp')).toBeNull();
  });

  it('falls back to the classic homepage when admin switches it off', async () => {
    webgl.value = true;
    const { container } = renderHome({ home_experience_mode: 'classic' });
    await act(async () => {});
    expect(container.querySelector('.immersive-home')).not.toBeNull();
  });

  it('shows the 3D homepage with stage copy and a working pizza carousel', async () => {
    webgl.value = true;
    const { container } = renderHome();
    await act(async () => {});

    expect(container.querySelector('.wkp-exp')).not.toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'Pizza, built as you scroll' })).toBeInTheDocument();
    expect(screen.getByText('It starts as dough')).toBeInTheDocument();

    expect(screen.getByRole('heading', { level: 2, name: 'Chorizo Fiesta' })).toBeInTheDocument();
    expect(screen.getByText('01 / 02')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Explore dish/ })).toHaveAttribute('href', '/menu/p1');

    fireEvent.click(screen.getByRole('button', { name: 'Next pizza' }));
    expect(screen.getByRole('heading', { level: 2, name: 'Paneer Cafreal' })).toBeInTheDocument();
    expect(screen.getByText('02 / 02')).toBeInTheDocument();

    fireEvent.keyDown(screen.getByRole('region', { name: 'Signature picks' }), { key: 'ArrowRight' });
    expect(screen.getByText('01 / 02')).toBeInTheDocument();
  });
});
