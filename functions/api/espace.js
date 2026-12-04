// /api/espace : l'espace client StockBox, lu et écrit en direct dans Nexudus.
// Qui est le client ? Le cookie signé sb_client, posé par /api/reserver après une réservation ou par /api/connexion.
//   GET                         → box, contrat, assurance, factures, dernier passage, prochaine venue
//   POST { action: "ouvrir" }   → passage (check-in) enregistré sur la fiche du client
//   POST { action: "venue" }    → produits vendus (facturés) + chariot et quai réservés sur le créneau
//   POST { action: "demande" }  → carte dans le CRM (agrandir le box, ajuster l'assurance)
//   POST { action: "preavis" }  → date de fin posée sur le contrat (sur le client de démo : carte CRM seulement)
import { qui } from "../../lib/client.js";
import { nx, lire, liste, catalogue, pret, json, limite, isoZ, CFG, ETAGES } from "../../lib/nexudus.js";

const RESPONSABLE = 1417540719;                                     // Matthias Cohen-Hadria
const COLONNE_CRM = 1415385924;                                     // StockBox — Ventes
const AIDE = [                                                    // départements du helpdesk StockBox
  { id: 1414811636, nom: "Accès au centre" }, { id: 1414811737, nom: "Mon box" }, { id: 1414811738, nom: "Facturation" },
];
const RESSOURCES = { chariot: 1415432892, quai: 1415426021 };
export const VENUE = {                                              // produits créés pour « Préparer ma venue »
  cartons: 1415535312, ruban: 1415535211, bulle: 1415535212, van: 1415535213, aide: 1415535313,
};
const CRENEAUX = [[8, 10], [10, 12], [14, 16], [18, 20]];          // heure de Paris
const err = (s, m) => json(s, { ok: false, erreur: m });
const z = s => (s && !/Z$/.test(s) ? s + "Z" : s);

// Heure de Paris → UTC (décembre : UTC+1, été : UTC+2), calculée sans bibliothèque.
function parisVersUtc(jour, heure) {
  const essai = new Date(`${jour}T${String(heure).padStart(2, "0")}:00:00Z`);
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", hour: "2-digit", hourCycle: "h23" }).format(essai);
  return new Date(essai.getTime() - (Number(p) - heure) * 3600e3);
}

// Prochaine échéance : la date de renouvellement si elle est à venir, sinon le prochain jour de facturation.
function prochaine(date, jourFact) {
  const maintenant = new Date();
  if (date && new Date(date) > maintenant) return date;
  const j = Math.min(28, Number(jourFact) || (date ? new Date(date).getUTCDate() : 1));
  let d = new Date(Date.UTC(maintenant.getUTCFullYear(), maintenant.getUTCMonth(), j));
  if (d <= maintenant) d = new Date(Date.UTC(maintenant.getUTCFullYear(), maintenant.getUTCMonth() + 1, j));
  return isoZ(d);
}

