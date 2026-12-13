// Genere le HTML/CSS/JS de CurseForge Mod Manager (Webview VS Code).
// Aucune dependance externe ; utilise uniquement les variables CSS natives de VS Code.
const crypto = require('crypto');
const { filePickerCss, filePickerMarkup, setupFilePicker } = require('./file-picker');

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
      --radius: 12px;
      --accent: var(--vscode-textLink-foreground, #72a8e8);
      --accent-wash: color-mix(in srgb, var(--accent) 10%, var(--bg));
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
      max-width: 1540px;
      margin: 0 auto;
      padding: 16px clamp(12px, 2.4vw, 32px);
      gap: 12px;
    }

    /* Header */
    .header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px 14px;
      padding: 18px 20px;
      background: linear-gradient(115deg, var(--accent-wash), var(--card) 65%);
      border: 1px solid var(--border);
      border-radius: 16px;
    }
    .pack-heading { display: flex; align-items: center; gap: 13px; min-width: 0; }
    .pack-icon { width: 52px; height: 52px; flex: 0 0 52px; border-radius: 12px; }
    .title-block { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
    .title { font-size: clamp(20px, 3vw, 28px); line-height: 1.15; font-weight: 720; margin: 0; overflow-wrap: anywhere; }
    .meta-row { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; color: var(--muted); font-size: 12px; }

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
      padding: 6px 11px;
      border-radius: 7px;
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
    .menu-sep { height: 1px; background: var(--border); margin: 3px 4px; }

    .workspace-nav { display: flex; gap: 5px; border-bottom: 1px solid var(--border); overflow-x: auto; }
    .tab-btn { gap: 7px; background: transparent; color: var(--muted); padding: 9px 14px; border-radius: 8px 8px 0 0; border-bottom: 2px solid transparent; }
    .tab-btn.active { color: var(--fg); background: var(--accent-wash); border-bottom-color: var(--accent); font-weight: 650; }

    /* Pack summary */
    .kpis {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 10px;
    }
    .kpi {
      display: flex;
      align-items: flex-start;
      flex-direction: column;
      gap: 2px;
      padding: 10px 13px;
      text-align: left;
      color: var(--fg);
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      cursor: pointer;
      transition: border-color 0.12s ease;
    }
    .kpi:hover { border-color: var(--focus); }
    .kpi.selected { border-color: var(--accent); background: var(--accent-wash); }
    .kpi-label { font-size: 11px; font-weight: 600; color: var(--muted); }
    .kpi-sub { font-size: 11px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .kpi-value { font-size: 22px; line-height: 1.15; font-weight: 720; white-space: nowrap; font-variant-numeric: tabular-nums; }

    /* Main Split */
    .main {
      display: grid;
      grid-template-columns: minmax(295px, 1fr) minmax(330px, 1.12fr);
      gap: 12px;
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
    .catalog-pane { container: catalog / inline-size; }

    .pane-head {
      padding: 12px 14px;
      border-bottom: 1px solid var(--border);
      display: flex;
      flex-direction: column;
      gap: 9px;
    }
    .pane-label { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
    .pane-label h2 { font-size: 13px; margin: 0; font-weight: 680; }

    .search-row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-bottom: 8px; }
    .search-input, .select-input {
      background: var(--input-bg);
      color: var(--input-fg);
      border: 1px solid var(--input-border);
      border-radius: 6px;
      padding: 6px 8px;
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
      padding: 6px;
    }
    .mod-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 8px;
      border-radius: 7px;
      cursor: pointer;
      border: 1px solid transparent;
      user-select: none;
    }
    .mod-row:hover { background: var(--hover); }
    .mod-row.selected { background: var(--active); color: var(--active-fg); }
    .mod-row.selected .muted, .mod-row.selected .mod-row-sub { color: var(--active-fg); opacity: 0.85; }
    .mod-row.disabled-mod { opacity: 0.72; }
    .mod-row-left { min-width: 0; display: flex; align-items: center; gap: 9px; }
    .mod-summary { min-width: 0; }
    .mod-row-name { display: block; font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .mod-row-sub { display: block; font-size: 11px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .mod-row-badges { display: flex; gap: 4px; flex-shrink: 0; align-items: center; }

    /* Inspector */
    .mod-icon { width: 31px; height: 31px; border-radius: 7px; object-fit: cover; flex: none; vertical-align: middle; }
    .mod-icon.fallback { display: inline-grid; place-items: center; background: var(--vscode-badge-background); color: var(--vscode-badge-foreground); font-size: 11px; }
    .mod-icon.big { width: 42px; height: 42px; }
    .inspector {
      flex: 1;
      overflow-y: auto;
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 11px;
    }
    .insp-head { display: grid; gap: 11px; }
    .insp-identity { display: flex; align-items: flex-start; gap: 10px; min-width: 0; }
    .insp-identity > div { min-width: 0; }
    .insp-title { font-size: 19px; font-weight: 710; margin: 0 0 6px 0; overflow-wrap: anywhere; }
    .notice { margin: 0; padding: 8px 10px; border: 1px solid var(--border); border-radius: 7px; color: var(--muted); font-size: 12px; }
    .notice.warn { color: var(--warn); background: color-mix(in srgb, var(--warn) 8%, var(--bg)); }
    .section {
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 11px 13px;
      background: var(--bg);
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .section-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .section-title { font-size: 12px; font-weight: 680; color: var(--fg); }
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
    .hidden, [hidden] { display: none !important; }

    .main.pack-files { grid-template-columns: 1fr; }
    .main.pack-files .inspector-pane { display: none; }
    .drive { flex: 1; min-height: 0; overflow: auto; }
    .drive-content { display: grid; gap: 14px; max-width: 1040px; margin: 0 auto; padding: 1px 1px 6px; }
    .drive-banner { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 14px; padding: 20px; border: 1px solid var(--border); border-radius: var(--radius); background: var(--accent-wash); }
    .drive-banner h2 { font-size: 22px; line-height: 1.2; margin: 0 0 4px; }
    .drive-banner p, .drive-card p { color: var(--muted); margin: 0; }
    .drive-status { display: inline-flex; align-items: center; gap: 7px; padding: 5px 10px; border: 1px solid var(--border); border-radius: 20px; font-size: 11px; font-weight: 600; }
    .drive-status::before { content: ''; width: 7px; height: 7px; border-radius: 50%; background: currentColor; }
    .drive-status[data-tone="ok"] { color: var(--ok); }
    .drive-status[data-tone="warn"] { color: var(--warn); }
    .drive-grid { display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr); gap: 14px; }
    .drive-card { display: flex; flex-direction: column; gap: 12px; min-width: 0; padding: 16px; border: 1px solid var(--border); border-radius: var(--radius); background: var(--card); }
    .drive-card h3 { margin: 0; font-size: 15px; }
    .drive-field { display: grid; gap: 5px; }
    .drive-field label, .drive-field strong { font-size: 12px; font-weight: 650; }
    .drive-field input { width: 100%; }
    .drive-imports { display: grid; gap: 7px; }
    .drive-import-row { display: flex; align-items: center; gap: 8px; padding: 7px; border: 1px solid var(--border); border-radius: 7px; }
    .drive-import-row > div { flex: 1; min-width: 0; overflow-wrap: anywhere; }
    .drive-import-row .actions-bar { flex: 0 0 auto; }
    .drive-actions { display: flex; flex-wrap: wrap; gap: 6px; }
    .drive-card .drive-feedback { overflow-wrap: anywhere; }
    .drive-feedback[data-tone="warn"], .drive-feedback[data-tone="error"] { color: var(--warn); }
    .drive-feedback[data-tone="ok"] { color: var(--ok); }
    .drive-import { align-self: flex-start; }
    .drive-rule { margin: 0; border: 0; border-top: 1px solid var(--border); }
    .drive-progress { display: grid; gap: 5px; }
    .drive-progress progress { width: 100%; height: 8px; accent-color: var(--vscode-progressBar-background, var(--accent)); }
    .drive-progress span { color: var(--muted); font-size: 11px; overflow-wrap: anywhere; }
    ${filePickerCss}

    @media (max-width: 750px) {
      .kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .app { height: auto; min-height: 100vh; }
      .main, .drive-grid { grid-template-columns: 1fr; }
      .list { max-height: 49vh; min-height: 160px; }
      .inspector, .drive { overflow: visible; }
    }
    @media (max-width: 470px) {
      .header, .drive-banner, .drive-card { padding: 12px; }
      .file-item { flex-wrap: wrap; }
    }
    @container catalog (max-width: 415px) {
      .mod-row-badges .optional { display: none; }
    }
  </style>
</head>
<body>
  <div class="app">
    <header id="header" class="header"></header>
    <nav class="workspace-nav" aria-label="Sections du tableau de bord">
      <button id="tab-mods" class="tab-btn active" type="button" data-tab="mods" aria-controls="catalog">Mods</button>
      <button id="tab-other" class="tab-btn" type="button" data-tab="other" aria-controls="catalog">Fichiers du pack</button>
      <button id="tab-drive" class="tab-btn" type="button" data-tab="drive" aria-controls="drive">Google Drive</button>
    </nav>
    <div id="kpis" class="kpis"></div>

    <main id="catalog" class="main">
      <div class="pane catalog-pane">
        <div class="pane-head">
          <div class="pane-label">
            <h2 id="list-title">Liste des mods</h2>
            <span id="list-count" class="muted"></span>
          </div>
          <div id="mods-controls">
            <div class="search-row">
              <input id="search" class="search-input" type="search" aria-label="Rechercher dans les mods" placeholder="Rechercher un mod…" />
              <button id="clear-search" class="ghost small hidden" type="button" title="Effacer la recherche">✕</button>
              <select id="folder-filter" class="select-input" title="Filtrer par dossier">
                <option value="all">Tous types</option>
                <option value="mods">mods/</option>
                <option value="resourcepacks">resourcepacks/</option>
                <option value="shaderpacks">shaderpacks/</option>
                <option value="datapacks">datapacks/</option>
              </select>
              <select id="sort-mode" class="select-input" title="Ordre d'affichage">
                <option value="name">Nom</option>
                <option value="modified">Modifiés d’abord</option>
              </select>
            </div>
            <div id="chips" class="chips"></div>
          </div>
        </div>
        <div id="list" class="list" tabindex="0"></div>
      </div>

      <div class="pane inspector-pane">
        <div id="inspector" class="inspector"></div>
      </div>
    </main>

    <section id="drive" class="drive hidden" aria-labelledby="drive-title">
      <div class="drive-content">
        <div class="drive-banner">
          <div>
            <h2 id="drive-title">Google Drive</h2>
            <p>Récupère les mods partagés pour ton profil CurseForge.</p>
          </div>
          <span id="drive-status" class="drive-status" role="status">Chargement…</span>
        </div>
        <div class="drive-grid">
          <form id="drive-form" class="drive-card">
            <h3>Dossier partagé</h3>
            <div class="drive-field">
              <label for="drive-url">Lien Google Drive</label>
              <input id="drive-url" class="search-input" type="url" required placeholder="https://drive.google.com/drive/folders/…" aria-describedby="drive-help" spellcheck="false">
              <p id="drive-help">Le lien suffit pour lire un dossier public. La connexion Google ouvre la page officielle où Google demande ton e-mail et ton mot de passe.</p>
            </div>
            <div class="drive-actions">
              <button id="drive-save" class="primary" type="submit">Enregistrer</button>
              <button id="drive-open" class="ghost" type="button" data-drive="open">Ouvrir dans Drive ↗</button>
              <button id="drive-remove" class="ghost" type="button" data-drive="remove">Retirer le lien</button>
            </div>
            <hr class="drive-rule">
            <div class="drive-field">
              <strong>Compte Google</strong>
              <p id="drive-account">Le plugin ne reçoit jamais ton mot de passe. Google gère l’e-mail, le mot de passe et l’autorisation Drive dans son navigateur.</p>
              <div class="drive-actions">
                <button id="drive-connect" type="button" class="ghost" data-drive="connect">Connecter Google</button>
                <button id="drive-disconnect" type="button" class="ghost" data-drive="disconnect" hidden>Déconnecter Google</button>
              </div>
            </div>
          </form>
          <div class="drive-card">
            <h3>Mods du profil</h3>
            <p id="drive-profile">Profil CurseForge</p>
            <hr class="drive-rule">
            <p>Les JAR manquants sont proposés au changement de profil. Tu peux aussi les rechercher ici.</p>
            <div class="drive-actions">
              <button id="drive-add" class="primary drive-import" type="button" data-drive="add">Choisir les mods à ajouter</button>
              <button id="drive-upload" class="ghost" type="button" data-drive="upload">Envoyer les mods locaux</button>
              <button id="drive-check" class="ghost" type="button" data-drive="check">Tester la connexion et les droits</button>
            </div>
            <div class="drive-progress" id="drive-progress" hidden>
              <progress max="100" aria-label="Progression des envois Google Drive"></progress>
              <span id="drive-progress-label" role="status"></span>
            </div>
            <p id="drive-feedback" class="drive-feedback" role="status"></p>
          </div>
        </div>
        <div class="drive-card">
          <h3 id="drive-import-title">Mods importés depuis Drive</h3>
          <div id="drive-imports" class="drive-imports"></div>
        </div>
      </div>
    </section>

    <div id="console" class="console"></div>
  </div>
  ${filePickerMarkup}

  <script nonce="${nonce}">
    (function () {
      ${applyModSelection.toString()}
      const vscode = acquireVsCodeApi();
      const showFilePicker = (${setupFilePicker.toString()})(document, vscode);
      let state = ${safeJson};
      let activeTab = state.initialTab || 'mods';
      let activeFilter = 'all';
      let folderFilter = 'all';
      let sortMode = 'name';
      let searchQuery = '';
      let selectedIds = new Set(Array.isArray(state.selectedIds) ? state.selectedIds : (state.selectedId == null ? [] : [state.selectedId]));
      let selectionAnchorId = state.selectedId;
      let menuOpen = false;
      let consoleOpen = false;
      let driveConfig = null;
      let driveConnected = false;
      let driveLoaded = false;
      let drivePending = false;
      let driveFeedback = null;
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
        if (activeFilter === 'missing' && !m.missing) return false;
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

      function testableSelection() {
        return getSelectedMods().filter((mod) => mod.enabled && mod.folder === 'mods' && !mod.missing);
      }

      function updateTestSelection() {
        const button = document.getElementById('test-selection');
        if (!button) return;
        const selected = testableSelection();
        button.textContent = '▶ Tester la sélection (' + selected.length + ')';
        button.disabled = !!state.busy || !selected.length;
        button.dataset.ids = selected.map((mod) => mod.projectID).join(',');
        button.dataset.id = selected[0]?.projectID ?? '';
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
          <div class="pack-heading">
            \${state.brandUri ? \`<img class="pack-icon" src="\${esc(state.brandUri)}" alt="">\` : ''}
            <div class="title-block">
              <h1 class="title">\${esc(state.packTitle || p.name)}</h1>
              <div class="meta-row">
                \${p.version ? \`<span class="pill info">Pack \${esc(p.version)}</span>\` : ''}
                <span class="pill">Minecraft \${esc(p.minecraft)}</span>
                <span class="pill muted">\${esc(p.modLoader)}</span>
                \${basePill}
                \${currentMod ? \`<button class="ghost small" data-jump-mod="\${currentMod.projectID}">★ \${esc(currentMod.name)}</button>\` : ''}
              </div>
            </div>
          </div>
          <div class="actions-bar">
            <button id="test-selection" class="primary" data-mod-action="launchMods" \${busyAttr}>▶ Tester la sélection</button>
            <button class="ghost" data-cmd="sync" \${busyAttr}>Synchroniser</button>
            <button class="ghost" data-cmd="addLocal" \${busyAttr}>+ Ajouter un mod local</button>
            <div class="menu-wrap">
              <button id="more-btn" class="ghost" type="button" aria-expanded="\${menuOpen}" aria-controls="more-menu">Plus ▾</button>
              <div id="more-menu" class="menu-popover \${menuOpen ? '' : 'hidden'}">
                <button class="menu-item" data-cmd="import" \${busyAttr}>Changer de profil CurseForge</button>
                <button class="menu-item" data-cmd="openProfile" title="\${esc(p.profile)}">Ouvrir le dossier de \${esc(profName)}</button>
                <button class="menu-item" data-cmd="setBase" \${busyAttr}>Changer la référence</button>
                <button class="menu-item" data-cmd="pack" \${busyAttr}>Créer le ZIP CurseForge</button>
                <button class="menu-item" data-cmd="clean" \${busyAttr}>Nettoyer les configs</button>
                <div class="menu-sep"></div>
                <button class="menu-item" data-cmd="syncNoGit" \${busyAttr}>Appliquer au profil sans Git</button>
                <button class="menu-item" data-cmd="export" \${busyAttr}>Exporter depuis CurseForge</button>
                <button class="menu-item" data-cmd="reapplyAll" \${busyAttr}>Réappliquer nos modifications</button>
                <button class="menu-item" data-cmd="refresh" \${busyAttr}>Relire le modpack</button>
                <button class="menu-item" data-cmd="test" \${busyAttr}>Vérifier le modpack</button>
                <button class="menu-item" data-cmd="launch" \${busyAttr}>Lancer le modpack entier</button>
                <button class="menu-item" data-cmd="showOutput">Afficher les logs VS Code</button>
              </div>
            </div>
          </div>
        \`;
        updateTestSelection();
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
          <button type="button" class="kpi \${activeFilter === c.id ? 'selected' : ''}" data-filter="\${c.id}" aria-pressed="\${activeFilter === c.id}">
            <span class="kpi-label">\${c.label}</span>
            <strong class="kpi-value">\${c.value}</strong>
            <span class="kpi-sub">\${c.sub}</span>
          </button>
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
          ['missing', 'Introuvables', (state.index?.mods || []).filter((mod) => mod.missing).length],
          ['client', 'Client seul', s.clientOnly],
          ['server', 'Serveur seul', s.serverOnly],
          ['both', 'Communs', s.bothSide],
          ['manual', 'Manuel', s.manualSide],
        ];
        el.innerHTML = defs.map(([id, label, count]) => \`
          <button type="button" class="chip \${activeFilter === id ? 'active' : ''} \${count === 0 ? 'zero' : ''}" data-filter="\${id}" aria-pressed="\${activeFilter === id}">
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

        document.getElementById('list-title').textContent = activeTab === 'other' ? 'Fichiers et mods retirés' : 'Liste des mods';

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
          if (m.missing) badges.push(\`<span class="pill warn" title="\${esc(m.missing)}">⚠ Introuvable</span>\`);
          else badges.push(\`<span class="pill \${m.enabled ? 'ok' : 'muted'}">\${m.enabled ? 'Activé' : 'Désactivé'}</span>\`);
          if (m.patch) badges.push('<span class="pill info optional">Patch</span>');
          else if (m.files && m.files.length) badges.push(\`<span class="pill optional">\${m.files.length} fic.</span>\`);
          if (m.devDir) badges.push('<span class="pill ok optional">Dev</span>');
          if (m.compat) badges.unshift(\`<span class="pill warn optional" title="\${esc(m.compat)}">⚠ Compatibilité</span>\`);
          if (m.source === 'local') badges.push('<span class="pill muted optional">Local</span>');

          const side = SIDE_INFO[m.side] || SIDE_INFO.both;
          const sideCls = m.side === 'client' ? 'ok' : m.side === 'server' ? 'info' : 'muted';
          const pin = isManualSide(m) ? '📌 ' : '';
          const idsText = (m.ids && m.ids.length) ? m.ids.join(', ') : m.folder;

          return \`
            <div class="mod-row \${sel} \${m.enabled ? '' : 'disabled-mod'}" data-mod-id="\${m.projectID}" aria-selected="\${selectedIds.has(m.projectID)}" title="Clic : sélectionner · Ctrl+clic : ajouter/retirer · Maj+clic : sélectionner une plage">
              <div class="mod-row-left">
                \${m.iconUri ? \`<img class="mod-icon" src="\${esc(m.iconUri)}" alt="" loading="lazy">\` : \`<span class="mod-icon fallback" aria-hidden="true">\${esc(Array.from(m.name || '?')[0].toUpperCase())}</span>\`}
                <div class="mod-summary">
                  <span class="mod-row-name">\${m.projectID === state.currentId ? '★ ' : ''}\${esc(m.name)}</span>
                  <span class="mod-row-sub">\${m.missing ? esc(m.missing) : \`\${esc(idsText)} · \${esc(m.fileName)}\`}</span>
                </div>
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
              <div class="section-title">Contenu du JAR</div>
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
        const selectedMods = testableSelection();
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
            <div class="insp-identity">
              \${m.iconUri ? \`<img class="mod-icon big" src="\${esc(m.iconUri)}" alt="">\` : \`<span class="mod-icon big fallback" aria-hidden="true">\${esc(Array.from(m.name || '?')[0].toUpperCase())}</span>\`}
              <div>
                <h2 class="insp-title">\${esc(m.name)}</h2>
                <div class="actions-bar">
                  \${m.missing ? '' : \`<span class="pill \${m.enabled ? 'ok' : 'muted'}">\${m.enabled ? 'Activé' : 'Désactivé'}</span>\`}
                  <span class="pill">\${esc(m.folder || 'mods')}</span>
                  <span class="pill muted">\${m.source === 'modrinth' ? 'Modrinth' : m.source === 'local' ? 'JAR local' : '#' + esc(m.projectID)}</span>
                  \${m.status ? \`<span class="pill info">\${esc(m.status)}</span>\` : ''}
                </div>
              </div>
            </div>
            <div class="actions-bar">
              \${m.enabled && m.folder === 'mods' && !m.missing ? \`<button class="ghost small" data-mod-action="launchMods" data-id="\${m.projectID}" data-ids="\${launchIds}" \${busyAttr} title="Minecraft avec les mods sélectionnés et leurs dépendances">\${launchLabel}</button>\` : ''}
              \${m.page ? \`<button class="ghost small" data-mod-action="openPage" data-id="\${m.projectID}">\${m.source === 'modrinth' ? 'Modrinth' : 'CurseForge'} ↗</button>\` : ''}
              \${configButtons(m)}
            </div>
          </div>

          \${m.missing ? \`<p class="notice warn"><strong>⚠ Introuvable.</strong> \${esc(m.missing)}</p>\` : ''}
          \${m.compat ? \`<p class="notice warn">⚠ Compatibilité : \${esc(m.compat)}</p>\` : ''}
          \${m.source === 'local' ? '<p class="notice">Pour partager ce mod local, dépose son JAR dans le dossier Google Drive.</p>' : ''}
          \${modifsSection}
          \${renderHistory(m)}
          \${renderAssetExplorer(m)}

          <div class="section">
            <div class="section-head">
              <div class="section-title">Côté (Client / Serveur)</div>
              <span class="pill \${manual ? 'info' : 'muted'}">\${manual ? 'Manuel' : 'Détection auto'}</span>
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
                <button class="primary small" data-mod-action="devBuild" data-id="\${m.projectID}" \${busyAttr}>▶ Compiler et appliquer</button>
                <button class="small" data-mod-action="focus" data-id="\${m.projectID}">Ouvrir dev/</button>
              \` : \`
                <button class="small" data-mod-action="focus" data-id="\${m.projectID}" \${busyAttr}>Décompiler Java</button>
              \`}
              <button class="small ghost" data-mod-action="reapply" data-id="\${m.projectID}" \${busyAttr}>Réappliquer les modifications</button>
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

      function renderNavigation() {
        const drive = activeTab === 'drive';
        const catalog = document.getElementById('catalog');
        catalog.classList.toggle('hidden', drive);
        catalog.classList.toggle('pack-files', activeTab === 'other');
        document.getElementById('drive').classList.toggle('hidden', !drive);
        document.getElementById('kpis').classList.toggle('hidden', activeTab !== 'mods' || !state.index);
        for (const id of ['mods', 'other', 'drive']) {
          const tab = document.getElementById('tab-' + id);
          tab.classList.toggle('active', activeTab === id);
          if (activeTab === id) tab.setAttribute('aria-current', 'page');
          else tab.removeAttribute('aria-current');
        }
      }

      function configButtons(mod) {
        const config = mod.configFiles?.length
          ? \`<button type="button" class="ghost small" data-mod-action="config" data-id="\${mod.projectID}">Ouvrir la config</button>\` : '';
        const files = mod.configFiles?.length || mod.files?.length
          ? \`<button type="button" class="ghost small" data-mod-action="configFolder" data-id="\${mod.projectID}">Fichiers du mod</button>\` : '';
        return config + files;
      }

      function renderDrive() {
        const url = document.getElementById('drive-url');
        const dirty = url.value.trim() !== (driveConfig?.url || '');
        const profile = state.packTitle || state.index?.pack?.name;
        const locked = !driveLoaded || drivePending;
        const needsSaved = locked || dirty || !driveConfig;
        url.disabled = locked;
        document.getElementById('drive-save').disabled = locked || !url.value.trim() || !dirty;
        document.getElementById('drive-connect').disabled = locked;
        document.getElementById('drive-disconnect').disabled = locked;
        document.getElementById('drive-connect').hidden = driveConnected;
        document.getElementById('drive-disconnect').hidden = !driveConnected;
        document.getElementById('drive-account').textContent = driveConnected
          ? 'Compte connecté. Le test vérifie les droits sur ce lien.'
          : 'Connecte un compte pour accéder aux dossiers privés et envoyer des JAR. Un lien public peut être lu sans compte.';
        document.getElementById('drive-open').disabled = locked || !driveConfig;
        document.getElementById('drive-remove').disabled = locked || !driveConfig;
        document.getElementById('drive-add').disabled = needsSaved || !!state.busy || !state.index?.pack?.profile;
        document.getElementById('drive-upload').disabled = needsSaved || !!state.busy || !state.index?.pack?.profile;
        document.getElementById('drive-check').disabled = needsSaved;
        document.getElementById('drive-profile').textContent = profile ? 'Profil actif : ' + profile : 'Aucun profil CurseForge sélectionné';
        const status = document.getElementById('drive-status');
        status.textContent = locked ? 'Chargement…' : dirty ? 'À enregistrer' : driveConfig ? 'Dossier configuré' : 'À configurer';
        status.dataset.tone = dirty ? 'warn' : driveConfig ? 'ok' : '';
        const feedback = document.getElementById('drive-feedback');
        feedback.textContent = driveFeedback?.text || '';
        feedback.dataset.tone = driveFeedback?.tone || '';
        const imported = (state.index?.mods || []).filter((mod) => mod.driveImported);
        document.getElementById('drive-import-title').textContent = 'Mods importés depuis Drive (' + imported.length + ')';
        document.getElementById('drive-imports').innerHTML = imported.length ? imported.map((mod) => \`
          <div class="drive-import-row">
            \${mod.iconUri ? \`<img class="mod-icon" src="\${esc(mod.iconUri)}" alt="" loading="lazy">\` :
              \`<span class="mod-icon fallback" aria-hidden="true">\${esc(Array.from(mod.name || '?')[0].toUpperCase())}</span>\`}
            <div>
              <strong>\${esc(mod.name)}</strong>
              <p>\${mod.configFiles?.length ? mod.configFiles.map((file) => esc(file.rel)).join(' · ') : 'Aucune configuration trouvée'}</p>
            </div>
            <div class="actions-bar">\${configButtons(mod)}</div>
          </div>\`).join('') : '<p>Aucun mod importé depuis Drive pour ce profil.</p>';
      }

      function sendDrive(action, args = {}) {
        if (drivePending) return;
        drivePending = true;
        driveFeedback = null;
        renderDrive();
        vscode.postMessage({ type: 'drive', action, ...args });
      }

      function showTab(tab) {
        if (!['mods', 'other', 'drive'].includes(tab)) return;
        activeTab = tab;
        renderAll();
        if (tab === 'drive' && !driveLoaded) sendDrive('load');
      }

      function renderAll() {
        renderHeader();
        renderNavigation();
        if (activeTab === 'drive') renderDrive();
        else {
          renderKpis();
          renderList();
          if (activeTab === 'mods') renderInspector();
        }
        renderConsole();
        updateTestSelection();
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
        updateTestSelection();
        const row = document.querySelector(\`.mod-row[data-mod-id="\${projectID}"]\`);
        if (row) row.scrollIntoView({ block: 'nearest' });
      }

      document.addEventListener('click', (e) => {
        if (e.target.id === 'more-btn' || e.target.closest('#more-btn')) {
          menuOpen = !menuOpen;
          document.getElementById('more-menu')?.classList.toggle('hidden', !menuOpen);
          document.getElementById('more-btn').setAttribute('aria-expanded', String(menuOpen));
          return;
        }
        if (menuOpen && !e.target.closest('.menu-wrap')) {
          menuOpen = false;
          document.getElementById('more-menu')?.classList.add('hidden');
          document.getElementById('more-btn')?.setAttribute('aria-expanded', 'false');
        }

        if (e.target.id === 'console-clear') {
          e.stopPropagation();
          vscode.postMessage({ type: 'clearLogs' });
          return;
        }

        const target = e.target.closest('button, .kpi, .mod-row, .pill.clickable, .asset-folder, .commit-row, #console-toggle');
        if (!target) return;

        if (target.dataset.drive) { sendDrive(target.dataset.drive); return; }
        if (target.dataset.tab) { showTab(target.dataset.tab); return; }
        if (target.id === 'console-toggle') {
          if (e.target.closest('button')) return;
          consoleOpen = !consoleOpen;
          renderConsole();
          return;
        }
        if (target.dataset.cmd) {
          menuOpen = false;
          document.getElementById('more-menu')?.classList.add('hidden');
          document.getElementById('more-btn')?.setAttribute('aria-expanded', 'false');
          if (['test', 'sync', 'syncNoGit', 'clean', 'pack', 'import', 'reapplyAll'].includes(target.dataset.cmd)) {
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
          document.getElementById('folder-filter').value = 'all';
          renderAll();
          selectAndRevealMod(Number(target.dataset.jumpMod));
          return;
        }
        if (target.dataset.filter) {
          activeFilter = target.dataset.filter;
          renderKpis();
          renderList();
          renderInspector();
          updateTestSelection();
          return;
        }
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

      document.getElementById('drive-url').addEventListener('input', () => { driveFeedback = null; renderDrive(); });
      document.getElementById('drive-form').addEventListener('submit', (e) => {
        e.preventDefault();
        sendDrive('save', { url: document.getElementById('drive-url').value.trim() });
      });

      document.getElementById('search').addEventListener('input', (e) => {
        searchQuery = e.target.value || '';
        renderList();
        updateTestSelection();
      });
      document.getElementById('folder-filter').addEventListener('change', (e) => {
        folderFilter = e.target.value || 'all';
        renderList();
        updateTestSelection();
      });
      document.getElementById('sort-mode').addEventListener('change', (e) => {
        sortMode = e.target.value || 'name';
        renderList();
      });

      document.addEventListener('keydown', (e) => {
        const activeTag = (document.activeElement && document.activeElement.tagName) || '';
        if (document.getElementById('file-picker').open) return;
        if (e.key === 'Escape' && menuOpen) {
          menuOpen = false;
          document.getElementById('more-menu')?.classList.add('hidden');
          const btn = document.getElementById('more-btn');
          btn?.setAttribute('aria-expanded', 'false');
          btn?.focus();
          return;
        }
        if (e.key === '/' && activeTab === 'mods' && activeTag !== 'INPUT' && activeTag !== 'TEXTAREA') {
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
          if (activeTab === 'drive') renderDrive();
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
        } else if (msg.type === 'openTab') {
          showTab(msg.tab);
        } else if (msg.type === 'filePicker') {
          showFilePicker(msg);
        } else if (msg.type === 'uploadProgress') {
          const element = document.getElementById('drive-progress');
          element.hidden = !msg.progress;
          if (msg.progress) {
            const progress = element.querySelector('progress');
            const percent = msg.progress.percent;
            if (Number.isFinite(percent)) progress.value = percent;
            else progress.removeAttribute('value');
            document.getElementById('drive-progress-label').textContent =
              (Number.isFinite(percent) ? percent + ' % · ' : '') + msg.progress.label;
          }
        } else if (msg.type === 'driveState') {
          drivePending = false;
          driveLoaded = true;
          if ('config' in msg) {
            driveConfig = msg.config;
            document.getElementById('drive-url').value = msg.config?.url || '';
          }
          if ('connected' in msg) driveConnected = msg.connected;
          driveFeedback = msg.feedback || null;
          if (activeTab === 'drive') renderDrive();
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

      showTab(activeTab);
      vscode.postMessage({ type: 'ready' });
    })();
  </script>
</body>
</html>`;
}

module.exports = { renderDashboardHtml, applyModSelection };
