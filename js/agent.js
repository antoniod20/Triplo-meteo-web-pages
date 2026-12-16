// Agente: previsione combinata dei modelli, per giorno (con swipe) o per tutta la settimana.
// I siti negli iframe non si possono leggere dal browser, quindi l'agente confronta
// i modelli meteo da cui partono anche loro, tramite Open-Meteo.

import { $, el, svgIcon, openModal, closeModal, closeOnBackdrop } from './dom.js';
import { prettyCity, capitalize } from './text.js';
import { state } from './state.js';
import { geocodeCity, fetchModelForecast, updateAccuracy, getAccuracyEntry, roundedPosition } from './forecast-api.js';
import { computeAccuracy, OBSERVATION_DELAY_DAYS } from './accuracy.js';
import { getAgentStartDay } from './settings.js';
import {
  forecastModels, weatherCategories, verdictBadges, AGENT_DAYS,
  combineDay, daySummary, dayOverview, formatMm, hourlySeries, sunTimes, dayTempRange
} from './weather.js';

let selectedDate = null;
let view = 'day'; // 'day', 'week' oppure 'accuracy'
let agentRun = 0;
let position = null; // { lat, lon } quando si usa la posizione del dispositivo al posto della città

const TZ = 'Europe/Rome';

function localDateString(date) {
  return date.toLocaleDateString('sv-SE', { timeZone: TZ }); // formato YYYY-MM-DD
}

function currentHour() {
  return parseInt(new Date().toLocaleTimeString('it-IT', { hour: '2-digit', hour12: false, timeZone: TZ }), 10);
}

// I 7 giorni mostrati: valore, etichetta breve (chip) ed etichetta lunga (riassunto)
function agentDays() {
  const today = new Date();
  return Array.from({ length: AGENT_DAYS }, (_, i) => {
    const d = new Date(today.getTime() + i * 86400000);
    const short = i === 0 ? 'Oggi' : i === 1 ? 'Domani'
      : capitalize(d.toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', timeZone: TZ }));
    const long = i === 0 ? 'Oggi' : i === 1 ? 'Domani'
      : d.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', timeZone: TZ });
    return { date: localDateString(d), short, long };
  });
}

function setAgentCity(text) {
  const p = $('agentCity');
  p.innerHTML = '';
  p.append(svgIcon('i-place', 16), text);
}

// "Aggiornato alle 10:32", oppure l'avviso che si stanno usando dati salvati
function setUpdated(time, offline) {
  const p = $('agentUpdated');
  if (!time) { p.textContent = ''; p.classList.remove('offline'); return; }
  const when = new Date(time);
  const hhmm = when.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit', timeZone: TZ });
  const sameDay = localDateString(when) === localDateString(new Date());
  const day = sameDay ? 'oggi' : `il ${when.toLocaleDateString('it-IT', { day: 'numeric', month: 'short', timeZone: TZ })}`;
  p.textContent = offline
    ? `Sei offline: dati salvati ${day} alle ${hhmm}`
    : `Aggiornato ${sameDay ? '' : `${day} `}alle ${hhmm}`;
  p.classList.toggle('offline', offline);
}

function renderAgentDays() {
  const container = $('agentDays');
  container.innerHTML = '';
  agentDays().forEach((d, i) => {
    const btn = el('button', 'day-chip', d.short);
    btn.type = 'button';
    btn.dataset.date = d.date;
    btn.dataset.label = d.long;
    btn.setAttribute('aria-pressed', String(d.date === selectedDate));
    btn.addEventListener('click', () => selectDay(i));
    container.appendChild(btn);
  });
}

function chipIndex() {
  return [...document.querySelectorAll('.day-chip')].findIndex(b => b.dataset.date === selectedDate);
}

// Cambia giorno (da chip, swipe o frecce) con un'animazione nella direzione giusta
function selectDay(index) {
  const chips = [...document.querySelectorAll('.day-chip')];
  const current = chipIndex();
  const target = Math.max(0, Math.min(chips.length - 1, index));
  if (target === current && view === 'day') return false;

  selectedDate = chips[target].dataset.date;
  chips.forEach((b, i) => b.setAttribute('aria-pressed', String(i === target)));
  chips[target].scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });

  if (view !== 'day') {
    setView('day');
  } else {
    const result = $('agentResult');
    result.classList.remove('slide-from-right', 'slide-from-left');
    void result.offsetWidth; // fa ripartire l'animazione
    result.classList.add(target > current ? 'slide-from-right' : 'slide-from-left');
  }
  runAgent();
  return true;
}

