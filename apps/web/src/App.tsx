import { useMemo, useState } from "react";
import { ApiProvider } from "./api/context";
import { createApiClient } from "./api/client";
import { ApiKeyGate } from "./components/ApiKeyGate";
import { IncidentDetail } from "./components/IncidentDetail";
import { IncidentList } from "./components/IncidentList";
import { apiBaseUrl } from "./lib/env";
import { navigateHome, navigateToIncident, useIncidentRoute } from "./lib/router";
import { clearStoredReadKey, getStoredReadKey, setStoredReadKey } from "./lib/session";

export function App() {
  const [readKey, setReadKey] = useState<string | null>(() => getStoredReadKey());
  const client = useMemo(
    () => createApiClient({ baseUrl: apiBaseUrl(), getReadKey: () => getStoredReadKey() }),
    [],
  );
  const incidentId = useIncidentRoute();

  if (!readKey) {
    return (
      <main className="app">
        <ApiKeyGate
          onSubmit={(key) => {
            setStoredReadKey(key);
            setReadKey(key);
          }}
        />
      </main>
    );
  }

  return (
    <ApiProvider client={client}>
      <main className="app">
        <header className="app-header">
          <span className="app-title">Error Graph</span>
          <button
            type="button"
            className="sign-out"
            onClick={() => {
              clearStoredReadKey();
              setReadKey(null);
              navigateHome();
            }}
          >
            Sign out
          </button>
        </header>
        {incidentId ? (
          <IncidentDetail incidentId={incidentId} />
        ) : (
          <IncidentList onSelect={navigateToIncident} />
        )}
      </main>
    </ApiProvider>
  );
}
