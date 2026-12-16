// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { redactObject } from "@lexsank/core-canonical";
import { PersistenceAdapterError, type SqlDialect } from "./dialect.js";

export type NormalizedSqlErrorCode =
  | "SQL_OPERATION_ABORTED"
  | "SQL_UNIQUE_VIOLATION"
  | "SQL_DEADLOCK_OR_BUSY"
  | "SQL_CONNECTION_FAILED"
  | "SQL_EXECUTION_FAILED";

export function normalizeDriverError(
  dialect: SqlDialect,
  error: unknown,
  operation: "query" | "execute" | "transaction"
): PersistenceAdapterError {
  if (error instanceof PersistenceAdapterError) {
    return error;
  }

  const rawMessage = error instanceof Error ? error.message : String(error);
  const rawCode =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code: unknown }).code)
      : "";

  if (rawMessage.includes("SQL_OPERATION_ABORTED") || rawCode === "ABORT_ERR") {
    return new PersistenceAdapterError(
      "SQL_OPERATION_ABORTED",
      `Database ${operation} aborted via ExecutionContext signal.`,
      { dialect, operation },
      error
    );
  }

  if (
    rawCode === "23505" ||
    rawCode === "ER_DUP_ENTRY" ||
    rawCode === "SQLITE_CONSTRAINT_UNIQUE" ||
    rawCode === "SQLITE_CONSTRAINT_PRIMARYKEY" ||
    /UNIQUE constraint failed|PRIMARY KEY constraint failed/i.test(rawMessage)
  ) {
    return new PersistenceAdapterError(
      "SQL_UNIQUE_VIOLATION",
      `Unique constraint violation during ${operation} on ${dialect}.`,
      { dialect, operation, ...(rawCode ? { driverCode: rawCode } : {}) },
      error
    );
  }

  if (
    rawCode === "40P01" ||
    rawCode === "40001" ||
    rawCode === "ER_LOCK_DEADLOCK" ||
    rawCode === "ER_LOCK_WAIT_TIMEOUT" ||
    rawCode === "SQLITE_BUSY" ||
    /database is locked/i.test(rawMessage)
  ) {
    return new PersistenceAdapterError(
      "SQL_DEADLOCK_OR_BUSY",
      `Lock contention or deadlock detected during ${operation} on ${dialect}.`,
      { dialect, operation, ...(rawCode ? { driverCode: rawCode } : {}) },
      error
    );
  }

  if (
    rawCode === "ECONNREFUSED" ||
    rawCode === "ETIMEDOUT" ||
    rawCode === "57P01" ||
    rawCode === "PROTOCOL_CONNECTION_LOST"
  ) {
    return new PersistenceAdapterError(
      "SQL_CONNECTION_FAILED",
      `Database connection failed during ${operation} on ${dialect}.`,
      { dialect, operation, ...(rawCode ? { driverCode: rawCode } : {}) },
      error
    );
  }

  return new PersistenceAdapterError(
    "SQL_EXECUTION_FAILED",
    `Database ${operation} failed on ${dialect}.`,
    redactObject({ dialect, operation, ...(rawCode ? { driverCode: rawCode } : {}) }),
    error
  );
}
