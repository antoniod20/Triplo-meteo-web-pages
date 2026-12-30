// Test della logica pura del sito. Si lanciano con:  node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { buildCountUrl } from '../js/analytics.js';
import { parseConsent } from '../js/consent.js';
import { normalizeText, prettyCity, joinList } from '../js/text.js';
import { availableProviders, formatCity, providerUrl, sanitizeProviders } from '../js/providers.js';
import {
  forecastModels, daySlots, codeCategory, windLevel, addDays,
  summarizeModelSlot, combineSlot, combineDay, daySummary, dayOverview
} from '../js/weather.js';

// --- Testi ---

test('normalizeText toglie accenti e apostrofi', () => {
  assert.equal(normalizeText("L'Aquila"), 'laquila');
  assert.equal(normalizeText('Forlì'), 'forli');
  assert.equal(normalizeText('  San Severo '), 'san severo');
});

test('prettyCity mette le iniziali maiuscole', () => {
  assert.equal(prettyCity("reggio nell'emilia"), "Reggio Nell'Emilia");
  assert.equal(prettyCity('la spezia'), 'La Spezia');
});

test('joinList unisce in italiano', () => {
  assert.equal(joinList(['mattina']), 'mattina');
  assert.equal(joinList(['mattina', 'sera']), 'mattina e sera');
  assert.equal(joinList(['mattina', 'pomeriggio', 'notte']), 'mattina, pomeriggio e notte');
});

// --- Formato delle città per ogni sito (verificato sui siti reali) ---

test('formatCity: ogni fonte riceve il formato che si aspetta', () => {
  const p = availableProviders;
  assert.equal(formatCity('la spezia', p['3bmeteo'].slug), 'la+spezia');
  assert.equal(formatCity("l'aquila", p['3bmeteo'].slug), 'laquila');
  assert.equal(formatCity('forlì', p.ilmeteo.slug), 'forli');
  assert.equal(formatCity("l'aquila", p.meteoam.slug), 'l-aquila');
  assert.equal(formatCity("l'aquila", p.meteogiuliacci.slug), 'laquila');
  assert.equal(formatCity('san severo', p.meteoeradar.slug), 'san-severo');
  assert.equal(formatCity('la spezia', p.google.slug), 'la%20spezia');
});

test('formatCity non lascia passare caratteri pericolosi negli URL', () => {
  const slug = availableProviders['3bmeteo'].slug;
  assert.equal(formatCity('../../admin?x=<script>', slug), 'admin+x+script');
  assert.equal(providerUrl(availableProviders.google, 'a&b=c'), 'https://www.google.com/search?q=meteo+a%26b%3Dc&sca_esv=07cdbffa48f41bdb&igu=1');
});

test('sanitizeProviders sostituisce valori mancanti o non validi', () => {
  assert.deepEqual(sanitizeProviders(null), ['3bmeteo', 'google', 'ilmeteo']);
  assert.deepEqual(sanitizeProviders(['meteoam', 'xxx']), ['meteoam', 'google', 'ilmeteo']);
});

// --- Codici meteo, vento e date ---

test('codeCategory interpreta i codici WMO', () => {
  assert.equal(codeCategory(0), 'sereno');
  assert.equal(codeCategory(2), 'nuvoloso');
  assert.equal(codeCategory(3), 'coperto');
  assert.equal(codeCategory(45), 'nebbia');
  assert.equal(codeCategory(61), 'pioggia');
  assert.equal(codeCategory(81), 'pioggia');
  assert.equal(codeCategory(73), 'neve');
  assert.equal(codeCategory(95), 'temporale');
});

test('windLevel usa le soglie dei bollettini italiani', () => {
  assert.equal(windLevel(19.9).key, 'debole');
  assert.equal(windLevel(20).key, 'moderato');
  assert.equal(windLevel(39.9).key, 'moderato');
  assert.equal(windLevel(40).key, 'forte');
  assert.equal(windLevel(62).key, 'burrasca');
});

test('addDays attraversa mesi, anni e ora legale', () => {
  assert.equal(addDays('2026-10-31', 1), '2026-11-01');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-10-25', 1), '2026-10-26'); // cambio dell'ora
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
});

// --- Combinazione dei modelli ---

