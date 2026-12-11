// Transforme .mp/index.json (ecrit par `mp index`) en noeuds d'arbre et statistiques.
// Aucune dependance a vscode : testable directement avec `node vscode/model.test.js`.
const path = require('path');

const SIDES = {
  client: { label: 'Client seulement', short: 'client', desc: 'PC des joueurs uniquement (ignoré sur le serveur)', icon: 'device-desktop', color: 'charts.green' },
  server: { label: 'Serveur seulement', short: 'serveur', desc: 'Serveur uniquement (inutile côté joueur)', icon: 'server', color: 'charts.blue' },
  both: { label: 'Client et serveur', short: 'client + serveur', desc: 'Installé sur le serveur et chez tous les joueurs', icon: 'arrow-swap', color: 'foreground' },
};

const STATUS = {
  ajoute: 'ajouté au pack',
  active: 'activé',
  desactive: 'désactivé',
};

const FOLDERS = [
  { id: 'mods', label: 'Mods actifs', icon: 'package', match: (m) => m.enabled && m.folder === 'mods' },
  { id: 'resourcepacks', label: 'Resource packs', icon: 'file-media', match: (m) => m.enabled && m.folder === 'resourcepacks' },
  { id: 'shaderpacks', label: 'Shader packs', icon: 'sparkle', match: (m) => m.enabled && m.folder === 'shaderpacks' },
  { id: 'datapacks', label: 'Datapacks', icon: 'database', match: (m) => m.enabled && m.folder === 'datapacks' },
  { id: 'disabled', label: 'Désactivés', icon: 'circle-slash', match: (m) => !m.enabled },
];

const plural = (n, word) => `${n} ${word}${n > 1 ? 's' : ''}`;
const isModified = (m) => (m.files && m.files.length > 0) || !!m.patch || !!m.status;
const isManualSide = (m) => typeof m.sideWhy === 'string' && m.sideWhy.toLowerCase().startsWith('choisi a la main');
const statusText = (s) => (s ? STATUS[s] || s.replace('version changee', 'version changée') : '');

function formatFileLabel(rel) {
  const norm = String(rel || '').replace(/\\/g, '/');
  const idx = norm.lastIndexOf('/');
  if (idx === -1) return { name: norm, dir: '' };
  return { name: norm.slice(idx + 1), dir: norm.slice(0, idx) };
}

function modContextValue(m) {
  const flags = ['mod'];
  if (m.devDir) flags.push('dev');
  if (m.patch) flags.push('patch');
  if (m.page) flags.push('page');
  return flags.join(':');
}

function computeStats(index) {
  const mods = (index && index.mods) || [];
  let enabled = 0;
  let disabled = 0;
  let modified = 0;
  let patched = 0;
  let files = 0;
  let withDev = 0;
  let clientOnly = 0;
  let serverOnly = 0;
  let bothSide = 0;
  let manualSide = 0;
  let activeServer = 0;
  let activeClient = 0;
  const byFolder = { mods: 0, resourcepacks: 0, shaderpacks: 0, datapacks: 0 };

  for (const m of mods) {
    if (m.enabled) enabled++;
    else disabled++;
    if (isModified(m)) modified++;
    if (m.patch) patched++;
    files += (m.files && m.files.length) || 0;
    if (m.devDir) withDev++;
    if (isManualSide(m)) manualSide++;
    if (m.folder && byFolder[m.folder] !== undefined) byFolder[m.folder]++;

    if (m.side === 'client') {
      clientOnly++;
      if (m.enabled) activeClient++;
    } else if (m.side === 'server') {
      serverOnly++;
      if (m.enabled) activeServer++;
    } else {
      bothSide++;
      if (m.enabled) {
        activeClient++;
        activeServer++;
      }
    }
  }

  return {
    total: mods.length,
    enabled,
    disabled,
    modified,
    patched,
    files,
    withDev,
    clientOnly,
    serverOnly,
    bothSide,
    manualSide,
    activeServer,
    activeClient,
    byFolder,
    removed: ((index && index.removed) || []).length,
    other: ((index && index.other) || []).length,
  };
}