function setView(next) {
  view = next;
  // In settimana e precisione non servono i giorni in alto né lo swipe
  $('agentModal').classList.toggle('week-view', view !== 'day');
  $('agentViewDay').setAttribute('aria-pressed', String(view === 'day'));
  $('agentViewWeek').setAttribute('aria-pressed', String(view === 'week'));
  $('agentViewAccuracy').setAttribute('aria-pressed', String(view === 'accuracy'));
}

// --- POSIZIONE DEL DISPOSITIVO ---

function updateLocateButton() {
  const btn = $('agentLocateBtn');
  btn.querySelector('span').textContent = position ? `Torna a ${prettyCity(state.currentCity)}` : 'Usa la mia posizione';
  btn.setAttribute('aria-pressed', String(Boolean(position)));
}

function toggleLocation() {
  if (position) {
    position = null;
    updateLocateButton();
    runAgent();
    return;
  }
  if (!navigator.geolocation) {
    showAgentError('Questo browser non permette di usare la posizione.');
    return;
  }
  const btn = $('agentLocateBtn');
  btn.disabled = true;
  btn.querySelector('span').textContent = 'Cerco la posizione…';
  navigator.geolocation.getCurrentPosition(
    pos => {
      btn.disabled = false;
      position = roundedPosition(pos.coords);
      updateLocateButton();
      runAgent();
    },
    err => {
      btn.disabled = false;
      updateLocateButton();
      showAgentError(err.code === err.PERMISSION_DENIED
        ? 'Permesso per la posizione negato. Puoi riattivarlo dalle impostazioni del browser.'
        : 'Non riesco a trovare la posizione. Riprova tra poco.');
    },
    { enableHighAccuracy: false, timeout: 10000, maximumAge: 10 * 60 * 1000 }
  );
}

function showAgentError(text) {
  const result = $('agentResult');
  result.innerHTML = '';
  result.appendChild(el('p', 'agent-error', text));
}

// --- VISTA GIORNO ---

function slotIcon(category, night) {
  const cat = category ? weatherCategories[category] : null;
  if (!cat) return '❔';
  return night ? cat.night : cat.icon;
}

function windChip(wind, compact) {
  const chip = el('span', `badge badge-wind ${wind.level.cls}`);
  let label = compact ? wind.level.label : `${wind.level.label} · ${Math.round(wind.speed)} km/h`;
  if (!compact && wind.gust != null && wind.gust >= 40) label += `, raffiche ${Math.round(wind.gust)}`;
  chip.append(svgIcon('i-air'), label);
  chip.title = 'Vento massimo medio della fascia secondo i modelli';
  return chip;
}

function renderHourlyTable(hours) {
  const table = el('table', 'hourly');
  const head = el('tr');
  ['Ora', '', 'Temp.', 'Pioggia', 'Prob.', 'Vento'].forEach(h => head.appendChild(el('th', null, h)));
  table.appendChild(head);

  hours.forEach(h => {
    const row = el('tr');
    const cat = h.category ? weatherCategories[h.category] : null;
    const iconCell = el('td', 'hourly-icon', cat ? slotIcon(h.category, h.hour >= 19 || h.hour < 7) : '—');
    if (cat) iconCell.title = cat.label;
    const gust = h.gust != null && h.gust >= 40 ? ` (${Math.round(h.gust)})` : '';
    row.append(
      el('td', 'hourly-time', `${String(h.hour).padStart(2, '0')}:00`),
      iconCell,
      el('td', null, h.temp == null ? '—' : `${Math.round(h.temp)}°`),
      el('td', h.rain > 0 ? 'hourly-rain' : null, h.rain > 0 ? formatMm(h.rain) : '—'),
      el('td', null, h.prob == null ? '—' : `${h.prob}%`),
      el('td', null, h.wind == null ? '—' : `${Math.round(h.wind)}${gust} km/h`)
    );
    table.appendChild(row);
  });
  return table;
}

