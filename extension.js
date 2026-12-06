// Extension VS Code du modpack : lit .mp/index.json (ecrit par `mp index`), anime les vues, le tableau de bord et les commandes mp.
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const model = require('./model');
const { renderDashboardHtml } = require('./dashboard');
const history = require('./history');
const sharedMods = require('./shared-mods');

const MAX_LOG_LINES = 350;

let repo = null; // dossier du repo (celui qui contient mp.cmd)
let folder = null; // dossier ouvert dans VS Code (le repo, ou dev/<mod>)
let index = null;
let current = null; // mod dont le dossier dev/ est ouvert
let out;
let statusBar;
let dashboardPanel = null;
let selectedModId = null;
let selectedModIds = [];
let busyTitle = null;
let lastRun = null;
let logBuffer = [];

const modsFilter = { query: '', filter: 'all', grouped: true };
const providers = [];
const viewsMap = {};

// Le repo est le dossier ouvert ou un de ses parents (VS Code ouvert sur dev/<mod>/)
function findRepo() {
  for (const f of vscode.workspace.workspaceFolders || []) {
    let d = f.uri.fsPath;
    for (let i = 0; i < 6; i++) {
      if (fs.existsSync(path.join(d, 'mp.cmd')) && fs.existsSync(path.join(d, 'mods.json'))) {
        return { repo: d, folder: f.uri.fsPath };
      }
      const up = path.dirname(d);
      if (up === d) break;
      d = up;
    }
  }
  return null;
}

const samePath = (a, b) => !!a && !!b && path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
const unwrapMod = (node) => (node && node.mod ? node.mod : null);
const unwrapFile = (arg) => (arg && (arg.file || arg)) || null;

function pushLogs(text) {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (i === lines.length - 1 && l === '') continue;
    logBuffer.push(l);
  }
  if (logBuffer.length > MAX_LOG_LINES) {
    logBuffer = logBuffer.slice(logBuffer.length - MAX_LOG_LINES);
  }
  if (dashboardPanel) {
    dashboardPanel.webview.postMessage({ type: 'logs', logs: logBuffer, busy: busyTitle, lastRun });
  }
}

// Icones des mods (.mp/icons/) : la webview ne lit un fichier local que par une URI webview
function dashboardIndex() {
  if (!index || !dashboardPanel) return index;
  const web = dashboardPanel.webview;
  return { ...index, mods: index.mods.map((m) => (m.icon ? { ...m, iconUri: web.asWebviewUri(vscode.Uri.file(m.icon)).toString() } : m)) };
}

function buildDashboardPayload() {
  return {
    type: 'state',
    index: dashboardIndex(),
    stats: index ? model.computeStats(index) : null,
    currentId: current ? current.projectID : null,
    selectedId: selectedModId,
    selectedIds: selectedModIds,
    busy: busyTitle,
    lastRun,
    logs: logBuffer,
  };
}

function syncDashboard() {
  if (dashboardPanel) dashboardPanel.webview.postMessage(buildDashboardPayload());
}

function updateViewChrome() {
  if (!index) {
    for (const v of Object.values(viewsMap)) {
      v.description = undefined;
      v.message = undefined;
    }
    if (statusBar) {
      statusBar.text = '$(package) Modpack';
      statusBar.tooltip = 'Ouvrir le tableau de bord Modpack';
    }
    return;
  }

  const stats = model.computeStats(index);
  const p = index.pack;

  if (viewsMap['modpack.pack']) {
    viewsMap['modpack.pack'].description = `${p.version || ''} · ${p.minecraft}`.replace(/^ · /, '');
    viewsMap['modpack.pack'].message = current ? `Espace dev/ ouvert : ${current.name}` : undefined;
  }
  if (viewsMap['modpack.modified']) {
    const parts = [`${stats.modified} mod(s)`];
    if (stats.removed) parts.push(`${stats.removed} retiré(s)`);
    viewsMap['modpack.modified'].description = parts.join(' · ');
    viewsMap['modpack.modified'].message = p.hasBase
      ? undefined
      : 'Sans base/ : seuls kubejs/assets|data et patchs Java sont vus.';
  }
  if (viewsMap['modpack.mods']) {
    const filtered = model.filterMods(index.mods, modsFilter);
    const isFiltered = Boolean(modsFilter.query) || modsFilter.filter !== 'all';
    vscode.commands.executeCommand('setContext', 'modpack.modsFiltered', isFiltered);
    viewsMap['modpack.mods'].description = isFiltered
      ? `${filtered.length}/${stats.total}`
      : `${stats.enabled}/${stats.total} actifs`;
    if (isFiltered) {
      const desc = [];
      if (modsFilter.filter !== 'all') desc.push(`catégorie : ${modsFilter.filter}`);
      if (modsFilter.query) desc.push(`"${modsFilter.query}"`);
      viewsMap['modpack.mods'].message = `Filtre (${desc.join(', ')}) — ${filtered.length} résultat(s)`;
    } else {
      viewsMap['modpack.mods'].message = undefined;
    }
  }
  if (viewsMap['modpack.sides']) {
    viewsMap['modpack.sides'].description = `${stats.activeServer} serv. · ${stats.activeClient} PC`;
  }

  if (statusBar) {
    if (busyTitle) {
      statusBar.text = `$(sync~spin) ${busyTitle}`;
      statusBar.tooltip = 'Commande mp en cours — clic pour voir les logs';
      statusBar.command = 'modpack.showOutput';
    } else if (current) {
      statusBar.text = `$(code) ${current.name} · Modpack`;
      statusBar.tooltip = `Fenêtre dev/ ouverte pour ${current.name} — clic pour ouvrir le tableau de bord`;
      statusBar.command = 'modpack.dashboard';
    } else {
      statusBar.text = `$(package) ${p.version || p.name} · ${stats.modified} modifs`;
      statusBar.tooltip = `${p.name} (MC ${p.minecraft})\n${stats.enabled}/${stats.total} mods actifs · ${stats.modified} modifiés\nClic : ouvrir le tableau de bord`;
      statusBar.command = 'modpack.dashboard';
    }
  }
}

