import { spawn } from 'node:child_process';
import { cp, readdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const webDirectory = path.join(projectRoot, 'dist');
const stagingDirectory = path.join(projectRoot, '.android-web-staging');
const backupDirectory = path.join(projectRoot, `.dist-android-backup-${process.pid}`);
const androidAssetsDirectory = path.join(projectRoot, 'android/app/src/main/assets/public');

function isExcludedAsset(filePath) {
  const name = path.basename(filePath);
  return name.toLowerCase().endsWith('.apk') || name.toLowerCase() === 'app-bundle.zip';
}

async function listExcludedAssets(directory, relativeDirectory = '') {
  const matches = [];
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') return matches;
    throw error;
  }

  for (const entry of entries) {
    const relativePath = path.join(relativeDirectory, entry.name);
    const absolutePath = path.join(directory, entry.name);
    if (isExcludedAsset(entry.name)) {
      matches.push({ absolutePath, relativePath });
    } else if (entry.isDirectory()) {
      matches.push(...await listExcludedAssets(absolutePath, relativePath));
    }
  }
  return matches;
}

async function runCapacitorSync() {
  await new Promise((resolve, reject) => {
    const child = spawn('pnpm', ['exec', 'cap', 'sync', 'android'], {
      cwd: projectRoot,
      stdio: 'inherit',
      env: process.env,
    });
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`Capacitor sync failed${signal ? ` (${signal})` : ` with exit code ${code}`}.`));
    });
  });
}

await rm(stagingDirectory, { recursive: true, force: true });
await rm(backupDirectory, { recursive: true, force: true });
await cp(webDirectory, stagingDirectory, {
  recursive: true,
  filter: (source) => !isExcludedAsset(source),
});

let originalMoved = false;
let filteredInstalled = false;
try {
  await rename(webDirectory, backupDirectory);
  originalMoved = true;
  await rename(stagingDirectory, webDirectory);
  filteredInstalled = true;

  for (const { absolutePath } of await listExcludedAssets(androidAssetsDirectory)) {
    await rm(absolutePath, { force: true });
  }

  await runCapacitorSync();

  const copiedArtifacts = await listExcludedAssets(androidAssetsDirectory);
  if (copiedArtifacts.length) {
    throw new Error(`Forbidden web artifacts were copied into Android assets: ${copiedArtifacts.map(({ relativePath }) => relativePath).join(', ')}`);
  }
} finally {
  if (filteredInstalled) await rm(webDirectory, { recursive: true, force: true });
  if (originalMoved) await rename(backupDirectory, webDirectory);
  await rm(stagingDirectory, { recursive: true, force: true });
}
