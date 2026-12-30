# Tripolemme

Tre siti meteo in un'unica pagina, più una **previsione combinata** che confronta i principali modelli meteorologici e dice in parole semplici cosa aspettarsi.

Sito: <https://antoniod20.github.io/Triplo-meteo-web-pages/>

## Cosa fa

- **Tre siti affiancati** (su mobile a schede): 3BMeteo, Google, IlMeteo, Meteo & Radar, Giuliacci, MeteoAM. Si scelgono e si ordinano in *Personalizza fonti*.
- **Ricerca città** con i suggerimenti dei 7.896 comuni ISTAT, città preferite e link condivisibile (`?citta=bari`).
- **Previsione combinata** (pulsante 🤖), con i dati di [Open-Meteo](https://open-meteo.com/) dei modelli ECMWF, ICON, GFS, Météo-France e ItaliaMeteo:
  - **Giorno**: mattina, pomeriggio, sera e notte, con verdetto sulla pioggia, chip del vento, grafico ora per ora, alba e tramonto e il dettaglio di ogni modello. Si cambia giorno con lo swipe.
  - **Settimana**: sette giorni in una riga ciascuno.
  - **Precisione**: confronta ogni giorno le previsioni con il tempo osservato e mostra quale modello è più affidabile per la tua città.
  - Funziona anche con la posizione del dispositivo e offline, con l'ultima previsione salvata.
- **App installabile** (PWA), tema chiaro e scuro, interfaccia Material 3.

## Privacy

Il sito non usa cookie propri, né font o script di terzi. I siti meteo esterni si caricano, e le visite si contano (con GoatCounter, senza cookie), solo dopo il consenso dato nel banner. Le preferenze restano nel browser di chi usa il sito. I dettagli sono in [privacy.html](privacy.html).

## Struttura

```
index.html            pagina principale
privacy.html          informativa privacy e cookie
style.css             stile (Material 3, chiaro e scuro)
service-worker.js     cache per l'uso offline (aumentare CACHE_VERSION a ogni rilascio)
comuni.json           elenco ISTAT dei comuni
js/
  main.js             avvio
  settings.js         siti, città, preferiti, voti, impostazioni
  agent.js            previsione combinata: viste, grafico, swipe, posizione
  weather.js          logica meteo: fasce, verdetti, vento, riassunti   (testata)
  accuracy.js         "Chi ha azzeccato?": confronto con il tempo osservato (testata)
  providers.js        siti meteo e formato del nome della città         (testata)
  forecast-api.js     chiamate a Open-Meteo e dati salvati
  consent.js          banner del consenso
  analytics.js        conteggio delle visite (GoatCounter)
  dom.js, text.js, storage.js, state.js, comuni.js   utilità
tests/                test della logica
```

## Provarlo in locale

Serve un piccolo server web, perché i moduli JavaScript non funzionano aprendo il file direttamente:

```bash
python -m http.server 8765
```

Poi si apre <http://localhost:8765>.

## Test

```bash
npm test
```

Non servono dipendenze: bastano Node.js 22 o più recente e il suo test runner. Su GitHub i test girano a ogni push (`.github/workflows/test.yml`).

## Pubblicare una nuova versione

1. Lanciare `npm test`.
2. Aumentare `CACHE_VERSION` in `service-worker.js`, così i telefoni scaricano subito i file nuovi.
3. Fare commit e push su `main`: GitHub Pages pubblica da solo in un paio di minuti.

## Crediti

Dati meteo: [Open-Meteo.com](https://open-meteo.com/) (CC BY 4.0). Elenco dei comuni: ISTAT. Icone: Material Symbols (Apache 2.0).
