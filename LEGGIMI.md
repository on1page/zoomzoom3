# Mappa — contesto zona reale, maschera grigio scuro, punti per area visibile

Questa consegna completa il ridisegno della mappa (`#/mappa`) con le tre parti
che erano rimaste in sospeso, più la maschera «resto del mondo in grigio scuro»
richiesta. Nessuna nuova dipendenza: tutto gira su MapLibre GL, Prisma e
fetch nativo. Nessun nome di città scritto nel codice. La privacy è quella di
sempre: solo immobili come punti, aggregati con soglia e soppressione, mai
persone geolocalizzate.

## Le tre risposte dell'analisi richiesta

### 1) «Usare MapLibre è più leggero e esteticamente migliore?»

La mappa **usa già MapLibre GL** (v6): l'aspetto «OpenStreetMap» che vedevi è
solo la cartografia di ripiego (tile raster OSM pubblici) che appare quando
manca la chiave `NEXT_PUBLIC_MAPTILER_KEY`. Le impostazioni fatte fino a qui
(coropleti regioni/province/comuni, scala blu-arancio, chip degli indicatori,
filtri, popup, scheda zona) sono layer SOPRA la cartografia: non dipendono dal
basemap e restano identiche. Non c'è nulla da migrare.

I numeri misurati sul build reale del progetto:

| Voce | Peso |
|---|---|
| Chunk JS della mappa (MapLibre incluso), misurato in `.next/static` | 1,1 MB grezzo · **292 KB gzip** |
| Leaflet 1.9.4 (per confronto) | 147 KB min · 42 KB gzip |
| Tile raster OSM (256 px PNG, ripiego attuale) | 15–40 KB cad., centinaia di tile a vista nazionale |
| Tile vettoriali MapTiler (stile `backdrop-light`) | decine di KB a vista + glifi |

Letura corretta: **Leaflet pesa meno come JS iniziale**, ma MapLibre vince sul
totale di una sessione (i tile vettoriali scaricano molti meno byte dei raster
PNG) e soprattutto è l'unico dei due che permette lo stile (con Leaflet i
raster OSM non si possono né scurire né decolorare). Su 1 vCPU/1 GB di client
mid-range la mappa con MapLibre è fluida alle soglie di zoom già in campo
(6,5 / 8,8): è la scelta giusta, confermata. La catena dei tile resta:
`NEXT_PUBLIC_MAP_TILE_URL` → stile vettoriale MapTiler (con chiave) → tile
raster OSM (senza chiave); l'attribuzione «© OpenStreetMap contributors»
resta sempre visibile.

### 2) «Applicare tutte le impostazioni fatte su OpenStreetMap»

Tutte le impostazioni fatte si applicano già su entrambe le cartografie,
perché vivono in layer nostri: coropleti (colori per reputazione con soglia
`mapMinAggregate` e grigio «pochi dati»), pin, aree città, punti immobile,
popup, chip indicatore, filtri, elenco sincronizzato, scheda zona. Con la
chiave MapTiler si aggiungono il tileset Countries (bordi di provincia a zoom
intermedio e bordo nazionale luminoso); senza chiave quei due dettagli
mancano ma nulla si rompe (il comune in vista resta colorato dai coropleti
ISTAT).

### 3) «Colorare di grigio scuro il resto della mappa che non è Italia»

Fatto, e in modo più completo di prima: ora **mare compreso**.

- Prima: il grigio scuro copriva solo le terre straniere, e solo con la chiave
  MapTiler (tileset Countries).
- Ora: un poligono mondiale con l'Italia «bucata» — profilo NAZIONALE
  unificato (`public/italia-bordo.geojson`, generato da
  `scripts/mk-italia-bordo.py` dall'unione ISTAT delle regioni: 8 parti
  disgiunte, continente + isole maggiori). Funziona su qualunque cartografia,
  vettoriale o raster, con o senza chiave.