// Crea dati orari finti nel formato di Open-Meteo: per ogni modello una funzione (data, ora) -> valori
function fakeHourly(days, perModel) {
  const hourly = { time: [] };
  days.forEach(d => { for (let h = 0; h < 24; h++) hourly.time.push(`${d}T${String(h).padStart(2, '0')}:00`); });
  forecastModels.forEach((m, mi) => {
    const fields = ['temperature_2m', 'precipitation', 'precipitation_probability', 'weather_code', 'wind_speed_10m', 'wind_gusts_10m'];
    fields.forEach(f => { hourly[`${f}_${m.id}`] = []; });
    hourly.time.forEach(t => {
      const v = perModel(mi, t.slice(0, 10), parseInt(t.slice(11, 13), 10));
      hourly[`temperature_2m_${m.id}`].push(v.temp ?? 15);
      hourly[`precipitation_${m.id}`].push(v.rain ?? 0);
      hourly[`precipitation_probability_${m.id}`].push(v.prob ?? 0);
      hourly[`weather_code_${m.id}`].push(v.code ?? 1);
      hourly[`wind_speed_10m_${m.id}`].push(v.wind ?? 10);
      hourly[`wind_gusts_10m_${m.id}`].push(v.gust ?? 20);
    });
  });
  return hourly;
}

const D1 = '2026-11-20';
const D2 = '2026-11-21';
const slot = name => daySlots.find(s => s.name === name);

test('combineSlot: tutti asciutti -> verdetto asciutto', () => {
  const hourly = fakeHourly([D1], () => ({}));
  const results = forecastModels.map(m => summarizeModelSlot(hourly, m, slot('Pomeriggio'), D1));
  const c = combineSlot(results);
  assert.equal(c.n, 5);
  assert.equal(c.verdict, 'dry');
  assert.match(c.text, /Tutti e 5 i modelli concordano/);
});

test('combineSlot: 3 modelli su 5 con pioggia -> pioggia probabile', () => {
  const hourly = fakeHourly([D1], mi => (mi < 3 ? { rain: 0.5, code: 61 } : {}));
  const results = forecastModels.map(m => summarizeModelSlot(hourly, m, slot('Pomeriggio'), D1));
  const c = combineSlot(results);
  assert.equal(c.r, 3);
  assert.equal(c.verdict, 'likely');
  assert.match(c.text, /3 modelli su 5 prevedono pioggia moderata/);
});

test('combineSlot: modelli divisi -> incerto; un solo modello -> probabilmente asciutto', () => {
  const split = fakeHourly([D1], mi => (mi < 2 ? { rain: 0.5, code: 61 } : {}));
  const resultsSplit = forecastModels.slice(0, 4).map(m => summarizeModelSlot(split, m, slot('Mattina'), D1));
  assert.equal(combineSlot(resultsSplit).verdict, 'uncertain'); // 2 su 4

  const one = fakeHourly([D1], mi => (mi === 0 ? { rain: 0.5, code: 61 } : {}));
  const resultsOne = forecastModels.map(m => summarizeModelSlot(one, m, slot('Mattina'), D1));
  assert.equal(combineSlot(resultsOne).verdict, 'mostlydry');
});

test('summarizeModelSlot: pioggia sotto la soglia conta come asciutto', () => {
  const hourly = fakeHourly([D1], () => ({ rain: 0.01, code: 51 }));
  const r = summarizeModelSlot(hourly, forecastModels[0], slot('Mattina'), D1);
  assert.equal(r.wet, false);
  assert.equal(r.hours.length, 6);
});

test('la notte usa le ore 0-6 del giorno dopo', () => {
  const hourly = fakeHourly([D1, D2], (mi, d, h) => (d === D2 && h < 6 ? { rain: 1, code: 63 } : {}));
  const day = combineDay(hourly, D1);
  const notte = day.find(c => c.slot.name === 'Notte');
  const mattina = day.find(c => c.slot.name === 'Mattina');
  assert.equal(notte.verdict, 'wet');
  assert.equal(mattina.verdict, 'dry');
  assert.match(daySummary(day, 'Domani', 'a Barletta'), /pioggia probabile di notte/);
});

test("la notte dell'ultimo giorno senza dati -> nessun dato, senza errori", () => {
  const hourly = fakeHourly([D1], () => ({}));
  const notte = combineDay(hourly, D1).find(c => c.slot.name === 'Notte');
  assert.equal(notte.verdict, 'nodata');
});

test('daySummary segnala il vento forte e le temperature uguali', () => {
  const hourly = fakeHourly([D1, D2], (mi, d, h) => (h >= 12 && h < 18 ? { wind: 45, gust: 70 } : {}));
  const text = daySummary(combineDay(hourly, D1), 'Domani', 'a Barletta');
  assert.match(text, /Attenzione: vento forte di pomeriggio/);
  assert.match(text, /Temperature intorno ai 15°/);
});

