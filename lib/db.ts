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

// Bump when SCHEMA changes. The schema only runs when the stored version differs,
// under a transaction-level advisory lock, so cold starts never take table locks.
const SCHEMA_VERSION = '2026-12-24.1';
const MIGRATION_LOCK = 742001;

// Supabase's transaction pooler (port 6543) stalls when several queries are pipelined on one
// connection, which happens whenever a page runs queries in parallel. Use the session pooler
// (same host and credentials, port 5432) instead, and never send more queries at once than
// there are connections.
function sessionPooler(url: string) {
  return url.replace(/(pooler\.supabase\.com):6543\b/, '$1:5432');
}
function limiter(n: number) {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async <T>(fn: () => Promise<T>): Promise<T> => {
    if (active >= n) await new Promise<void>((r) => waiting.push(r));
    active++;
    try {
      return await fn();
    } finally {
      active--;
      waiting.shift()?.();
    }
  };
}

async function makePostgres(rawUrl: string): Promise<Engine> {
  const postgres = (await import('postgres')).default;
  const url = sessionPooler(rawUrl);
  const slot = limiter(3);
  const sql = postgres(url, {
    max: 3,
    prepare: false, // works with Supabase's transaction pooler
    connect_timeout: 10,
    idle_timeout: 20,
    types: {
      bigint: { to: 20, from: [20], parse: (x: string) => Number(x), serialize: (x: number) => String(x) },
    },
    onnotice: () => {},
  });
  const run = (s: any) => async (text: string, params: unknown[] = []) =>
    (await s.unsafe(text, params as any[])) as any[];
  // Inside a transaction there is one connection: run its queries one at a time too.
  const serial = (t: any) => {
    const one = limiter(1);
    const r = run(t);
    return { q: ((text: string, params?: unknown[]) => one(() => r(text, params))) as any };
  };
  const engine: Engine = {
    q: ((text: string, params?: unknown[]) => slot(() => run(sql)(text, params))) as any,
    tx: (fn) => slot(() => sql.begin((t) => fn(serial(t))) as any),
  };
  const current = async () => {
    try {
      const r = await sql.unsafe("select value #>> '{}' as v from settings where key = 'schema_version'");
      return (r[0] as any)?.v as string | undefined;
    } catch {
      return undefined; // first run: no settings table yet
    }
  };
  if ((await current()) !== SCHEMA_VERSION) {
    await sql.begin(async (t) => {
      await t.unsafe('select pg_advisory_xact_lock($1)', [MIGRATION_LOCK]);
      const r = await t.unsafe("select to_regclass('public.settings') as s");
      const has = (r[0] as any)?.s
        ? (await t.unsafe("select value #>> '{}' as v from settings where key = 'schema_version'"))[0]
        : undefined;
      if ((has as any)?.v === SCHEMA_VERSION) return;
      await t.unsafe(SCHEMA);
      await t.unsafe(
        "insert into settings(key, value) values ('schema_version', to_jsonb($1::text)) on conflict (key) do update set value = excluded.value",
        [SCHEMA_VERSION],
      );
    });
  }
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
