// PIN prompt (parental lock).
// Talks to the main process only through window.api (see src/preload/index.js).

let T = {};
api.i18n().then((p) => {
  T = p.strings;
  translatePage(p, 'pinTitle');
});
api.onPinInfo((info) => { $('reason').textContent = info.reason + ' · ' + info.profile; $('pin').focus(); });

$('pin').addEventListener('input', () => { $('pin').value = $('pin').value.replace(/\D/g, ''); $('error').textContent = ''; });
$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const r = await api.pinSubmit($('pin').value);
  if (r.ok) return;
  $('pin').value = '';
  $('pin').focus();
  $('error').textContent = r.wait ? (T.pinWait || '{s}').replace('{s}', r.wait) : T.pinWrong;
});
$('cancel').addEventListener('click', () => api.pinCancel());
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') api.pinCancel(); });
