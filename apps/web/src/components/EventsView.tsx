import type { ErrorGraphEvent } from "@error-graph/shared";
import { useApi } from "../api/context";
import { formatDateTime } from "../lib/format";
import { useFetch } from "../lib/useFetch";
import { EmptyState, ErrorState, LoadingState } from "./ui";

function EventCard({ event }: { event: ErrorGraphEvent }) {
  return (
    <article className="event-card">
      <div className="event-head">
        <code className="event-id">{event.eventId}</code>
        <span className={`badge severity-${event.severity}`}>{event.severity}</span>
        <span className="event-type">{event.eventType}</span>
        <time className="event-time" dateTime={event.timestamp}>
          {formatDateTime(event.timestamp)}
        </time>
      </div>
      <div className="event-body">
        <div className="event-service">
          {event.service.name}
          {event.service.version ? `@${event.service.version}` : ""}
        </div>
        {event.error?.type ? <div className="event-error-type">{event.error.type}</div> : null}
        {event.error?.message ? (
          <div className="event-error-message">{event.error.message}</div>
        ) : null}
        {event.error?.code ? (
          <div className="event-error-code">code: {event.error.code}</div>
        ) : null}
        {event.source?.file ? (
          <div className="event-source">
            {event.source.file}
            {event.source.line ? `:${event.source.line}` : ""}
          </div>
        ) : null}
      </div>
    </article>
  );
}

export function EventsView({ incidentId }: { incidentId: string }) {
  const client = useApi();
  const { data, error, loading, reload } = useFetch(
    () => client.getEvents(incidentId),
    [client, incidentId],
  );

  if (loading) return <LoadingState label="Loading events…" />;
  if (error) return <ErrorState message="Failed to load events." onRetry={reload} />;
  if (!data || data.length === 0) return <EmptyState>No raw events in this incident.</EmptyState>;

  return (
    <div className="events">
      {data.map((event) => (
        <EventCard key={event.eventId} event={event} />
      ))}
    </div>
  );
}
