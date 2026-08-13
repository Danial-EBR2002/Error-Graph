import { Handle, Position } from "@xyflow/react";
import type { NodeProps } from "@xyflow/react";
import { formatConfidence, formatTime } from "../lib/format";
import type { IncidentNodeData } from "../lib/graph";

export function IncidentNode(props: NodeProps) {
  const data = props.data as IncidentNodeData;
  const hue = data.serviceHue;
  return (
    <div className={`incident-node role-${data.failureRole}`}>
      <Handle type="target" position={Position.Left} />
      <div className="node-service" style={{ color: `hsl(${hue} 70% 60%)` }}>
        {data.service}
      </div>
      <div className="node-kind">
        {data.eventType} · {data.layer}
      </div>
      <div className="node-label">{data.label}</div>
      {data.errorType ? <div className="node-error">{data.errorType}</div> : null}
      {data.sourceFile ? (
        <div className="node-source">
          {data.sourceFile}
          {data.sourceFunction ? ` · ${data.sourceFunction}` : ""}
        </div>
      ) : null}
      {data.rootCauseProbability !== undefined ? (
        <div className="node-confidence">
          root cause {formatConfidence(data.rootCauseProbability)}
        </div>
      ) : null}
      <div className="node-time">{formatTime(data.timestamp)}</div>
      <Handle type="source" position={Position.Right} />
    </div>
  );
}
