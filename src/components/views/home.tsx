"use client";
// ZoomZoom — home essenziale: la ricerca viene prima di tutto, le spiegazioni
// dopo, e ogni sezione si legge in una riga. La mappa e le classifiche restano
// sotto l'hero; la verifica è spiegata in tre battute con il collegamento
// esteso alla pagina dedicata.
import { useState } from "react";
import { useApp } from "@/lib/client/store";
import { navigate } from "@/lib/client/router";
import { api, fmtInt } from "@/lib/client/api";
import { iconSvg, CheckSvg } from "../icons";
import { MapLegend, MapViewport } from "../map";
import { AdSlot } from "../chrome";
import { EntityCard, type EntCardData } from "../ui-kit";
import { useEffect } from "react";

type SearchRow = {
  // righe piatte, come le restituisce /api/public/rankings
  entityId: string; name: string; subtitle: string | null; zoneId: string | null;
  isDemo: boolean; verifiedBusiness?: boolean;
  n: number; mean: number | null; weighted: number | null; sufficient: boolean;
};

// una riga per categoria: chi la incontra capisce subito cosa contiene
const CAT_TAG: Record<string, string> = {
  immobile: "Appartamenti e case: chi ci ha vissuto racconta.",
  zona: "Città e quartieri: servizi, trasporti, sicurezza.",
  proprietario: "Chi affitta: contratto, manutenzione, deposito.",
  affittuario: "Chi vive in affitto: pagamenti e cura degli spazi.",
  amministratore: "Condomini: conti, parti comuni, assemblee.",
  agenzia: "Intermediazione: trasparenza e gestione della pratica.",
  ditta: "Artigiani e imprese: qualità, tempi, preventivi.",
  consulente: "Periti e tecnici: perizie e valutazioni.",
};