function renderModelList(c) {
  const details = el('details', 'slot-details');
  details.appendChild(el('summary', null, 'Cosa dice ogni modello'));

  const list = el('div', 'model-list');
  const head = el('div', 'model-row model-head');
  ['Modello', '', 'Temp.', 'Pioggia', 'Prob.', ''].forEach(h => head.appendChild(el('span', null, h)));
  list.appendChild(head);

  c.results.forEach((r, i) => {
    const model = forecastModels[i];
    const name = el('span', 'model-name');
    name.append(el('strong', null, model.name), el('small', null, model.origin));

    if (!r) {
      const row = el('div', 'model-row model-empty');
      row.append(name, el('span', 'muted', 'nessun dato per questa fascia'));
      list.appendChild(row);
      return;
    }

    // Ogni modello si espande per mostrare la fascia ora per ora
    const item = el('details', 'model-item');
    const row = el('summary', 'model-row');
    const chevron = el('span', 'model-chevron');
    chevron.appendChild(svgIcon('i-expand'));
    row.append(
      name,
      el('span', 'model-icon', slotIcon(r.category, c.slot.night)),
      el('span', null, `${Math.round(r.temp)}°`),
      el('span', null, r.wet ? formatMm(r.rain) : '—'),
      el('span', null, r.prob == null ? '—' : `${r.prob}%`),
      chevron
    );
    row.setAttribute('aria-label', `${model.name}: mostra il dettaglio ora per ora`);
    item.append(row, renderHourlyTable(r.hours));
    list.appendChild(item);
  });

  details.appendChild(list);
  return details;
}

function renderSlotCard(c, isToday) {
  const card = el('section', 'slot-card');
  const past = isToday && !c.slot.dayOffset && currentHour() >= c.slot.to;
  if (past) card.classList.add('slot-past');

  const head = el('div', 'slot-head');
  const title = el('h4', null, c.slot.name);
  title.appendChild(el('small', null, c.slot.hint));
  head.append(el('span', 'slot-icon', slotIcon(c.category, c.slot.night)), title);
  if (c.n) head.append(el('span', 'slot-temp', `${Math.round(c.avgTemp)}°`));
  card.appendChild(head);

  const chips = el('div', 'slot-chips');
  const badge = verdictBadges[c.verdict];
  chips.appendChild(el('span', `badge ${badge.cls}`, badge.label));
  if (c.wind) chips.appendChild(windChip(c.wind, false));
  if (past) chips.appendChild(el('span', 'badge badge-nodata', 'già passata'));
  card.appendChild(chips);

  card.appendChild(el('p', 'slot-text', c.text));
  if (c.n) card.appendChild(renderModelList(c));
  return card;
}

function agentAvatar() {
  const span = el('span', 'agent-avatar');
  span.appendChild(svgIcon('i-agent'));
  return span;
}

function renderDayView(result, data, placePhrase) {
  const combined = combineDay(data.hourly, selectedDate);
  const chip = document.querySelector(`.day-chip[data-date="${selectedDate}"]`);
  const dayLabel = capitalize(chip ? chip.dataset.label : selectedDate);
  const isToday = selectedDate === localDateString(new Date());

  const summary = el('div', 'agent-summary');
  const text = el('div');
  text.appendChild(el('p', null, daySummary(combined, dayLabel, placePhrase, dayTempRange(data.hourly, selectedDate))));
  const sun = sunTimes(data.daily, selectedDate);
  if (sun) text.appendChild(el('p', 'agent-sun', `🌅 Alba ${sun.sunrise} · 🌇 Tramonto ${sun.sunset}`));
  summary.append(agentAvatar(), text);
  result.appendChild(summary);

  const series = hourlySeries(data.hourly, selectedDate);
  if (series.length >= 6) result.appendChild(renderDayChart(series, isToday ? currentHour() : null));
  combined.forEach(c => result.appendChild(renderSlotCard(c, isToday)));
}

// --- GRAFICO ORA PER ORA ---
// Linea: temperatura media dei modelli. Area: da quello più freddo a quello più caldo (più è larga, più sono in disaccordo).
// Barre: pioggia media prevista in ogni ora.

function svg(tag, attrs) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, v));
  return node;
}

