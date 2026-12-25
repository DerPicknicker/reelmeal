import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATABASE_FILE, openStorage, readLegacyData } from './storage.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const dataDir = process.env.DATA_DIR || path.join(root, 'data');
const [command, backupPath, restoredPath] = process.argv.slice(2);
const imageName = /^[a-f0-9]{16}(?:-t)?\.(?:jpg|png|webp|gif|avif)$/;

function inNewFolder(directory, write) {
  mkdirSync(path.dirname(directory), { recursive: true, mode: 0o700 });
  mkdirSync(directory, { mode: 0o700 });
  try { write(); }
  catch (error) {
    rmSync(directory, { recursive: true, force: true });
    throw error;
  }
}

function copyImages(source, target) {
  const from = path.join(source, 'images'), to = path.join(target, 'images');
  if (!existsSync(from)) return;
  mkdirSync(to, { mode: 0o700 });
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    if (!entry.isFile() || !imageName.test(entry.name)) continue;
    const dest = path.join(to, entry.name);
    copyFileSync(path.join(from, entry.name), dest);
    chmodSync(dest, 0o600);
  }
}

function writeBackup(destination) {
  if (!existsSync(path.join(dataDir, DATABASE_FILE)))
    throw new Error(`Database not found in ${dataDir} (${DATABASE_FILE})`);
  const storage = openStorage(dataDir, { readOnly: true });
  let snapshot;
  try { snapshot = storage.snapshot(); }
  finally { storage.close(); }
  const contents = {
    list: snapshot.state, recipes: snapshot.recipes, devices: snapshot.devices, ...snapshot.documents,
    'import-jobs': snapshot.jobs
  };
  inNewFolder(destination, () => {
    for (const [name, data] of Object.entries(contents)) {
      if (data !== null) writeFileSync(path.join(destination, name + '.json'), JSON.stringify(data, null, 2), { mode: 0o600 });
    }
    copyImages(dataDir, destination);
  });
}

function restoreBackup(source, destination) {
  const actualSource = !existsSync(path.join(source, 'list.json')) && !existsSync(path.join(source, 'recipes.json')) &&
    existsSync(path.join(source, 'data')) ? path.join(source, 'data') : source;
  const snapshot = readLegacyData(actualSource);
  if (!existsSync(path.join(actualSource, 'list.json')) && !existsSync(path.join(actualSource, 'recipes.json')))
    throw new Error('Backup must contain list.json or recipes.json');
  inNewFolder(destination, () => {
    copyImages(actualSource, destination);
    openStorage(destination, { initialData: snapshot }).close();
  });
}

try {
  if (!backupPath || !['import', 'export'].includes(command) || (command === 'export' && restoredPath))
    throw new Error('Usage: npm run backup -- export <new-backup-directory> | import <backup-directory> <new-data-directory>');
  if (command === 'export') {
    writeBackup(path.resolve(backupPath));
    console.log(`Backup exported to ${path.resolve(backupPath)}`);
  } else {
    const destination = path.resolve(restoredPath || dataDir);
    restoreBackup(path.resolve(backupPath), destination);
    console.log(`Backup restored to ${destination}`);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
