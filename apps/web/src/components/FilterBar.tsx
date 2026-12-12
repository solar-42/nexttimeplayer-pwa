import { SelectField } from "./ui/SelectField";
import { Switch } from "./ui/Switch";

interface Filters {
  year: string;
  city: string;
  performanceType: string;
  hasBilibili: boolean;
}

export function FilterBar({
  years,
  cities,
  types,
  filters,
  onChange,
}: {
  years: string[];
  cities: string[];
  types: string[];
  filters: Filters;
  onChange: (next: Filters) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 rounded-card bg-surface px-3">
      <SelectField label="按年份筛选" value={filters.year} onChange={(year) => onChange({ ...filters, year })}>
        <option value="">全部年份</option>
        {years.map((year) => (
          <option key={year} value={year}>
            {year}
          </option>
        ))}
      </SelectField>
      <span aria-hidden="true" className="h-5 w-px bg-line" />
      <SelectField label="按城市筛选" value={filters.city} onChange={(city) => onChange({ ...filters, city })}>
        <option value="">全部城市</option>
        {cities.map((city) => (
          <option key={city} value={city}>
            {city}
          </option>
        ))}
      </SelectField>
      <span aria-hidden="true" className="h-5 w-px bg-line" />
      <SelectField
        label="按类型筛选"
        value={filters.performanceType}
        onChange={(performanceType) => onChange({ ...filters, performanceType })}
      >
        <option value="">全部类型</option>
        {types.map((type) => (
          <option key={type} value={type}>
            {type}
          </option>
        ))}
      </SelectField>
      <div className="ml-auto flex min-h-11 items-center gap-2 max-lg:w-full max-lg:justify-between max-lg:border-t max-lg:border-line max-lg:pt-1">
        <span className="text-subhead text-ink">仅有 B站 视频</span>
        <Switch
          checked={filters.hasBilibili}
          onChange={(hasBilibili) => onChange({ ...filters, hasBilibili })}
          aria-label="仅有 B站 视频"
        />
      </div>
    </div>
  );
}

export type { Filters };