// ---------- Lecture ----------
async function etat(env, id) {
  const [cw, ct, cat] = await Promise.all([
    lire(env, `/spaces/coworkers/${id.client}`),
    lire(env, `/billing/coworkercontracts/${id.contrat}`),
    catalogue(env),
  ]);
  if (Number(ct.CoworkerId) !== id.client) throw new Error("Contrat sans rapport avec ce client.");
  const nomBox = String(ct.FloorPlanDeskNames || "").split(/[,;]/)[0].trim();
  let etage = null, taille = null;
  for (const [n, l] of Object.entries(cat.etages)) { const b = l.find(x => x.nom === nomBox); if (b) { etage = n; taille = b.taille; } }
  const formule = cat.formules[taille] || null;
  // Une seule taille au-dessus, si un box de cette taille est libre au même étage ou ailleurs.
  const ordre = ["C", "2", "5", "10", "20"], sup = ordre[ordre.indexOf(taille) + 1];
  let plusGrand = null;
  if (sup) {
    const libres = Object.entries(cat.etages).flatMap(([n, l]) => l.filter(b => b.libre && b.taille === sup).map(b => ({ ...b, etage: n })));
    const b = libres.find(x => x.etage === etage) || libres[0];
    if (b) plusGrand = { nom: b.nom, etage: b.etage, taille: sup, prix: cat.formules[sup].prix, ecart: cat.formules[sup].prix - (formule ? formule.prix : 0) };
  }
  // Les lectures suivantes sont faites l'une après l'autre (Nexudus limite les appels simultanés).
  const produitsContrat = await liste(env, "/billing/contractproducts", `ContractProduct_CoworkerContract=${id.contrat}`, 1).catch(() => []);
  const assurance = produitsContrat.filter(p => Number(p.CoworkerContractId) === id.contrat).map(p => cat.produits.assurances.find(a => a.id === Number(p.ProductId))).find(Boolean) || null;
  const factures = (await lire(env, `/billing/coworkerinvoices?CoworkerInvoice_Coworker=${id.client}&orderBy=CreatedOn&dir=1&size=6`).catch(() => ({ Records: [] }))).Records || [];
  const passages = (await lire(env, `/spaces/checkins?Checkin_Coworker=${id.client}&orderBy=FromTime&dir=1&size=1`).catch(() => ({ Records: [] }))).Records || [];
  const resas = (await lire(env, `/spaces/bookings?Booking_Coworker=${id.client}&from_Booking_FromTime=${isoZ(new Date())}&orderBy=FromTime&dir=0&size=10`).catch(() => ({ Records: [] }))).Records || [];
  const achats = (await lire(env, `/billing/coworkerproducts?CoworkerProduct_Coworker=${id.client}&orderBy=CreatedOn&dir=1&size=20`).catch(() => ({ Records: [] }))).Records || [];
  const venueIds = new Set(Object.values(VENUE));
  const prochaine = resas.filter(r => Object.values(RESSOURCES).includes(Number(r.ResourceId)) && new Date(z(r.FromTime)) > new Date())[0] || null;

  return {
    ok: true, demo: id.demo, maj: new Date().toISOString(),
    client: { prenom: String(cw.FullName || "").split(" ")[0], nom: cw.FullName, email: id.demo ? null : cw.Email },
    box: { nom: nomBox, etage, etageNom: etage != null ? ETAGES[etage].nom : null, taille, formule: formule ? formule.nom : ct.TariffName },
    contrat: {
      id: ct.Id, debut: z(ct.StartDate), prix: Number(ct.PriceWithProducts ?? ct.TariffPrice ?? 0), loyer: Number(ct.TariffPrice || (formule && formule.prix) || 0),
      prochaineEcheance: prochaine(z(ct.RenewalDate || ct.InvoicedPeriod), ct.BillingDay), fin: z(ct.CancellationDate), preavisJours: ct.CancellationLimitDays ?? 15,
    },
    assurance: assurance ? { nom: assurance.nom, prix: assurance.prix } : null,
    assurances: cat.produits.assurances,
    plusGrand,
    factures: factures.map(f => ({ numero: f.InvoiceNumber, date: z(f.CreatedOn), total: Number(f.TotalAmount ?? f.Total ?? 0), payee: !!f.Paid })),
    dernierPassage: passages[0] ? z(passages[0].FromTime) : null,
    prochaineVenue: prochaine ? { debut: z(prochaine.FromTime), fin: z(prochaine.ToTime) } : null,
    achatsVenue: achats.filter(a => venueIds.has(Number(a.ProductId))).slice(0, 8).map(a => ({ nom: a.ProductName, quantite: a.Quantity, date: z(a.CreatedOn) })),
  };
}

// ---------- Actions ----------
async function carteCrm(env, id, titre, notes) {
  const cw = await lire(env, `/spaces/coworkers/${id.client}`);
  return nx(env, "POST", "/crm/crmopportunities", {
    Name: `${titre} · ${cw.FullName}`.slice(0, 120), CrmBoardColumnId: COLONNE_CRM, CoworkerId: id.client, Status: 1, Position: 0, LeadSource: 1,
    ResponsibleId: RESPONSABLE, DueDate: isoZ(new Date(Date.now() + 24 * 3600e3)), Notes: notes, UtmSource: "site-stockbox", UtmMedium: "espace-client",
  });
}

