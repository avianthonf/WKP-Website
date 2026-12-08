'use client';

import dynamic from 'next/dynamic';
import { useEffect, useMemo, useState } from 'react';
import type { Extra, Pizza, Size } from '../../lib/types';
import { supportsWebGL } from './experience-config';
import { builderRecipe, recipeForPizza } from './pizza-recipe';
import './experience.css';

const BuilderScene = dynamic(() => import('./builder-scene'), { ssr: false });

const SIZE_SCALE: Record<Size, number> = { small: 0.8, medium: 0.95, large: 1.1 };

/**
 * The 3D pizza beside the builder form. Shows the pizza photo instead (or
 * nothing, as before) when the browser can't or shouldn't run 3D.
 */
export function BuilderPreview({
  pizza,
  extras,
  size,
  label,
}: {
  pizza: Pizza;
  extras: Extra[];
  size: Size;
  label: string;
}) {
  const [can3d, setCan3d] = useState(false);
  const extraNames = extras.map((extra) => extra.name).join('|');
  const recipe = useMemo(
    () => builderRecipe(recipeForPizza(pizza), extraNames ? extraNames.split('|') : []),
    [pizza, extraNames]
  );

  useEffect(() => {
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    setCan3d(!reducedMotion && supportsWebGL());
  }, []);

  if (!can3d) {
    return pizza.image_url ? (
      <div className="wkp-builder wkp-builder--photo">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={pizza.image_url} alt={pizza.name} />
      </div>
    ) : null;
  }

  return (
    <div className="wkp-builder" role="img" aria-label={label}>
      <BuilderScene recipe={recipe} size={SIZE_SCALE[size]} />
    </div>
  );
}
