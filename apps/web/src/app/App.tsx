import { Link, Route, Routes } from "react-router";

const Placeholder = ({ title }: { title: string }) => (
  <main className="mx-auto max-w-3xl p-6">
    <h1 className="text-2xl font-bold">{title}</h1>
    <p className="mt-2 text-ink-2">建设中…</p>
  </main>
);

export function AppRoutes() {
  return (
    <div className="min-h-dvh">
      <header className="border-b border-line bg-surface">
        <nav className="mx-auto flex max-w-3xl items-center gap-4 p-4">
          <Link to="/" className="font-serif-cn text-lg font-bold">
            NextTimePlayer
          </Link>
        </nav>
      </header>
      <Routes>
        <Route path="/" element={<Placeholder title="首页" />} />
        <Route path="/events" element={<Placeholder title="演出时间轴" />} />
        <Route path="/events/:id" element={<Placeholder title="演出详情" />} />
        <Route path="/settings" element={<Placeholder title="设置" />} />
      </Routes>
    </div>
  );
}
