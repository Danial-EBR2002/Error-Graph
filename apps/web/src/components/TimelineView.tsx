import { useApi } from "../api/context";
import { formatDateTime } from "../lib/format";
import { useFetch } from "../lib/useFetch";
import { EmptyState, ErrorState, LoadingState } from "./ui";

const ROLE_LABELS: Record<string, string> = {
  root_cause: "Root cause",
  propagation: "Propagation",
  symptom: "Symptom",
  none: "None",
};

function roleLabel(role: string): string {
  return ROLE_LABELS[role] ?? role;
}

export function TimelineView({ incidentId }: { incidentId: string }) {
  const client = useApi();
  const { data, error, loading, reload } = useFetch(
    () => client.getTimeline(incidentId),
    [client, incidentId],
  );

  if (loading) return <LoadingState label="Loading timeline…" />;
  if (error) return <ErrorState message="Failed to load timeline." onRetry={reload} />;
  if (!data || data.length === 0) return <EmptyState>No events in this incident.</EmptyState>;

  return (
    <ol className="timeline">
      {data.map((entry) => (
        <li key={entry.eventId} className="timeline-entry">
          <div className="timeline-head">
            <span className={`badge role-${entry.failureRole}`}>
              {roleLabel(entry.failureRole)}
            </span>
            <span className={`badge status-${entry.status}`}>{entry.status}</span>
            <span className="timeline-type">{entry.eventType}</span>
            <span className="timeline-service">{entry.service}</span>
            <time className="timeline-time" dateTime={entry.timestamp}>
              {formatDateTime(entry.timestamp)}
            </time>
          </div>
        </li>
      ))}
    </ol>
  );
}
