// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import React, { useEffect, useRef } from 'react';
import { SPRING_PRESETS } from '@lexsank/core-kinematics';
import { useSpringDriver } from '../../runtime/use-spring-value.js';
import { cn } from '../../utils/cn.js';

export interface FloatingNavbarProps extends React.HTMLAttributes<HTMLElement> {
  readonly children: React.ReactNode;
}

export function FloatingNavbar({
  className,
  children,
  ...props
}: FloatingNavbarProps): React.ReactElement {
  const navRef = useRef<HTMLElement | null>(null);
  const lastScrollY = useRef(0);
  const lastTimeMs = useRef(0);

  const { setTarget } = useSpringDriver(0, SPRING_PRESETS.fluid, (retractProgress) => {
    const el = navRef.current;
    if (!el) return;
    el.style.transform = `translate3d(-50%, ${-retractProgress * 130}%, 0)`;
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    lastScrollY.current = window.scrollY;
    lastTimeMs.current = performance.now();

    const handleScroll = (): void => {
      const now = performance.now();
      const y = window.scrollY;
      const dtSec = Math.max(0.001, (now - lastTimeMs.current) / 1000);
      const velocityY = (y - lastScrollY.current) / dtSec;

      if (y < 24) {
        setTarget(0, SPRING_PRESETS.fluid);
      } else if (velocityY > 120) {
        setTarget(1, SPRING_PRESETS.snappy);
      } else if (velocityY < -60) {
        setTarget(0, SPRING_PRESETS.fluid);
      }

      lastScrollY.current = y;
      lastTimeMs.current = now;
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [setTarget]);

  return (
    <header
      ref={navRef}
      style={{
        top: 'calc(0.75rem + env(safe-area-inset-top, 0px))',
        transform: 'translate3d(-50%, 0, 0)',
      }}
      className={cn(
        'fixed left-1/2 z-40 flex h-[52px] w-[min(720px,calc(100vw-2rem))] items-center justify-between rounded-full px-4 will-change-transform sdk-surface-floating sdk-material-grain',
        className
      )}
      {...props}
    >
      {children}
    </header>
  );
}
