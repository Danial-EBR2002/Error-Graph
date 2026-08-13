export function apiBaseUrl(): string {
  const fromEnv: unknown = import.meta.env["VITE_API_URL"];
  const raw = typeof fromEnv === "string" && fromEnv.length > 0 ? fromEnv : "http://localhost:4000";
  return raw.replace(/\/+$/, "");
}
