// /api/espace : l'espace client StockBox, lu et écrit en direct dans Nexudus.
// Qui est le client ? Le cookie signé sb_client, posé par /api/reserver après une réservation ou par /api/connexion.
//   GET                         → box, contrat, assurance, factures, dernier passage, prochaine venue
//   POST { action: "ouvrir" }   → passage (check-in) enregistré sur la fiche du client
//   POST { action: "venue" }    → produits vendus (facturés) + chariot et quai réservés sur le créneau
//   POST { action: "demande" }  → carte dans le CRM (agrandir le box, ajuster l'assurance)
//   POST { action: "preavis" }  → date de fin posée sur le contrat (sur le client de démo : carte CRM seulement)
import { qui } from "../../lib/client.js";
import { lister as listerInv, ajouter as ajouterInv, retirer as retirerInv, photo as photoInv } from "../../lib/inventaire.js";
import { annonces } from "../../lib/annonces.js";
import { signalerPanne, colis, retirerColis, acces, donnerAcces } from "../../lib/site.js";
import { dossier, ranger, lireMandat, ibanValide, signerMandat } from "../../lib/dossier.js";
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
const CRENEAUX = [[6, 8], [8, 10], [10, 12], [12, 14], [14, 16], [16, 18], [18, 20], [20, 22]];   // heure de Paris, horaires d'accès 6h-22h
// Cloudflare remplace les réponses 502 par sa propre page d'erreur : les erreurs serveur partent en 200 avec ok:false.
const err = (s, m, detail) => json(s >= 500 ? 200 : s, { ok: false, erreur: m, statut: s, ...(detail ? { detail: String(detail).slice(0, 300) } : {}) });
const z = s => (s && !/Z$/.test(s) ? s + "Z" : s);
const fin4 = v => (String(v || "").match(/(\d{4})\D*$/) || [])[1] || null;   // 4 derniers chiffres seulement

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

// Cellule de parc d'activités rattachée à un contrat : unité « A<n> » du plan Nexudus « Parc d'activités »,
// ou, à défaut d'unité, « Cellule A12 » dans la note du contrat.
const RE_CELLULE = /^A\d+$/i;
function celluleDe(ct) {
  const nom = String(ct.FloorPlanDeskNames || "").split(/[,;]/)[0].trim();
  if (RE_CELLULE.test(nom)) return nom.toUpperCase();
  return !nom ? (String(ct.Notes || "").match(/Cellule\s+([A-Z]?\d+)/i) || [])[1] || null : null;
}

