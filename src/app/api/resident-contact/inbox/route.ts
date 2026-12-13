// GET /api/resident-contact/inbox — casella del destinatario: le domande
// arrivate (con il ritardo casuale di 1-24 ore già maturato), le proprie
// risposte e il registro delle disponibilità («disponibile a rispondere»
// scheda per scheda). 404 con l'impostazione spenta. Nessuna identità di
// chi chiede: la domanda arriva senza nome né email.
import { NextResponse } from "next/server";
import { getSettings } from "@/lib/server/settings";
import { requireUser } from "@/lib/server/auth";
import { inboxForUser } from "@/lib/server/resident-contact";
import { handleError, fail } from "@/lib/server/http";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const settings = await getSettings();
    if (!settings.residentContactEnabled) {
      return fail("Funzione non attiva su questa piattaforma.", 404);
    }
    const user = await requireUser();
    const data = await inboxForUser(user.id);
    return NextResponse.json({ ok: true, ...data });
  } catch (e) {
    return handleError(e);
  }
}
