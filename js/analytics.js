// Conteggio delle visite con GoatCounter: niente cookie e niente script esterni, solo una richiesta.
// Parte solo dopo il consenso alle statistiche e non contiene la città né le preferenze.

const ENDPOINT = 'https://triplom.goatcounter.com/count';
const SITE_HOST = 'antoniod20.github.io'; // in locale e nelle copie del sito non si conta nulla

let counted = false;

// Dall'indirizzo passa solo il nome della campagna (?utm_campaign=tiktok), dal sito di provenienza solo il dominio
export function buildCountUrl({ search = '', referrer = '', width = 0, host = SITE_HOST, rnd = '' }) {
  const params = new URLSearchParams({ p: '/', t: 'Tripolemme' });

  const campaign = new URLSearchParams(search).get('utm_campaign');
  if (campaign && /^[\w-]{1,40}$/.test(campaign)) params.set('q', `utm_campaign=${campaign}`);

  try {
    const from = new URL(referrer);
    if (from.protocol.startsWith('http') && from.host !== host) params.set('r', from.origin);
  } catch (e) { /* nessuna provenienza */ }

  if (width > 0) params.set('s', String(width));
  if (rnd) params.set('rnd', rnd);
  return `${ENDPOINT}?${params}`;
}

// Una sola richiesta per apertura della pagina
export function countVisit() {
  if (counted || location.hostname !== SITE_HOST || navigator.webdriver) return;
  counted = true;
  const url = buildCountUrl({
    search: location.search,
    referrer: document.referrer,
    width: screen.width,
    rnd: Math.random().toString(36).slice(2, 7)
  });
  fetch(url, { mode: 'no-cors', credentials: 'omit', referrerPolicy: 'no-referrer', keepalive: true })
    .catch(() => { }); // bloccata o offline: il sito funziona lo stesso
}
