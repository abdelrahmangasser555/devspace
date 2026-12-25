export type ApiResult = {
  status: number;
  body: unknown;
};

export function apiBaseUrl(): string {
  return (process.env.BETTER_AUTH_URL ?? process.env.DEVSPACE_API_URL ?? "http://127.0.0.1:3001").replace(/\/$/, "");
}

export async function callAdminApi(
  token: string,
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<ApiResult> {
  const response = await fetch(`${apiBaseUrl()}${path}`, {
    method: options.method ?? "GET",
    headers: {
      authorization: `Bearer ${token}`,
      ...(options.body ? { "content-type": "application/json" } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const text = await response.text();
  let body: unknown = text;
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = { raw: text };
  }
  return { status: response.status, body };
}

export function toolText(result: ApiResult): { content: { type: "text"; text: string }[]; isError?: boolean } {
  return {
    content: [{ type: "text", text: JSON.stringify({ status: result.status, body: result.body }) }],
    isError: result.status >= 400,
  };
}
