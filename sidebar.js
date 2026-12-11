const crypto = require('crypto');
const { filePickerCss, filePickerMarkup, setupFilePicker } = require('./file-picker');

function renderSidebarHtml(imgSrc) {
  const nonce = crypto.randomBytes(16).toString('hex');
  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${imgSrc}; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'">
<style>
  * { box-sizing: border-box; }
  html, body { height: 100%; }
  body { display: flex; flex-direction: column; overflow: hidden; margin: 0; padding: 0; color: var(--vscode-sideBar-foreground, var(--vscode-foreground)); font: var(--vscode-font-size, 13px) / 1.4 var(--vscode-font-family, sans-serif); }
  header { position: relative; z-index: 1; flex: none; background: var(--vscode-sideBar-background); padding: 12px 10px 8px; border-bottom: 1px solid var(--vscode-panel-border, #80808040); }
  .top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
  h1 { margin: 0; min-width: 0; flex: 1 1 86px; font-size: 15px; line-height: 1.2; overflow-wrap: anywhere; }
  h1 button { border: 0; padding: 3px 4px 3px 0; text-align: left; background: transparent; color: inherit; font: inherit; font-weight: 700; }
  button, input { font: inherit; }
  button { cursor: pointer; }
  :focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: -1px; }
  #dashboard { flex: 0 0 auto; padding: 5px 8px; border: 1px solid var(--vscode-button-border, transparent); border-radius: 6px; background: var(--vscode-button-background); color: var(--vscode-button-foreground); font-size: 11px; font-weight: 650; }
  #dashboard:hover { background: var(--vscode-button-hoverBackground); }
  #query { display: block; width: 100%; margin-top: 9px; padding: 5px 7px; color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, #80808040); border-radius: 5px; }
  #query::placeholder { color: var(--vscode-input-placeholderForeground); }
  .filter-row { display: flex; align-items: center; gap: 7px; margin-top: 6px; }
  #filter, #profiles { min-width: 0; color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, #80808040); border-radius: 5px; font: inherit; padding: 4px; }
  #profiles { position: absolute; z-index: 2; top: 100%; left: 10px; width: calc(100% - 20px); box-shadow: 0 4px 12px #0005; }
  #count { color: var(--vscode-descriptionForeground); white-space: nowrap; font-size: 11px; }
  .action { padding: 4px 6px; border-radius: 5px; border: 1px solid var(--vscode-input-border, #80808040); background: transparent; color: inherit; font-size: 11px; }
  .action:hover, h1 button:hover { background: var(--vscode-list-hoverBackground); }
  .quick-actions { display: flex; flex-wrap: wrap; gap: 4px; margin: 4px 3px 6px 35px; }
  ul { flex: 1; min-height: 0; overflow-y: auto; overflow-anchor: none; list-style: none; margin: 0; padding: 5px 4px; }
  .group { padding: 8px 8px 3px; color: var(--vscode-descriptionForeground); font-size: 11px; font-weight: 600; }
  .mod { width: 100%; min-width: 0; display: flex; align-items: center; gap: 8px; padding: 4px 7px; text-align: left; border: 1px solid transparent; border-radius: 5px; background: transparent; color: inherit; }
  .mod:hover { background: var(--vscode-list-hoverBackground); }
  .mod[aria-current="true"] { color: var(--vscode-list-activeSelectionForeground); background: var(--vscode-list-activeSelectionBackground); }
  .icon { display: grid; place-items: center; width: 21px; height: 21px; flex: 0 0 21px; object-fit: cover; border-radius: 5px; font-size: 10px; font-weight: 700; background: var(--vscode-badge-background); color: var(--vscode-badge-foreground); }
  .name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .inactive .name { color: var(--vscode-descriptionForeground); }
  .missing { color: var(--vscode-editorWarning-foreground, #d2a838); }
  .enabled { color: var(--vscode-testing-iconPassed, #73c991); }
  .disabled { color: var(--vscode-descriptionForeground); }
  .state { flex: 0 0 auto; font-size: 10px; white-space: nowrap; }
  .empty { color: var(--vscode-descriptionForeground); padding: 10px 8px; }
  ${filePickerCss}
</style>
</head>
<body>
  <header>
    <div class="top">
      <h1><button id="pack" type="button" aria-expanded="false" aria-controls="profiles">Modpack ▾</button></h1>
      <button id="dashboard" type="button" aria-label="Ouvrir le tableau de bord" title="Ouvrir le tableau de bord">Tableau de bord <span aria-hidden="true">↗</span></button>
    </div>
    <select id="profiles" aria-label="Choisir le modpack CurseForge" hidden></select>
    <input id="query" type="search" aria-label="Rechercher un mod" placeholder="Rechercher un mod…" autocomplete="off">
    <div class="filter-row">
      <select id="filter" aria-label="Filtrer les mods">
        <option value="all">Tous</option><option value="modified">Modifiés</option>
        <option value="patched">Patchs Java</option><option value="dev">Développement</option>
        <option value="disabled">Désactivés</option><option value="missing">Introuvables</option>
        <option value="client">Client seul</option><option value="server">Serveur seul</option>
        <option value="both">Communs</option><option value="manual">Côté manuel</option>
      </select>
      <span id="count" aria-live="polite"></span>
      <button id="add-local" class="action" type="button" title="Ajouter un fichier JAR local">+ Mod</button>
    </div>
  </header>
  <ul id="mods" aria-label="Liste des mods"></ul>
  ${filePickerMarkup}
  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    const showFilePicker = (${setupFilePicker.toString()})(document, vscode);
    const input = document.getElementById('query');
    const list = document.getElementById('mods');
    const title = document.getElementById('pack');
    const profiles = document.getElementById('profiles');
    const filter = document.getElementById('filter');
    let data = { mods: [] };
    let expanded = null;
    let profileOptions = '';
    input.value = vscode.getState()?.query || '';

    function render() {
      const scrollTop = list.scrollTop;
      const focused = list.contains(document.activeElement) ? document.activeElement.dataset : null;
      title.textContent = (data.pack || 'Modpack') + ' ▾';
      title.title = title.textContent;
      filter.value = data.filter || 'all';
      const nextOptions = JSON.stringify([data.activeProfile, data.profiles]);
      if (profileOptions !== nextOptions) {
        profileOptions = nextOptions;
        profiles.replaceChildren(...(data.profiles || []).map((profile) => {
          const option = document.createElement('option');
          option.value = profile.dir;
          option.textContent = profile.name;
          option.selected = profile.dir.toLowerCase() === data.activeProfile?.toLowerCase();
          return option;
        }));
      }
      const query = input.value.trim().toLowerCase();
      const results = data.mods.filter((mod) => !query || mod.search.includes(query));
      const total = data.total || 0;
      document.getElementById('count').textContent = results.length === total ? total + ' mods' : results.length + ' / ' + total;
      const content = document.createDocumentFragment();
      let group;
      for (const mod of results) {
        if (mod.group && mod.group !== group) {
          group = mod.group;
          const label = document.createElement('li');
          label.className = 'group';
          label.textContent = group;
          content.append(label);
        }
        const row = document.createElement('li');
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'mod' + (mod.enabled ? '' : ' inactive');
        button.dataset.id = mod.id;
        button.setAttribute('aria-expanded', String(expanded === mod.id));
        if (data.selections?.includes(mod.id)) button.setAttribute('aria-current', 'true');
        button.title = mod.missing ? mod.name + ' · ⚠ Introuvable : ' + mod.missing : mod.name + (mod.enabled ? ' · Activé' : ' · Désactivé');
        const icon = document.createElement(mod.icon ? 'img' : 'span');
        icon.className = 'icon';
        if (mod.icon) { icon.src = mod.icon; icon.alt = ''; icon.loading = 'lazy'; }
        else { icon.textContent = Array.from(mod.name || '?')[0].toUpperCase(); icon.setAttribute('aria-hidden', 'true'); }
        const name = document.createElement('span');
        name.className = 'name';
        name.textContent = mod.name;
        button.append(icon, name);
        const status = document.createElement('span');
        status.className = 'state ' + (mod.missing ? 'missing' : mod.enabled ? 'enabled' : 'disabled');
        status.textContent = mod.missing ? '⚠ Introuvable' : mod.enabled ? 'Activé' : 'Désactivé';
        button.append(status);
        row.append(button);
        if (expanded === mod.id) {
          const actions = document.createElement('div');
          actions.className = 'quick-actions';
          const options = [['inspect', 'Fiche']];
          if (mod.configCount) options.push(['config', 'Config']);
          if (mod.fileCount) options.push(['configFolder', 'Fichiers du mod']);
          for (const [action, label] of options) {
            const control = document.createElement('button');
            control.type = 'button';
            control.className = 'action';
            control.textContent = label;
            control.dataset.action = action;
            control.dataset.id = mod.id;
            actions.append(control);
          }
          row.append(actions);
        }
        content.append(row);
      }
      if (!results.length) {
        const empty = document.createElement('li');
        empty.className = 'empty';
        empty.textContent = data.pack ? 'Aucun mod à afficher.' : 'Lecture du modpack…';
        content.append(empty);
      }
      list.replaceChildren(content);
      list.scrollTop = scrollTop;
      if (focused?.id) {
        const buttons = [...list.querySelectorAll('button[data-id]')];
        const sameRow = buttons.filter((button) => button.dataset.id === focused.id);
        const replacement = sameRow.find((button) => button.dataset.action === focused.action) || sameRow[0];
        replacement?.focus({ preventScroll: true });
      }
    }

    input.addEventListener('input', () => { vscode.setState({ query: input.value }); render(); });
    function showProfiles(open) {
      profiles.hidden = !open;
      title.setAttribute('aria-expanded', String(open));
      if (open) profiles.focus({ preventScroll: true });
    }
    title.addEventListener('click', () => {
      showProfiles(profiles.hidden);
    });
    profiles.addEventListener('change', () => {
      vscode.postMessage({ type: 'profile', dir: profiles.value });
      showProfiles(false);
      title.focus({ preventScroll: true });
    });
    document.addEventListener('click', (event) => {
      if (!profiles.hidden && !profiles.contains(event.target) && !title.contains(event.target)) showProfiles(false);
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !profiles.hidden) {
        showProfiles(false);
        title.focus({ preventScroll: true });
      }
    });
    filter.addEventListener('change', () => vscode.postMessage({ type: 'filter', filter: filter.value }));
    document.getElementById('add-local').addEventListener('click', () => vscode.postMessage({ type: 'addLocal' }));
    document.getElementById('dashboard').addEventListener('click', () => vscode.postMessage({ type: 'dashboard' }));
    list.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-id]');
      if (!button) return;
      const id = Number(button.dataset.id);
      if (button.dataset.action) return vscode.postMessage({ type: button.dataset.action, id });
      expanded = expanded === id ? null : id;
      const toggle = event.ctrlKey || event.metaKey;
      if (toggle || event.shiftKey || !data.selections?.includes(id)) {
        const ids = data.mods.filter((mod) => mod.search.includes(input.value.trim().toLowerCase())).map((mod) => mod.id);
        vscode.postMessage({ type: 'select', id, ids, toggle, range: event.shiftKey });
      }
      render();
    });
    window.addEventListener('message', ({ data: message }) => {
      if (message?.type === 'filePicker') return showFilePicker(message);
      if (message?.type !== 'mods') return;
      data = message;
      render();
    });
    render();
    vscode.postMessage({ type: 'ready' });
  </script>
</body>
</html>`;
}

module.exports = { renderSidebarHtml };
