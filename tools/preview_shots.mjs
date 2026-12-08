// Usage: node tools/preview_shots.mjs <outdir>  (builds a preview with a mocked bridge, then screenshots)
import { execSync } from 'node:child_process'; import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..'); const out = path.resolve(process.argv[2] || 'scratch/shots');
const pv = path.join(root, 'scratch/preview'); fs.mkdirSync(pv, { recursive: true }); fs.mkdirSync(out, { recursive: true });
execSync(`npx esbuild static/app/src/app.js --bundle --format=iife --alias:@forge/bridge=./tools/bridge-mock.js --outfile=${pv}/app.js`, { cwd: root, stdio: 'ignore' });
for (const f of ['index.html', 'app.css']) fs.copyFileSync(path.join(root, 'static/app/src', f), path.join(pv, f));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const srv = http.createServer((q, r) => { const f = path.join(pv, q.url === '/' ? 'index.html' : q.url); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': types[path.extname(f)] }); fs.createReadStream(f).pipe(r); }).listen(8791);
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
const p = await b.newPage(); await p.setViewport({ width: 1200, height: 900 }); const errs = []; p.on('pageerror', e => errs.push(e.message));
const wait = ms => new Promise(r => setTimeout(r, ms));
await p.goto('http://localhost:8791/'); await wait(300); await p.screenshot({ path: `${out}/1-empty.png` });
await p.click('#loadSample'); await wait(300); await p.screenshot({ path: `${out}/2-loaded.png` });
await p.type('#item', 'LOT-88'); await p.click('#traceForm button'); await wait(300); await p.screenshot({ path: `${out}/3-traced.png`, fullPage: true });
await p.click('#start'); await wait(300); await p.screenshot({ path: `${out}/4-recall.png`, fullPage: true });
console.log(errs.length ? 'ERRORS: ' + errs.join(' | ') : 'no page errors'); await b.close(); srv.close();
