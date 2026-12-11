import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = path.resolve(import.meta.dirname, '..');

function readPngDimensions(filePath) {
  const buf = fs.readFileSync(filePath);
  const pngSig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  assert.ok(buf.subarray(0, 8).equals(pngSig), `${filePath} must have a valid PNG signature`);
  assert.equal(buf.subarray(12, 16).toString('ascii'), 'IHDR');
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

test('manifest.webmanifest is valid and all referenced icons exist with expected dimensions', () => {
  const manifestPath = path.join(rootDir, 'manifest.webmanifest');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  assert.equal(manifest.short_name, 'MyMoney');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.scope, './');
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 3);

  for (const icon of manifest.icons) {
    const iconPath = path.join(rootDir, icon.src.replace(/^\.\//, ''));
    assert.ok(fs.existsSync(iconPath), `Missing icon file: ${icon.src}`);
    if (icon.type === 'image/png') {
      const [expectedW, expectedH] = icon.sizes.split('x').map(Number);
      const dims = readPngDimensions(iconPath);
      assert.equal(dims.width, expectedW);
      assert.equal(dims.height, expectedH);
    }
  }

  const appleDims = readPngDimensions(path.join(rootDir, 'icons/apple-touch-icon.png'));
  assert.equal(appleDims.width, 180);
  assert.equal(appleDims.height, 180);
});

test('sw.js precache assets all exist in the repository', () => {
  const swSource = fs.readFileSync(path.join(rootDir, 'sw.js'), 'utf8');
  const match = swSource.match(/const PRECACHE_ASSETS = \[([\s\S]*?)\];/);
  assert.ok(match, 'PRECACHE_ASSETS array should exist in sw.js');

  const entries = [...match[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.ok(entries.includes('./index.html'));
  assert.ok(entries.includes('./manifest.webmanifest'));

  for (const entry of entries) {
    if (entry === './') continue;
    const target = path.join(rootDir, entry.replace(/^\.\//, ''));
    assert.ok(fs.existsSync(target), `Missing precached asset: ${entry}`);
  }
});

test('index.html links manifest, apple-touch-icon, and PWA meta tags', () => {
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  assert.match(html, /<link\s+rel="manifest"\s+href="\.\/manifest\.webmanifest"/);
  assert.match(html, /<link\s+rel="apple-touch-icon"\s+sizes="180x180"\s+href="\.\/icons\/apple-touch-icon\.png"/);
  assert.match(html, /<meta\s+name="theme-color"\s+content="#faf6ef"/);
});

test('sw.js precaches every module in src/ (files are served from the cache first)', () => {
  const swSource = fs.readFileSync(path.join(rootDir, 'sw.js'), 'utf8');
  for (const file of fs.readdirSync(path.join(rootDir, 'src')).filter((f) => f.endsWith('.js'))) {
    assert.ok(swSource.includes(`'./src/${file}'`), `sw.js should precache ./src/${file}`);
  }
});
