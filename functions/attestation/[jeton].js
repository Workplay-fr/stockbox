// GET /attestation/<client>.<contrat>.<signature>.html : attestation d'assurance, lien public signé.
// C'est l'adresse que Nexudus vient lire pour ranger l'attestation dans le dossier du client (fichiers du client).
import { lireJetonDoc } from "../../lib/client.js";
import { document } from "../api/espace.js";
import { pret } from "../../lib/nexudus.js";

export async function onRequestGet({ params, env }) {
  const id = pret(env) && await lireJetonDoc(env, params.jeton);
  if (!id) return new Response("Lien invalide.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
  try {
    const h = await document(env, id, "assurance");
    if (!h) return new Response("Aucune assurance StockBox sur ce contrat.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
    return new Response(h, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" } });
  } catch (e) { console.error("attestation", e.message); return new Response("Indisponible.", { status: 502 }); }
}
