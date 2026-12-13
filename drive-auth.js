const crypto = require('crypto');
const http = require('http');
const fs = require('fs');
const { pipeline } = require('stream/promises');
const { Readable, Transform } = require('stream');

const API = 'https://www.googleapis.com/drive/v3';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SESSION_KEY = 'modpack.googleDriveSession';
const CLIENT_KEY = 'modpack.googleDriveDesktopClient';
const MAX_JAR_BYTES = 256 * 1024 * 1024;

async function exchange(parameters) {
  const response = await fetch(TOKEN_URL, {
    method: 'POST', body: new URLSearchParams(parameters), signal: AbortSignal.timeout(15000), redirect: 'error',
  });
  if (!response.ok) throw new Error('Google a refusé la connexion. Vérifie le client OAuth et reconnecte ton compte.');
  return response.json();
}

function readClient(file) {
  const client = JSON.parse(file).installed;
  if (!client || !/^[\w.-]+\.apps\.googleusercontent\.com$/.test(client.client_id || '') || !client.client_secret) {
    throw new Error('Sélectionne le fichier JSON d’un client OAuth Google de type « Application de bureau ».');
  }
  return { client_id: client.client_id, client_secret: client.client_secret };
}

async function connect(secrets, client, openBrowser) {
  const verifier = crypto.randomBytes(48).toString('base64url');
  const state = crypto.randomBytes(24).toString('hex');
  const server = http.createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  try {
    const redirect = 'http://127.0.0.1:' + server.address().port + '/oauth';
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.search = new URLSearchParams({
      client_id: client.client_id, response_type: 'code', redirect_uri: redirect, state,
      scope: 'https://www.googleapis.com/auth/drive', prompt: 'consent', access_type: 'offline',
      code_challenge_method: 'S256', code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'),
    });
    const code = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Connexion Google expirée.')), 120000);
      server.once('close', () => clearTimeout(timer));
      server.on('request', (req, res) => {
        let requestUrl;
        try { requestUrl = new URL(req.url, redirect); } catch { }
        if (req.method !== 'GET' || requestUrl?.pathname !== '/oauth' || requestUrl.searchParams.get('state') !== state) {
          res.writeHead(404).end();
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end('Tu peux revenir à VS Code.');
        const value = requestUrl.searchParams.get('code');
        if (value) resolve(value);
        else reject(new Error('Connexion Google annulée ou refusée.'));
      });
      Promise.resolve(openBrowser(url.href)).then((opened) => {
        if (!opened) reject(new Error('Impossible d’ouvrir la connexion Google.'));
      }, reject);
    });
    const tokens = await exchange({ ...client, code, grant_type: 'authorization_code', redirect_uri: redirect, code_verifier: verifier });
    if (!tokens.refresh_token) throw new Error('Google n’a pas donné de connexion réutilisable.');
    await secrets.store(CLIENT_KEY, JSON.stringify(client));
    await storeSession(secrets, tokens);
  } finally { server.close(); }
}

async function storeSession(secrets, tokens) {
  await secrets.store(SESSION_KEY, JSON.stringify({
    access: tokens.access_token, refresh: tokens.refresh_token, expiry: Date.now() + tokens.expires_in * 1000,
  }));
}

async function getToken(secrets) {
  const saved = await secrets.get(SESSION_KEY);
  if (!saved) return null;
  const session = JSON.parse(saved);
  if (session.expiry > Date.now() + 60000) return session.access;
  const client = JSON.parse(await secrets.get(CLIENT_KEY));
  const tokens = await exchange({ ...client, grant_type: 'refresh_token', refresh_token: session.refresh });
  await storeSession(secrets, { ...tokens, refresh_token: tokens.refresh_token || session.refresh });
  return tokens.access_token;
}

async function request(url, token, options = {}) {
  const { headers, timeout = 25000, ...rest } = options;
  const response = await fetch(url, {
    ...rest, redirect: 'error', signal: AbortSignal.timeout(timeout),
    headers: { authorization: 'Bearer ' + token, ...headers },
  });
  if (!response.ok) {
    await response.body?.cancel();
    const why = response.status === 401 ? 'Reconnecte ton compte Google.' :
      response.status === 403 ? 'Autorisation Google Drive insuffisante.' :
      response.status === 404 ? 'Fichier ou dossier inaccessible avec ce compte.' : 'Google Drive est indisponible.';
    throw new Error(why + ' (HTTP ' + response.status + ')');
  }
  return response;
}

function folderFromLink(link) {
  return { id: link.pathname.split('/').pop(), resourceKey: link.searchParams.get('resourcekey') };
}

function resourceHeader(folder) {
  return folder.resourceKey ? { 'X-Goog-Drive-Resource-Keys': folder.id + '/' + folder.resourceKey } : {};
}