function filterMods(mods, { query = '', filter = 'all', folder = 'all', sort = 'name' } = {}) {
  const q = String(query || '').trim().toLowerCase();
  const list = (mods || []).filter((m) => {
    if (filter === 'modified' && !isModified(m)) return false;
    if (filter === 'patched' && !m.patch) return false;
    if (filter === 'dev' && !m.devDir) return false;
    if (filter === 'disabled' && m.enabled) return false;
    if (filter === 'enabled' && !m.enabled) return false;
    if (filter === 'missing' && !m.missing) return false;
    if (filter === 'client' && m.side !== 'client') return false;
    if (filter === 'server' && m.side !== 'server') return false;
    if (filter === 'both' && m.side !== 'both') return false;
    if (filter === 'manual' && !isManualSide(m)) return false;
    if (folder !== 'all' && (m.folder || 'mods') !== folder) return false;

    if (!q) return true;
    if (m.name && m.name.toLowerCase().includes(q)) return true;
    if (m.fileName && m.fileName.toLowerCase().includes(q)) return true;
    if (m.patchName && m.patchName.toLowerCase().includes(q)) return true;
    if (String(m.projectID || '').includes(q)) return true;
    if (Array.isArray(m.ids) && m.ids.some((id) => String(id).toLowerCase().includes(q))) return true;
    return false;
  });

  if (sort === 'modified') {
    const score = (m) => (m.patch ? 4 : 0) + (m.devDir ? 2 : 0) + (isModified(m) ? 1 : 0);
    return [...list].sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' }));
  }
  return list;
}

// D'ou vient le mod : CurseForge (#id), Modrinth, ou un jar pose a la main (ids negatifs, voir Get-LocalId)
function sourceText(m) {
  if (m.source === 'modrinth') return 'Modrinth';
  if (m.source === 'local') return 'jar local';
  return `#${m.projectID}`;
}

function modNode(m, extra = {}) {
  const side = SIDES[m.side] || SIDES.both;
  const parts = [side.short];
  if (m.compat) parts.unshift('⚠ incompatible ?');
  if (m.source === 'modrinth') parts.push('Modrinth');
  if (m.source === 'local') parts.push('local');
  if (isManualSide(m)) parts.push('manuel');
  if (!m.enabled) parts.push('désactivé');
  if (m.patch) parts.push('patch');
  if (m.devDir) parts.push('dev/');
  if (m.folder && m.folder !== 'mods') parts.push(m.folder);

  const tooltipLines = [
    `${m.name} (${sourceText(m)})`,
    `Fichier : ${m.fileName}`,
    `Dossier : ${m.folder || 'mods'} · ${m.enabled ? 'actif' : 'désactivé'}`,
    `Côté : ${side.label} — ${m.sideWhy}`,
  ];
  if (m.ids && m.ids.length) tooltipLines.push(`Mod IDs : ${m.ids.join(', ')}`);
  if (m.status) tooltipLines.push(`Statut : ${statusText(m.status)}`);
  if (m.compat) tooltipLines.push(`⚠ Probablement incompatible : ${m.compat}`);
  if (m.source === 'local') tooltipLines.push('Mod local : placez le fichier exact dans le dossier de synchronisation pour le partager.');

  const node = {
    label: m.name,
    description: extra.description !== undefined ? extra.description : parts.join(' · '),
    tooltip: tooltipLines.join('\n'),
    icon: m.enabled ? 'package' : 'circle-slash',
    color: m.enabled ? undefined : 'disabledForeground',
    contextValue: modContextValue(m),
    mod: m,
    ...extra,
    ...(m.compat ? { icon: 'warning', color: 'list.warningForeground' } : {}), // visible dans toutes les vues
  };
  // Icone du mod (comme CurseForge) a la place de l'icone generique ; les icones d'etat (modifie, desactive, alerte) restent
  if (m.icon && node.icon === 'package') node.image = m.icon;
  return node;
}