function renderDayChart(series, nowHour) {
  const W = 320, H = 132, left = 8, right = 8, top = 18, tempBottom = 86, rainTop = 92, rainBottom = 112;
  const x = h => left + (h / 23) * (W - left - right);
  const lo = Math.min(...series.map(p => p.min)) - 1;
  const hi = Math.max(...series.map(p => p.max)) + 1;
  const y = t => tempBottom - ((t - lo) / (hi - lo)) * (tempBottom - top);
  const maxRain = Math.max(2, ...series.map(p => p.rain));

  const box = el('figure', 'day-chart');
  const chart = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img' });
  chart.setAttribute('aria-label', 'Grafico della temperatura e della pioggia ora per ora');

  // Pioggia
  series.forEach(p => {
    if (p.rain < 0.05) return;
    const h = Math.max(2, (p.rain / maxRain) * (rainBottom - rainTop));
    chart.appendChild(svg('rect', { class: 'chart-rain', x: x(p.hour) - 4, y: rainBottom - h, width: 8, height: h, rx: 2 }));
  });
  chart.appendChild(svg('line', { class: 'chart-axis', x1: left, x2: W - right, y1: rainBottom, y2: rainBottom }));

  // Fascia di disaccordo e linea media
  const band = series.map(p => `${x(p.hour)},${y(p.max)}`).concat(series.slice().reverse().map(p => `${x(p.hour)},${y(p.min)}`));
  chart.appendChild(svg('polygon', { class: 'chart-band', points: band.join(' ') }));
  chart.appendChild(svg('polyline', { class: 'chart-line', points: series.map(p => `${x(p.hour)},${y(p.temp)}`).join(' ') }));

  // Ora attuale
  if (nowHour != null) {
    chart.appendChild(svg('line', { class: 'chart-now', x1: x(nowHour), x2: x(nowHour), y1: top - 6, y2: rainBottom }));
  }

  // Massima e minima
  const hottest = series.reduce((a, b) => (b.temp > a.temp ? b : a));
  const coldest = series.reduce((a, b) => (b.temp < a.temp ? b : a));
  const label = (p, dy, cls) => {
    const t = svg('text', { class: `chart-label ${cls}`, x: Math.min(W - 16, Math.max(14, x(p.hour))), y: y(p.temp) + dy, 'text-anchor': 'middle' });
    t.textContent = `${Math.round(p.temp)}°`;
    chart.appendChild(t);
  };
  label(hottest, -8, 'chart-hot');
  label(coldest, 15, 'chart-cold');

  // Ore
  [0, 6, 12, 18, 23].forEach(h => {
    const t = svg('text', { class: 'chart-hour', x: x(h), y: H - 4, 'text-anchor': h === 0 ? 'start' : h === 23 ? 'end' : 'middle' });
    t.textContent = h === 23 ? '24' : String(h);
    chart.appendChild(t);
  });

  box.appendChild(chart);
  box.appendChild(el('figcaption', null, 'Linea: media dei modelli · area: da quello più freddo al più caldo · barre: pioggia'));
  return box;
}

// --- VISTA PRECISIONE: CHI HA AZZECCATO? ---

function renderAccuracyView(result, entry, placeName, placePhrase) {
  const acc = computeAccuracy(entry);
  const intro = el('div', 'agent-summary');
  const text = el('p');
  if (!acc.days) {
    text.textContent = `Sto raccogliendo le previsioni per ${placeName}. Le confronto con il tempo che c'è stato davvero, ` +
      `ma i dati verificati arrivano con circa ${OBSERVATION_DELAY_DAYS} giorni di ritardo: i primi risultati compariranno ` +
      `tra circa una settimana, se apri l'agente ogni tanto.`;
  } else {
    const best = acc.ranked[0];
    text.textContent = `Su ${acc.days} ${acc.days === 1 ? 'giorno verificato' : 'giorni verificati'} ${placePhrase}, ` +
      `il modello più preciso è ${best.model.name}: sbaglia le temperature in media di ${best.tempError.toFixed(1).replace('.', ',')}° ` +
      `e ha capito se avrebbe piovuto in ${best.rainHits} ${best.rainHits === 1 ? 'giorno' : 'giorni'} su ${best.days}.`;
  }
  intro.append(agentAvatar(), text);
  result.appendChild(intro);

  if (acc.ranked.length) {
    const list = el('div', 'accuracy-list');
    const head = el('div', 'accuracy-row accuracy-head');
    ['', 'Modello', 'Errore temp.', 'Pioggia ok', 'Giorni'].forEach(h => head.appendChild(el('span', null, h)));
    list.appendChild(head);
    acc.ranked.forEach((r, i) => {
      const row = el('div', 'accuracy-row');
      const name = el('span', 'model-name');
      name.append(el('strong', null, r.model.name), el('small', null, r.fewData ? 'pochi dati' : r.model.origin));
      row.append(
        el('span', 'accuracy-pos', r.fewData ? '–' : (['🥇', '🥈', '🥉'][i] || `${i + 1}°`)),
        name,
        el('span', null, `±${r.tempError.toFixed(1).replace('.', ',')}°`),
        el('span', null, `${Math.round(r.rainRate * 100)}%`),
        el('span', null, String(r.days))
      );
      list.appendChild(row);
    });
    result.appendChild(list);
  }

  const notes = [];
  if (acc.pending) notes.push(`Previsioni in attesa di verifica: ${acc.pending} ${acc.pending === 1 ? 'giorno' : 'giorni'}.`);
  notes.push('Si confronta l\'ultima previsione fatta prima di ogni giorno con massima, minima e pioggia misurate (rianalisi ERA5). ' +
    'La classifica conta l\'errore medio sulle temperature e i giorni in cui il modello ha capito se avrebbe piovuto (da 1 mm in su). ' +
    'I dati restano solo su questo dispositivo.');
  notes.forEach(n => result.appendChild(el('p', 'week-note', n)));
}

