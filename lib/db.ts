import 'server-only';
import { SCHEMA } from './schema';

// One small interface over two engines:
// - DATABASE_URL set  → real Postgres (Supabase in production) via `postgres`
// - not set           → PGlite, Postgres compiled to WebAssembly, stored in .data/pg
// Queries use $1, $2 … placeholders and behave the same on both.

export type Row = Record<string, any>;
export interface Db {
  q<T extends Row = Row>(text: string, params?: unknown[]): Promise<T[]>;
}
interface Engine extends Db {
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>;
}

const g = globalThis as unknown as { __gcdb?: Promise<Engine> };

async function makePostgres(url: string): Promise<Engine> {
  const postgres = (await import('postgres')).default;
  const sql = postgres(url, {
    max: 5,
    prepare: false, // works with Supabase's transaction pooler
    types: {
      bigint: { to: 20, from: [20], parse: (x: string) => Number(x), serialize: (x: number) => String(x) },
    },
    onnotice: () => {},
  });
  const run = (s: any) => async (text: string, params: unknown[] = []) =>
    (await s.unsafe(text, params as any[])) as any[];
  const engine: Engine = {
    q: run(sql) as any,
    tx: (fn) => sql.begin((t) => fn({ q: run(t) as any })) as any,
  };
  await sql.unsafe(SCHEMA);
  return engine;
}

async function makePglite(): Promise<Engine> {
  const { PGlite } = await import('@electric-sql/pglite');
  // On Vercel without DATABASE_URL (e.g. preview builds) only /tmp is writable: data there is temporary.
  const dir = process.env.PGLITE_DIR || (process.env.VERCEL ? '/tmp/gc-pg' : '.data/pg');
  const fs = await import('node:fs');
  fs.mkdirSync(dir, { recursive: true });
  const db = new PGlite(dir, { parsers: { 20: (v: string) => Number(v) } });
  await db.exec(SCHEMA);
  const engine: Engine = {
    q: async (text, params = []) => (await db.query(text, params as any[])).rows as any[],
    tx: (fn) =>
      db.transaction((t) => fn({ q: async (text, params = []) => (await t.query(text, params as any[])).rows as any[] })),
  };
  return engine;
}

function engine(): Promise<Engine> {
  if (!g.__gcdb) {
    const url = process.env.DATABASE_URL;
    g.__gcdb = (url ? makePostgres(url) : makePglite()).catch((e) => {
      g.__gcdb = undefined;
      throw e;
    });
  }
  return g.__gcdb;
}

export async function q<T extends Row = Row>(text: string, params: unknown[] = []): Promise<T[]> {
  return (await engine()).q<T>(text, params);
}
export async function one<T extends Row = Row>(text: string, params: unknown[] = []): Promise<T | null> {
  return ((await q<T>(text, params))[0] ?? null) as T | null;
}
export async function tx<T>(fn: (db: Db) => Promise<T>): Promise<T> {
  return (await engine()).tx(fn);
}

export async function setting<T = unknown>(key: string, fallback: T): Promise<T> {
  const r = await one<{ value: T }>('select value from settings where key = $1', [key]);
  return r ? r.value : fallback;
}
