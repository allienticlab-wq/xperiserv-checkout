import type React from 'react';
import { flushSync } from 'react-dom';

type ViewTransitionLike = {
  finished: Promise<void>;
  ready: Promise<void>;
  updateCallbackDone: Promise<void>;
};

type DocumentWithViewTransition = Document & {
  startViewTransition?: (updateCallback: () => void) => ViewTransitionLike;
};

const ACTIVE_CLASS = 'theme-view-transition';
let activeTransitionCount = 0;

/**
 * Smoothly animates light/dark theme changes using the native CSS View Transitions API.
 * Expands a GPU-composited radial clip-path from the clicked toggle button across all
 * visible panels, with a clean instant fallback when unsupported or reduced-motion is set.
 */
export function runThemeViewTransition(
  event: React.MouseEvent<HTMLElement> | undefined,
  applyThemeUpdate: () => void
): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    applyThemeUpdate();
    return;
  }

  const doc = document as DocumentWithViewTransition;
  const prefersReducedMotion =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (typeof doc.startViewTransition !== 'function' || prefersReducedMotion) {
    applyThemeUpdate();
    return;
  }

  let originX = window.innerWidth / 2;
  let originY = window.innerHeight / 2;

  const target = event?.currentTarget;
  if (target && typeof target.getBoundingClientRect === 'function') {
    const rect = target.getBoundingClientRect();
    originX = rect.left + rect.width / 2;
    originY = rect.top + rect.height / 2;
  } else if (event && typeof event.clientX === 'number' && typeof event.clientY === 'number') {
    originX = event.clientX;
    originY = event.clientY;
  }

  const maxRadius = Math.hypot(
    Math.max(originX, window.innerWidth - originX),
    Math.max(originY, window.innerHeight - originY)
  );

  const root = document.documentElement;
  root.style.setProperty('--theme-vt-x', `${Math.round(originX)}px`);
  root.style.setProperty('--theme-vt-y', `${Math.round(originY)}px`);
  root.style.setProperty('--theme-vt-r', `${Math.ceil(maxRadius)}px`);

  activeTransitionCount += 1;
  root.classList.add(ACTIVE_CLASS);

  const cleanup = () => {
    activeTransitionCount = Math.max(0, activeTransitionCount - 1);
    if (activeTransitionCount === 0) {
      root.classList.remove(ACTIVE_CLASS);
    }
  };

  try {
    const transition = doc.startViewTransition(() => {
      flushSync(() => {
        applyThemeUpdate();
      });
    });

    transition.finished.then(cleanup, cleanup);
  } catch {
    cleanup();
    applyThemeUpdate();
  }
}
