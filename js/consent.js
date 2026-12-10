// Consenso ai contenuti esterni (GDPR / linee guida del Garante sui cookie).
// Il sito non usa cookie propri: il consenso riguarda solo gli iframe dei siti meteo,
// che quando si caricano ricevono l'indirizzo IP e possono installare cookie anche di profilazione.

import { $ } from './dom.js';
import { loadJSON, saveJSON } from './storage.js';

const KEY = 'privacyConsent';
const VERSION = 1; // va aumentata se cambiano i siti esterni o l'uso dei dati: si richiede il consenso

const listeners = [];

function read() {
  const saved = loadJSON(KEY, null);
  return saved && saved.v === VERSION && typeof saved.external === 'boolean' ? saved : null;
}

// true solo dopo un "Accetta" esplicito
export function hasExternalConsent() {
  return read()?.external === true;
}

export function onConsentChange(fn) {
  listeners.push(fn);
}

function decide(external) {
  saveJSON(KEY, { v: VERSION, external, at: new Date().toISOString() });
  hideConsentBanner();
  listeners.forEach(fn => fn(external));
}

export function showConsentBanner() {
  const banner = $('consentBanner');
  banner.hidden = false;
  $('consentAccept').focus();
}

function hideConsentBanner() {
  $('consentBanner').hidden = true;
}

export function initConsent() {
  $('consentAccept').addEventListener('click', () => decide(true));
  $('consentReject').addEventListener('click', () => decide(false));
  $('consentClose').addEventListener('click', () => decide(false)); // la X equivale a rifiutare

  // Il banner compare solo se non c'è ancora una scelta: un rifiuto non viene richiesto di nuovo
  if (!read()) showConsentBanner();
}
