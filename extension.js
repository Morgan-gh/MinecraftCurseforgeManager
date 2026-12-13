// Extension VS Code du modpack : lit .mp/index.json (ecrit par `mp index`), anime les vues, le tableau de bord et les commandes mp.
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const model = require('./model');
const { renderDashboardHtml, applyModSelection } = require('./dashboard');
const { renderSidebarHtml } = require('./sidebar');
const history = require('./history');
const sharedMods = require('./shared-mods');
const driveAuth = require('./drive-auth');
const syncDrive = require('./sync-drive');

const MAX_LOG_LINES = 350;

let repo = null; // dossier du modpack (celui qui contient mods.json)
let folder = null; // dossier ouvert dans VS Code (le repo, ou dev/<mod>)
let index = null;
let current = null; // mod dont le dossier dev/ est ouvert
let out;
let statusBar;
let dashboardPanel = null;
let sidebarView = null;
let mediaUri;
let secrets;
let syncing = false;
const filePickers = new WeakMap();
let selectedModId = null;
let selectedModIds = [];
let sidebarAnchor = null;
let busyTitle = null;
let lastRun = null;
let logBuffer = [];

const modsFilter = { query: '', filter: 'all', folder: 'mods', grouped: false };

// Le repo est le dossier ouvert ou un de ses parents (VS Code ouvert sur dev/<mod>/)
function findRepo() {
  for (const f of vscode.workspace.workspaceFolders || []) {
    let d = f.uri.fsPath;
    for (let i = 0; i < 6; i++) {
      try {
        const text = fs.readFileSync(path.join(d, 'mods.json'), 'utf8');
        const pack = JSON.parse(text.replace(/^\uFEFF/, '').replace(/^\s*\/\/.*$/gm, '').replace(/,(\s*\])/g, '$1'));
        if (typeof pack?.minecraft === 'string' && typeof pack.modLoader === 'string' && Array.isArray(pack.mods)) {
          return { repo: d, folder: f.uri.fsPath };
        }
      } catch { /* Ce dossier ne contient pas de liste de mods valide. */ }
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

function selectedPackName() {
  if (!index) return null;
  return index.profiles?.find((profile) => samePath(profile.dir, index.pack.profile))?.name || index.pack.name;
}

function syncSidebar() {
  if (!sidebarView) return;
  const rows = index ? model.modsNodes(index, modsFilter) : [];
  const toItem = ({ mod }, group) => ({
    id: mod.projectID,
    name: mod.name,
    enabled: mod.enabled,
    missing: mod.missing || '',
    configCount: mod.configFiles?.length || 0,
    fileCount: (mod.configFiles?.length || 0) + (mod.files?.length || 0),
    icon: typeof mod.icon === 'string' && mod.icon ? sidebarView.webview.asWebviewUri(vscode.Uri.file(mod.icon)).toString() : '',
    search: [mod.name, mod.fileName, mod.projectID, ...(mod.ids || [])].join(' ').toLowerCase(),
    group,
  });
  sidebarView.webview.postMessage({
    type: 'mods',
    pack: selectedPackName(),
    profiles: index?.profiles?.map((profile) => ({ name: profile.name, dir: profile.dir })) || [],
    activeProfile: index?.pack?.profile,
    total: index?.mods.filter((mod) => mod.folder === 'mods').length || 0,
    filter: modsFilter.filter,
    selections: selectedModIds,
    mods: rows.flatMap((row) => row.children ? row.children.map((child) => toItem(child, row.label)) : [toItem(row)]),
  });
}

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
  return { ...index, mods: index.mods.map((m) => (typeof m.icon === 'string' && m.icon ? { ...m, iconUri: web.asWebviewUri(vscode.Uri.file(m.icon)).toString() } : m)) };
}

function buildDashboardPayload() {
  return {
    type: 'state',
    index: dashboardIndex(),
    packTitle: selectedPackName(),
    brandUri: dashboardPanel?.webview.asWebviewUri(vscode.Uri.joinPath(mediaUri, 'icon.png')).toString(),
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
    if (statusBar) {
      statusBar.text = '$(package) Modpack';
      statusBar.tooltip = 'Ouvrir le tableau de bord Modpack';
    }
    return;
  }

  const stats = model.computeStats(index);
  const p = index.pack;

  if (dashboardPanel) dashboardPanel.title = selectedPackName() + ' · CurseForge Mod Manager';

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
    ? index.mods.find((m) => samePath(m.devDir, folder) ||
        (m.patchName && samePath(path.join(repo, 'dev', m.patchName), folder))) || null
    : null;
  if (current && !selectedModId) selectedModId = current.projectID;
  if (selectedModId && !selectedModIds.length) selectedModIds = [selectedModId];
  if (index) {
    selectedModIds = selectedModIds.filter((id) => index.mods.some((m) => m.projectID === id));
    if (!selectedModIds.includes(selectedModId)) selectedModId = selectedModIds[0] || null;
  }
  updateViewChrome();
  syncSidebar();
  syncDashboard();
  watchProfileMods();
}

// Jar pose a la main dans mods/ du profil : mp add l'ajoute a mods.json et dit s'il est compatible
let modsWatcher = null;
let packWatcher = null;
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
  if (packWatcher) packWatcher.dispose();
  modsDir = dir;
  modsWatcher = null;
  packWatcher = null;
  if (!dir || !fs.existsSync(dir)) return;
  modsWatcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(dir), '*.jar'));
  // 3 s : le temps que la copie finisse et que l'app CurseForge note le mod (sinon il serait pris pour un jar local)
  modsWatcher.onDidCreate(() => {
    if (importingDriveMods || syncing) return;
    clearTimeout(addTimer);
    addTimer = setTimeout(addDroppedMods, 3000);
  });
  const packsDir = index && index.pack && index.pack.profile ? path.join(index.pack.profile, 'shaderpacks') : null;
  if (packsDir && fs.existsSync(packsDir)) {
    packWatcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(packsDir), '*.zip'));
    packWatcher.onDidCreate(() => {
      if (importingDriveMods || syncing) return;
      clearTimeout(addTimer);
      addTimer = setTimeout(addDroppedMods, 3000);
    });
  }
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

