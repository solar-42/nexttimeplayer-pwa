import { useMemo, useState } from "react";
import { EmptyState } from "../components/EmptyState";
import { FilterBar, type Filters } from "../components/FilterBar";
import { PageHeader } from "../components/PageHeader";
import { EventListSkeleton } from "../components/Skeleton";
import { YearTimeline } from "../components/YearTimeline";
import { useCatalogStore } from "../lib/catalogStore";
import { performanceTypeLabel } from "../lib/format";

export function EventsPage() {
  const events = useCatalogStore((s) => s.events);
  const ready = useCatalogStore((s) => s.ready);
  const [filters, setFilters] = useState<Filters>({ city: "", performanceType: "", hasBilibili: false });

  const cities = useMemo(
    () => [...new Set(events.map((e) => e.data.location.city).filter((c): c is string => Boolean(c)))].sort(),
    [events],
  );
  const types = useMemo(
    () => [...new Set(events.map((e) => performanceTypeLabel(e.data.performanceType)))],
    [events],
  );

  const filtered = useMemo(
    () =>
      events.filter((e) => {
        if (filters.city && e.data.location.city !== filters.city) return false;
        if (filters.performanceType && performanceTypeLabel(e.data.performanceType) !== filters.performanceType)
          return false;
        if (filters.hasBilibili && !e.data.links.some((l) => /bilibili\.com|b23\.tv/.test(l.url))) return false;
        return true;
      }),
    [events, filters],
  );

  const header = (
    <PageHeader
      title="时间轴"
      actions={<FilterBar cities={cities} types={types} filters={filters} onChange={setFilters} />}
    />
  );

  if (!ready) {
    return (
      <div className="space-y-4">
        {header}
        <EventListSkeleton />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {header}
      {filtered.length === 0 ? (
        <EmptyState title="没有符合条件的演出" hint="调整筛选条件试试" />
      ) : (
        <YearTimeline events={filtered} />
      )}
    </div>
  );
}
