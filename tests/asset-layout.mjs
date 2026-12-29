import assert from 'node:assert/strict';
import {readdir, readFile, stat} from 'node:fs/promises';
import {basename} from 'node:path';
import test from 'node:test';
import {assetPath} from '../server/assets.mjs';

const root = new URL('../', import.meta.url);

test('each browser file maps back to its source by public filename', async () => {
  for (const dir of ['src', 'public']) {
    for (const file of await readdir(new URL(dir + '/', root), {recursive:true})) {
      if (!/\.(js|html|css|ico|png|svg)$/.test(file) || file.startsWith('features/data/query/')) continue;
      assert.equal(assetPath(basename(file)), dir + '/' + file);
    }
  }
});

test('workspace scripts and styles resolve on disk', async () => {
  const html = await readFile(new URL('index.html', root), 'utf8');
  const assets = [...html.matchAll(/(?:src|href)="\/?([\w/.-]+\.(?:js|css))"/g)];
  assert.ok(assets.length);
  for (const [, name] of assets) {
    assert.ok((await stat(new URL(assetPath(name), root))).isFile(), name);
  }
});