function spawnMp(script, args) {
  return cp.spawn('powershell.exe', [
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'scripts', 'run.ps1'),
    '-RepoRoot', repo, script, ...args,
  ], { cwd: repo });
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
    const p = spawnMp(script, args);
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
    const p = spawnMp(script, args);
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

async function publishModList() {
  const localChanges = await gitAsync(['status', '--porcelain', '--', 'mods.json', 'MODS.md']);
  await gitAsync(['fetch', '--quiet']);
  const [head, upstream] = await Promise.all([gitAsync(['rev-parse', 'HEAD']), gitAsync(['rev-parse', '@{upstream}'])]);
  const ahead = head.trim() !== upstream.trim();
  if (ahead) {
    try { await gitAsync(['merge-base', '--is-ancestor', '@{upstream}', 'HEAD']); }
    catch { throw new Error('Branches locale et GitHub différentes. La liste appliquée reste locale.'); }
    const [names, messages] = await Promise.all([
      gitAsync(['log', '--format=', '--name-only', 'HEAD', '^@{upstream}']),
      gitAsync(['log', '--format=%s', 'HEAD', '^@{upstream}']),
    ]);
    if (names.trim().split(/\s+/).some((item) => !['MODS.md', 'mods.json'].includes(item)) ||
        messages.trim().split(/\r?\n/).some((item) => item !== 'Synchronise la liste des mods')) {
      throw new Error('Des commits locaux doivent être envoyés séparément avant de publier la liste.');
    }
  }
  if (localChanges.trim()) {
    await gitAsync(['add', '--', 'mods.json', 'MODS.md']);
    await gitAsync(['commit', '--only', '-m', 'Synchronise la liste des mods', '--', 'mods.json', 'MODS.md']);
  }
  if (ahead || localChanges.trim()) await gitAsync(['push']);
}

async function confirmRemovals(items, describe) {
  const approved = [];
  for (const [i, item] of items.entries()) {
    const { message, detail } = describe(item);
    const remaining = items.length - i;
    const options = remaining > 1 ? ['Oui', 'Oui pour tous', 'Non'] : ['Oui', 'Non'];
    const choice = await vscode.window.showWarningMessage(message, {
      modal: true,
      detail: remaining > 1 ? `${detail}\n\n« Oui pour tous » valide les ${remaining} éléments restants.` : detail,
    }, ...options);
    if (!choice) return null;
    if (choice === 'Oui') approved.push(item.name);
    if (choice === 'Oui pour tous') return approved.concat(items.slice(i).map((next) => next.name));
  }
  return approved;
}

