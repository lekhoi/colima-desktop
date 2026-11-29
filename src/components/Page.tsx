import { ReactNode } from "react";
import { AppError } from "../api";
import { ErrorState } from "./ErrorState";

interface PageProps {
  title: string;
  subtitle?: ReactNode;
  loading: boolean;
  error?: AppError;
  /** True once data has arrived; children are only rendered then. */
  ready: boolean;
  onRefresh?: () => void;
  /** More buttons next to Refresh (e.g. "Prune…"). */
  extraActions?: ReactNode;
  children?: ReactNode;
}

/**
 * The common frame for every section: title, refresh button, and the
 * loading / error / content states, so each view only describes its content.
 */
export function Page({ title, subtitle, loading, error, ready, onRefresh, extraActions, children }: PageProps) {
  return (
    <>
      <header className="content-header">
        <div>
          <h1>{title}</h1>
          {subtitle && <div className="muted small">{subtitle}</div>}
        </div>
        <div className="header-actions">
          {ready && !error && extraActions}
          {onRefresh && (
            <button className="button" onClick={onRefresh}>
              Refresh
            </button>
          )}
        </div>
      </header>
      {error && <ErrorState error={error} />}
      {loading && !ready && !error && <p className="muted">Loading…</p>}
      {ready && !error && children}
    </>
  );
}
