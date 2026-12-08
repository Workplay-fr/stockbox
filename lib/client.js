// Identité du client de l'espace StockBox : cookie signé posé après une réservation sur le site,
// ou à la connexion (identifiants du portail Nexudus, ou compte de démonstration Camille Laurent, box 220).
export const DEMO = { client: 1426430357, contrat: 1419329823 };
// Second compte de démonstration : Thomas Mercier, locataire de la cellule A12 du parc d'activités (démo Urban Pro).
export const DEMO_PRO = { client: 1426892677, contrat: 1419402585 };
async function signe(env, texte) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode("sb-client|" + (env.SITE_PASSWORD || "stockbox")), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const s = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(texte));
  return [...new Uint8Array(s)].slice(0, 16).map(b => b.toString(16).padStart(2, "0")).join("");
}
export async function cookieClient(env, client, contrat) {
  const v = `${client}.${contrat}`;
  return `sb_client=${v}.${await signe(env, v)}; Path=/; Max-Age=${60 * 60 * 24 * 90}; HttpOnly; Secure; SameSite=Lax`;
}
export async function qui(request, env) {
  const v = (request.headers.get("cookie") || "").split(/;\s*/).find(c => c.startsWith("sb_client="))?.slice(10) || "";
  const [client, contrat, sig] = v.split(".");
  if (client && contrat && sig && sig === await signe(env, `${client}.${contrat}`)) return { client: Number(client), contrat: Number(contrat), demo: Number(client) === DEMO.client || Number(client) === DEMO_PRO.client };
  return null;                                                       // pas de session : page de connexion
}

export const sortie = "sb_client=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax";

// Lien public signé vers l'attestation d'assurance : Nexudus vient la chercher pour la ranger dans le dossier du client.
async function signeDoc(env, texte) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode("sb-doc|" + (env.SITE_PASSWORD || "stockbox")), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const s = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(texte));
  return [...new Uint8Array(s)].slice(0, 16).map(b => b.toString(16).padStart(2, "0")).join("");
}
export async function jetonDoc(env, client, contrat) { return `${client}.${contrat}.${await signeDoc(env, `${client}.${contrat}`)}`; }
export async function lireJetonDoc(env, jeton) {
  const [client, contrat, sig] = String(jeton || "").replace(/\.html$/, "").split(".");
  if (client && contrat && sig && sig === await signeDoc(env, `${client}.${contrat}`)) return { client: Number(client), contrat: Number(contrat) };
  return null;
}