async function inspectFolder(folder, token) {
  const url = new URL(API + '/files/' + encodeURIComponent(folder.id));
  url.search = new URLSearchParams({ fields: 'id,name,mimeType,capabilities(canAddChildren,canListChildren)', supportsAllDrives: 'true' });
  const data = await (await request(url, token, { headers: resourceHeader(folder) })).json();
  if (data.mimeType !== 'application/vnd.google-apps.folder') throw new Error('Le lien ne désigne pas un dossier Drive.');
  return { ...folder, name: data.name, write: data.capabilities?.canAddChildren === true, read: data.capabilities?.canListChildren !== false };
}

async function listJars(folder, token, fromRoot = true) {
  const files = [];
  let pageToken;
  do {
    const url = new URL(API + '/files');
    url.search = new URLSearchParams({
      q: "'" + folder.id + "' in parents and trashed = false", pageSize: '1000',
      fields: 'nextPageToken,incompleteSearch,files(id,name,mimeType,resourceKey,sha1Checksum,capabilities(canDownload,canDelete))',
      supportsAllDrives: 'true', includeItemsFromAllDrives: 'true',
    });
    if (pageToken) url.searchParams.set('pageToken', pageToken);
    const page = await (await request(url, token, { headers: resourceHeader(folder) })).json();
    if (page.incompleteSearch) throw new Error('Google Drive n’a pas terminé la recherche dans ce dossier.');
    for (const file of page.files || []) {
      if (!/^[\w-]+$/.test(file.id)) continue;
      if (file.mimeType === 'application/vnd.google-apps.folder') {
        if (fromRoot && file.name.toLowerCase() === 'mods') files.push(...await listJars(file, token, false));
      } else if (/\.jar$/i.test(file.name)) {
        files.push({ ...file, authenticated: true });
      }
    }
    pageToken = page.nextPageToken;
  } while (pageToken);
  return files;
}

async function download(file, target, token) {
  const url = new URL(API + '/files/' + encodeURIComponent(file.id));
  url.search = new URLSearchParams({ alt: 'media', supportsAllDrives: 'true' });
  const response = await request(url, token, { headers: resourceHeader(file), timeout: 120000 });
  if (Number(response.headers.get('content-length')) > MAX_JAR_BYTES) {
    await response.body.cancel();
    throw new Error('Le JAR dépasse 256 Mo.');
  }
  let bytes = 0;
  const limit = new Transform({
    transform(chunk, _encoding, done) {
      bytes += chunk.length;
      if (bytes > MAX_JAR_BYTES) done(new Error('Le JAR dépasse 256 Mo.'));
      else done(null, chunk);
    },
  });
  await pipeline(Readable.fromWeb(response.body), limit, fs.createWriteStream(target, { flags: 'wx' }));
}

async function upload(folder, file, token, onProgress = () => {}) {
  const { size } = await fs.promises.stat(file.path);
  if (size > MAX_JAR_BYTES) throw new Error('Le JAR dépasse 256 Mo.');
  const url = new URL('https://www.googleapis.com/upload/drive/v3/files');
  url.search = new URLSearchParams({ uploadType: 'resumable', supportsAllDrives: 'true', fields: 'id,name,sha1Checksum,capabilities(canDelete)' });
  const type = 'application/java-archive';
  const started = await request(url, token, {
    method: 'POST', body: JSON.stringify({ name: file.fileName, parents: [folder.id], mimeType: type }),
    headers: { ...resourceHeader(folder), 'Content-Type': 'application/json', 'X-Upload-Content-Type': type, 'X-Upload-Content-Length': String(size) },
  });
  const location = new URL(started.headers.get('location'));
  await started.body?.cancel();
  if (location.origin !== 'https://www.googleapis.com' || !location.pathname.startsWith('/upload/drive/')) {
    throw new Error('Adresse d’envoi Google Drive invalide.');
  }
  async function* uploadBody() {
    let sent = 0;
    for await (const chunk of fs.createReadStream(file.path)) {
      yield chunk;
      sent += chunk.length;
      onProgress(sent, size);
    }
  }
  const response = await request(location, token, {
    method: 'PUT', body: uploadBody(), duplex: 'half', timeout: 180000,
    headers: { 'Content-Type': type, 'Content-Length': String(size) },
  });
  const data = await response.json();
  if (data.sha1Checksum !== file.sha1) throw new Error('Google Drive n’a pas confirmé le contenu du JAR envoyé.');
  return data;
}

async function deleteFile(file, token) {
  if (!file?.id) throw new Error('Fichier Drive sans identifiant.');
  if (file.capabilities?.canDelete === false) throw new Error('Suppression interdite pour ce fichier Google Drive.');
  const url = new URL(API + '/files/' + encodeURIComponent(file.id));
  url.search = new URLSearchParams({ supportsAllDrives: 'true' });
  await request(url, token, { method: 'DELETE', headers: resourceHeader(file) });
}

module.exports = { readClient, connect, getToken, folderFromLink, inspectFolder, listJars, download, upload, deleteFile, SESSION_KEY, CLIENT_KEY };