function fileNode(f) {
  const added = f.change === 'ajoute';
  const { name, dir } = formatFileLabel(f.rel);
  return {
    label: name || f.rel,
    description: [dir, added ? 'ajouté' : 'modifié'].filter(Boolean).join(' · '),
    tooltip: added
      ? `${f.rel}\nNouveau fichier (clic : ouvrir)`
      : `${f.rel}\nModifié par rapport à l'original (clic : comparer)`,
    icon: added ? 'diff-added' : 'diff-modified',
    color: added ? 'gitDecoration.addedResourceForeground' : 'gitDecoration.modifiedResourceForeground',
    contextValue: f.left ? 'modFileDiff' : 'modFile',
    file: f,
    command: { id: 'modpack.openFile', args: [f] },
  };
}

function packNodes(index, current) {
  const p = index.pack;
  const stats = computeStats(index);
  const nodes = [];

  if (current) {
    nodes.push({
      label: `En cours : ${current.name}`,
      description: current.patch ? 'patch prêt' : 'dev/',
      tooltip: `Espace Java ouvert pour ${current.name} (dev/${current.patchName})`,
      icon: 'star-full',
      color: 'charts.yellow',
      contextValue: modContextValue(current),
      mod: current,
      expanded: true,
      children: [
        {
          label: 'Compiler et appliquer',
          description: 'mp dev-build',
          tooltip: `Compile dev/${current.patchName}/src et applique au profil CurseForge.`,
          icon: 'play',
          color: 'charts.green',
          command: { id: 'modpack.devBuild', args: [{ mod: current }] },
        },
        {
          label: 'Ouvrir NOTES.md / patch',
          description: current.patch ? `mod-patches/${current.patchName}` : 'aucun patch compilé',
          icon: 'file-code',
          command: { id: 'modpack.openPatch', args: [current.patch || path.join(path.dirname(current.devDir || ''), '..', 'mod-patches', current.patchName)] },
        },
        {
          label: 'Réappliquer dans le profil',
          description: 'mp reapply',
          icon: 'debug-restart',
          command: { id: 'modpack.reapply', args: [{ mod: current }] },
        },
        {
          label: 'Revenir au repo principal',
          description: 'fenêtre du modpack',
          icon: 'folder-opened',
          command: { id: 'modpack.openRepo', args: [] },
        },
      ],
    });
  }

  nodes.push(
    {
      label: 'Ouvrir le tableau de bord',
      description: `${stats.enabled}/${stats.total} actifs · ${stats.modified} modifiés`,
      tooltip: 'Ouvre la vue complète : recherche, inspecteur de mods, explorateur d\'assets et console mp',
      icon: 'dashboard',
      color: 'charts.blue',
      command: { id: 'modpack.dashboard', args: [] },
    },
    {
      label: p.name,
      description: `${p.version ? p.version + ' · ' : ''}MC ${p.minecraft} · ${p.modLoader}`,
      tooltip: `${p.name}\nVersion : ${p.version || '—'}\nMinecraft : ${p.minecraft}\nModloader : ${p.modLoader}`,
      icon: 'package',
    },
    {
      label: 'Profil CurseForge',
      description: p.profile.split(/[\\/]/).pop(),
      tooltip: `${p.profile}\nClic : ouvrir le dossier dans l'explorateur`,
      icon: 'folder',
      command: { id: 'modpack.openProfile', args: [] },
    },
    p.hasBase
      ? {
          label: 'Référence',
          description: (p.base && p.base.name) || 'base/',
          tooltip: `Nos modifs = ce qui diffère de ce modpack (base/).\n${p.base && p.base.date ? 'Prise le ' + p.base.date + '\n' : ''}Clic : changer de référence (mp base)`,
          icon: 'pass',
          color: 'testing.iconPassed',
          contextValue: 'base',
          command: { id: 'modpack.setBase', args: [] },
        }
      : {
          label: 'Référence absente',
          description: 'configs non comparées · choisir…',
          tooltip: "Sans référence (base/), seules les modifs KubeJS (assets/data) et patchs Java sont détectés.\nClic : choisir le modpack d'origine parmi les profils CurseForge (mp base).",
          icon: 'warning',
          color: 'editorWarning.foreground',
          contextValue: 'base',
          command: { id: 'modpack.setBase', args: [] },
        },
    {
      label: 'Actions rapides',
      description: 'mp',
      icon: 'zap',
      expanded: true,
      children: [
        {
          label: 'Synchroniser (GitHub ↔ profil)',
          description: 'mp sync',
          tooltip: 'Commite vos modifs, récupère celles des autres (git pull), met à jour le profil CurseForge et pousse sur GitHub.',
          icon: 'sync',
          command: { id: 'modpack.sync', args: [] },
        },
        {
          label: 'Tester le modpack',
          description: 'mp test',
          tooltip: 'Vérifie mods.json, les patchs, les dépendances entre mods et les logs du dernier lancement.',
          icon: 'beaker',
          command: { id: 'modpack.test', args: [] },
        },
        {
          label: 'Fabriquer le zip CurseForge',
          description: 'mp pack',
          tooltip: 'Crée le fichier .zip importable dans CurseForge dans dist/.',
          icon: 'archive',
          command: { id: 'modpack.pack', args: [] },
        },
      ],
    }
  );

  return nodes;
}

