const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');
const { mkdir, mkdtemp, readFile, rm, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { checkDrivePage, checkLocalFolder, parseDriveFolderLink, readConfig, writeConfig, isPackFileName } = require('./shared-mods');
const { listSharedJars, readPublicFolderEntries, stageJar } = require('./shared-mods');

test('accepte les JAR de mods et les ZIP de shaderpacks', () => {
  assert.equal(isPackFileName('example.jar'), true);
  assert.equal(isPackFileName('shader.zip'), true);
  assert.equal(isPackFileName('../shader.zip'), false);
  assert.equal(isPackFileName('config.json'), false);
});
const { findVersionConflicts, findDriveVersionConflicts } = require('./sync-drive');

test('repere deux versions d’un même JAR entre le profil et Drive', () => {
  const plan = { uploads: [{ fileID: -1, fileName: 'example.jar', sha1: 'a'.repeat(40), path: 'C:/profile/mods/example.jar' }] };
  const conflicts = findVersionConflicts(plan, [
    { id: 'drive-1', name: 'example.jar', sha1Checksum: 'b'.repeat(40), authenticated: true },
    { id: 'drive-2', name: 'other.jar', sha1Checksum: 'c'.repeat(40), authenticated: true },
  ]);
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].remote.id, 'drive-1');
  assert.equal(conflicts[0].local.path, 'C:/profile/mods/example.jar');
});

test('calcule l’empreinte des fichiers Drive publics avant de comparer', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'drive-conflict-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const local = path.join(dir, 'example.jar');
  const remote = path.join(dir, 'remote.jar');
  await writeFile(local, 'local');
  await writeFile(remote, 'drive');
  const localSha = crypto.createHash('sha1').update('local').digest('hex');
  const conflicts = await findDriveVersionConflicts(
    { uploads: [{ fileID: -1, fileName: 'example.jar', sha1: localSha, path: local }] },
    [{ name: 'example.jar', source: remote }], dir, null,
  );
  assert.equal(conflicts.length, 1);
  assert.match(conflicts[0].remote.sha1Checksum, /^[\da-f]{40}$/);
});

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

test('lit le dossier public en ignorant les liens et noms qui ne désignent pas un JAR Drive', () => {
  const row = (url, name) => `<a href="${url}"><div class="flip-entry-title">${name}</div></a>`;
  const entries = readPublicFolderEntries(`<div class="flip-entries">${[
    row('https://drive.google.com/file/d/jar-1/view?usp=drive_web&amp;resourcekey=0-abc', 'A &amp; B.jar'),
    row('https://drive.google.com/file/d/jar-2/view', '..&#47;evil.jar'),
    row('https://drive.google.com.evil.example/file/d/jar-3/view', 'third.jar'),
    row('https://drive.google.com/file/d/config/view', 'settings.toml'),
    row('https://drive.google.com/drive/folders/nested', 'mods'),
  ].join('')}</div>`);
  assert.deepEqual(entries.map((entry) => entry.name), ['A & B.jar', 'mods']);
  assert.equal(entries[0].download.searchParams.get('id'), 'jar-1');
  assert.equal(entries[0].download.searchParams.get('resourcekey'), '0-abc');
  assert.equal(entries[1].folder.pathname, '/drive/folders/nested');
  assert.deepEqual(readPublicFolderEntries('<div class="flip-entries"></div>'), []);
  assert.throws(() => readPublicFolderEntries('<title>Sign in</title>'), /liste publique/);
});

test('propose seulement les JAR manquants et prépare uniquement les fichiers choisis', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'shared-import-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const drive = path.join(dir, 'drive');
  const nested = path.join(drive, 'mods');
  const installed = path.join(dir, 'profile', 'mods');
  const staging = path.join(dir, 'staging');
  await Promise.all([nested, installed, staging].map((p) => mkdir(p, { recursive: true })));
  await Promise.all([
    writeFile(path.join(drive, 'already.jar'), 'other version'),
    writeFile(path.join(installed, 'ALREADY.jar.disabled'), 'installed version'),
    writeFile(path.join(drive, 'first.jar'), 'first'),
    writeFile(path.join(nested, 'second.jar'), 'second'),
    writeFile(path.join(nested, 'settings.toml'), 'private config'),
  ]);
  const files = await listSharedJars({ localPath: drive }, installed);
  assert.deepEqual(files.map((file) => file.name), ['first.jar', 'second.jar']);
  await stageJar(files[1], staging);
  assert.equal(await readFile(path.join(staging, 'second.jar'), 'utf8'), 'second');
  await assert.rejects(readFile(path.join(staging, 'first.jar')), { code: 'ENOENT' });
});
