export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden="true" className={`animate-pulse rounded-lg bg-fill ${className}`} />;
}

export function EventListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div role="status" className="space-y-2">
      <span className="sr-only">正在加载资料库…</span>
      <div className="overflow-hidden rounded-card bg-surface [&>*+*]:hairline-t">
        {Array.from({ length: rows }, (_, index) => (
          <div key={index} className="flex items-center gap-3 px-4 py-3">
            <Skeleton className="h-10 w-10 shrink-0" />
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-3 w-1/3" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