function modifiedNodes(index, current) {
  const mods = index.mods.filter(isModified);
  if (current) mods.sort((a, b) => (b === current) - (a === current));
  const nodes = mods.map((m) => {
    const children = [];
    if (m.patch) {
      children.push({
        label: 'Patch Java (NOTES.md)',
        description: `mod-patches/${m.patchName}`,
        tooltip: `Ouvrir les notes ou patch.json du patch Java de ${m.name}`,
        icon: 'file-code',
        color: 'charts.purple',
        command: { id: 'modpack.openPatch', args: [m.patch] },
      });
    }
    if (m.devDir) {
      children.push({
        label: 'Compiler et appliquer',
        description: 'mp dev-build',
        tooltip: `Compile dev/${m.patchName}/src et applique au profil`,
        icon: 'play',
        color: 'charts.green',
        command: { id: 'modpack.devBuild', args: [{ mod: m }] },
      });
    }
    children.push(...m.files.map(fileNode));

    const desc = [
      m === current ? 'en cours' : '',
      m.files.length ? plural(m.files.length, 'fichier') : '',
      m.patch ? 'patch Java' : '',
      statusText(m.status),
    ];
    let icon = 'edit';
    let color = 'gitDecoration.modifiedResourceForeground';
    if (m === current) { icon = 'star-full'; color = 'charts.yellow'; }
    else if (m.patch) { icon = 'file-code'; color = 'charts.purple'; }
    else if (m.status === 'ajoute') { icon = 'diff-added'; color = 'gitDecoration.addedResourceForeground'; }

    return modNode(m, {
      description: desc.filter(Boolean).join(' · '),
      icon,
      color,
      children,
      expanded: m === current || mods.length <= 3,
    });
  });

  const devOnly = index.mods.filter((m) => m.devDir && !isModified(m));
  if (devOnly.length) {
    nodes.push({
      label: 'En développement (dev/)',
      description: plural(devOnly.length, 'mod'),
      tooltip: 'Mods décompilés dans dev/ mais sans patch encore compilé',
      icon: 'code',
      children: devOnly.map((m) => modNode(m, {
        description: `dev/${m.patchName}`,
        icon: 'code',
      })),
      expanded: true,
    });
  }

  if (index.removed && index.removed.length) {
    nodes.push({
      label: 'Mods retirés du pack',
      description: plural(index.removed.length, 'mod'),
      icon: 'trash',
      color: 'gitDecoration.deletedResourceForeground',
      children: index.removed.map((r) => ({
        label: r.name,
        description: `#${r.projectID}`,
        tooltip: `${r.name} était dans base/ et a été retiré de mods.json`,
        icon: 'trash',
        color: 'gitDecoration.deletedResourceForeground',
      })),
    });
  }

  if (index.other && index.other.length) {
    nodes.push({
      label: 'Autres fichiers (KubeJS / pack)',
      description: plural(index.other.length, 'fichier'),
      tooltip: 'Scripts KubeJS et fichiers de overrides/ non rattachés à un mod précis',
      icon: 'files',
      children: index.other.map(fileNode),
      expanded: index.other.length <= 10,
    });
  }

  if (!nodes.length) {
    nodes.push({
      label: 'Aucune modification détectée',
      description: index.pack.hasBase ? 'identique à la référence · changer…' : 'sans référence : KubeJS & patchs seuls · choisir…',
      tooltip: 'Clic : changer la référence (mp base)',
      icon: 'check',
      color: 'testing.iconPassed',
      contextValue: 'base',
      command: { id: 'modpack.setBase', args: [] },
    });
  }

  return nodes;
}

