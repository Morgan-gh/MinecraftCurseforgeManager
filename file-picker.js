const filePickerCss = [
  '.file-picker { position: fixed; top: min(9vh, 60px); bottom: auto; width: min(520px, calc(100% - 16px)); max-height: 82vh; padding: 8px; border: 1px solid var(--vscode-widget-border, #80808060); border-radius: 7px; background: var(--vscode-quickInput-background, #252526); color: var(--vscode-quickInput-foreground, #eee); font: inherit; }',
  '.file-picker::backdrop { background: #0004; }',
  '.fp-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; }',
  '.fp-head strong { overflow-wrap: anywhere; }',
  '.file-picker input { width: 100%; padding: 6px; font: inherit; border: 1px solid var(--vscode-input-border, transparent); background: var(--vscode-input-background); color: var(--vscode-input-foreground); }',
  '.fp-list { display: grid; max-height: min(56vh, 420px); overflow: auto; margin-top: 6px; }',
  '.file-picker button { background: transparent; color: inherit; border: 0; border-radius: 3px; cursor: pointer; font: inherit; padding: 5px 7px; }',
  '.fp-list button { display: flex; align-items: center; gap: 6px; text-align: left; min-width: 0; width: 100%; }',
  '.file-picker button:hover, .file-picker button:focus-visible { background: var(--vscode-quickInputList-focusBackground, var(--vscode-list-hoverBackground)); }',
  '.fp-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
  '.fp-status { font-weight: 650; }',
  '.fp-M { color: var(--vscode-gitDecoration-modifiedResourceForeground, #e2c08d); }',
  '.fp-U { color: var(--vscode-gitDecoration-untrackedResourceForeground, #73c991); }',
  '.fp-A { color: var(--vscode-gitDecoration-addedResourceForeground, #73c991); }',
  '.fp-D { color: var(--vscode-gitDecoration-deletedResourceForeground, #c74e39); }',
  '.fp-C { color: var(--vscode-gitDecoration-conflictingResourceForeground, #e4676b); }',
].join('\n');

const filePickerMarkup = '<dialog id="file-picker" class="file-picker" aria-labelledby="fp-title">' +
  '<div class="fp-head"><strong id="fp-title">Fichiers du mod</strong>' +
  '<button type="button" id="fp-close" aria-label="Fermer">×</button></div>' +
  '<input id="fp-query" type="search" aria-label="Filtrer les fichiers" placeholder="Rechercher un fichier…" autocomplete="off">' +
  '<div class="fp-list" id="fp-list"></div></dialog>';

function setupFilePicker(document, vscode) {
  const dialog = document.getElementById('file-picker');
  const search = document.getElementById('fp-query');
  const list = document.getElementById('fp-list');
  let state;
  const labels = { M: 'Modifié', U: 'Non suivi', A: 'Ajouté', D: 'Supprimé côté dépôt', C: 'Conflit' };
  function render() {
    const query = search.value.trim().toLowerCase();
    const items = state.files.filter((file) => file.rel.toLowerCase().includes(query));
    const rows = items.map((file) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.key = file.key;
      const label = document.createElement('span');
      label.className = 'fp-name';
      label.textContent = file.rel;
      button.title = file.rel;
      button.append(label);
      if (labels[file.status]) {
        label.classList.add('fp-' + file.status);
        const status = document.createElement('span');
        status.className = 'fp-status fp-' + file.status;
        status.textContent = file.status;
        status.title = labels[file.status];
        status.setAttribute('aria-label', labels[file.status]);
        button.append(status);
      }
      return button;
    });
    if (rows.length) list.replaceChildren(...rows);
    else list.textContent = 'Aucun fichier trouvé.';
  }
  search.addEventListener('input', render);
  document.getElementById('fp-close').addEventListener('click', () => dialog.close());
  list.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-key]');
    if (!button) return;
    vscode.postMessage({ type: 'openConfigFile', token: state.token, key: Number(button.dataset.key) });
    dialog.close();
  });
  dialog.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && !(event.key === 'Enter' && document.activeElement === search)) return;
    const buttons = [...list.querySelectorAll('button')];
    if (!buttons.length) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Enter') { buttons[0].click(); return; }
    const index = buttons.indexOf(document.activeElement);
    if (event.key === 'ArrowUp' && index <= 0) search.focus();
    else buttons[Math.min(buttons.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1))].focus();
  });
  return (message) => {
    state = message;
    document.getElementById('fp-title').textContent = 'Fichiers · ' + state.name;
    search.value = '';
    render();
    if (!dialog.open) dialog.showModal();
    search.focus();
  };
}

module.exports = { filePickerCss, filePickerMarkup, setupFilePicker };
