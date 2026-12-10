export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-line bg-surface p-10 text-center">
      <p className="font-medium">{title}</p>
      {hint ? <p className="text-sm text-ink-2">{hint}</p> : null}
    </div>
  );
}
