const fs = require('fs').promises;
const https = require('https');
const path = require('path');
const { createWriteStream } = require('fs');
const { Transform } = require('stream');
const { pipeline } = require('stream/promises');

function parseDriveFolderLink(value) {
  let url;
  try { url = new URL(value.trim()); } catch { return null; }
  if (url.protocol !== 'https:' || url.host !== 'drive.google.com' || url.username || url.password) return null;
  const folder = /^\/drive\/(?:u\/\d+\/)?folders\/([\w-]+)\/?$/.exec(url.pathname);
  if (!folder) return null;
  const link = new URL(`https://drive.google.com/drive/folders/${folder[1]}`);
  const resourceKey = url.searchParams.get('resourcekey');
  if (resourceKey) link.searchParams.set('resourcekey', resourceKey);
  return link;
}

function checkDrivePage(link, request = https.request) {
  return new Promise((resolve) => {
    const req = request(link, { method: 'GET' }, (res) => {
      res.destroy(); // Seuls le statut et les en-têtes sont utilisés.
      const code = res.statusCode;
      const location = res.headers.location;
      let destination;
      try { if (location) destination = new URL(location, link); } catch { /* redirection inconnue */ }
      if (code >= 200 && code < 300) return resolve('reachable');
      if ([401, 403].includes(code) || (code >= 300 && code < 400 && destination?.hostname === 'accounts.google.com')) {
        return resolve('restricted');
      }
      if (code === 404 || code === 410) return resolve('missing');
      return resolve('unavailable');
    });
    const timer = setTimeout(() => {
      req.destroy();
      resolve('unavailable');
    }, 8000);
    req.once('close', () => clearTimeout(timer));
    req.once('error', () => resolve('unavailable'));
    req.end();
  });
}

async function checkLocalFolder(localPath) {
  if (typeof localPath !== 'string' || !path.isAbsolute(localPath)) return false;
  let timer;
  const check = fs.opendir(localPath).then(async (dir) => {
    try { await dir.read(); return true; } finally { await dir.close(); }
  }).catch(() => false);
  try {
    return await Promise.race([check, new Promise((resolve) => { timer = setTimeout(() => resolve(false), 8000); })]);
  } finally { clearTimeout(timer); }
}

function configPath(repo) {
  return path.join(repo, '.mp', 'shared-mods.json');
}

