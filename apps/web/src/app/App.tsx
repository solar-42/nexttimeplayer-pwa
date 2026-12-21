import { useEffect } from "react";
import { BrowserRouter, Route, Routes } from "react-router";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { AppChrome } from "./AppChrome";
import { useCatalogStore } from "../lib/catalogStore";
import { restoreQueueFromSession } from "../lib/playerStore";
import { applyAccent, applyTheme, loadAccentPreference, loadThemePreference } from "../lib/theme";
import { ContributionsPage } from "../routes/ContributionsPage";
import { EventDetailPage } from "../routes/EventDetailPage";
import { EventsPage } from "../routes/EventsPage";
import { HelpPage } from "../routes/HelpPage";
import { HomePage } from "../routes/HomePage";
import { PlayerPage } from "../routes/PlayerPage";
import { SettingsPage } from "../routes/SettingsPage";

export function AppRoutes() {
  const load = useCatalogStore((s) => s.load);
  useEffect(() => {
    void load();
    restoreQueueFromSession();
  }, [load]);
  useEffect(() => {
    let cancelled = false;
    void loadThemePreference()
      .then((pref) => {
        if (!cancelled) applyTheme(pref);
      })
      .catch(() => undefined);
    void loadAccentPreference()
      .then((accent) => {
        if (!cancelled) applyAccent(accent);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  return (
    <AppChrome>
      <ErrorBoundary>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/events" element={<EventsPage />} />
          <Route path="/events/:id" element={<EventDetailPage />} />
          <Route path="/player" element={<PlayerPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/help" element={<HelpPage />} />
          <Route path="/me/contributions" element={<ContributionsPage />} />
        </Routes>
      </ErrorBoundary>
    </AppChrome>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