function load() {
  try {
    index = JSON.parse(fs.readFileSync(path.join(repo, '.mp', 'index.json'), 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    index = null;
  }
  current = index
    ? index.mods.find((m) => samePath(m.devDir, folder) || samePath(path.join(repo, 'dev', m.patchName), folder)) || null
    : null;
  if (current && !selectedModId) selectedModId = current.projectID;
  if (selectedModId && !selectedModIds.length) selectedModIds = [selectedModId];
  if (index) {
    selectedModIds = selectedModIds.filter((id) => index.mods.some((m) => m.projectID === id));
    if (!selectedModIds.includes(selectedModId)) selectedModId = selectedModIds[0] || null;
  }
  updateViewChrome();
  providers.forEach((p) => p.changed.fire());
  syncDashboard();
  watchProfileMods();
}

// Jar pose a la main dans mods/ du profil : mp add l'ajoute a mods.json et dit s'il est compatible
let modsWatcher = null;
let modsDir = null;
let addTimer = null;
let adding = false;
let addAgain = false;
let importingDriveMods = false;
function watchProfileMods() {
  const dir = index && index.pack && index.pack.profile ? path.join(index.pack.profile, 'mods') : null;
  if (dir === modsDir) return;
  clearTimeout(addTimer);
  if (modsWatcher) modsWatcher.dispose();
  modsDir = dir;
  modsWatcher = null;
  if (!dir || !fs.existsSync(dir)) return;
  modsWatcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(dir), '*.jar'));
  // 3 s : le temps que la copie finisse et que l'app CurseForge note le mod (sinon il serait pris pour un jar local)
  modsWatcher.onDidCreate(() => {
    if (importingDriveMods) return;
    clearTimeout(addTimer);
    addTimer = setTimeout(addDroppedMods, 3000);
  });
}
async function addDroppedMods() {
  if (adding) { addAgain = true; return; }
  adding = true;
  try {
    const res = await runMpCapture('add', [], 'Nouveau jar dans mods/ : vérification…');
    for (const line of String(res.stdout).split(/\r?\n/)) {
      if (line.startsWith('! ')) vscode.window.showWarningMessage(line.slice(2));
      else if (line.startsWith('+ ')) vscode.window.showInformationMessage(line.slice(2));
    }
    if (res.code) vscode.window.showErrorMessage(`mp add : ${extractMpError(res.stderr, res.stdout)}`);
  } finally {
    adding = false;
    if (addAgain) { addAgain = false; addDroppedMods(); }
  }
}

function extractMpError(errText, outText) {
  const full = `${errText}\n${outText}`;
  const fq = full.match(/FullyQualifiedErrorId\s*:\s*(.+)/);
  if (fq && fq[1] && !/^(CommandNotFoundException|NativeCommandError)/i.test(fq[1].trim())) {
    return fq[1].trim();
  }
  const echec = full.match(/ECHEC\s+(.+)/);
  if (echec && echec[1]) return echec[1].trim();
  const lines = errText.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('+') && !l.startsWith('Au caract'));
  return lines[0] || '';
}

function gitAsync(args) {
  return new Promise((resolve, reject) => cp.execFile('git', ['-C', repo, ...args], { encoding: 'utf8', maxBuffer: 1 << 28 },
    (err, stdout, stderr) => (err ? reject(new Error((stderr || err.message).trim())) : resolve(stdout))));
}

// Historique git du pack (commits + mods touches dans mods.json), relu seulement quand HEAD change
let historyCache = null;
async function loadHistory() {
  const head = (await gitAsync(['rev-parse', 'HEAD'])).trim();
  if (!historyCache || historyCache.head !== head) {
    const [log, patch] = await Promise.all([gitAsync(history.LOG_ARGS), gitAsync(history.MODS_LOG_ARGS)]);
    historyCache = { head, commits: history.parseLog(log), touches: history.modsJsonTouches(patch) };
  }
  return historyCache;
}

// Changements d'un commit limites aux fichiers du mod ; pour mods.json, seulement les hunks qui touchent sa ligne
async function commitDiffForMod(m, sha) {
  const { commits, touches } = await loadHistory();
  const c = history.commitsForMod(m, commits, touches, history.idsMap(index)).find((x) => x.sha === sha);
  if (!c) return [];
  const MAX_LINES = 400;
  const files = [];
  const other = c.files.filter((f) => f !== 'mods.json').slice(0, 40);
  if (other.length) {
    const text = await gitAsync(['show', '--format=', '--no-color', sha, '--', ...other]);
    for (const part of text.split(/^(?=diff --git )/m).filter((p) => p.startsWith('diff --git'))) {
      const name = (part.match(/^\+\+\+ b\/(.+)$/m) || part.match(/^--- a\/(.+)$/m) || part.match(/^diff --git a\/(.+?) b\//) || [])[1];
      const lines = part.split('\n');
      const start = lines.findIndex((l) => l.startsWith('@@'));
      const body = start < 0 ? [] : lines.slice(start);
      files.push({ path: name, patch: body.slice(0, MAX_LINES).join('\n'), truncated: body.length > MAX_LINES });
    }
  }
  if (c.files.includes('mods.json')) {
    const hunks = history.parseModsJsonPatch(await gitAsync(['show', '--format=', '--no-color', '-U10', sha, '--', 'mods.json']))
      .filter((h) => h.ids.has(m.projectID));
    files.push({ path: 'mods.json', patch: hunks.map((h) => h.lines.join('\n')).join('\n'), truncated: false });
  }
  return files;
}

function hasDirtyGit() {
  try {
    return cp.execFileSync('git', ['-C', repo, 'status', '--porcelain'], { encoding: 'utf8' }).trim().length > 0;
  } catch {
    return false;
  }
}

// Lance `mp <script> <args>` en arriere-plan, sortie dans Sortie > CurseForge Mod Manager et dans la console du tableau de bord
function runMp(script, args = [], title = `mp ${script}`) {
  const header = `> mp ${script} ${args.join(' ')}`.trim();
  out.appendLine(`\n${header}`);
  pushLogs(header);
  busyTitle = title;
  updateViewChrome();
  syncDashboard();

  return vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title }, () => new Promise((resolve) => {
    let stdoutAcc = '';
    let stderrAcc = '';
    const p = cp.spawn(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(repo, 'scripts', 'run.ps1'), script, ...args],
      { cwd: repo }
    );
    p.stdout.on('data', (d) => {
      const s = d.toString();
      stdoutAcc += s;
      out.append(s);
      pushLogs(s);
    });
    p.stderr.on('data', (d) => {
      const s = d.toString();
      stderrAcc += s;
      out.append(s);
      pushLogs(s);
    });
    p.on('error', (e) => {
      const s = String(e);
      out.appendLine(s);
      pushLogs(s);
      busyTitle = null;
      lastRun = { script, title, code: 1, detail: s };
      updateViewChrome();
      syncDashboard();
      resolve(1);
    });
    p.on('close', (code) => {
      busyTitle = null;
      const detail = code ? extractMpError(stderrAcc, stdoutAcc) : '';
      lastRun = { script, title, code, detail };
      updateViewChrome();
      syncDashboard();
      if (code) {
        const msg = detail ? `mp ${script} a échoué : ${detail}` : `mp ${script} a échoué.`;
        vscode.window.showErrorMessage(msg, 'Voir le détail').then((c) => c && out.show());
      }
      resolve(code);
    });
  }));
}

