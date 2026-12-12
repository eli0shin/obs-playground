import { SpanKind, SpanStatusCode, trace, type Span } from "@opentelemetry/api";
import type { DatabaseSync, StatementSync } from "node:sqlite";

const tracer = trace.getTracer("express-server/sqlite");

// The first table a statement reads from, writes into or updates.
const statementTable =
  /(?:^|[^a-z0-9_])(?:from|into|update|join)\s+["`]?([a-z_][a-z0-9_.]*)/i;

// Every statement run through `database` becomes a client span carrying the
// database semantic-convention attributes (db.system.name, db.query.text,
// db.operation.name, db.collection.name), which trace backends' database
// views, such as OpenObserve's Databases page, read. node:sqlite has no
// OpenTelemetry instrumentation of its own.
export function traceSqlite(
  database: DatabaseSync,
  dbPath: string,
): DatabaseSync {
  const prepare = database.prepare.bind(database);
  database.prepare = (sql: string) => traceStatement(prepare(sql), dbPath);

  const exec = database.exec.bind(database);
  database.exec = (sql: string) => {
    withStatementSpan(sql, dbPath, () => exec(sql));
  };

  return database;
}

const tracedMethods = new Set<string | symbol>(["all", "get", "run"]);

// all, get and run execute the statement; Drizzle runs every query through
// them.
function traceStatement(
  statement: StatementSync,
  dbPath: string,
): StatementSync {
  const sql = statement.sourceSQL;
  return new Proxy(statement, {
    get(target, property) {
      const value: unknown = Reflect.get(target, property, target);
      if (typeof value !== "function") {
        return value;
      }
      if (!tracedMethods.has(property)) {
        const bound: unknown = value.bind(target);
        return bound;
      }
      return (...args: unknown[]): unknown =>
        withStatementSpan(sql, dbPath, () => {
          const result: unknown = Reflect.apply(value, target, args);
          return result;
        });
    },
  });
}

function withStatementSpan<T>(sql: string, dbPath: string, run: () => T): T {
  const { operation, collection } = describeStatement(sql);
  const summary = [operation, collection].filter(Boolean).join(" ");
  return tracer.startActiveSpan(
    summary || "sqlite",
    {
      kind: SpanKind.CLIENT,
      attributes: {
        "db.system.name": "sqlite",
        "db.namespace": dbPath,
        "db.query.text": sql,
        ...(operation && { "db.operation.name": operation }),
        ...(collection && { "db.collection.name": collection }),
        ...(summary && { "db.query.summary": summary }),
      },
    },
    (span: Span) => {
      try {
        const result = run();
        if (Array.isArray(result)) {
          span.setAttribute("db.response.returned_rows", result.length);
        }
        return result;
      } catch (error) {
        span.recordException(error instanceof Error ? error : String(error));
        span.setStatus({ code: SpanStatusCode.ERROR });
        throw error;
      } finally {
        span.end();
      }
    },
  );
}

export function describeStatement(sql: string): {
  operation?: string;
  collection?: string;
} {
  const text = sql.replace(/^(\s*--[^\n]*\n)*/, "").trim();
  const operation = text.split(/\s+/, 1)[0]?.toUpperCase() || undefined;
  const collection = statementTable.exec(text)?.[1];
  return { operation, collection };
}
