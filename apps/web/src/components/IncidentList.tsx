import { useState } from "react";
import { useApi } from "../api/context";
import { formatConfidence, formatRelative } from "../lib/format";
import { useFetch } from "../lib/useFetch";
import { EmptyState, ErrorState, LoadingState } from "./ui";

export function IncidentList({ onSelect }: { onSelect: (id: string) => void }) {
  const client = useApi();
  const { data, error, loading, reload } = useFetch(() => client.listIncidents(), [client]);
  const [demoState, setDemoState] = useState<"idle" | "running" | "accepted" | "failed">("idle");

  const triggerDemo = async () => {
    setDemoState("running");
    try {
      await client.triggerDemo();
      setDemoState("accepted");
      window.setTimeout(reload, 250);
    } catch {
      setDemoState("failed");
    }
  };

  if (loading) return <LoadingState label="Loading incidents…" />;
  if (error) return <ErrorState message="Failed to load incidents." onRetry={reload} />;

  return (
    <section>
      <div className="demo-toolbar">
        <div>
          <strong>Development failure demo</strong>
          <p>
            Execute a real PostgreSQL unique constraint failure and reconstruct its causal graph.
          </p>
        </div>
        <button type="button" disabled={demoState === "running"} onClick={() => void triggerDemo()}>
          {demoState === "running" ? "Triggering…" : "Trigger database failure"}
        </button>
      </div>
      {demoState === "accepted" ? (
        <p role="status">Failure accepted. Refreshing incidents…</p>
      ) : null}
      {demoState === "failed" ? (
        <p role="alert">Demo is unavailable. Ensure development demo mode is enabled.</p>
      ) : null}
      {!data || data.length === 0 ? (
        <EmptyState>No incidents yet.</EmptyState>
      ) : (
        <ul className="incident-list" aria-label="Incidents">
          {data.map((incident) => (
            <li key={incident.id}>
              <button type="button" className="incident-card" onClick={() => onSelect(incident.id)}>
                <span className="incident-title">{incident.title}</span>
                <span className="incident-meta">
                  <span className="badge category">{incident.category}</span>
                  <span className={`badge status-${incident.status}`}>{incident.status}</span>
                </span>
                <span className="incident-meta">
                  {incident.occurrences} occurrences · {formatRelative(incident.lastSeen)}
                </span>
                <span className="incident-meta">
                  Root cause confidence {formatConfidence(incident.rootCauseConfidence)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
