import { useEffect, useState } from "react";

export function navigateToIncident(id: string): void {
  window.location.hash = `/incidents/${encodeURIComponent(id)}`;
}

export function navigateHome(): void {
  window.location.hash = "/";
}

export function useIncidentRoute(): string | null {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const onChange = () => setHash(window.location.hash);
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  const match = /^#\/incidents\/([^/]+)/.exec(hash);
  return match ? decodeURIComponent(match[1] ?? "") : null;
}
