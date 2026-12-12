// ZoomZoom — copertura dei servizi entro 500 m: DATO DIMOSTRATIVO.
//
// Questa fase è SOLO GRAFICA: il contratto dati reale (importazione
// OpenStreetMap/ISTAT) arriverà con un intervento successivo, che sostituirà
// questo modulo con l'endpoint del contesto zona. Qui c'è il valore che la
// nuova scheda zona mostra per comporre l'interfaccia, con le regole già
// stabilite dal contratto:
//   - valore 0–100 oppure null → «dato non disponibile», MAI una barra a zero;
//   - raggio, fonte, data e licenza sempre dichiarati;
//   - isDemo: true → badge «dato dimostrativo» (già previsto dal design system);
//   - per Sicurezza e Costi la copertura NON ESISTE PER SCELTA: sempre null,
//     si mostra solo la barra della qualità percepita.
//
// Il valore è DETERMINISTICO (hash stabile di zona+indicatore): stesso zoneId
// → stesso valore, così la scheda non «balla» tra un'apertura e l'altra e gli
// screenshot di collaudo sono riproducibili. Nessun dato reale viene inventato
// come se fosse vero: il badge dimostrativo è sempre visibile accanto al dato.

export type ZoneCoverage = {
  value: number | null; // 0–100, null = dato non disponibile
  radiusM: number;      // raggio della copertura (500 m)
  source: string;
  date: string | null;
  license: string;
  isDemo: true;
};

/** Indicatori per i quali la copertura non esiste per scelta progettuale. */
const NO_COVERAGE = new Set(["sicurezza", "costi"]);

/** Hash deterministico (FNV-1a) di zona+indicatore → seme stabile. */
function seedOf(zoneId: string, key: string): number {
  let h = 0x811c9dc5;
  const s = `${zoneId}\u0000${key}`;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Copertura dimostrativa di un indicatore per una zona del catalogo.
 *  Stabile per zona+indicatore; null dove la copertura non è prevista. */
export function demoCoverage(zoneId: string, key: string): ZoneCoverage {
  if (NO_COVERAGE.has(key)) {
    return {
      value: null, radiusM: 500,
      source: "Copertura non prevista per questo indicatore",
      date: null, license: "—", isDemo: true,
    };
  }
  const s = seedOf(zoneId, key);
  // 30–95 %: un valore credibile, sempre «abbastanza coperto», mai perfetto
  const value = 30 + (s % 66);
  return {
    value, radiusM: 500,
    source: "Dato dimostrativo ZoomZoom (in attesa dell'importazione reale)",
    date: null, license: "Dato dimostrativo ZoomZoom", isDemo: true,
  };
}
