import type { EventRecord } from "@nexttimeplayer/shared";
import { useMemo, useState } from "react";
import { EmptyState } from "../components/EmptyState";
import { FilterBar, type Filters } from "../components/FilterBar";
import { PageHeader } from "../components/PageHeader";
import { EventListSkeleton } from "../components/Skeleton";
import { YearTimeline } from "../components/YearTimeline";
import { useCatalogStore } from "../lib/catalogStore";
import { performanceTypeLabel, yearOf } from "../lib/format";

type FacetDim = "year" | "city" | "performanceType";

const EMPTY_FILTERS: Filters = { year: "", city: "", performanceType: "", hasBilibili: false };

function facetValue(event: EventRecord, dim: FacetDim): string {
  if (dim === "year") return yearOf(event.data.time.date);
  if (dim === "city") return event.data.location.city ?? "";
  return performanceTypeLabel(event.data.performanceType);
}

function matchesFacets(event: EventRecord, skip: FacetDim | null, filters: Filters): boolean {
  if (skip !== "year" && filters.year && facetValue(event, "year") !== filters.year) return false;
  if (skip !== "city" && filters.city && facetValue(event, "city") !== filters.city) return false;
  if (skip !== "performanceType" && filters.performanceType && facetValue(event, "performanceType") !== filters.performanceType)
    return false;
  return true;
}

function hasBilibiliLink(event: EventRecord): boolean {
  return event.data.links.some((l) => /bilibili\.com|b23\.tv/.test(l.url));
}

export function EventsPage() {
  const events = useCatalogStore((s) => s.events);
  const ready = useCatalogStore((s) => s.ready);
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);

  const options = useMemo(() => {
    const years = new Set<string>();
    const cities = new Set<string>();
    const types = new Set<string>();
    for (const event of events) {
      if (matchesFacets(event, "year", filters)) years.add(facetValue(event, "year"));
      if (matchesFacets(event, "city", filters) && event.data.location.city) cities.add(event.data.location.city);
      if (matchesFacets(event, "performanceType", filters)) types.add(facetValue(event, "performanceType"));
    }
    return {
      years: [...years].sort((a, b) => b.localeCompare(a)),
      cities: [...cities].sort(),
      types: [...types],
    };
  }, [events, filters]);

  const filtered = useMemo(
    () =>
      events.filter(
        (event) => matchesFacets(event, null, filters) && (!filters.hasBilibili || hasBilibiliLink(event)),
      ),
    [events, filters],
  );

  const header = (
    <PageHeader
      title="现场"
      subtitle="祝大家都能见到想见的人"
      actions={
        <FilterBar
          years={options.years}
          cities={options.cities}
          types={options.types}
          filters={filters}
          onChange={setFilters}
        />
      }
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
