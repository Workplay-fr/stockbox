// /api/connexion : connexion à l'espace client StockBox.
//   POST { email, mot_de_passe } → identifiants du portail Nexudus, vérifiés par Nexudus lui-même (jeton OAuth) ;
//                                   le client doit avoir un contrat StockBox en cours.
//   POST { demo: true }          → compte de démonstration (Camille Laurent, box 220).
//   POST { demo: "pro" }         → compte pro de démonstration (Thomas Mercier, cellule A12 du parc d'activités).
//   GET  ?sortir                 → déconnexion.
// Le mot de passe n'est ni stocké ni journalisé : il est seulement transmis à Nexudus pour vérification.
import { lire, liste, json, nettoie, emailValide, limite, pret, CFG } from "../../lib/nexudus.js";
import { cookieClient, DEMO, DEMO_PRO, sortie } from "../../lib/client.js";

const err = (s, m) => json(s, { ok: false, erreur: m });
const avecCookie = async (env, client, contrat, corps) => {
  const r = json(200, corps);
  r.headers.append("set-cookie", await cookieClient(env, client, contrat));
  return r;
};

export async function onRequestPost({ request, env }) {
  if (!pret(env)) return err(503, "L'espace client n'est pas encore relié à Nexudus.");
  let d; try { d = await request.json(); } catch { return err(400, "Demande illisible."); }
  if (d.demo === "pro") return avecCookie(env, DEMO_PRO.client, DEMO_PRO.contrat, { ok: true, demo: true });
  if (d.demo) return avecCookie(env, DEMO.client, DEMO.contrat, { ok: true, demo: true });
  if (d.oubli) {
    if (limite(request, "oubli", 4, 30 * 60e3)) return err(429, "Trop de demandes. Réessayez plus tard.");
    const email = nettoie(d.email, 160).toLowerCase();
    if (!emailValide(email)) return err(400, "Indiquez votre e-mail.");
    // Nexudus envoie lui-même le lien ; on répond pareil que le compte existe ou non.
    await fetch("https://spaces.nexudus.com/api/sys/users/startPasswordReset", { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify({ email, businessId: CFG.business }) }).catch(() => {});
    return json(200, { ok: true });
  }

  if (limite(request, "connexion", 8, 15 * 60e3)) return err(429, "Trop de tentatives. Réessayez dans un quart d'heure.");
  const email = nettoie(d.email, 160).toLowerCase(), mdp = String(d.mot_de_passe || "").slice(0, 200);
  if (!emailValide(email) || !mdp) return err(400, "Indiquez votre e-mail et votre mot de passe.");

  // 1. Nexudus vérifie les identifiants du portail.
  let r;
  try {
    r = await fetch("https://spaces.nexudus.com/api/token", {
      method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json", "user-agent": "Mozilla/5.0 (StockBox espace client)" },
      body: new URLSearchParams({ grant_type: "password", username: email, password: mdp }),
    });
  } catch (e) { console.error("token", e.message); return err(502, "Nexudus ne répond pas. Réessayez dans un instant."); }
  if (!r.ok) {
    const brut = await r.text().catch(() => "");
    let e = {}; try { e = JSON.parse(brut); } catch {}
    if (r.status !== 400 || !e.error) {
      console.error("token", r.status, brut.slice(0, 300));
      return err(502, `Nexudus n'a pas pu vérifier vos identifiants (réponse ${r.status}). Réessayez dans un instant.`);
    }
    if (e.error === "must_reset_password") return err(401, "Nexudus vous demande de définir un nouveau mot de passe : faites-le depuis « Mot de passe oublié ».");
    if (e.error === "two_factor_auth_check") return err(401, "Ce compte utilise la double authentification : connectez-vous depuis le portail Nexudus.");
    await new Promise(x => setTimeout(x, 600));
    return err(401, e.error === "invalid_grant" ? "E-mail ou mot de passe incorrect." : `Connexion refusée par Nexudus (${e.error}).`);
  }

  // 2. Le client et son contrat StockBox en cours.
  try {
    // Un même e-mail peut avoir une fiche client dans plusieurs localisations : on garde celle qui a un box StockBox en cours.
    const fiches = ((await lire(env, `/spaces/coworkers?Coworker_Email=${encodeURIComponent(email)}&size=20`)).Records || [])
      .filter(c => String(c.Email || "").toLowerCase() === email);
    if (!fiches.length) return err(403, "Aucun client StockBox ne correspond à cet e-mail.");
    let cw = null, contrats = [];
    for (const f of fiches) {
      const l = (await liste(env, "/billing/coworkercontracts", `CoworkerContract_Coworker=${f.Id}`, 1))
        .filter(c => Number(c.IssuedById) === CFG.business && Number(c.CoworkerId) === f.Id && c.Active !== false && !c.Cancelled)
        .sort((a, b) => String(b.StartDate).localeCompare(String(a.StartDate)));
      if (l.length) { cw = f; contrats = l; break; }
    }
    if (!cw) return err(403, "Vous n'avez pas de box en cours chez StockBox.");
    return avecCookie(env, cw.Id, contrats[0].Id, { ok: true, prenom: String(cw.FullName || "").split(" ")[0] });
  } catch (e) { console.error("connexion", e.message); return err(502, "Nexudus ne répond pas. Réessayez dans un instant."); }
}

export function onRequestGet({ request }) {
  const url = new URL(request.url);
  if (url.searchParams.has("sortir")) return new Response(null, { status: 303, headers: { location: url.searchParams.get("sortir") === "en" ? "/en/espace/connexion/" : "/espace/connexion/", "set-cookie": sortie } });
  return err(405, "Méthode non autorisée.");
}
