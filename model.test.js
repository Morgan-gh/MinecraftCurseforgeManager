// node vscode/model.test.js  (lit .mp/index.json si present, sinon un petit exemple)
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const model = require('./model');
const { renderDashboardHtml, applyModSelection } = require('./dashboard');

const file = path.join(__dirname, '..', '.mp', 'index.json');
const sample = {
  pack: { name: 'P', version: '1', minecraft: '1.21.1', modLoader: 'neoforge-21.1.250', profile: 'C:/x/P', hasBase: true },
  mods: [
    { name: 'A', projectID: 1, patchName: '1-a', fileName: 'a.jar', folder: 'mods', enabled: true, side: 'client', sideWhy: 'choisi a la main (mp side)', status: '', patch: null, files: [], devDir: null, ids: ['mod_a'] },
    {
      name: 'B', projectID: 2, patchName: '2-b', fileName: 'b.jar', folder: 'mods', enabled: true, side: 'both', sideWhy: 'y', status: 'ajoute', patch: 'C:/r/mod-patches/2-b',
      files: [{ rel: 'config/b.toml', path: 'C:/r/overrides/config/b.toml', left: 'C:/r/base/overrides/config/b.toml', change: 'modifie' }], devDir: null, ids: ['mod_b'], page: 'https://example.com',
    },
    { name: 'D', projectID: 4, patchName: '4-d', fileName: 'd.jar', folder: 'resourcepacks', enabled: false, side: 'client', sideWhy: 'dans resourcepacks/', status: '', patch: null, files: [], devDir: 'C:/r/dev/4-d', ids: [] },
    { name: 'E', projectID: -5, patchName: '-5-e', fileName: 'e.jar', folder: 'mods', enabled: true, side: 'both', sideWhy: 'x', status: '', patch: null, files: [], devDir: null, ids: ['mod_e'], source: 'local', compat: 'demande Minecraft ~1.22' },
  ],
  removed: [{ name: 'C', projectID: 3 }],
  other: [{ rel: 'kubejs/server_scripts/test.js', path: 'C:/r/overrides/kubejs/server_scripts/test.js', left: null, change: 'ajoute' }],
  profiles: [],
};

const index = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) : sample;
for (const idx of [sample, index]) {
  const mod = model.modifiedNodes(idx, null);
  assert.strictEqual(mod.filter((n) => n.mod).length, idx.mods.filter(model.isModified).length);
  const sides = model.sidesNodes(idx);
  const total = sides.filter((n) => n.children).reduce((s, n) => s + n.children.length, 0);
  assert.strictEqual(total, idx.mods.length, 'chaque mod est dans un groupe client/serveur');
  assert.strictEqual(model.modsNodes(idx, { grouped: false }).length, idx.mods.length);
  assert.ok(model.packNodes(idx, idx.mods[0]).some((n) => n.label.startsWith('En cours')));
  assert.ok(model.packNodes(idx, null).some((n) => n.label.startsWith('Référence') && n.command.id === 'modpack.setBase'));

  const grouped = model.modsNodes(idx);
  const groupedCount = grouped.reduce((s, g) => s + g.children.length, 0);
  assert.strictEqual(groupedCount, idx.mods.length, 'modsNodes grouped couvre tous les mods');

  const stats = model.computeStats(idx);
  assert.strictEqual(stats.total, idx.mods.length);
  assert.strictEqual(stats.enabled + stats.disabled, stats.total);
  assert.strictEqual(stats.clientOnly + stats.serverOnly + stats.bothSide, stats.total);
}

const b = model.modifiedNodes(sample, null).find((n) => n.label === 'B');
assert.deepStrictEqual(b.children.map((c) => c.icon), ['file-code', 'diff-modified']);
assert.strictEqual(b.children[1].label, 'b.toml');
assert.ok(b.description.includes('ajouté au pack'));

assert.strictEqual(model.isManualSide(sample.mods[0]), true);
assert.strictEqual(model.isManualSide(sample.mods[1]), false);
assert.strictEqual(model.modContextValue(sample.mods[1]), 'mod:patch:page');
assert.strictEqual(model.modContextValue(sample.mods[2]), 'mod:dev');
assert.deepStrictEqual(model.formatFileLabel('kubejs/assets/kubejs/textures/block/x.png'), {
  name: 'x.png',
  dir: 'kubejs/assets/kubejs/textures/block',
});

assert.strictEqual(model.filterMods(sample.mods, { query: 'mod_a' }).length, 1);
const e = model.modsNodes(sample, { grouped: false }).find((n) => n.label === 'E');
assert.strictEqual(e.icon, 'warning');
assert.strictEqual(e.image, undefined, "l'alerte passe avant l'icone du mod");
const plain = { ...e.mod, compat: '', icon: 'C:/x.png' };
assert.strictEqual(model.modsNodes({ ...sample, mods: [plain] }, { grouped: false })[0].image, 'C:/x.png', 'icone du mod a la place du paquet generique');
assert.strictEqual(model.modsNodes({ ...sample, mods: [{ ...plain, enabled: false }] }, { grouped: false })[0].image, undefined, 'desactive : icone barree');
assert.ok(e.tooltip.includes('~1.22') && e.tooltip.includes('jar local') && e.description.startsWith('⚠'));
assert.strictEqual(model.filterMods(sample.mods, { filter: 'disabled' }).length, 1);
assert.strictEqual(model.filterMods(sample.mods, { filter: 'manual' }).length, 1);
assert.strictEqual(model.filterMods(sample.mods, { filter: 'dev' }).length, 1);
assert.strictEqual(model.filterMods(sample.mods, { folder: 'resourcepacks' }).length, 1);
assert.strictEqual(model.filterMods(sample.mods, { sort: 'modified' })[0].name, 'B');

