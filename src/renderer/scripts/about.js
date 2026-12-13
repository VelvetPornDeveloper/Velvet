// About window.
// Talks to the main process only through window.api (see src/preload/index.js).

let strings = {};
function applyI18n(p) {
  strings = p.strings;
  translatePage(p, 'about');
}
Promise.all([api.aboutInfo(), api.i18n()]).then(([info, p]) => {
  $('name').textContent = info.name;
  $('version').textContent = info.version;
  $('sites').textContent = info.sites;
  $('electron').textContent = info.electron;
  $('chrome').textContent = info.chrome;
  $('node').textContent = info.node;
  applyI18n(p);
});
api.onI18n(applyI18n);

// New version check
$('checkUpdate').addEventListener('click', async () => {
  const btn = $('checkUpdate');
  btn.disabled = true;
  $('openUpdate').hidden = true;
  $('updateNotes').hidden = true;
  $('updateStatus').textContent = strings.updateChecking;
  const r = await api.checkUpdates();
  btn.disabled = false;
  if (r.status === 'available') {
    $('updateStatus').textContent = fill(strings.updateFound, { version: r.latest });
    $('openUpdate').hidden = false;
    $('updateNotes').textContent = r.notes || '';
    $('updateNotes').hidden = !r.notes;
  } else {
    $('updateStatus').textContent = r.status === 'latest' ? strings.updateLatest : strings.updateFailed;
  }
});
$('openUpdate').addEventListener('click', () => api.openUpdate());
wireDialogClose();

// Buy me a coffee: copy a wallet address
document.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', () => {
  const text = $(b.dataset.copy).textContent.trim();
  api.copyWallet(text).then((ok) => {
    if (!ok) return;
    setIconText(b, 'check', strings.copied || '');
    setTimeout(() => { b.textContent = strings.copy || ''; }, 1500);
  }).catch(() => {});
}));