async function venue(env, id, d) {
  const jour = /^\d{4}-\d{2}-\d{2}$/.test(d.jour || "") ? d.jour : null;
  const cr = CRENEAUX[Number(d.creneau)];
  if (!jour || !cr) throw Object.assign(new Error("Choisissez un jour et un créneau."), { public: true });
  const debut = parisVersUtc(jour, cr[0]), fin = parisVersUtc(jour, cr[1]);
  if (debut < new Date() || debut > new Date(Date.now() + 31 * 864e5)) throw Object.assign(new Error("Choisissez un créneau dans les 30 prochains jours."), { public: true });
  const q = d.articles || {};
  const faits = [], ratés = [];
  const quand = `${jour.split("-").reverse().join("/")} ${cr[0]}h–${cr[1]}h`;
  for (const [k, pid] of Object.entries(VENUE)) {
    const n = Math.max(0, Math.min(k === "van" ? 1 : 50, Math.floor(Number(q[k]) || 0)));
    if (!n) continue;
    try {
      await nx(env, "POST", "/billing/coworkerproducts", {
        CoworkerId: id.client, BusinessId: CFG.business, ProductId: pid, Quantity: n, RepeatCycle: 1, DiscountAmount: 0,
        SaleDate: isoZ(new Date()), Notes: `Commandé depuis l'espace client pour la venue du ${quand}. À déposer devant le box avant l'arrivée.`,
      });
      faits.push(k);
    } catch (e) { console.error("vente", k, e.message); ratés.push(k); }
  }
  const resa = async (cle, ressource, de, a) => {
    try {
      await nx(env, "POST", "/spaces/bookings", {
        ResourceId: ressource, CoworkerId: id.client, FromTime: isoZ(de), ToTime: isoZ(a), Repeats: 1, WhichBookingsToUpdate: 1,
        Notes: `Venue au box, réservée depuis l'espace client (${quand}).`, ChargeNow: false, Tentative: false,
      });
      faits.push(cle);
    } catch (e) { console.error("réservation", cle, e.message); ratés.push(cle); }
  };
  if (Number(q.chariot)) await resa("chariot", RESSOURCES.chariot, debut, fin);
  if (Number(q.quai)) await resa("quai", RESSOURCES.quai, debut, new Date(debut.getTime() + 30 * 60e3));
  return { faits, ratés, debut: isoZ(debut), fin: isoZ(fin) };
}

// ---------- Mon compte (fiche client Nexudus) ----------
const CHAMPS = {   // champ de l'espace → champ Nexudus, longueur maxi
  nom: ["FullName", 80], telephone: ["MobilePhone", 30], societe: ["CompanyName", 120], adresse: ["Address", 200], cp: ["PostCode", 12], ville: ["CityName", 80],
  factNom: ["BillingName", 120], factEmail: ["BillingEmail", 160], tva: ["TaxIDNumber", 40],
};
const PREFS = { avisFacture: "NotifyOnNewInvoice", avisPaiement: "NotifyOnNewPayment", avisEchec: "NotifyOnFailedPayment" };
function profil(c) {
  const p = { email: c.Email, depuis: z(c.RegistrationDate || c.CreatedOn), reference: c.Id, paiement: c.CardNumber ? `Carte ${c.CardNumber}` : c.EnableGoCardlessPayments ? "Prélèvement SEPA" : null };
  for (const [k, [n]] of Object.entries(CHAMPS)) p[k] = c[n] || "";
  for (const [k, n] of Object.entries(PREFS)) p[k] = !!c[n];
  return p;
}

// ---------- FAQ (articles de la localisation dans Nexudus, ceux du portail et de l'IA) ----------
let faqCache = null, faqT = 0;
async function faq(env) {
  if (faqCache && Date.now() - faqT < 5 * 60e3) return faqCache;
  const ordreGroupes = ["Accès au centre", "Mon box", "Venue et services", "Facturation et contrat"];
  const rang = g => { const i = ordreGroupes.indexOf(g); return i < 0 ? 99 : i; };
  faqCache = (await liste(env, "/content/faqarticles", `FaqArticle_Business=${CFG.business}`, 1))
    .filter(a => Number(a.BusinessId) === CFG.business && a.Active !== false)
    .sort((a, b) => rang(a.GroupName) - rang(b.GroupName) || (a.DisplayOrder || 0) - (b.DisplayOrder || 0))
    .map(a => ({ groupe: a.GroupName || "Questions", question: a.Title, reponse: a.FullText || a.SummaryText || "" }));
  faqT = Date.now();
  return faqCache;
}

