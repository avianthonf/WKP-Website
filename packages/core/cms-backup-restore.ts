// =============================================================
// src/lib/cms-backup-restore.ts
// Backup & restore helpers — aligned with the new schema.
// Tables: pizzas, toppings, pizza_toppings, extras, addons,
//         desserts, categories, site_config
// =============================================================

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// Created on first use, so importing @wkp/core never needs the service key.
let serviceClient: SupabaseClient | null = null;

function getServiceClient(): SupabaseClient {
  if (!serviceClient) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) {
      throw new Error('Backup and restore need NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
    }
    serviceClient = createClient(url, key);
  }
  return serviceClient;
}

const supabase = {
  from: (table: string) => getServiceClient().from(table),
};

// ── Metadata ──────────────────────────────────────────────────

export interface BackupMetadata {
  version: string;
  created: string;
  source: string;
  type: 'full' | 'content' | 'menu';
  checksum: string;
}

export interface BackupPayload {
  metadata: BackupMetadata;
  data: Record<string, unknown>;
}

/**
 * Checksum over the whole backup (two 32-bit FNV-1a passes, 16 hex chars).
 * Plain JS so it works anywhere @wkp/core is imported.
 */
export function buildChecksum(data: unknown): string {
  const text = JSON.stringify(data) ?? '';
  let first = 0x811c9dc5;
  let second = 0x01000193 ^ text.length;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    first = Math.imul(first ^ code, 0x01000193);
    second = Math.imul(second ^ code, 0x5bd1e995) ^ (second >>> 13);
  }
  return `${(first >>> 0).toString(16).padStart(8, '0')}${(second >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * The checksum older backups were saved with. It only covered the first few
 * bytes of the data, so it is accepted for old files but no longer written.
 */
export function legacyChecksum(data: unknown): string {
  return Buffer.from(JSON.stringify(data)).toString('base64').slice(0, 16);
}

// =============================================================
// FULL BACKUP — all catalog + config tables
// =============================================================

export const createFullBackup = async (source: string): Promise<BackupPayload> => {
  const [
    { data: categories },
    { data: toppings },
    { data: pizzas },
    { data: pizzaToppings },
    { data: extras },
    { data: addons },
    { data: desserts },
    { data: siteConfig },
  ] = await Promise.all([
    supabase.from('categories').select('*'),
    supabase.from('toppings').select('*'),
    supabase.from('pizzas').select('*'),
    supabase.from('pizza_toppings').select('*'),
    supabase.from('extras').select('*'),
    supabase.from('addons').select('*'),
    supabase.from('desserts').select('*'),
    supabase.from('site_config').select('*'),
  ]);

  const data = {
    categories,
    toppings,
    pizzas,
    pizzaToppings,
    extras,
    addons,
    desserts,
    siteConfig,
  };

  return {
    metadata: {
      version: '2.0',
      created: new Date().toISOString(),
      source,
      type: 'full',
      checksum: buildChecksum(data),
    },
    data,
  };
};

// =============================================================
// CONTENT BACKUP — config + categories only
// =============================================================

export const createContentBackup = async (source: string): Promise<BackupPayload> => {
  const [
    { data: categories },
    { data: siteConfig },
  ] = await Promise.all([
    supabase.from('categories').select('*'),
    supabase.from('site_config').select('*'),
  ]);

  const data = { categories, siteConfig };

  return {
    metadata: {
      version: '2.0',
      created: new Date().toISOString(),
      source,
      type: 'content',
      checksum: buildChecksum(data),
    },
    data,
  };
};

// =============================================================
// MENU BACKUP — all purchasable items + their relationships
// =============================================================

export const createMenuBackup = async (source: string): Promise<BackupPayload> => {
  const [
    { data: categories },
    { data: toppings },
    { data: pizzas },
    { data: pizzaToppings },
    { data: extras },
    { data: addons },
    { data: desserts },
  ] = await Promise.all([
    supabase.from('categories').select('*'),
    supabase.from('toppings').select('*'),
    supabase.from('pizzas').select('*'),
    supabase.from('pizza_toppings').select('*'),
    supabase.from('extras').select('*'),
    supabase.from('addons').select('*'),
    supabase.from('desserts').select('*'),
  ]);

  const data = {
    categories,
    toppings,
    pizzas,
    pizzaToppings,
    extras,
    addons,
    desserts,
  };

  return {
    metadata: {
      version: '2.0',
      created: new Date().toISOString(),
      source,
      type: 'menu',
      checksum: buildChecksum(data),
    },
    data,
  };
};

// =============================================================
// RESTORE
// Writes the backup's rows back table by table, parents first so foreign
// keys hold. Restore merges: every row in the backup is written back as it
// was, and rows created since the backup are left alone. Nothing is deleted.
// =============================================================

type Row = Record<string, unknown>;

interface QueryResult {
  data?: unknown;
  error: { message: string } | null;
}

/** The small part of the Supabase client that restore uses (lets tests pass a fake). */
export interface RestoreClient {
  from(table: string): {
    upsert(rows: Row[], options: { onConflict: string }): PromiseLike<QueryResult>;
    insert(rows: Row[]): PromiseLike<QueryResult>;
    select(columns: string): { in(column: string, values: unknown[]): PromiseLike<QueryResult> };
  };
}

interface RestoreStep {
  /** Key inside backup.data */
  key: string;
  table: string;
  conflict: string;
}

/** Parents before children: pizzas need categories, links need pizzas and toppings. */
export const RESTORE_ORDER: RestoreStep[] = [
  { key: 'categories', table: 'categories', conflict: 'id' },
  { key: 'toppings', table: 'toppings', conflict: 'id' },
  { key: 'pizzas', table: 'pizzas', conflict: 'id' },
  { key: 'extras', table: 'extras', conflict: 'id' },
  { key: 'addons', table: 'addons', conflict: 'id' },
  { key: 'desserts', table: 'desserts', conflict: 'id' },
  { key: 'pizzaToppings', table: 'pizza_toppings', conflict: 'pizza_id,topping_id' },
  { key: 'siteConfig', table: 'site_config', conflict: 'key' },
];

const BACKUP_TYPES = ['full', 'content', 'menu'] as const;
const CHUNK_SIZE = 500;

export interface RestoreSummary {
  type: BackupMetadata['type'];
  /** Rows written per table. Tables missing from the backup are left out. */
  restored: Record<string, number>;
  dryRun: boolean;
}

/**
 * Check a parsed backup before anything is written. Throws with a plain
 * message when the file isn't a backup this code made, or was edited.
 */
export function validateBackup(input: unknown): BackupPayload {
  if (!input || typeof input !== 'object') throw new Error('Backup is empty or not JSON.');
  const payload = input as Partial<BackupPayload>;
  const metadata = payload.metadata;
  if (!metadata || typeof metadata !== 'object') throw new Error('Backup has no metadata.');
  if (metadata.version !== '2.0') {
    throw new Error(`Backup version "${String(metadata.version)}" is not supported (expected "2.0").`);
  }
  if (!BACKUP_TYPES.includes(metadata.type as BackupMetadata['type'])) {
    throw new Error(`Backup type "${String(metadata.type)}" is not recognised.`);
  }
  const data = payload.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Backup has no data.');

  for (const step of RESTORE_ORDER) {
    const rows = (data as Record<string, unknown>)[step.key];
    if (rows === undefined || rows === null) continue;
    if (!Array.isArray(rows) || rows.some((row) => !row || typeof row !== 'object' || Array.isArray(row))) {
      throw new Error(`Backup table "${step.key}" is not a list of rows.`);
    }
    for (const column of step.conflict.split(',')) {
      if ((rows as Row[]).some((row) => row[column] === undefined || row[column] === null)) {
        throw new Error(`Backup table "${step.key}" has rows without "${column}".`);
      }
    }
  }

  if (metadata.checksum !== buildChecksum(data) && metadata.checksum !== legacyChecksum(data)) {
    throw new Error('Backup checksum does not match its data; the file may have been edited or cut short.');
  }

  return payload as BackupPayload;
}

function chunks<T>(items: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) result.push(items.slice(index, index + size));
  return result;
}

async function restoreLinks(client: RestoreClient, rows: Row[]): Promise<number> {
  // The link table may have no unique key to upsert on, so add only the
  // pizza/topping pairs that aren't there yet.
  const pizzaIds = Array.from(new Set(rows.map((row) => row.pizza_id)));
  const existing = new Set<string>();
  for (const ids of chunks(pizzaIds, CHUNK_SIZE)) {
    const { data, error } = await client.from('pizza_toppings').select('pizza_id, topping_id').in('pizza_id', ids);
    if (error) throw new Error(`Restore failed reading pizza_toppings: ${error.message}`);
    for (const row of (data as Row[] | null) || []) existing.add(`${row.pizza_id}:${row.topping_id}`);
  }

  const seen = new Set<string>();
  const missing = rows.filter((row) => {
    const key = `${row.pizza_id}:${row.topping_id}`;
    if (existing.has(key) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  for (const batch of chunks(missing, CHUNK_SIZE)) {
    const { error } = await client.from('pizza_toppings').insert(batch);
    if (error) throw new Error(`Restore failed writing pizza_toppings: ${error.message}`);
  }
  return missing.length;
}

export const restoreFromBackup = async (
  backup: BackupPayload | unknown,
  options: { client?: RestoreClient; dryRun?: boolean } = {}
): Promise<RestoreSummary> => {
  const payload = validateBackup(backup);
  const client = options.client || (supabase as unknown as RestoreClient);
  const dryRun = Boolean(options.dryRun);
  const restored: Record<string, number> = {};

  console.info(
    `[restoreFromBackup] type="${payload.metadata.type}" ` +
    `version="${payload.metadata.version}" ` +
    `checksum="${payload.metadata.checksum}" dryRun=${dryRun}`
  );

  for (const step of RESTORE_ORDER) {
    const rows = (payload.data as Record<string, unknown>)[step.key] as Row[] | null | undefined;
    if (!rows) continue;
    if (dryRun || rows.length === 0) {
      restored[step.table] = rows.length;
      continue;
    }
    if (step.table === 'pizza_toppings') {
      restored[step.table] = await restoreLinks(client, rows);
      continue;
    }
    for (const batch of chunks(rows, CHUNK_SIZE)) {
      const { error } = await client.from(step.table).upsert(batch, { onConflict: step.conflict });
      if (error) throw new Error(`Restore failed writing ${step.table}: ${error.message}`);
    }
    restored[step.table] = rows.length;
  }

  return { type: payload.metadata.type, restored, dryRun };
};

export const restoreFromBackupFile = async (
  filePath: string,
  options: { client?: RestoreClient; dryRun?: boolean } = {}
): Promise<RestoreSummary> => {
  console.info(`[restoreFromBackupFile] file="${filePath}"`);
  const { readFile } = await import('node:fs/promises');
  const text = await readFile(filePath, 'utf8');
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`Backup file "${filePath}" is not valid JSON.`);
  }
  return restoreFromBackup(parsed, options);
};

export const resetToDefaults = async (): Promise<void> => {
  console.info('[resetToDefaults] No-op. Implement when ready.');
};
