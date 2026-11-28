import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PGlite } from '@electric-sql/pglite'

test('installed history guard rejects older writer after format 3 and keeps retry identity', async () => {
  const db = new PGlite()
  const owner = '00000000-0000-4000-8000-000000000001'
  const id = '10000000-0000-4000-8000-000000000001'
  const op = '20000000-0000-4000-8000-000000000001'
  const oldOp = '20000000-0000-4000-8000-000000000002'
  try {
    await db.exec(`create role anon; create role authenticated; create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      grant usage on schema auth to authenticated, anon;
      grant execute on function auth.uid() to authenticated, anon;`)
    await db.exec(await readFile(new URL('../supabase/migrations/202611070004_online_workouts.sql', import.meta.url), 'utf8'))
    await db.exec(await readFile(new URL('../supabase/migrations/202611070005_history_client_guard.sql', import.meta.url), 'utf8'))
    await db.query('insert into auth.users(id) values ($1)', [owner])
    await db.exec('set role authenticated')
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [owner])
    const write = async (revision, operation, format) => (await db.query('select public.tor_online_workout_write($1,$2,$3,$4::jsonb) as value', [owner, revision, operation, JSON.stringify([{ kind: 'settings', id, body: { historyFormat: format } }])])).rows[0].value
    assert.deepEqual(await write(0, op, 3), { status: 'ok', revision: 1 })
    assert.deepEqual(await write(0, op, 3), { status: 'ok', revision: 1 })
    await assert.rejects(write(1, oldOp, 2), /update required/i)
    const result = (await db.query('select public.tor_online_workout_read($1) as value', [owner])).rows[0].value
    assert.equal(result.revision, 1)
    assert.equal(result.documents[0].body.historyFormat, 3)
  } finally { await db.close() }
})
