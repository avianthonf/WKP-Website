'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, Flame, Leaf, Move3d, Sparkles } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getConfigValue, money } from '../../lib/catalog';
import type { Pizza, StorefrontBundle } from '../../lib/types';
import { formatCounter } from './experience-config';
import { recipeForPizza, wrapIndex } from './pizza-recipe';
import { useInView } from './use-in-view';

const CarouselScene = dynamic(() => import('./carousel-scene'), { ssr: false });

export function SignatureCarousel({ bundle, pizzas }: { bundle: StorefrontBundle; pizzas: Pizza[] }) {
  const [index, setIndex] = useState(0);
  const [dragging, setDragging] = useState(false);
  const rotationRef = useRef(0);
  const stageRef = useRef<HTMLDivElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const inView = useInView(sectionRef, '200px');
  // Mount the 3D scene the first time it nears the screen, then keep it and just pause it.
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    if (inView) setMounted(true);
  }, [inView]);
  const drag = useRef<{ x: number; last: number; velocity: number; moved: number } | null>(null);
  const inertia = useRef<number | null>(null);

  const pizza = pizzas[wrapIndex(index, pizzas.length)];
  const recipe = useMemo(() => recipeForPizza(pizza), [pizza]);

  const eyebrow = getConfigValue(bundle.config, 'home_signature_eyebrow', 'Signature picks');
  const dragHint = getConfigValue(bundle.config, 'home_experience_drag_label', 'Drag to spin');
  const exploreLabel = getConfigValue(bundle.config, 'home_experience_explore_label', 'Explore dish');
  const prevLabel = getConfigValue(bundle.config, 'home_experience_prev_label', 'Previous pizza');
  const nextLabel = getConfigValue(bundle.config, 'home_experience_next_label', 'Next pizza');
  const vegLabel = getConfigValue(bundle.config, 'home_experience_veg_label', 'Veg');
  const nonVegLabel = getConfigValue(bundle.config, 'home_experience_non_veg_label', 'Non-veg');
  const spicyLabel = getConfigValue(bundle.config, 'home_experience_spicy_label', 'Spicy');
  const bestsellerLabel = getConfigValue(bundle.config, 'home_signature_tag_bestseller_label', 'Bestseller');
  const soldOutLabel = getConfigValue(bundle.config, 'home_experience_sold_out_label', 'Sold out today');

  const go = useCallback(
    (step: number) => {
      if (!pizzas.length) return;
      setIndex((current) => wrapIndex(current + step, pizzas.length));
      // A half turn as the new pizza arrives, in the direction of travel.
      rotationRef.current += step * Math.PI * 0.6;
    },
    [pizzas.length]
  );

  useEffect(
    () => () => {
      if (inertia.current !== null) cancelAnimationFrame(inertia.current);
    },
    []
  );

  const startInertia = (velocity: number) => {
    if (inertia.current !== null) cancelAnimationFrame(inertia.current);
    let speed = velocity;
    const tick = () => {
      speed *= 0.94;
      rotationRef.current += speed;
      if (Math.abs(speed) > 0.0005) inertia.current = requestAnimationFrame(tick);
      else inertia.current = null;
    };
    inertia.current = requestAnimationFrame(tick);
  };

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    if (inertia.current !== null) cancelAnimationFrame(inertia.current);
    drag.current = { x: event.clientX, last: event.clientX, velocity: 0, moved: 0 };
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    if (!state) return;
    const delta = event.clientX - state.last;
    state.last = event.clientX;
    state.moved += Math.abs(delta);
    const width = stageRef.current?.clientWidth || 600;
    const turn = (delta / width) * Math.PI * 2;
    rotationRef.current += turn;
    state.velocity = state.velocity * 0.6 + turn * 0.4;
  };

  const endDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    drag.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (state) startInertia(state.velocity);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      go(1);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      go(-1);
    }
  };

  if (!pizza) return null;

  const tags = [
    pizza.is_veg ? { key: 'veg', label: vegLabel, icon: <Leaf size={14} aria-hidden="true" /> } : { key: 'nonveg', label: nonVegLabel, icon: null },
    pizza.is_spicy ? { key: 'spicy', label: spicyLabel, icon: <Flame size={14} aria-hidden="true" /> } : null,
    pizza.is_bestseller ? { key: 'best', label: bestsellerLabel, icon: <Sparkles size={14} aria-hidden="true" /> } : null,
  ].filter(Boolean) as Array<{ key: string; label: string; icon: React.ReactNode }>;

  return (
    <section
      ref={sectionRef}
      className="wkp-exp__signature"
      aria-roledescription="carousel"
      aria-label={eyebrow}
      onKeyDown={onKeyDown}
    >
      <div className="wkp-exp__signature-word" aria-hidden="true">
        <span key={pizza.id}>{pizza.name}</span>
      </div>

      <div className="wkp-exp__signature-grid">
        <div className="wkp-exp__signature-info" aria-live="polite">
          <p className="wkp-exp__eyebrow">{eyebrow}</p>
          <p className="wkp-exp__counter">
            <span>{formatCounter(index, pizzas.length)}</span>
          </p>
          <h2 className="wkp-exp__dish" key={`title-${pizza.id}`}>
            {pizza.name}
          </h2>
          <ul className="wkp-exp__tags" aria-label="Details">
            {tags.map((tag) => (
              <li key={tag.key} data-tag={tag.key}>
                {tag.icon}
                {tag.label}
              </li>
            ))}
            {pizza.is_sold_out ? <li data-tag="soldout">{soldOutLabel}</li> : null}
          </ul>
          {pizza.description ? <p className="wkp-exp__dish-copy">{pizza.description}</p> : null}
          <dl className="wkp-exp__prices">
            <div>
              <dt>S</dt>
              <dd>{money(pizza.price_small)}</dd>
            </div>
            <div>
              <dt>M</dt>
              <dd>{money(pizza.price_medium)}</dd>
            </div>
            <div>
              <dt>L</dt>
              <dd>{money(pizza.price_large)}</dd>
            </div>
          </dl>
          <div className="wkp-exp__signature-actions">
            <Link href={`/menu/${pizza.slug}`} className="wkp-exp__button">
              {exploreLabel}
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
            {pizza.image_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img className="wkp-exp__thumb" src={pizza.image_url} alt={pizza.name} loading="lazy" />
            ) : null}
          </div>
        </div>

        <div
          ref={stageRef}
          className="wkp-exp__signature-stage"
          data-dragging={dragging ? 'true' : 'false'}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          {mounted ? <CarouselScene recipe={recipe} rotationRef={rotationRef} active={inView} /> : null}
          <span className="wkp-exp__drag-hint" aria-hidden="true">
            <Move3d size={16} />
            {dragHint}
          </span>
        </div>
      </div>

      <div className="wkp-exp__signature-nav">
        <button type="button" className="wkp-exp__round" onClick={() => go(-1)} aria-label={prevLabel}>
          <ArrowLeft size={18} aria-hidden="true" />
        </button>
        <div className="wkp-exp__dots" role="tablist" aria-label={eyebrow}>
          {pizzas.map((item, dotIndex) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={dotIndex === index}
              aria-label={item.name}
              className="wkp-exp__dot"
              onClick={() => {
                if (dotIndex !== index) {
                  rotationRef.current += Math.sign(dotIndex - index) * Math.PI * 0.6;
                  setIndex(dotIndex);
                }
              }}
            />
          ))}
        </div>
        <button type="button" className="wkp-exp__round" onClick={() => go(1)} aria-label={nextLabel}>
          <ArrowRight size={18} aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}
