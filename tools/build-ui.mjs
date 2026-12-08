import { build } from 'esbuild';
import { mkdirSync, copyFileSync } from 'node:fs';

const src = 'static/app/src';
const out = 'static/app/dist';
mkdirSync(out, { recursive: true });
await build({ entryPoints: [`${src}/app.js`], bundle: true, format: 'iife', minify: true, outfile: `${out}/app.js` });
for (const f of ['index.html', 'app.css', 'icon.svg']) copyFileSync(`${src}/${f}`, `${out}/${f}`);
