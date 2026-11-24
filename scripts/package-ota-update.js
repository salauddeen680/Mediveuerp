import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDirectory = path.join(projectRoot, 'dist');
const publicDirectory = path.join(projectRoot, 'public');
const bundleUrl = 'https://www.mediveu.site/app-bundle.zip';
const apkUrl = 'https://www.mediveu.site/mediveu.apk';
const githubRunNumber = process.env.GITHUB_RUN_NUMBER;
const githubRunAttempt = Number.parseInt(process.env.GITHUB_RUN_ATTEMPT || '1', 10);
const latestApkVersion = githubRunNumber
  ? Number.parseInt(githubRunNumber, 10) * 100 + githubRunAttempt
  : Math.floor((Date.now() - 1577836800000) / 1000);

function timestampVersion(date = new Date()) {
  const iso = date.toISOString();
  const datePart = iso.slice(0, 10).replaceAll('-', '');
  const timePart = iso.slice(11, 19).replaceAll(':', '');
  const milliseconds = iso.slice(20, 23);
  return `${datePart}.${timePart}.${milliseconds}`;
}

async function addDirectoryToZip(zip, directory, relativeDirectory = '') {
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    const relativePath = path.posix.join(relativeDirectory, entry.name);
    if (
      path.posix.basename(relativePath) === 'app-bundle.zip'
      || path.posix.basename(relativePath) === 'app-version.json'
      || /\.(?:apk|aab)$/i.test(path.posix.basename(relativePath))
    ) continue;
    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      await addDirectoryToZip(zip, absolutePath, relativePath);
    } else if (entry.isFile()) {
      zip.file(relativePath, await readFile(absolutePath));
    }
  }
}

const indexPath = path.join(distDirectory, 'index.html');
await readFile(indexPath);

const version = timestampVersion();
const versionManifest = JSON.stringify({ webVersion: version, version, bundleUrl, latestApkVersion, apkUrl }, null, 2);
const zip = new JSZip();
await addDirectoryToZip(zip, distDirectory);
const bundle = await zip.generateAsync({
  type: 'nodebuffer',
  compression: 'DEFLATE',
  compressionOptions: { level: 9 },
});

await Promise.all([
  writeFile(path.join(publicDirectory, 'app-bundle.zip'), bundle),
  writeFile(path.join(publicDirectory, 'app-version.json'), versionManifest),
  writeFile(path.join(distDirectory, 'app-bundle.zip'), bundle),
  writeFile(path.join(distDirectory, 'app-version.json'), versionManifest),
]);

console.log(`Packaged OTA bundle ${version} (${bundle.length} bytes)`);
