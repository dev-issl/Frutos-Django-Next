"use client";

import { useEffect, useRef, useState } from "react";
import { motion, useInView } from "framer-motion";

// Apple/Stripe-inspired silky quintic ease-out curve
export const SILK_EASE = [0.16, 1, 0.3, 1];

// Unified Recharts animation timings — smooth decel without robotic snapping
export const CHART_ANIM = {
  areaDuration: 1250,
  barDuration: 1100,
  lineDuration: 1300,
  pieDuration: 1300,
  sparkDuration: 950,
  easing: "ease-out",
  begin: 80,
};

function easeOutQuint(t) {
  return 1 - Math.pow(1 - t, 5);
}

function formatNumberValue(val, { prefix = "", suffix = "", decimals = 0, locale = "en-IE" }) {
  const num = Number.isFinite(Number(val)) ? Number(val) : 0;
  return `${prefix}${num.toLocaleString(locale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}${suffix}`;
}

/**
 * Silky 60/120fps number counter.
 * Updates DOM textContent directly during requestAnimationFrame (zero React re-renders
 * per frame), uses quintic ease-out, smoothly morphs when filter values change, and
 * commits to React state once settled so re-renders never flicker back to 0.
 */
export function SmoothNumber({
  value = 0,
  prefix = "",
  suffix = "",
  decimals = 0,
  duration = 1150,
  delay = 0,
  locale = "en-IE",
  immediate = false,
  className = "",
}) {
  const target = Number.isFinite(Number(value)) ? Number(value) : 0;
  const elRef = useRef(null);
  const currentValRef = useRef(0);
  const hasAnimatedRef = useRef(false);
  const [settledVal, setSettledVal] = useState(0);

  const inView = useInView(elRef, { once: true, amount: "some" });
  const shouldRun = immediate || inView;

  useEffect(() => {
    const el = elRef.current;
    if (!el || !shouldRun) return;

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const formatOpts = { prefix, suffix, decimals, locale };

    if (prefersReduced || duration <= 0) {
      currentValRef.current = target;
      el.textContent = formatNumberValue(target, formatOpts);
      const raf = requestAnimationFrame(() => setSettledVal(target));
      return () => cancelAnimationFrame(raf);
    }

    const startVal = currentValRef.current;
    // Skip redundant restart if already sitting on the exact same value
    if (hasAnimatedRef.current && Math.abs(target - startVal) < 1e-6) {
      el.textContent = formatNumberValue(target, formatOpts);
      return;
    }

    hasAnimatedRef.current = true;
    // Slightly faster morph when changing filters between two live numbers
    const effDuration = startVal === 0 ? duration : Math.min(duration, 820);
    let rafId = null;
    let startTime = null;
    let delayTimer = null;

    const tick = (ts) => {
      if (startTime === null) startTime = ts;
      const elapsed = ts - startTime;
      const progress = Math.min(elapsed / effDuration, 1);
      const eased = easeOutQuint(progress);
      const next = startVal + (target - startVal) * eased;
      currentValRef.current = next;
      el.textContent = formatNumberValue(next, formatOpts);

      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        currentValRef.current = target;
        el.textContent = formatNumberValue(target, formatOpts);
        setSettledVal(target);
      }
    };

    const start = () => {
      rafId = requestAnimationFrame(tick);
    };

    if (delay > 0 && startVal === 0) {
      delayTimer = setTimeout(start, delay);
    } else {
      start();
    }

    return () => {
      if (delayTimer !== null) clearTimeout(delayTimer);
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [target, prefix, suffix, decimals, duration, delay, locale, shouldRun]);

  return (
    <span ref={elRef} className={`tabular-nums ${className}`}>
      {formatNumberValue(settledVal, { prefix, suffix, decimals, locale })}
    </span>
  );
}

/**
 * Fixed-height viewport trigger for Recharts visualizations.
 * Prevents off-screen charts from finishing their draw-in before the user scrolls
 * to them, while keeping layout height fixed to avoid any shift.
 */
export function SmoothChartViewport({
  className = "",
  children,
  immediate = false,
  delay = 0.05,
}) {
  const ref = useRef(null);
  const inView = useInView(ref, { once: true, amount: "some", margin: "0px 0px -24px 0px" });
  const active = immediate || inView;

  return (
    <div ref={ref} className={`relative w-full min-w-0 ${className}`}>
      {active ? (
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay, ease: SILK_EASE }}
          className="w-full h-full min-w-0"
        >
          {children}
        </motion.div>
      ) : null}
    </div>
  );
}

/**
 * GPU-composited progress bar using scaleX instead of layout-thrashing width.
 */
export function SmoothProgressBar({
  pct = 0,
  color,
  className = "",
  delay = 0,
  duration = 0.95,
  immediate = false,
}) {
  const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
  const style = {
    width: `${clamped}%`,
    transformOrigin: "left center",
    ...(color ? { backgroundColor: color } : {}),
  };

  if (immediate) {
    return (
      <motion.div
        initial={{ scaleX: 0 }}
        animate={{ scaleX: 1 }}
        transition={{ duration, delay, ease: SILK_EASE }}
        className={className}
        style={style}
      />
    );
  }

  return (
    <motion.div
      initial={{ scaleX: 0 }}
      whileInView={{ scaleX: 1 }}
      viewport={{ once: true, amount: "some" }}
      transition={{ duration, delay, ease: SILK_EASE }}
      className={className}
      style={style}
    />
  );
}
