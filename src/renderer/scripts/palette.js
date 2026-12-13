// Command palette (Ctrl+P): jump to any site, favorite, playlist, saved film, history entry,
// profile or command by typing a few letters.
// Talks to the main process only through window.api (see src/preload/index.js).

let T = {}, items = [], shown = [], sel = 0;

const KIND_ICON = { action: 'bolt', site: 'globe', fav: 'starFilled', playlist: 'play', saved: 'bookmark', history: 'history', profile: 'user', search: 'search' };
// Commands name their icon with a character (features/palette.js in the main process)
const CHAR_ICON = { '📚': 'library', '🔍': 'search', '☆': 'star', '★': 'starFilled', '🔖': 'bookmark', '⧉': 'pip', '▣': 'mini', '✕': 'close', '⟳': 'reload', '🧹': 'clean', '⚙': 'settings', 'ℹ': 'info', '📊': 'stats', '🌙': 'moon' };

function render() {
  const q = $('q').value;
  shown = fuzzyFilter(q, items, 60);
  // Typing always offers "search all sites for …" as the first choice
  if (q.trim()) shown.unshift({ item: { id: 'search', kind: 'search', label: (T.paletteSearch || '{q}').replace('{q}', q.trim()) }, hits: [] });
  sel = Math.min(sel, Math.max(0, shown.length - 1));
  const list = $('list');
  list.innerHTML = '';
  shown.forEach(({ item, hits }, i) => {
    const li = document.createElement('li');
    li.className = 'palette-item' + (i === sel ? ' sel' : '');
    li.setAttribute('role', 'option');
    const ic = document.createElement('span'); ic.className = 'palette-icon'; ic.append(icon(CHAR_ICON[item.icon] || KIND_ICON[item.kind] || 'dot'));
    const label = document.createElement('span'); label.className = 'palette-label';
    // Highlight matched characters
    const set = new Set(hits);
    [...item.label].forEach((ch, k) => {
      if (set.has(k)) { const b = document.createElement('b'); b.textContent = ch; label.appendChild(b); }
      else label.appendChild(document.createTextNode(ch));
    });
    li.append(ic, label);
    if (item.sub) { const s = document.createElement('span'); s.className = 'palette-sub'; s.textContent = item.sub; li.appendChild(s); }
    if (item.hint) { const k = document.createElement('kbd'); k.textContent = item.hint; li.appendChild(k); }
    li.addEventListener('mousemove', () => { if (sel !== i) { sel = i; mark(); } });
    li.addEventListener('click', () => run(i));
    list.appendChild(li);
  });
}
const mark = () => [...$('list').children].forEach((li, i) => li.classList.toggle('sel', i === sel));

function run(i) {
  const entry = shown[i];
  if (entry) api.paletteRun(entry.item.id, $('q').value.trim());
}

$('q').addEventListener('input', () => { sel = 0; render(); });
$('q').addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(shown.length - 1, sel + 1); mark(); scroll(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); mark(); scroll(); }
  else if (e.key === 'Enter') { e.preventDefault(); run(sel); }
  else if (e.key === 'Escape') { e.preventDefault(); api.paletteClose(); }
});
const scroll = () => { const li = $('list').children[sel]; if (li) li.scrollIntoView({ block: 'nearest' }); };

// Fresh items every time the palette opens
api.onPaletteOpen(() => api.paletteItems().then((list) => {
  items = list; sel = 0; $('q').value = ''; render(); $('q').focus();
}));
const applyI18n = (p) => { T = p.strings; setDocumentLanguage(p); $('q').placeholder = T.paletteHint; };
api.onI18n((p) => { applyI18n(p); render(); });
api.i18n().then(applyI18n);
