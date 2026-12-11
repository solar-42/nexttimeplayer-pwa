import { Component, type ReactNode } from "react";

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: unknown, info: unknown): void {
    console.error("页面渲染出错", error, info);
  }

  render(): ReactNode {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="flex flex-col items-center gap-3 rounded-xl border border-line bg-surface p-10 text-center">
        <p className="font-medium">页面出错了</p>
        <p className="text-sm text-ink-2">资料库数据仍保存在本机，重新加载后可继续浏览。</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-on-accent"
        >
          重新加载
        </button>
      </div>
    );
  }
}