- Nota tecnica (importante, l'abbiamo corretta in collaudo): la prima
  versione bucava la maschera con i 20 anelli delle regioni; i buchi che si
  toccano lungo i confini mandano in crisi la triangolazione (earcut) e
  lasciavano chiazze scure in Appennino. Con il profilo unificato a parti
  disgiunte le chiazze spariscono: verificato con analisi dei pixel (0,5% di
  pixel scuri dentro l'Italia) e con ispezione visiva dell'anteprima.
- Colore e opacità sono due costanti in `src/components/map.tsx`:
  `MASK_COLOR = "#1B2A38"` (grigio scuro della palette) e
  `MASK_OPACITY = 0.62`. Se lo vuoi più scuro o più netto: si cambia 0.62 in
  0.75 e basta, in un punto solo.

## Le tre funzioni nuove

### A) Endpoint del contesto zona — `GET /api/public/zone-context?zone=<id>`

La scheda zona non usa più il modulo dimostrativo (`coverage-demo.ts` è stato
eliminato): la colonna BLU «copertura entro 500 m» ora riceve il dato REALE.

Contratto (invariato rispetto all'UI già pronta):
- `value`: 0–100 oppure `null` → «dato non disponibile», mai una barra a zero;
- `radiusM`: 500 m fissi;
- `source` / `date` / `license`: sempre dichiarati, mostrati in scheda sotto
  la didascalia («Copertura dei servizi entro 500 m dal centro ·
  OpenStreetMap (Overpass) · aggiornata … · © OpenStreetMap contributors
  (ODbL)»);
- `isDemo`: il badge «dato dimostrativo» compare solo per i valori marcati
  demo (con l'importazione reale non compare più);
- «sicurezza» e «costi»: copertura non prevista per scelta → null dichiarato;
  in scheda si vede solo la qualità percepita, come da progetto.

Formula trasparente (nessun dato inventato): per ogni indicatore con
copertura prevista esiste un elenco di CATEGORIE di servizio; una sola
interrogazione Overpass conta i punti di interesse entro 500 m dal centro del
comune; `value` = 100 × categorie presenti / categorie previste. I conteggi
assoluti (`found`, `categoriesJson`) restano nel database per trasparenza.

Categorie attuali:
- **Trasporti** (6): fermate di bus, fermate di tram, stazioni ferroviarie,
  fermate della metro, noleggio di bici, parcheggi di scambio.
- **Verde** (4): parchi, giardini, aree giochi, boschi e aree naturali.
- **Servizi** (7): scuole e asili, farmacie, medici e ambulatori, alimentari
  e supermercati, uffici postali, biblioteche, centri sportivi.

Criteri nuovi aggiunti dal back office senza copertura mappata cadono su
null «copertura non prevista»: onesto, e la mappa si estende dopo.

### B) Importazione reale OSM/ISTAT

- **OSM** (Overpass API, servizio pubblico senza chiave): failover su tre
  mirror, timeout 8 s per mirror, UNA interrogazione per zona condivisa tra
  richieste simultanee (niente tempeste), rate limit 10 req/min per IP sul
  nostro endpoint.
- **ISTAT**: confini regionali e comunali restano i file locali già in uso;
  il profilo nazionale della maschera è il nuovo `public/italia-bordo.geojson`.
- **Persistenza**: nuova tabella `ZoneCoverage` (modello Prisma incluso, vedi
  sotto). Al primo interessamento la zona viene importata e messa in cache;
  scade dopo 30 giorni. Il cron `/api/cron/coverage` (vercel.json, ogni
  giorno ore 04:07 UTC, protetto da `CRON_SECRET` come gli altri job) ne
  rinfresca al massimo 15 al giorno: le quote Overpass si rispettano anche
  con il catalogo grande.
- **Privacy**: solo punti di interesse pubblici OSM intorno al centro del
  COMUNE del catalogo; nessuna posizione utente coinvolta, nessun dato
  personale. Se l'importazione non riesce, gli indicatori rispondono `null`
  con nota «importazione non riuscita: riprova più tardi»: mai un valore di
  fantasia (vedi anteprime 04/07: la scheda resta piena di qualità reale e
  dichiara la fonte).

### C) Caricamento punti per area visibile

- `GET /api/public/map?bbox=ovest,sud,est,nord` restituisce i punti immobile
  SOLO dell'area richiesta (+25% di margine, tetto 800 per risposta).
- **Senza** bbox la risposta non porta punti: il peso del payload non cresce
  quando il catalogo cresce. Il pannello filtri riceve `tipos` (tipologie
  dichiarate distinte) direttamente dal catalogo, quindi resta completo.
- Il client (entrambe le varianti, embed ed explorer) chiede i punti a ogni
  spostamento (debounce 400 ms, niente richieste sotto zoom 5,9, dove i punti
  non si vedono) e li **accumula** per id: tornando su un'area già vista non
  c'è né attesa né sfarfallio.

## Come si applica

**Opzione A — da browser GitHub (più semplice):** carica le cartelle
`src/`, `prisma/`, `public/` e `scripts/` dell'archivio nella radice della
repo («Add files → Upload files», conferma la sovrascrittura), aggiungi
`vercel.json` (nella tua repo manca: senza di lui i cron non girano) e
**cancella `src/lib/coverage-demo.ts`** (sostituito dall'endpoint).

**Opzione B — da terminale (da dentro il clone):**
```bash
git apply zoomzoom-mappa-contesto-reale.patch
```
Il patch è in formato git, verificato: si applica pulito sulla tua repo
attuale (con `provider = "postgresql"` e il `map-italy.ts` corretto).

Poi l'unica azione sul database:
```bash
bun run db:push      # crea la tabella ZoneCoverage
```
Nessun nuovo pacchetto, nessun `bun install` necessario.

## Verifiche fatte (tutte in questo ambiente, sul TUO codice)

1. **Build di produzione della tua repo + patch: verde** (stessa sequenza di
   Vercel: `bun install` → `prisma generate` → `bun run build`), con il tuo
   schema Postgres: il deploy passa la fase di build.
2. **19/19 controlli automatici superati** (`scripts/test-contesto.ts`):
   parser per categorie, degrado onesto, bbox, tipos, 404, cron spento senza
   segreto.
3. **Query Overpass validata end-to-end su un mirror reale**: la query
   generata dal modulo risponde 200 con 316 elementi veri (Zurigo, mirror
   svizzero usato solo per collaudare la sintassi) e la categorizzazione
   calcola copertura trasporti 67% (4/6 categorie). In produzione il mirror
   primario risponde per l'Italia.
4. **Maschera**: analisi dei pixel (0,5% pixel scuri dentro l'Italia → nessuna
   chiazza) + ispezione visiva delle anteprime.
5. **Screenshot di collaudo** (Playwright, DB demo): 6 anteprime, desktop e
   mobile.

## Da sapere

- **Il sandbox non raggiunge overpass-api.de** (rete dell'ambiente di
  collaudo): l'importazione REALE per le città italiane si vede al primo
  deploy. L'endpoint, il parser, la persistenza, il cron e la degradazione
  sono tutti collaudati; la formula è validata con dati veri (v. punto 3).
- **Cron**: se non imposti `CRON_SECRET` su Vercel il job resta spento (503
  dichiarato) e la copertura si rinfresca on demand al primo utilizzo dopo
  30 giorni: funziona lo stesso, il cron è un'ottimizzazione.
- **Overpass è un servizio pubblico con quote**: il progetto lo rispetta
  (una query per zona, cache 30 giorni, cron a 15 zone/giorno, richieste
  simultanee condivise). Se un giorno servisse più spinta, la via è un
  database POI proprio: il motore (`src/lib/server/zone-context.ts`) ha la
  categorizzazione già isolata e sostituibile.
- Ricordatorio della consegna precedente: la `.env` committata nella repo
  pubblica contiene segreti (password Supabase e chiavi): ruotali e poi
  eliminala, come descritto in `download/zoomzoom-vercel-fix-3`.