async function readConfig(repo) {
  try {
    return JSON.parse(await fs.readFile(configPath(repo), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw new Error('Le réglage du dossier partagé est illisible. Reconfigure-le dans CurseForge Mod Manager.');
  }
}

async function writeConfig(repo, config) {
  const file = configPath(repo);
  if (!config) {
    await fs.rm(file, { force: true });
    return;
  }
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${require('crypto').randomUUID()}.tmp`;
  try {
    await fs.writeFile(temp, JSON.stringify(config, null, 2), { flag: 'wx' });
    await fs.rename(temp, file);
  } finally { await fs.rm(temp, { force: true }); }
}

function isJarName(name) {
  return /^.{1,235}\.jar$/i.test(name)
    && !/[<>:"/\\|?*\x00-\x1f]/.test(name)
    && !/^(?:con|prn|aux|nul|com[1-9\u00b9\u00b2\u00b3]|lpt[1-9\u00b9\u00b2\u00b3])\./i.test(name);
}

function isPackFileName(name) {
  return /^.{1,235}\.(?:jar|zip)$/i.test(name)
    && !/[<>:"/\\|?*\x00-\x1f]/.test(name)
    && !/^(?:con|prn|aux|nul|com[1-9\u00b9\u00b2\u00b3]|lpt[1-9\u00b9\u00b2\u00b3])\./i.test(name);
}

function decodeHtml(text) {
  const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
  return text.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (whole, entity) => {
    if (entity[0] !== '#') return named[entity.toLowerCase()] ?? whole;
    const hex = entity[1].toLowerCase() === 'x';
    const value = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
    return value <= 0x10ffff ? String.fromCodePoint(value) : whole;
  });
}

function readPublicFolderEntries(html) {
  if (!/<div\b[^>]*\bclass="flip-entries"/i.test(html)) {
    throw new Error('Google Drive ne fournit pas la liste publique de ce dossier. Associe-le dans Google Drive pour ordinateur.');
  }
  const entries = [];
  for (const [, href, title] of html.matchAll(/<a\b[^>]*\bhref="([^"]*)"[^>]*>((?:(?!<\/a>).)*)<\/a>/gis)) {
    const found = /<div\b[^>]*\bclass="flip-entry-title"[^>]*>([^<]*)<\/div>/i.exec(title);
    if (!found) continue;
    const name = decodeHtml(found[1]);
    let url;
    try { url = new URL(decodeHtml(href), 'https://drive.google.com'); } catch { continue; }
    if (name.toLowerCase() === 'mods') {
      const folder = parseDriveFolderLink(url.href);
      if (folder) entries.push({ name, folder });
    } else if (isJarName(name) && url.origin === 'https://drive.google.com') {
      const file = /^\/file\/d\/([\w-]+)(?:\/|$)/.exec(url.pathname);
      if (!file) continue;
      const download = new URL('https://drive.usercontent.google.com/download');
      download.searchParams.set('id', file[1]);
      download.searchParams.set('export', 'download');
      const resourceKey = url.searchParams.get('resourcekey');
      if (resourceKey) download.searchParams.set('resourcekey', resourceKey);
      entries.push({ name, id: file[1], download });
    }
  }
  if (!entries.length && /id="entry-[\w-]+"/.test(html) && !/class="flip-entry-title"/.test(html)) {
    throw new Error('La liste du dossier Google Drive a changé de format. Associe le dossier dans Google Drive pour ordinateur.');
  }
  return entries;
}

function googleResponse(url, timeout, hops = 0) {
  const allowed = ['drive.google.com', 'drive.usercontent.google.com'];
  if (url.protocol !== 'https:' || url.port || url.username || url.password
      || !(allowed.includes(url.hostname) || url.hostname.endsWith('.googleusercontent.com')) || hops > 4) {
    return Promise.reject(new Error('Google Drive a renvoyé une adresse de téléchargement inattendue.'));
  }
  return new Promise((resolve, reject) => {
    const req = https.get(url, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        try { return resolve(googleResponse(new URL(res.headers.location, url), timeout, hops + 1)); }
        catch (error) { return reject(error); }
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`Google Drive ne permet pas la lecture (HTTP ${res.statusCode}). Associe le dossier dans Google Drive pour ordinateur.`));
      }
      resolve(res);
    });
    const timer = setTimeout(() => req.destroy(new Error('Google Drive met trop longtemps à répondre.')), timeout);
    req.once('close', () => clearTimeout(timer));
    req.once('error', reject);
  });
}

async function publicEntries(link) {
  const view = new URL('https://drive.google.com/embeddedfolderview');
  view.searchParams.set('id', link.pathname.split('/').pop());
  const key = link.searchParams.get('resourcekey');
  if (key) view.searchParams.set('resourcekey', key);
  const res = await googleResponse(view, 10000);
  let html = '';
  res.setEncoding('utf8');
  for await (const part of res) {
    html += part;
    if (html.length > 2 * 1024 * 1024) throw new Error('Le dossier Google Drive contient trop de fichiers.');
  }
  return readPublicFolderEntries(html);
}

async function listSharedJars(config, modsDir) {
  const localNames = modsDir ? await fs.readdir(modsDir).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
    return [];
  }) : [];
  const installed = new Set(localNames.map((name) => name.replace(/\.disabled$/i, '').toLowerCase()));
  let files;
  if (await checkLocalFolder(config.localPath)) {
    files = [];
    for (const dir of [config.localPath, path.join(config.localPath, 'mods')]) {
      const children = await fs.readdir(dir, { withFileTypes: true }).catch((error) => {
        if (!['ENOENT', 'ENOTDIR'].includes(error.code)) throw error;
        return [];
      });
      files.push(...children.filter((child) => child.isFile() && isJarName(child.name))
        .map((child) => ({ name: child.name, source: path.join(dir, child.name) })));
    }
  } else {
    const link = parseDriveFolderLink(config.url || '');
    if (!link) throw new Error('Configure un lien de dossier Google Drive valide.');
    const entries = await publicEntries(link);
    const modsFolder = entries.find((entry) => entry.folder);
    files = entries.filter((entry) => entry.download);
    if (modsFolder) files.push(...(await publicEntries(modsFolder.folder)).filter((entry) => entry.download));
  }
  const unique = new Map();
  for (const file of files) {
    const key = file.name.toLowerCase();
    if (!installed.has(key) && !unique.has(key)) unique.set(key, file);
  }
  return [...unique.values()].sort((a, b) => a.name.localeCompare(b.name));
}

async function stageJar(file, directory, targetName = file.name) {
  if (!isPackFileName(file.name) || !isPackFileName(targetName)) throw new Error('Nom de mod invalide.');
  const target = path.join(directory, targetName);
  if (file.source) {
    await fs.copyFile(file.source, target, require('fs').constants.COPYFILE_EXCL);
    return;
  }
  const response = await googleResponse(file.download, 120000);
  if (/text\/html/i.test(response.headers['content-type'] || '')) {
    response.destroy();
    throw new Error(`Téléchargement de ${file.name} bloqué par Google Drive. Utilise le dossier dans Google Drive pour ordinateur.`);
  }
  let bytes = 0;
  const limit = new Transform({
    transform(chunk, _encoding, done) {
      bytes += chunk.length;
      if (bytes > 256 * 1024 * 1024) done(new Error(`${file.name} dépasse 256 Mo.`));
      else done(null, chunk);
    },
  });
  await pipeline(response, limit, createWriteStream(target, { flags: 'wx' }));
}

module.exports = {
  parseDriveFolderLink, checkDrivePage, checkLocalFolder, readConfig, writeConfig,
  readPublicFolderEntries, listSharedJars, stageJar, isJarName, isPackFileName,
};