// ---------- Helpdesk ----------
async function tickets(env, id) {
  const l = ((await lire(env, `/support/helpdeskmessages?HelpDeskMessage_Coworker=${id.client}&orderBy=CreatedOn&dir=1&size=8`)).Records || [])
    .filter(t => Number(t.CoworkerId) === id.client && Number(t.BusinessId) === CFG.business);
  const res = [];
  for (const t of l) {
    const com = ((await lire(env, `/support/helpdeskcomments?HelpDeskComment_HelpDeskMessage=${t.Id}&orderBy=CreatedOn&dir=0&size=30`).catch(() => ({ Records: [] }))).Records || [])
      .filter(c => Number(c.HelpDeskMessageId) === t.Id && !c.Internal);
    res.push({
      id: t.Id, sujet: t.Subject, departement: t.HelpDeskDepartmentName, ferme: !!t.Closed, date: z(t.CreatedOn),
      fil: [{ moi: true, texte: t.MessageText, date: z(t.CreatedOn) }, ...com.map(c => ({ moi: Number(c.CoworkerId) === id.client, auteur: c.CoworkerFullName, texte: c.MessageText, date: z(c.CreatedOn) }))],
    });
  }
  return res;
}

export async function onRequestGet({ request, env }) {
  if (!pret(env)) return err(503, "L'espace client n'est pas encore relié à Nexudus.");
  const id = await qui(request, env);
  if (!id) return json(401, { ok: false, connexion: true, erreur: "Connectez-vous pour voir votre espace." });
  if (new URL(request.url).searchParams.has("compte")) {
    try { return json(200, { ok: true, demo: id.demo, compte: profil(await lire(env, `/spaces/coworkers/${id.client}`)) }); }
    catch (e) { console.error("compte", e.message); return err(502, "Nexudus ne répond pas pour le moment."); }
  }
  if (new URL(request.url).searchParams.has("aide")) {
    try { return json(200, { ok: true, departements: AIDE, faq: await faq(env), tickets: await tickets(env, id) }); }
    catch (e) { console.error("aide", e.message); return err(502, "Le helpdesk ne répond pas pour le moment."); }
  }
  try { return json(200, await etat(env, id)); }
  catch (e) { console.error("espace", e.message); return err(502, "Nexudus ne répond pas pour le moment. Réessayez dans un instant."); }
}

