// Usage: node tools/preview_shots.mjs <outdir>
// Builds the UI with a mocked @forge/bridge, then drives it in headless Chrome and takes screenshots.
import { build } from 'esbuild'; import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..'); const out = path.resolve(process.argv[2] || 'scratch/shots');
const pv = path.join(root, 'scratch/preview'); fs.mkdirSync(pv, { recursive: true }); fs.mkdirSync(out, { recursive: true });
await build({ entryPoints: [path.join(root, 'static/app/src/app.js')], bundle: true, format: 'iife', outfile: path.join(pv, 'app.js'), alias: { '@forge/bridge': path.join(root, 'tools/bridge-mock.js') }, logLevel: 'error' });
for (const f of ['index.html', 'app.css']) fs.copyFileSync(path.join(root, 'static/app/src', f), path.join(pv, f));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const srv = http.createServer((q, r) => { const f = path.join(pv, q.url === '/' ? 'index.html' : q.url); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': types[path.extname(f)] }); fs.createReadStream(f).pipe(r); }).listen(8791);
const b = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
const p = await b.newPage(); await p.setViewport({ width: 1200, height: 900 }); const errs = []; p.on('pageerror', e => errs.push(e.message));
const wait = ms => new Promise(r => setTimeout(r, ms)); const shot = name => p.screenshot({ path: `${out}/${name}.png`, fullPage: true });
await p.goto('http://localhost:8791/'); await wait(300); await shot('1-empty');
await p.click('#loadSample'); await wait(300); await shot('2-loaded');
await p.click('#traceForm button'); await wait(300); await shot('3-traced');
await p.click('#start'); await wait(300); await shot('4-recall');
await p.click('#start'); await wait(300); await shot('5-duplicate-guard');
await p.click('#dataPanel summary'); await p.type('#addForm [name=fromId]', 'B-101'); await p.type('#addForm [name=toId]', 'SH-900');
await p.select('#addForm [name=toKind]', 'shipment'); await p.type('#addForm [name=toName]', 'Delivery 900'); await p.type('#addForm [name=qty]', '30');
await p.click('#addForm button'); await wait(300);
await p.type('#addForm [name=fromId]', 'SH-900'); await p.type('#addForm [name=toId]', 'C-9'); await p.select('#addForm [name=toKind]', 'customer');
await p.type('#addForm [name=toName]', 'Night Market Stall'); await p.type('#addForm [name=qty]', '30'); await p.click('#addForm button'); await wait(400);
await shot('6-judge-added-delivery');
const summary = await p.$eval('#summary', e => e.textContent);
console.log('summary after adding:', summary);
console.log(errs.length ? 'ERRORS: ' + errs.join(' | ') : 'no page errors'); await b.close(); srv.close();