// Execute `mp` et capture stdout sans polluer lastRun (ex: preview `mp asset`)
function runMpCapture(script, args = [], title = `mp ${script}`) {
  return vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title }, () => new Promise((resolve) => {
    const chunks = [];
    const errChunks = [];
    const p = cp.spawn(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(repo, 'scripts', 'run.ps1'), script, ...args],
      { cwd: repo }
    );
    p.stdout.on('data', (d) => chunks.push(d.toString()));
    p.stderr.on('data', (d) => errChunks.push(d.toString()));
    p.on('error', (e) => resolve({ code: 1, stdout: '', stderr: String(e) }));
    p.on('close', (code) => resolve({ code, stdout: chunks.join(''), stderr: errChunks.join('') }));
  }));
}

function parseAssetFolders(stdout) {
  const folders = [];
  for (const line of String(stdout || '').split(/\r?\n/)) {
    const m = line.match(/^\s*(\d+)\s+((?:assets|data)\/\S+)/);
    if (m) folders.push({ count: Number(m[1]), path: m[2] });
  }
  return folders;
}

function parseAssetHits(stdout) {
  return String(stdout || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => /^(assets|data)\//.test(l));
}

async function refresh() {
  await runMp('index', [], 'Lecture du modpack…');
  load();
}

async function runAndRefresh(script, args, title) {
  const code = await runMp(script, args, title);
  await refresh();
  return code;
}

class Tree {
  constructor(build) {
    this.build = build;
    this.changed = new vscode.EventEmitter();
    this.onDidChangeTreeData = this.changed.event;
  }
  getChildren(n) {
    if (n) return n.children || [];
    if (!index) {
      return [{
        label: 'Modpack non lu',
        description: 'clic pour analyser',
        icon: 'refresh',
        command: { id: 'modpack.refresh', args: [] },
      }];
    }
    return this.build(index, current);
  }
  getTreeItem(n) {
    const state = n.children
      ? (n.expanded ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.Collapsed)
      : vscode.TreeItemCollapsibleState.None;
    const item = new vscode.TreeItem(n.label, state);
    item.description = n.description;
    item.tooltip = n.tooltip;
    item.contextValue = n.contextValue;
    if (n.image) item.iconPath = vscode.Uri.file(n.image);
    else if (n.icon) {
      item.iconPath = n.color
        ? new vscode.ThemeIcon(n.icon, new vscode.ThemeColor(n.color))
        : new vscode.ThemeIcon(n.icon);
    }
    if (n.command) item.command = { command: n.command.id, title: n.label, arguments: n.command.args };
    return item;
  }
}

// Le mod d'un noeud d'arbre, ou celui choisi dans une liste
async function pickMod(node) {
  const direct = unwrapMod(node);
  if (direct) return direct;
  if (!index) return null;
  const items = index.mods.map((m) => ({
    label: m.name,
    description: [
      (model.SIDES[m.side] || model.SIDES.both).short,
      model.isModified(m) ? 'modifié' : '',
      m.enabled ? '' : 'désactivé',
      m.devDir ? 'dev/' : '',
    ].filter(Boolean).join(' · '),
    detail: `${m.ids && m.ids.length ? `[${m.ids.join(', ')}] ` : ''}${m.fileName}`,
    mod: m,
  }));
  const pick = await vscode.window.showQuickPick(items, { placeHolder: 'Chercher un mod (nom, modId, jar)', matchOnDetail: true });
  return pick && pick.mod;
}

async function focusMod(node) {
  const m = await pickMod(node);
  if (!m) return;
  let dir = m.devDir;
  if (!dir) {
    const ok = await vscode.window.showInformationMessage(
      `Décompiler ${m.name} pour modifier son code Java ? (mp dev-setup)`,
      { modal: true },
      'Décompiler et ouvrir'
    );
    if (!ok) return;
    if (await runAndRefresh('dev-setup', ['-Mod', String(m.projectID)], `Décompilation de ${m.name}…`)) return;
    dir = path.join(repo, 'dev', m.patchName);
  }
  await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(dir), { forceNewWindow: !samePath(dir, folder) });
}

async function devBuildMod(node) {
  const m = (await pickMod(node)) || current;
  if (!m) return;
  if (!m.devDir) {
    vscode.window.showWarningMessage(`${m.name} n'est pas encore décompilé dans dev/. Lancez « Travailler sur ce mod » d'abord.`);
    return;
  }
  const code = await runAndRefresh('dev-build', ['-Mod', String(m.projectID)], `Compilation du patch de ${m.name}…`);
  if (!code) vscode.window.showInformationMessage(`Patch de ${m.name} compilé et appliqué au profil.`);
}

async function openPatch(dirOrNode) {
  const dir = typeof dirOrNode === 'string'
    ? dirOrNode
    : (dirOrNode && dirOrNode.mod && dirOrNode.mod.patch) || (current && current.patch);
  if (!dir || !fs.existsSync(dir)) {
    vscode.window.showInformationMessage('Aucun patch compilé dans mod-patches/ pour ce mod pour l\'instant.');
    return;
  }
  const notes = path.join(dir, 'NOTES.md');
  const patchJson = path.join(dir, 'patch.json');
  const target = fs.existsSync(notes) ? notes : patchJson;
  return vscode.commands.executeCommand('vscode.open', vscode.Uri.file(target));
}

async function syncWithConfirm() {
  const pick = await vscode.window.showQuickPick(
    [
      {
        label: '$(cloud-download) Depuis GitHub',
        description: 'GitHub → profil CurseForge',
        detail: 'Récupère le repo et l\'applique à ton profil. Tes changements faits dans CurseForge ne sont pas envoyés (et peuvent être écrasés).',
        args: ['-From', 'github'], title: 'Synchronisation depuis GitHub…',
      },
      {
        label: '$(cloud-upload) Depuis CurseForge',
        description: 'profil CurseForge → GitHub',
        detail: 'Ton profil fait foi : il est exporté, commité et poussé sur GitHub, puis les modifs des autres sont récupérées.',
        args: ['-From', 'curseforge'], title: 'Synchronisation depuis CurseForge…',
      },
      {
        label: '$(arrow-both) Les deux',
        description: 'mp sync',
        detail: 'Envoie tes modifs (repo ou profil) puis récupère celles des autres.',
        args: [], title: 'Synchronisation avec GitHub…',
      },
      {
        label: '$(desktop-download) Profil seulement, sans Git',
        description: 'mp sync -NoGit',
        detail: 'Applique le repo local à ton profil, sans commit ni GitHub.',
        args: ['-NoGit'], title: 'Application au profil CurseForge…',
      },
    ],
    { title: 'Synchroniser', placeHolder: 'Qui fait foi ? GitHub ou ton profil CurseForge' }
  );
  if (pick) await runAndRefresh('sync', pick.args, pick.title);
}

