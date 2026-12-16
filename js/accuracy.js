// "Chi ha azzeccato?": confronta cosa prevedeva ogni modello con il tempo che c'è stato davvero.
// Logica pura (nessun accesso alla pagina o alla rete), coperta dai test in tests/.
//
// Struttura salvata per ogni luogo:
// {
//   label: 'Barletta (…)',
//   preds:   { 'YYYY-MM-DD': { madeOn: 'YYYY-MM-DD', m: { modelId: [tmax, tmin, pioggia] } } },
//   results: { 'YYYY-MM-DD': { obs: [tmax, tmin, pioggia], m: { modelId: [tmax, tmin, pioggia] } } }
// }

import { forecastModels, addDays } from './weather.js';

export const OBSERVATION_DELAY_DAYS = 6; // i dati osservati verificati (ERA5) arrivano con circa 6 giorni di ritardo
export const RAIN_DAY_MM = 1; // da 1 mm in su la giornata conta come piovosa
const KEEP_RESULTS = 90; // giorni verificati da conservare
const KEEP_PREDS = 14; // previsioni non verificate più vecchie di così vengono scartate

// Massima, minima e pioggia totale previste da ogni modello per un giorno
export function modelDaySnapshot(hourly, date) {
  const snapshot = {};
  forecastModels.forEach(m => {
    const temps = hourly[`temperature_2m_${m.id}`] || [];
    const rains = hourly[`precipitation_${m.id}`] || [];
    const t = [];
    let rain = 0;
    hourly.time.forEach((time, i) => {
      if (time.slice(0, 10) !== date || temps[i] == null) return;
      t.push(temps[i]);
      rain += rains[i] || 0;
    });
    if (t.length >= 20) snapshot[m.id] = [round1(Math.max(...t)), round1(Math.min(...t)), round1(rain)];
  });
  return snapshot;
}

const round1 = v => Math.round(v * 10) / 10;

// Salva l'ultima previsione disponibile per ogni giorno futuro (più è vicina al giorno, più è giusta da giudicare)
export function recordPredictions(entry, hourly, today) {
  // Gli altri campi (etichetta, data dell'ultima verifica…) restano com'erano
  const next = { ...(entry || {}), preds: { ...(entry?.preds || {}) }, results: { ...(entry?.results || {}) } };
  const dates = [...new Set(hourly.time.map(t => t.slice(0, 10)))].filter(d => d > today);
  dates.forEach(d => {
    if (next.results[d]) return;
    const snapshot = modelDaySnapshot(hourly, d);
    if (Object.keys(snapshot).length) next.preds[d] = { madeOn: today, m: snapshot };
  });
  // Pulizia: via le previsioni troppo vecchie mai verificate e i risultati oltre il limite
  const oldest = addDays(today, -(OBSERVATION_DELAY_DAYS + KEEP_PREDS));
  Object.keys(next.preds).forEach(d => { if (d < oldest) delete next.preds[d]; });
  Object.keys(next.results).sort().slice(0, -KEEP_RESULTS).forEach(d => delete next.results[d]);
  return next;
}

// Giorni con una previsione salvata per cui i dati osservati dovrebbero essere già disponibili
export function datesToVerify(entry, today) {
  const lastAvailable = addDays(today, -OBSERVATION_DELAY_DAYS);
  return Object.keys(entry?.preds || {}).filter(d => d <= lastAvailable).sort();
}

// Sposta le previsioni verificate nei risultati. observed: { 'YYYY-MM-DD': [tmax, tmin, pioggia] }
export function applyObservations(entry, observed) {
  const next = { ...entry, preds: { ...entry.preds }, results: { ...entry.results } };
  Object.entries(observed).forEach(([d, obs]) => {
    const pred = next.preds[d];
    if (!pred || !obs || obs.some(v => v == null)) return;
    next.results[d] = { obs, m: pred.m };
    delete next.preds[d];
  });
  return next;
}

// Classifica dei modelli: errore medio su massima e minima, e quante volte hanno azzeccato se pioveva o no
export function computeAccuracy(entry) {
  const results = Object.values(entry?.results || {});
  const rows = forecastModels.map(model => {
    let tempError = 0, rainHits = 0, days = 0;
    results.forEach(({ obs, m }) => {
      const p = m[model.id];
      if (!p) return;
      days++;
      tempError += (Math.abs(p[0] - obs[0]) + Math.abs(p[1] - obs[1])) / 2;
      if ((p[2] >= RAIN_DAY_MM) === (obs[2] >= RAIN_DAY_MM)) rainHits++;
    });
    if (!days) return { model, days: 0 };
    const avgError = tempError / days;
    const rainRate = rainHits / days;
    // Punteggio: ogni giornata di pioggia sbagliata pesa come 3 °C di errore
    return { model, days, rainHits, tempError: avgError, rainRate, score: avgError + (1 - rainRate) * 3 };
  });
  // Chi ha pochi giorni rispetto agli altri non può vincere: è facile essere perfetti su due giornate
  const maxDays = Math.max(0, ...rows.map(r => r.days));
  rows.forEach(r => { r.fewData = r.days > 0 && r.days < maxDays * 0.7; });
  const ranked = rows.filter(r => r.days).sort((a, b) => (a.fewData - b.fewData) || (a.score - b.score));
  return {
    days: results.length,
    pending: Object.keys(entry?.preds || {}).length,
    ranked,
    missing: rows.filter(r => !r.days).map(r => r.model)
  };
}
