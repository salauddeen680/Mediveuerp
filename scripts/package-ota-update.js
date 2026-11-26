import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDirectory = path.join(projectRoot, 'dist');
const publicDirectory = path.join(projectRoot, 'public');
const bundleUrl = 'https://www.mediveu.site/app-bundle.zip';
const apkUrl = 'https://www.mediveu.site/mediveu.apk';
const packageManifest = JSON.parse(await readFile(path.join(projectRoot, 'package.json'), 'utf8'));
const nativeVersion = packageManifest.version;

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

const versionManifest = JSON.stringify({
  version: nativeVersion,
  webVersion: nativeVersion,
  minNativeVersion: nativeVersion,
  requiresNativeApkUpdate: false,
  bundleUrl,
  apkUrl,
}, null, 2);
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

console.log(`Packaged OTA bundle ${nativeVersion} (${bundle.length} bytes)`);