async function assetForMod(node) {
  const m = await pickMod(node);
  if (!m) return;
  const q = await vscode.window.showInputBox({
    prompt: `Chercher dans ${m.name} (laissez vide pour parcourir ses dossiers)`,
    placeHolder: 'ex: wrench, models/item, recipe…',
  });
  if (q === undefined) return;
  let query = q.trim();

  if (!query) {
    const folderRes = await runMpCapture('asset', ['-Mod', String(m.projectID)], `Dossiers de ${m.name}…`);
    if (folderRes.code) {
      out.append(folderRes.stdout + folderRes.stderr);
      vscode.window.showErrorMessage(`Impossible d'explorer ${m.name}.`, 'Voir les logs').then((c) => c && out.show());
      return;
    }
    const folders = parseAssetFolders(folderRes.stdout);
    if (!folders.length) {
      vscode.window.showInformationMessage(`Aucun dossier assets/ ou data/ trouvé dans ${m.name}.`);
      return;
    }
    const pickedFolder = await vscode.window.showQuickPick(
      folders.map((f) => ({ label: `$(folder) ${f.path}`, description: `${f.count} fichier(s)`, path: f.path })),
      { placeHolder: `Choisir un dossier de ${m.name} à explorer` }
    );
    if (!pickedFolder) return;
    query = pickedFolder.path;
  }

  const res = await runMpCapture('asset', ['-Mod', String(m.projectID), '-Find', query], `Recherche dans ${m.name}…`);
  if (res.code) {
    out.append(res.stdout + res.stderr);
    vscode.window.showErrorMessage(`Impossible d'explorer ${m.name}.`, 'Voir les logs').then((c) => c && out.show());
    return;
  }

  const hits = parseAssetHits(res.stdout);
  if (!hits.length) {
    vscode.window.showInformationMessage(`Aucun fichier trouvé pour « ${query} » dans ${m.name}.`);
    return;
  }

  let findToExtract = query;
  if (hits.length > 1) {
    const items = [
      { label: `$(cloud-download) Extraire les ${hits.length} fichier(s) trouvés (+ textures)`, description: `filtre : ${query}`, find: query },
      ...hits.map((h) => ({ label: path.posix.basename(h), description: path.posix.dirname(h), find: h })),
    ];
    const picked = await vscode.window.showQuickPick(items, {
      placeHolder: `${hits.length} fichier(s) dans ${m.name} — choisir quoi copier dans overrides/kubejs/`,
      matchOnDescription: true,
    });
    if (!picked) return;
    findToExtract = picked.find;
  }

  await runAndRefresh('asset', ['-Mod', String(m.projectID), '-Find', findToExtract, '-Extract'], `Copie des fichiers de ${m.name}…`);
}

async function setSideForMod(node, explicitSide) {
  const m = await pickMod(node);
  if (!m) return;
  let targetSide = explicitSide;
  if (!targetSide) {
    const opts = [
      { label: '$(device-desktop) Client seulement', description: model.SIDES.client.desc, v: 'client' },
      { label: '$(server) Serveur seulement', description: model.SIDES.server.desc, v: 'server' },
      { label: '$(arrow-swap) Client et serveur', description: model.SIDES.both.desc, v: 'both' },
      {
        label: '$(sparkle) Automatique',
        description: m.autoSide ? `${(model.SIDES[m.autoSide] || model.SIDES.both).label} — ${m.autoWhy}` : 'tags CurseForge + contenu du jar',
        v: 'auto',
      },
    ];
    const s = await vscode.window.showQuickPick(opts, { placeHolder: `${m.name} — actuellement : ${m.sideWhy}` });
    if (!s) return;
    targetSide = s.v;
  }
  await runAndRefresh('side', ['-Mod', String(m.projectID), '-Side', targetSide], `Côté de ${m.name}…`);
}

