import { useState } from "react";
import { useApi } from "../api/context";
import { formatConfidence, formatDateTime } from "../lib/format";
import { navigateHome } from "../lib/router";
import { useFetch } from "../lib/useFetch";
import { AgentContextView } from "./AgentContextView";
import { EventsView } from "./EventsView";
import { GraphView } from "./GraphView";
import { TimelineView } from "./TimelineView";
import { ErrorState, LoadingState } from "./ui";

const TABS = ["Graph", "Timeline", "Raw Events", "AI Context"] as const;
type TabId = (typeof TABS)[number];

export function IncidentDetail({ incidentId }: { incidentId: string }) {
  const client = useApi();
  const {
    data: incident,
    error,
    loading,
    reload,
  } = useFetch(() => client.getIncident(incidentId), [client, incidentId]);
  const [activeTab, setActiveTab] = useState<TabId>("Graph");

  if (loading) return <LoadingState label="Loading incident…" />;
  if (error) return <ErrorState message="Failed to load incident." onRetry={reload} />;
  if (!incident) return <ErrorState message="Incident not found." onRetry={reload} />;

  const category = incident.analysis.classification.category;

  return (
    <article className="incident-detail">
      <header className="detail-header">
        <button type="button" className="back" onClick={navigateHome}>
          ← Back to incidents
        </button>
        <h1>{incident.title}</h1>
        <p className="detail-meta">
          <span className="badge category">{category}</span>
          <span className={`badge status-${incident.status}`}>{incident.status}</span>
          <span>{incident.occurrences} occurrences</span>
          <span>First seen {formatDateTime(incident.firstSeen)}</span>
          <span>Last seen {formatDateTime(incident.lastSeen)}</span>
          <span>
            Root cause confidence {formatConfidence(incident.analysis.rootCause.confidence)}
          </span>
        </p>
      </header>
      <div role="tablist" aria-label="Incident views" className="tabs">
        {TABS.map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={activeTab === tab}
            className={`tab ${activeTab === tab ? "active" : ""}`}
            onClick={() => setActiveTab(tab)}
          >
            {tab}
          </button>
        ))}
      </div>
      <div className="tab-panel">
        {activeTab === "Graph" ? <GraphView incidentId={incidentId} /> : null}
        {activeTab === "Timeline" ? <TimelineView incidentId={incidentId} /> : null}
        {activeTab === "Raw Events" ? <EventsView incidentId={incidentId} /> : null}
        {activeTab === "AI Context" ? <AgentContextView incidentId={incidentId} /> : null}
      </div>
    </article>
  );
}
