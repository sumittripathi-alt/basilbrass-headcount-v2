"use client";

import { useEffect, useState } from "react";

/** Counts a number up from 0 on first view. Falls back to the plain value for non-numbers or reduced motion. */
export default function CountUp({ value, ms = 900 }: { value: string; ms?: number }) {
  const target = /^\d+$/.test(value) ? Number(value) : null;
  const [shown, setShown] = useState(target === null ? value : "0");
  useEffect(() => {
    if (target === null) return setShown(value);
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches || target === 0) return setShown(String(target));
    let raf = 0;
    const t0 = performance.now();
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / ms);
      setShown(String(Math.round(target * (1 - Math.pow(1 - p, 3)))));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, value, ms]);
  return <>{shown}</>;
}
