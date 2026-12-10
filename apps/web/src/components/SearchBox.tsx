export function SearchBox({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <input
      type="search"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder="搜索演出、城市、场馆、歌名…"
      className="w-full rounded-xl border border-line bg-surface px-4 py-3 text-base outline-none placeholder:text-ink-2 focus:border-accent"
      aria-label="搜索演出"
    />
  );
}
