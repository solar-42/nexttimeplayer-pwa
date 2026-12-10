interface Filters {
  city: string;
  performanceType: string;
  hasBilibili: boolean;
}

export function FilterBar({
  cities,
  types,
  filters,
  onChange,
}: {
  cities: string[];
  types: string[];
  filters: Filters;
  onChange: (next: Filters) => void;
}) {
  const selectClass = "rounded-lg border border-line bg-surface px-2 py-1.5 text-sm";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select
        className={selectClass}
        value={filters.city}
        onChange={(e) => onChange({ ...filters, city: e.target.value })}
        aria-label="按城市筛选"
      >
        <option value="">全部城市</option>
        {cities.map((city) => (
          <option key={city} value={city}>
            {city}
          </option>
        ))}
      </select>
      <select
        className={selectClass}
        value={filters.performanceType}
        onChange={(e) => onChange({ ...filters, performanceType: e.target.value })}
        aria-label="按类型筛选"
      >
        <option value="">全部类型</option>
        {types.map((type) => (
          <option key={type} value={type}>
            {type}
          </option>
        ))}
      </select>
      <label className="flex items-center gap-1.5 text-sm text-ink-2">
        <input
          type="checkbox"
          checked={filters.hasBilibili}
          onChange={(e) => onChange({ ...filters, hasBilibili: e.target.checked })}
        />
        仅有 B站 视频
      </label>
    </div>
  );
}

export type { Filters };