async function chooseDriveVersion(conflict) {
  const local = conflict.local;
  const remote = conflict.remote;
  const choice = await vscode.window.showQuickPick([
    {
      label: `Local — ${local.fileName}`,
      description: `${local.sha1} · ${local.path}`,
      detail: 'Conserver le JAR du profil et supprimer la version Google Drive.',
      value: 'local',
    },
    {
      label: `Google Drive — ${remote.name}`,
      description: `${remote.sha1Checksum} · dossier partagé Google Drive`,
      detail: 'Télécharger cette version dans le profil et supprimer la version locale.',
      value: 'drive',
    },
  ], {
    title: `Deux versions différentes pour ${local.fileName}`,
    placeHolder: 'Choisis la version à conserver',
    ignoreFocusOut: true,
  });
  if (!choice) return null;
  const target = choice.value === 'local' ? 'Google Drive' : 'locale';
  const confirm = await vscode.window.showWarningMessage(
    `Supprimer la version ${target} de ${local.fileName} ?`,
    { modal: true, detail: choice.value === 'local'
      ? 'Le fichier Drive sera supprimé définitivement du dossier partagé.'
      : 'Le fichier local sera remplacé par la version Google Drive.' },
    'Supprimer', 'Annuler'
  );
  return confirm === 'Supprimer' ? choice.value : null;
}

async function cleanConfigs() {
  const instance = index?.pack?.profile;
  if (!instance || syncing || busyTitle || adding || importingDriveMods) return;
  syncing = true;
  let staging;
  try {
    clearTimeout(addTimer);
    const mp = path.join(repo, '.mp');
    await fs.promises.mkdir(mp, { recursive: true });
    staging = await fs.promises.mkdtemp(path.join(mp, 'clean-'));
    const args = ['-Instance', instance, '-Work', staging];
    if (await runMp('clean', ['-Action', 'Scan', ...args], 'Recherche des configurations orphelines…')) return;
    const planFile = path.join(staging, 'clean.json');
    const plan = JSON.parse(await fs.promises.readFile(planFile, 'utf8'));
    if (!plan.groups.length) {
      vscode.window.showInformationMessage('Aucune configuration orpheline détectée.');
      return;
    }
    const display = (file) => `${file.area === 'profile' ? 'Profil' : 'overrides'}/${file.rel}`;
    for (const group of plan.groups) out.appendLine(`${group.name}\n${group.files.map(display).join('\n')}`);
    out.show(true);
    plan.approved = await confirmRemovals(plan.groups, (group) => ({
      message: `Retirer les configurations sans mod associé pour « ${group.name} » ?`,
      detail: group.files.map(display).join('\n') + '\n\nLes fichiers seront sauvegardés dans config-removed/. La liste complète est dans la sortie CurseForge Mod Manager.',
    }));
    if (!plan.approved?.length) return;
    if (!samePath(index?.pack?.profile, instance)) throw new Error('Le profil actif a changé depuis la vérification.');
    await fs.promises.writeFile(planFile, JSON.stringify(plan), 'utf8');
    if (await runAndRefresh('clean', ['-Action', 'Apply', ...args], 'Nettoyage des configurations…')) return;
    const result = JSON.parse(await fs.promises.readFile(planFile, 'utf8'));
    vscode.window.showInformationMessage(`${result.moved} fichier(s) retiré(s). Les chemins des sauvegardes figurent dans la sortie CurseForge Mod Manager.`);
  } catch (error) {
    out.appendLine(error.stack || error.message);
    vscode.window.showErrorMessage('Nettoyage : ' + error.message);
  } finally {
    syncing = false;
    if (staging) await fs.promises.rm(staging, { recursive: true, force: true }).catch((error) => out.appendLine(error.message));
  }
}

