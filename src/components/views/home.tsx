"use client";
// ZoomZoom — home essenziale: nella hero resta SOLO la barra di ricerca,
// il resto della pagina è mappa e classifiche (i contenuti, non le
// spiegazioni). Il "come funziona" e il Premium restano raggiungibili dal
// menu e dal piè di pagina.
import { useState, useEffect } from "react";
import { useApp } from "@/lib/client/store";
import { navigate } from "@/lib/client/router";
import { api } from "@/lib/client/api";
import { MapLegend, MapViewport } from "../map";
import { AdSlot } from "../chrome";
import { EntityCard, type EntCardData } from "../ui-kit";

type SearchRow = {
  // righe piatte, come le restituisce /api/public/rankings
  entityId: string; name: string; subtitle: string | null; zoneId: string | null;
  isDemo: boolean; verifiedBusiness?: boolean;
  n: number; mean: number | null; weighted: number | null; sufficient: boolean;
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
      {/* hero: solo la barra di ricerca — chi arriva cerca, il resto è rumore.
          Il titolo resta per SEO e screen reader, ma non occupa schermo. */}
      <section className="hero">
        <div className="container">
          <h1 className="sr-only">ZoomZoom: cerca la reputazione di case, zone e servizi della casa</h1>
          <form className="searchbar" role="search" onSubmit={submitSearch}>
            <input type="search" placeholder="Cerca un indirizzo, una zona, un professionista…"
              aria-label="Cerca su ZoomZoom" value={q} onChange={e => setQ(e.target.value)} />
            <select aria-label="Categoria" value={cat} onChange={e => setCat(e.target.value)}>
              <option value="">Tutte le categorie</option>
              {cats.map(c => <option key={c.id} value={c.id}>{c.shortName}</option>)}
            </select>
            <button className="btn btn-hero-primary" type="submit">Cerca</button>
          </form>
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

      <AdSlot position="home-mid" />
    </>
  );
}