export async function onRequestPost({ request, env }) {
  if (!pret(env)) return err(503, "L'espace client n'est pas encore relié à Nexudus.");
  if (limite(request, "espace", 30, 10 * 60e3)) return err(429, "Trop d'actions d'un coup. Patientez quelques minutes.");
  let d; try { d = await request.json(); } catch { return err(400, "Demande illisible."); }
  const id = await qui(request, env);
  if (!id) return json(401, { ok: false, connexion: true, erreur: "Connectez-vous pour continuer." });
  try {
    if (d.action === "ouvrir") {
      const maintenant = new Date();
      await nx(env, "POST", "/spaces/checkins", { CoworkerId: id.client, BusinessId: CFG.business, FromTime: isoZ(maintenant), ToTime: isoZ(new Date(maintenant.getTime() + 15 * 60e3)) });
      return json(200, { ok: true, quand: isoZ(maintenant) });
    }
    if (d.action === "venue") return json(200, { ok: true, ...(await venue(env, id, d)) });
    if (d.action === "demande") {
      const e = await etat(env, id);
      if (d.sujet === "agrandir" && e.plusGrand) {
        await carteCrm(env, id, `Agrandir : box ${e.box.nom} → ${e.plusGrand.nom}`, [`Demande faite depuis l'espace client.`, `Box actuel ${e.box.nom} (${e.box.formule}). Box proposé : ${e.plusGrand.nom}, ${e.plusGrand.prix} € par mois (+ ${e.plusGrand.ecart} €).`, `Déménagement des affaires par l'équipe à planifier.`].join("\n"));
        return json(200, { ok: true });
      }
      if (d.sujet === "assurance") {
        const cible = e.assurances.find(a => a.id === Number(d.assurance)) || e.assurances[e.assurances.length - 1];
        await carteCrm(env, id, `Assurance : passer à ${cible.nom}`, [`Demande faite depuis l'espace client.`, `Assurance actuelle : ${e.assurance ? e.assurance.nom : "aucune"}.`, `Souhaitée : ${cible.nom}, ${cible.prix} € par mois. À ajouter au contrat ${e.contrat.id}.`].join("\n"));
        return json(200, { ok: true });
      }
      return err(400, "Demande inconnue.");
    }
    if (d.action === "preavis") {
      const ct = await lire(env, `/billing/coworkercontracts/${id.contrat}`);
      const fin = new Date(Date.now() + (ct.CancellationLimitDays ?? 15) * 864e5);
      const finJour = isoZ(new Date(Date.UTC(fin.getUTCFullYear(), fin.getUTCMonth(), fin.getUTCDate())));
      await carteCrm(env, id, `Préavis : box ${String(ct.FloorPlanDeskNames || "").split(/[,;]/)[0]}`, `Préavis donné depuis l'espace client. Fin souhaitée le ${finJour.slice(0, 10).split("-").reverse().join("/")}.${id.demo ? "\n(Client de démonstration : contrat laissé tel quel.)" : ""}`);
      if (!id.demo) await nx(env, "PUT", "/billing/coworkercontracts", { ...ct, CancellationDate: finJour });
      return json(200, { ok: true, fin: finJour, applique: !id.demo });
    }
    if (d.action === "compte") {
      const c = await lire(env, `/spaces/coworkers/${id.client}`);
      const maj = {};
      for (const [k, [n, max]] of Object.entries(CHAMPS)) if (k in (d.champs || {})) maj[n] = String(d.champs[k] ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max) || null;
      for (const [k, n] of Object.entries(PREFS)) if (k in (d.champs || {})) maj[n] = !!d.champs[k];
      if ("FullName" in maj && (!maj.FullName || maj.FullName.length < 2)) return err(400, "Indiquez votre nom.");
      if (maj.BillingEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(maj.BillingEmail)) return err(400, "L'e-mail de facturation n'est pas valide.");
      // Mise à jour complète (PUT) à partir de la fiche relue, sans renvoyer les champs masqués par Nexudus.
      const { AccessPincode, Password, ...fiche } = c;
      await nx(env, "PUT", "/spaces/coworkers", { ...fiche, ...maj });
      return json(200, { ok: true, compte: profil({ ...c, ...maj }) });
    }
    if (d.action === "motdepasse") {
      if (id.demo) return err(400, "Le compte de démonstration n'a pas de mot de passe. Connectez-vous avec votre propre compte pour essayer.");
      const c = await lire(env, `/spaces/coworkers/${id.client}`);
      const r = await fetch("https://spaces.nexudus.com/api/sys/users/startPasswordReset", { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify({ email: c.Email, businessId: CFG.business }) });
      if (!r.ok) { console.error("reset", r.status, (await r.text()).slice(0, 200)); return err(502, "Nexudus n'a pas pu envoyer l'e-mail. Réessayez dans un instant."); }
      return json(200, { ok: true, email: c.Email });
    }
    if (d.action === "ticket") {
      const dep = AIDE.find(x => x.id === Number(d.departement));
      const sujet = String(d.sujet || "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 120);
      const message = String(d.message || "").replace(/[\u0000-\u0008\u000b-\u001f]/g, " ").trim().slice(0, 2000);
      if (!dep || sujet.length < 3 || message.length < 5) return err(400, "Choisissez un sujet et décrivez votre demande.");
      const r = await nx(env, "POST", "/support/helpdeskmessages", { BusinessId: CFG.business, CoworkerId: id.client, HelpDeskDepartmentId: dep.id, Subject: sujet, MessageText: message, Priority: 2 });
      return json(200, { ok: true, id: r.Value && r.Value.Id });
    }
    if (d.action === "repondre") {
      const t = await lire(env, `/support/helpdeskmessages/${Number(d.ticket)}`);
      if (Number(t.CoworkerId) !== id.client) return err(403, "Ce ticket n'est pas le vôtre.");
      const message = String(d.message || "").trim().slice(0, 2000);
      if (message.length < 2) return err(400, "Écrivez votre réponse.");
      await nx(env, "POST", "/support/helpdeskcomments", { HelpDeskMessageId: t.Id, CoworkerId: id.client, MessageText: message, Internal: false });
      return json(200, { ok: true });
    }
    return err(400, "Action inconnue.");
  } catch (e) {
    console.error("espace", d.action, e.message);
    return err(e.public ? 400 : 502, e.public ? e.message : "Nexudus n'a pas pu enregistrer l'action. Réessayez dans un instant.");
  }
}