// --- VISTA SETTIMANA ---

function renderWeekView(result, data) {
  const hourly = data.hourly;
  const list = el('div', 'week-list');
  agentDays().forEach((d, i) => {
    const o = dayOverview(hourly, d.date);
    const row = el('button', 'week-row');
    row.type = 'button';
    row.setAttribute('aria-label', `${d.long}: apri il dettaglio del giorno`);

    const day = el('span', 'week-day', d.short);
    // Giorno incerto: sole e pioggia insieme, per non far sembrare certa la pioggia
    const iconText = !o.n ? '❔' : o.verdict === 'uncertain' ? '🌦️' : slotIcon(o.category, false);
    const icon = el('span', 'week-icon', iconText);
    const chips = el('span', 'week-chips');
    const badge = verdictBadges[o.verdict];
    chips.appendChild(el('span', `badge ${badge.cls}`, badge.label));
    // Il vento si segnala solo quando conta, per non affollare la riga
    if (o.wind && o.wind.level.key !== 'debole') chips.appendChild(windChip(o.wind, true));

    const temps = el('span', 'week-temps');
    if (o.temps) {
      temps.append(el('strong', null, `${Math.round(o.temps.max)}°`), el('span', null, ` ${Math.round(o.temps.min)}°`));
    }

    row.append(day, icon, chips, temps);
    row.addEventListener('click', () => selectDay(i));
    list.appendChild(row);
  });
  result.appendChild(list);
  result.appendChild(el('p', 'week-note', 'Tocca un giorno per vedere mattina, pomeriggio, sera e notte.'));
}

// --- CARICAMENTO ---

async function runAgent() {
  const result = $('agentResult');
  const runId = ++agentRun;
  // Il messaggio di attesa compare solo se serve davvero (i dati di solito sono già in memoria)
  const loadingTimer = setTimeout(() => {
    if (runId !== agentRun) return;
    result.innerHTML = '';
    result.appendChild(el('p', 'agent-loading', 'Sto confrontando i modelli meteo…'));
  }, 150);

  try {
    const place = position
      ? { lat: position.lat, lon: position.lon, label: 'La tua posizione' }
      : await geocodeCity(state.currentCity);
    if (runId !== agentRun) return;
    if (!place) {
      clearTimeout(loadingTimer);
      result.innerHTML = '';
      setUpdated(null);
      result.appendChild(el('p', 'agent-error', `Non trovo "${prettyCity(state.currentCity)}". Prova a scrivere il nome ufficiale del comune nelle impostazioni ⚙️.`));
      return;
    }
    setAgentCity(place.label);

    const forecast = await fetchModelForecast(place);
    if (runId !== agentRun) return;
    clearTimeout(loadingTimer);
    setUpdated(forecast.time, forecast.offline);

    const placeName = position ? 'la tua posizione' : prettyCity(state.currentCity);
    const placePhrase = position ? 'dove ti trovi' : `a ${placeName}`;
    const today = localDateString(new Date());
    // Le previsioni nuove si salvano per il confronto; la vista precisione aspetta anche la verifica
    const accuracy = forecast.offline ? Promise.resolve(getAccuracyEntry(place)) : updateAccuracy(place, forecast.data.hourly, today);

    if (view === 'accuracy') {
      const entry = await accuracy;
      if (runId !== agentRun) return;
      result.innerHTML = '';
      renderAccuracyView(result, entry, placeName, placePhrase);
      return;
    }
    result.innerHTML = '';
    if (view === 'week') renderWeekView(result, forecast.data);
    else renderDayView(result, forecast.data, placePhrase);
  } catch (e) {
    clearTimeout(loadingTimer);
    if (runId !== agentRun) return;
    result.innerHTML = '';
    setUpdated(null);
    result.appendChild(el('p', 'agent-error', navigator.onLine === false
      ? 'Sei offline e per questa città non ci sono previsioni salvate.'
      : 'Non riesco a contattare il servizio meteo. Riprova tra qualche istante.'));
  }
}

