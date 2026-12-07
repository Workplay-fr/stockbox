// Annonces de la localisation : créées dans Flow (Annonces), affichées en tête de l'espace client.
// Nexudus programme leur publication avec ActiveFrom / ActiveTo ; on n'affiche que celles en cours.
import { lire, CFG } from "./nexudus.js";

let BASE = null, cache = null, cacheT = 0;
async function base(env) {
  if (BASE) return BASE;
  const erreurs = [];
  for (const p of ["/content", "/spaces", "/sys", "/billing", "/support", "/community", "/crm"]) {
    try { const d = await lire(env, `${p}/businessannouncements?size=1`); if (d && Array.isArray(d.Records)) return (BASE = p); } catch (e) { erreurs.push(`${p} ${e.status || ""}`); }
  }
  console.error("businessannouncements : aucun chemin", erreurs.join(", "));
  throw new Error("Annonces introuvables dans l'API Nexudus.");
}
export async function annonces(env) {
  if (cache && Date.now() - cacheT < 60e3) return cache;
  const b = await base(env), maintenant = Date.now();
  const d = await lire(env, `${b}/businessannouncements?BusinessAnnouncement_Business=${CFG.business}&size=20&orderBy=ActiveFrom&dir=1`);
  const t = v => (v ? Date.parse(/Z$/.test(v) ? v : v + "Z") : null);
  cache = (d.Records || [])
    .filter(a => Number(a.BusinessId) === CFG.business && a.Active !== false)
    .filter(a => (!a.ActiveFrom || t(a.ActiveFrom) < maintenant) && (!a.ActiveTo || t(a.ActiveTo) > maintenant))
    .map(a => ({
      id: a.Id, titre: a.Name, texte: a.Body || "", depuis: a.ActiveFrom ? new Date(t(a.ActiveFrom)).toISOString() : null,
      bouton: a.ShowButton && a.ButtonLabel && a.ButtonUrl ? { label: a.ButtonLabel, url: a.ButtonUrl } : null,
      image: !!a.ImageFileName,
    }));
  cacheT = Date.now();
  return cache;
}
