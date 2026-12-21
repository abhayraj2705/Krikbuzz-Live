interface SkeletonProps {
  className?: string;
}

/** A grey placeholder shaped like the content that is loading. */
export function Skeleton({ className = '' }: SkeletonProps) {
  return <div className={`animate-pulse rounded bg-slate-700/60 motion-reduce:animate-none ${className}`} />;
}
