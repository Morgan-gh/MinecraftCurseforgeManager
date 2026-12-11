const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

function loadExtension(vscode) {
  const context = { __dirname, module: { exports: {} }, require: (name) => name === 'vscode' ? vscode : require(name) };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(require.resolve('./extension'), 'utf8'), context);
  return context;
}

test('charge les configurations sans JAR en gardant la détection du dossier dev', (t) => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'modpack-extension-'));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const dev = path.join(repo, 'dev', '1-test');
  fs.mkdirSync(dev, { recursive: true });
  fs.mkdirSync(path.join(repo, '.mp'));
  fs.writeFileSync(path.join(repo, 'mods.json'), '{"minecraft":"1.20.1","modLoader":"fabric-0.18.1-1.20.1","mods":[]}');
  const missing = { projectID: -1, name: 'config-test', folder: 'mods', source: 'config', missing: 'JAR introuvable', icon: {} };
  fs.writeFileSync(path.join(repo, '.mp', 'index.json'), JSON.stringify({
    pack: { name: 'Pack de test' },
    mods: [missing, { projectID: 1, name: 'Test', folder: 'mods', patchName: '1-test' }],
  }));

  let sidebar;
  const statusBar = { show() {} };
  const vscode = {
    workspace: {
      workspaceFolders: [{ uri: { fsPath: dev } }],
      createFileSystemWatcher: () => ({ onDidChange() {}, onDidCreate() {} }),
    },
    commands: { executeCommand() {}, registerCommand() {} },
    window: {
      createOutputChannel() {},
      createStatusBarItem: () => statusBar,
      registerWebviewViewProvider: (id, provider) => { sidebar = provider; },
    },
    Uri: { file: (fsPath) => ({ fsPath }), joinPath: () => ({}) },
    RelativePattern: class {},
    StatusBarAlignment: { Left: 1 },
  };
  const context = loadExtension(vscode);
  context.module.exports.activate({ subscriptions: [] });
  assert.equal(statusBar.text, '$(code) Test · Modpack');

  let state;
  sidebar.resolveWebviewView({
    webview: {
      onDidReceiveMessage: (receive) => receive({ type: 'ready' }),
      postMessage: (message) => { state = message; },
    },
    onDidDispose() {},
  });
  assert.equal(state.mods.find((mod) => mod.id === -1).missing, missing.missing);
  assert.equal(state.mods.find((mod) => mod.id === -1).icon, '');
});

test('ignore une icône mal formée dans un index existant', (t) => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'modpack-extension-icon-'));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  fs.mkdirSync(path.join(repo, '.mp'));
  fs.writeFileSync(path.join(repo, 'mods.json'), '{"minecraft":"1.20.1","modLoader":"fabric-0.18.1-1.20.1","mods":[]}');
  fs.writeFileSync(path.join(repo, '.mp', 'index.json'), JSON.stringify({
    pack: { name: 'Pack de test' },
    mods: [{ projectID: 1, name: 'Test', folder: 'mods', fileName: 'test.jar', enabled: true, icon: {} }],
  }));
  const messages = [];
  const vscode = {
    workspace: { workspaceFolders: [{ uri: { fsPath: repo } }], createFileSystemWatcher: () => ({ onDidChange() {}, onDidCreate() {} }) },
    commands: { executeCommand() {}, registerCommand() {} },
    window: { createOutputChannel() {}, createStatusBarItem: () => ({ show() {} }), registerWebviewViewProvider: () => {} },
    Uri: { file: (fsPath) => ({ fsPath }), joinPath: () => ({}) },
    RelativePattern: class {}, StatusBarAlignment: { Left: 1 },
  };
  const context = loadExtension(vscode);
  context.module.exports.activate({ subscriptions: [] });
  assert.equal(messages.length, 0);
});

test('Oui pour tous valide les retraits restants et respecte les refus précédents', async () => {
  const choices = ['Non', 'Oui', 'Oui pour tous'];
  const vscode = { window: { showWarningMessage: async () => choices.shift() } };
  const items = ['a.jar', 'b.jar', 'c.jar', 'd.jar'].map((name) => ({ name }));
  const approved = await loadExtension(vscode).confirmRemovals(items, (item) => ({ message: item.name, detail: '' }));
  assert.deepEqual(Array.from(approved), ['b.jar', 'c.jar', 'd.jar']);
  assert.equal(choices.length, 0);
});

test('le lanceur embarqué transmet les options dans un dépôt sans scripts', { skip: process.platform !== 'win32' }, (t) => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'modpack sans scripts '));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  execFileSync('git', ['init', '--quiet', repo]);
  fs.writeFileSync(path.join(repo, 'mods.json'), '{"minecraft":"1.20.1","modLoader":"fabric-0.18.1-1.20.1","mods":[]}');
  const runner = path.join(__dirname, 'scripts', 'run.ps1');
  const output = execFileSync('powershell.exe', [
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', runner, '-RepoRoot', repo, 'test', '-RepoOnly',
  ], { encoding: 'utf8' });
  assert.match(output, /mods\.json : 0 addons/);
});
