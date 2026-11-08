// 来源：Magic UI（MIT，https://github.com/magicuicomponents/magicui）
// 原路径：registry/magicui/animated-beam.tsx
// 改动：只保留「两点之间画一段光」这一种用法（不再支持 curve 参数的多曲率组合），
// 因为我们的路线脊柱是竖直轨道；光段只画当前正在推进的那一段，其余段保持 2px 实线。
// prefers-reduced-motion 下退化为静态描边，不跑位移动画。

import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useState, type RefObject } from 'react';
import { cn } from '@/lib/utils';

interface AnimatedBeamProps {
  containerRef: RefObject<HTMLElement | null>;
  fromRef: RefObject<HTMLElement | null>;
  toRef: RefObject<HTMLElement | null>;
  className?: string;
  duration?: number;
  delay?: number;
}

export function AnimatedBeam({
  containerRef,
  fromRef,
  toRef,
  className,
  duration = 2.4,
  delay = 0,
}: AnimatedBeamProps) {
  const reduce = useReducedMotion();
  const [path, setPath] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);

  useEffect(() => {
    const update = () => {
      const container = containerRef.current;
      const from = fromRef.current;
      const to = toRef.current;
      if (!container || !from || !to) return;
      const box = container.getBoundingClientRect();
      const a = from.getBoundingClientRect();
      const b = to.getBoundingClientRect();
      setPath({
        x1: a.left + a.width / 2 - box.left,
        y1: a.top + a.height / 2 - box.top,
        x2: b.left + b.width / 2 - box.left,
        y2: b.top + b.height / 2 - box.top,
      });
    };
    update();
    const observer = new ResizeObserver(update);
    if (containerRef.current) observer.observe(containerRef.current);
    window.addEventListener('resize', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [containerRef, fromRef, toRef]);

  if (!path) return null;

  const d = `M ${path.x1} ${path.y1} L ${path.x2} ${path.y2}`;

  if (reduce) {
    return (
      <svg className={cn('pointer-events-none absolute inset-0 size-full', className)} aria-hidden="true">
        <path d={d} stroke="var(--gr-accent)" strokeWidth={2} strokeLinecap="round" opacity={0.55} />
      </svg>
    );
  }

  return (
    <svg className={cn('pointer-events-none absolute inset-0 size-full', className)} aria-hidden="true">
      <path d={d} stroke="var(--gr-accent)" strokeWidth={2} strokeLinecap="round" opacity={0.55} />
      <motion.path
        d={d}
        stroke="var(--gr-accent)"
        strokeWidth={2}
        strokeLinecap="round"
        strokeDasharray="10 46"
        initial={{ strokeDashoffset: 56 }}
        animate={{ strokeDashoffset: 0 }}
        // 只跑一遍：光段扫过当前路段后停在实线上，不做无限循环装饰。
        transition={{ duration, delay, repeat: 0, ease: 'linear' }}
      />
    </svg>
  );
}