test('dayOverview: verdetto peggiore del giorno, minima e massima', () => {
  const hourly = fakeHourly([D1, D2], (mi, d, h) => ({
    temp: 10 + h / 2,
    ...(d === D1 && h >= 18 ? { rain: 2, code: 63 } : {})
  }));
  const o = dayOverview(hourly, D1);
  assert.equal(o.verdict, 'wet');
  assert.equal(o.category, 'pioggia');
  assert.equal(o.temps.min, 10);
  assert.equal(o.temps.max, 21.5);
});

test('dayOverview include la notte, come il dettaglio del giorno', () => {
  const hourly = fakeHourly([D1, D2], (mi, d, h) => (d === D2 && h < 6 ? { wind: 50, gust: 80 } : {}));
  const o = dayOverview(hourly, D1);
  assert.equal(o.wind.level.key, 'forte');
});

// --- Grafico, alba e tramonto ---

import { hourlySeries, sunTimes } from '../js/weather.js';
import {
  modelDaySnapshot, recordPredictions, datesToVerify, applyObservations, computeAccuracy
} from '../js/accuracy.js';

test('hourlySeries: media, fascia tra i modelli e pioggia media per ora', () => {
  const hourly = fakeHourly([D1], (mi, d, h) => ({ temp: 10 + mi, rain: h === 15 ? mi : 0 }));
  const s = hourlySeries(hourly, D1);
  assert.equal(s.length, 24);
  assert.equal(s[15].hour, 15);
  assert.equal(s[15].min, 10);
  assert.equal(s[15].max, 14);
  assert.equal(s[15].temp, 12);
  assert.equal(s[15].rain, 2); // (0+1+2+3+4)/5
});

test('sunTimes prende il primo modello con il dato', () => {
  const daily = { time: [D1], [`sunrise_${forecastModels[0].id}`]: [null], [`sunrise_${forecastModels[1].id}`]: [`${D1}T07:13`], [`sunset_${forecastModels[0].id}`]: [`${D1}T16:26`] };
  assert.deepEqual(sunTimes(daily, D1), { sunrise: '07:13', sunset: '16:26' });
  assert.equal(sunTimes(daily, D2), null);
});

// --- Chi ha azzeccato? ---

test('modelDaySnapshot: massima, minima e pioggia del giorno per ogni modello', () => {
  const hourly = fakeHourly([D1], (mi, d, h) => ({ temp: 5 + h, rain: h < 3 ? 0.5 : 0 }));
  const snap = modelDaySnapshot(hourly, D1);
  assert.deepEqual(snap[forecastModels[0].id], [28, 5, 1.5]);
  assert.equal(Object.keys(snap).length, 5);
});

test('recordPredictions salva solo i giorni futuri e aggiorna con la previsione più recente', () => {
  const today = '2026-11-19';
  const hourly1 = fakeHourly(['2026-11-19', '2026-11-20'], () => ({ temp: 10 }));
  let entry = recordPredictions({ label: 'X' }, hourly1, today);
  assert.deepEqual(Object.keys(entry.preds), ['2026-11-20']);
  assert.equal(entry.preds['2026-11-20'].m[forecastModels[0].id][0], 10);

  const hourly2 = fakeHourly(['2026-11-20'], () => ({ temp: 12 }));
  entry = recordPredictions(entry, hourly2, '2026-11-19');
  assert.equal(entry.preds['2026-11-20'].m[forecastModels[0].id][0], 12);
  assert.equal(entry.label, 'X');
});

test('datesToVerify aspetta il ritardo dei dati osservati', () => {
  const entry = { preds: { '2026-11-10': {}, '2026-11-14': {}, '2026-11-20': {} }, results: {} };
  assert.deepEqual(datesToVerify(entry, '2026-11-19'), ['2026-11-10']);
  assert.deepEqual(datesToVerify(entry, '2026-11-20'), ['2026-11-10', '2026-11-14']);
});

