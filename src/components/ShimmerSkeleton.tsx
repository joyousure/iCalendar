import React from 'react';

interface ShimmerSkeletonProps {
  variant?: 'card-grid' | 'list' | 'article';
  count?: number;
  className?: string;
}

const cardClass =
  'relative overflow-hidden rounded-[20px] bg-white/70 dark:bg-[#1C1C1E]/70 [.amoled-mode_&]:bg-[#141416]/80 backdrop-blur-xl border border-black/[0.05] dark:border-white/[0.09] ios-shimmer-card';

export const ShimmerSkeleton: React.FC<ShimmerSkeletonProps> = ({
  variant = 'card-grid',
  count = 4,
  className = '',
}) => {
  if (variant === 'article') {
    return (
      <div className={`space-y-3 ${className}`} aria-hidden="true">
        <div className="h-6 w-2/3 rounded-full bg-black/[0.05] dark:bg-white/[0.08] ios-shimmer-bar" />
        <div className="h-4 w-1/3 rounded-full bg-black/[0.04] dark:bg-white/[0.06] ios-shimmer-bar" />
        <div className={`${cardClass} p-4 space-y-2.5`}>
          <div className="h-3.5 w-full rounded-full bg-black/[0.05] dark:bg-white/[0.07] ios-shimmer-bar" />
          <div className="h-3.5 w-11/12 rounded-full bg-black/[0.05] dark:bg-white/[0.07] ios-shimmer-bar" />
          <div className="h-3.5 w-4/5 rounded-full bg-black/[0.05] dark:bg-white/[0.07] ios-shimmer-bar" />
          <div className="h-3.5 w-3/4 rounded-full bg-black/[0.04] dark:bg-white/[0.06] ios-shimmer-bar" />
        </div>
      </div>
    );
  }

  if (variant === 'list') {
    return (
      <div className={`space-y-2.5 ${className}`} aria-hidden="true">
        {Array.from({ length: count }).map((_, idx) => (
          <div
            key={idx}
            className={`${cardClass} h-[68px] p-3.5 flex items-center justify-between gap-3`}
          >
            <div className="flex-1 space-y-2">
              <div className="h-3.5 w-2/5 rounded-full bg-black/[0.05] dark:bg-white/[0.08] ios-shimmer-bar" />
              <div className="h-2.5 w-3/5 rounded-full bg-black/[0.04] dark:bg-white/[0.06] ios-shimmer-bar" />
            </div>
            <div className="h-6 w-14 rounded-full bg-black/[0.045] dark:bg-white/[0.07] shrink-0 ios-shimmer-bar" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div
      className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 ${className}`}
      aria-hidden="true"
    >
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className={`${cardClass} h-[118px] p-4 flex flex-col justify-between`}
        >
          <div className="flex items-center justify-between">
            <div className="h-3 w-20 rounded-full bg-black/[0.045] dark:bg-white/[0.07] ios-shimmer-bar" />
            <div className="h-5 w-12 rounded-full bg-black/[0.045] dark:bg-white/[0.07] ios-shimmer-bar" />
          </div>
          <div className="h-6 w-28 rounded-full bg-black/[0.06] dark:bg-white/[0.09] ios-shimmer-bar" />
          <div className="h-2.5 w-36 rounded-full bg-black/[0.045] dark:bg-white/[0.06] ios-shimmer-bar" />
        </div>
      ))}
    </div>
  );
};
