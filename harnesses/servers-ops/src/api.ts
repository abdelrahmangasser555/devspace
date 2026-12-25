export type ApiCaller = (path: string) => Promise<unknown>;

export function apiBaseUrl(): string {
  return (process.env.DEVSPACE_API_URL ?? process.env.BETTER_AUTH_URL ?? "http://127.0.0.1:3001").replace(/\/$/, "");
}

export function createApiCaller(token: string, fetchImpl: typeof fetch = fetch): ApiCaller {
  return async (path: string) => {
    const response = await fetchImpl(`${apiBaseUrl()}${path}`, {
      headers: { authorization: `Bearer ${token}` },
    });
    const text = await response.text();
    const body = text ? JSON.parse(text) : {};
    if (!response.ok) {
      const message = typeof body?.error === "string" ? body.error : `API ${response.status}`;
      throw new Error(message);
    }
    return body;
  };
}

export function jsonText(value: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }] };
}
