const fs = require('fs').promises;
const https = require('https');
const path = require('path');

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

module.exports = { parseDriveFolderLink, checkDrivePage, checkLocalFolder, readConfig, writeConfig };
