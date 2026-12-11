import { MusicNoteList } from "./icons";

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
      <MusicNoteList size={64} className="text-ink-3" />
      <p className="text-headline text-ink">{title}</p>
      {hint !== undefined ? <p className="max-w-sm text-subhead text-ink-2">{hint}</p> : null}
    </div>
  );
}
