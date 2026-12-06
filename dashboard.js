// Genere le HTML/CSS/JS de CurseForge Mod Manager (Webview VS Code).
// Aucune dependance externe ; utilise uniquement les variables CSS natives de VS Code.
const crypto = require('crypto');

// Reproduit la selection multiple habituelle de VS Code sur la liste filtree/triee du tableau de bord.
// Fonction pure, exportee pour pouvoir verifier les cas clic, Ctrl+clic et Maj+clic sans lancer VS Code.
function applyModSelection(visibleIds, selectedIds, anchorId, targetId, { shiftKey = false, toggleKey = false } = {}) {
  const visible = [...new Set(visibleIds || [])];
  const visibleSet = new Set(visible);
  if (!visibleSet.has(targetId)) {
    const kept = (selectedIds || []).filter((id) => visibleSet.has(id));
    return { selectedIds: kept, anchorId, primaryId: kept[kept.length - 1] ?? null };
  }

  const selected = new Set((selectedIds || []).filter((id) => visibleSet.has(id)));
  let nextAnchor = anchorId;

  if (shiftKey && visibleSet.has(anchorId)) {
    const from = visible.indexOf(anchorId);
    const to = visible.indexOf(targetId);
    const range = visible.slice(Math.min(from, to), Math.max(from, to) + 1);
    if (!toggleKey) selected.clear();
    range.forEach((id) => selected.add(id));
  } else if (toggleKey) {
    if (selected.has(targetId) && selected.size > 1) selected.delete(targetId);
    else selected.add(targetId);
    nextAnchor = targetId;
  } else {
    selected.clear();
    selected.add(targetId);
    nextAnchor = targetId;
  }

  const ordered = visible.filter((id) => selected.has(id));
  const primaryId = selected.has(targetId) ? targetId : (ordered[ordered.length - 1] ?? null);
  return { selectedIds: ordered, anchorId: nextAnchor, primaryId };
}

