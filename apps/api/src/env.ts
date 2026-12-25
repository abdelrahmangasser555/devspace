export function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

export const env = {
  port: Number(process.env.API_PORT ?? 3001),
  databaseUrl: process.env.DATABASE_URL ?? "",
  authSecret: process.env.BETTER_AUTH_SECRET ?? "",
  authUrl: process.env.BETTER_AUTH_URL ?? "http://127.0.0.1:3001",
  adminOrigin: process.env.ADMIN_ORIGIN ?? "http://127.0.0.1:3002",
  developerOrigin: process.env.DEVELOPER_ORIGIN ?? "http://127.0.0.1:3003",
};
