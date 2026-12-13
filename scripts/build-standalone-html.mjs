#!/usr/bin/env node
/**
 * Bundles Vite's dist/ build into a single self-contained offline HTML file:
 *   dist/spire-coach-standalone.html
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT, 'dist');
const INDEX_HTML = path.join(DIST_DIR, 'index.html');
const OUT_HTML = path.join(DIST_DIR, 'spire-coach-standalone.html');

function resolveDistAsset(href) {
  const cleaned = href.replace(/^\.\//, '').replace(/^\//, '');
  return path.join(DIST_DIR, cleaned);
}

function main() {
  if (!fs.existsSync(INDEX_HTML)) {
    throw new Error('dist/index.html not found. Run `npm run build` first.');
  }

  let html = fs.readFileSync(INDEX_HTML, 'utf8');

  // Inline local stylesheets
  html = html.replace(
    /<link\b[^>]*rel=["']stylesheet["'][^>]*href=["']([^"']+)["'][^>]*\/?>/gi,
    (match, href) => {
      if (/^https?:\/\//i.test(href)) return match;
      const assetPath = resolveDistAsset(href);
      if (!fs.existsSync(assetPath)) return match;
      const css = fs.readFileSync(assetPath, 'utf8');
      return `<style>\n${css}\n</style>`;
    },
  );

  // Also handle reversed attribute order (href before rel)
  html = html.replace(
    /<link\b[^>]*href=["']([^"']+)["'][^>]*rel=["']stylesheet["'][^>]*\/?>/gi,
    (match, href) => {
      if (/^https?:\/\//i.test(href)) return match;
      const assetPath = resolveDistAsset(href);
      if (!fs.existsSync(assetPath)) return match;
      const css = fs.readFileSync(assetPath, 'utf8');
      return `<style>\n${css}\n</style>`;
    },
  );

  // Remove modulepreload hints for local assets since scripts are being inlined
  html = html.replace(/<link\b[^>]*rel=["']modulepreload["'][^>]*\/?>/gi, '');

  // Inline local module scripts
  html = html.replace(
    /<script\b([^>]*?)src=["']([^"']+)["']([^>]*)><\/script>/gi,
    (match, before, src, after) => {
      if (/^https?:\/\//i.test(src)) return match;
      const assetPath = resolveDistAsset(src);
      if (!fs.existsSync(assetPath)) return match;
      const js = fs.readFileSync(assetPath, 'utf8').replace(/<\/script>/gi, '<\\/script>');
      const attrs = `${before} ${after}`.replace(/\bcrossorigin\b/gi, '').trim();
      return `<script ${attrs}>\n${js}\n</script>`;
    },
  );

  fs.writeFileSync(OUT_HTML, html, 'utf8');
  const sizeKb = (fs.statSync(OUT_HTML).size / 1024).toFixed(1);
  console.log(`Built standalone offline bundle: ${OUT_HTML} (${sizeKb} KB)`);
}

main();
