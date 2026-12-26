interface SkeletonProps {
  className?: string;
  /** On the green scoreboard, or on the page. */
  tone?: 'board' | 'page';
}

/** A placeholder shaped like the content that is loading. */
export function Skeleton({ className = '', tone = 'page' }: SkeletonProps) {
  const colour = tone === 'board' ? 'bg-board-deep' : 'bg-rule/70';
  return <div className={`animate-pulse rounded-sm motion-reduce:animate-none ${colour} ${className}`} />;
}
