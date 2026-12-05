import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../../index.html', import.meta.url), 'utf8');
const publicSite = await readFile(new URL('../components/public/PublicSite.jsx', import.meta.url), 'utf8');
const structuredDataMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);

test('SEO structured data is valid JSON and includes application, organization and FAQ entities', () => {
  assert.ok(structuredDataMatch, 'JSON-LD script should be present');
  const structuredData = JSON.parse(structuredDataMatch[1]);
  assert.equal(structuredData['@context'], 'https://schema.org');
  const graph = structuredData['@graph'];
  assert.ok(graph.some((item) => item['@type'] === 'SoftwareApplication' && item.softwareVersion === '1.0.104'));
  assert.ok(graph.some((item) => item['@type'] === 'Organization' && item.logo === 'https://mediveu.site/logo.webp'));
  const faq = graph.find((item) => item['@type'] === 'FAQPage');
  assert.ok(faq?.mainEntity?.length >= 5);
  for (const entry of faq.mainEntity) assert.ok(publicSite.includes(entry.name), `Visible FAQ is missing: ${entry.name}`);
});

test('canonical SEO metadata and sitemap crawler files exist', async () => {
  assert.match(html, /<link rel="canonical" href="https:\/\/mediveu\.site\/"\s*\/>/);
  assert.match(html, /<noscript>[\s\S]*Master Catalog[\s\S]*Drug Register[\s\S]*Payroll[\s\S]*<\/noscript>/);
  const robots = await readFile(new URL('../../public/robots.txt', import.meta.url), 'utf8');
  const sitemap = await readFile(new URL('../../public/sitemap.xml', import.meta.url), 'utf8');
  assert.match(robots, /Sitemap: https:\/\/mediveu\.site\/sitemap\.xml/);
  assert.match(sitemap, /<loc>https:\/\/mediveu\.site\/<\/loc>/);
  assert.match(sitemap, /<lastmod>2026-12-05<\/lastmod>/);
});
