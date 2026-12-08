'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { ArrowDown, ArrowRight, Clock, MapPin, Phone, Wand2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import './experience.css';
import { useCart } from '../cart-provider';
import { ImmersiveHome } from '../immersive-home';
import {
  getAddressLine,
  getConfigValue,
  getHomeHeroPizza,
  getOpeningWindow,
  getStorefrontState,
  getStorePhone,
} from '../../lib/catalog';
import type { StorefrontBundle } from '../../lib/types';
import {
  carouselPizzas,
  decideExperienceMode,
  describeToppings,
  experienceModeFromConfig,
  heroPhase,
  parseStages,
  primaryOrderAction,
  supportsWebGL,
  type ExperienceMode,
  type HeroPhase,
} from './experience-config';
import { recipeForPizza } from './pizza-recipe';
import { SignatureCarousel } from './signature-carousel';
import { useInView } from './use-in-view';

const HeroScene = dynamic(() => import('./hero-scene'), { ssr: false });

interface HomeProps {
  bundle: StorefrontBundle;
  storeName: string;
  heroTitle: string;
  heroSubtitle: string;
  announcement: string;
}

/**
 * Smooth scrolling (Lenis) driven by GSAP's ticker, with a ScrollTrigger on the
 * hero that writes progress into a ref. Nothing here re-renders per frame.
 */
function useScrollTimeline(
  enabled: boolean,
  heroRef: React.RefObject<HTMLElement | null>,
  progressRef: React.RefObject<number>,
  onStage: (phase: HeroPhase) => void
) {
  const onStageRef = useRef(onStage);
  useEffect(() => {
    onStageRef.current = onStage;
  });

  useEffect(() => {
    if (!enabled || !heroRef.current) return;
    let disposed = false;
    let cleanup = () => {};
    const root = document.documentElement;
    root.classList.add('wkp-exp-root');

    (async () => {
      const [{ gsap }, { ScrollTrigger }, { default: Lenis }] = await Promise.all([
        import('gsap'),
        import('gsap/ScrollTrigger'),
        import('lenis'),
      ]);
      if (disposed || !heroRef.current) return;
      gsap.registerPlugin(ScrollTrigger);

      const lenis = new Lenis({ lerp: 0.11, wheelMultiplier: 0.9, autoRaf: false });
      const raf = (time: number) => lenis.raf(time * 1000);
      lenis.on('scroll', ScrollTrigger.update);
      gsap.ticker.add(raf);
      gsap.ticker.lagSmoothing(0);

      const hero = heroRef.current;
      let lastKey = '';
      const trigger = ScrollTrigger.create({
        trigger: hero,
        start: 'top top',
        end: 'bottom bottom',
        onUpdate: (self) => {
          progressRef.current = self.progress;
          hero.style.setProperty('--p', self.progress.toFixed(4));
          const phase = heroPhase(self.progress);
          const key = `${phase.stage}:${phase.intro}:${phase.finale}`;
          if (key !== lastKey) {
            lastKey = key;
            onStageRef.current(phase);
          }
        },
      });

      cleanup = () => {
        trigger.kill();
        gsap.ticker.remove(raf);
        lenis.destroy();
      };
    })();

    return () => {
      disposed = true;
      cleanup();
      root.classList.remove('wkp-exp-root');
    };
  }, [enabled, heroRef, progressRef]);
}

