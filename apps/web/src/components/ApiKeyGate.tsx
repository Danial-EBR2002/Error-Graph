import { useState } from "react";
import type { FormEvent } from "react";

export function ApiKeyGate({ onSubmit }: { onSubmit: (key: string) => void }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = value.trim();
    if (!trimmed) {
      setError("Enter a read key to continue.");
      return;
    }
    onSubmit(trimmed);
  };

  return (
    <form className="key-gate" onSubmit={handleSubmit}>
      <h1>Error Graph</h1>
      <p>Enter your project read API key to view incidents.</p>
      <label htmlFor="read-key">Read API key</label>
      <input
        id="read-key"
        type="password"
        value={value}
        autoComplete="off"
        onChange={(event) => setValue(event.target.value)}
      />
      {error ? (
        <p role="alert" className="error-text">
          {error}
        </p>
      ) : null}
      <button type="submit">Save key</button>
    </form>
  );
}
