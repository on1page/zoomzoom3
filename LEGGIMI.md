# ZoomZoom — Ridisegno grafico della mappa — guida rapida

Solo veste e impaginazione, come da riferimenti allegati: niente backend
nuovo, niente migrazioni, nessuna nuova dipendenza.

- **Mobile (fino a 768 px)**: mappa a tutto schermo; in alto solo la
  pillola di ricerca e il pulsante Filtri col numero di attivi; scheda
  zona in basso con tre stati (ridotta / metà / piena), trascinabile e da
  tastiera; legenda e pulsante posizione sempre sopra la scheda; safe area.
- **Desktop**: colonna sinistra di 380 px (logo, ricerca, «Colora la mappa
  per», «Altri filtri», elenco zone, scheda in fondo), mappa su tutto il
  resto, zoom in alto a destra, legenda in basso a sinistra.
- **Scala blu-arancio** (#D9722B → #2F6DB5, grigio «Pochi dati»
  #C8CDD3) per la mappa; le stelle fuori mappa restano di sempre.
- **Due barre per indicatore**: blu = Copertura entro 500 m (in questa
  fase *dato dimostrativo* marcato; Sicurezza e Costi senza copertura per
  scelta), arancio = Qualità percepita. Null non fa mai barre a zero.
- **OMI**: solo il bottone che apre il servizio ufficiale dell'Agenzia
  delle Entrate in una nuova scheda; nessun dato importato o mostrato.

Collaudo automatico 73/73 (DOM + contratti su 375×812 e 1280×720) e
8 anteprime. Dettagli completi in AGGIORNAMENTO-mappa-ridisegnata.txt.

## Installazione

```powershell
# opzione A — copia (consigliata)
Copy-Item -Force -Recurse "pacchetto\src\*" "src\"
Copy-Item -Force "pacchetto\next.config.ts" "."

# opzione B — patch
git apply percorso\zoomzoom-mappa-ridisegnata.patch
```

Poi:

```powershell
git add -A
git commit -m "mappa: ridisegno grafico (colonna desktop, mobile pieno schermo, scheda zona a tre stati, scala blu-arancio)"
git push
```

Nessuna azione sul database. Nessuna variabile d'ambiente obbligatoria
(opzionale: `NEXT_PUBLIC_MAP_TILE_URL` per un provider di tile, schema
`{z}/{x}/{y}`). Nessuna nuova impostazione nel back office.

## Prova rapida

- Apri `#/mappa` con la finestra stretta (≤ 768 px): in alto solo ricerca
  e Filtri; apri i filtri, tocca una zona dell'elenco; la scheda compare a
  metà — trascina l'impugnatura o usa le frecce ↑/↓ (End = piena, Home =
  ridotta, Escape chiude).
- Allarga oltre 768 px: colonna di 380 px a sinistra; scegli una zona
  dall'elenco: la scheda scorre in fondo da sola.
- Tocca un chip («Trasporti»): la mappa si ricolora per quel criterio;
  «Tutti» torna alla reputazione complessiva.
- Nella scheda, «Controlla la quotazione OMI ufficiale di questa zona»
  apre il portale dell'Agenzia delle Entrate in una nuova scheda.

## Nota per l'ambiente di sviluppo

`next.config.ts` disattiva l'indicatore di sviluppo di Next.js (il
cerchietto «N» in basso a sinistra): copriva i contenuti in fondo alla
mappa ridisegnata. In produzione non esiste; ora anche le anteprime di
sviluppo restano fedeli.
