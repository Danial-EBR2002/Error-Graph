import type { ReactNode } from "react";

interface MockFlowProps {
  nodes?: Array<{ id: string; data?: { label?: string } }>;
  children?: ReactNode;
}

export function ReactFlow({ nodes, children }: MockFlowProps) {
  return (
    <div data-testid="react-flow">
      {(nodes ?? []).map((node) => (
        <div key={node.id} data-testid={`flow-node-${node.id}`}>
          {node.data?.label}
        </div>
      ))}
      {children}
    </div>
  );
}

export function ReactFlowProvider({ children }: { children?: ReactNode }) {
  return <>{children}</>;
}

export function Background() {
  return null;
}

export function Controls() {
  return null;
}

export function MiniMap() {
  return null;
}

export function Handle() {
  return null;
}

export const Position = { Left: "left", Right: "right", Top: "top", Bottom: "bottom" };
