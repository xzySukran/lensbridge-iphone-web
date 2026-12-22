#!/usr/bin/env node
// npm run version:set -- 1.1.0   -> updates VERSION, package.json and js/config.js together
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const v = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(v || '')) { console.error('usage: set-version x.y.z'); process.exit(1); }
writeFileSync(join(root, 'VERSION'), `${v}\n`);
const pkgPath = join(root, 'package.json');
const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
pkg.version = v;
writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
const cfgPath = join(root, 'public', 'js', 'config.js');
writeFileSync(cfgPath, readFileSync(cfgPath, 'utf8').replace(/APP_VERSION = '[^']*'/, `APP_VERSION = '${v}'`));
console.log(`iphone-web -> ${v}`);
