/**
 * From Shap 1.34's second security review: the share is made here, from this phone's own tables,
 * so every column of a table it carries has been decided about against the same list Shap checks
 * (test/fixtures/pocket-share-columns.json, the same file as Shap's): it goes, or it's left out as
 * SHARE_TABLES says. A column added only in Pocket can't go out unseen.
 */
import { readFileSync } from 'node:fs';
import { SHARE_TABLES } from '@shap/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setup, type TestEnv } from './helpers.js';

const decided = JSON.parse(readFileSync(new URL('./fixtures/pocket-share-columns.json', import.meta.url), 'utf8')).tables as Record<string, { goes: string[]; leftOut: string[] }>;

describe('every column of a table this phone shares', () => {
  let env: TestEnv;
  beforeAll(async () => {
    env = await setup();
  });
  afterAll(() => env.close());

  it('has been decided about: it goes with a share, or it’s left out', async () => {
    const undecided: string[] = [];
    for (const t of SHARE_TABLES) {
      const cols = await env.sql<{ c: string }[]>`
        select column_name as c from information_schema.columns where table_schema = 'public' and table_name = ${t.table} order by ordinal_position`;
      const d = decided[t.table] ?? { goes: [], leftOut: [] };
      for (const { c } of cols) if (![...d.goes, ...d.leftOut].includes(c)) undecided.push(`${t.table}.${c}`);
    }
    // Decide whether it goes with a share (SHARE_TABLES' leaveOut, and SHARE_WHAT_GOES), then add it
    // to the fixture here and in Shap.
    expect(undecided).toEqual([]);
  });

  it('is left out as it was decided: the left-out columns are SHARE_TABLES’ leaveOut, and none of them goes', () => {
    for (const t of SHARE_TABLES) {
      const d = decided[t.table] ?? { goes: [], leftOut: [] };
      expect([...(t.leaveOut ?? [])].sort(), t.table).toEqual([...d.leftOut].sort());
      expect(d.goes.filter((c) => d.leftOut.includes(c)), t.table).toEqual([]);
    }
  });
});
