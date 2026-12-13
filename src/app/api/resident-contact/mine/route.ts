// GET /api/resident-contact/mine — le domande inviate da chi cerca casa:
// stato (in attesa / risposta ricevuta / scaduta con credito restituito),
// risposte private con la sola etichetta di ruolo, saldo crediti e ultimi
// movimenti del registro. 404 con l'impostazione spenta. Nessuna identità
// di chi ha risposto, nessun conteggio dei destinatari per fascia.
import { NextResponse } from "next/server";
import { getSettings } from "@/lib/server/settings";
import { requireUser } from "@/lib/server/auth";
import { mineForUser } from "@/lib/server/resident-contact";
import { handleError, fail } from "@/lib/server/http";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const settings = await getSettings();
    if (!settings.residentContactEnabled) {
      return fail("Funzione non attiva su questa piattaforma.", 404);
    }
    const user = await requireUser();
    const data = await mineForUser(user.id);
    return NextResponse.json({ ok: true, ...data });
  } catch (e) {
    return handleError(e);
  }
}
