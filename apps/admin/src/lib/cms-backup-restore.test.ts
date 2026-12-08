import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  buildChecksum,
  legacyChecksum,
  restoreFromBackup,
  restoreFromBackupFile,
  validateBackup,
  type BackupPayload,
  type RestoreClient,
} from '@wkp/core/cms-backup-restore';

type Row = Record<string, unknown>;

/** In-memory stand-in for the Supabase tables, recording every write. */
function fakeClient(existingLinks: Row[] = [], failOn?: string) {
  const writes: Array<{ table: string; op: string; rows: Row[]; onConflict?: string }> = [];
  const client: RestoreClient = {
    from(table) {
      return {
        upsert: async (rows, options) => {
          writes.push({ table, op: 'upsert', rows, onConflict: options.onConflict });
          return { error: table === failOn ? { message: 'boom' } : null };
        },
        insert: async (rows) => {
          writes.push({ table, op: 'insert', rows });
          return { error: table === failOn ? { message: 'boom' } : null };
        },
        select: () => ({
          in: async (_column, values) => ({
            data: existingLinks.filter((row) => values.includes(row.pizza_id)),
            error: null,
          }),
        }),
      };
    },
  };
  return { client, writes };
}

function backup(data: Record<string, unknown>, type: BackupPayload['metadata']['type'] = 'full'): BackupPayload {
  return {
    metadata: { version: '2.0', created: '2026-12-01T00:00:00.000Z', source: 'test', type, checksum: buildChecksum(data) },
    data,
  };
}

const fullData = {
  categories: [{ id: 'cat-1', label: 'Pizzas' }],
  toppings: [{ id: 't-1', name: 'Onion' }],
  pizzas: [{ id: 'p-1', name: 'Goan Chorizo', category_id: 'cat-1' }],
  pizzaToppings: [
    { pizza_id: 'p-1', topping_id: 't-1' },
    { pizza_id: 'p-1', topping_id: 't-2' },
  ],
  extras: [],
  addons: [{ id: 'a-1', name: 'Dip' }],
  desserts: null,
  siteConfig: [{ key: 'hero_title', value: 'We Knead Pizza' }],
};

describe('restoreFromBackup', () => {
  it('writes tables parents-first and upserts on their keys', async () => {
    const { client, writes } = fakeClient();
    const summary = await restoreFromBackup(backup(fullData), { client });

    expect(writes.map((write) => write.table)).toEqual([
      'categories',
      'toppings',
      'pizzas',
      'addons',
      'pizza_toppings',
      'site_config',
    ]);
    expect(writes.find((write) => write.table === 'pizzas')?.onConflict).toBe('id');
    expect(writes.find((write) => write.table === 'site_config')?.onConflict).toBe('key');
    expect(summary.restored).toMatchObject({ categories: 1, pizzas: 1, extras: 0, site_config: 1, pizza_toppings: 2 });
    expect(summary.restored).not.toHaveProperty('desserts');
  });

  it('only adds pizza/topping links that are missing, so nothing is duplicated', async () => {
    const { client, writes } = fakeClient([{ pizza_id: 'p-1', topping_id: 't-1' }]);
    const summary = await restoreFromBackup(backup(fullData), { client });
    const linkWrite = writes.find((write) => write.table === 'pizza_toppings');
    expect(linkWrite?.op).toBe('insert');
    expect(linkWrite?.rows).toEqual([{ pizza_id: 'p-1', topping_id: 't-2' }]);
    expect(summary.restored.pizza_toppings).toBe(1);
  });

  it('writes nothing on a dry run', async () => {
    const { client, writes } = fakeClient();
    const summary = await restoreFromBackup(backup(fullData), { client, dryRun: true });
    expect(writes).toHaveLength(0);
    expect(summary).toMatchObject({ dryRun: true, restored: { pizzas: 1 } });
  });

  it('stops at the first table that fails and says which', async () => {
    const { client, writes } = fakeClient([], 'pizzas');
    await expect(restoreFromBackup(backup(fullData), { client })).rejects.toThrow('Restore failed writing pizzas: boom');
    expect(writes.map((write) => write.table)).toEqual(['categories', 'toppings', 'pizzas']);
  });

  it('restores a content backup without touching the menu', async () => {
    const { client, writes } = fakeClient();
    const data = { categories: fullData.categories, siteConfig: fullData.siteConfig };
    await restoreFromBackup(backup(data, 'content'), { client });
    expect(writes.map((write) => write.table)).toEqual(['categories', 'site_config']);
  });
});

describe('validateBackup', () => {
  it('rejects files that are not backups this code made', () => {
    expect(() => validateBackup(null)).toThrow('not JSON');
    expect(() => validateBackup({ data: {} })).toThrow('no metadata');
    expect(() => validateBackup({ ...backup(fullData), metadata: { ...backup(fullData).metadata, version: '1.0' } })).toThrow(
      'version'
    );
  });

  it('rejects an edited backup', () => {
    const edited = backup(fullData);
    edited.data = { ...fullData, categories: [{ id: 'cat-9', label: 'Changed' }] };
    expect(() => validateBackup(edited)).toThrow('checksum');
  });

  it('still accepts backups saved with the older checksum', () => {
    const old = backup(fullData);
    old.metadata.checksum = legacyChecksum(fullData);
    expect(validateBackup(old).metadata.type).toBe('full');
  });

  it('rejects rows missing their key before writing anything', async () => {
    const { client, writes } = fakeClient();
    const bad = backup({ ...fullData, siteConfig: [{ value: 'no key' }] });
    await expect(restoreFromBackup(bad, { client })).rejects.toThrow('rows without "key"');
    expect(writes).toHaveLength(0);
  });
});

describe('restoreFromBackupFile', () => {
  it('reads and restores a backup file', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'wkp-backup-'));
    const file = path.join(dir, 'backup.json');
    await writeFile(file, JSON.stringify(backup(fullData)));
    const { client } = fakeClient();
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const summary = await restoreFromBackupFile(file, { client });
    info.mockRestore();
    expect(summary.restored.pizzas).toBe(1);
  });

  it('says so when the file is not JSON', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'wkp-backup-'));
    const file = path.join(dir, 'broken.json');
    await writeFile(file, '{oops');
    await expect(restoreFromBackupFile(file, { client: fakeClient().client })).rejects.toThrow('not valid JSON');
  });
});
