import { useEffect } from "react";
import { BrowserRouter, Route, Routes } from "react-router";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { Shell } from "../components/Shell";
import { useCatalogStore } from "../lib/catalogStore";
import { EventDetailPage } from "../routes/EventDetailPage";
import { EventsPage } from "../routes/EventsPage";
import { HomePage } from "../routes/HomePage";
import { SettingsPage } from "../routes/SettingsPage";

export function AppRoutes() {
  const load = useCatalogStore((s) => s.load);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <Shell>
      <ErrorBoundary>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/events" element={<EventsPage />} />
          <Route path="/events/:id" element={<EventDetailPage />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Routes>
      </ErrorBoundary>
    </Shell>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