// Box du contrat : son nom et l'id de l'unité du plan Nexudus.
async function boxDuContrat(env, id) {
  const [ct, cat] = await Promise.all([lire(env, `/billing/coworkercontracts/${id.contrat}`), catalogue(env)]);
  if (Number(ct.CoworkerId) !== id.client) throw new Error("Contrat sans rapport avec ce client.");
  const nom = String(ct.FloorPlanDeskNames || "").split(/[,;]/)[0].trim();
  const cellule = celluleDe(ct);
  if (cellule) return { boxId: null, nom: cellule, pro: true };
  const u = Object.values(cat.etages).flat().find(x => x.nom === nom);
  if (!u) throw pub(409, "Aucun box n'est rattaché à ce contrat.");
  return { boxId: u.id, nom };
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
  // Locataire de parc d'activités (contrat sans unité du plan) : la cellule et le bail sont décrits dans la note du contrat,
  // par ex. « Cellule A12 · 160 m² · bail commercial 3-6-9 · charges 290 € HT/mois · dépôt de garantie 6 810 € ».
  const note = String(ct.Notes || "");
  const num = re => { const m = note.match(re); return m ? Number(m[1].replace(/\s|\u202f|\u00a0/g, "")) : null; };
  const celluleNom = celluleDe(ct);
  const pro = celluleNom ? {
    cellule: celluleNom, surface: Number(ct.DeskSize) || num(/(\d+)\s*m²/), bail: (note.match(/bail commercial\s+([\d-]+)/i) || [])[1] || null,
    charges: num(/charges\s+([\d\s\u202f\u00a0]+)\s*€/i), depot: num(/dépôt de garantie\s+([\d\s\u202f\u00a0]+)\s*€/i),
    societe: cw.CompanyName || cw.BillingName || null, tva: cw.TaxIDNumber || null, activite: cw.BusinessArea || null,
  } : null;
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
  const passages = (await lire(env, `/spaces/checkins?Checkin_Coworker=${id.client}&orderBy=FromTime&dir=1&size=8`).catch(() => ({ Records: [] }))).Records || [];
  const resas = (await lire(env, `/spaces/bookings?Booking_Coworker=${id.client}&from_Booking_FromTime=${isoZ(new Date())}&orderBy=FromTime&dir=0&size=10`).catch(() => ({ Records: [] }))).Records || [];
  const achats = (await lire(env, `/billing/coworkerproducts?CoworkerProduct_Coworker=${id.client}&orderBy=CreatedOn&dir=1&size=20`).catch(() => ({ Records: [] }))).Records || [];
  const moyen = await moyenPaiement(env, id).catch(() => null);
  const msgs = (await lire(env, `/support/helpdeskmessages?HelpDeskMessage_Coworker=${id.client}&orderBy=CreatedOn&dir=1&size=10`).catch(() => ({ Records: [] }))).Records || [];
  const pv = msgs.find(m => Number(m.CoworkerId) === id.client && Number(m.BusinessId) === CFG.business && !m.Closed && /^Préavis/i.test(m.Subject || ""));
  const pvFin = pv && (String(pv.Subject).match(/(\d{2})\/(\d{2})\/(\d{4})/) || null);
  const venueIds = new Set(Object.values(VENUE));
  const venueAVenir = resas.filter(r => Object.values(RESSOURCES).includes(Number(r.ResourceId)) && new Date(z(r.FromTime)) > new Date())[0] || null;

  return {
    ok: true, demo: id.demo, maj: new Date().toISOString(),
    client: { prenom: String(cw.FullName || "").split(" ")[0], nom: cw.FullName, email: id.demo ? null : cw.Email },
    pro,
    box: pro ? { nom: pro.cellule, etage: null, etageNom: null, taille: pro.surface, formule: ct.TariffName } : { nom: nomBox, etage, etageNom: etage != null ? ETAGES[etage].nom : null, taille, formule: formule ? formule.nom : ct.TariffName },
    contrat: {
      id: ct.Id, debut: z(ct.StartDate), prix: Number(ct.PriceWithProducts ?? ct.TariffPrice ?? 0) + (pro && pro.charges || 0), loyer: Number(ct.TariffPrice || (formule && formule.prix) || 0),
      prochaineEcheance: prochaine(z(ct.RenewalDate || ct.InvoicedPeriod), ct.BillingDay), fin: z(ct.CancellationDate), preavisJours: ct.CancellationLimitDays ?? 15,
    },
    assurance: assurance ? { nom: assurance.nom, prix: assurance.prix } : null,
    assurances: cat.produits.assurances,
    plusGrand: pro ? null : plusGrand,
    factures: factures.filter(f => !f.Void && !f.Draft).map(f => ({ id: f.Id, numero: f.InvoiceNumber, date: z(f.CreatedOn), echeance: z(f.DueDate), total: Number(f.TotalAmount ?? f.Total ?? 0), du: Number(f.DueAmount ?? (f.Paid ? 0 : f.TotalAmount) ?? 0), payee: !!f.Paid })),
    moyen,
    preavis: pv ? { demande: z(pv.CreatedOn), fin: pvFin ? `${pvFin[3]}-${pvFin[2]}-${pvFin[1]}T12:00:00Z` : null } : null,
    portailFactures: PORTAIL_FACTURES, codePortail: CODE_PORTAIL,
    dernierPassage: passages[0] ? z(passages[0].FromTime) : null,
    passages: passages.filter(p => Number(p.CoworkerId) === id.client).map(p => z(p.FromTime)),
    prochaineVenue: venueAVenir ? { debut: z(venueAVenir.FromTime), fin: z(venueAVenir.ToTime) } : null,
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
  if (debut <= new Date()) throw Object.assign(new Error("Ce créneau a déjà commencé : le matériel ne pourrait pas être prêt. Choisissez le suivant."), { public: true });
  if (debut > new Date(Date.now() + 31 * 864e5)) throw Object.assign(new Error("Choisissez un créneau dans les 30 prochains jours."), { public: true });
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
  const p = { email: c.Email, depuis: z(c.RegistrationDate || c.CreatedOn), reference: c.Id, paiement: c.CardNumber ? `Carte •••• ${fin4(c.CardNumber) || ""}`.trim() : c.EnableGoCardlessPayments ? "Prélèvement SEPA" : null };
  for (const [k, [n]] of Object.entries(CHAMPS)) p[k] = c[n] || "";
  for (const [k, n] of Object.entries(PREFS)) p[k] = !!c[n];
  return p;
}

// ---------- Historique (tout ce que Nexudus sait du client, du plus récent au plus ancien) ----------
async function historique(env, id) {
  const ev = [];
  const recs = async chemin => ((await lire(env, chemin).catch(() => ({ Records: [] }))).Records || []);
  const contrats = (await liste(env, "/billing/coworkercontracts", `CoworkerContract_Coworker=${id.client}`, 1).catch(() => []))
    .filter(c => Number(c.CoworkerId) === id.client && Number(c.IssuedById) === CFG.business);
  for (const c of contrats) {
    const box = String(c.FloorPlanDeskNames || "").split(/[,;]/)[0].trim();
    ev.push({ type: "contrat", date: z(c.StartDate), titre: `Début du contrat ${c.TariffName}${box ? ` · box ${box}` : ""}`, detail: `${Number(c.TariffPrice || 0)} € par mois, sans engagement` });
    if (c.CancellationDate) ev.push({ type: "fin", date: z(c.CancellationDate), titre: `Fin du contrat ${c.TariffName}${box ? ` · box ${box}` : ""}`, detail: new Date(z(c.CancellationDate)) > new Date() ? "Préavis donné" : "Contrat terminé" });
  }
  const assur = await recs(`/billing/contractproducts?ContractProduct_CoworkerContract=${id.contrat}&size=10`);
  for (const a of assur.filter(x => Number(x.CoworkerContractId) === id.contrat)) ev.push({ type: "assurance", date: z(a.CreatedOn), titre: `Souscription : ${a.ProductName}`, detail: "Ajoutée au loyer mensuel" });
  for (const f of await recs(`/billing/coworkerinvoices?CoworkerInvoice_Coworker=${id.client}&orderBy=CreatedOn&dir=1&size=12`)) if (Number(f.CoworkerId) === id.client)
    ev.push({ type: "facture", date: z(f.CreatedOn), titre: `Facture ${f.InvoiceNumber}`, detail: `${Number(f.TotalAmount || 0)} € · ${f.Paid ? "payée" : "à payer"}` });
  for (const a of await recs(`/billing/coworkerproducts?CoworkerProduct_Coworker=${id.client}&orderBy=CreatedOn&dir=1&size=15`)) if (Number(a.CoworkerId) === id.client)
    ev.push({ type: "achat", date: z(a.SaleDate || a.CreatedOn), titre: `${a.Quantity > 1 ? a.Quantity + " × " : ""}${a.ProductName}`, detail: a.Invoiced ? "Facturé" : "Sur la prochaine facture" });
  for (const r of await recs(`/spaces/bookings?Booking_Coworker=${id.client}&orderBy=FromTime&dir=1&size=15`)) if (Number(r.CoworkerId) === id.client)
    ev.push({ type: "reservation", date: z(r.FromTime), titre: `Réservation : ${r.ResourceName}`, detail: new Date(z(r.FromTime)) > new Date() ? "À venir" : "Passée" });
  for (const c of await recs(`/spaces/checkins?Checkin_Coworker=${id.client}&orderBy=FromTime&dir=1&size=15`)) if (Number(c.CoworkerId) === id.client)
    ev.push({ type: "passage", date: z(c.FromTime), titre: "Passage au portail", detail: "Portail ouvert" });
  for (const t of await recs(`/support/helpdeskmessages?HelpDeskMessage_Coworker=${id.client}&orderBy=CreatedOn&dir=1&size=10`)) if (Number(t.CoworkerId) === id.client && Number(t.BusinessId) === CFG.business)
    ev.push({ type: "demande", date: z(t.CreatedOn), titre: `Demande : ${t.Subject}`, detail: t.Closed ? "Résolue" : "En cours" });
  return ev.filter(e => e.date).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 60);
}