test('computeAccuracy premia il modello più vicino al tempo osservato', () => {
  const [a, b] = forecastModels;
  let entry = {
    preds: {
      '2026-11-10': { madeOn: '2026-11-09', m: { [a.id]: [15, 8, 0], [b.id]: [19, 4, 6] } },
      '2026-11-11': { madeOn: '2026-11-10', m: { [a.id]: [14, 9, 3], [b.id]: [14, 9, 0] } }
    },
    results: {}
  };
  entry = applyObservations(entry, { '2026-11-10': [15, 8, 0], '2026-11-11': [14, 9, 2.5] });
  const acc = computeAccuracy(entry);
  assert.equal(acc.days, 2);
  assert.equal(acc.pending, 0);
  assert.equal(acc.ranked[0].model.id, a.id);
  assert.equal(acc.ranked[0].tempError, 0);
  assert.equal(acc.ranked[0].rainRate, 1);
  assert.equal(acc.ranked[1].tempError, 2); // giorno 1: (4+4)/2, giorno 2: 0 -> media 2
  assert.equal(acc.ranked[1].rainRate, 0); // ha sbagliato la pioggia entrambi i giorni
  assert.equal(acc.missing.length, 3); // gli altri modelli non avevano previsioni
});

test('applyObservations ignora dati osservati incompleti', () => {
  const entry = { preds: { '2026-11-10': { m: {} } }, results: {} };
  const next = applyObservations(entry, { '2026-11-10': [15, null, 0] });
  assert.ok(next.preds['2026-11-10']);
  assert.equal(Object.keys(next.results).length, 0);
});

test('daySummary usa minima e massima orarie quando le riceve', () => {
  const hourly = fakeHourly([D1, D2], () => ({}));
  assert.match(daySummary(combineDay(hourly, D1), 'Oggi', 'a Bari', { min: 7.6, max: 15.4 }), /Temperature tra 8° e 15°/);
});

test('computeAccuracy: chi ha pochi giorni di dati non può vincere', () => {
  const [a, b] = forecastModels;
  const results = {};
  ['2026-11-01', '2026-11-02', '2026-11-03'].forEach((d, i) => {
    results[d] = { obs: [15, 8, 0], m: { [a.id]: [16, 9, 0], ...(i < 2 ? { [b.id]: [15, 8, 0] } : {}) } };
  });
  const acc = computeAccuracy({ preds: {}, results });
  assert.equal(acc.ranked[0].model.id, a.id); // 3 giorni, errore 1°
  assert.equal(acc.ranked[1].model.id, b.id); // perfetto ma solo 2 giorni su 3
  assert.equal(acc.ranked[1].fewData, true);
  assert.equal(acc.ranked[0].rainHits, 3);
});

test('daySummary mette il luogo così come arriva', () => {
  const hourly = fakeHourly([D1, D2], () => ({}));
  assert.match(daySummary(combineDay(hourly, D1), 'Oggi', 'dove ti trovi'), /^Oggi dove ti trovi: giornata asciutta/);
  assert.match(daySummary(combineDay(hourly, D1), 'Domani', 'a Bari'), /^Domani a Bari:/);
});

test('recordPredictions conserva la data dell\'ultima verifica', () => {
  const hourly = fakeHourly(['2026-11-20'], () => ({}));
  const entry = recordPredictions({ label: 'X', lastVerify: '2026-11-19', preds: {}, results: {} }, hourly, '2026-11-19');
  assert.equal(entry.lastVerify, '2026-11-19');
});

test('parseConsent: la scelta vecchia vale per i siti esterni ma non per le statistiche', () => {
  assert.deepEqual(parseConsent(null), { external: false, stats: false, complete: false });
  assert.deepEqual(parseConsent({ v: 1, external: true }), { external: true, stats: false, complete: false });
  assert.deepEqual(parseConsent({ v: 2, external: false, stats: true }), { external: false, stats: true, complete: true });
  assert.equal(parseConsent({ v: 2, external: true }).stats, false);
});

test('buildCountUrl non invia città, percorso di provenienza o campagne non valide', () => {
  const q = opts => new URL(buildCountUrl(opts)).searchParams;
  const a = q({ search: '?citta=roma&utm_campaign=tiktok', referrer: 'https://www.tiktok.com/@utente?x=1', width: 390 });
  assert.equal(a.get('p'), '/');
  assert.equal(a.get('q'), 'utm_campaign=tiktok');
  assert.equal(a.get('r'), 'https://www.tiktok.com');
  assert.equal(a.get('s'), '390');
  assert.ok(!a.toString().includes('roma') && !a.toString().includes('utente'));
  const b = q({ search: '?utm_campaign=%3Cscript%3E', referrer: 'https://antoniod20.github.io/x' });
  assert.equal(b.get('q'), null);
  assert.equal(b.get('r'), null);
});