async function syncWithConfirm(withGit = true) {
  if (syncing || busyTitle || adding || importingDriveMods || !index?.pack?.profile) return;
  const pick = withGit ? await vscode.window.showQuickPick([
    { label: 'Local', detail: 'Applique le fichier mods.json local, ajoute les nouveaux JAR et publie la liste sur GitHub.', source: 'local' },
    { label: 'GitHub', detail: 'Récupère la liste de la branche GitHub suivie et l’applique au profil.', source: 'github' },
    { label: 'CurseForge', detail: 'Prend la liste du profil CurseForge et la publie sur GitHub.', source: 'curseforge' },
  ], { title: 'Synchroniser', placeHolder: 'Choisis la liste de mods à prendre en compte' }) : { source: 'local' };
  if (!pick || syncing || busyTitle || adding || importingDriveMods || !index?.pack?.profile) return;
  const instance = index.pack.profile;
  let staging;
  let report;
  syncing = true;
  try {
    clearTimeout(addTimer);
    const mp = path.join(repo, '.mp');
    await fs.promises.mkdir(mp, { recursive: true });
    staging = await fs.promises.mkdtemp(path.join(mp, 'sync-'));
    const args = ['-Instance', instance, '-From', pick.source, '-Work', staging, ...(withGit ? [] : ['-ExactList'])];
    const code = await runMp('sync-plan', ['-Action', 'Plan', ...args], 'Préparation de la liste des mods…');
    if (code) return;
    const planFile = path.join(staging, 'plan.json');
    const plan = JSON.parse(await fs.promises.readFile(planFile, 'utf8'));
    if (plan.removals.length) out.appendLine('JAR à retirer du profil :\n' + plan.removals.map((mod) => mod.name).join('\n'));
    plan.approvedRemovals = await confirmRemovals(plan.removals, (mod) => ({
      message: `Retirer « ${mod.name} » du profil ?`,
      detail: 'Le JAR sera déplacé dans mods-removed/. La liste complète est dans la sortie CurseForge Mod Manager.',
    }));
    if (!plan.approvedRemovals) return;
    if (!samePath(index?.pack?.profile, instance)) throw new Error('Le profil actif a changé pendant la synchronisation.');
    let config;
    try { config = await sharedMods.readConfig(repo); } catch (error) { out.appendLine(error.message); }
    report = await vscode.window.withProgress({
      location: vscode.ProgressLocation.Notification, title: 'Téléchargements et envois Google Drive…',
    }, () => syncDrive.transferPlan(
      plan, staging, config, secrets,
      (line) => { out.appendLine(line); pushLogs(line); },
      chooseDriveVersion,
    ));
    if (!samePath(index?.pack?.profile, instance)) throw new Error('Le profil actif a changé pendant la synchronisation.');
    await fs.promises.writeFile(planFile, JSON.stringify(plan), 'utf8');
    const applied = await runAndRefresh('sync-plan', ['-Action', 'Apply', ...args], 'Application de la liste au profil…');
    if (applied) return;
    if (withGit && pick.source !== 'github') {
      try { await publishModList(); } catch (error) {
        vscode.window.showWarningMessage('Profil mis à jour. Publication GitHub non terminée : ' + (error.stderr?.trim() || error.message));
      }
    }
    const summary = report.downloaded + ' téléchargé(s), ' + report.uploaded + ' envoyé(s) sur Drive, ' + (plan.reasons?.length || 0) + ' introuvable(s).';
    if (report.pending) vscode.window.showWarningMessage(summary + ' ' + report.pending + ' envoi(s) en attente : vérifie les droits dans Google Drive.');
    else vscode.window.showInformationMessage(summary);
  } catch (error) {
    out.appendLine(error.stack || error.message);
    vscode.window.showErrorMessage('Synchronisation : ' + error.message);
  } finally {
    syncing = false;
    if (staging) await fs.promises.rm(staging, { recursive: true, force: true }).catch((error) => out.appendLine(error.message));
  }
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

function openDashboard(selectProjectId, tab) {
  if (selectProjectId) {
    selectedModId = selectProjectId;
    selectedModIds = [selectProjectId];
    syncSidebar();
  }

  if (dashboardPanel) {
    dashboardPanel.reveal(vscode.ViewColumn.One);
    if (selectProjectId) dashboardPanel.webview.postMessage({ type: 'selectMod', projectID: selectProjectId });
    else if (tab) dashboardPanel.webview.postMessage({ type: 'openTab', tab });
    return;
  }

  dashboardPanel = vscode.window.createWebviewPanel(
    'modpack.dashboard',
    index ? `${selectedPackName()} · CurseForge Mod Manager` : 'CurseForge Mod Manager',
    vscode.ViewColumn.One,
    { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [vscode.Uri.file(path.join(repo, '.mp', 'icons')), mediaUri] }
  );

  const panel = dashboardPanel;
  dashboardPanel.webview.html = renderDashboardHtml({ ...buildDashboardPayload(), initialTab: tab }, dashboardPanel.webview.cspSource);
  dashboardPanel.onDidDispose(() => { dashboardPanel = null; });
  dashboardPanel.webview.onDidReceiveMessage(async (msg) => {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'ready') {
      syncDashboard();
      return;
    }
    if (msg.type === 'drive') {
      await handleDriveAction(panel, msg);
      return;
    }
    if (msg.type === 'openConfigFile') {
      await openPickedFile(panel.webview, msg);
      return;
    }
    if (msg.type === 'selected') {
      selectedModId = Number(msg.projectID) || null;
      selectedModIds = Array.isArray(msg.projectIDs)
        ? [...new Set(msg.projectIDs.map(Number).filter(Number.isFinite))]
        : (selectedModId == null ? [] : [selectedModId]);
      syncSidebar();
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
        clean: 'modpack.clean',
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
        addLocal: 'modpack.addLocal',
      };
      if (map[msg.name]) vscode.commands.executeCommand(map[msg.name]);
      return;
    }
    if (msg.type === 'modAction') {
      const requestedIds = Array.isArray(msg.projectIDs) ? msg.projectIDs.map(Number).filter(Number.isFinite) : [];
      const requestedMods = index ? requestedIds.map((id) => index.mods.find((x) => x.projectID === id)).filter(Boolean) : [];
      const m = index && index.mods.find((x) => x.projectID === Number(msg.projectID));
      if (!m) return;
      if (msg.action === 'config' || msg.action === 'configFolder') {
        await openModConfig(m, panel.webview, msg.action === 'configFolder');
        return;
      }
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
  vscode.commands.executeCommand('setContext', 'modpack.modsFiltered', Boolean(modsFilter.query) || modsFilter.filter !== 'all');
  syncSidebar();
}

async function offerDriveMods(instance, { manual = false } = {}) {
  if (!instance || busyTitle || importingDriveMods || syncing) return;
  importingDriveMods = true;
  let staging;
  try {
    const config = await sharedMods.readConfig(repo);
    if (!config) return;
    const connection = await vscode.window.withProgress({
      location: vscode.ProgressLocation.Notification,
      title: 'Recherche des mods Google Drive absents du profil…',
    }, () => syncDrive.openFolder(config, secrets));
    const names = await fs.promises.readdir(path.join(instance, 'mods')).catch((e) => {
      if (e.code === 'ENOENT') return [];
      throw e;
    });
    const existing = new Set(names.map((name) => name.replace(/\.disabled$/i, '').toLowerCase()));
    const unique = new Set();
    const files = connection.files.filter((file) => {
      const key = file.name.toLowerCase();
      if (!sharedMods.isJarName(file.name) || existing.has(key) || unique.has(key)) return false;
      unique.add(key);
      return true;
    });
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
        try { await syncDrive.downloadJar(file, staging, connection.token); staged++; }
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
  if (syncing || busyTitle || adding || importingDriveMods) return 1;
  const previous = index?.pack?.profile;
  const code = await runAndRefresh('import', [instance, '-PreserveProfileFiles', ...(noGit ? ['-NoGit'] : [])], title);
  const active = index?.pack?.profile;
  if (!code && samePath(active, instance) && !samePath(active, previous)) await offerDriveMods(active);
  return code;
}

async function handleDriveAction(panel, msg) {
  const reply = (data = {}) => panel.webview.postMessage({ type: 'driveState', ...data });
  const result = (text, tone = 'ok') => reply({ feedback: { text, tone } });
  try {
    if (msg.action === 'save') {
      const url = sharedMods.parseDriveFolderLink(String(msg.url || ''));
      if (!url) return result('Colle un lien HTTPS vers un dossier Google Drive.', 'error');
      const config = { url: url.href };
      await sharedMods.writeConfig(repo, config);
      return reply({ config, feedback: { text: 'Dossier partagé enregistré.', tone: 'ok' } });
    }
    const config = await sharedMods.readConfig(repo);
    if (msg.action === 'load') return reply({ config, connected: !!(await secrets.get(driveAuth.SESSION_KEY)) });
    if (msg.action === 'connect') {
      let raw = await secrets.get(driveAuth.CLIENT_KEY);
      if (!raw) {
        const pick = await vscode.window.showOpenDialog({ canSelectMany: false, filters: { JSON: ['json'] },
          title: 'Sélectionne le JSON du client OAuth Google (Application de bureau)' });
        if (!pick?.length) return reply();
        raw = JSON.stringify(driveAuth.readClient(await fs.promises.readFile(pick[0].fsPath, 'utf8')));
      }
      await driveAuth.connect(secrets, JSON.parse(raw), (url) => vscode.env.openExternal(vscode.Uri.parse(url)));
      let feedback = { text: 'Compte Google connecté. Enregistre un lien Drive pour tester les droits.', tone: 'ok' };
      if (config) {
        const test = await syncDrive.testConnection(config, secrets);
        feedback = {
          text: test.uploaded && test.cleaned
            ? `Compte connecté · lecture OK · envoi et suppression de test OK · ${test.files} JAR trouvé(s).`
            : `Compte connecté · ${test.reason || 'test du dossier incomplet'}`,
          tone: test.uploaded && test.cleaned ? 'ok' : 'warn',
        };
      }
      return reply({ connected: true, feedback });
    }
    if (msg.action === 'disconnect') {
      await secrets.delete(driveAuth.SESSION_KEY);
      await secrets.delete(driveAuth.CLIENT_KEY);
      return reply({ connected: false, feedback: { text: 'Compte Google déconnecté de ce plugin.', tone: 'ok' } });
    }
    if (!config) return result('Enregistre d’abord un dossier Google Drive.', 'warn');
    if (msg.action === 'open') {
      const link = sharedMods.parseDriveFolderLink(config.url || '');
      if (!link || !(await vscode.env.openExternal(vscode.Uri.parse(link.href)))) {
        return result('Impossible d’ouvrir le dossier Google Drive.', 'error');
      }
    } else if (msg.action === 'remove') {
      const choice = await vscode.window.showWarningMessage('Retirer le lien Google Drive de ce modpack ?', { modal: true }, 'Retirer le lien');
      if (choice !== 'Retirer le lien') return reply();
      await sharedMods.writeConfig(repo, null);
      return reply({ config: null, feedback: { text: 'Lien retiré du modpack.', tone: 'ok' } });
    } else if (msg.action === 'check') {
      const test = await syncDrive.testConnection(config, secrets);
      return result(test.uploaded && test.cleaned
        ? `Connexion, lecture et upload OK · ${test.files} JAR trouvé(s). Le fichier de test a été supprimé.`
        : `Lecture OK · ${test.reason || 'upload non vérifié'}`, test.uploaded && test.cleaned ? 'ok' : 'warn');
    } else if (msg.action === 'add') {
      await offerDriveMods(index?.pack?.profile, { manual: true });
    } else if (msg.action === 'upload') {
      const report = await uploadMissingLocalMods(config, panel.webview);
      if (report) return result(report.text, report.tone);
    }
    return reply();
  } catch (error) {
    return result(error.message, 'error');
  }
}

async function uploadMissingLocalMods(config, webview) {
  const instance = index?.pack?.profile;
  if (!instance || syncing || importingDriveMods || busyTitle || adding) return { text: 'Attends la fin de la commande en cours.', tone: 'warn' };
  let staging;
  syncing = true;
  const showProgress = (progress) => webview.postMessage({ type: 'uploadProgress', progress });
  try {
    showProgress({ label: 'Lecture du dossier Google Drive…' });
    const connection = await syncDrive.openFolder(config, secrets);
    if (!connection.write) throw new Error('Connecte un compte Google avec le droit d’ajouter des fichiers.');
    const mp = path.join(repo, '.mp');
    await fs.promises.mkdir(mp, { recursive: true });
    staging = await fs.promises.mkdtemp(path.join(mp, 'upload-'));
    const args = ['-Instance', instance, '-Work', staging];
    showProgress({ label: 'Recherche des JAR locaux…' });
    const code = await runMp('sync-plan', ['-Action', 'Upload', ...args], 'Inventaire des mods locaux…');
    if (code) throw new Error('Impossible de préparer la liste des JAR à envoyer. Consulte la sortie VS Code.');
    const planFile = path.join(staging, 'plan.json');
    const plan = JSON.parse(await fs.promises.readFile(planFile, 'utf8'));
    const candidates = plan.uploads || [];
    if (!candidates.length) return { text: 'Ce profil ne contient aucun JAR local hors CurseForge à envoyer.', tone: 'ok' };
    const missing = candidates.filter((file) => !syncDrive.findSharedJar(connection.files, file));
    if (!missing.length) return { text: 'Toutes les versions locales hors CurseForge sont déjà sur Drive.', tone: 'ok' };
    showProgress(null);
    const chosen = await vscode.window.showQuickPick(missing.map((file) => ({ label: file.fileName, picked: true, file })), {
      canPickMany: true,
      title: 'Envoyer les mods locaux vers Google Drive',
      placeHolder: 'Coche les JAR hors CurseForge à partager dans ' + (connection.folder.name || 'le dossier Drive'),
    });
    if (!chosen?.length) return;
    plan.uploads = chosen.map((item) => item.file);
    let lastPercent = -1;
    let lastName;
    const report = await vscode.window.withProgress({
      location: vscode.ProgressLocation.Notification, title: 'Envoi des mods locaux vers Google Drive',
    }, (progress) => syncDrive.uploadLocalJars(plan, staging, connection, (line) => {
      out.appendLine(line);
      pushLogs(line);
    }, ({ loaded, total, name }) => {
      const percent = total ? Math.min(99, Math.floor(100 * loaded / total)) : 0;
      if (percent === lastPercent && name === lastName) return;
      progress.report({ increment: percent - Math.max(0, lastPercent), message: name });
      showProgress({ label: name, percent });
      lastName = name;
      lastPercent = percent;
    }));
    if (report.uploaded || report.present) {
      showProgress({ label: 'Mise à jour de la liste des mods…', percent: 99 });
      await fs.promises.writeFile(planFile, JSON.stringify(plan), 'utf8');
      const saved = await runAndRefresh('sync-plan', ['-Action', 'RecordUploads', ...args], 'Enregistrement des mods partagés…');
      if (saved) return { text: report.uploaded + ' JAR envoyé(s). Les références Drive restent à enregistrer dans la liste locale.', tone: 'warn' };
    }
    if (!report.failed) showProgress({ label: 'Envoi terminé', percent: 100 });
    return { text: report.uploaded + ' JAR envoyé(s).' + (report.failed ? ' ' + report.failed + ' échec(s). Détails dans Sortie VS Code.' : ''),
      tone: report.failed ? 'warn' : 'ok' };
  } finally {
    showProgress(null);
    syncing = false;
    if (staging) await fs.promises.rm(staging, { recursive: true, force: true }).catch((error) => out.appendLine(error.message));
  }
}

async function addLocalMod() {
  const instance = index?.pack?.profile;
  if (!instance || syncing || importingDriveMods || adding || busyTitle) return;
  const selected = await vscode.window.showOpenDialog({ canSelectMany: true, filters: { 'Mods et shaderpacks': ['jar', 'zip'] },
    openLabel: 'Ajouter au profil', title: 'Choisis les mods ou shaderpacks à ajouter au profil CurseForge' });
  if (!selected?.length || syncing || busyTitle || !samePath(index?.pack?.profile, instance)) return;
  const staging = await fs.promises.mkdtemp(path.join(repo, '.mp', 'local-jars-'));
  importingDriveMods = true;
  try {
    for (const uri of selected) await sharedMods.stageJar({ name: path.basename(uri.fsPath), source: uri.fsPath }, staging);
    await runAndRefresh('drive-mods', ['-Instance', instance, '-Source', staging, '-Local'], 'Ajout des mods locaux…');
  } catch (error) {
    vscode.window.showErrorMessage('Ajout local : ' + error.message);
  } finally {
    importingDriveMods = false;
    await fs.promises.rm(staging, { recursive: true, force: true });
  }
}

async function selectSidebarProfile(dir) {
  if (syncing || busyTitle || importingDriveMods || adding || samePath(dir, index?.pack?.profile)) return;
  if (!index?.profiles?.some((profile) => samePath(profile.dir, dir))) return;
  const code = await runAndRefresh('sync-plan', ['-Action', 'Select', '-From', 'curseforge', '-Instance', dir], 'Changement de profil CurseForge…');
  if (!code && samePath(index?.pack?.profile, dir)) await offerDriveMods(dir);
}

async function getModFileStatuses(files) {
  const paths = [...new Set(files.map((file) => 'overrides/' + file.rel))];
  const [tracked, worktree] = await Promise.all([
    gitAsync(['--literal-pathspecs', 'ls-files', '-z', '--', ...paths]),
    gitAsync(['--literal-pathspecs', 'status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all', '--', ...paths]),
  ]);
  const indexed = new Set(tracked.split('\0'));
  const status = new Map(worktree.split('\0').filter(Boolean).map((line) => [line.slice(3), line.slice(0, 2)]));
  return Promise.all(files.map(async (file) => {
    const name = 'overrides/' + file.rel;
    const flag = status.get(name);
    if (flag === '??') return 'U';
    if (flag && /^(DD|AU|UD|UA|DU|AA|UU)$/.test(flag)) return 'C';
    if (flag?.includes('D')) return 'D';
    if (flag?.includes('A')) return 'A';
    if (flag?.includes('M')) return 'M';
    if (!indexed.has(name)) return 'U';
    const reference = path.join(repo, name);
    if (samePath(reference, file.path)) return '';
    try {
      const [local, checked] = await Promise.all([fs.promises.readFile(file.path), fs.promises.readFile(reference)]);
      return local.equals(checked) ? '' : 'M';
    } catch { return ''; }
  }));
}

async function openModConfig(mod, webview, folder = false) {
  const entries = new Map();
  for (const file of [...(folder ? mod?.files || [] : []), ...(mod?.configFiles || [])]) {
    if (file.rel && file.path && fs.existsSync(file.path)) entries.set(file.rel, file);
  }
  const files = [...entries.values()].sort((a, b) => a.rel.localeCompare(b.rel, 'fr'));
  if (!files.length) return;
  if (files.length === 1 && !folder) {
    return vscode.commands.executeCommand('vscode.open', vscode.Uri.file(files[0].path));
  }
  const statuses = await getModFileStatuses(files).catch(() => []);
  const token = require('crypto').randomUUID();
  filePickers.set(webview, { token, files });
  return webview.postMessage({ type: 'filePicker', token, name: mod.name, files: files.map((file, key) => ({ key, rel: file.rel, status: statuses[key] })) });
}

async function openPickedFile(webview, msg) {
  const picker = filePickers.get(webview);
  if (!picker || picker.token !== msg.token || !Number.isInteger(msg.key)) return;
  const file = picker.files[msg.key];
  filePickers.delete(webview);
  if (file && fs.existsSync(file.path)) await vscode.commands.executeCommand('vscode.open', vscode.Uri.file(file.path));
}

const commands = {
  'modpack.sharedMods': () => openDashboard(undefined, 'drive'),
  'modpack.dashboard': () => openDashboard(),
  'modpack.addLocal': addLocalMod,
  'modpack.inspectMod': async (node) => {
    const m = await pickMod(node);
    if (m) openDashboard(m.projectID);
  },
  'modpack.refresh': refresh,
  'modpack.sync': () => syncWithConfirm(),
  'modpack.syncNoGit': () => syncWithConfirm(false),
  'modpack.clean': cleanConfigs,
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
    mods = mods.filter((mod) => mod.enabled && mod.folder === 'mods' && !mod.missing);
    if (!mods.length) return;
    const ids = [...new Set(mods.map((m) => m.projectID))];
    await runMp('launch', ['-Mod', ids.join(',')], `Lancement de Minecraft avec ${mods.length === 1 ? mods[0].name : `${ids.length} mods`}…`);
  },
  'modpack.pack': async () => {
    const instance = index?.pack?.profile;
    if (!(await runMp('pack', instance ? ['-Instance', instance] : [], 'Création du ZIP CurseForge avec les mods locaux…'))) {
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
  secrets = context.secrets;
  out = vscode.window.createOutputChannel('CurseForge Mod Manager');

  statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 20);
  statusBar.show();

  mediaUri = vscode.Uri.joinPath(context.extensionUri, 'media');
  context.subscriptions.push(vscode.window.registerWebviewViewProvider('modpack.sidebar', {
    resolveWebviewView(view) {
      sidebarView = view;
      view.webview.options = { enableScripts: true, localResourceRoots: [vscode.Uri.file(path.join(repo, '.mp', 'icons'))] };
      view.webview.onDidReceiveMessage(async (msg) => {
        if (msg?.type === 'ready') syncSidebar();
        else if (msg?.type === 'dashboard') openDashboard();
        else if (msg?.type === 'addLocal') await addLocalMod();
        else if (msg?.type === 'profile' && typeof msg.dir === 'string') await selectSidebarProfile(msg.dir);
        else if (msg?.type === 'openConfigFile') await openPickedFile(view.webview, msg);
        else if (msg?.type === 'filter' && ['all', 'modified', 'patched', 'dev', 'disabled', 'missing', 'client', 'server', 'both', 'manual'].includes(msg.filter)) {
          modsFilter.filter = msg.filter;
          refreshModsView();
        } else {
          const mod = index?.mods.find((item) => item.projectID === msg?.id);
          if (!mod) return;
          if (msg.type === 'inspect') openDashboard(mod.projectID, 'mods');
          else if (msg.type === 'config' || msg.type === 'configFolder') await openModConfig(mod, view.webview, msg.type === 'configFolder');
          else if (msg.type === 'select') {
            const allowed = new Set(model.filterMods(index.mods, modsFilter).map((item) => item.projectID));
            const ids = Array.isArray(msg.ids) ? msg.ids.filter((id) => allowed.has(id)) : [mod.projectID];
            const selection = applyModSelection(ids, selectedModIds, sidebarAnchor, mod.projectID, { shiftKey: !!msg.range, toggleKey: !!msg.toggle });
            selectedModId = selection.primaryId;
            selectedModIds = selection.selectedIds;
            sidebarAnchor = selection.anchorId;
            syncSidebar();
            dashboardPanel?.webview.postMessage({ type: 'selectMods', projectID: selectedModId, projectIDs: selectedModIds });
          }
        }
      });
      view.onDidDispose(() => { if (sidebarView === view) sidebarView = null; });
      view.webview.html = renderSidebarHtml(view.webview.cspSource);
    },
  }));

  for (const [id, fn] of Object.entries(commands)) {
    context.subscriptions.push(vscode.commands.registerCommand(id, fn));
  }

  const w = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(path.join(repo, '.mp')), 'index.json'));
  w.onDidChange(load);
  w.onDidCreate(load);
  context.subscriptions.push(w, out, statusBar, { dispose: () => {
    if (modsWatcher) modsWatcher.dispose();
    if (packWatcher) packWatcher.dispose();
  } });

  load();
  if (!index) refresh();
}

module.exports = { activate, deactivate() {} };
