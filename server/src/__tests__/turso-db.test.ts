import type { Client, ResultSet } from '@libsql/client/http';
import { describe, expect, it, vi } from 'vitest';
import { normalizeTursoHttpUrl, TursoAppDb } from '../db/app-db.js';

describe('TursoAppDb adapter', () => {
  it('normalizes libsql:// URLs to https:// for the pure-JS HTTP client', () => {
    expect(normalizeTursoHttpUrl('libsql://my-db-org.turso.io')).toBe(
      'https://my-db-org.turso.io',
    );
    expect(normalizeTursoHttpUrl('https://my-db-org.turso.io')).toBe(
      'https://my-db-org.turso.io',
    );
  });

  it('maps queryOne, queryAll, run, and batch cleanly against a mocked libSQL client', async () => {
    const execute = vi.fn(async (stmt: { sql: string }) => {
      if (stmt.sql.startsWith('INSERT')) {
        return {
          columns: [],
          columnTypes: [],
          rows: [],
          rowsAffected: 1,
          lastInsertRowid: 42n,
        } as unknown as ResultSet;
      }
      return {
        columns: ['id', 'title'],
        columnTypes: ['INTEGER', 'TEXT'],
        rows: [
          Object.assign([1n, '又三郎'], { id: 1n, title: '又三郎' }),
          Object.assign([2n, '春泥棒'], { id: 2n, title: '春泥棒' }),
        ],
        rowsAffected: 0,
        lastInsertRowid: undefined,
      } as unknown as ResultSet;
    });

    const batch = vi.fn(async () => []);
    const close = vi.fn();

    const mockClient = { execute, batch, close } as unknown as Client;
    const db = new TursoAppDb({ client: mockClient });

    const all = await db.queryAll<{ id: number; title: string }>('SELECT id, title FROM articles');
    expect(all).toEqual([
      { id: 1, title: '又三郎' },
      { id: 2, title: '春泥棒' },
    ]);

    const one = await db.queryOne<{ id: number; title: string }>(
      'SELECT id, title FROM articles LIMIT 1',
    );
    expect(one).toEqual({ id: 1, title: '又三郎' });

    const runRes = await db.run('INSERT INTO articles (title) VALUES (?)', ['夜行']);
    expect(runRes).toEqual({ lastInsertRowid: 42, changes: 1 });

    await db.execMultiple('CREATE TABLE a (id INT); CREATE TABLE b (id INT);');
    expect(batch).toHaveBeenCalledWith(
      [{ sql: 'CREATE TABLE a (id INT)' }, { sql: 'CREATE TABLE b (id INT)' }],
      'write',
    );

    db.close();
    expect(close).toHaveBeenCalledOnce();
  });
});