function openDashboard(selectProjectId) {
  if (selectProjectId) {
    selectedModId = selectProjectId;
    selectedModIds = [selectProjectId];
  }

  if (dashboardPanel) {
    dashboardPanel.reveal(vscode.ViewColumn.One);
    if (selectProjectId) dashboardPanel.webview.postMessage({ type: 'selectMod', projectID: selectProjectId });
    return;
  }

  dashboardPanel = vscode.window.createWebviewPanel(
    'modpack.dashboard',
    index ? `CurseForge Mod Manager — ${index.pack.name}` : 'CurseForge Mod Manager',
    vscode.ViewColumn.One,
    { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [vscode.Uri.file(path.join(repo, '.mp', 'icons'))] }
  );

  dashboardPanel.webview.html = renderDashboardHtml(buildDashboardPayload(), dashboardPanel.webview.cspSource);
  dashboardPanel.onDidDispose(() => { dashboardPanel = null; });
  dashboardPanel.webview.onDidReceiveMessage(async (msg) => {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'ready') {
      syncDashboard();
      return;
    }
    if (msg.type === 'selected') {
      selectedModId = Number(msg.projectID) || null;
      selectedModIds = Array.isArray(msg.projectIDs)
        ? [...new Set(msg.projectIDs.map(Number).filter(Number.isFinite))]
        : (selectedModId == null ? [] : [selectedModId]);
      return;
    }
    if (msg.type === 'clearLogs') {
      logBuffer = [];
      if (dashboardPanel) dashboardPanel.webview.postMessage({ type: 'logs', logs: logBuffer, busy: busyTitle, lastRun });
      return;
    }
    if (msg.type === 'run') {
      const map = {
        sync: 'modpack.sync',
        syncNoGit: 'modpack.syncNoGit',
        export: 'modpack.export',
        test: 'modpack.test',
        launch: 'modpack.launch',
        pack: 'modpack.pack',
        import: 'modpack.import',
        setBase: 'modpack.setBase',
        reapplyAll: 'modpack.reapplyAll',
        refresh: 'modpack.refresh',
        showOutput: 'modpack.showOutput',
        openProfile: 'modpack.openProfile',
        sharedMods: 'modpack.sharedMods',
      };
      if (map[msg.name]) vscode.commands.executeCommand(map[msg.name]);
      return;
    }
    if (msg.type === 'modAction') {
      const requestedIds = Array.isArray(msg.projectIDs) ? msg.projectIDs.map(Number).filter(Number.isFinite) : [];
      const requestedMods = index ? requestedIds.map((id) => index.mods.find((x) => x.projectID === id)).filter(Boolean) : [];
      const m = index && index.mods.find((x) => x.projectID === Number(msg.projectID));
      if (!m) return;
      const map = {
        focus: 'modpack.focus',
        devBuild: 'modpack.devBuild',
        reapply: 'modpack.reapply',
        asset: 'modpack.asset',
        openPage: 'modpack.openPage',
        openPatch: 'modpack.openPatch',
        launchMods: 'modpack.launchMods',
      };
      if (map[msg.action]) {
        const nodes = requestedMods.length ? requestedMods.map((mod) => ({ mod })) : [{ mod: m }];
        vscode.commands.executeCommand(map[msg.action], { mod: m }, nodes);
      }
      return;
    }
    if (msg.type === 'setSide') {
      const m = index && index.mods.find((x) => x.projectID === Number(msg.projectID));
      if (!m || !['client', 'server', 'both', 'auto'].includes(msg.side)) return;
      await setSideForMod({ mod: m }, msg.side);
      return;
    }
    if (msg.type === 'assetList') {
      const m = index && index.mods.find((x) => x.projectID === Number(msg.projectID));
      if (!m) return;
      const res = await runMpCapture('asset', ['-Mod', String(m.projectID)], `Dossiers de ${m.name}…`);
      if (dashboardPanel) {
        dashboardPanel.webview.postMessage({
          type: 'assetData',
          projectID: m.projectID,
          kind: 'folders',
          error: res.code ? (res.stderr || res.stdout || 'Erreur lors de la lecture du jar.') : null,
          folders: res.code ? [] : parseAssetFolders(res.stdout),
        });
      }
      return;
    }
    if (msg.type === 'assetSearch') {
      const m = index && index.mods.find((x) => x.projectID === Number(msg.projectID));
      const q = String(msg.query || '').trim();
      if (!m || !q) return;
      const res = await runMpCapture('asset', ['-Mod', String(m.projectID), '-Find', q], `Recherche dans ${m.name}…`);
      if (dashboardPanel) {
        dashboardPanel.webview.postMessage({
          type: 'assetData',
          projectID: m.projectID,
          kind: 'hits',
          query: q,
          error: res.code ? (res.stderr || res.stdout || 'Erreur lors de la recherche.') : null,
          hits: res.code ? [] : parseAssetHits(res.stdout),
        });
      }
      return;
    }
    if (msg.type === 'assetExtract') {
      const m = index && index.mods.find((x) => x.projectID === Number(msg.projectID));
      const find = String(msg.find || '').trim();
      if (!m || !find) return;
      await runAndRefresh('asset', ['-Mod', String(m.projectID), '-Find', find, '-Extract'], `Extraction de ${m.name}…`);
      return;
    }
    if (msg.type === 'modCommits' || msg.type === 'commitDiff') {
      const m = index && index.mods.find((x) => x.projectID === Number(msg.projectID));
      if (!m) return;
      const reply = { projectID: m.projectID, sha: msg.sha, error: null };
      try {
        if (msg.type === 'modCommits') {
          const { commits, touches } = await loadHistory();
          reply.commits = history.commitsForMod(m, commits, touches, history.idsMap(index));
        } else {
          reply.files = await commitDiffForMod(m, String(msg.sha));
        }
      } catch (e) {
        reply.error = `git : ${e.message}`;
      }
      if (dashboardPanel) dashboardPanel.webview.postMessage({ type: msg.type === 'modCommits' ? 'modCommitsData' : 'commitDiffData', ...reply });
      return;
    }
    if (msg.type === 'commitFileDiff') {
      const sha = String(msg.sha || '');
      const rel = String(msg.path || '');
      if (!/^[0-9a-f]{7,40}$/.test(sha) || !rel || rel.includes('..')) return;
      const show = (rev) => gitAsync(['show', `${rev}:${rel}`]).catch(() => '');
      const dir = path.join(require('os').tmpdir(), 'modpack-diff', sha.slice(0, 10));
      fs.mkdirSync(dir, { recursive: true });
      const base = rel.replace(/[\\/]/g, '_');
      const a = path.join(dir, `avant_${base}`);
      const b = path.join(dir, `apres_${base}`);
      fs.writeFileSync(a, await show(`${sha}^`));
      fs.writeFileSync(b, await show(sha));
      vscode.commands.executeCommand('vscode.diff', vscode.Uri.file(a), vscode.Uri.file(b), `${rel} (${sha.slice(0, 7)})`);
      return;
    }
    if (msg.type === 'fileAction') {
      if (!index) return;
      const allFiles = [
        ...(index.other || []),
        ...index.mods.flatMap((m) => m.files || []),
      ];
      const f = allFiles.find((x) => x.rel === msg.rel);
      if (!f) return;
      if (msg.action === 'diff') vscode.commands.executeCommand('modpack.openFile', f);
      else if (msg.action === 'open') vscode.commands.executeCommand('modpack.openFileDirect', f);
      else if (msg.action === 'reveal') vscode.commands.executeCommand('modpack.revealFile', f);
      else if (msg.action === 'delete') vscode.commands.executeCommand('modpack.deleteFile', f);
    }
  });
}

function refreshModsView() {
  updateViewChrome();
  const modsProvider = providers.find((p) => p.id === 'modpack.mods');
  if (modsProvider) modsProvider.changed.fire();
}

async function testSharedMods(config) {
  const link = sharedMods.parseDriveFolderLink(config.url || '');
  if (!link) return vscode.window.showWarningMessage('Le lien enregistré ne pointe pas vers un dossier Google Drive.');
  const [driveStatus, localOK] = await vscode.window.withProgress({
    location: vscode.ProgressLocation.Notification,
    title: 'Vérification du dossier partagé…',
  }, () => Promise.all([sharedMods.checkDrivePage(link), sharedMods.checkLocalFolder(config.localPath)]));
  const driveMessage = {
    reachable: 'La page Google Drive répond.',
    restricted: 'Google Drive répond. La connexion à un compte ou une autorisation est requise pour le lien.',
    missing: 'Google Drive signale un lien introuvable. Vérifie le lien ou les droits de partage.',
    unavailable: 'Impossible de vérifier le lien Google Drive. Vérifie la connexion Internet.',
  }[driveStatus];
  const localMessage = localOK
    ? 'Le dossier local est lisible par le plugin.'
    : config.localPath
      ? 'Le dossier local est inaccessible. Vérifie le chemin et ouvre Google Drive pour ordinateur.'
      : 'Le lien seul permet de lire les mods d’un dossier public. Pour un dossier privé, sélectionne son chemin dans Google Drive pour ordinateur.';
  const message = `${localMessage} ${driveMessage}`;
  if (localOK && (driveStatus === 'reachable' || driveStatus === 'restricted')) {
    return vscode.window.showInformationMessage(message);
  }
  return vscode.window.showWarningMessage(message);
}