export function HomeExperience(props: HomeProps) {
  const { bundle, storeName, heroTitle, heroSubtitle } = props;
  const [mode, setMode] = useState<ExperienceMode>('pending');
  const [phase, setPhase] = useState<HeroPhase>({ stage: 0, intro: true, finale: false });
  const { stage, finale, intro } = phase;
  const heroRef = useRef<HTMLElement>(null);
  const progressRef = useRef(0);
  const heroInView = useInView(heroRef, '100px');
  const { totalItems } = useCart();

  const configMode = experienceModeFromConfig(bundle);
  const heroPizza = getHomeHeroPizza(bundle);
  const recipe = useMemo(() => recipeForPizza(heroPizza), [heroPizza]);
  const pizzas = useMemo(() => carouselPizzas(bundle), [bundle]);
  const stages = useMemo(
    () => parseStages(getConfigValue(bundle.config, 'home_experience_stages', ''), describeToppings(heroPizza)),
    [bundle.config, heroPizza]
  );
  const storefrontState = getStorefrontState(bundle);
  const primary = primaryOrderAction(bundle, totalItems > 0);
  const buildLabel = getConfigValue(bundle.config, 'home_hero_build_label', 'Build your pizza');
  const scrollHint = getConfigValue(bundle.config, 'home_experience_scroll_hint', 'Scroll to make a pizza');
  const finaleTitle = getConfigValue(
    bundle.config,
    'home_experience_finale_title',
    heroPizza ? heroPizza.name : 'Fresh out of the oven'
  );
  const finaleCopy = getConfigValue(
    bundle.config,
    'home_experience_finale_copy',
    'Now pick yours. Choose from the menu or build one your way.'
  );
  const storyEyebrow = getConfigValue(bundle.config, 'home_closing_eyebrow', "Tonight's move");
  const storyTitle = getConfigValue(bundle.config, 'home_closing_title', 'Pick a craving and let the site do the rest');
  const storyCopy = getConfigValue(
    bundle.config,
    'home_experience_story_copy',
    'Order on WhatsApp in a few taps. We confirm, we bake, you eat.'
  );

  const facts = [
    { key: 'hours', icon: <Clock size={18} aria-hidden="true" />, text: getOpeningWindow(bundle) },
    { key: 'address', icon: <MapPin size={18} aria-hidden="true" />, text: getAddressLine(bundle) },
    { key: 'phone', icon: <Phone size={18} aria-hidden="true" />, text: getStorePhone(bundle) },
  ].filter((fact) => fact.text && fact.text.trim());

  useEffect(() => {
    const reducedMotion =
      typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    setMode(decideExperienceMode({ configMode, reducedMotion: Boolean(reducedMotion), webgl: supportsWebGL() }));
  }, [configMode]);

  useScrollTimeline(mode === 'immersive', heroRef, progressRef, setPhase);

  if (mode === 'classic') {
    return <ImmersiveHome {...props} />;
  }

  const current = stages[stage];

  return (
    <div className="wkp-exp" data-mode={mode}>
      <section
        ref={heroRef}
        className="wkp-exp__hero"
        data-stage={stage}
        data-finale={finale ? 'true' : 'false'}
        data-intro={intro ? 'true' : 'false'}
        aria-label={heroTitle}
      >
        <div className="wkp-exp__stage">
          <div className="wkp-exp__tiles" aria-hidden="true" />
          <div className="wkp-exp__words" aria-hidden="true">
            {stages.map((item, index) => (
              <span key={item.word + index} data-active={!finale && index === stage ? 'true' : 'false'}>
                {item.word}
              </span>
            ))}
            <span data-active={finale ? 'true' : 'false'} className="wkp-exp__word--finale">
              {finaleTitle}
            </span>
          </div>

          <div className="wkp-exp__scene">
            {mode === 'immersive' ? (
              <HeroScene recipe={recipe} progressRef={progressRef} active={heroInView} />
            ) : null}
          </div>

          <div className="wkp-exp__intro">
            <p className="wkp-exp__eyebrow">{storeName}</p>
            <h1 className="wkp-exp__title">{heroTitle}</h1>
            <p className="wkp-exp__lead">{heroSubtitle}</p>
            <div className="wkp-exp__actions">
              <Link href={primary.href} className="wkp-exp__button">
                {primary.label}
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
              <Link href="/build" className="wkp-exp__button wkp-exp__button--ghost">
                <Wand2 size={16} aria-hidden="true" />
                {buildLabel}
              </Link>
            </div>
          </div>

          <div className="wkp-exp__caption" aria-live="polite">
            <p className="wkp-exp__counter">
              <span>{String(stage + 1).padStart(2, '0')}</span> / {String(stages.length).padStart(2, '0')}
            </p>
            <h2 className="wkp-exp__caption-title" key={`t-${stage}`}>
              {current.title}
            </h2>
            <p className="wkp-exp__caption-copy" key={`c-${stage}`}>
              {current.copy}
            </p>
            <ol className="wkp-exp__steps" aria-hidden="true">
              {stages.map((item, index) => (
                <li key={item.word + index} data-done={index <= stage ? 'true' : 'false'}>
                  {item.word}
                </li>
              ))}
            </ol>
          </div>

          <div className="wkp-exp__finale">
            <p className="wkp-exp__eyebrow">{storefrontState.label}</p>
            <p className="wkp-exp__finale-copy">{finaleCopy}</p>
            <div className="wkp-exp__actions">
              <Link href={primary.href} className="wkp-exp__button">
                {primary.label}
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
              <Link href="/build" className="wkp-exp__button wkp-exp__button--ghost">
                <Wand2 size={16} aria-hidden="true" />
                {buildLabel}
              </Link>
            </div>
          </div>

          <div className="wkp-exp__hint" aria-hidden="true">
            <ArrowDown size={16} />
            {scrollHint}
          </div>
          <div className="wkp-exp__progress" aria-hidden="true">
            <span />
          </div>
        </div>
      </section>

      {pizzas.length ? <SignatureCarousel bundle={bundle} pizzas={pizzas} /> : null}

      <section className="wkp-exp__story">
        <div className="wkp-exp__story-inner">
          <p className="wkp-exp__eyebrow">{storyEyebrow}</p>
          <h2 className="wkp-exp__story-title">{storyTitle}</h2>
          <p className="wkp-exp__lead">{storyCopy}</p>
          <ul className="wkp-exp__facts">
            {facts.map((fact) => (
              <li key={fact.key}>
                {fact.icon}
                <span>{fact.text}</span>
              </li>
            ))}
          </ul>
          <div className="wkp-exp__actions">
            <Link href={primary.href} className="wkp-exp__button">
              {primary.label}
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
            <Link href="/build" className="wkp-exp__button wkp-exp__button--ghost">
              <Wand2 size={16} aria-hidden="true" />
              {buildLabel}
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