function modsNodes(index, options = {}) {
  const { query = '', filter = 'all', folder = 'all', grouped = true } = options;
  const list = filterMods(index.mods, { query, filter, folder });

  const makeLeaf = (m) => {
    const icon = !m.enabled ? 'circle-slash' : isModified(m) ? 'edit' : 'package';
    const color = !m.enabled ? 'disabledForeground' : isModified(m) ? 'gitDecoration.modifiedResourceForeground' : undefined;
    return modNode(m, { icon, color });
  };

  if (!grouped) return list.map(makeLeaf);

  const groups = [];
  for (const f of FOLDERS) {
    const sub = list.filter(f.match);
    if (!sub.length) continue;
    groups.push({
      label: f.label,
      description: plural(sub.length, 'mod'),
      icon: f.icon,
      children: sub.map(makeLeaf),
      expanded: Boolean(query) || filter !== 'all' || (f.id !== 'mods' && sub.length <= 20),
    });
  }
  return groups;
}

function sidesNodes(index) {
  const stats = computeStats(index);
  const nodes = [
    {
      label: 'Serveur',
      description: `${plural(stats.activeServer, 'mod actif')} (serveur + commun)`,
      tooltip: 'Mods actifs installés sur le serveur (côté server ou both)',
      icon: 'server',
      color: 'charts.blue',
    },
    {
      label: 'PC des joueurs',
      description: `${plural(stats.activeClient, 'mod actif')} (client + commun)`,
      tooltip: 'Mods actifs installés chez les joueurs (côté client ou both)',
      icon: 'device-desktop',
      color: 'charts.green',
    },
  ];
  for (const s of ['client', 'server', 'both']) {
    const list = index.mods.filter((m) => m.side === s);
    const activeCount = list.filter((m) => m.enabled).length;
    const manualCount = list.filter(isManualSide).length;
    nodes.push({
      label: SIDES[s].label,
      description: `${plural(list.length, 'mod')} (${activeCount} actifs${manualCount ? ` · ${manualCount} manuel${manualCount > 1 ? 's' : ''}` : ''})`,
      icon: SIDES[s].icon,
      color: SIDES[s].color,
      children: list.map((m) => modNode(m, {
        description: `${m.enabled ? '' : 'désactivé · '}${m.sideWhy}`,
        icon: isManualSide(m) ? 'pin' : SIDES[s].icon,
      })),
      expanded: s === 'server' || (s === 'client' && list.length <= 35),
    });
  }
  return nodes;
}

module.exports = {
  packNodes,
  modifiedNodes,
  modsNodes,
  sidesNodes,
  isModified,
  isManualSide,
  computeStats,
  filterMods,
  formatFileLabel,
  modContextValue,
  SIDES,
  STATUS,
};
