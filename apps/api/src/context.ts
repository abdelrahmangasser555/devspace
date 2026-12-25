import type { FastifyInstance } from "fastify";
import type { DbPool } from "@devspace/db";
import type { Auth } from "./auth.js";

export type AppContext = {
  app: FastifyInstance;
  pool: DbPool;
  auth: Auth;
};
