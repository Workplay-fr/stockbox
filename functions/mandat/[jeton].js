// GET /mandat/<client>.<contrat>.<signature>.html : mandat de prélèvement SEPA (démonstration), lien public signé.
// Nexudus vient le lire pour le ranger dans le dossier du client. L'IBAN n'y figure que masqué.
import { lireJetonDoc } from "../../lib/client.js";
import { dossier, lireMandat } from "../../lib/dossier.js";
import { lire, pret } from "../../lib/nexudus.js";

const echap = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
export async function onRequestGet({ params, env }) {
  const id = pret(env) && await lireJetonDoc(env, params.jeton);
  const txt = (m, s) => new Response(m, { status: s, headers: { "content-type": "text/plain; charset=utf-8" } });
  if (!id) return txt("Lien invalide.", 404);
  try {
    const m = lireMandat((await dossier(env, id)).find(f => f.type === "mandat"));
    if (!m) return txt("Aucun mandat sur ce compte.", 404);
    const c = await lire(env, `/spaces/coworkers/${id.client}`);
    const adresse = [c.Address, [c.PostCode, c.CityName].filter(Boolean).join(" ")].filter(Boolean).join(", ") || "Adresse non renseignée";
    const date = new Date(m.signe).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris" });
    return new Response(`<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Mandat de prélèvement SEPA · StockBox</title><meta name="robots" content="noindex">
<style>body{margin:0;background:#eef0ec;font:15px/1.55 system-ui,sans-serif;color:#13241E}.f{max-width:760px;margin:24px auto;background:#fff;padding:48px 56px;position:relative;overflow:hidden}
.f::after{content:"DOCUMENT DE DÉMONSTRATION";position:absolute;top:44%;left:-10%;width:120%;text-align:center;transform:rotate(-24deg);font:700 54px system-ui;color:rgba(242,140,40,.13);pointer-events:none}
h1{font-size:26px;margin:18px 0 4px}table{width:100%;border-collapse:collapse;margin:18px 0}th,td{text-align:left;vertical-align:top;padding:10px 12px;border-bottom:1px solid #e3e6e1}th{width:36%;color:#5D6B65;font-weight:600}.petit{font-size:13px;color:#5D6B65}.marque{font-weight:700;font-size:20px}</style></head>
<body><div class="f"><div class="marque">StockBox</div><h1>Mandat de prélèvement SEPA</h1><p class="petit">Référence unique du mandat (RUM) : ${echap(m.rum)} · Paiement récurrent</p>
<table><tr><th>Créancier</th><td>StockBox Saint-Ouen, 14 passage des Malles, 93400 Saint-Ouen<br>Identifiant créancier SEPA : FR00ZZZ000000 (fictif)</td></tr>
<tr><th>Débiteur</th><td>${echap(m.titulaire)}<br>${echap(adresse)}</td></tr>
<tr><th>Compte à débiter</th><td>IBAN ${echap(m.pays)}•• •••• •••• •••• ${echap(m.fin)}</td></tr>
<tr><th>Objet</th><td>Loyer du box et options, à chaque échéance du contrat SBX-${id.contrat}</td></tr>
<tr><th>Signé</th><td>Électroniquement depuis l'espace client, le ${date}</td></tr></table>
<p class="petit">En signant ce mandat, le débiteur autorise StockBox à envoyer des instructions à sa banque pour débiter son compte, et sa banque à débiter son compte conformément à ces instructions. Il peut être remboursé par sa banque selon les conditions de la convention passée avec elle ; la demande doit être présentée dans les 8 semaines suivant la date du débit pour un prélèvement autorisé.</p>
<p class="petit">StockBox est une entreprise fictive créée pour une démonstration : aucun prélèvement n'est effectué et ce document n'a aucune valeur.</p></div></body></html>`, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" } });
  } catch (e) { console.error("mandat", e.message); return txt("Indisponible.", 502); }
}