// --- SWIPE TRA I GIORNI ---
// Trascinando il contenuto a sinistra si va al giorno dopo, a destra al giorno prima.
function setupSwipe() {
  const area = $('agentSwipeArea');
  const result = $('agentResult');
  let startX = 0, startY = 0, dx = 0, axis = null, tracking = false;

  area.addEventListener('touchstart', e => {
    if (view !== 'day' || e.touches.length !== 1 || e.target.closest('table')) return;
    tracking = true;
    axis = null;
    dx = 0;
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
  }, { passive: true });

  area.addEventListener('touchmove', e => {
    if (!tracking) return;
    const x = e.touches[0].clientX - startX;
    const y = e.touches[0].clientY - startY;
    if (!axis && Math.hypot(x, y) > 10) axis = Math.abs(x) > Math.abs(y) * 1.2 ? 'x' : 'y';
    if (axis !== 'x') return;

    e.preventDefault();
    const index = chipIndex();
    const atEdge = (x > 0 && index === 0) || (x < 0 && index === AGENT_DAYS - 1);
    dx = atEdge ? x * 0.25 : x; // ai bordi oppone resistenza
    result.classList.remove('slide-from-right', 'slide-from-left');
    result.style.transition = 'none';
    result.style.transform = `translateX(${dx}px)`;
    result.style.opacity = String(1 - Math.min(Math.abs(dx) / 400, 0.5));
  }, { passive: false });

  const end = () => {
    if (!tracking) return;
    tracking = false;
    result.style.transition = 'transform 0.2s ease-out, opacity 0.2s ease-out';
    result.style.transform = '';
    result.style.opacity = '';
    if (axis === 'x' && Math.abs(dx) > 60) {
      result.style.transition = '';
      selectDay(chipIndex() + (dx < 0 ? 1 : -1));
    }
  };
  area.addEventListener('touchend', end);
  area.addEventListener('touchcancel', end);

  // Da tastiera: frecce sinistra e destra
  $('agentModal').addEventListener('keydown', e => {
    if (view !== 'day' || e.target.matches('input, select')) return;
    if (e.key === 'ArrowRight') selectDay(chipIndex() + 1);
    if (e.key === 'ArrowLeft') selectDay(chipIndex() - 1);
  });
}

// --- AVVIO ---

export function initAgent() {
  $('agentBtn').addEventListener('click', () => {
    // Si parte sempre dal giorno scelto nelle impostazioni (oggi o domani), in vista giorno
    const days = agentDays().map(d => d.date);
    selectedDate = getAgentStartDay() === 'tomorrow' ? days[1] : days[0];
    setView('day');
    setAgentCity(position ? 'La tua posizione' : prettyCity(state.currentCity));
    updateLocateButton();
    setUpdated(null);
    $('agentResult').innerHTML = '';
    renderAgentDays();
    openModal($('agentModal'));
    runAgent();
  });

  $('agentViewDay').addEventListener('click', () => {
    if (view === 'day') return;
    setView('day');
    runAgent();
  });
  $('agentViewWeek').addEventListener('click', () => {
    if (view === 'week') return;
    setView('week');
    runAgent();
  });
  $('agentViewAccuracy').addEventListener('click', () => {
    if (view === 'accuracy') return;
    setView('accuracy');
    runAgent();
  });
  $('agentLocateBtn').addEventListener('click', toggleLocation);

  $('closeAgentBtn').addEventListener('click', () => closeModal($('agentModal')));
  closeOnBackdrop($('agentModal'));
  setupSwipe();
}
