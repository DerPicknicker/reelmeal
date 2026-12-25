import { chmodSync, closeSync, existsSync, mkdirSync, openSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const DATABASE_FILE = 'reelmeal.sqlite';
const SCHEMA_VERSION = 1;
const DOCUMENTS = ['ai', 'mealie', 'push', 'picnic'];
const JOB_TTL = 3600_000;

const object = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const records = value => Array.isArray(value) && value.every(row => object(row) && typeof row.id === 'string' && row.id);
const jobRecords = value => records(value) && value.every(job =>
  /^[a-f0-9]{12}$/.test(job.id) && typeof job.url === 'string' && /^https?:\/\//i.test(job.url) &&
  ['queued', 'running', 'done', 'failed'].includes(job.status) && Number.isSafeInteger(job.created_at) &&
  typeof job.stage === 'string' &&
  ((['queued', 'running'].includes(job.status) && job.finished_at == null) ||
   (['done', 'failed'].includes(job.status) && Number.isSafeInteger(job.finished_at))) &&
  (job.error == null || typeof job.error === 'string') &&
  (job.error_status == null || Number.isSafeInteger(job.error_status)) &&
  (job.result === undefined || job.result === null || object(job.result)));

function readJSON(dataDir, name, valid, fallback) {
  let text;
  try { text = readFileSync(path.join(dataDir, name), 'utf8'); }
  catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw error;
  }
  let value;
  try { value = JSON.parse(text); }
  catch (error) { throw new Error(`Invalid backup file ${name}`, { cause: error }); }
  if (!valid(value)) throw new Error(`Unexpected data in backup file ${name}`);
  return value;
}

export function readLegacyData(dataDir) {
  return {
    state: readJSON(dataDir, 'list.json', value => object(value) &&
      (value.items == null || records(value.items)) && (value.plan == null || object(value.plan)), null),
    recipes: readJSON(dataDir, 'recipes.json', records, []),
    devices: readJSON(dataDir, 'devices.json', object, {}),
    documents: Object.fromEntries(DOCUMENTS.map(key => [key, readJSON(dataDir, key + '.json', object, null)])),
    jobs: readJSON(dataDir, 'import-jobs.json', jobRecords, [])
  };
}

const schema = `
  CREATE TABLE documents (
    key TEXT PRIMARY KEY NOT NULL,
    payload TEXT NOT NULL CHECK (json_valid(payload))
  ) STRICT;
  CREATE TABLE shopping_items (
    id TEXT PRIMARY KEY NOT NULL,
    position INTEGER NOT NULL,
    payload TEXT NOT NULL CHECK (json_valid(payload))
  ) STRICT;
  CREATE TABLE meal_plan (
    date TEXT PRIMARY KEY NOT NULL,
    payload TEXT NOT NULL CHECK (json_valid(payload))
  ) STRICT;
  CREATE TABLE recipes (
    id TEXT PRIMARY KEY NOT NULL,
    position INTEGER NOT NULL,
    payload TEXT NOT NULL CHECK (json_valid(payload))
  ) STRICT;
  CREATE TABLE devices (
    id TEXT PRIMARY KEY NOT NULL,
    key_hash TEXT NOT NULL
  ) STRICT;
  CREATE TABLE import_jobs (
    sequence INTEGER PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    url TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'done', 'failed')),
    stage TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    finished_at INTEGER,
    result TEXT CHECK (result IS NULL OR json_valid(result)),
    error TEXT,
    error_status INTEGER,
    CHECK ((status IN ('queued', 'running') AND finished_at IS NULL) OR
           (status IN ('done', 'failed') AND finished_at IS NOT NULL))
  ) STRICT;
  CREATE INDEX import_jobs_status ON import_jobs(status, sequence);
`;

function unpackJob(row) {
  return { ...row, result: row.result === null ? null : JSON.parse(row.result) };
}

