// Consenso (GDPR / linee guida del Garante sui cookie). Il sito non usa cookie propri: si chiede per
// - external: gli iframe dei siti meteo, che ricevono l'IP e possono installare cookie anche di profilazione
// - stats: il conteggio delle visite con GoatCounter (vedi analytics.js)

import { $ } from './dom.js';
import { loadJSON, saveJSON } from './storage.js';

const KEY = 'privacyConsent';
const VERSION = 2; // va aumentata se cambiano i siti esterni o l'uso dei dati: si richiede il consenso

const listeners = [];

// Interpreta la scelta salvata. Quella della versione 1 riguardava solo i siti esterni:
// resta valida per quelli, ma il banner torna una volta per chiedere delle statistiche.
export function parseConsent(saved) {
  if (!saved || typeof saved.external !== 'boolean') return { external: false, stats: false, complete: false };
  if (saved.v === 1) return { external: saved.external, stats: false, complete: false };
  if (saved.v !== VERSION) return { external: false, stats: false, complete: false };
  return { external: saved.external, stats: saved.stats === true, complete: true };
}

const read = () => parseConsent(loadJSON(KEY, null));

// true solo dopo un consenso esplicito
export const hasExternalConsent = () => read().external;
export const hasStatsConsent = () => read().stats;

// fn riceve la scelta nuova e quella precedente
export function onConsentChange(fn) {
  listeners.push(fn);
}

function decide(external, stats) {
  const before = read();
  saveJSON(KEY, { v: VERSION, external, stats, at: new Date().toISOString() });
  $('consentBanner').hidden = true;
  listeners.forEach(fn => fn({ external, stats }, before));
}

function showOptions(visible) {
  $('consentOptions').hidden = !visible;
  $('consentCustomize').setAttribute('aria-expanded', String(visible));
}

export function showConsentBanner() {
  const { external, stats } = read();
  $('consentExternal').checked = external;
  $('consentStats').checked = stats;
  showOptions(false);
  $('consentBanner').hidden = false;
  $('consentAccept').focus();
}

export function initConsent() {
  $('consentAccept').addEventListener('click', () => decide(true, true));
  $('consentReject').addEventListener('click', () => decide(false, false));
  $('consentSave').addEventListener('click', () => decide($('consentExternal').checked, $('consentStats').checked));
  $('consentCustomize').addEventListener('click', () => showOptions($('consentOptions').hidden));
  // La X non concede nulla di nuovo: senza scelte precedenti equivale a rifiutare
  $('consentClose').addEventListener('click', () => {
    const { external, stats } = read();
    decide(external, stats);
  });

  // Il banner compare solo se manca una scelta: un rifiuto non viene richiesto di nuovo
  if (!read().complete) showConsentBanner();
}