function renderDashboardHtml(initialPayload, imgSrc = "'none'") {
  const nonce = crypto.randomBytes(16).toString('hex');
  // Echappe '<' pour empecher toute fermeture prematuree de <script> dans le JSON embarque
  const safeJson = JSON.stringify(initialPayload).replace(/</g, '\\u003c');

  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${imgSrc}; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>CurseForge Mod Manager</title>
  <style>
    :root {
      --bg: var(--vscode-editor-background);
      --fg: var(--vscode-foreground);
      --muted: var(--vscode-descriptionForeground);
      --card: var(--vscode-sideBar-background, var(--vscode-editorWidget-background));
      --elevated: var(--vscode-editorWidget-background, var(--card));
      --border: var(--vscode-panel-border, var(--vscode-widget-border, rgba(128,128,128,0.25)));
      --hover: var(--vscode-list-hoverBackground);
      --active: var(--vscode-list-activeSelectionBackground);
      --active-fg: var(--vscode-list-activeSelectionForeground);
      --btn: var(--vscode-button-background);
      --btn-fg: var(--vscode-button-foreground);
      --btn-hover: var(--vscode-button-hoverBackground);
      --btn2: var(--vscode-button-secondaryBackground);
      --btn2-fg: var(--vscode-button-secondaryForeground);
      --btn2-hover: var(--vscode-button-secondaryHoverBackground);
      --input-bg: var(--vscode-input-background);
      --input-fg: var(--vscode-input-foreground);
      --input-border: var(--vscode-input-border, var(--border));
      --focus: var(--vscode-focusBorder);
      --badge-bg: var(--vscode-badge-background);
      --badge-fg: var(--vscode-badge-foreground);
      --ok: var(--vscode-testing-iconPassed, #4caf50);
      --warn: var(--vscode-editorWarning-foreground, #cca700);
      --err: var(--vscode-errorForeground, #f44336);
      --info: var(--vscode-textLink-foreground, #3794ff);
      --mono: var(--vscode-editor-font-family, Consolas, monospace);
      --radius: 6px;
    }

    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      height: 100%;
      background: var(--bg);
      color: var(--fg);
      font-family: var(--vscode-font-family, system-ui, -apple-system, sans-serif);
      font-size: var(--vscode-font-size, 13px);
      line-height: 1.4;
    }

    .app {
      display: flex;
      flex-direction: column;
      height: 100vh;
      max-width: 1460px;
      margin: 0 auto;
      padding: 12px 16px;
      gap: 10px;
    }

    /* Header */
    .header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px 14px;
      padding: 10px 14px;
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: var(--radius);
    }
    .title-block { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
    .title-row { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; }
    .title { font-size: 15px; font-weight: 700; margin: 0; }
    .meta-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; color: var(--muted); font-size: 11.5px; }

    .pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 1px 7px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 500;
      border: 1px solid var(--border);
      background: rgba(128,128,128,0.09);
      color: var(--fg);
      white-space: nowrap;
    }
    .pill.ok { border-color: color-mix(in srgb, var(--ok) 45%, transparent); color: var(--ok); }
    .pill.warn { border-color: color-mix(in srgb, var(--warn) 45%, transparent); color: var(--warn); }
    .pill.err { border-color: color-mix(in srgb, var(--err) 45%, transparent); color: var(--err); }
    .pill.info { border-color: color-mix(in srgb, var(--info) 45%, transparent); color: var(--info); }
    .pill.muted { color: var(--muted); }
    .pill.clickable { cursor: pointer; }
    .pill.clickable:hover { background: var(--hover); }

    .actions-bar { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }

    button {
      font-family: inherit;
      font-size: 12px;
      padding: 5px 10px;
      border-radius: 4px;
      border: 1px solid transparent;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      background: var(--btn2);
      color: var(--btn2-fg);
      white-space: nowrap;
    }
    button:hover:not(:disabled) { background: var(--btn2-hover); }
    button:focus-visible { outline: 1px solid var(--focus); outline-offset: 1px; }
    button:disabled { opacity: 0.45; cursor: not-allowed; }
    button.primary { background: var(--btn); color: var(--btn-fg); font-weight: 500; }
    button.primary:hover:not(:disabled) { background: var(--btn-hover); }
    button.ghost { background: transparent; border-color: var(--border); color: var(--fg); }
    button.ghost:hover:not(:disabled) { background: var(--hover); }
    button.danger { background: transparent; border-color: color-mix(in srgb, var(--err) 45%, transparent); color: var(--err); }
    button.danger:hover:not(:disabled) { background: color-mix(in srgb, var(--err) 12%, transparent); }
    button.small { padding: 3px 8px; font-size: 11px; }

    /* More dropdown */
    .menu-wrap { position: relative; }
    .menu-popover {
      position: absolute;
      right: 0;
      top: calc(100% + 4px);
      min-width: 255px;
      background: var(--elevated);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      box-shadow: 0 6px 20px rgba(0, 0, 0, 0.35);
      padding: 4px;
      z-index: 50;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .menu-item {
      width: 100%;
      justify-content: space-between;
      text-align: left;
      background: transparent;
      color: var(--fg);
      padding: 6px 9px;
      border-radius: 4px;
      font-size: 12px;
    }
    .menu-item:hover:not(:disabled) { background: var(--hover); }
    .menu-sub { font-size: 10.5px; color: var(--muted); font-family: var(--mono); }
    .menu-sep { height: 1px; background: var(--border); margin: 3px 4px; }

    /* Compact KPI strip */
    .kpis {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 8px;
    }
    .kpi {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 8px;
      padding: 7px 11px;
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      cursor: pointer;
      transition: border-color 0.12s ease;
    }
    .kpi:hover { border-color: var(--focus); }
    .kpi.selected { border-color: var(--focus); box-shadow: inset 0 0 0 1px var(--focus); }
    .kpi-left { min-width: 0; }
    .kpi-label { font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); }
    .kpi-sub { font-size: 11px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .kpi-value { font-size: 16px; font-weight: 700; white-space: nowrap; }

    /* Main Split */
    .main {
      display: grid;
      grid-template-columns: minmax(320px, 1.05fr) minmax(340px, 1fr);
      gap: 10px;
      flex: 1;
      min-height: 0;
    }

    .pane {
      display: flex;
      flex-direction: column;
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      min-height: 0;
      overflow: hidden;
    }

    .pane-head {
      padding: 9px 11px;
      border-bottom: 1px solid var(--border);
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .tabs { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .tab-btns { display: flex; gap: 4px; }
    .tab-btn {
      padding: 4px 9px;
      border-radius: 4px;
      font-size: 12px;
      background: transparent;
      color: var(--muted);
      border: 1px solid transparent;
    }
    .tab-btn.active {
      background: var(--hover);
      color: var(--fg);
      border-color: var(--border);
      font-weight: 600;
    }

    .search-row { display: flex; gap: 5px; align-items: center; }
    .search-input, .select-input {
      background: var(--input-bg);
      color: var(--input-fg);
      border: 1px solid var(--input-border);
      border-radius: 4px;
      padding: 4px 8px;
      font-family: inherit;
      font-size: 12px;
    }
    .search-input { flex: 1; min-width: 120px; }
    .search-input:focus, .select-input:focus { outline: 1px solid var(--focus); border-color: var(--focus); }

    .chips { display: flex; flex-wrap: wrap; gap: 4px; }
    .chip {
      font-size: 11px;
      padding: 2px 8px;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: transparent;
      color: var(--muted);
    }
    .chip:hover { background: var(--hover); color: var(--fg); }
    .chip.zero { opacity: 0.5; }
    .chip.active {
      background: var(--badge-bg);
      color: var(--badge-fg);
      border-color: transparent;
      font-weight: 600;
      opacity: 1;
    }

    .list {
      flex: 1;
      overflow-y: auto;
      padding: 4px;
    }
    .mod-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 6px 9px;
      border-radius: 4px;
      cursor: pointer;
      border: 1px solid transparent;
      user-select: none;
    }
    .mod-row:hover { background: var(--hover); }
    .mod-row.selected { background: var(--active); color: var(--active-fg); }
    .mod-row.selected .muted, .mod-row.selected .mod-row-sub { color: var(--active-fg); opacity: 0.85; }
    .mod-row.disabled-mod { opacity: 0.72; }
    .mod-row-left { min-width: 0; display: flex; flex-direction: column; gap: 1px; }
    .mod-row-name { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; display: flex; align-items: center; gap: 5px; }
    .mod-row-sub { font-size: 11px; color: var(--muted); font-family: var(--mono); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .mod-row-badges { display: flex; gap: 4px; flex-shrink: 0; align-items: center; }

    /* Inspector */
    .mod-icon { width: 20px; height: 20px; border-radius: 4px; object-fit: cover; flex: none; vertical-align: middle; }
    .mod-icon.fallback { display: inline-grid; place-items: center; background: var(--vscode-badge-background); color: var(--vscode-badge-foreground); font-size: 11px; }
    .mod-icon.big { width: 40px; height: 40px; margin-right: 8px; }
    .inspector {
      flex: 1;
      overflow-y: auto;
      padding: 13px;
      display: flex;
      flex-direction: column;
      gap: 11px;
    }
    .insp-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; }
    .insp-title { font-size: 16px; font-weight: 700; margin: 0 0 5px 0; }
    .section {
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 9px 11px;
      background: rgba(128,128,128,0.03);
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .section-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .section-title { font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); }
    .kv-grid { display: grid; grid-template-columns: 105px 1fr; gap: 4px 10px; font-size: 12px; }
    .kv-k { color: var(--muted); }
    .kv-v { word-break: break-word; font-family: var(--mono); font-size: 11.5px; }
    .kv-v.prose { font-family: inherit; font-size: 12px; }

    .segmented { display: flex; flex-wrap: wrap; gap: 5px; }
    .seg-btn { flex: 1; justify-content: center; min-width: 85px; }
    .seg-btn.active { background: var(--btn); color: var(--btn-fg); font-weight: 600; }

    .file-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 5px 8px;
      border-radius: 4px;
      border: 1px solid var(--border);
      background: var(--bg);
    }
    .file-info { min-width: 0; display: flex; flex-direction: column; gap: 1px; }
    .file-name { font-weight: 600; font-size: 12px; word-break: break-all; display: flex; align-items: center; flex-wrap: wrap; gap: 5px; }
    .file-dir { font-size: 11px; color: var(--muted); font-family: var(--mono); word-break: break-all; }
    .file-actions { display: flex; gap: 4px; flex-shrink: 0; }

    /* Asset explorer inside inspector */
    .asset-results {
      display: flex;
      flex-direction: column;
      gap: 4px;
      max-height: 210px;
      overflow-y: auto;
      padding-right: 2px;
    }
    .asset-folder {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 4px 8px;
      border-radius: 4px;
      border: 1px solid var(--border);
      background: var(--bg);
      cursor: pointer;
      font-size: 11.5px;
      font-family: var(--mono);
    }
    .asset-folder:hover { background: var(--hover); border-color: var(--focus); }

    /* Bottom Console Drawer */
    .console {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      display: flex;
      flex-direction: column;
      overflow: hidden;
      flex-shrink: 0;
    }
    .console.busy { border-color: var(--info); }
    .console.err { border-color: var(--err); }
    .console.ok { border-color: color-mix(in srgb, var(--ok) 60%, var(--border)); }
    .console-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 5px 10px;
      font-size: 12px;
      cursor: pointer;
      user-select: none;
    }
    .console-bar:hover { background: var(--hover); }
    .console-status { display: flex; align-items: center; gap: 8px; min-width: 0; }
    .console-body {
      border-top: 1px solid var(--border);
      background: var(--bg);
      font-family: var(--mono);
      font-size: 11.5px;
      line-height: 1.45;
      max-height: 165px;
      overflow-y: auto;
      padding: 7px 10px;
      white-space: pre-wrap;
      word-break: break-word;
    }
    .log-cmd { color: var(--info); font-weight: 600; }
    .log-ok { color: var(--ok); }
    .log-err { color: var(--err); font-weight: 600; }
    .log-warn { color: var(--warn); }

    .commit-row { display: flex; gap: 8px; align-items: baseline; padding: 5px 6px; border-radius: 4px; cursor: pointer; font-size: 12px; }
    .commit-row:hover, .commit-row.open { background: var(--vscode-list-hoverBackground); }
    .commit-sha { font-family: var(--mono); color: var(--info); flex-shrink: 0; }
    .commit-subject { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .commit-meta { color: var(--muted); font-size: 11px; flex-shrink: 0; }
    .commit-diff { margin: 2px 0 8px 14px; }
    .diff-file-head { display: flex; justify-content: space-between; align-items: center; font-family: var(--mono); font-size: 11px; margin-top: 6px; }
    .diff { font-family: var(--mono); font-size: 11px; line-height: 1.45; margin: 2px 0 0; padding: 4px 6px; max-height: 320px; overflow: auto;
      background: var(--vscode-textCodeBlock-background); border-radius: 4px; white-space: pre; }
    .diff .add { color: var(--vscode-gitDecoration-addedResourceForeground, var(--ok)); background: var(--vscode-diffEditor-insertedLineBackground, transparent); display: block; }
    .diff .del { color: var(--vscode-gitDecoration-deletedResourceForeground, var(--err)); background: var(--vscode-diffEditor-removedLineBackground, transparent); display: block; }
    .diff .hunk { color: var(--info); display: block; }

    .empty { color: var(--muted); padding: 20px; text-align: center; font-size: 12px; }
    .muted { color: var(--muted); }
    .hidden { display: none !important; }

    @media (max-width: 940px) {
      .kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .main { grid-template-columns: 1fr; }
    }
  </style>
</head>
<body>
  <div class="app">
    <div id="header" class="header"></div>
    <div id="kpis" class="kpis"></div>

    <div class="main">
      <div class="pane">
        <div class="pane-head">
          <div class="tabs">
            <div class="tab-btns">
              <button id="tab-mods" class="tab-btn active" type="button">Mods</button>
              <button id="tab-other" class="tab-btn" type="button">Pack &amp; retirés</button>
            </div>
            <span id="list-count" class="muted" style="font-size:11px;"></span>
          </div>
          <div id="mods-controls">
            <div class="search-row" style="margin-bottom:7px;">
              <input id="search" class="search-input" type="search" placeholder="Chercher (/): nom, modId, jar, #id…" />
              <button id="clear-search" class="ghost small hidden" type="button" title="Effacer la recherche">✕</button>
              <select id="folder-filter" class="select-input" title="Filtrer par dossier">
                <option value="all">Tous dossiers</option>
                <option value="mods">mods/</option>
                <option value="resourcepacks">resourcepacks/</option>
                <option value="shaderpacks">shaderpacks/</option>
                <option value="datapacks">datapacks/</option>
              </select>
              <select id="sort-mode" class="select-input" title="Ordre d'affichage">
                <option value="name">Tri : Nom</option>
                <option value="modified">Tri : Modifiés d'abord</option>
              </select>
            </div>
            <div id="chips" class="chips"></div>
          </div>
        </div>
        <div id="list" class="list" tabindex="0"></div>
      </div>

      <div class="pane">
        <div id="inspector" class="inspector"></div>
      </div>
    </div>

    <div id="console" class="console"></div>
  </div>

  <script nonce="${nonce}">
    (function () {
      ${applyModSelection.toString()}
      const vscode = acquireVsCodeApi();
      let state = ${safeJson};
      let activeTab = 'mods';
      let activeFilter = 'all';
      let folderFilter = 'all';
      let sortMode = 'name';
      let searchQuery = '';
      let selectedIds = new Set(Array.isArray(state.selectedIds) ? state.selectedIds : (state.selectedId == null ? [] : [state.selectedId]));
      let selectionAnchorId = state.selectedId;
      let menuOpen = false;
      let consoleOpen = false;
      const assetCache = {}; // projectID -> { loading, kind, query, error, folders, hits }
      let commitCache = {}; // projectID -> { loading, error, commits }
      let diffCache = {}; // "projectID:sha" -> { loading, error, files }
      let openCommit = null; // "projectID:sha" deplie

      const SIDE_INFO = {
        client: { short: 'Client', full: 'Client seulement', desc: 'PC des joueurs uniquement (ignoré par le serveur)' },
        server: { short: 'Serveur', full: 'Serveur seulement', desc: 'Serveur uniquement (inutile côté joueur)' },
        both: { short: 'Commun', full: 'Client et serveur', desc: 'Installé sur le serveur et chez tous les joueurs' },
      };

      const esc = (s) => String(s ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

      const isModified = (m) => (m.files && m.files.length > 0) || !!m.patch || !!m.status;
      const isManualSide = (m) => typeof m.sideWhy === 'string' && m.sideWhy.toLowerCase().startsWith('choisi a la main');

      function modMatches(m, q) {
        if (activeFilter === 'modified' && !isModified(m)) return false;
        if (activeFilter === 'patched' && !m.patch) return false;
        if (activeFilter === 'dev' && !m.devDir) return false;
        if (activeFilter === 'disabled' && m.enabled) return false;
        if (activeFilter === 'client' && m.side !== 'client') return false;
        if (activeFilter === 'server' && m.side !== 'server') return false;
        if (activeFilter === 'both' && m.side !== 'both') return false;
        if (activeFilter === 'manual' && !isManualSide(m)) return false;
        if (folderFilter !== 'all' && (m.folder || 'mods') !== folderFilter) return false;
        if (!q) return true;
        return (
          (m.name && m.name.toLowerCase().includes(q)) ||
          (m.fileName && m.fileName.toLowerCase().includes(q)) ||
          (m.patchName && m.patchName.toLowerCase().includes(q)) ||
          String(m.projectID || '').includes(q) ||
          (Array.isArray(m.ids) && m.ids.some((id) => String(id).toLowerCase().includes(q)))
        );
      }

      function getFilteredMods() {
        const mods = (state.index && state.index.mods) || [];
        const q = searchQuery.trim().toLowerCase();
        const filtered = mods.filter((m) => modMatches(m, q));
        if (sortMode === 'modified') {
          const score = (m) => (m.patch ? 4 : 0) + (m.devDir ? 2 : 0) + (isModified(m) ? 1 : 0);
          filtered.sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' }));
        }
        return filtered;
      }

      function getSelectedMod() {
        const mods = (state.index && state.index.mods) || [];
        return (
          mods.find((x) => x.projectID === state.selectedId) ||
          mods.find((x) => x.projectID === state.currentId) ||
          mods.find(isModified) ||
          mods[0] ||
          null
        );
      }

      function getSelectedMods() {
        return getFilteredMods().filter((m) => selectedIds.has(m.projectID));
      }

      function fileCategoryBadge(rel) {
        if (rel.startsWith('kubejs/assets/')) return '<span class="pill info">assets</span>';
        if (rel.startsWith('kubejs/data/')) return '<span class="pill info">data</span>';
        if (rel.startsWith('kubejs/')) return '<span class="pill">kubejs</span>';
        if (rel.startsWith('config/') || rel.startsWith('defaultconfigs/')) return '<span class="pill">config</span>';
        return '';
      }

      function renderHeader() {
        const el = document.getElementById('header');
        if (!state.index) {
          el.innerHTML =
            '<div class="title-block"><h1 class="title">Modpack non indexé</h1>' +
            '<div class="meta-row">Cliquez sur Relire l\\'index pour analyser mods.json et le profil CurseForge.</div></div>' +
            '<div class="actions-bar"><button class="primary" data-cmd="refresh">↻ Relire le modpack (mp index)</button></div>';
          return;
        }
        const p = state.index.pack;
        const profName = (p.profile || '').split(/[\\\\/]/).pop();
        const currentMod = state.currentId && (state.index.mods || []).find((x) => x.projectID === state.currentId);
        const basePill = p.hasBase
          ? \`<span class="pill ok clickable" data-cmd="setBase" title="Nos modifs = ce qui diffère de ce modpack (base/)\${p.base && p.base.date ? ', pris le ' + esc(p.base.date) : ''}. Cliquez pour changer de référence.">✓ Référence : \${esc((p.base && p.base.name) || 'base/')}</span>\`
          : '<span class="pill warn clickable" data-cmd="setBase" title="Sans référence (base/), seules les modifs KubeJS et patchs Java sont détectés. Cliquez pour choisir le modpack d\\'origine.">⚠ Sans référence — Choisir…</span>';
        const busyAttr = state.busy ? 'disabled' : '';

        el.innerHTML = \`
          <div class="title-block">
            <div class="title-row">
              <h1 class="title">\${esc(p.name)}</h1>
              \${p.version ? \`<span class="pill info">\${esc(p.version)}</span>\` : ''}
              <span class="pill">MC \${esc(p.minecraft)}</span>
              <span class="pill muted">\${esc(p.modLoader)}</span>
              \${basePill}
            </div>
            <div class="meta-row">
              <span>Profil : <button class="ghost small" data-cmd="openProfile" title="\${esc(p.profile)}">📁 \${esc(profName)}</button></span>
              \${currentMod ? \`<span class="pill info clickable" data-jump-mod="\${currentMod.projectID}" title="Cliquer pour inspecter ce mod">★ dev/ ouvert : \${esc(currentMod.name)}</span>\` : ''}
            </div>
          </div>
          <div class="actions-bar">
            <button class="primary" data-cmd="sync" \${busyAttr} title="Commit + git pull + mise à jour profil + git push">⟳ Synchroniser</button>
            <button data-cmd="launch" \${busyAttr} title="Ouvre le launcher Minecraft sur ce profil">🚀 Lancer</button>
            <button data-cmd="test" \${busyAttr} title="Vérifie mods.json, patchs, dépendances et logs">🧪 Tester</button>
            <button data-cmd="pack" \${busyAttr} title="Fabrique le zip CurseForge dans dist/">📦 Zip</button>
            <div class="menu-wrap">
              <button id="more-btn" class="ghost" type="button" title="Autres commandes mp">Plus ▾</button>
              <div id="more-menu" class="menu-popover \${menuOpen ? '' : 'hidden'}">
                <button class="menu-item" data-cmd="syncNoGit" \${busyAttr}><span>↓ Appliquer au profil seul</span><span class="menu-sub">mp sync -NoGit</span></button>
                <button class="menu-item" data-cmd="export" \${busyAttr}><span>↑ Exporter de CurseForge</span><span class="menu-sub">mp export</span></button>
                <button class="menu-item" data-cmd="reapplyAll" \${busyAttr}><span>⟳ Réappliquer toutes nos modifs</span><span class="menu-sub">mp reapply -All</span></button>
                <button class="menu-item" data-cmd="import" \${busyAttr}><span>☁ Importer un modpack</span><span class="menu-sub">mp import</span></button>
                <button class="menu-item" data-cmd="setBase" \${busyAttr}><span>⇄ Changer la référence</span><span class="menu-sub">mp base</span></button>
                <div class="menu-sep"></div>
                <button class="menu-item" data-cmd="refresh" \${busyAttr}><span>↻ Relire l'index</span><span class="menu-sub">mp index</span></button>
                <button class="menu-item" data-cmd="sharedMods"><span>Dossier de synchronisation</span><span class="menu-sub">Google Drive</span></button>
                <button class="menu-item" data-cmd="showOutput"><span>⎘ Ouvrir Sortie &gt; Modpack</span><span class="menu-sub">VS Code</span></button>
              </div>
            </div>
          </div>
        \`;
      }

      function renderKpis() {
        const el = document.getElementById('kpis');
        const s = state.stats;
        if (!s) { el.innerHTML = ''; return; }
        const cards = [
          { id: 'all', label: 'Mods du pack', value: \`\${s.enabled} / \${s.total}\`, sub: \`\${s.disabled} désactivé(s)\` },
          { id: 'modified', label: 'Modifiés', value: \`\${s.modified}\`, sub: \`\${s.files} fic. · \${s.patched} patch(s)\` },
          { id: 'client', label: 'Client seul', value: \`\${s.clientOnly}\`, sub: \`\${s.activeClient} actifs sur PC joueurs\` },
          { id: 'server', label: 'Serveur seul', value: \`\${s.serverOnly}\`, sub: \`\${s.activeServer} actifs sur serveur\` },
        ];
        el.innerHTML = cards.map((c) => \`
          <div class="kpi \${activeTab === 'mods' && activeFilter === c.id ? 'selected' : ''}" data-filter="\${c.id}" data-tab="mods">
            <div class="kpi-left">
              <div class="kpi-label">\${c.label}</div>
              <div class="kpi-sub">\${c.sub}</div>
            </div>
            <div class="kpi-value">\${c.value}</div>
          </div>
        \`).join('');
      }

      function renderChips() {
        const el = document.getElementById('chips');
        const s = state.stats || {};
        const defs = [
          ['all', 'Tous', s.total],
          ['modified', 'Modifiés', s.modified],
          ['patched', 'Patchs Java', s.patched],
          ['dev', 'dev/', s.withDev],
          ['disabled', 'Désactivés', s.disabled],
          ['client', 'Client seul', s.clientOnly],
          ['server', 'Serveur seul', s.serverOnly],
          ['both', 'Communs', s.bothSide],
          ['manual', 'Manuel', s.manualSide],
        ];
        el.innerHTML = defs.map(([id, label, count]) => \`
          <button type="button" class="chip \${activeFilter === id ? 'active' : ''} \${count === 0 ? 'zero' : ''}" data-filter="\${id}">
            \${label}\${typeof count === 'number' ? \` (\${count})\` : ''}
          </button>
        \`).join('');
      }

      function renderList() {
        const listEl = document.getElementById('list');
        const countEl = document.getElementById('list-count');
        const controlsEl = document.getElementById('mods-controls');
        const mods = (state.index && state.index.mods) || [];
        const other = (state.index && state.index.other) || [];
        const removed = (state.index && state.index.removed) || [];
        const otherTotal = other.length + removed.length;

        const tabMods = document.getElementById('tab-mods');
        const tabOther = document.getElementById('tab-other');
        tabMods.textContent = mods.length ? \`Mods (\${mods.length})\` : 'Mods';
        tabOther.textContent = otherTotal ? \`Pack & retirés (\${otherTotal})\` : 'Pack & retirés';
        tabMods.classList.toggle('active', activeTab === 'mods');
        tabOther.classList.toggle('active', activeTab === 'other');

        if (!state.index) {
          controlsEl.classList.add('hidden');
          countEl.textContent = '';
          listEl.innerHTML = '<div class="empty">Aucune donnée indexée.</div>';
          return;
        }

        if (activeTab === 'other') {
          controlsEl.classList.add('hidden');
          countEl.textContent = \`\${other.length} fichier(s) · \${removed.length} retiré(s)\`;
          if (!otherTotal) {
            listEl.innerHTML = '<div class="empty">Aucun script/fichier hors mod ni mod retiré de base/.</div>';
            return;
          }
          let html = '';
          if (other.length) {
            html += '<div style="padding:6px 8px;font-weight:600;" class="muted">Fichiers KubeJS / pack sans mod rattaché</div>';
            html += other.map((f) => \`
              <div class="file-item" style="margin:4px 6px;">
                <div class="file-info">
                  <span class="file-name">\${esc(f.rel)} <span class="pill \${f.change === 'ajoute' ? 'ok' : 'info'}">\${esc(f.change)}</span></span>
                </div>
                <div class="file-actions">
                  \${f.left ? \`<button class="small" data-file-action="diff" data-rel="\${esc(f.rel)}">Comparer</button>\` : ''}
                  <button class="small ghost" data-file-action="open" data-rel="\${esc(f.rel)}">Ouvrir</button>
                  <button class="small ghost" data-file-action="reveal" data-rel="\${esc(f.rel)}" title="Révéler dans l'explorateur">📁</button>
                  <button class="small danger" data-file-action="delete" data-rel="\${esc(f.rel)}" title="Supprimer du repo">✕</button>
                </div>
              </div>
            \`).join('');
          }
          if (removed.length) {
            html += '<div style="padding:10px 8px 4px;font-weight:600;" class="muted">Mods retirés par rapport à base/</div>';
            html += removed.map((r) => \`
              <div class="mod-row" style="cursor:default;">
                <div class="mod-row-left">
                  <span class="mod-row-name">\${esc(r.name)}</span>
                  <span class="mod-row-sub">Project #\${esc(r.projectID)}</span>
                </div>
                <span class="pill warn">retiré</span>
              </div>
            \`).join('');
          }
          listEl.innerHTML = html;
          return;
        }

        controlsEl.classList.remove('hidden');
        renderChips();
        const filtered = getFilteredMods();
        const selectedCount = filtered.filter((m) => selectedIds.has(m.projectID)).length;
        const totalText = filtered.length === mods.length ? \`\${mods.length} mods\` : \`\${filtered.length} / \${mods.length}\`;
        countEl.textContent = selectedCount > 1 ? \`\${totalText} · \${selectedCount} sélectionnés\` : totalText;
        document.getElementById('clear-search').classList.toggle('hidden', !searchQuery);

        if (!filtered.length) {
          listEl.innerHTML = '<div class="empty">Aucun mod ne correspond à ces critères.</div>';
          return;
        }

        if (!selectedIds.size) {
          const fallback = getSelectedMod();
          if (fallback) {
            selectedIds.add(fallback.projectID);
            selectionAnchorId = fallback.projectID;
          }
        }
        listEl.innerHTML = filtered.map((m) => {
          const sel = selectedIds.has(m.projectID) ? 'selected' : '';
          const badges = [];
          if (m.patch) badges.push('<span class="pill info">patch</span>');
          else if (m.files && m.files.length) badges.push(\`<span class="pill">\${m.files.length} fic.</span>\`);
          if (m.devDir) badges.push('<span class="pill ok">dev/</span>');
          if (m.compat) badges.unshift(\`<span class="pill warn" title="\${esc(m.compat)}">⚠ incompatible ?</span>\`);
          if (m.source === 'local') badges.push('<span class="pill muted" title="Ni sur CurseForge ni sur Modrinth">local</span>');

          const side = SIDE_INFO[m.side] || SIDE_INFO.both;
          const sideCls = m.side === 'client' ? 'ok' : m.side === 'server' ? 'info' : 'muted';
          const pin = isManualSide(m) ? '📌 ' : '';
          const idsText = (m.ids && m.ids.length) ? m.ids.join(', ') : m.folder;

          return \`
            <div class="mod-row \${sel} \${m.enabled ? '' : 'disabled-mod'}" data-mod-id="\${m.projectID}" aria-selected="\${selectedIds.has(m.projectID)}" title="Clic : sélectionner · Ctrl+clic : ajouter/retirer · Maj+clic : sélectionner une plage">
              <div class="mod-row-left">
                <div class="mod-row-name">
                  \${m.projectID === state.currentId ? '<span title="Espace dev/ ouvert">★</span>' : ''}
                  \${m.iconUri ? \`<img class="mod-icon" src="\${esc(m.iconUri)}" alt="" />\` : \`<span class="mod-icon fallback" aria-hidden="true">\${esc(Array.from(m.name || '?')[0].toUpperCase())}</span>\`}
                  <span>\${esc(m.name)}</span>
                  \${m.enabled ? '' : '<span class="pill warn">désactivé</span>'}
                </div>
                <div class="mod-row-sub">\${esc(idsText)} · \${esc(m.fileName)}</div>
              </div>
              <div class="mod-row-badges">
                \${badges.join('')}
                <span class="pill \${sideCls}">\${pin}\${esc(side.short)}</span>
              </div>
            </div>
          \`;
        }).join('');
      }

      function renderAssetExplorer(m) {
        const cache = assetCache[m.projectID];
        const queryVal = cache && cache.query ? cache.query : '';
        const busyAttr = state.busy ? 'disabled' : '';
        let body = '';

        if (!cache) {
          body = '<div class="muted" style="font-size:11.5px;">Parcourez ou extrayez modèles, textures, sons ou recettes vers <code>overrides/kubejs/</code> sans toucher au jar.</div>';
        } else if (cache.loading) {
          body = '<div class="muted" style="font-size:12px;">⏳ Lecture du jar en cours…</div>';
        } else if (cache.error) {
          body = \`<div class="pill err">\${esc(cache.error)}</div>\`;
        } else if (cache.kind === 'folders') {
          if (!cache.folders.length) {
            body = '<div class="muted" style="font-size:12px;">Aucun dossier assets/ ou data/ trouvé dans ce jar.</div>';
          } else {
            body = '<div class="asset-results">' + cache.folders.map((f) => \`
              <div class="asset-folder" data-asset-folder="\${esc(f.path)}" data-id="\${m.projectID}" title="Cliquer pour lister les fichiers">
                <span>📁 \${esc(f.path)}</span>
                <span class="pill muted">\${f.count}</span>
              </div>
            \`).join('') + '</div>';
          }
        } else if (cache.kind === 'hits') {
          if (!cache.hits.length) {
            body = \`<div class="muted" style="font-size:12px;">Aucun fichier pour « \${esc(cache.query)} ».</div>\`;
          } else {
            const multiBtn = cache.hits.length > 1
              ? \`<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
                  <span class="muted" style="font-size:11px;">\${cache.hits.length} fichier(s) trouvé(s)</span>
                  <button class="small primary" data-asset-extract="\${esc(cache.query)}" data-id="\${m.projectID}" \${busyAttr}>⬇ Tout extraire (+ textures)</button>
                </div>\`
              : '';
            const shown = cache.hits.slice(0, 80);
            body = multiBtn + '<div class="asset-results">' + shown.map((h) => {
              const idx = h.lastIndexOf('/');
              const fname = idx === -1 ? h : h.slice(idx + 1);
              const fdir = idx === -1 ? '' : h.slice(0, idx);
              return \`
                <div class="file-item">
                  <div class="file-info">
                    <span class="file-name">\${esc(fname)}</span>
                    <span class="file-dir">\${esc(fdir)}</span>
                  </div>
                  <div class="file-actions">
                    <button class="small" data-asset-extract="\${esc(h)}" data-id="\${m.projectID}" \${busyAttr}>Extraire</button>
                  </div>
                </div>
              \`;
            }).join('') + (cache.hits.length > 80 ? \`<div class="muted" style="font-size:11px;padding:4px;">… et \${cache.hits.length - 80} autre(s). Affinez votre recherche.</div>\` : '') + '</div>';
          }
        }

        return \`
          <div class="section">
            <div class="section-head">
              <div class="section-title">Contenu du jar (mp asset)</div>
              <button class="small ghost" data-asset-list="\${m.projectID}" \${busyAttr}>Lister les dossiers</button>
            </div>
            <div class="search-row">
              <input id="asset-query" class="search-input" type="text" value="\${esc(queryVal)}" placeholder="Chercher dans ce mod : wrench, models/item, recipe…" />
              <button class="small" data-asset-search="\${m.projectID}" \${busyAttr}>Chercher</button>
            </div>
            \${body}
          </div>
        \`;
      }

      function renderDiffText(patch) {
        return patch.split('\\n').map((l) => {
          const cls = l.startsWith('@@') ? 'hunk' : l.startsWith('+') ? 'add' : l.startsWith('-') ? 'del' : '';
          return cls ? \`<span class="\${cls}">\${esc(l)}</span>\` : esc(l) + '\\n';
        }).join('');
      }

      function renderHistory(m) {
        let c = commitCache[m.projectID];
        if (!c) {
          c = commitCache[m.projectID] = { loading: true };
          vscode.postMessage({ type: 'modCommits', projectID: m.projectID });
        }
        let body;
        if (c.loading) body = '<div class="muted" style="font-size:12px;">⏳ Lecture de l\\'historique git…</div>';
        else if (c.error) body = \`<div class="pill err">\${esc(c.error)}</div>\`;
        else if (!c.commits.length) body = '<div class="muted" style="font-size:12px;">Aucun commit ne touche ce mod (ses configs, son patch ou sa ligne de mods.json).</div>';
        else {
          body = c.commits.map((k) => {
            const key = m.projectID + ':' + k.sha;
            const open = openCommit === key;
            let diff = '';
            if (open) {
              const d = diffCache[key];
              if (!d || d.loading) diff = '<div class="muted" style="font-size:11px;">⏳ Lecture des changements…</div>';
              else if (d.error) diff = \`<div class="pill err">\${esc(d.error)}</div>\`;
              else diff = d.files.map((f) => \`
                <div class="diff-file-head">
                  <span>\${esc(f.path)}\${f.truncated ? ' <span class="pill muted">tronqué</span>' : ''}</span>
                  <button class="small ghost" data-commit-file="\${esc(f.path)}" data-sha="\${esc(k.sha)}" title="Ouvrir avant / après dans l'éditeur de diff">Comparer</button>
                </div>
                <div class="diff">\${f.patch ? renderDiffText(f.patch) : '<span class="muted">(fichier binaire ou sans changement de texte)</span>'}</div>
              \`).join('');
            }
            return \`
              <div class="commit-row \${open ? 'open' : ''}" data-commit="\${esc(k.sha)}" data-id="\${m.projectID}" title="\${esc(k.subject)} — cliquer pour voir les changements">
                <span>\${open ? '▾' : '▸'}</span>
                <span class="commit-sha">\${esc(k.short)}</span>
                <span class="commit-subject">\${esc(k.subject)}</span>
                <span class="commit-meta">\${esc(k.author)} · \${esc(k.date)} · \${k.files.length} fichier\${k.files.length > 1 ? 's' : ''}</span>
              </div>
              \${open ? \`<div class="commit-diff">\${diff}</div>\` : ''}\`;
          }).join('');
        }
        return \`
          <div class="section">
            <div class="section-head">
              <div class="section-title">Historique git\${c.commits ? \` (\${c.commits.length})\` : ''}</div>
            </div>
            \${body}
          </div>
        \`;
      }

      function renderInspector() {
        const el = document.getElementById('inspector');
        const m = getSelectedMod();
        if (!m) {
          el.innerHTML = '<div class="empty">Sélectionnez un mod à gauche pour voir ses détails, ses fichiers modifiés et ses actions.</div>';
          return;
        }

        const busyAttr = state.busy ? 'disabled' : '';
        const selectedMods = getSelectedMods();
        const launchMods = selectedMods.length > 1 && selectedMods.some((x) => x.projectID === m.projectID) ? selectedMods : [m];
        const launchIds = launchMods.map((x) => x.projectID).join(',');
        const launchLabel = launchMods.length > 1 ? \`▶ Lancer la sélection (\${launchMods.length})\` : '▶ Lancer seul';
        const side = SIDE_INFO[m.side] || SIDE_INFO.both;
        const manual = isManualSide(m);
        const sideOpts = [
          ['client', 'Client seul'],
          ['server', 'Serveur seul'],
          ['both', 'Client + serveur'],
          ['auto', 'Auto (jar)'],
        ];

        const filesHtml = (m.files || []).map((f) => {
          const idx = f.rel.lastIndexOf('/');
          const fname = idx === -1 ? f.rel : f.rel.slice(idx + 1);
          const fdir = idx === -1 ? '' : f.rel.slice(0, idx);
          return \`
            <div class="file-item">
              <div class="file-info">
                <span class="file-name">
                  \${esc(fname)}
                  \${fileCategoryBadge(f.rel)}
                  <span class="pill \${f.change === 'ajoute' ? 'ok' : 'info'}">\${esc(f.change)}</span>
                </span>
                <span class="file-dir">\${esc(fdir)}</span>
              </div>
              <div class="file-actions">
                \${f.left ? \`<button class="small" data-file-action="diff" data-rel="\${esc(f.rel)}">Comparer</button>\` : ''}
                <button class="small ghost" data-file-action="open" data-rel="\${esc(f.rel)}">Ouvrir</button>
                <button class="small ghost" data-file-action="reveal" data-rel="\${esc(f.rel)}" title="Révéler dans l'explorateur">📁</button>
                <button class="small danger" data-file-action="delete" data-rel="\${esc(f.rel)}" title="Supprimer de overrides/">✕</button>
              </div>
            </div>
          \`;
        }).join('');

        const modifsSection = \`
          <div class="section">
            <div class="section-head">
              <div class="section-title">Nos modifications</div>
              \${(m.files.length || m.patch) ? \`<button class="small ghost" data-mod-action="reapply" data-id="\${m.projectID}" \${busyAttr} title="Remet ces fichiers et patchs dans le profil CurseForge">↻ Réappliquer</button>\` : ''}
            </div>
            \${m.patch ? \`
              <div class="file-item">
                <div class="file-info">
                  <span class="file-name">Patch Java <span class="pill info">mod-patches/\${esc(m.patchName)}</span></span>
                  <span class="file-dir">Sources modifiées, classes compilées et notes</span>
                </div>
                <div class="file-actions">
                  <button class="small" data-mod-action="openPatch" data-id="\${m.projectID}">NOTES.md</button>
                  \${m.devDir ? \`<button class="small primary" data-mod-action="devBuild" data-id="\${m.projectID}" \${busyAttr}>▶ Compiler</button>\` : ''}
                </div>
              </div>
            \` : ''}
            \${filesHtml || (!m.patch ? '<div class="muted" style="font-size:12px;">Aucune modification dans overrides/ ou mod-patches/ pour ce mod.</div>' : '')}
          </div>
        \`;

        el.innerHTML = \`
          <div class="insp-head">
            <div>
              <h2 class="insp-title">\${m.iconUri ? \`<img class="mod-icon big" src="\${esc(m.iconUri)}" alt="" />\` : ''}\${esc(m.name)}</h2>
              <div class="actions-bar">
                <span class="pill \${m.enabled ? 'ok' : 'warn'}">\${m.enabled ? 'Actif' : 'Désactivé'}</span>
                <span class="pill">\${esc(m.folder || 'mods')}</span>
                <span class="pill muted">\${m.source === 'modrinth' ? 'Modrinth' : m.source === 'local' ? 'jar local' : '#' + esc(m.projectID)}</span>
                \${m.status ? \`<span class="pill info">\${esc(m.status)}</span>\` : ''}
              </div>
            </div>
            <div class="actions-bar">
              \${m.enabled && m.folder === 'mods' ? \`<button class="ghost small" data-mod-action="launchMods" data-id="\${m.projectID}" data-ids="\${launchIds}" \${busyAttr} title="Minecraft avec les mods sélectionnés et leurs dépendances">\${launchLabel}</button>\` : ''}
              \${m.page ? \`<button class="ghost small" data-mod-action="openPage" data-id="\${m.projectID}">\${m.source === 'modrinth' ? 'Modrinth' : 'CurseForge'} ↗</button>\` : ''}
            </div>
          </div>

          \${m.compat ? \`<div class="pill warn" style="display:block;margin:8px 0;white-space:normal">⚠ Probablement incompatible avec le pack : \${esc(m.compat)}</div>\` : ''}
          \${m.source === 'local' ? '<div class="pill muted" style="display:block;margin:8px 0;white-space:normal">Mod local. Déposez le fichier exact dans le dossier de synchronisation pour le partager avec les autres PC.</div>' : ''}
          \${modifsSection}
          \${renderHistory(m)}
          \${renderAssetExplorer(m)}

          <div class="section">
            <div class="section-head">
              <div class="section-title">Côté (Client / Serveur)</div>
              <span class="pill \${manual ? 'info' : 'muted'}">\${manual ? '📌 Manuel (mp side)' : 'Détection auto'}</span>
            </div>
            <div style="font-size:12px;">
              <strong>\${esc(side.full)}</strong> — <span class="muted">\${esc(side.desc)}</span>
              <div class="muted" style="margin-top:2px;">Détail : \${esc(m.sideWhy)}</div>
              \${manual && m.autoSide ? \`<div class="muted" style="margin-top:2px;">Détection auto : \${esc((SIDE_INFO[m.autoSide] || SIDE_INFO.both).full)} — \${esc(m.autoWhy)}</div>\` : ''}
              <div class="muted" style="margin-top:2px;">Tags CurseForge : \${m.curseforge && m.curseforge.length ? esc(m.curseforge.join(' + ')) : 'aucun'}</div>
            </div>
            <div class="segmented">
              \${sideOpts.map(([val, lbl]) => {
                const isActive = manual ? m.side === val : val === 'auto';
                return \`<button class="seg-btn small \${isActive ? 'active' : ''}" data-set-side="\${val}" data-id="\${m.projectID}" \${busyAttr}>\${lbl}</button>\`;
              }).join('')}
            </div>
          </div>

          <div class="section">
            <div class="section-head">
              <div class="section-title">Code Java &amp; profil</div>
              \${m.devDir ? '<span class="pill ok">✓ dev/ prêt</span>' : '<span class="pill muted">non décompilé</span>'}
            </div>
            <div class="actions-bar">
              \${m.devDir ? \`
                <button class="primary small" data-mod-action="devBuild" data-id="\${m.projectID}" \${busyAttr}>▶ Compiler &amp; appliquer (mp dev-build)</button>
                <button class="small" data-mod-action="focus" data-id="\${m.projectID}">Ouvrir dev/</button>
              \` : \`
                <button class="small" data-mod-action="focus" data-id="\${m.projectID}" \${busyAttr}>Décompiler Java (mp dev-setup)</button>
              \`}
              <button class="small ghost" data-mod-action="reapply" data-id="\${m.projectID}" \${busyAttr}>Réappliquer (mp reapply)</button>
            </div>
          </div>

          <div class="section">
            <div class="section-title">Détails techniques</div>
            <div class="kv-grid">
              <div class="kv-k">Fichier</div><div class="kv-v">\${esc(m.fileName)}</div>
              <div class="kv-k">Mod ID(s)</div><div class="kv-v">\${m.ids && m.ids.length ? esc(m.ids.join(', ')) : '<span class="muted">aucun</span>'}</div>
              <div class="kv-k">Dossier patch</div><div class="kv-v">\${esc(m.patchName)}</div>
            </div>
          </div>
        \`;
      }

      function renderConsole() {
        const el = document.getElementById('console');
        const logs = state.logs || [];
        let cls = 'console';
        let statusHtml = '<span class="muted">Console mp prête</span>';

        if (state.busy) {
          cls += ' busy';
          statusHtml = \`<span>⏳ <strong>En cours :</strong> \${esc(state.busy)}</span>\`;
        } else if (state.lastRun) {
          const ok = state.lastRun.code === 0;
          cls += ok ? ' ok' : ' err';
          statusHtml = \`<span>\${ok ? '✓' : '✕'} <strong>\${esc(state.lastRun.title)}</strong> \${ok ? 'terminé' : 'a échoué (code ' + state.lastRun.code + ')'}</span>\`;
        }

        const linesHtml = logs.length
          ? logs.map((l) => {
              let c = '';
              if (l.startsWith('> mp ')) c = 'log-cmd';
              else if (/^\\s*(ECHEC|FAIL|ERREUR|Exception|Error)/i.test(l)) c = 'log-err';
              else if (/^\\s*(WARNING|AVERTISSEMENT|attention)/i.test(l)) c = 'log-warn';
              else if (/^\\s*(ok\\b|Tout est bon)/i.test(l)) c = 'log-ok';
              return \`<div class="\${c}">\${esc(l) || '&nbsp;'}</div>\`;
            }).join('')
          : '<div class="muted">Aucune commande exécutée pour l\\'instant.</div>';

        el.className = cls;
        el.innerHTML = \`
          <div class="console-bar" id="console-toggle">
            <div class="console-status">
              \${statusHtml}
              <span class="pill muted">\${logs.length} ligne(s)</span>
            </div>
            <div class="actions-bar">
              \${logs.length ? '<button class="ghost small" id="console-clear" type="button">Vider</button>' : ''}
              <button class="ghost small" data-cmd="showOutput" type="button">Sortie VS Code</button>
              <span class="muted" style="font-size:11px;">\${consoleOpen ? '▾ Masquer' : '▴ Afficher'}</span>
            </div>
          </div>
          <div id="console-body" class="console-body \${consoleOpen ? '' : 'hidden'}">\${linesHtml}</div>
        \`;

        if (consoleOpen) {
          const body = document.getElementById('console-body');
          body.scrollTop = body.scrollHeight;
        }
      }

      function renderAll() {
        renderHeader();
        renderKpis();
        renderList();
        renderInspector();
        renderConsole();
      }

      function selectAndRevealMod(projectID, keys = {}) {
        const result = applyModSelection(
          getFilteredMods().map((m) => m.projectID),
          [...selectedIds],
          selectionAnchorId,
          projectID,
          { shiftKey: !!keys.shiftKey, toggleKey: !!(keys.ctrlKey || keys.metaKey) }
        );
        selectedIds = new Set(result.selectedIds);
        selectionAnchorId = result.anchorId;
        state.selectedId = result.primaryId;
        state.selectedIds = result.selectedIds;
        vscode.postMessage({ type: 'selected', projectID: result.primaryId, projectIDs: result.selectedIds });
        renderList();
        renderInspector();
        const row = document.querySelector(\`.mod-row[data-mod-id="\${projectID}"]\`);
        if (row) row.scrollIntoView({ block: 'nearest' });
      }

      document.addEventListener('click', (e) => {
        if (e.target.id === 'more-btn' || e.target.closest('#more-btn')) {
          menuOpen = !menuOpen;
          document.getElementById('more-menu')?.classList.toggle('hidden', !menuOpen);
          return;
        }
        if (menuOpen && !e.target.closest('.menu-wrap')) {
          menuOpen = false;
          document.getElementById('more-menu')?.classList.add('hidden');
        }

        if (e.target.id === 'console-clear') {
          e.stopPropagation();
          vscode.postMessage({ type: 'clearLogs' });
          return;
        }

        const target = e.target.closest('button, .kpi, .mod-row, .pill.clickable, .asset-folder, .commit-row, #console-toggle');
        if (!target) return;

        if (target.id === 'console-toggle') {
          if (e.target.closest('button')) return;
          consoleOpen = !consoleOpen;
          renderConsole();
          return;
        }
        if (target.dataset.cmd) {
          menuOpen = false;
          if (['test', 'sync', 'syncNoGit', 'pack', 'import', 'reapplyAll'].includes(target.dataset.cmd)) {
            consoleOpen = true;
          }
          vscode.postMessage({ type: 'run', name: target.dataset.cmd });
          return;
        }
        if (target.dataset.jumpMod) {
          activeTab = 'mods';
          activeFilter = 'all';
          folderFilter = 'all';
          searchQuery = '';
          const searchEl = document.getElementById('search');
          if (searchEl) searchEl.value = '';
          selectAndRevealMod(Number(target.dataset.jumpMod));
          return;
        }
        if (target.dataset.tab) activeTab = target.dataset.tab;
        if (target.dataset.filter) {
          activeFilter = target.dataset.filter;
          renderKpis();
          renderList();
          return;
        }
        if (target.id === 'tab-mods') { activeTab = 'mods'; renderKpis(); renderList(); return; }
        if (target.id === 'tab-other') { activeTab = 'other'; renderKpis(); renderList(); return; }
        if (target.id === 'clear-search') {
          searchQuery = '';
          document.getElementById('search').value = '';
          renderList();
          return;
        }
        if (target.dataset.modId) {
          e.preventDefault();
          selectAndRevealMod(Number(target.dataset.modId), e);
          return;
        }
        if (target.dataset.modAction) {
          const projectIDs = String(target.dataset.ids || target.dataset.id || '')
            .split(',').map(Number).filter(Number.isFinite);
          vscode.postMessage({ type: 'modAction', action: target.dataset.modAction, projectID: Number(target.dataset.id), projectIDs });
          return;
        }
        if (target.dataset.setSide) {
          vscode.postMessage({ type: 'setSide', projectID: Number(target.dataset.id), side: target.dataset.setSide });
          return;
        }
        if (target.dataset.assetList) {
          const id = Number(target.dataset.assetList);
          assetCache[id] = { loading: true };
          renderInspector();
          vscode.postMessage({ type: 'assetList', projectID: id });
          return;
        }
        if (target.dataset.assetSearch) {
          const id = Number(target.dataset.assetSearch);
          const q = (document.getElementById('asset-query')?.value || '').trim();
          if (!q) return;
          assetCache[id] = { loading: true, query: q };
          renderInspector();
          vscode.postMessage({ type: 'assetSearch', projectID: id, query: q });
          return;
        }
        if (target.dataset.assetFolder) {
          const id = Number(target.dataset.id);
          const q = target.dataset.assetFolder;
          assetCache[id] = { loading: true, query: q };
          renderInspector();
          vscode.postMessage({ type: 'assetSearch', projectID: id, query: q });
          return;
        }
        if (target.dataset.assetExtract) {
          const id = Number(target.dataset.id);
          consoleOpen = true;
          vscode.postMessage({ type: 'assetExtract', projectID: id, find: target.dataset.assetExtract });
          return;
        }
        if (target.dataset.commit) {
          const id = Number(target.dataset.id);
          const key = id + ':' + target.dataset.commit;
          openCommit = openCommit === key ? null : key;
          if (openCommit && !diffCache[key]) {
            diffCache[key] = { loading: true };
            vscode.postMessage({ type: 'commitDiff', projectID: id, sha: target.dataset.commit });
          }
          renderInspector();
          return;
        }
        if (target.dataset.commitFile) {
          vscode.postMessage({ type: 'commitFileDiff', sha: target.dataset.sha, path: target.dataset.commitFile });
          return;
        }
        if (target.dataset.fileAction) {
          vscode.postMessage({ type: 'fileAction', action: target.dataset.fileAction, rel: target.dataset.rel });
        }
      });

      document.getElementById('search').addEventListener('input', (e) => {
        searchQuery = e.target.value || '';
        renderList();
      });
      document.getElementById('folder-filter').addEventListener('change', (e) => {
        folderFilter = e.target.value || 'all';
        renderList();
      });
      document.getElementById('sort-mode').addEventListener('change', (e) => {
        sortMode = e.target.value || 'name';
        renderList();
      });

      document.addEventListener('keydown', (e) => {
        const activeTag = (document.activeElement && document.activeElement.tagName) || '';
        if (e.key === '/' && activeTag !== 'INPUT' && activeTag !== 'TEXTAREA') {
          e.preventDefault();
          const s = document.getElementById('search');
          if (s) { s.focus(); s.select(); }
          return;
        }
        if (e.key === 'Enter' && document.activeElement && document.activeElement.id === 'asset-query') {
          const m = getSelectedMod();
          const q = (document.activeElement.value || '').trim();
          if (m && q) {
            assetCache[m.projectID] = { loading: true, query: q };
            renderInspector();
            vscode.postMessage({ type: 'assetSearch', projectID: m.projectID, query: q });
          }
          return;
        }
        if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && activeTab === 'mods' && activeTag !== 'INPUT' && activeTag !== 'SELECT') {
          const filtered = getFilteredMods();
          if (!filtered.length) return;
          e.preventDefault();
          const curId = (getSelectedMod() || {}).projectID;
          const idx = filtered.findIndex((m) => m.projectID === curId);
          const nextIdx = e.key === 'ArrowDown'
            ? Math.min(filtered.length - 1, idx + 1)
            : Math.max(0, idx <= 0 ? 0 : idx - 1);
          selectAndRevealMod(filtered[nextIdx].projectID);
        }
      });

      window.addEventListener('message', (ev) => {
        const msg = ev.data;
        if (!msg) return;
        if (msg.type === 'state') {
          const hadErr = msg.lastRun && msg.lastRun.code !== 0;
          if (hadErr) consoleOpen = true;
          const previousIds = [...selectedIds];
          state = msg;
          const validIds = new Set(((state.index && state.index.mods) || []).map((m) => m.projectID));
          const kept = previousIds.filter((id) => validIds.has(id));
          const incoming = Array.isArray(msg.selectedIds) ? msg.selectedIds.filter((id) => validIds.has(id)) : [];
          selectedIds = new Set(kept.length ? kept : incoming);
          if (!selectedIds.size && msg.selectedId != null && validIds.has(msg.selectedId)) selectedIds.add(msg.selectedId);
          if (!validIds.has(selectionAnchorId)) selectionAnchorId = msg.selectedId;
          commitCache = {}; diffCache = {}; // un sync ou un commit a pu changer l'historique
          renderAll();
        } else if (msg.type === 'logs') {
          state.logs = msg.logs || [];
          state.busy = msg.busy;
          state.lastRun = msg.lastRun;
          if (msg.lastRun && msg.lastRun.code !== 0) consoleOpen = true;
          renderHeader();
          renderConsole();
        } else if (msg.type === 'assetData') {
          assetCache[msg.projectID] = { ...msg, loading: false };
          const cur = getSelectedMod();
          if (cur && cur.projectID === msg.projectID) renderInspector();
        } else if (msg.type === 'modCommitsData') {
          commitCache[msg.projectID] = { loading: false, error: msg.error, commits: msg.commits || [] };
          const cur = getSelectedMod();
          if (cur && cur.projectID === msg.projectID) renderInspector();
        } else if (msg.type === 'commitDiffData') {
          diffCache[msg.projectID + ':' + msg.sha] = { loading: false, error: msg.error, files: msg.files || [] };
          const cur = getSelectedMod();
          if (cur && cur.projectID === msg.projectID) renderInspector();
        } else if (msg.type === 'selectMod' || msg.type === 'selectMods') {
          activeTab = 'mods';
          const mods = (state.index && state.index.mods) || [];
          const targetMod = mods.find((m) => m.projectID === msg.projectID);
          const requestedIds = Array.isArray(msg.projectIDs) && msg.projectIDs.length ? msg.projectIDs : [msg.projectID];
          const targetMods = requestedIds.map((id) => mods.find((m) => m.projectID === id)).filter(Boolean);
          if (targetMod && targetMods.some((m) => !modMatches(m, searchQuery.trim().toLowerCase()))) {
            activeFilter = 'all';
            folderFilter = 'all';
            searchQuery = '';
            const s = document.getElementById('search');
            const f = document.getElementById('folder-filter');
            if (s) s.value = '';
            if (f) f.value = 'all';
          }
          state.selectedId = msg.projectID;
          selectedIds = new Set(requestedIds);
          selectionAnchorId = msg.projectID;
          renderAll();
          const row = document.querySelector(\`.mod-row[data-mod-id="\${msg.projectID}"]\`);
          if (row) row.scrollIntoView({ block: 'nearest' });
        } else if (msg.type === 'setFilter') {
          activeTab = 'mods';
          activeFilter = msg.filter || 'all';
          renderAll();
        }
      });

      renderAll();
      vscode.postMessage({ type: 'ready' });
    })();
  </script>
</body>
</html>`;
}

module.exports = { renderDashboardHtml, applyModSelection };
