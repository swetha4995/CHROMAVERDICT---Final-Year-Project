import { useEffect } from 'react';
import { animate, motion, useMotionValue, useTransform } from 'framer-motion';
import { fmtValue } from '../lib/format';

/** Number that smoothly counts to each new value. */
export default function AnimatedNumber({ value, decimals = 1, className }) {
  const mv = useMotionValue(Number.isFinite(value) ? value : 0);
  const text = useTransform(mv, (v) => fmtValue(v, decimals));

  useEffect(() => {
    if (!Number.isFinite(value)) return undefined;
    const controls = animate(mv, value, { duration: 0.9, ease: [0.16, 1, 0.3, 1] });
    return () => controls.stop();
  }, [value, mv]);

  if (!Number.isFinite(value)) return <span className={className}>—</span>;
  return <motion.span className={className}>{text}</motion.span>;
}
