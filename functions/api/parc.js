// Parc d'activités StockBox : les cellules et leurs loyers sont lus dans Nexudus (plan « Parc d'activités »).
//   GET  /api/parc            → cellules (surface, loyer HT, charges, libre ou louée), chiffres du parc.
//   POST /api/parc            → demande de visite : contact Nexudus (sans compte portail) et carte CRM « Demande en ligne ».
import { nx, liste, pret, json, nettoie, emailValide, limite, isoZ, CFG } from "../../lib/nexudus.js";

const PLAN = 1415065656;              // plan Nexudus « Parc d'activités » (localisation StockBox)
const COLONNE = 1415385823;           // StockBox — Ventes · Demande en ligne
const RESPONSABLE = 1417540719;       // Matthias Cohen-Hadria (administrateur)
const err = (s, m) => json(s, { ok: false, erreur: m });

let memo = null, memoT = 0;
async function cellules(env) {
  if (memo && Date.now() - memoT < 30e3) return memo;
  const brut = (await liste(env, "/sys/floorplandesks", `FloorPlanDesk_FloorPlan=${PLAN}`)).filter(u => Number(u.FloorPlanId) === PLAN);
  const c = brut.map(u => {
    const note = String(u.Notes || "").replace(/^\[DÉMO\]\s*/, "");
    const charges = Number(((note.match(/charges\s+([\d\s  ]+)\s*€/i) || [])[1] || "").replace(/\D/g, "")) || null;
    return {
      id: u.Id, nom: u.Name, rang: Number(u.PositionY) || 0, ordre: Number(u.PositionX) || 0,
      surface: Number(u.Size) || parseFloat(String(u.Area || "")) || null, loyer: Number(u.Price) || Number(u.DefaultTariffPrice) || null, charges,
      detail: note.split("·").map(s => s.trim()).filter(s => s && !/^charges/i.test(s)),
      libre: !!u.Available && !u.CoworkerContractIds,
    };
  }).sort((a, b) => a.rang - b.rang || a.ordre - b.ordre);
  const libres = c.filter(x => x.libre);
  memo = {
    ok: true, source: "nexudus", maj: new Date().toISOString(), cellules: c,
    chiffres: {
      total: c.length, libres: libres.length,
      occupation: c.length ? Math.round(100 * (c.length - libres.length) / c.length) : null,
      surfaces: [...new Set(c.map(x => x.surface).filter(Boolean))].sort((a, b) => a - b),
      loyerMin: Math.min(...c.map(x => x.loyer).filter(Boolean)),
    },
  };
  memoT = Date.now();
  return memo;
}

export async function onRequestGet({ env }) {
  if (!pret(env)) return err(503, "Le site n'est pas encore relié à Nexudus.");
  try { return json(200, await cellules(env)); }
  catch (e) { console.error(e.message); return err(502, "Les cellules ne sont pas lisibles pour le moment."); }
}

export async function onRequestPost({ request, env }) {
  if (!pret(env)) return err(503, "Le site n'est pas encore relié à Nexudus.");
  let d; try { d = await request.json(); } catch { return err(400, "Demande illisible."); }
  const en = d.langue === "en", T = (fr, an) => (en ? an : fr);
  if (d.site) return json(200, { ok: true });                                         // champ piège : robot
  if (limite(request, "visite", 4, 60 * 60e3)) return err(429, T("Trop de demandes envoyées. Réessayez plus tard.", "Too many requests. Please try again later."));
  const societe = nettoie(d.societe, 120), nom = nettoie(d.nom, 80), email = nettoie(d.email, 160).toLowerCase(), tel = nettoie(d.tel, 40);
  const activite = nettoie(d.activite, 120), message = nettoie(d.message, 600);
  if (societe.length < 2) return err(400, T("Indiquez le nom de votre société.", "Please enter your company name."));
  if (nom.length < 2) return err(400, T("Indiquez votre nom.", "Please enter your name."));
  if (!emailValide(email)) return err(400, T("Cette adresse e-mail n'est pas valide.", "This email address is not valid."));
  const creneau = new Date(d.creneau || "");
  if (isNaN(creneau) || creneau < Date.now() || creneau > Date.now() + 60 * 864e5) return err(400, T("Choisissez un créneau de visite.", "Choose a visit slot."));

  // La cellule demandée est revérifiée dans Nexudus.
  let parc; try { parc = await cellules(env); } catch (e) { console.error(e.message); return err(502, T("Impossible de joindre Nexudus pour le moment.", "Nexudus cannot be reached right now.")); }
  const cel = d.cellule ? parc.cellules.find(x => x.nom === String(d.cellule)) : null;
  const surface = cel ? cel.surface : Number(d.surface) || null;
  const quand = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(creneau);

  // Contact sans compte portail : le prospect n'est pas encore locataire.
  let cid;
  try {
    const ex = await nx(env, "GET", `/spaces/coworkers?Coworker_Email=${encodeURIComponent(email)}&size=1`);
    cid = ex.Records && ex.Records[0] && ex.Records[0].Id;
    if (!cid) {
      const [prenom, ...reste] = nom.split(/\s+/);
      const c = await nx(env, "POST", "/spaces/coworkers", {
        CoworkerType: 1, FullName: nom, Email: email, MobilePhone: tel || null, CompanyName: societe, BusinessArea: activite || null,
        Gender: 1, TaxRateType: 1, CountryId: CFG.pays, SimpleTimeZoneId: CFG.fuseau, InvoicingBusinessId: CFG.business,
        MondayAttendance: 1, TuesdayAttendance: 1, WednesdayAttendance: 1, ThursdayAttendance: 1, FridayAttendance: 1, SaturdayAttendance: 1, SundayAttendance: 1,
        Notes: `Prospect parc d'activités, venu par le site StockBox (démo). ${prenom}${reste.length ? " " + reste.join(" ") : ""}.`,
      });
      cid = c.Value && c.Value.Id;
    }
  } catch (e) { console.error("Contact :", e.message); return err(502, T("La demande n'a pas pu être enregistrée. Réessayez.", "Your request could not be saved. Please try again.")); }

  const loyerAn = cel ? cel.loyer * 12 : null;
  await nx(env, "POST", "/crm/crmopportunities", {
    Name: `Visite parc · ${cel ? "cellule " + cel.nom : surface ? surface + " m²" : "cellule"} · ${societe}`.slice(0, 120),
    CrmBoardColumnId: COLONNE, CoworkerId: cid, Status: 1, Position: 0, LeadSource: 1, ResponsibleId: RESPONSABLE,
    DueDate: isoZ(creneau), Value: loyerAn,
    Notes: [
      `Demande de visite du parc d'activités, envoyée depuis le site.`,
      `Société : ${societe}${activite ? " · " + activite : ""}. Contact : ${nom}, ${email}${tel ? ", " + tel : ""}.`,
      cel ? `Cellule ${cel.nom} : ${cel.surface} m², ${cel.loyer} € HT par mois hors charges${cel.charges ? `, charges ${cel.charges} € HT` : ""}.` : surface ? `Surface recherchée : ${surface} m².` : "",
      `Créneau souhaité : ${quand}.`, message ? `Message : ${message}` : "",
    ].filter(Boolean).join("\n"),
    UtmSource: "site-stockbox", UtmMedium: "parc-activites",
  }).catch(e => console.error("Carte CRM :", e.message));
  return json(200, { ok: true, quand, cellule: cel ? cel.nom : null });
}
