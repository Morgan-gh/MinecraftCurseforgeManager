// Historique git par mod : quels commits touchent ses fichiers (overrides/, mod-patches/) ou sa ligne de mods.json.
// Sans dependance a vscode : teste par model.test.js. L'appel a git est dans extension.js.
const SEP = '\x1e';
const FIELD = '\x1f';

// Formats a passer a git (extension.js)
const LOG_ARGS = ['log', '--no-color', '--name-only', `--format=${SEP}%H${FIELD}%h${FIELD}%an${FIELD}%ad${FIELD}%s`, '--date=format:%Y-%m-%d %H:%M', '--', 'overrides', 'mod-patches', 'mods.json'];
const MODS_LOG_ARGS = ['log', '--no-color', '-p', '-U10', `--format=${SEP}%H`, '--', 'mods.json'];

function parseLog(text) {
  return String(text || '').split(SEP).slice(1).map((chunk) => {
    const lines = chunk.replace(/\r/g, '').split('\n');
    const [sha, short, author, date, subject] = lines[0].split(FIELD);
    return { sha, short, author, date, subject, files: lines.slice(1).filter(Boolean) };
  });
}

// Meme regle que Get-OwnerId (scripts/common.ps1) : rel est relatif a overrides/
function ownerOf(rel, ids) {
  const p = rel.split('/');
  let n = null;
  if (p[0] === 'kubejs') { if ((p[1] === 'assets' || p[1] === 'data') && p.length > 3) n = p[2]; }
  else if (p[0] === 'config' || p[0] === 'defaultconfigs') n = p.length > 2 ? p[1] : (p[1] || '').replace(/\.[^.]*$/, '');
  else n = p[0];
  if (!n) return null;
  n = n.toLowerCase();
  if (ids.has(n)) return ids.get(n);
  let best = '';
  for (const id of ids.keys()) {
    if (id.length > best.length && n.length > id.length && n.startsWith(id) && '-_.'.includes(n[id.length])) best = id;
  }
  return best ? ids.get(best) : null;
}

// Hunks d'un diff de mods.json, chacun avec les projectID des mods dont une ligne change
function parseModsJsonPatch(text) {
  const hunks = [];
  let cur = null;
  for (const line of String(text || '').replace(/\r/g, '').split('\n')) {
    if (line.startsWith('@@')) { cur = { lines: [line], ids: new Set() }; hunks.push(cur); continue; }
    if (!cur || line.startsWith('diff ') || line.startsWith('index ') || line.startsWith('+++') || line.startsWith('---')) { cur = line.startsWith('diff ') ? null : cur; continue; }
    cur.lines.push(line);
  }
  for (const h of hunks) {
    const body = h.lines.slice(1);
    body.forEach((line, i) => {
      if (!/^[+-]/.test(line) || /^[+-]\s*[{}],?\s*$/.test(line)) return;
      // Debut de l'objet du mod : la ligne "{" indentee au-dessus (celle du fichier, a 0 espace, n'est pas un mod)
      let s = i;
      while (s >= 0 && !/^.\s+\{\s*$/.test(body[s])) s--;
      if (s < 0) return;
      for (let j = s + 1; j < body.length && !/^.\s*\},?\s*$/.test(body[j]); j++) {
        const m = body[j].match(/"projectID"\s*:\s*(-?\d+)/);
        if (m) { h.ids.add(Number(m[1])); break; }
      }
    });
  }
  return hunks;
}

// sha -> Set(projectID) touches dans mods.json
function modsJsonTouches(logPatchText) {
  const map = new Map();
  for (const chunk of String(logPatchText || '').split(SEP).slice(1)) {
    const nl = chunk.indexOf('\n');
    const sha = chunk.slice(0, nl).trim();
    const ids = new Set();
    for (const h of parseModsJsonPatch(chunk.slice(nl + 1))) for (const id of h.ids) ids.add(id);
    if (ids.size) map.set(sha, ids);
  }
  return map;
}

// Table modId (minuscule) -> projectID, depuis .mp/index.json
function idsMap(index) {
  const ids = new Map();
  for (const m of index.mods || []) for (const i of m.ids || []) if (i) ids.set(String(i).toLowerCase(), m.projectID);
  return ids;
}

// Commits du mod, avec seulement ses fichiers
function commitsForMod(mod, commits, touches, ids) {
  const patchDir = `mod-patches/${mod.patchName}/`;
  const out = [];
  for (const c of commits) {
    const files = c.files.filter((f) =>
      f.startsWith(patchDir) || (f.startsWith('overrides/') && ownerOf(f.slice('overrides/'.length), ids) === mod.projectID));
    if (touches.has(c.sha) && touches.get(c.sha).has(mod.projectID)) files.push('mods.json');
    if (files.length) out.push({ ...c, files });
  }
  return out;
}

module.exports = { LOG_ARGS, MODS_LOG_ARGS, parseLog, ownerOf, parseModsJsonPatch, modsJsonTouches, idsMap, commitsForMod };