// Verification syntaxique du script inline genere par dashboard.js + presence des sections
const html = renderDashboardHtml({
  index: sample,
  stats: model.computeStats(sample),
  currentId: 4,
  selectedId: 2,
  busy: null,
  lastRun: null,
  logs: ['> mp test', 'ok tout est bon'],
});
assert.ok(html.includes('Tableau de bord Modpack'));
assert.ok(html.includes('folder-filter') && html.includes('sort-mode') && html.includes('console'));
assert.ok(html.includes('data-cmd="setBase"'), 'pastille / menu pour changer la reference');
const m = html.match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/);
assert.ok(m, 'script inline present dans dashboard.js');
new vm.Script(m[1]);
assert.ok(m[1].includes('function applyModSelection'), 'logique de selection incluse dans la webview');
assert.ok(m[1].includes('/^\\s*(ECHEC|FAIL|ERREUR|Exception|Error)/i'), 'regex console correctement echappee');

// Selection de mods dans l'ordre actuellement visible (filtre et tri deja appliques)
assert.deepStrictEqual(applyModSelection([1, 2, 3, 4], [], null, 2), {
  selectedIds: [2], anchorId: 2, primaryId: 2,
});
assert.deepStrictEqual(applyModSelection([1, 2, 3, 4], [2], 2, 4, { shiftKey: true }), {
  selectedIds: [2, 3, 4], anchorId: 2, primaryId: 4,
});
assert.deepStrictEqual(applyModSelection([4, 2, 1], [4], 4, 1, { shiftKey: true }), {
  selectedIds: [4, 2, 1], anchorId: 4, primaryId: 1,
}, 'Maj+clic suit le tri visible');
assert.deepStrictEqual(applyModSelection([1, 3, 5], [1], 1, 5, { shiftKey: true }), {
  selectedIds: [1, 3, 5], anchorId: 1, primaryId: 5,
}, 'Maj+clic suit les resultats filtres');
assert.deepStrictEqual(applyModSelection([1, 2, 3, 4], [1], 1, 3, { toggleKey: true }), {
  selectedIds: [1, 3], anchorId: 3, primaryId: 3,
}, 'Ctrl+clic ajoute un mod');
assert.deepStrictEqual(applyModSelection([1, 2, 3, 4], [1, 3], 3, 1, { toggleKey: true }), {
  selectedIds: [3], anchorId: 1, primaryId: 3,
}, 'Ctrl+clic retire un mod sans perdre les autres');
assert.deepStrictEqual(applyModSelection([1, 2, 3, 4], [1], 2, 4, { shiftKey: true, toggleKey: true }), {
  selectedIds: [1, 2, 3, 4], anchorId: 2, primaryId: 4,
}, 'Ctrl+Maj+clic ajoute une plage');

// Historique git par mod
const history = require('./history');
const hids = new Map([['mod_a', 1], ['create', 2], ['create_enchantment', 3]]);
assert.strictEqual(history.ownerOf('config/create-common.toml', hids), 2);
assert.strictEqual(history.ownerOf('config/create_enchantment/x.toml', hids), 3);
assert.strictEqual(history.ownerOf('kubejs/assets/mod_a/textures/x.png', hids), 1);
assert.strictEqual(history.ownerOf('options.txt', hids), null);
const patch = [
  '@@ -1,12 +1,12 @@', ' {', '   "mods": [', '     {', '       "name": "A",', '-      "fileID": 10,', '+      "fileID": 11,', '       "projectID": 1', '     },',
  '     {', '       "name": "B",', '       "projectID": 2', '     }',
].join('\n');
const hunks = history.parseModsJsonPatch(patch);
assert.deepStrictEqual([...hunks[0].ids], [1], 'seul le mod dont une ligne change');
const log = `\x1eaaa\x1fa\x1fMorgan\x1f2026-11-29 10:00\x1fmaj\n\noverrides/config/create-common.toml\noverrides/options.txt\nmods.json\n`;
const commits = history.parseLog(log);
const touches = history.modsJsonTouches(`\x1eaaa\ndiff --git a/mods.json b/mods.json\n--- a/mods.json\n+++ b/mods.json\n${patch}\n`);
assert.deepStrictEqual(history.commitsForMod({ projectID: 2, patchName: '2-b' }, commits, touches, hids)[0].files, ['overrides/config/create-common.toml']);
assert.deepStrictEqual(history.commitsForMod({ projectID: 1, patchName: '1-a' }, commits, touches, hids)[0].files, ['mods.json']);

console.log(`ok (${fs.existsSync(file) ? 'index reel + ' : ''}exemple + dashboard + historique)`);