// ---------- Documents (page imprimable, à enregistrer en PDF) ----------
const echap = t => String(t ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const dateFr = d => d ? new Date(d).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris" }) : "—";
export async function document(env, id, quoi, fid) {
  const [e, c] = [await etat(env, id), await lire(env, `/spaces/coworkers/${id.client}`)];
  const adresse = [c.Address, [c.PostCode, c.CityName].filter(Boolean).join(" ")].filter(Boolean).join(", ") || "Adresse non renseignée";
  const ref = `SBX-${e.contrat.id}`;
  let titre, corps;
  if (quoi === "assurance") {
    if (!e.assurance) return null;
    const plafond = (e.assurance.nom.match(/([\d\s ]+)\s*€/) || [])[1]?.trim() || "—";
    titre = "Attestation d'assurance";
    corps = `<p class="ent">Garantie Contenu Box+ · Police n° ${ref}-A</p>
<p>La société <b>Mutuelle des Entrepôts</b>, assureur partenaire de StockBox, atteste que :</p>
<table><tr><th>Assuré</th><td>${echap(c.FullName)}<br>${echap(adresse)}</td></tr>
<tr><th>Lieu de stockage</th><td>StockBox Saint-Ouen, 14 passage des Malles, 93400 Saint-Ouen<br>Box ${echap(e.box.nom)} · ${echap(e.box.etageNom)} · ${echap(e.box.formule)}</td></tr>
<tr><th>Formule</th><td>${echap(e.assurance.nom)} · ${e.assurance.prix} € par mois</td></tr>
<tr><th>Plafond par sinistre</th><td>${echap(plafond)} €</td></tr>
<tr><th>Garanties</th><td>Vol avec effraction, incendie et explosion, dégâts des eaux, catastrophes naturelles, bris accidentel lors de la manutention par l'équipe StockBox</td></tr>
<tr><th>Franchise</th><td>150 € par sinistre</td></tr>
<tr><th>Prise d'effet</th><td>${dateFr(e.contrat.debut)}, reconduite chaque mois avec le contrat de location</td></tr></table>
<p class="petit">Exclusions principales : biens interdits au règlement intérieur, espèces et titres, bijoux au-delà de 1 500 €, dommages dus à une humidité préexistante. En cas de sinistre, déclarez-le dans les 5 jours ouvrés depuis « Aide et demandes ».</p>`;
  } else if (quoi === "facture") {
    const f = await lire(env, `/billing/coworkerinvoices/${Number(fid)}`).catch(() => null);
    if (!f || Number(f.CoworkerId) !== id.client) return null;
    const lignes = String(f.Description || "").replace(/<small>.*?<\/small>/gi, "").replace(/<[^>]+>/g, "").split(/,\s*(?=[A-ZÉ])/).map(x => x.trim()).filter(Boolean);
    titre = `Facture ${echap(f.InvoiceNumber)}`;
    corps = `<p class="ent">Copie de la facture émise par Nexudus pour StockBox · ${f.Paid ? "payée" : "à régler"}</p>
<table><tr><th>Client</th><td>${echap(f.BillToName || c.FullName)}</td></tr>
<tr><th>Période</th><td>Du ${dateFr(z(f.InvoiceFromDate))} au ${dateFr(z(f.InvoiceToDate))}</td></tr>
<tr><th>Détail</th><td>${lignes.map(echap).join("<br>") || "—"}</td></tr>
<tr><th>Montant</th><td>${Number(f.TotalAmount || 0)} €${Number(f.TaxAmount) ? ` dont ${Number(f.TaxAmount)} € de TVA` : ""}</td></tr>
<tr><th>Déjà réglé</th><td>${Number(f.PaidAmount || 0)} €</td></tr>
<tr><th>Reste à régler</th><td><b>${Number(f.DueAmount ?? 0)} €</b>${f.Paid ? "" : ` · échéance le ${dateFr(z(f.DueDate))}`}</td></tr></table>
<p class="petit">Facture originale et paiement en ligne : portail membre StockBox, rubrique Factures.</p>`;
  } else if (e.pro) {
    // Locataire du parc d'activités : bail commercial (extrait) reconstitué depuis le contrat et la fiche Nexudus.
    const p = e.pro, annuel = e.contrat.loyer * 12, eu = n => n == null ? "—" : `${Number(n).toLocaleString("fr-FR")} € HT`;
    titre = "Bail commercial · extrait";
    corps = `<p class="ent">Bail n° ${ref} · cellule ${echap(p.cellule)}</p>
<table><tr><th>Bailleur</th><td>StockBox Parc d'activités, 14 passage des Malles, 93400 Saint-Ouen</td></tr>
<tr><th>Preneur</th><td>${echap(p.societe || c.FullName)}${p.tva ? ` · TVA ${echap(p.tva)}` : ""}<br>représentée par ${echap(c.FullName)}${c.Position ? `, ${echap(c.Position.toLowerCase())}` : ""}</td></tr>
<tr><th>Locaux</th><td>Cellule ${echap(p.cellule)} · ${p.surface} m² (atelier en rez-de-chaussée, bureaux en mezzanine) · porte sectionnelle sur quai</td></tr>
<tr><th>Destination</th><td>${echap(p.activite || "Activité artisanale")}, stockage et bureaux d'accompagnement</td></tr>
<tr><th>Durée</th><td>Bail commercial ${echap(p.bail || "3-6-9")} : neuf ans à compter du ${dateFr(e.contrat.debut)}, résiliable par le preneur à chaque période triennale avec six mois de préavis</td></tr>
<tr><th>Loyer</th><td>${eu(annuel)} par an, soit ${eu(e.contrat.loyer)} par mois, payable mensuellement à terme à échoir</td></tr>
<tr><th>Charges</th><td>Provision de ${eu(p.charges)} par mois (entretien des parties communes, voirie, éclairage, contrôle d'accès), régularisée chaque année</td></tr>
<tr><th>Indexation</th><td>Annuelle, sur l'indice des loyers des activités tertiaires (ILAT)</td></tr>
<tr><th>Dépôt de garantie</th><td>${eu(p.depot)}, soit trois mois de loyer</td></tr></table>
<p class="petit">Extrait établi à partir du bail enregistré dans Nexudus. L'exemplaire signé fait foi.</p>`;
  } else {
    titre = "Contrat de location de box";
    corps = `<p class="ent">Contrat n° ${ref}</p>
<table><tr><th>Bailleur</th><td>StockBox Saint-Ouen, 14 passage des Malles, 93400 Saint-Ouen</td></tr>
<tr><th>Locataire</th><td>${echap(c.FullName)}${c.CompanyName ? `, ${echap(c.CompanyName)}` : ""}<br>${echap(adresse)}<br>${echap(c.Email)}</td></tr>
<tr><th>Box loué</th><td>Box ${echap(e.box.nom)} · ${echap(e.box.etageNom)} · ${echap(e.box.formule)}</td></tr>
<tr><th>Prix mensuel</th><td>${e.contrat.prix} € par mois${e.assurance ? ` (${e.contrat.loyer} € de loyer + ${e.assurance.prix} € pour ${echap(e.assurance.nom)})` : ""}</td></tr>
<tr><th>Prise d'effet</th><td>${dateFr(e.contrat.debut)}</td></tr>
<tr><th>Durée</th><td>Au mois, sans engagement. Préavis de ${e.contrat.preavisJours} jours.${e.contrat.fin ? ` Fin prévue le ${dateFr(e.contrat.fin)}.` : ""}</td></tr>
<tr><th>Accès</th><td>Tous les jours de 6h à 22h avec un code personnel</td></tr>
<tr><th>Paiement</th><td>Mensuel, par prélèvement automatique à la date anniversaire</td></tr></table>
<p class="petit">Le locataire s'engage à ne stocker aucun bien interdit (produits dangereux ou inflammables, denrées périssables, armes, animaux) et à fermer son box avec son propre cadenas. Contrat enregistré dans Nexudus le ${dateFr(e.contrat.debut)}.</p>`;
  }
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${titre} · StockBox</title><meta name="robots" content="noindex">
<style>body{margin:0;background:#eef0ec;font:15px/1.55 system-ui,sans-serif;color:#13241E}.f{max-width:760px;margin:24px auto;background:#fff;padding:48px 56px;position:relative;overflow:hidden;box-shadow:0 20px 50px rgba(0,0,0,.08)}
.f::after{content:"DOCUMENT DE DÉMONSTRATION";position:absolute;top:44%;left:-10%;width:120%;text-align:center;transform:rotate(-24deg);font:700 54px system-ui;color:rgba(242,140,40,.13);pointer-events:none}
h1{font-size:28px;margin:18px 0 4px;letter-spacing:-.02em}.ent{color:#5D6B65;margin:0 0 22px}table{width:100%;border-collapse:collapse;margin:18px 0}th,td{text-align:left;vertical-align:top;padding:10px 12px;border-bottom:1px solid #e3e6e1}th{width:34%;color:#5D6B65;font-weight:600}
.petit{font-size:13px;color:#5D6B65}.marque{display:flex;align-items:center;gap:10px;font-weight:700;font-size:20px}.pied{margin-top:28px;font-size:12px;color:#8a958f}.imp{display:block;margin:0 auto 24px;padding:12px 22px;border:0;border-radius:999px;background:#F28C28;font-weight:600;cursor:pointer}
@media print{body{background:#fff}.f{box-shadow:none;margin:0}.imp{display:none}}@media(max-width:700px){.f{padding:28px 22px;margin:0}}</style></head>
<body><div class="f"><div class="marque"><svg width="28" height="28" viewBox="0 0 32 32"><path d="M16 3 28 9.5v13L16 29 4 22.5v-13Z" fill="#F28C28"/><path d="M16 3 28 9.5 16 16 4 9.5Z" fill="#FFB061"/><path d="M16 16v13L4 22.5v-13Z" fill="#D9741A"/></svg>StockBox</div>
<h1>${titre}</h1>${corps}<p class="pied">Fait à Saint-Ouen le ${dateFr(new Date())}. Données lues dans Nexudus. StockBox et la Mutuelle des Entrepôts sont des entreprises fictives créées pour une démonstration : ce document n'a aucune valeur.</p></div>
<button class="imp" onclick="print()">Imprimer ou enregistrer en PDF</button></body></html>`;
}

// Ouvre un fichier du dossier Nexudus. Le fichier est servi par Nexudus quand c'est possible,
// sinon le site rend le même document à partir des mêmes données Nexudus.
async function fichier(env, id, fid) {
  const f = (await dossier(env, id)).find(x => x.id === fid);
  if (!f) return new Response("Document introuvable.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
  try {
    const r = await fetch(`https://stockbox.spaces.nexudus.com/en/Content/CoworkerDataFile/${fid}`, { headers: { authorization: "Basic " + btoa(`${env.NEXUDUS_USER}:${env.NEXUDUS_PASSWORD}`) }, redirect: "follow" });
    const t = r.headers.get("content-type") || "";
    if (r.ok && /pdf|octet-stream/i.test(t)) return new Response(r.body, { headers: { "content-type": t.includes("pdf") ? "application/pdf" : t, "content-disposition": "inline", "cache-control": "no-store" } });
  } catch (e) { console.error("fichier", e.message); }
  const h = await document(env, id, f.type === "assurance" ? "assurance" : "contrat");
  return new Response(h || "Document indisponible.", { status: h ? 200 : 404, headers: { "content-type": h ? "text/html; charset=utf-8" : "text/plain; charset=utf-8", "cache-control": "no-store" } });
}

// ---------- Moyen de paiement : type et 4 derniers chiffres seulement, lus dans Nexudus ----------
const FOURNISSEURS = { 2: "Carte bancaire", 11: "Compte bancaire (ACH)", 12: "Prélèvement SEPA", 13: "Prélèvement Bacs" };
async function moyenPaiement(env, id) {
  // Prélèvement SEPA signé depuis l'espace : le mandat le plus récent du dossier client fait foi.
  const mandat = lireMandat((await dossier(env, id).catch(() => [])).find(f => f.type === "mandat"));
  if (mandat) return { type: "Prélèvement SEPA", fin: mandat.fin, rum: mandat.rum, titulaire: mandat.titulaire, signe: mandat.signe, sepa: true };
  const l = await liste(env, "/billing/coworkerpaymentmethods", `CoworkerPaymentMethod_Coworker=${id.client}`, 1).catch(() => []);
  const m = l.filter(x => Number(x.CoworkerId) === id.client && Number(x.BusinessId) === CFG.business).sort((a, b) => String(b.UpdatedOn).localeCompare(String(a.UpdatedOn)))[0];
  if (m) return { type: FOURNISSEURS[Number(m.RegularPaymentProvider)] || "Moyen enregistré", fin: fin4(m.CardNumber) || fin4(m.MandateId) };
  const c = await lire(env, `/spaces/coworkers/${id.client}`);
  if (c.CardNumber) return { type: "Carte bancaire", fin: fin4(c.CardNumber) };
  if (c.EnableGoCardlessPayments || c.StripeBacsDDEnabled) return { type: "Prélèvement SEPA", fin: fin4(c.BankAccount) };
  return null;
}
// Page « Moyens de paiement » du portail membre. Intégrable en fenêtre seulement si le portail l'autorise (en-têtes vérifiés une fois).
const PORTAIL = "https://stockbox.nexudus.site/stockbox/profile/payment-methods";
const CODE_PORTAIL = "4 82 19";   // code du portail du centre (commun à tous les locataires)
const PORTAIL_FACTURES = "https://stockbox.spaces.nexudus.com/fr/invoices";   // factures du portail membre : paiement en ligne
let portailInfo = null;
async function portail() {
  if (portailInfo) return portailInfo;
  let integrable = false;
  try {
    const r = await fetch(PORTAIL, { redirect: "follow" });
    const xfo = (r.headers.get("x-frame-options") || "").toLowerCase(), csp = (r.headers.get("content-security-policy") || "").toLowerCase();
    const fa = (csp.match(/frame-ancestors([^;]*)/) || [])[1];
    integrable = r.ok && !xfo && (!fa || /\*|stockbox\.workplay\.fr|workplay\.fr/.test(fa));
  } catch (e) { console.error("portail", e.message); }
  return (portailInfo = { url: PORTAIL, integrable });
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

export async function onRequestGet({ request, env, waitUntil }) {
  if (!pret(env)) return err(503, "L'espace client n'est pas encore relié à Nexudus.");
  const id = await qui(request, env);
  if (!id) return json(401, { ok: false, connexion: true, erreur: "Connectez-vous pour voir votre espace." });
  if (new URL(request.url).searchParams.has("compte")) {
    try { return json(200, { ok: true, demo: id.demo, compte: profil(await lire(env, `/spaces/coworkers/${id.client}`)) }); }
    catch (e) { console.error("compte", e.message); return err(502, "Nexudus ne répond pas pour le moment."); }
  }
  const q = new URL(request.url).searchParams;
  if (q.has("historique")) {
    try { return json(200, { ok: true, evenements: await historique(env, id) }); }
    catch (e) { console.error("historique", e.message); return err(502, "Nexudus ne répond pas pour le moment."); }
  }
  if (q.has("document")) {
    try {
      const h = await document(env, id, q.get("document") === "assurance" ? "assurance" : "contrat");
      if (!h) return new Response("Aucune assurance StockBox sur ce contrat.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
      return new Response(h, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } });
    } catch (e) { console.error("document", e.message); return err(502, "Document indisponible pour le moment."); }
  }
  if (q.has("photo")) {
    try {
      const b = await boxDuContrat(env, id), r = await photoInv(env, b.boxId, Number(q.get("photo")));
      if (!r) return new Response("", { status: 404 });
      return new Response(r.body, { headers: { "content-type": r.headers.get("content-type"), "cache-control": "private, max-age=3600" } });
    } catch (e) { console.error("photo", e.message); return new Response("", { status: 404 }); }
  }
  if (q.has("site")) {
    // Colis et accès ponctuels du client : deux lectures légères, chacune peut échouer sans bloquer l'autre.
    const [c, a] = await Promise.all([colis(env, id).catch(e => (console.error("colis", e.message), null)), acces(env, id).catch(e => (console.error("acces", e.message), null))]);
    return json(200, { ok: true, colis: c, acces: a, adresse: "StockBox Saint-Ouen, 14 passage des Malles, 93400 Saint-Ouen" });
  }
  if (q.has("annonces")) {
    try { return json(200, { ok: true, annonces: await annonces(env) }); }
    catch (e) { console.error("annonces", e.message); return json(200, { ok: true, annonces: [], detail: e.message }); }
  }
  if (q.has("inventaire")) {
    try { const b = await boxDuContrat(env, id); return json(200, { ok: true, box: b.nom, objets: await listerInv(env, b.boxId) }); }
    catch (e) { console.error("inventaire", e.message); return err(502, "Nexudus ne répond pas pour le moment.", e.message); }
  }
  if (q.has("dossier")) {
    try {
      const fichiers = await dossier(env, id);
      // Contrat ou attestation absents du dossier : rangés dans Nexudus après la réponse (requête à part, pour rester léger).
      const cellule = !!celluleDe(await lire(env, `/billing/coworkercontracts/${id.contrat}`).catch(() => ({ FloorPlanDeskNames: "?" })));
      if (!cellule && (!fichiers.some(f => f.type === "contrat") || !fichiers.some(f => f.type === "assurance"))) waitUntil(ranger(env, id, fichiers).catch(e => console.error("ranger", e.message)));
      return json(200, { ok: true, fichiers });
    }
    catch (e) { console.error("dossier", e.message); return err(502, "Nexudus ne répond pas pour le moment."); }
  }
  if (q.has("fichier")) return await fichier(env, id, Number(q.get("fichier")));
  if (q.has("facture")) {
    const h = await document(env, id, "facture", q.get("facture")).catch(e => { console.error("facture", e.message); return null; });
    return new Response(h || "Facture introuvable.", { status: h ? 200 : 404, headers: { "content-type": h ? "text/html; charset=utf-8" : "text/plain; charset=utf-8", "cache-control": "no-store" } });
  }
  if (q.has("paiement")) {
    try { return json(200, { ok: true, moyen: await moyenPaiement(env, id), portail: await portail() }); }
    catch (e) { console.error("paiement", e.message); return err(502, "Nexudus ne répond pas pour le moment.", e.message); }
  }
  if (new URL(request.url).searchParams.has("aide")) {
    try { return json(200, { ok: true, departements: AIDE, faq: await faq(env), tickets: await tickets(env, id) }); }
    catch (e) { console.error("aide", e.message); return err(502, "Le helpdesk ne répond pas pour le moment."); }
  }
  try { return json(200, await etat(env, id)); }
  catch (e) { console.error("espace", e.message); return err(502, "Nexudus ne répond pas pour le moment. Réessayez dans un instant.", e.message); }
}

// ---------- Atlas dans l'espace client : il voit le compte et agit dans Nexudus avec les mêmes actions que les écrans ----------
const OUTILS_CLIENT = [
  { name: "lire_compte", description: "Relit dans Nexudus le box, le contrat, l'assurance, les factures, le dernier passage et la prochaine venue du client.", input_schema: { type: "object", properties: {} } },
  { name: "lire_historique", description: "Historique complet du client dans Nexudus : contrats, assurance, factures, achats, réservations, passages, demandes.", input_schema: { type: "object", properties: {} } },
  { name: "ouvrir_box", description: "Ouvre le portail du centre pour le client (à distance) et enregistre le passage dans Nexudus. Le box, lui, est fermé par le cadenas du client : personne ne l'ouvre à distance. Seulement si le client le demande explicitement.", input_schema: { type: "object", properties: {} } },
  { name: "preparer_venue", description: "Réserve une venue : vend les produits (facturés) et réserve chariot et quai sur le créneau. Seulement après un oui explicite sur le récapitulatif et le total.", input_schema: { type: "object", properties: {
    jour: { type: "string", description: "AAAA-MM-JJ, aujourd'hui ou dans les 30 prochains jours" }, creneau: { type: "integer", enum: [0, 1, 2, 3, 4, 5, 6, 7], description: "0 = 6h-8h, 1 = 8h-10h, 2 = 10h-12h, 3 = 12h-14h, 4 = 14h-16h, 5 = 16h-18h, 6 = 18h-20h, 7 = 20h-22h (heure de Paris), pas un créneau déjà commencé ou passé" },
    articles: { type: "object", properties: { cartons: { type: "integer" }, ruban: { type: "integer" }, bulle: { type: "integer" }, van: { type: "integer" }, aide: { type: "integer" }, chariot: { type: "integer" }, quai: { type: "integer" } } } }, required: ["jour", "creneau", "articles"] } },
  { name: "demander_box_plus_grand", description: "Envoie à l'équipe (CRM Nexudus) la demande de passer au box plus grand libre. Après un oui explicite.", input_schema: { type: "object", properties: {} } },
  { name: "demander_assurance", description: "Envoie à l'équipe (CRM Nexudus) la demande de changer d'assurance. Après un oui explicite.", input_schema: { type: "object", properties: { assurance_id: { type: "integer" } }, required: ["assurance_id"] } },
  { name: "donner_preavis", description: "Donne le préavis de départ (fin du contrat dans le délai de préavis). Uniquement après une confirmation très explicite.", input_schema: { type: "object", properties: {} } },
  { name: "ouvrir_demande", description: "Ouvre un ticket dans le helpdesk Nexudus.", input_schema: { type: "object", properties: { departement: { type: "string", enum: ["acces", "box", "facturation"] }, sujet: { type: "string" }, message: { type: "string" } }, required: ["departement", "sujet", "message"] } },
  { name: "modifier_coordonnees", description: "Met à jour la fiche client Nexudus. Ne passer que les champs à changer.", input_schema: { type: "object", properties: { telephone: { type: "string" }, adresse: { type: "string" }, cp: { type: "string" }, ville: { type: "string" }, societe: { type: "string" }, factEmail: { type: "string" }, factNom: { type: "string" } } } },
  { name: "envoyer_lien_mot_de_passe", description: "Fait envoyer par Nexudus un lien pour changer de mot de passe.", input_schema: { type: "object", properties: {} } },
];
const PAGE_APRES = { ouvrir_box: "box", preparer_venue: "venues", demander_box_plus_grand: "paiements", demander_assurance: "paiements", donner_preavis: "paiements", ouvrir_demande: "aide", modifier_coordonnees: "compte" };

async function outilClient(env, id, nom, e) {
  switch (nom) {
    case "lire_compte": return await etat(env, id);
    case "lire_historique": return { evenements: (await historique(env, id)).slice(0, 30) };
    case "ouvrir_box": return await agir(env, id, { action: "ouvrir" });
    case "preparer_venue": return await agir(env, id, { action: "venue", jour: e.jour, creneau: e.creneau, articles: e.articles || {} });
    case "demander_box_plus_grand": return await agir(env, id, { action: "demande", sujet: "agrandir" });
    case "demander_assurance": return await agir(env, id, { action: "demande", sujet: "assurance", assurance: e.assurance_id });
    case "donner_preavis": return await agir(env, id, { action: "preavis" });
    case "ouvrir_demande": return await agir(env, id, { action: "ticket", departement: { acces: AIDE[0].id, box: AIDE[1].id, facturation: AIDE[2].id }[e.departement], sujet: e.sujet, message: e.message });
    case "modifier_coordonnees": return await agir(env, id, { action: "compte", champs: e || {} });
    case "envoyer_lien_mot_de_passe": return await agir(env, id, { action: "motdepasse" });
  }
  return { ok: false, erreur: "Outil inconnu." };
}

async function atlas(env, id, d, request) {
  if (!env.ANTHROPIC_API_KEY) throw pub(503, "Atlas n'est pas disponible pour le moment.");
  if (limite(request, "atlas-client", 40, 30 * 60e3)) throw pub(429, "Beaucoup de messages d'un coup : réessayez dans quelques minutes.");
  const h = (Array.isArray(d.historique) ? d.historique : []).filter(m => m && typeof m.content === "string" && m.content.trim()).slice(-16);
  const messages = h.map(m => ({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.content).slice(0, 2000) }));
  while (messages.length && messages[0].role !== "user") messages.shift();
  if (!messages.length) throw pub(400, "Message vide.");
  const [compte, questions] = [await etat(env, id), await faq(env).catch(() => [])];
  const tz = new Intl.DateTimeFormat("fr-FR", { dateStyle: "full", timeStyle: "short", timeZone: "Europe/Paris" }).format(new Date());
  const systeme = `Tu es Atlas, l'assistant de StockBox Saint-Ouen, dans l'espace client de ${compte.client.nom}. Nous sommes le ${tz} (heure de Paris).
Tu connais son compte (lu dans Nexudus) et tu peux agir pour lui avec tes outils : ouvrir le portail du centre (son box est fermé par son propre cadenas, tu ne peux pas l'ouvrir), préparer une venue (cartons, ruban, papier bulle, utilitaire, aide au chargement facturés ; chariot et quai offerts), demander un box plus grand ou une autre assurance, donner son préavis, ouvrir une demande au helpdesk, modifier ses coordonnées, envoyer un lien de mot de passe, lire son historique.
Prix des produits de venue : cartons 2,50 € pièce, ruban et marqueur 4,90 €, papier bulle 10 m 7,90 €, utilitaire 12 m³ 39 € les 3 h (1 maximum), aide au chargement 35 € l'heure, chariot et quai offerts. Créneaux de 2 h de 6h à 22h (index 0 = 6h-8h … 7 = 20h-22h), pas un créneau déjà commencé, dans les 30 jours.
Règles : ${d.langue === "en" ? "réponds en anglais britannique, ton courtois (le client utilise l'espace en anglais ; les noms de produits et la FAQ sont en français, traduis-les)" : "français, vouvoiement"}, 1 à 4 phrases, chaleureux et précis, pas d'emoji, pas de titres. Tu n'affirmes que ce qui est dans le COMPTE, la FAQ ou les résultats d'outils. Avant toute action payante, un préavis, un changement d'assurance ou de box, ou une modification de fiche : récapitule (avec le total) et attends un oui explicite. Ouvrir le portail, lire le compte ou l'historique : fais-le directement. Après une action, dis clairement ce qui a été enregistré dans Nexudus. Si un outil échoue, dis-le simplement et propose d'ouvrir une demande.${compte.pro ? `\nCe client n'est pas un particulier avec un box : c'est ${compte.pro.societe || "une entreprise"} (${compte.pro.activite || "activité artisanale"}), locataire de la cellule d'activité ${compte.pro.cellule} (${compte.pro.surface} m²) du parc d'activités, en bail commercial ${compte.pro.bail || "3-6-9"}. Parle de cellule, de bail, de loyer HT et de charges, de porte sectionnelle, de quai et de livraisons ; ne propose ni box plus grand, ni assurance du contenu, ni inventaire. Pour un problème technique, propose « Signaler un problème » ; pour un livreur ou un salarié, « Donner un accès ».` : ""}${compte.demo ? `\nC'est un compte de démonstration : tout fonctionne réellement dans Nexudus, mais le préavis n'y change pas le contrat.` : ""}
COMPTE : ${JSON.stringify({ client: compte.client.nom, box: compte.box, contrat: compte.contrat, assurance: compte.assurance, assurances_possibles: compte.assurances, box_plus_grand_libre: compte.plusGrand, factures: compte.factures, dernier_passage: compte.dernierPassage, prochaine_venue: compte.prochaineVenue })}
FAQ : ${JSON.stringify(questions.map(q => ({ q: q.question, r: String(q.reponse).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() })))}`;
  const faits = new Set();
  for (let tour = 0; tour < 6; tour++) {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST", headers: { "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: env.ANTHROPIC_MODEL || "claude-sonnet-5-5", max_tokens: 700, system: systeme, tools: OUTILS_CLIENT, messages }),
    });
    const rep = await r.json().catch(() => ({}));
    if (!r.ok) { console.error("atlas", r.status, JSON.stringify(rep).slice(0, 200)); throw pub(503, "Atlas est momentanément indisponible. Réessayez dans un instant."); }
    messages.push({ role: "assistant", content: rep.content });
    const appels = (rep.content || []).filter(b => b.type === "tool_use");
    if (rep.stop_reason !== "tool_use" || !appels.length)
      return { texte: (rep.content || []).filter(b => b.type === "text").map(b => b.text).join("\n").trim(), rafraichir: [...faits] };
    const res = [];
    for (const a of appels) {
      let out;
      try { out = await outilClient(env, id, a.name, a.input || {}); if (PAGE_APRES[a.name]) faits.add(PAGE_APRES[a.name]); }
      catch (er) { console.error("atlas outil", a.name, er.message); out = { ok: false, erreur: er.public ? er.message : "Nexudus n'a pas pu enregistrer l'action." }; }
      res.push({ type: "tool_result", tool_use_id: a.id, content: JSON.stringify(out).slice(0, 6000) });
    }
    messages.push({ role: "user", content: res });
  }
  return { texte: "C'est noté. Dites-moi si je peux faire autre chose.", rafraichir: [...faits] };
}

