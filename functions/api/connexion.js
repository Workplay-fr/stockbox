// /api/connexion : connexion à l'espace client StockBox.
//   POST { email, mot_de_passe } → identifiants du portail Nexudus, vérifiés par Nexudus lui-même (jeton OAuth) ;
//                                   le client doit avoir un contrat StockBox en cours.
//   POST { demo: true }          → compte de démonstration (Camille Laurent, box 220).
//   GET  ?sortir                 → déconnexion.
// Le mot de passe n'est ni stocké ni journalisé : il est seulement transmis à Nexudus pour vérification.
import { lire, liste, json, nettoie, emailValide, limite, pret, CFG } from "../../lib/nexudus.js";
import { cookieClient, DEMO, sortie } from "../../lib/client.js";

const err = (s, m) => json(s, { ok: false, erreur: m });
const avecCookie = async (env, client, contrat, corps) => {
  const r = json(200, corps);
  r.headers.append("set-cookie", await cookieClient(env, client, contrat));
  return r;
};

export async function onRequestPost({ request, env }) {
  if (!pret(env)) return err(503, "L'espace client n'est pas encore relié à Nexudus.");
  let d; try { d = await request.json(); } catch { return err(400, "Demande illisible."); }
  if (d.demo) return avecCookie(env, DEMO.client, DEMO.contrat, { ok: true, demo: true });

  if (limite(request, "connexion", 8, 15 * 60e3)) return err(429, "Trop de tentatives. Réessayez dans un quart d'heure.");
  const email = nettoie(d.email, 160).toLowerCase(), mdp = String(d.mot_de_passe || "").slice(0, 200);
  if (!emailValide(email) || !mdp) return err(400, "Indiquez votre e-mail et votre mot de passe.");

  // 1. Nexudus vérifie les identifiants du portail.
  let r;
  try {
    r = await fetch("https://spaces.nexudus.com/api/token", {
      method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: new URLSearchParams({ grant_type: "password", username: email, password: mdp }),
    });
  } catch (e) { console.error("token", e.message); return err(502, "Nexudus ne répond pas. Réessayez dans un instant."); }
  if (!r.ok) {
    const e = await r.json().catch(() => ({}));
    if (e.error === "must_reset_password") return err(401, "Nexudus vous demande de définir un nouveau mot de passe : faites-le depuis « Mot de passe oublié ».");
    if (e.error === "two_factor_auth_check") return err(401, "Ce compte utilise la double authentification : connectez-vous depuis le portail Nexudus.");
    await new Promise(x => setTimeout(x, 600));
    return err(401, "E-mail ou mot de passe incorrect.");
  }

  // 2. Le client et son contrat StockBox en cours.
  try {
    const cw = ((await lire(env, `/spaces/coworkers?Coworker_Email=${encodeURIComponent(email)}&size=5`)).Records || [])
      .find(c => String(c.Email || "").toLowerCase() === email);
    if (!cw) return err(403, "Aucun client StockBox ne correspond à cet e-mail.");
    const contrats = (await liste(env, "/billing/coworkercontracts", `CoworkerContract_Coworker=${cw.Id}`, 1))
      .filter(c => Number(c.IssuedById) === CFG.business && Number(c.CoworkerId) === cw.Id && c.Active !== false && !c.Cancelled)
      .sort((a, b) => String(b.StartDate).localeCompare(String(a.StartDate)));
    if (!contrats.length) return err(403, "Vous n'avez pas de box en cours chez StockBox.");
    return avecCookie(env, cw.Id, contrats[0].Id, { ok: true, prenom: String(cw.FullName || "").split(" ")[0] });
  } catch (e) { console.error("connexion", e.message); return err(502, "Nexudus ne répond pas. Réessayez dans un instant."); }
}

export function onRequestGet({ request }) {
  const url = new URL(request.url);
  if (url.searchParams.has("sortir")) return new Response(null, { status: 303, headers: { location: "/espace/connexion/", "set-cookie": sortie } });
  return err(405, "Méthode non autorisée.");
}