export function openStorage(dataDir, { readOnly = false, initialData } = {}) {
  const file = path.join(dataDir, DATABASE_FILE);
  if (!readOnly) {
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    if (!existsSync(file)) closeSync(openSync(file, 'a', 0o600));
    chmodSync(file, 0o600);
  }
  const database = new DatabaseSync(file, { readOnly });

  function transaction(run, begin = 'BEGIN IMMEDIATE') {
    database.exec(begin);
    try {
      const result = run();
      database.exec('COMMIT');
      return result;
    } catch (error) {
      try { database.exec('ROLLBACK'); } catch {}
      throw error;
    }
  }

  let statements;
  try {
    database.exec('PRAGMA busy_timeout = 5000');
    if (!readOnly) {
      database.exec('PRAGMA journal_mode = DELETE; PRAGMA synchronous = FULL;');
      transaction(() => {
        const version = database.prepare('PRAGMA user_version').get().user_version;
        if (version === SCHEMA_VERSION) return;
        if (version !== 0) throw new Error(`Unsupported ReelMeal database schema ${version}`);
        const data = initialData || readLegacyData(dataDir);
        database.exec(schema);
        const initial = prepare();
        if (data.state) writeState(initial, data.state);
        writeRecords(initial.clearRecipes, initial.insertRecipe, data.recipes);
        for (const [id, key] of Object.entries(data.devices)) initial.insertDevice.run(id, key);
        for (const [key, value] of Object.entries(data.documents)) {
          if (value !== null) initial.putDocument.run(key, JSON.stringify(value));
        }
        for (const job of data.jobs) {
          initial.insertJob.run(job.id, job.url, job.status, job.stage, job.created_at, job.finished_at ?? null,
            job.result == null ? null : JSON.stringify(job.result), job.error ?? null, job.error_status ?? null);
        }
        database.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
      });
    } else if (database.prepare('PRAGMA user_version').get().user_version !== SCHEMA_VERSION) {
      throw new Error('Unsupported ReelMeal database schema');
    }
    statements = prepare();
  } catch (error) {
    database.close();
    throw error;
  }

  function prepare() {
    return Object.fromEntries(Object.entries({
      getDocument: 'SELECT payload FROM documents WHERE key = ?',
      putDocument: 'INSERT INTO documents (key, payload) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET payload = excluded.payload',
      getItems: 'SELECT payload FROM shopping_items ORDER BY position',
      clearItems: 'DELETE FROM shopping_items',
      insertItem: 'INSERT INTO shopping_items (id, position, payload) VALUES (?, ?, ?)',
      getPlan: 'SELECT date, payload FROM meal_plan ORDER BY date',
      clearPlan: 'DELETE FROM meal_plan',
      insertMeal: 'INSERT INTO meal_plan (date, payload) VALUES (?, ?)',
      getRecipes: 'SELECT payload FROM recipes ORDER BY position',
      clearRecipes: 'DELETE FROM recipes',
      insertRecipe: 'INSERT INTO recipes (id, position, payload) VALUES (?, ?, ?)',
      getDevice: 'SELECT key_hash FROM devices WHERE id = ?',
      getDevices: 'SELECT id, key_hash FROM devices',
      insertDevice: 'INSERT INTO devices (id, key_hash) VALUES (?, ?) ON CONFLICT(id) DO NOTHING',
      countPending: "SELECT count(*) AS count FROM import_jobs WHERE status IN ('queued', 'running')",
      insertJob: 'INSERT INTO import_jobs (id, url, status, stage, created_at, finished_at, result, error, error_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      nextJob: "SELECT * FROM import_jobs WHERE status = 'queued' ORDER BY sequence LIMIT 1",
      startJob: "UPDATE import_jobs SET status = 'running' WHERE id = ?",
      job: 'SELECT * FROM import_jobs WHERE id = ? AND (finished_at IS NULL OR finished_at > ?)',
      jobs: 'SELECT * FROM import_jobs WHERE finished_at IS NULL OR finished_at > ? ORDER BY sequence',
      results: "SELECT result FROM import_jobs WHERE status = 'done' AND finished_at > ?",
      recoverJobs: "UPDATE import_jobs SET status = 'queued', stage = ? WHERE status = 'running'",
      updateStage: "UPDATE import_jobs SET stage = ? WHERE id = ? AND status = 'running'",
      finishJob: "UPDATE import_jobs SET status = ?, finished_at = ?, result = ?, error = ?, error_status = ? WHERE id = ? AND status = 'running'",
      pruneJobs: 'DELETE FROM import_jobs WHERE finished_at <= ?'
    }).map(([name, sql]) => [name, database.prepare(sql)]));
  }

  function writeRecords(clear, insert, rows) {
    clear.run();
    rows.forEach((value, position) => insert.run(value.id, position, JSON.stringify(value)));
  }

  function writeState(sql, { items = [], plan = {}, ...meta }) {
    sql.putDocument.run('state', JSON.stringify(meta));
    writeRecords(sql.clearItems, sql.insertItem, items);
    sql.clearPlan.run();
    for (const [date, meal] of Object.entries(plan)) sql.insertMeal.run(date, JSON.stringify(meal));
  }

  function getDocument(key, fallback = null) {
    const row = statements.getDocument.get(key);
    return row ? JSON.parse(row.payload) : fallback;
  }

  const getRecipes = () => statements.getRecipes.all().map(row => JSON.parse(row.payload));
  function getState() {
    const meta = getDocument('state');
    if (!meta) return null;
    return {
      ...meta,
      items: statements.getItems.all().map(row => JSON.parse(row.payload)),
      plan: Object.fromEntries(statements.getPlan.all().map(row => [row.date, JSON.parse(row.payload)]))
    };
  }

  function snapshot() {
    return transaction(() => ({
      state: getState(),
      recipes: getRecipes(),
      devices: Object.fromEntries(statements.getDevices.all().map(row => [row.id, row.key_hash])),
      documents: Object.fromEntries(DOCUMENTS.map(key => [key, getDocument(key)])),
      jobs: statements.jobs.all(Date.now() - JOB_TTL).map(unpackJob)
    }), 'BEGIN');
  }

  return {
    close: () => database.close(),
    getDocument, setDocument: (key, value) => statements.putDocument.run(key, JSON.stringify(value)),
    getState, saveState: state => transaction(() => writeState(statements, state)),
    getRecipes, saveRecipes: recipes => transaction(() => writeRecords(statements.clearRecipes, statements.insertRecipe, recipes)),
    deviceKey: id => statements.getDevice.get(id)?.key_hash,
    registerDevice: (id, key) => statements.insertDevice.run(id, key),
    snapshot,
    enqueue: (jobs, stage, maxPending) => transaction(() => {
      if (statements.countPending.get().count + jobs.length > maxPending) return false;
      const now = Date.now();
      for (const { id, url } of jobs) statements.insertJob.run(id, url, 'queued', stage, now, null, null, null, null);
      return true;
    }),
    nextJob: () => transaction(() => {
      const row = statements.nextJob.get();
      if (row) statements.startJob.run(row.id);
      return row;
    }),
    job: id => {
      const row = statements.job.get(id, Date.now() - JOB_TTL);
      return row && unpackJob(row);
    },
    importResults: () => statements.results.all(Date.now() - JOB_TTL).map(row => JSON.parse(row.result)),
    recoverJobs: stage => statements.recoverJobs.run(stage),
    updateJobStage: (id, stage) => statements.updateStage.run(stage, id),
    finishJob: (id, { result = null, error = null, status = null }) => statements.finishJob.run(
      error ? 'failed' : 'done', Date.now(), result === null ? null : JSON.stringify(result), error, status, id),
    pruneJobs: () => statements.pruneJobs.run(Date.now() - JOB_TTL)
  };
}