async function offerDriveMods(instance, { manual = false } = {}) {
  if (!instance || busyTitle || importingDriveMods) return;
  importingDriveMods = true;
  let staging;
  try {
    const config = await sharedMods.readConfig(repo);
    if (!config) return;
    if (!fs.existsSync(path.join(repo, 'scripts', 'drive-mods.ps1'))) {
      if (manual) vscode.window.showWarningMessage('Mets à jour les scripts mp du dépôt pour ajouter les mods Google Drive.');
      return;
    }
    const files = await vscode.window.withProgress({
      location: vscode.ProgressLocation.Notification,
      title: 'Recherche des mods Google Drive absents du profil…',
    }, () => sharedMods.listSharedJars(config, path.join(instance, 'mods')));
    if (!files.length) {
      if (manual) vscode.window.showInformationMessage('Aucun fichier .jar manquant dans le dossier Google Drive.');
      return;
    }
    const selected = await vscode.window.showQuickPick(
      files.map((file) => ({ label: file.name, file, picked: true })),
      {
        canPickMany: true,
        title: `Ajouter les mods Google Drive à ${path.basename(instance)} ?`,
        placeHolder: 'Entrée pour ajouter les mods cochés, Échap pour passer',
      },
    );
    if (!selected?.length || !samePath(index?.pack?.profile, instance) || busyTitle) return;
    staging = await fs.promises.mkdtemp(path.join(repo, '.mp', 'drive-jars-'));
    const errors = [];
    let staged = 0;
    await vscode.window.withProgress({
      location: vscode.ProgressLocation.Notification, title: 'Récupération des mods sélectionnés…',
    }, async (progress) => {
      for (const { file } of selected) {
        progress.report({ message: file.name });
        try { await sharedMods.stageJar(file, staging); staged++; }
        catch (error) {
          await fs.promises.rm(path.join(staging, file.name), { force: true });
          errors.push(`${file.name} : ${error.message}`);
        }
      }
    });
    if (errors.length) {
      errors.forEach((error) => out.appendLine(error));
      vscode.window.showWarningMessage(`${errors.length} mod(s) n’ont pas pu être récupérés. Voir la sortie CurseForge Mod Manager.`);
      out.show(true);
    }
    if (staged && samePath(index?.pack?.profile, instance) && !busyTitle) {
      await runAndRefresh('drive-mods', ['-Instance', instance, '-Source', staging], 'Ajout des mods Google Drive…');
      out.show(true);
    }
  } catch (error) {
    vscode.window.showWarningMessage(`Mods Google Drive : ${error.message}`);
  } finally {
    importingDriveMods = false;
    if (staging) await fs.promises.rm(staging, { recursive: true, force: true }).catch((error) => out.appendLine(error.message));
  }
}

async function importProfile(instance, noGit, title) {
  const previous = index?.pack?.profile;
  const code = await runAndRefresh('import', [instance, ...(noGit ? ['-NoGit'] : [])], title);
  const active = index?.pack?.profile;
  if (!code && samePath(active, instance) && !samePath(active, previous)) await offerDriveMods(active);
  return code;
}

async function configureSharedMods() {
  try {
    let config;
    try { config = await sharedMods.readConfig(repo); } catch (error) {
      vscode.window.showWarningMessage(error.message);
    }
    if (config) {
      const action = await vscode.window.showQuickPick([
        { label: '$(cloud-download) Ajouter des mods depuis Google Drive', description: 'Vérifier les JAR manquants dans le profil CurseForge', id: 'add' },
        { label: '$(plug) Vérifier la connexion', id: 'check' },
        { label: '$(link-external) Ouvrir dans Google Drive', id: 'open' },
        { label: '$(edit) Modifier le dossier partagé', id: 'edit' },
        { label: '$(close) Retirer le dossier partagé', id: 'remove' },
      ], { title: 'Dossier de synchronisation', placeHolder: config.localPath || 'Lien Google Drive configuré' });
      if (!action) return;
      if (action.id === 'add') return await offerDriveMods(index?.pack?.profile, { manual: true });
      if (action.id === 'check') return await testSharedMods(config);
      if (action.id === 'open') {
        const link = sharedMods.parseDriveFolderLink(config.url || '');
        if (link) await vscode.env.openExternal(vscode.Uri.parse(link.href));
        return;
      }
      if (action.id === 'remove') {
        await sharedMods.writeConfig(repo, null);
        vscode.window.showInformationMessage('Dossier partagé retiré de ce modpack.');
        return;
      }
    }

    const input = await vscode.window.showInputBox({
      title: 'Dossier de synchronisation Google Drive',
      prompt: 'Colle le lien du dossier Google Drive utilisé pour partager le modpack.',
      placeHolder: 'https://drive.google.com/drive/folders/…',
      value: config?.url,
      ignoreFocusOut: true,
      validateInput: (value) => sharedMods.parseDriveFolderLink(value) ? undefined : 'Utilise un lien HTTPS vers un dossier Google Drive.',
    });
    if (input === undefined) return;
    const link = sharedMods.parseDriveFolderLink(input);
    if (!link) return;
    const source = await vscode.window.showQuickPick([
      { label: 'Choisir le dossier Google Drive sur ce PC', description: 'Sélectionner la destination partagée dans Google Drive pour ordinateur', id: 'local' },
      { label: 'Utiliser seulement le lien Google Drive', description: 'Lire les mods d’un dossier accessible à tous les détenteurs du lien', id: 'link' },
    ], { title: 'Associer le dossier sur ce PC' });
    if (!source) return;
    let localPath = null;
    if (source.id === 'local') {
      const selection = await vscode.window.showOpenDialog({
        title: 'Sélectionne le même dossier dans Google Drive pour ordinateur',
        openLabel: 'Utiliser ce dossier',
        canSelectFiles: false,
        canSelectFolders: true,
        canSelectMany: false,
        defaultUri: config?.localPath ? vscode.Uri.file(config.localPath) : undefined,
      });
      if (!selection?.length) return;
      localPath = selection[0].fsPath;
    }
    config = { url: link.href, localPath };
    await sharedMods.writeConfig(repo, config);
    await testSharedMods(config);
  } catch (error) {
    vscode.window.showErrorMessage(`Dossier de synchronisation : ${error.message}`);
  }
}

