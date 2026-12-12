export function BrandHeader() {
  return (
    <header
      className="flex items-center gap-2.5 px-1 pb-1"
      style={{ paddingTop: "calc(env(safe-area-inset-top) + 14px)" }}
    >
      <img src="/icons/nexttime-icon.svg" alt="" className="h-9 w-9 shrink-0 rounded-[11px]" />
      <span className="text-[21px] font-extrabold tracking-[-0.01em] text-ink">NextTimePlayer</span>
    </header>
  );
}
