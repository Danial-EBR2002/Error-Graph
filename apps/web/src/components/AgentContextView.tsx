import { useState } from "react";
import { useApi } from "../api/context";
import { formatBytes, formatConfidence } from "../lib/format";
import { useFetch } from "../lib/useFetch";
import { EmptyState, ErrorState, LoadingState } from "./ui";

function measureBytes(context: unknown): number {
  return new TextEncoder().encode(JSON.stringify(context)).byteLength;
}

export function AgentContextView({ incidentId }: { incidentId: string }) {
  const client = useApi();
  const { data, error, loading, reload } = useFetch(
    () => client.getAgentContext(incidentId),
    [client, incidentId],
  );
  const [copied, setCopied] = useState(false);

  if (loading) return <LoadingState label="Loading AI context…" />;
  if (error) return <ErrorState message="Failed to load AI context." onRetry={reload} />;
  if (!data) return <EmptyState>No AI context available.</EmptyState>;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(data, null, 2));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const root = data.rootCause;

  return (
    <section className="agent-context">
      <div className="context-head">
        <h2>{data.summary}</h2>
        <span className="badge category">{data.category}</span>
        <span className="badge confidence">{formatConfidence(root.confidence)}</span>
        <span className="context-size">Serialized: {formatBytes(measureBytes(data))}</span>
        <button type="button" onClick={() => void copy()}>
          {copied ? "Copied" : "Copy JSON"}
        </button>
      </div>
      <dl className="context-grid">
        <dt>Root cause</dt>
        <dd>
          {root.service} · {root.layer}
        </dd>
        {root.file ? (
          <>
            <dt>File</dt>
            <dd>
              {root.file}
              {root.line ? `:${root.line}` : ""}
              {root.function ? ` · ${root.function}` : ""}
            </dd>
          </>
        ) : null}
        {root.error ? (
          <>
            <dt>Error</dt>
            <dd>{root.error}</dd>
          </>
        ) : null}
        <dt>Fingerprint</dt>
        <dd>{data.fingerprint}</dd>
      </dl>
      <div className="context-section">
        <h3>Affected files</h3>
        <ul>
          {data.affectedFiles.map((file) => (
            <li key={file}>{file}</li>
          ))}
        </ul>
      </div>
      <div className="context-section">
        <h3>Related errors</h3>
        <ul>
          {data.relatedErrors.map((err) => (
            <li key={err}>{err}</li>
          ))}
        </ul>
      </div>
      <div className="context-section">
        <h3>Evidence</h3>
        <ul>
          {data.evidence.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}