const commands = {
  'modpack.sharedMods': configureSharedMods,
  'modpack.dashboard': () => openDashboard(),
  'modpack.inspectMod': async (node) => {
    const m = await pickMod(node);
    if (m) openDashboard(m.projectID);
  },
  'modpack.refresh': refresh,
  'modpack.sync': syncWithConfirm,
  'modpack.syncNoGit': () => runAndRefresh('sync', ['-NoGit'], 'Application au profil CurseForge…'),
  'modpack.export': () => runAndRefresh('export', [], 'Export du profil CurseForge…'),
  'modpack.test': async () => {
    const code = await runMp('test', [], 'Test du modpack…');
    if (code && !dashboardPanel) out.show(true);
  },
  'modpack.launch': () => runMp('launch', [], 'Ouverture du launcher Minecraft…'),
  // Clic droit sur un ou plusieurs mods (Ctrl/Maj+clic), selection du tableau de bord,
  // ou choix dans la liste ; leurs dependances suivent.
  'modpack.launchMods': async (node, nodes) => {
    let mods = (nodes && nodes.length ? nodes : [node]).map(unwrapMod).filter(Boolean);
    if (!mods.length && index && selectedModIds.length) {
      mods = selectedModIds.map((id) => index.mods.find((m) => m.projectID === id)).filter(Boolean);
    }
    if (!mods.length && index) {
      const picked = await vscode.window.showQuickPick(
        index.mods.filter((m) => m.enabled && m.folder === 'mods').map((m) => ({ label: m.name, mod: m })),
        { canPickMany: true, placeHolder: 'Mods à lancer (leurs dépendances sont ajoutées)' }
      );
      mods = (picked || []).map((p) => p.mod);
    }
    if (!mods.length) return;
    const ids = [...new Set(mods.map((m) => m.projectID))];
    await runMp('launch', ['-Mod', ids.join(',')], `Lancement de Minecraft avec ${mods.length === 1 ? mods[0].name : `${ids.length} mods`}…`);
  },
  'modpack.pack': async () => {
    if (!(await runMp('pack', [], 'Fabrication du zip…'))) {
      vscode.window.showInformationMessage('Zip prêt dans dist/.', 'Ouvrir le dossier')
        .then((c) => c && vscode.env.openExternal(vscode.Uri.file(path.join(repo, 'dist'))));
    }
  },
  'modpack.reapplyAll': async () => {
    const ok = await vscode.window.showWarningMessage(
      'Réappliquer toutes nos modifications dans le profil CurseForge ? (mp reapply -All)',
      { modal: true },
      'Réappliquer tout'
    );
    if (ok) await runAndRefresh('reapply', ['-All'], 'Réapplication de toutes nos modifs…');
  },
  'modpack.showOutput': () => out && out.show(true),
  'modpack.setBase': async () => {
    const cur = index && index.pack.base;
    const leaf = (d) => String(d || '').split(/[\\/]/).pop().toLowerCase();
    const items = ((index && index.profiles) || []).map((p) => ({
      label: `$(package) ${p.name}`,
      description: [
        cur && cur.profile && leaf(p.dir) === leaf(cur.profile) ? '✓ référence actuelle' : '',
        leaf(p.dir) === leaf(index.pack.profile) ? 'ton profil de jeu' : '',
      ].filter(Boolean).join(' · '),
      detail: p.dir,
      args: [p.dir],
    }));
    items.push({ label: '$(folder-opened) Autre dossier…', description: 'un profil CurseForge ailleurs', browse: true });
    if (cur) items.push({ label: '$(trash) Aucune référence', description: 'supprime base/', args: ['-Clear'] });
    const pick = await vscode.window.showQuickPick(items, {
      title: `Changer la référence${cur ? ` (actuelle : ${cur.name})` : ''}`,
      placeHolder: "Modpack d'origine : nos modifs = ce qui en diffère. Ton profil et le repo ne bougent pas.",
    });
    if (!pick) return;
    let args = pick.args;
    if (pick.browse) {
      const dir = await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, openLabel: 'Prendre comme référence' });
      if (!dir) return;
      args = [dir[0].fsPath];
    }
    if (args[0] !== '-Clear') {
      const name = pick.browse ? path.basename(args[0]) : pick.label.replace('$(package) ', '');
      const how = await vscode.window.showQuickPick([
        { label: `$(arrow-swap) Le pack devient ${name}`, description: 'ses mods, sa version de Minecraft et son modloader, nos modifs par-dessus (mp import)', importIt: true },
        { label: '$(git-compare) Seulement comme référence', description: 'le pack ne change pas, on compare juste nos modifs à ce modpack (mp base)' },
      ], { title: `Que faire de ${name} ?` });
      if (!how) return;
      if (how.importIt) {
        const code = await importProfile(args[0], true, `Le pack devient ${name}…`);
        if (!code) vscode.window.showInformationMessage(`Le pack est maintenant ${name}. À envoyer sur GitHub avec « Synchroniser » > Depuis GitHub.`);
        return;
      }
    }
    const code = await runAndRefresh('base', args, 'Changement de référence…');
    if (!code) vscode.window.showInformationMessage('Référence changée (base/). À envoyer sur GitHub avec « Synchroniser ».');
  },
  'modpack.import': async () => {
    const profiles = (index && index.profiles) || [];
    if (!profiles.length) {
      vscode.window.showWarningMessage('Aucun profil CurseForge détecté dans le dossier Instances.');
      return;
    }
    const pick = await vscode.window.showQuickPick(
      profiles.map((p) => ({ label: p.name, description: p.dir })),
      { placeHolder: 'Modpack installé dans CurseForge à importer comme référence' }
    );
    if (!pick) return;

    if (hasDirtyGit()) {
      const choice = await vscode.window.showWarningMessage(
        `Le repo contient des modifications non envoyées (git status).\n\n« Importer sans Git (-NoGit) » met à jour base/ et votre profil localement sans commiter.\n« Synchroniser d'abord » lance mp sync avant.`,
        { modal: true },
        'Importer sans Git (-NoGit)',
        'Synchroniser d\'abord (mp sync)'
      );
      if (choice === 'Importer sans Git (-NoGit)') {
        await importProfile(pick.description, true, `Import local de ${pick.label}…`);
      } else if (choice === 'Synchroniser d\'abord (mp sync)') {
        await syncWithConfirm();
      }
      return;
    }

    const choice = await vscode.window.showWarningMessage(
      `Le pack devient « ${pick.label} », avec nos modifs remises par-dessus.`,
      { modal: true },
      'Importer et pousser sur GitHub',
      'Importer sans Git (-NoGit)'
    );
    if (choice === 'Importer et pousser sur GitHub') {
      await importProfile(pick.description, false, `Import de ${pick.label}…`);
    } else if (choice === 'Importer sans Git (-NoGit)') {
      await importProfile(pick.description, true, `Import local de ${pick.label}…`);
    }
  },
  'modpack.findMod': async () => {
    const m = await pickMod();
    if (!m) return;
    const acts = [
      { label: '$(open-preview) Voir la fiche du mod', id: 'modpack.inspectMod' },
      m.devDir
        ? { label: '$(play) Compiler et appliquer le patch (mp dev-build)', id: 'modpack.devBuild' }
        : { label: '$(code) Décompiler / travailler sur ce mod (dev/)', id: 'modpack.focus' },
      ...(m.devDir ? [{ label: '$(code) Ouvrir le dossier dev/', id: 'modpack.focus' }] : []),
      { label: '$(file-media) Explorer / copier des assets (mp asset)', id: 'modpack.asset' },
      { label: '$(debug-restart) Réappliquer nos modifs dans le profil', id: 'modpack.reapply' },
      { label: '$(arrow-swap) Changer le côté (client / serveur)…', id: 'modpack.setSide' },
      ...(m.page ? [{ label: m.source === 'modrinth' ? '$(link-external) Page Modrinth' : '$(link-external) Page CurseForge', id: 'modpack.openPage' }] : []),
    ];
    const a = await vscode.window.showQuickPick(acts, { placeHolder: m.name });
    if (a) vscode.commands.executeCommand(a.id, { mod: m });
  },
  'modpack.filterMods': async () => {
    const presets = [
      { label: '$(search) Rechercher par texte…', type: 'text' },
      { label: '$(edit) Uniquement les mods modifiés', type: 'cat', filter: 'modified' },
      { label: '$(file-code) Uniquement les patchs Java', type: 'cat', filter: 'patched' },
      { label: '$(code) Uniquement les dossiers dev/', type: 'cat', filter: 'dev' },
      { label: '$(circle-slash) Uniquement les mods désactivés', type: 'cat', filter: 'disabled' },
      { label: '$(device-desktop) Client seulement', type: 'cat', filter: 'client' },
      { label: '$(server) Serveur seulement', type: 'cat', filter: 'server' },
      { label: '$(pin) Côtés choisis à la main (mp side)', type: 'cat', filter: 'manual' },
      { label: '$(clear-all) Tout afficher (effacer le filtre)', type: 'clear' },
    ];
    const pick = await vscode.window.showQuickPick(presets, { placeHolder: 'Filtrer « Tous les mods »' });
    if (!pick) return;
    if (pick.type === 'clear') {
      modsFilter.query = '';
      modsFilter.filter = 'all';
    } else if (pick.type === 'cat') {
      modsFilter.filter = pick.filter;
    } else {
      const q = await vscode.window.showInputBox({
        prompt: 'Filtrer les mods par nom, modId, fichier jar ou projectID',
        value: modsFilter.query,
        placeHolder: 'ex: create, jei, kubejs…',
      });
      if (q === undefined) return;
      modsFilter.query = q.trim();
    }
    refreshModsView();
  },
  'modpack.clearFilter': () => {
    modsFilter.query = '';
    modsFilter.filter = 'all';
    refreshModsView();
  },
  'modpack.toggleGroupMods': () => {
    modsFilter.grouped = !modsFilter.grouped;
    refreshModsView();
  },
  'modpack.focus': focusMod,
  'modpack.devBuild': devBuildMod,
  'modpack.reapply': async (node) => {
    const m = await pickMod(node);
    if (m) await runAndRefresh('reapply', ['-Mod', String(m.projectID)], `Réapplication des modifs de ${m.name}…`);
  },
  'modpack.asset': assetForMod,
  'modpack.setSide': (node) => setSideForMod(node),
  'modpack.openPage': async (node) => {
    const m = await pickMod(node);
    if (m && m.page) vscode.env.openExternal(vscode.Uri.parse(m.page));
  },
  'modpack.openFile': (arg) => {
    const f = unwrapFile(arg);
    if (!f) return;
    const right = vscode.Uri.file(f.path);
    if (!f.left) return vscode.commands.executeCommand('vscode.open', right);
    return vscode.commands.executeCommand('vscode.diff', vscode.Uri.file(f.left), right, `${path.basename(f.rel)} : original ↔ nous`);
  },
  'modpack.openFileDirect': (arg) => {
    const f = unwrapFile(arg);
    if (f) return vscode.commands.executeCommand('vscode.open', vscode.Uri.file(f.path));
  },
  'modpack.revealFile': (arg) => {
    const f = unwrapFile(arg);
    if (f) return vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(f.path));
  },
  'modpack.deleteFile': async (arg) => {
    const f = unwrapFile(arg);
    if (!f || !f.path || !fs.existsSync(f.path)) return;
    const ovRoot = path.resolve(repo, 'overrides');
    const resolved = path.resolve(f.path);
    if (!resolved.toLowerCase().startsWith(ovRoot.toLowerCase() + path.sep)) {
      vscode.window.showWarningMessage('Seuls les fichiers dans overrides/ peuvent être supprimés ici.');
      return;
    }
    const ok = await vscode.window.showWarningMessage(
      `Supprimer ${f.rel} du repo ?`,
      { modal: true },
      'Supprimer'
    );
    if (!ok) return;
    fs.unlinkSync(resolved);
    await refresh();
  },
  'modpack.openPatch': openPatch,
  'modpack.openProfile': () => index && vscode.env.openExternal(vscode.Uri.file(index.pack.profile)),
  'modpack.openRepo': () => repo && vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(repo), { forceNewWindow: false }),
};

