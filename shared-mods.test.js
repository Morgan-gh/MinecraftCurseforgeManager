const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { checkDrivePage, checkLocalFolder, parseDriveFolderLink, readConfig, writeConfig } = require('./shared-mods');

test('accepte les liens de dossiers Drive et conserve la clé de partage', () => {
  const link = parseDriveFolderLink('https://drive.google.com/drive/u/1/folders/abc_123?usp=sharing&resourcekey=0-xyz');
  assert.equal(link.href, 'https://drive.google.com/drive/folders/abc_123?resourcekey=0-xyz');
  for (const invalid of [
    'https://drive.google.com/file/d/abc/view',
    'https://drive.google.com.example.com/drive/folders/abc',
    'https://user@drive.google.com/drive/folders/abc',
    'http://drive.google.com/drive/folders/abc',
  ]) assert.equal(parseDriveFolderLink(invalid), null);
});

test('distingue réponse Drive, authentification, dossier introuvable et panne réseau', async () => {
  const link = parseDriveFolderLink('https://drive.google.com/drive/folders/abc');
  for (const [statusCode, location, expected] of [
    [200, undefined, 'reachable'],
    [302, 'https://accounts.google.com/ServiceLogin', 'restricted'],
    [403, undefined, 'restricted'],
    [404, undefined, 'missing'],
    [503, undefined, 'unavailable'],
    [null, undefined, 'unavailable'],
  ]) {
    const request = (url, options, onResponse) => {
      const req = new EventEmitter();
      req.end = () => {
        if (statusCode === null) req.emit('error', new Error('offline'));
        else onResponse({ statusCode, headers: { location }, destroy() {} });
        req.emit('close');
      };
      return req;
    };
    assert.equal(await checkDrivePage(link, request), expected);
  }
});

test('garde la configuration par modpack et vérifie la lecture du dossier', async (t) => {
  const repo = await mkdtemp(path.join(tmpdir(), 'shared-mods-test-'));
  t.after(() => rm(repo, { recursive: true, force: true }));
  const config = { url: 'https://drive.google.com/drive/folders/abc', localPath: repo };
  assert.equal(await readConfig(repo), null);
  await writeConfig(repo, config);
  assert.deepEqual(await readConfig(repo), config);
  await writeConfig(repo, { ...config, url: 'https://drive.google.com/drive/folders/xyz' });
  assert.equal((await readConfig(repo)).url, 'https://drive.google.com/drive/folders/xyz');
  assert.equal(await checkLocalFolder(repo), true);
  assert.equal(await checkLocalFolder(path.join(repo, 'absent')), false);
  assert.equal(await checkLocalFolder(path.join(repo, '.mp', 'shared-mods.json')), false);
  await writeConfig(repo, null);
  assert.equal(await readConfig(repo), null);
});