export function HomeView() {
  const { boot } = useApp();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [tops, setTops] = useState<Record<string, { rows: SearchRow[]; method: { m: number; prior: number } }>>({});

  useEffect(() => {
    if (!boot) return;
    void (async () => {
      const [r1, r2] = await Promise.all([
        api<{ sections: { category: { id: string }; rows: SearchRow[]; method: { m: number; prior: number } }[] }>("/api/public/rankings?cat=immobile"),
        api<{ sections: { category: { id: string }; rows: SearchRow[]; method: { m: number; prior: number } }[] }>("/api/public/rankings?cat=zona"),
      ]);
      const acc: typeof tops = {};
      if (r1.ok) for (const s of r1.sections) acc[s.category.id] = { rows: s.rows, method: s.method };
      if (r2.ok) for (const s of r2.sections) acc[s.category.id] = { rows: s.rows, method: s.method };
      setTops(acc);
    })();
  }, [boot]);

  if (!boot) return <div className="container section"><p className="muted">Caricamento…</p></div>;
  const cats = boot.categories;
  const zoneName = (id: string | null) => boot.zones.find(z => z.id === id)?.name || "";

  const submitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const params = new URLSearchParams();
    if (q.trim()) params.set("q", q.trim());
    if (cat) params.set("cat", cat);
    navigate(`#/cerca${params.toString() ? `?${params.toString()}` : ""}`);
  };

  const topList = (catId: string, title: string, sub: string) => {
    const section = tops[catId];
    if (!section || !section.rows.length) return null;
    const rows = section.rows.filter(x => x.n > 0).slice(0, 3).map(x => ({
      entity: {
        id: x.entityId, name: x.name, categoryId: catId, subtitle: x.subtitle,
        address: null, zoneId: x.zoneId, verifiedBusiness: x.verifiedBusiness || false,
        isDemo: x.isDemo,
      },
      n: x.n, mean: x.mean, sufficient: x.sufficient,
    }));
    if (!rows.length) return null;
    const cat = cats.find(c => c.id === catId)!;
    return (
      <div>
        <div className="section-head">
          <div>
            <h2>{title}</h2>
            <p className="sub">{sub}</p>
          </div>
          <a className="btn btn-ghost btn-sm" href="#/classifiche">Tutte le classifiche</a>
        </div>
        <div className="grid">
          {rows.map((x, i) => (
            <EntityCard key={x.entity.id} data={{ ...x, rank: i + 1 } as EntCardData} cat={cat} zoneName={zoneName} />
          ))}
        </div>
      </div>
    );
  };

  return (
    <>
      <section className="hero">
        <div className="container">
          <h1>Cerca la reputazione di <em>case, zone e servizi della casa</em></h1>
          <div className="hero-search">
            <form className="searchbar" role="search" onSubmit={submitSearch}>
              <input type="search" placeholder="Cerca un indirizzo, una zona, un professionista…"
                aria-label="Cerca su ZoomZoom" value={q} onChange={e => setQ(e.target.value)} />
              <select aria-label="Categoria" value={cat} onChange={e => setCat(e.target.value)}>
                <option value="">Tutte le categorie</option>
                {cats.map(c => <option key={c.id} value={c.id}>{c.shortName}</option>)}
              </select>
              <button className="btn btn-hero-primary" type="submit">Cerca</button>
            </form>
            <a className="btn btn-hero-cta" href="#/recensione">Scrivi un indirizzo</a>
          </div>
          <p className="hero-note">Basta l&apos;indirizzo: +{boot.settings.premiumDaysPerReview} giorni Premium per ogni contributo pubblicato.</p>
          <div className="hero-badges">
            <span className="hero-badge"><CheckSvg /> Consultazione libera, senza registrazione</span>
            <span className="hero-badge"><CheckSvg /> Un&apos;indagine per esperienza reale</span>
          </div>
        </div>
      </section>

      <AdSlot position="home-top" />

      <section className="section section-alt" style={{ paddingTop: 36 }}>
        <div className="container">
          <div className="section-head">
            <div>
              <h2>La mappa delle reputazioni</h2>
              <p className="sub">Tutto il Paese colorato per reputazione: regioni, province e comuni.</p>
            </div>
            <a className="btn btn-ghost btn-sm" href="#/mappa">Apri la mappa completa</a>
          </div>
          <div className="map-wrap">
            <MapViewport />
            <MapLegend />
          </div>
        </div>
      </section>

      <section className="section">
        <div className="container">
          <div className="grid grid-2">
            {topList("immobile", "Immobili più apprezzati", "Le tre schede migliori per media ponderata.")}
            {topList("zona", "Zone più apprezzate", "Le valutazioni di chi ci vive o ci lavora.")}
          </div>
        </div>
      </section>

      <section className="section section-alt">
        <div className="container">
          <div className="section-head">
            <div>
              <h2>Cosa puoi indagare</h2>
              <p className="sub">Sette categorie, criteri dedicati per ciascuna.</p>
            </div>
          </div>
          <div className="grid grid-4">
            {cats.map(c => (
              <a className="card card-click cat-card" href={`#/categoria/${c.id}`} key={c.id}>
                <span className="cat-ico" style={{ background: c.hexColor, color: "#fff" }}>{iconSvg(c.icon, 22)}</span>
                <h3>{c.shortName}</h3>
                <p>{CAT_TAG[c.id] || c.description}</p>
                <span className="cat-count">{c.id === "zona" ? `${boot.zones.length} zone · ` : ""}{c.criteria.length} criteri</span>
              </a>
            ))}
            <a className="card card-click cat-card" href="#/proponi-soggetto" style={{ borderStyle: "dashed" }}>
              <span className="cat-ico" style={{ background: "var(--navy)", color: "#fff" }}>+</span>
              <h3>Proponi un soggetto</h3>
              <p>Manca una scheda? Proponila tu.</p>
            </a>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="container">
          <div className="section-head">
            <div>
              <h2>Come funziona la verifica</h2>
              <p className="sub">Tre battute; il resto sta nella pagina dedicata.</p>
            </div>
            <a className="btn btn-ghost btn-sm" href="#/come-funziona">Approfondisci</a>
          </div>
          <div className="steps">
            <div className="step"><h3>Esperienza reale</h3><p>Immobili e zone: la dichiari tu. Persone: invito o documenti.</p></div>
            <div className="step"><h3>Contributo premiato</h3><p>Ogni indagine pubblicata attiva +{boot.settings.premiumDaysPerReview} giorni Premium.</p></div>
            <div className="step"><h3>Community e moderazione</h3><p>Voti, segnalazioni e decisioni tracciate, con appello.</p></div>
          </div>
        </div>
      </section>

      <AdSlot position="home-mid" />

      <section className="section section-alt">
        <div className="container">
          <div className="grid grid-2">
            <div>
              <h2>Perché fidarsi</h2>
              <div className="trust-row">
                <div className="trust-item"><span className="pill pill-gray">Medie ponderate</span><p>Con poche recensioni una media pesa poco: niente primi posti facili.</p></div>
                <div className="trust-item"><span className="pill pill-gray">Pubblicità separata</span><p>Non tocca punteggi, medie né ordine dei risultati.</p></div>
                <div className="trust-item"><span className="pill pill-gray">Moderazione tracciata</span><p>Decisioni motivate, registro riservato, appello possibile.</p></div>
              </div>
            </div>
            <div>
              <div className="card">
                <h3 className="mt0">Hai vissuto un&apos;esperienza con la casa?</h3>
                <p className="small">Basta l&apos;indirizzo: la scheda nasce con la tua indagine e il Premium si attiva alla pubblicazione.</p>
                <a className="btn btn-primary" href="#/recensione">Scrivi la tua indagine</a>{" "}
                <a className="btn btn-ghost" href="#/come-funziona">Come funziona</a>
                <hr />
                <p className="small muted mb0">Finora {fmtInt(boot.stats.reviews)} indagini su {fmtInt(boot.stats.entities)} schede.</p>
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