function activate(context) {
  const found = findRepo();
  vscode.commands.executeCommand('setContext', 'modpack.found', !!found);
  if (!found) return;
  ({ repo, folder } = found);
  out = vscode.window.createOutputChannel('CurseForge Mod Manager');

  statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 20);
  statusBar.show();

  const views = {
    'modpack.pack': (idx, cur) => model.packNodes(idx, cur),
    'modpack.modified': (idx, cur) => model.modifiedNodes(idx, cur),
    'modpack.mods': (idx) => model.modsNodes(idx, modsFilter),
    'modpack.sides': (idx) => model.sidesNodes(idx),
  };

  for (const [id, build] of Object.entries(views)) {
    const p = new Tree(build);
    p.id = id;
    providers.push(p);
    const tv = vscode.window.createTreeView(id, {
      treeDataProvider: p,
      canSelectMany: id !== 'modpack.pack',
      showCollapseAll: id === 'modpack.modified' || id === 'modpack.sides' || id === 'modpack.mods',
    });
    if (id !== 'modpack.pack') {
      tv.onDidChangeSelection((e) => {
        const selection = (e.selection || []).map(unwrapMod).filter(Boolean);
        const node = selection[0] ? { mod: selection[0] } : null;
        if (node && node.mod) {
          selectedModId = node.mod.projectID;
          selectedModIds = [...new Set(selection.map((m) => m.projectID))];
          if (dashboardPanel) {
            dashboardPanel.webview.postMessage({ type: 'selectMods', projectID: node.mod.projectID, projectIDs: selectedModIds });
          }
        }
      });
    }
    viewsMap[id] = tv;
    context.subscriptions.push(tv);
  }

  for (const [id, fn] of Object.entries(commands)) {
    context.subscriptions.push(vscode.commands.registerCommand(id, fn));
  }

  const w = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(path.join(repo, '.mp')), 'index.json'));
  w.onDidChange(load);
  w.onDidCreate(load);
  context.subscriptions.push(w, out, statusBar, { dispose: () => modsWatcher && modsWatcher.dispose() });

  load();
  if (!index) refresh();
}

module.exports = { activate, deactivate() {} };
