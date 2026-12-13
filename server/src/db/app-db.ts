import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { createClient, type Client, type InValue, type ResultSet } from '@libsql/client/http';

export type SqlArg = string | number | null | Uint8Array;

export interface SqlStatement {
  sql: string;
  args?: SqlArg[];
}

export interface RunResult {
  lastInsertRowid: number;
  changes: number;
}

export interface AppDb {
  readonly driver: 'local' | 'turso';
  queryOne<T>(sql: string, args?: SqlArg[]): Promise<T | undefined>;
  queryAll<T>(sql: string, args?: SqlArg[]): Promise<T[]>;
  run(sql: string, args?: SqlArg[]): Promise<RunResult>;
  execMultiple(sql: string): Promise<void>;
  batch(statements: SqlStatement[]): Promise<void>;
  close(): void;
}

export function normalizeTursoHttpUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith('libsql://')) {
    return `https://${trimmed.slice('libsql://'.length)}`;
  }
  return trimmed;
}

export class LocalSqliteAppDb implements AppDb {
  readonly driver = 'local' as const;
  private readonly raw: DatabaseSync;

  constructor(dbPath: string) {
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.raw = new DatabaseSync(dbPath);
    this.raw.exec('PRAGMA journal_mode = WAL;');
    this.raw.exec('PRAGMA foreign_keys = ON;');
  }

  async queryOne<T>(sql: string, args: SqlArg[] = []): Promise<T | undefined> {
    const row = this.raw.prepare(sql).get(...(args as SQLInputValue[])) as
      | Record<string, unknown>
      | undefined;
    return row ? ({ ...row } as T) : undefined;
  }

  async queryAll<T>(sql: string, args: SqlArg[] = []): Promise<T[]> {
    const rows = this.raw.prepare(sql).all(...(args as SQLInputValue[])) as Array<
      Record<string, unknown>
    >;
    return rows.map((r) => ({ ...r }) as T);
  }

  async run(sql: string, args: SqlArg[] = []): Promise<RunResult> {
    const res = this.raw.prepare(sql).run(...(args as SQLInputValue[]));
    return {
      lastInsertRowid: Number(res.lastInsertRowid ?? 0),
      changes: Number(res.changes ?? 0),
    };
  }

  async execMultiple(sql: string): Promise<void> {
    this.raw.exec(sql);
  }

  async batch(statements: SqlStatement[]): Promise<void> {
    if (statements.length === 0) {
      return;
    }
    this.raw.exec('BEGIN');
    try {
      for (const stmt of statements) {
        this.raw.prepare(stmt.sql).run(...((stmt.args ?? []) as SQLInputValue[]));
      }
      this.raw.exec('COMMIT');
    } catch (err) {
      this.raw.exec('ROLLBACK');
      throw err;
    }
  }

  close(): void {
    this.raw.close();
  }
}

function mapLibsqlRows<T>(result: ResultSet): T[] {
  return result.rows.map((row) => {
    const obj: Record<string, unknown> = {};
    for (let i = 0; i < result.columns.length; i += 1) {
      const col = result.columns[i];
      const val = row[i];
      obj[col] = typeof val === 'bigint' ? Number(val) : val;
    }
    return obj as T;
  });
}

export class TursoAppDb implements AppDb {
  readonly driver = 'turso' as const;
  private readonly client: Client;

  constructor(options: { url: string; authToken?: string } | { client: Client }) {
    if ('client' in options) {
      this.client = options.client;
    } else {
      this.client = createClient({
        url: normalizeTursoHttpUrl(options.url),
        authToken: options.authToken || undefined,
      });
    }
  }

  async queryOne<T>(sql: string, args: SqlArg[] = []): Promise<T | undefined> {
    const res = await this.client.execute({ sql, args: args as InValue[] });
    const rows = mapLibsqlRows<T>(res);
    return rows[0];
  }

  async queryAll<T>(sql: string, args: SqlArg[] = []): Promise<T[]> {
    const res = await this.client.execute({ sql, args: args as InValue[] });
    return mapLibsqlRows<T>(res);
  }

  async run(sql: string, args: SqlArg[] = []): Promise<RunResult> {
    const res = await this.client.execute({ sql, args: args as InValue[] });
    return {
      lastInsertRowid: Number(res.lastInsertRowid ?? 0),
      changes: Number(res.rowsAffected ?? 0),
    };
  }

  async execMultiple(sql: string): Promise<void> {
    const statements = sql
      .split(';')
      .map((s) => s.trim())
      .filter((s) => s.length > 0)
      .map((s) => ({ sql: s }));
    if (statements.length === 0) {
      return;
    }
    await this.client.batch(statements, 'write');
  }

  async batch(statements: SqlStatement[]): Promise<void> {
    if (statements.length === 0) {
      return;
    }
    await this.client.batch(
      statements.map((s) => ({ sql: s.sql, args: (s.args ?? []) as InValue[] })),
      'write',
    );
  }

  close(): void {
    this.client.close();
  }
}