// Toutes les actions de l'espace client, partagées par les écrans et par Atlas.
const pub = (statut, message) => Object.assign(new Error(message), { public: true, statut });
async function agir(env, id, d) {
  if (d.action === "ouvrir") {
    const maintenant = new Date();
    await nx(env, "POST", "/spaces/checkins", { CoworkerId: id.client, BusinessId: CFG.business, FromTime: isoZ(maintenant), ToTime: isoZ(new Date(maintenant.getTime() + 15 * 60e3)) });
    return { quand: isoZ(maintenant) };
  }
  if (d.action === "venue") return { ...(await venue(env, id, d)) };
  if (d.action === "demande") {
    const e = await etat(env, id);
    if (d.sujet === "agrandir" && e.plusGrand) {
      await carteCrm(env, id, `Agrandir : box ${e.box.nom} → ${e.plusGrand.nom}`, [`Demande faite depuis l'espace client.`, `Box actuel ${e.box.nom} (${e.box.formule}). Box proposé : ${e.plusGrand.nom}, ${e.plusGrand.prix} € par mois (+ ${e.plusGrand.ecart} €).`, `Déménagement des affaires par l'équipe à planifier.`].join("\n"));
      return {  };
    }
    if (d.sujet === "assurance") {
      const cible = e.assurances.find(a => a.id === Number(d.assurance)) || e.assurances[e.assurances.length - 1];
      await carteCrm(env, id, `Assurance : passer à ${cible.nom}`, [`Demande faite depuis l'espace client.`, `Assurance actuelle : ${e.assurance ? e.assurance.nom : "aucune"}.`, `Souhaitée : ${cible.nom}, ${cible.prix} € par mois. À ajouter au contrat ${e.contrat.id}.`].join("\n"));
      return {  };
    }
    throw pub(400, "Demande inconnue.");
  }
  if (d.action === "preavis") {
    const ct = await lire(env, `/billing/coworkercontracts/${id.contrat}`);
    const jours = ct.CancellationLimitDays ?? 15;
    const fin = new Date(Date.now() + jours * 864e5);
    const finFr = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit", year: "numeric" }).format(fin);
    const box = String(ct.FloorPlanDeskNames || "").split(/[,;]/)[0];
    await nx(env, "POST", "/support/helpdeskmessages", {
      BusinessId: CFG.business, CoworkerId: id.client, HelpDeskDepartmentId: AIDE[1].id, Priority: 2,
      Subject: `Préavis · box ${box} · fin le ${finFr}`,
      MessageText: `Je donne mon préavis de ${jours} jours pour le box ${box}. Dernier jour souhaité : ${finFr}. Merci de me confirmer la date de fin et le rendez-vous de restitution.${id.demo ? "\n(Compte de démonstration.)" : ""}`,
    });
    const [jj, mm, aaaa] = finFr.split("/");
    return { fin: `${aaaa}-${mm}-${jj}T12:00:00Z` };
  }
  if (d.action === "panne") {
    const b = await boxDuContrat(env, id);
    return await signalerPanne(env, id, d, b.nom, b.pro ? "cellule" : "box");
  }
  if (d.action === "colis-retire") { await retirerColis(env, id, Number(d.colis)); return {}; }
  if (d.action === "acces") return { acces: await donnerAcces(env, id, d) };
  if (d.action === "autoriser") {
    const nom = String(d.nom || "").replace(/[\u0000-\u001f<>]/g, " ").trim().slice(0, 80), contact = String(d.contact || "").trim().slice(0, 120);
    if (nom.length < 2) throw pub(400, "Indiquez le nom de la personne.");
    const b = await boxDuContrat(env, id);
    await nx(env, "POST", "/support/helpdeskmessages", { BusinessId: CFG.business, CoworkerId: id.client, HelpDeskDepartmentId: AIDE[0].id, Priority: 2,
      Subject: `Personne autorisée · ${nom} · ${b.pro ? "cellule" : "box"} ${b.nom}`, MessageText: `Demande faite depuis l'espace client.\nAjouter ${nom}${contact ? " (" + contact + ")" : ""} comme personne autorisée pour ${b.pro ? "la cellule" : "le box"} ${b.nom} : accès permanent au portail${b.pro ? " et badge" : ""}.` });
    return {};
  }
  if (d.action === "inventaire-ajout") {
    const nom = String(d.nom || "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);
    if (nom.length < 2) throw pub(400, "Indiquez l'objet à ajouter.");
    const b = await boxDuContrat(env, id);
    if ((await listerInv(env, b.boxId)).length >= 40) throw pub(400, "L'inventaire de ce box compte déjà 40 objets.");
    const v = d.valeur === "" || d.valeur == null ? null : Math.round(Number(String(d.valeur).replace(",", ".")));
    if (v != null && !(v >= 0 && v <= 1e6)) throw pub(400, "Indiquez une valeur estimée en euros, sans décimales.");
    const ph = typeof d.photo === "string" && /^data:image\/(jpeg|png|webp);base64,/.test(d.photo) && d.photo.length < 900e3 ? d.photo : null;
    return { objet: await ajouterInv(env, id, b.boxId, b.nom, nom, v, ph) };
  }
  if (d.action === "inventaire-retrait") {
    const b = await boxDuContrat(env, id);
    await retirerInv(env, b.boxId, Number(d.objet));
    return {};
  }
  if (d.action === "sepa") {
    const titulaire = String(d.titulaire || "").replace(/[\u0000-\u001f·]/g, " ").trim().slice(0, 70);
    const iban = ibanValide(d.iban);
    if (titulaire.length < 2) throw pub(400, "Indiquez le titulaire du compte.");
    if (!iban) throw pub(400, "Cet IBAN n'est pas valide. Vérifiez-le sur votre RIB.");
    if (d.accord !== true) throw pub(400, "Cochez l'autorisation de prélèvement pour signer le mandat.");
    return { moyen: { ...(await signerMandat(env, id, titulaire, iban)), sepa: true } };
  }
  if (d.action === "compte") {
    const c = await lire(env, `/spaces/coworkers/${id.client}`);
    const maj = {};
    for (const [k, [n, max]] of Object.entries(CHAMPS)) if (k in (d.champs || {})) maj[n] = String(d.champs[k] ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max) || null;
    for (const [k, n] of Object.entries(PREFS)) if (k in (d.champs || {})) maj[n] = !!d.champs[k];
    if ("FullName" in maj && (!maj.FullName || maj.FullName.length < 2)) throw pub(400, "Indiquez votre nom.");
    if (maj.BillingEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(maj.BillingEmail)) throw pub(400, "L'e-mail de facturation n'est pas valide.");
    // Mise à jour complète (PUT) à partir de la fiche relue, sans renvoyer les champs masqués par Nexudus.
    const { AccessPincode, Password, ...fiche } = c;
    await nx(env, "PUT", "/spaces/coworkers", { ...fiche, ...maj });
    return { compte: profil({ ...c, ...maj }) };
  }
  if (d.action === "motdepasse") {
    if (id.demo) throw pub(400, "Le compte de démonstration n'a pas de mot de passe. Connectez-vous avec votre propre compte pour essayer.");
    const c = await lire(env, `/spaces/coworkers/${id.client}`);
    const r = await fetch("https://spaces.nexudus.com/api/sys/users/startPasswordReset", { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify({ email: c.Email, businessId: CFG.business }) });
    if (!r.ok) { console.error("reset", r.status, (await r.text()).slice(0, 200)); throw pub(502, "Nexudus n'a pas pu envoyer l'e-mail. Réessayez dans un instant."); }
    return { email: c.Email };
  }
  if (d.action === "ticket") {
    const dep = AIDE.find(x => x.id === Number(d.departement));
    const sujet = String(d.sujet || "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 120);
    const message = String(d.message || "").replace(/[\u0000-\u0008\u000b-\u001f]/g, " ").trim().slice(0, 2000);
    if (!dep || sujet.length < 3 || message.length < 5) throw pub(400, "Choisissez un sujet et décrivez votre demande.");
    const r = await nx(env, "POST", "/support/helpdeskmessages", { BusinessId: CFG.business, CoworkerId: id.client, HelpDeskDepartmentId: dep.id, Subject: sujet, MessageText: message, Priority: 2 });
    return { id: r.Value && r.Value.Id };
  }
  if (d.action === "repondre") {
    const t = await lire(env, `/support/helpdeskmessages/${Number(d.ticket)}`);
    if (Number(t.CoworkerId) !== id.client) throw pub(403, "Ce ticket n'est pas le vôtre.");
    const message = String(d.message || "").trim().slice(0, 2000);
    if (message.length < 2) throw pub(400, "Écrivez votre réponse.");
    await nx(env, "POST", "/support/helpdeskcomments", { HelpDeskMessageId: t.Id, CoworkerId: id.client, MessageText: message, Internal: false });
    return {  };
  }
  throw pub(400, "Action inconnue.");
}

export async function onRequestPost({ request, env }) {
  if (!pret(env)) return err(503, "L'espace client n'est pas encore relié à Nexudus.");
  if (limite(request, "espace", 30, 10 * 60e3)) return err(429, "Trop d'actions d'un coup. Patientez quelques minutes.");
  let d; try { d = await request.json(); } catch { return err(400, "Demande illisible."); }
  const id = await qui(request, env);
  if (!id) return json(401, { ok: false, connexion: true, erreur: "Connectez-vous pour continuer." });
  try {
    if (d.action === "atlas") return json(200, { ok: true, ...(await atlas(env, id, d, request)) });
    return json(200, { ok: true, ...(await agir(env, id, d)) });
  } catch (e) {
    console.error("espace", d.action, e.message);
    return err(e.public ? e.statut || 400 : 502, e.public ? e.message : "Nexudus n'a pas pu enregistrer l'action. Réessayez dans un instant.");
  }
}
