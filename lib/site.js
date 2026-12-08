// Vie du site pour les clients pros : pannes (helpdesk), colis (livraisons Nexudus), accès ponctuels (visiteurs Nexudus).
import { nx, lire, CFG, isoZ } from "./nexudus.js";

// ---------- Pannes ----------
// Le type choisit le service du helpdesk et l'urgence : un accès bloqué ou une fuite passe en priorité haute.
export const PANNES = {
  porte:      { fr: "Porte du box",            en: "Unit door",              dep: 1414811737, prio: 3 },
  portail:    { fr: "Portail ou accès",        en: "Gate or access",         dep: 1414811636, prio: 3 },
  electricite:{ fr: "Électricité, éclairage",  en: "Electricity, lighting",  dep: 1414811737, prio: 2 },
  fuite:      { fr: "Fuite, dégât des eaux",   en: "Leak, water damage",     dep: 1414811737, prio: 4 },
  proprete:   { fr: "Propreté",                en: "Cleanliness",            dep: 1414811737, prio: 1 },
  sectionnelle:{ fr: "Porte sectionnelle",     en: "Sectional door",         dep: 1414811737, prio: 3 },
  communes:   { fr: "Parties communes, voirie", en: "Common areas, roads",   dep: 1414811636, prio: 2 },
  autre:      { fr: "Autre",                   en: "Other",                  dep: 1414811737, prio: 2 },
};
export async function signalerPanne(env, id, d, box, unite = "box") {
  const t = PANNES[d.type]; if (!t) throw Object.assign(new Error("Choisissez le type de problème."), { public: true, statut: 400 });
  const lieu = String(d.lieu || "").replace(/[\u0000-\u001f<>]/g, " ").slice(0, 120).trim() || `Devant le ${unite} ${box}`;
  const texte = String(d.texte || "").replace(/[\u0000-\u0008]/g, "").slice(0, 1500).trim();
  const corps = {
    BusinessId: CFG.business, CoworkerId: id.client, HelpDeskDepartmentId: t.dep, Priority: t.prio,
    Subject: `Panne · ${t.fr} · ${lieu}`.slice(0, 250),
    MessageText: [`Signalé depuis l'espace client (${unite} ${box}).`, `Type : ${t.fr}`, `Où : ${lieu}`, d.repere ? `Repère sur le plan : ${String(d.repere).slice(0, 40)}` : "", texte ? `\n${texte}` : ""].filter(Boolean).join("\n"),
  };
  // Photo réduite sur l'appareil : jointe au ticket si Nexudus l'accepte, sinon le ticket part sans elle.
  const photo = typeof d.photo === "string" && /^data:image\/(jpeg|png|webp);base64,/.test(d.photo) && d.photo.length < 900e3 ? d.photo : null;
  if (photo) { try { await nx(env, "POST", "/support/helpdeskmessages", { ...corps, NewImageUrl: photo }); return { photo: true }; } catch (e) { console.error("photo panne refusée", e.message); } }
  await nx(env, "POST", "/support/helpdeskmessages", corps);
  return { photo: false, photoRefusee: !!photo };
}

// ---------- Colis ----------
const TYPES = { 1: "courrier", 2: "colis", 3: "chèque", 4: "publicité", 5: "envoi" };
export async function colis(env, id) {
  const d = await lire(env, `/spaces/coworkerdeliveries?CoworkerDelivery_Coworker=${id.client}&orderBy=CreatedOn&dir=1&size=12`);
  const z = v => (v ? (/Z$/.test(v) ? v : v + "Z") : null);
  return (d.Records || []).filter(x => Number(x.CoworkerId) === id.client).map(x => ({
    id: x.Id, nom: x.Name, ou: x.Location, type: TYPES[x.DeliveryType] || "envoi", recu: z(x.CreatedOn),
    retire: !!x.Collected, retireLe: z(x.CollectedOn), signature: !!x.RequiresSignature,
  }));
}
export async function retirerColis(env, id, cid) {
  const x = await lire(env, `/spaces/coworkerdeliveries/${cid}`);
  if (Number(x.CoworkerId) !== id.client) throw Object.assign(new Error("Ce colis n'est pas à votre nom."), { public: true, statut: 403 });
  if (x.Collected) return;
  await nx(env, "PUT", "/spaces/coworkerdeliveries", { ...x, Collected: true, CollectedOn: isoZ(new Date()) });
}

// ---------- Accès ponctuels ----------
export const MOTIFS = { livraison: ["Livraison", "Delivery"], demenageurs: ["Déménageurs", "Movers"], collaborateur: ["Collaborateur", "Colleague"], artisan: ["Artisan, technicien", "Tradesperson"] };
export async function acces(env, id) {
  const depuis = new Date(Date.now() - 864e5);
  const d = await lire(env, `/spaces/visitors?Visitor_Coworker=${id.client}&from_Visitor_ExpectedArrival=${isoZ(depuis)}&orderBy=ExpectedArrival&dir=0&size=20`);
  const z = v => (v ? (/Z$/.test(v) ? v : v + "Z") : null);
  return (d.Records || []).filter(v => Number(v.CoworkerId) === id.client).map(v => ({
    id: v.Id, nom: v.FullName, quand: z(v.ExpectedArrival), motif: v.VisitReason || "", code: v.VisitorCode || null, arrive: !!v.Arrived,
  }));
}
export async function donnerAcces(env, id, d) {
  const nom = String(d.nom || "").replace(/[\u0000-\u001f<>]/g, " ").trim().slice(0, 80);
  const email = String(d.email || "").trim().slice(0, 120);
  const tel = String(d.tel || "").replace(/[^\d+ ]/g, "").slice(0, 20);
  if (nom.length < 2) throw Object.assign(new Error("Indiquez le nom de la personne."), { public: true, statut: 400 });
  if (!/^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$/i.test(email)) throw Object.assign(new Error("Indiquez l'e-mail de la personne : Nexudus lui envoie son accès."), { public: true, statut: 400 });
  const quand = new Date(d.quand);
  if (!(quand > new Date(Date.now() - 30 * 60e3)) || quand > new Date(Date.now() + 31 * 864e5)) throw Object.assign(new Error("Choisissez un créneau dans les 30 prochains jours."), { public: true, statut: 400 });
  const motif = (MOTIFS[d.motif] || MOTIFS.livraison)[0];
  const r = await nx(env, "POST", "/spaces/visitors", {
    BusinessId: CFG.business, CoworkerId: id.client, FullName: nom, Email: email, PhoneNumber: tel || null,
    VisitorSource: 3, HostApprovalStatus: 1, ExpectedArrival: isoZ(quand), VisitReason: motif,
    Notes: `Accès ponctuel donné depuis l'espace client (${motif}).`,
  });
  const vid = r.Value && r.Value.Id;
  let code = null;
  if (vid) code = (await lire(env, `/spaces/visitors/${vid}`).catch(() => ({}))).VisitorCode || null;
  return { id: vid, nom, quand: isoZ(quand), motif, code };
}
