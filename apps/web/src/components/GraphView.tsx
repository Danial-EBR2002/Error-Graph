import { Background, Controls, MiniMap, ReactFlow, ReactFlowProvider } from "@xyflow/react";
import type { NodeTypes } from "@xyflow/react";
import { useApi } from "../api/context";
import { toFlowGraph } from "../lib/graph";
import { useFetch } from "../lib/useFetch";
import { IncidentNode } from "./IncidentNode";
import { EmptyState, ErrorState, LoadingState } from "./ui";

const nodeTypes: NodeTypes = { incident: IncidentNode };

export function GraphView({ incidentId }: { incidentId: string }) {
  const client = useApi();
  const graph = useFetch(() => client.getGraph(incidentId), [client, incidentId]);
  const rootCause = useFetch(() => client.getRootCause(incidentId), [client, incidentId]);

  if (graph.loading || rootCause.loading) return <LoadingState label="Loading graph…" />;
  const error = graph.error ?? rootCause.error;
  if (error) {
    const retry = () => {
      graph.reload();
      rootCause.reload();
    };
    return <ErrorState message="Failed to load graph." onRetry={retry} />;
  }
  if (!graph.data || graph.data.nodes.length === 0) {
    return <EmptyState>No graph data for this incident.</EmptyState>;
  }

  const { nodes, edges } = toFlowGraph(graph.data, rootCause.data);

  return (
    <div className="graph-container">
      <ReactFlowProvider>
        <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} fitView>
          <Background />
          <Controls />
          <MiniMap />
        </ReactFlow>
      </ReactFlowProvider>
    </div>
  );
}
