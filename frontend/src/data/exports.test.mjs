import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('the mock offers exactly the functions the real data layer offers', async () => {
  const names = async (file) => {
    const source = await readFile(new URL(file, import.meta.url), 'utf8');
    return [...source.matchAll(/^export (?:async )?(?:const|function|class) (\w+)/gm)].map((match) => match[1]).concat(/export \{ ApiError \}/.test(source) ? 'ApiError' : []).sort();
  };
  assert.deepEqual(await names('./mock.js'), await names('./index.js'));
});
