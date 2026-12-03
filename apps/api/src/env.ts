const required = ["DATABASE_URL", "WEB_ORIGIN"] as const;
const inBun = typeof Bun !== "undefined";

if (inBun) {
  for (const key of required) {
    if (!process.env[key]) {
      throw new Error(`Env ${key} belum diisi di apps/api/.env`);
    }
  }
}

function readRequiredEnv(key: (typeof required)[number]): string {
  const value = process.env[key];
  if (!value) {
    throw new Error(`Env ${key} belum diisi di apps/api/.env`);
  }
  return value;
}

export const env = {
  get NODE_ENV() {
    return process.env.NODE_ENV ?? "development";
  },
  get PORT() {
    return Number(process.env.PORT ?? 3001);
  },
  get DATABASE_URL() {
    return readRequiredEnv("DATABASE_URL");
  },
  get WEB_ORIGIN() {
    return readRequiredEnv("WEB_ORIGIN");
  },
  get GRAPH_ORIGIN() {
    return process.env.GRAPH_ORIGIN ?? "";
  },
  get RESEND_API_KEY() {
    return process.env.RESEND_API_KEY ?? "";
  },
};
