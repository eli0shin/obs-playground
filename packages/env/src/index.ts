type RuntimeEnv = {
  GRAPHQL_BASE_URL?: string;
  EXPRESS_BASE_URL?: string;
};

declare global {
  var __ENV: RuntimeEnv | undefined;
}

function normalizeBaseUrl(base: string): string {
  const trimmedBase = base.trim().replace(/\/+$/, "");

  if (/^https?:\/\//.test(trimmedBase)) {
    return trimmedBase;
  }

  return `http://${trimmedBase}`;
}

function getEnv(key: keyof RuntimeEnv): string | undefined {
  if (globalThis.__ENV?.[key] !== undefined) return globalThis.__ENV[key];
  if (typeof process === "undefined") return undefined;
  return process.env[key];
}

function getPublicEnv(key: keyof RuntimeEnv): string | undefined {
  if (typeof process === "undefined") return getEnv(key);
  return process.env[`PUBLIC_${key}`] ?? getEnv(key);
}

export function getRuntimeEnv(): RuntimeEnv {
  return {
    GRAPHQL_BASE_URL: getPublicEnv("GRAPHQL_BASE_URL"),
    EXPRESS_BASE_URL: getPublicEnv("EXPRESS_BASE_URL"),
  };
}

export function getGraphqlUrl(): string {
  const base = getEnv("GRAPHQL_BASE_URL");
  if (!base) {
    throw new Error("GRAPHQL_BASE_URL environment variable is required");
  }

  return `${normalizeBaseUrl(base)}/graphql`;
}

export function getExpressUrl(): string {
  const base = getEnv("EXPRESS_BASE_URL");
  if (!base) {
    throw new Error("EXPRESS_BASE_URL environment variable is required");
  }

  return normalizeBaseUrl(base);
}
