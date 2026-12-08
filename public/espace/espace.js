// Espace client StockBox : tout est lu et écrit dans Nexudus via /api/espace (voir functions/api/espace.js).
const $ = s => document.querySelector(s);
// Langue : la page anglaise (/en/espace/) porte lang="en". Les données Nexudus (FAQ, produits, annonces) restent telles quelles.
const EN = document.documentElement.lang === "en";
const L = (fr, en) => (EN ? en : fr);
const LOC = EN ? "en-GB" : "fr-FR";
const RACINE = EN ? "/en/espace" : "/espace";
// Messages du serveur (écrits en français) : traduits ici pour la page anglaise.
const MSG_EN = {
  "Demande illisible.": "Unreadable request.", "Trop d'actions d'un coup. Patientez quelques minutes.": "Too many actions at once. Please wait a few minutes.",
  "Document indisponible pour le moment.": "Document unavailable right now.", "Le helpdesk ne répond pas pour le moment.": "The helpdesk is not responding right now.",
  "Nexudus ne répond pas pour le moment. Réessayez dans un instant.": "Nexudus is not responding right now. Please try again shortly.", "Nexudus ne répond pas pour le moment.": "Nexudus is not responding right now.",
  "L'espace client n'est pas encore relié à Nexudus.": "The customer area is not connected to Nexudus yet.",
  "Ce créneau a déjà commencé : le matériel ne pourrait pas être prêt. Choisissez le suivant.": "This slot has already started, so the equipment could not be ready. Please choose the next one.",
  "Cet objet n'est pas dans votre box.": "This item is not in your unit.", "Choisissez un créneau dans les 30 prochains jours.": "Choose a slot within the next 30 days.",
  "Choisissez un jour et un créneau.": "Choose a day and a slot.", "Action inconnue.": "Unknown action.",
  "Cet IBAN n'est pas valide. Vérifiez-le sur votre RIB.": "This IBAN is not valid. Please check it against your bank details.",
  "Choisissez un sujet et décrivez votre demande.": "Choose a topic and describe your request.", "Cochez l'autorisation de prélèvement pour signer le mandat.": "Tick the direct debit authorisation to sign the mandate.",
  "Demande inconnue.": "Unknown request.", "Indiquez l'objet à ajouter.": "Enter the item to add.", "Indiquez le titulaire du compte.": "Enter the account holder.",
  "Indiquez une valeur estimée en euros, sans décimales.": "Enter an estimated value in euros, without decimals.", "Indiquez votre nom.": "Enter your name.",
  "L'e-mail de facturation n'est pas valide.": "The billing email is not valid.", "L'inventaire de ce box compte déjà 40 objets.": "This unit's inventory already has 40 items.",
  "Le compte de démonstration n'a pas de mot de passe. Connectez-vous avec votre propre compte pour essayer.": "The demo account has no password. Sign in with your own account to try it.",
  "Message vide.": "Empty message.", "Écrivez votre réponse.": "Write your reply.", "Ce ticket n'est pas le vôtre.": "This request is not yours.",
  "Aucun box n'est rattaché à ce contrat.": "No unit is linked to this contract.", "Beaucoup de messages d'un coup : réessayez dans quelques minutes.": "Lots of messages at once: please try again in a few minutes.",
  "Nexudus n'a pas pu envoyer l'e-mail. Réessayez dans un instant.": "Nexudus could not send the email. Please try again shortly.",
  "Atlas est momentanément indisponible. Réessayez dans un instant.": "Atlas is temporarily unavailable. Please try again shortly.", "Atlas n'est pas disponible pour le moment.": "Atlas is not available right now.",
  "Nexudus n'a pas pu enregistrer l'action. Réessayez dans un instant.": "Nexudus could not save this action. Please try again shortly.",
  "Session expirée. Rechargez la page pour vous reconnecter.": "Session expired. Reload the page to sign in again.",
  "Choisissez le type de problème.": "Choose the type of problem.", "Ce colis n'est pas à votre nom.": "This parcel is not in your name.", "Indiquez le nom de la personne.": "Enter the person's name.",
  "Indiquez l'e-mail de la personne : Nexudus lui envoie son accès.": "Enter the person's email: Nexudus sends them their access.",
};
const tr = m => (EN && MSG_EN[m]) || m;
const T = (k, v) => document.querySelectorAll(`[data-t="${k}"]`).forEach(e => { e.textContent = v; });
const eur = v => { const n = Number.isInteger(v) ? v.toLocaleString(LOC) : v.toLocaleString(LOC, { minimumFractionDigits: 2, maximumFractionDigits: 2 }); return EN ? "€" + n : n + " €"; };
const jour = d => new Date(d).toLocaleDateString(LOC, { day: "numeric", month: "long", timeZone: "Europe/Paris" });
const heure = d => { const t = new Date(d).toLocaleTimeString(LOC, { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" }); return EN ? t : t.replace(":", "h"); };
const quandDit = d => { const x = new Date(d), j = Math.floor((Date.now() - x) / 864e5); return (j < 1 && new Date().toDateString() === x.toDateString() ? L("Aujourd'hui", "Today") : j < 2 ? L("Hier", "Yesterday") : x.toLocaleDateString(LOC, { weekday: "long", timeZone: "Europe/Paris" }).replace(/^./, c => c.toUpperCase())) + L(" ", ", ") + heure(d); };
const OK = t => `<div class="ok"><svg viewBox="0 0 24 24"><path d="M5 12l5 5L20 7"/></svg><span>${t}</span></div>`;
const KO = t => `<div class="ko">${tr(t)}</div>`;
let PASSAGES = null, E = null, aideCharge = false, dep = null, FAQ = [], compteCharge = false, DEMO = false;

// ---------- Navigation ----------
// Quatre pages pour le locataire, plus « Mon compte » (menu profil). Les anciennes ancres restent valables.
const pages = ["box", "venues", "paiements", "aide", "compte"];
const ANCIENNES = { venue: "venues", contrat: "paiements", factures: "paiements", documents: "paiements", historique: "paiements", assurance: "paiements", moncompte: "compte" };
const CIBLE = { factures: "#factures", documents: "#carte-contrat", historique: "#historique", assurance: "#carte-assurance" };
let histT = 0;
function montrer() {
  let h = location.hash.slice(1);
  if (ANCIENNES[h]) { const viser = CIBLE[h]; history.replaceState(null, "", "#" + ANCIENNES[h]); h = ANCIENNES[h]; if (viser) setTimeout(() => { const x = $(viser); if (x) x.scrollIntoView({ block: "start" }); }, 60); }
  const p = pages.includes(h) ? h : "box";
  document.querySelectorAll(".page").forEach(s => s.classList.toggle("on", s.id === "p-" + p));
  document.querySelectorAll(".nv[data-p]").forEach(a => { const on = a.dataset.p === p; a.classList.toggle("on", on); if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
  document.querySelectorAll("[data-profil]").forEach(b => b.classList.toggle("on", p === "compte"));
  fermerProfil();
  if (p === "aide" && !aideCharge) chargerAide();
  if (p === "compte" && !compteCharge) chargerCompte();
  if (p === "paiements") { chargerHistorique(); chargerDossier(); chargerPaiement(); }
  if (p === "venues") rendrePassages();
}
addEventListener("hashchange", () => { montrer(); scrollTo(0, 0); });

// Menu profil : la carte du bas du menu (ordinateur) ou l'avatar (mobile).
// Ordinateur : menu sous l'avatar. Mobile : feuille qui monte du bas, sur un voile.
function fermerProfil() {
  const m = $("#profil-menu"); if (!m || m.hidden) return;
  m.hidden = true; $("#voile").hidden = true; document.body.classList.remove("bloque");
  document.querySelectorAll("[data-profil]").forEach(b => b.setAttribute("aria-expanded", "false"));
}
function ouvrirProfil(b) {
  const m = $("#profil-menu"), r = b.getBoundingClientRect(), mobile = innerWidth < 768;
  m.classList.toggle("feuille", mobile);
  m.style.top = mobile ? "" : r.bottom + 10 + "px"; m.style.right = mobile ? "" : innerWidth - r.right + "px";
  m.hidden = false; b.setAttribute("aria-expanded", "true");
  if (mobile) { $("#voile").hidden = false; document.body.classList.add("bloque"); }
  m.querySelector("a").focus({ preventScroll: true });
}
$("#voile").addEventListener("click", fermerProfil);
document.addEventListener("click", e => {
  const b = e.target.closest("[data-profil]");
  if (b) { e.stopPropagation(); return $("#profil-menu").hidden ? ouvrirProfil(b) : fermerProfil(); }
  if (!e.target.closest("#profil-menu")) fermerProfil();
});
document.addEventListener("keydown", e => { if (e.key === "Escape") fermerProfil(); });

// Centre ouvert de 6h à 22h, heure de Paris.
const h = Number(new Intl.DateTimeFormat("fr-FR", { hour: "numeric", hourCycle: "h23", timeZone: "Europe/Paris" }).format(new Date()));
if (h < 6 || h >= 22) document.querySelectorAll("[data-ouvert]").forEach(e => { e.querySelector("span:last-child").textContent = e.classList.contains("kick") ? L("Centre fermé · accès 6h – 22h", "Centre closed · access 6am – 10pm") : L("Fermé", "Closed"); e.querySelector(".pt").style.background = "#FF8A7A"; });

async function api(corps, essai = 0) {
  const r = await fetch("/api/espace", corps ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corps) } : {});
  const d = await r.json().catch(() => null);
  if (!d) {                                                       // réponse coupée en route : une nouvelle tentative pour une lecture
    if (!corps && essai < 1) { await new Promise(ok => setTimeout(ok, 1200)); return api(corps, essai + 1); }
    throw new Error(L(`Le serveur n'a pas répondu correctement (code ${r.status}). Rechargez la page.`, `The server did not respond properly (code ${r.status}). Please reload the page.`));
  }
  if (d.connexion) { location.replace(RACINE + "/connexion/?suite=" + encodeURIComponent(location.hash || "")); throw new Error(L("Connexion requise", "Sign-in required")); }
  if (!d.ok) throw new Error(tr(d.erreur) || L("Erreur", "Error"));
  return d;
}

// ---------- Plan de l'étage ----------
async function plan(etage, nom) {
  if (etage == null) return;
  const z = await fetch("/data/zones.json").then(r => r.json()).catch(() => null);
  const p = z && z.etages[etage] && z.etages[etage][nom];
  $("#plan").innerHTML = `<img src="/img/etage-${etage}.webp" alt="" width="1536" height="1024">` + (p ? `<svg viewBox="0 0 1536 1024" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><polygon class="cible" points="${p.map(q => q.join(",")).join(" ")}"/></svg>` : "");
}

// ---------- Parc d'activités (locataire pro) : plan du parc, dessiné ici ----------
// Deux rangées de dix cellules de part et d'autre d'une cour, entrées A et B, parking et quai partagé.
const PARC = (() => {
  const c = {}, w = 116, x0 = 250;
  for (let i = 0; i < 10; i++) {
    const x = x0 + i * w;
    c["A" + (i + 1)] = [[x, 190], [x + w - 6, 190], [x + w - 6, 420], [x, 420]];
    c["A" + (i + 11)] = [[x, 610], [x + w - 6, 610], [x + w - 6, 840], [x, 840]];
  }
  return c;
})();
function planParc(cible, interactif) {
  const cel = Object.entries(PARC).map(([n, pts]) => {
    const [cx, cy] = centre(pts), bas = Number(n.slice(1)) > 10, porte = bas ? pts[0][1] : pts[2][1] - 14;
    return `<g class="cel${n === cible ? " mien" : ""}"><polygon points="${pts.map(q => q.join(",")).join(" ")}"/><rect class="porte" x="${pts[0][0] + 28}" y="${porte}" width="54" height="14" rx="2"/><text x="${cx}" y="${cy + 10}" text-anchor="middle">${n}</text></g>`;
  }).join("");
  return `<svg viewBox="0 0 1536 1024" preserveAspectRatio="xMidYMid meet" class="parc"${interactif ? ` role="img" aria-label="${L("Plan du parc : touchez l'endroit du problème", "Site plan: tap where the problem is")}"` : ' aria-hidden="true"'}>
    <rect x="20" y="120" width="1496" height="800" rx="30" class="site"/>
    <rect x="20" y="440" width="1496" height="150" class="cour"/><path class="axe" d="M40 515H1500"/>
    <g class="parking">${Array.from({ length: 6 }, (_, i) => `<rect x="${44 + (i % 2) * 86}" y="${200 + Math.floor(i / 2) * 76}" width="70" height="56" rx="6"/>`).join("")}<text x="130" y="180" text-anchor="middle">${L("Parking", "Parking")}</text></g>
    <g class="parking">${Array.from({ length: 6 }, (_, i) => `<rect x="${44 + (i % 2) * 86}" y="${640 + Math.floor(i / 2) * 76}" width="70" height="56" rx="6"/>`).join("")}</g>
    <g class="quai"><rect x="1420" y="190" width="80" height="230" rx="8"/><text x="1460" y="312" text-anchor="middle" transform="rotate(-90 1460 305)">${L("Quai partagé", "Shared bay")}</text></g>
    <g class="entree"><rect x="20" y="470" width="18" height="90" rx="4"/><text x="60" y="462">${L("Entrée A", "Gate A")}</text></g>
    <g class="entree"><rect x="1498" y="470" width="18" height="90" rx="4"/><text x="1476" y="462" text-anchor="end">${L("Entrée B", "Gate B")}</text></g>
    ${cel}${interactif ? '<g id="pn-pin"></g>' : ""}</svg>`;
}
const PRO = () => !!(E && E.pro);
// Libellés du locataire pro (clé data-lp dans la page) ; le texte d'un lien à icône est son dernier nœud texte.
const LP = {
  "nav-box": ["Ma cellule", "My premises"], "nav-venues": ["Réserver", "Book"], "nav-paiements": ["Mon bail", "My lease"],
  "votre-unite": ["Votre cellule", "Your premises"], "cad-l": ["Clés et badges remis à l'entrée", "Keys and badges handed over"],
  "cad-d": ["Porte sectionnelle et porte d'accès : vous seul en avez les clés.", "Sectional and access doors: only you hold the keys."],
  "plan-d": ["Entrée A, puis la cour : votre cellule donne sur l'allée centrale.", "Gate A, then the yard: your unit faces the central lane."],
  "t-venue": ["Réserver.", "Book."], "venue-chapo": ["Quai de chargement, utilitaire, matériel : réservez un créneau, tout est prêt à votre arrivée.", "Loading bay, van, equipment: book a slot and everything is ready when you arrive."],
  "t-paiements": ["Mon bail.", "My lease."], "dt-unite": ["Cellule", "Premises"], "dt-total": ["Loyer et charges", "Rent and service charge"], "dt-duree": ["Bail", "Lease"],
  "doc-contrat": ["Bail commercial (extrait)", "Commercial lease (extract)"],
  "note-fichiers": ["Le bail signé et vos factures sont aussi rangés dans votre portail membre, rubrique Fichiers.", "Your signed lease and invoices are also filed in your member portal, under Files."],
};
function libelle(el, txt) { const n = [...el.childNodes].reverse().find(x => x.nodeType === 3 && x.textContent.trim()); if (n) n.textContent = txt; else el.textContent = txt; }
function appliquerPro(e) {
  document.body.classList.add("pro");
  document.querySelectorAll("[data-lp]").forEach(el => { const v = LP[el.dataset.lp]; if (v) libelle(el, L(v[0], v[1])); });
  document.querySelectorAll(".seul-part,[data-seul-part],#carte-plus,#preavis").forEach(el => { el.hidden = true; });
  const p = e.pro, ht = n => `${eur(n)} ${L("HT", "excl. VAT")}`, mois = L(" HT par mois", " excl. VAT a month");
  T("box-detail", `${p.surface} m² · ${L("parc d'activités", "business park")}`);
  T("assurance-pill", L(`Bail ${p.bail || "3-6-9"}`, `Lease ${p.bail || "3-6-9"}`));
  T("plan-titre", L(`Parc d'activités, cellule ${p.cellule}`, `Business park, unit ${p.cellule}`));
  T("mini-box", L(`Cellule ${p.cellule} · ${p.surface} m²`, `Unit ${p.cellule} · ${p.surface} m²`));
  T("mini-loyer", `${eur(e.contrat.prix)}${mois}`);
  T("pm-box", L(`Cellule ${p.cellule} · ${p.societe || ""}`, `Unit ${p.cellule} · ${p.societe || ""}`));
  T("echeance", e.contrat.prochaineEcheance ? `${ht(e.contrat.prix)} · ${jour(e.contrat.prochaineEcheance)}` : ht(e.contrat.prix));
  T("c-echeance", e.contrat.prochaineEcheance ? `${jour(e.contrat.prochaineEcheance)} · ${ht(e.contrat.prix)}` : "—");
  const an = d => new Date(d).toLocaleDateString(LOC, { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris" });
  T("c-box", L(`${p.cellule} · ${p.surface} m² · atelier et mezzanine bureaux`, `${p.cellule} · ${p.surface} m² · workshop and mezzanine offices`));
  T("c-loyer", `${eur(e.contrat.prix)}${mois}`);
  T("c-loyer-d", L(`${ht(e.contrat.loyer)} de loyer + ${ht(p.charges || 0)} de charges`, `${ht(e.contrat.loyer)} rent + ${ht(p.charges || 0)} service charge`));
  document.querySelectorAll('[data-lp="dt-duree"] + dd').forEach(dd => { dd.textContent = L(`Bail commercial ${p.bail || "3-6-9"} depuis le ${an(e.contrat.debut)}`, `${p.bail || "3-6-9"} commercial lease since ${an(e.contrat.debut)}`); });
  T("depuis", L(`${p.societe || ""} · locataire depuis le ${an(e.contrat.debut)}`, `${p.societe || ""} · tenant since ${an(e.contrat.debut)}`));
  T("preavis", L("Congé possible à chaque échéance triennale, six mois avant", "Notice possible at each three-year break, six months ahead"));
  if (!e.prochaineVenue) { T("venue-sur", L("Une livraison, un enlèvement ?", "A delivery, a collection?")); T("venue-titre", L("Réserver le quai", "Book the loading bay")); T("venue-detail", L("Quai, utilitaire et matériel prêts à votre arrivée", "Bay, van and equipment ready when you arrive")); }
  T("venue-kick", L(`Cellule ${p.cellule} · parc d'activités`, `Unit ${p.cellule} · business park`));
  T("pm-email", e.demo ? L("Compte de démonstration · locataire pro", "Demo account · business tenant") : "");
  const bd = $("#bandeau-demo span"); if (bd) bd.textContent = L(`Vous êtes sur le compte de démonstration de ${e.client.nom}, ${p.societe}, locataire de la cellule ${p.cellule}.`, `You are viewing the demo account of ${e.client.nom}, ${p.societe}, tenant of unit ${p.cellule}.`);
  $("#plan").innerHTML = planParc(p.cellule, false);
  document.title = L("StockBox · Mon espace locataire", "StockBox · My tenant account");
}

// ---------- Remplissage ----------
function remplir(e) {
  E = e;
  $("#bandeau-demo").hidden = !e.demo;
  T("prenom", e.client.prenom ? " " + e.client.prenom : "");
  T("box", e.box.nom || "—");
  T("code", e.codePortail || "—");
  const t = e.box.taille === "C" ? L("Casier", "Locker") : e.box.taille + " m²";
  const etg = EN && e.box.etage != null ? `Floor ${e.box.etage}` : (e.box.etageNom || "");
  T("box-detail", `${t} · ${etg}`);
  T("plan-titre", L(`${e.box.etageNom}, box ${e.box.nom}`, `${etg}, unit ${e.box.nom}`));
  T("mini-box", L(`Box ${e.box.nom} · ${t}`, `Unit ${e.box.nom} · ${t}`));
  // Total réellement facturé chaque mois (Nexudus : loyer + produits du contrat), avec son détail.
  const mensuel = e.contrat.prix || e.contrat.loyer;
  const detail = e.assurance ? L(`${eur(e.contrat.loyer)} de loyer + ${eur(e.assurance.prix)} d'assurance`, `${eur(e.contrat.loyer)} rent + ${eur(e.assurance.prix)} insurance`) : L(`${eur(e.contrat.loyer)} de loyer`, `${eur(e.contrat.loyer)} rent`);
  const parMois = L(" par mois", " a month");
  T("mini-loyer", `${eur(mensuel)}${parMois}`); $("[data-t=mini-loyer]").title = detail;
  T("pm-box", `${L("Box", "Unit")} ${e.box.nom} · ${t} · ${eur(mensuel)}${parMois}`); $("[data-t=pm-box]").title = detail;
  T("maj", L("à ", "at ") + heure(e.maj));
    T("assurance-pill", e.assurance ? `${L("Assuré", "Insured")} · ${plafondA(e.assurance.nom)}` : L("Sans assurance StockBox", "No StockBox insurance"));
  T("passage", e.dernierPassage ? quandDit(e.dernierPassage) : L("Aucun pour l'instant", "None yet"));
  T("passage-detail", e.dernierPassage ? L("Enregistré dans Nexudus", "Recorded in Nexudus") : L("Vos passages s'afficheront ici", "Your visits will show here"));
  T("echeance", e.contrat.prochaineEcheance ? `${eur(mensuel)} · ${jour(e.contrat.prochaineEcheance)}` : eur(mensuel));
  T("echeance-detail", e.contrat.fin ? L(`Fin du contrat le ${jour(e.contrat.fin)}`, `Contract ends on ${jour(e.contrat.fin)}`) : e.moyen ? (e.moyen.sepa ? L(`Prélèvement SEPA •••• ${e.moyen.fin}`, `SEPA direct debit •••• ${e.moyen.fin}`) : L("Prélèvement automatique", "Direct debit")) : L("Prélèvement pas encore en place", "Direct debit not set up yet"));
  // Factures à régler : une seule source, Nexudus (montant dû de chaque facture).
  const dues = e.factures.filter(f => !f.payee && f.du > 0), du = dues.reduce((a, f) => a + f.du, 0);
  $("#bandeau-du").hidden = !dues.length;
  const sepa = e.moyen && e.moyen.sepa;
  $("#bandeau-du").classList.toggle("prevu", !!sepa);
  if (dues.length) {
    const pl = dues.length > 1 ? "s" : "";
    T("du-texte", sepa ? L(`${dues.length} facture${pl} · ${eur(du)} · prélevée${pl} le ${jourMois(datePrelevement(dues[0]))}`, `${dues.length} invoice${pl} · ${eur(du)} · debited on ${jourMois(datePrelevement(dues[0]))}`) : L(`${dues.length} facture${pl} à régler · ${eur(du)}`, `${dues.length} invoice${pl} due · ${eur(du)}`));
    const a = $("#du-payer");
    if (sepa) { a.textContent = L("Voir", "View"); a.href = "#paiements"; a.removeAttribute("target"); a.className = "btn btn-v petit"; }
    const dates = dues.map(datePrelevement), immediat = dates.every(d => d - Date.now() < 2 * 864e5);
    T("du-note", sepa ? "" : dues.length > 1
      ? L(`Les ${dues.length} factures (${eur(du)}) seront prélevées ${immediat ? "dès la mise en place" : "à leur échéance"}.`, `The ${dues.length} invoices (${eur(du)}) will be debited ${immediat ? "as soon as it is set up" : "on their due dates"}.`)
      : L(`La facture de ${eur(du)} sera prélevée ${immediat ? "dès la mise en place" : "le " + jourMois(dates[0])}.`, `The ${eur(du)} invoice will be debited ${immediat ? "as soon as it is set up" : "on " + jourMois(dates[0])}.`));
    $("#du-note").hidden = !!sepa;
    if (!sepa) { a.textContent = L("Activer le prélèvement", "Set up direct debit"); a.href = "#paiements"; a.removeAttribute("target"); a.dataset.sepa = "1"; a.className = "btn btn-tg petit"; }
    else delete a.dataset.sepa;
  }
  if (e.prochaineVenue) { T("venue-sur", L("Votre prochaine venue", "Your next visit")); T("venue-titre", `${jour(e.prochaineVenue.debut)} · ${heure(e.prochaineVenue.debut)}`); T("venue-detail", L("Chariot réservé dans Nexudus", "Trolley booked in Nexudus")); }
  T("venue-kick", `${L("Box", "Unit")} ${e.box.nom} · Saint-Ouen`);
  T("initiale", (e.client.prenom || "·").slice(0, 1).toUpperCase());
  T("pm-nom", e.client.nom || L("Mon profil", "My profile")); T("pm-email", e.demo ? L("Compte de démonstration", "Demo account") : (e.client.email || ""));
  T("c-box", `${e.box.nom} · ${t} · ${etg}`);
  T("c-loyer", `${eur(mensuel)}${parMois}`); T("c-loyer-d", detail);
  T("c-echeance", e.contrat.prochaineEcheance ? `${jour(e.contrat.prochaineEcheance)} · ${eur(mensuel)}` : "—");
  T("assurance-pill2", e.assurance ? L("Jusqu'à ", "Up to ") + plafondA(e.assurance.nom) : L("Non souscrite", "Not taken"));
  if ($("#bloc-attestation")) $("#bloc-attestation").hidden = !e.assurance;
  PASSAGES = e.passages || (e.dernierPassage ? [e.dernierPassage] : []); rendrePassages();
  T("depuis", L(`Depuis le ${jour(e.contrat.debut)} · sans engagement`, `Since ${jour(e.contrat.debut)} · no minimum term`));
  T("formule", e.box.formule || "");
  etatPreavis(e);
  if (e.plusGrand) {
    const pg = e.plusGrand, meme = pg.etage == e.box.etage;
    T("plus-texte", L(`Le box ${pg.nom} (${pg.taille} m², ${meme ? "même étage" : "étage " + pg.etage}) est libre en ce moment, à ${eur(pg.prix)} par mois, soit ${eur(pg.ecart)} de plus. Nous y déplaçons vos affaires.`, `Unit ${pg.nom} (${pg.taille} m², ${meme ? "same floor" : "floor " + pg.etage}) is free right now at ${eur(pg.prix)} a month, ${eur(pg.ecart)} more. We move your belongings for you.`));
    T("plus-bouton", L(`Demander le box ${pg.nom}`, `Request unit ${pg.nom}`));
  } else { T("plus-texte", L("Aucun box plus grand n'est libre pour l'instant. Atlas peut vous prévenir dès qu'il y en a un.", "No larger unit is free right now. Atlas can let you know as soon as one is.")); $("#agrandir").hidden = true; }
  T("assur-texte", e.assurance ? L(`Votre contrat inclut ${e.assurance.nom} (${eur(e.assurance.prix)} par mois). Vous pouvez demander une couverture différente.`, `Your contract includes contents insurance up to ${plafondA(e.assurance.nom)} (${eur(e.assurance.prix)} a month). You can ask for different cover.`) : L("Vos biens ne sont pas couverts par l'assurance StockBox. Choisissez une couverture, l'équipe l'ajoute à votre contrat.", "Your belongings are not covered by StockBox insurance. Choose a level of cover and the team adds it to your contract."));
  $("#assurances").innerHTML = e.assurances.filter(a => !e.assurance || a.id !== e.assurance.id).map(a => `<button class="ajout" type="button" data-assur="${a.id}">${L("Jusqu'à ", "Up to ")}${plafondA(a.nom)} · ${eur(a.prix)}${L("/mois", "/month")}</button>`).join("");
  $("#liste-factures").innerHTML = e.factures.length ? e.factures.map(f => `<div class="fact"><span>${f.numero}<span class="mute" style="font-size:13px"> · ${jour(f.date)}</span><br><span class="badge ${f.payee ? "payee" : sepa ? "prevu" : "due"}">${f.payee ? L("Payée", "Paid") : f.du > 0 ? (sepa ? L(`Prélèvement le ${jourMois(datePrelevement(f))}`, `Debit on ${jourMois(datePrelevement(f))}`) : L(`À régler · ${eur(f.du)}`, `Due · ${eur(f.du)}`)) : L("À payer", "To pay")}</span></span><span class="fact-a"><b style="font-weight:600">${eur(f.total)}</b><a class="lien" href="/api/espace?facture=${f.id}" target="_blank" rel="noopener">${L("Télécharger", "Download")}</a>${!f.payee && f.du > 0 && !sepa ? `<button class="btn btn-tg petit" type="button" data-sepa="1">${L("Régler par prélèvement", "Pay by direct debit")}</button>` : ""}</span></div>`).join("") : `<p class="mute" style="margin:0">${L("Pas encore de facture.", "No invoices yet.")}</p>`;
  T("cp-texte", L(`Votre préavis est de ${e.contrat.preavisJours} jours. La demande part dans le helpdesk Nexudus de l'équipe StockBox, qui vous confirme la date et le rendez-vous de restitution. Vous la suivez dans Aide, rubrique Mes demandes.`, `Your notice period is ${e.contrat.preavisJours} days. The request goes to the StockBox team's Nexudus helpdesk, who confirm the date and the handover appointment. You can follow it in Help, under My requests.`));
  if (e.pro) appliquerPro(e);
}

// Paiement d'une facture : page Factures du portail membre Nexudus (paiement en ligne).
// Prélèvement : à l'échéance de la facture, ou le lendemain si elle est déjà passée.
const plafondA = n => { const x = n.replace(/^Assurance contenu\s*[—-]\s*/i, ""), v = Number(x.replace(/[^\d]/g, "")); return EN && v ? eur(v) : x; };
const datePrelevement = f => { const d = new Date(f.echeance || Date.now()); return d > new Date() ? d : new Date(Date.now() + 864e5); };

async function charger() {
  try { remplir(await api()); }
  catch (er) { $("#vue").insertAdjacentHTML("afterbegin", KO(L(`Impossible de lire votre espace : ${er.message}`, `Your account could not be loaded: ${tr(er.message)}`))); }
}
charger();

// ---------- Ouvrir le portail (le box, lui, est fermé par le cadenas du client) ----------
$("#ouvrir").addEventListener("click", async ev => {
  const b = ev.currentTarget; b.disabled = true;
  try { const d = await api({ action: "ouvrir" }); $("#ouvrir-retour").innerHTML = OK(L(`Portail ouvert à ${heure(d.quand)}. Le passage est enregistré dans Nexudus.`, `Gate opened at ${heure(d.quand)}. The visit is recorded in Nexudus.`)); T("passage", quandDit(d.quand)); T("passage-detail", L("Enregistré dans Nexudus", "Recorded in Nexudus")); }
  catch (er) { $("#ouvrir-retour").innerHTML = KO(er.message); }
  setTimeout(() => { b.disabled = false; }, 4000);
});

// ---------- Préparer ma venue ----------
// Les 7 prochains jours, aujourd'hui compris, et les créneaux de 2 h qui couvrent l'accès 6h-22h (heure de Paris).
const fmt = (o, d) => new Intl.DateTimeFormat(LOC, { timeZone: "Europe/Paris", ...o }).format(d);
const J = Array.from({ length: 7 }, (_, i) => { const d = new Date(Date.now() + i * 864e5); return { iso: new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(d), j: i === 0 ? L("Auj.", "Today") : EN ? fmt({ weekday: "short" }, d) : fmt({ weekday: "short" }, d).replace(".", "").replace(/^./, c => c.toUpperCase()) + ".", n: Number(fmt({ day: "numeric" }, d)) }; });
const CR = [[6, 8], [8, 10], [10, 12], [12, 14], [14, 16], [16, 18], [18, 20], [20, 22]];
const hh = n => (EN ? `${n % 12 || 12}${n < 12 ? "am" : "pm"}` : `${n}h`);
// Créneaux en anglais, à la britannique et sans répéter le suffixe : 8–10am, 10am–12pm, 2–4pm.
const C = CR.map(([a, b]) => !EN ? `${a}h–${b}h` : (a < 12) === (b < 12) && b !== 12 ? `${a % 12 || 12}–${hh(b)}` : `${hh(a)}–${hh(b)}`);
const heureParis = () => Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", hour: "2-digit", hourCycle: "h23" }).format(new Date()));
const passe = (jj, cc) => jj === 0 && CR[cc][0] <= heureParis();                 // créneau d'aujourd'hui déjà commencé : le matériel ne serait pas prêt
const P = [
  { k: "cartons", n: L("Cartons moyens", "Medium boxes"), s: L("2,50 € pièce", "€2.50 each"), p: 2.5, q: 5 },
  { k: "ruban", n: L("Ruban adhésif et marqueur", "Packing tape and marker"), s: L("4,90 €", "€4.90"), p: 4.9, q: 1 },
  { k: "bulle", n: L("Papier bulle, 10 m", "Bubble wrap, 10 m"), s: L("7,90 €", "€7.90"), p: 7.9, q: 0 },
  { k: "chariot", n: L("Chariot et diable", "Trolley and hand truck"), s: L("Offert, réservé à votre nom", "Free, booked in your name"), p: 0, q: 1, un: 1 },
  { k: "quai", n: L("Quai de chargement", "Loading bay"), s: L("Offert, 30 minutes au début du créneau", "Free, 30 minutes at the start of the slot"), p: 0, q: 0, un: 1 },
  { k: "van", n: L("Utilitaire 12 m³", "12 m³ van"), s: L("39 € les 3 heures, dès le début du créneau", "€39 for 3 hours, from the start of the slot"), p: 39, q: 0, un: 1 },
  { k: "aide", n: L("Aide au chargement", "Loading help"), s: L("35 € l’heure, un agent vous aide", "€35 an hour, a member of staff helps you"), p: 35, q: 0 },
];
let j = 0, c = 0;
function premierLibre() { if (passe(j, c)) { const i = CR.findIndex((_, k) => !passe(j, k)); if (i >= 0) c = i; else { j = 1; c = 0; } } }
premierLibre();
function rendre() {
  $("#jours").innerHTML = J.map((d, i) => `<button type="button" class="chip" aria-pressed="${i === j}" data-j="${i}"><span class="j">${d.j}</span><span class="d">${d.n}</span></button>`).join("");
  $("#creneaux").innerHTML = C.map((t, i) => `<button type="button" class="chip" aria-pressed="${i === c}" data-c="${i}"${passe(j, i) ? ' disabled title="${L("Créneau déjà commencé", "Slot already started")}"' : ""}>${t}</button>`).join("");
  // Produits à quantité : compteur. Chariot, quai, utilitaire : un seul par venue, bouton bascule.
  $("#produits").innerHTML = P.map((x, i) => `<div class="prod gl"><div style="flex:1"><b>${x.n}</b><div class="mute" style="font-size:13.5px;margin-top:3px">${x.s}</div></div><div class="act">${x.un
    ? `<button type="button" class="ajout bascule-a" aria-pressed="${!!x.q}" data-t1="${i}">${x.q ? L("Ajouté ✓", "Added ✓") : L("Ajouter", "Add")}</button>`
    : x.q ? `<span class="pas"><button type="button" aria-label="${L("Retirer", "Remove")}" data-m="${i}">−</button><span>${x.q}</span><button type="button" aria-label="${L("Ajouter", "Add")}" data-a="${i}">+</button></span>`
    : `<button type="button" class="ajout" data-a="${i}">${L("Ajouter", "Add")}</button>`}</div></div>`).join("");
  const pris = P.filter(x => x.q);
  const [h0] = CR[c], HORAIRE = { quai: EN ? `${hh(h0).replace(/(am|pm)/, "")}:00–${hh(h0).replace(/(am|pm)/, "")}:30${hh(h0).slice(-2)}` : `${h0}h–${h0}h30`, van: `${hh(h0)}–${hh(h0 + 3)}` };
  $("#lignes").innerHTML = pris.map(x => `<div class="l"><span>${x.un ? "" : x.q + " × "}${x.n}${HORAIRE[x.k] ? `<small class="mute" style="display:block;font-size:12.5px">${HORAIRE[x.k]}</small>` : ""}</span><b style="font-weight:600">${x.p ? eur(x.p * x.q) : L("Offert", "Free")}</b></div>`).join("") || `<div class="mute">${L("Rien pour l’instant.", "Nothing yet.")}</div>`;
  $("#total").textContent = eur(P.reduce((a, x) => a + x.p * x.q, 0));
  $("#quand").textContent = `${J[j].j} ${J[j].n}, ${C[c]}`;
  $("#confirmer").disabled = !pris.length;
}
document.addEventListener("click", e => {
  const b = e.target.closest("#p-venues button"); if (!b || b.id === "confirmer") return;
  if (b.dataset.j) { j = +b.dataset.j; premierLibre(); }
  else if (b.dataset.c) c = +b.dataset.c;
  else if (b.dataset.t1) { const x = P[+b.dataset.t1]; x.q = x.q ? 0 : 1; }
  else if (b.dataset.a) { const x = P[+b.dataset.a]; x.q = x.q + 1; }
  else if (b.dataset.m) { const x = P[+b.dataset.m]; x.q = Math.max(0, x.q - 1); }
  else return;
  $("#venue-retour").innerHTML = ""; rendre();
});
rendre();
$("#confirmer").addEventListener("click", async ev => {
  const b = ev.currentTarget; b.disabled = true; b.textContent = L("Enregistrement dans Nexudus…", "Saving in Nexudus…");
  try {
    const d = await api({ action: "venue", jour: J[j].iso, creneau: c, articles: Object.fromEntries(P.map(x => [x.k, x.q])) });
    const n = d.faits.length;
    const nr = d.ratés.length;
    $("#venue-retour").innerHTML = OK(L(`C'est noté pour ${J[j].j.toLowerCase()} ${J[j].n}, ${C[c]}. ${n} ligne${n > 1 ? "s" : ""} enregistrée${n > 1 ? "s" : ""} dans Nexudus${nr ? `, ${nr} refusée${nr > 1 ? "s" : ""} (créneau déjà pris ?)` : ""}.`, `All set for ${J[j].j} ${J[j].n}, ${C[c]}. ${n} line${n > 1 ? "s" : ""} saved in Nexudus${nr ? `, ${nr} declined (slot already taken?)` : ""}.`));
    T("venue-sur", L("Votre prochaine venue", "Your next visit")); T("venue-titre", `${jour(d.debut)} · ${heure(d.debut)}`); T("venue-detail", L("Enregistrée dans Nexudus", "Saved in Nexudus"));
  } catch (er) { $("#venue-retour").innerHTML = KO(er.message); }
  b.textContent = L("Réserver ce matériel", "Book this equipment"); b.disabled = false;
});

// ---------- Contrat ----------
$("#agrandir").addEventListener("click", async ev => {
  const b = ev.currentTarget; b.disabled = true;
  try { await api({ action: "demande", sujet: "agrandir" }); $("#agrandir-retour").innerHTML = OK(L("Demande envoyée. Elle apparaît dans le CRM StockBox, l'équipe vous rappelle pour fixer le déménagement.", "Request sent. It appears in the StockBox CRM and the team will call you to arrange the move.")); }
  catch (er) { $("#agrandir-retour").innerHTML = KO(er.message); b.disabled = false; }
});
$("#assurances").addEventListener("click", async e => {
  const b = e.target.closest("[data-assur]"); if (!b) return;
  $("#assurances").querySelectorAll("button").forEach(x => { x.disabled = true; });
  try { await api({ action: "demande", sujet: "assurance", assurance: b.dataset.assur }); $("#assur-retour").innerHTML = OK(L("Demande envoyée dans le CRM StockBox. La nouvelle couverture sera ajoutée à votre contrat.", "Request sent to the StockBox CRM. The new cover will be added to your contract.")); }
  catch (er) { $("#assur-retour").innerHTML = KO(er.message); $("#assurances").querySelectorAll("button").forEach(x => { x.disabled = false; }); }
});
// Préavis : date de fin calculée (aujourd'hui + préavis du contrat), puis demande dans le helpdesk Nexudus.
function etatPreavis(e) {
  const pv = e.preavis || (e.contrat.fin ? { fin: e.contrat.fin } : null);
  $("#preavis").hidden = !!pv;
  T("preavis", pv ? L(`Préavis demandé · fin le ${jourMois(pv.fin)}`, `Notice given · ends on ${jourMois(pv.fin)}`) : L(`Préavis de ${e.contrat.preavisJours} jours`, `${e.contrat.preavisJours}-day notice period`));
  $("[data-t=preavis]").classList.toggle("pv-fait", !!pv);
}
const jourMois = d => new Date(d).toLocaleDateString(LOC, { day: "numeric", month: "long", timeZone: "Europe/Paris" });
$("#preavis").addEventListener("click", () => {
  if (!E) return;
  T("cp-fin", L(`Votre dernier jour serait le ${jourMois(Date.now() + E.contrat.preavisJours * 864e5)}.`, `Your last day would be ${jourMois(Date.now() + E.contrat.preavisJours * 864e5)}.`));
  $("#conf-preavis").showModal();
});
$("#conf-preavis").addEventListener("close", async () => {
  if ($("#conf-preavis").returnValue !== "oui") return;
  const b = $("#preavis"); b.disabled = true;
  try { const d = await api({ action: "preavis" }); E.preavis = { demande: new Date().toISOString(), fin: d.fin }; etatPreavis(E); aideCharge = false; }
  catch (er) { T("preavis", tr(er.message)); b.disabled = false; }
});

// ---------- Inventaire du box : articles d'inventaire Nexudus rattachés au box ----------
let INV = null;
const echapH = v => String(v).replace(/[<>&"]/g, c => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c]));
function inventaire() {
  const z = $("#inventaire");
  if (INV === null) { z.innerHTML = `<span class="mute inv-vide">${L("Chargement…", "Loading…")}</span>`; return; }
  z.innerHTML = INV.length ? INV.map(o => `<button type="button" class="inv-o${o.photo ? " a-photo" : ""}" data-o="${o.id}" title="${L("Retirer", "Remove")} ${echapH(o.nom)}" aria-label="${L("Retirer", "Remove")} ${echapH(o.nom)}">${o.photo ? `<img src="${o.apercu || `/api/espace?photo=${o.id}&v=${encodeURIComponent(o.maj || "")}`}" alt="" loading="lazy" onerror="this.remove()">` : ""}<b>${echapH(o.nom)}</b>${o.valeur != null ? `<small>${eur(o.valeur)}</small>` : ""}<span class="x" aria-hidden="true">×</span></button>`).join("")
    : `<span class="mute inv-vide">${L("Notez ce que vous rangez : vous le retrouverez ici, et l'équipe aussi.", "List what you store: you'll find it here, and so will the team.")}</span>`;
  // Total déclaré, comparé au plafond de l'assurance quand il est connu.
  const tot = INV.reduce((t, o) => t + (o.valeur || 0), 0), t = $("#inv-total");
  const plafond = E && E.assurance ? Number(String(E.assurance.nom).replace(/\s|\u202f|\u00a0/g, "").match(/(\d{4,})/)?.[1]) || null : null;
  t.hidden = !tot;
  if (tot) { t.innerHTML = L(`Valeur déclarée : ${eur(tot)}`, `Declared value: ${eur(tot)}`) + (plafond ? (tot > plafond ? L(` · au-delà de votre assurance (${eur(plafond)}), <a href="#assurance">ajuster mon assurance</a>`, ` · above your insurance (${eur(plafond)}), <a href="#assurance">adjust my insurance</a>`) : L(` · couverte par votre assurance jusqu'à ${eur(plafond)}`, ` · covered by your insurance up to ${eur(plafond)}`)) : E && !E.assurance ? L(` · <a href="#assurance">aucune assurance sur ce box</a>`, ` · <a href="#assurance">no insurance on this unit</a>`) : ""); t.classList.toggle("alerte", !!plafond && tot > plafond); }
}
// Photo réduite sur l'appareil (1200 px, JPEG) avant l'envoi.
let PHOTO = null;
function reduire(f) {
  return new Promise((ok, ko) => {
    const u = URL.createObjectURL(f), im = new Image();
    im.onload = () => { const k = Math.min(1, 1200 / Math.max(im.width, im.height)), c = document.createElement("canvas"); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); c.getContext("2d").drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(u); ok(c.toDataURL("image/jpeg", .8)); };
    im.onerror = () => { URL.revokeObjectURL(u); ko(new Error(L("Cette image ne peut pas être lue.", "This image cannot be read."))); };
    im.src = u;
  });
}
$("#inv-fichier").addEventListener("change", async e => {
  const f = e.target.files[0]; if (!f) return;
  try { PHOTO = await reduire(f); const a = $("#inv-apercu"); a.src = PHOTO; a.hidden = false; $(".inv-photo").classList.add("pris"); $("#inv-retour").innerHTML = ""; }
  catch (er) { PHOTO = null; $("#inv-retour").innerHTML = KO(er.message); }
});
$("#inv-valeur").addEventListener("input", e => { e.target.value = e.target.value.replace(/[^\d]/g, ""); });
async function chargerInventaire() {
  try { const r = await fetch("/api/espace?inventaire"); const d = await r.json(); if (!d.ok) throw new Error(d.erreur); INV = d.objets; inventaire(); const t = setInterval(() => { if (E) { clearInterval(t); inventaire(); } }, 300); }
  catch (er) { $("#inventaire").innerHTML = `<span class="mute inv-vide">${L("Inventaire indisponible : ", "Inventory unavailable: ")}${echapH(tr(er.message) || L("Nexudus ne répond pas.", "Nexudus is not responding."))}</span>`; }
}
$("#inv-form").addEventListener("submit", async e => {
  e.preventDefault(); const i = $("#inv-objet"), v = i.value.trim(); if (!v || INV === null) return;
  const btn = $("#inv-form .ajout"); btn.disabled = true; i.disabled = true; btn.textContent = PHOTO ? L("Envoi…", "Uploading…") : L("Ajout…", "Adding…");
  try {
    const d = await api({ action: "inventaire-ajout", nom: v, valeur: $("#inv-valeur").value, photo: PHOTO });
    if (d.objet.photo) d.objet.apercu = PHOTO;
    INV.push(d.objet); i.value = ""; $("#inv-valeur").value = ""; PHOTO = null; $("#inv-fichier").value = ""; $("#inv-apercu").hidden = true; $(".inv-photo").classList.remove("pris");
    inventaire();
    $("#inv-retour").innerHTML = d.objet.photoRefusee ? KO(L("Objet ajouté, mais Nexudus n'a pas accepté la photo.", "Item added, but Nexudus did not accept the photo.")) : "";
  }
  catch (er) { $("#inv-retour").innerHTML = KO(er.message); }
  btn.disabled = false; i.disabled = false; btn.textContent = L("Ajouter", "Add"); i.focus();
});
$("#inventaire").addEventListener("click", async e => {
  const s = e.target.closest("[data-o]"); if (!s) return;
  s.disabled = true; s.classList.add("part");
  try { await api({ action: "inventaire-retrait", objet: +s.dataset.o }); INV = INV.filter(o => String(o.id) !== s.dataset.o); inventaire(); $("#inv-retour").innerHTML = ""; }
  catch (er) { s.disabled = false; s.classList.remove("part"); $("#inv-retour").innerHTML = KO(er.message); }
});
inventaire(); chargerInventaire();

// Le logo ramène à l'accueil de l'espace (jamais au site) et remonte en haut de page.
document.querySelector(".marque").addEventListener("click", e => { if (location.hash === "#box" || !location.hash) { e.preventDefault(); scrollTo({ top: 0, behavior: "smooth" }); } });

// ---------- Annonces de l'équipe (Flow > Annonces) : bandeau défilant en bas de l'écran ----------
const VUES = "sb-annonces-masquees";
const masquees = () => { try { return JSON.parse(localStorage.getItem(VUES)) || []; } catch { return []; } };
let ANN = [];
const lienAnnonce = a => {
  let href = a.bouton && a.bouton.url, ext = true;
  try { const u = new URL(href, location.href); if (u.origin === location.origin && /^\/(en\/)?espace$/.test(u.pathname.replace(/\/$/, ""))) { href = u.hash || "#box"; ext = false; } } catch {}
  return { href, ext };
};
function rendreAnnonces() {
  const l = ANN.filter(a => !masquees().includes(a.id)), t = $("#ticker");
  t.hidden = !l.length; document.body.classList.toggle("a-ticker", !!l.length);
  if (!l.length) return;
  const un = l.map(a => `<span class="tk-item" data-an="${a.id}"><b>${sur(a.titre)}</b>${a.texte ? `<span>${sur(a.texte)}</span>` : ""}${a.bouton ? `<em>${sur(a.bouton.label)} ›</em>` : ""}</span>`).join('<i class="tk-sep" aria-hidden="true">✦</i>');
  // Deux copies à la suite : la piste glisse d'une copie et reboucle sans à-coup.
  $("#tk-piste").innerHTML = `<span class="tk-copie">${un}<i class="tk-sep" aria-hidden="true">✦</i></span><span class="tk-copie" aria-hidden="true">${un}<i class="tk-sep" aria-hidden="true">✦</i></span>`;
  $("#tk-fil").setAttribute("aria-label", L("Annonce : ", "Announcement: ") + l.map(a => a.titre).join(" ; ") + L(". Lire la suite", ". Read more"));
  requestAnimationFrame(() => { const w = $("#tk-piste .tk-copie").offsetWidth; $("#tk-piste").style.setProperty("--duree", Math.max(18, w / 55) + "s"); });
}
function ouvrirAnnonce(id) {
  const a = ANN.find(x => x.id === id) || ANN.find(x => !masquees().includes(x.id)); if (!a) return;
  const { href, ext } = lienAnnonce(a);
  $("#ad-corps").innerHTML = `<div class="fl"><span class="an-meta">${L("Annonce", "Announcement")}<span class="an-lg">${L(" de l'équipe StockBox", " from the StockBox team")}</span>${a.depuis ? " · " + jourMois(a.depuis) : ""}</span><button type="button" class="atlas-x" data-fermer-an aria-label="${L("Fermer", "Close")}">×</button></div>
    <h2 id="ad-titre">${sur(a.titre)}</h2>${a.texte ? `<p>${sur(a.texte)}</p>` : ""}
    <div class="ad-act">${a.bouton ? `<a class="btn btn-tg" href="${sur(href)}"${ext ? ' target="_blank" rel="noopener"' : ""} data-fermer-an>${sur(a.bouton.label)}</a>` : ""}<button type="button" class="btn btn-v" data-masquer-an="${a.id}">${L("Ne plus afficher", "Don't show again")}</button></div>`;
  $("#annonce-d").showModal();
}
function masquer(id) { try { localStorage.setItem(VUES, JSON.stringify([...masquees(), id].slice(-30))); } catch {} rendreAnnonces(); }
async function chargerAnnonces() {
  try {
    const r = await fetch("/api/espace?annonces"); const d = await r.json(); if (d.detail) console.warn("Annonces Nexudus :", d.detail);
    if (!d.ok) return;
    while (!E) await new Promise(f => setTimeout(f, 150));
    const parc = a => /^Parc\s*·\s*/.test(a.titre);
    ANN = (d.annonces || []).filter(a => PRO() ? parc(a) : !parc(a)).map(a => ({ ...a, titre: a.titre.replace(/^Parc\s*·\s*/, "") }));
    rendreAnnonces();
  } catch (er) { console.warn("Annonces Nexudus :", er.message); }
}
$("#tk-fil").addEventListener("click", e => { const i = e.target.closest("[data-an]"); ouvrirAnnonce(i ? +i.dataset.an : null); });
$("#tk-x").addEventListener("click", () => ANN.filter(a => !masquees().includes(a.id)).forEach(a => masquer(a.id)));
$("#annonce-d").addEventListener("click", e => {
  if (e.target === $("#annonce-d") || e.target.closest("[data-fermer-an]")) $("#annonce-d").close();
  const m = e.target.closest("[data-masquer-an]"); if (m) { masquer(+m.dataset.masquerAn); $("#annonce-d").close(); }
});
chargerAnnonces();

// ---------- Vie du site (pros) : signaler un problème, colis, accès ponctuels ----------
const fermerDlg = id => $(id).close();
document.querySelectorAll("#modale-panne [data-fermer], #modale-acces [data-fermer], #modale-autoriser [data-fermer]").forEach(b => b.addEventListener("click", () => b.closest("dialog").close()));
const nomEtage = n => Number(n) === 0 ? L("RDC", "Ground floor") : L(`Étage ${n}`, `Floor ${n}`);
// Une heure de Paris (jour ISO + heure) en date UTC, pour Nexudus.
function heureDeParis(iso, h) {
  const d = new Date(`${iso}T${String(h).padStart(2, "0")}:00:00Z`);
  const p = new Date(d.toLocaleString("en-US", { timeZone: "Europe/Paris" })), u = new Date(d.toLocaleString("en-US", { timeZone: "UTC" }));
  return new Date(d - (p - u));
}

// --- Signaler un problème : type, endroit sur le plan, photo, quelques mots -> ticket helpdesk ---
const TYPES_PANNE = [["porte", L("Porte du box", "Unit door")], ["portail", L("Portail ou accès", "Gate or access")], ["electricite", L("Électricité", "Electricity")], ["fuite", L("Fuite d'eau", "Water leak")], ["proprete", L("Propreté", "Cleanliness")], ["autre", L("Autre", "Other")]];
let ZONES = null, PN = { type: null, etage: null, lieu: "", repere: "", photo: null };
const centre = pts => [pts.reduce((a, q) => a + q[0], 0) / pts.length, pts.reduce((a, q) => a + q[1], 0) / pts.length];
const TYPES_PANNE_PRO = [["sectionnelle", L("Porte sectionnelle", "Sectional door")], ["portail", L("Portail, badge", "Gate, badge")], ["electricite", L("Électricité", "Electricity")], ["fuite", L("Fuite, toiture", "Leak, roof")], ["communes", L("Parties communes, voirie", "Common areas, roads")], ["autre", L("Autre", "Other")]];
async function ouvrirPanne() {
  if (PRO()) return ouvrirPannePro();
  if (!ZONES) ZONES = await fetch("/data/zones.json").then(r => r.json()).catch(() => null);
  const monEtage = E && E.box.etage != null ? String(E.box.etage) : "0";
  PN = { type: null, etage: monEtage, lieu: "", repere: "", photo: null };
  $("#pn-types").innerHTML = TYPES_PANNE.map(([k, l]) => `<button type="button" class="chip" aria-pressed="false" data-type="${k}">${l}</button>`).join("");
  $("#pn-raccourcis").innerHTML = [[L("Portail d'entrée", "Entrance gate"), "portail"], [L("Quai de chargement", "Loading bay"), "quai"], [L("Ascenseur", "Lift"), "ascenseur"]].map(([l]) => `<button type="button" class="lien-b" data-lieu="${l}">${l}</button>`).join("");
  $("#pn-texte").value = ""; $("#pn-fichier").value = ""; $("#pn-apercu").hidden = true; $(".pn-photo").classList.remove("pris"); $("#pn-retour").innerHTML = "";
  dessinerEtages(); placerPin(E ? E.box.nom : null);
  $("#modale-panne").showModal();
}
// Locataire pro : le plan du parc remplace les étages ; le repère se pose sur la cellule la plus proche.
function ouvrirPannePro() {
  PN = { type: null, etage: "parc", lieu: "", repere: "", photo: null };
  $("#pn-types").innerHTML = TYPES_PANNE_PRO.map(([k, l]) => `<button type="button" class="chip" aria-pressed="false" data-type="${k}">${l}</button>`).join("");
  $("#pn-raccourcis").innerHTML = [L("Entrée A", "Gate A"), L("Quai partagé", "Shared bay"), L("Parking, voirie", "Parking, roads")].map(l => `<button type="button" class="lien-b" data-lieu="${l}">${l}</button>`).join("");
  $("#pn-etages").innerHTML = "";
  $("#pn-texte").value = ""; $("#pn-fichier").value = ""; $("#pn-apercu").hidden = true; $(".pn-photo").classList.remove("pris"); $("#pn-retour").innerHTML = "";
  $("#pn-plan").innerHTML = planParc(E.pro.cellule, true);
  placerPin(E.pro.cellule);
  $("#modale-panne").showModal();
}
function dessinerEtages() {
  const et = ZONES ? Object.keys(ZONES.etages) : [];
  $("#pn-etages").innerHTML = et.map(n => `<button type="button" class="chip" aria-pressed="${n === PN.etage}" data-etage="${n}">${nomEtage(n)}</button>`).join("");
  const z = ZONES && ZONES.etages[PN.etage] || {};
  $("#pn-plan").innerHTML = `<img src="/img/etage-${PN.etage}.webp" alt="" width="1536" height="1024"><svg viewBox="0 0 1536 1024" aria-label="${L("Plan de l'étage : touchez l'endroit du problème", "Floor plan: tap where the problem is")}" role="img">
    ${E && String(E.box.etage) === PN.etage && z[E.box.nom] ? `<polygon class="mien" points="${z[E.box.nom].map(q => q.join(",")).join(" ")}"/>` : ""}<g id="pn-pin"></g></svg>`;
}
// Le repère : sur un box (le plus proche du point touché), ou sur un lieu commun.
function placerPin(nomBox, xy) {
  if (PN.etage === "parc") return placerPinParc(nomBox, xy);
  const z = ZONES && ZONES.etages[PN.etage] || {};
  if (!xy && nomBox && z[nomBox]) xy = centre(z[nomBox]);
  if (!xy) { $("#pn-pin").innerHTML = ""; return; }
  if (!nomBox) { let best = null, dmin = 1e9; for (const [n, pts] of Object.entries(z)) { const [cx, cy] = centre(pts), dd = (cx - xy[0]) ** 2 + (cy - xy[1]) ** 2; if (dd < dmin) { dmin = dd; best = n; } } nomBox = best; }
  const mien = E && nomBox === E.box.nom && String(E.box.etage) === PN.etage;
  PN.lieu = nomBox ? (mien ? L(`Devant mon box ${nomBox}`, `At my unit ${nomBox}`) : L(`Près du box ${nomBox}`, `Near unit ${nomBox}`)) + `, ${nomEtage(PN.etage).toLowerCase()}` : nomEtage(PN.etage);
  PN.repere = `${nomEtage(PN.etage)} · x ${Math.round(xy[0])}, y ${Math.round(xy[1])}`;
  $("#pn-pin").innerHTML = `<circle cx="${xy[0]}" cy="${xy[1]}" r="34" class="halo"/><path class="pin" transform="translate(${xy[0] - 24},${xy[1] - 62}) scale(2)" d="M12 31s-10-9.6-10-17a10 10 0 0 1 20 0c0 7.4-10 17-10 17z"/><circle cx="${xy[0]}" cy="${xy[1] - 34}" r="8" fill="#fff"/>`;
  T("pn-lieu", PN.lieu);
}
function placerPinParc(nom, xy) {
  if (!xy && nom && PARC[nom]) xy = centre(PARC[nom]);
  if (!xy) return;
  if (!nom) {
    // Dans la cour ou près des entrées : lieu commun ; sinon, la cellule la plus proche.
    if (xy[1] > 440 && xy[1] < 590) nom = null;
    else { let best = null, dmin = 1e9; for (const [n, pts] of Object.entries(PARC)) { const [cx, cy] = centre(pts), dd = (cx - xy[0]) ** 2 + (cy - xy[1]) ** 2; if (dd < dmin) { dmin = dd; best = n; } } nom = best; }
  }
  const mien = nom === E.pro.cellule;
  PN.lieu = nom ? (mien ? L(`Ma cellule ${nom}`, `My unit ${nom}`) : L(`Près de la cellule ${nom}`, `Near unit ${nom}`)) : xy[0] < 300 ? L("Cour, près de l'entrée A", "Yard, near gate A") : xy[0] > 1300 ? L("Cour, près du quai et de l'entrée B", "Yard, near the bay and gate B") : L("Cour centrale", "Central yard");
  PN.repere = `${L("Plan du parc", "Site plan")} · x ${Math.round(xy[0])}, y ${Math.round(xy[1])}`;
  $("#pn-pin").innerHTML = `<circle cx="${xy[0]}" cy="${xy[1]}" r="34" class="halo"/><path class="pin" transform="translate(${xy[0] - 24},${xy[1] - 62}) scale(2)" d="M12 31s-10-9.6-10-17a10 10 0 0 1 20 0c0 7.4-10 17-10 17z"/><circle cx="${xy[0]}" cy="${xy[1] - 34}" r="8" fill="#fff"/>`;
  T("pn-lieu", PN.lieu);
}
document.addEventListener("click", e => { if (e.target.closest("[data-panne]")) { e.preventDefault(); ouvrirPanne(); } });
$("#pn-types").addEventListener("click", e => { const b = e.target.closest("[data-type]"); if (!b) return; PN.type = b.dataset.type; $("#pn-types").querySelectorAll(".chip").forEach(x => x.setAttribute("aria-pressed", String(x === b))); });
$("#pn-etages").addEventListener("click", e => { const b = e.target.closest("[data-etage]"); if (!b) return; PN.etage = b.dataset.etage; dessinerEtages(); placerPin(E && String(E.box.etage) === PN.etage ? E.box.nom : null); if (!(E && String(E.box.etage) === PN.etage)) { PN.lieu = nomEtage(PN.etage); PN.repere = ""; T("pn-lieu", L(`${nomEtage(PN.etage)} : touchez l'endroit sur le plan`, `${nomEtage(PN.etage)}: tap the spot on the plan`)); } });
$("#pn-plan").addEventListener("click", e => {
  const svg = $("#pn-plan svg"); if (!svg) return;
  const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
  const p = pt.matrixTransform(svg.getScreenCTM().inverse());
  placerPin(null, [p.x, p.y]);
});
$("#pn-raccourcis").addEventListener("click", e => { const b = e.target.closest("[data-lieu]"); if (!b) return; PN.lieu = b.dataset.lieu; PN.repere = ""; $("#pn-pin").innerHTML = ""; T("pn-lieu", PN.lieu); });
$("#pn-fichier").addEventListener("change", async e => {
  const f = e.target.files[0]; if (!f) return;
  try { PN.photo = await reduire(f); const a = $("#pn-apercu"); a.src = PN.photo; a.hidden = false; $(".pn-photo").classList.add("pris"); }
  catch (er) { PN.photo = null; $("#pn-retour").innerHTML = KO(er.message); }
});
$("#form-panne").addEventListener("submit", async e => {
  e.preventDefault();
  if (!PN.type) { $("#pn-retour").innerHTML = KO(L("Choisissez le type de problème.", "Choose the type of problem.")); return; }
  const b = $("#pn-envoyer"); b.disabled = true; b.textContent = L("Envoi…", "Sending…");
  try {
    const d = await api({ action: "panne", type: PN.type, lieu: PN.lieu, repere: PN.repere, texte: $("#pn-texte").value, photo: PN.photo });
    $("#modale-panne").close();
    aideCharge = false; ticketOuvert = null;
    if (location.hash !== "#aide") location.hash = "#aide"; else chargerAide();
    setTimeout(() => { onglet("dem", true); $("#tickets").insertAdjacentHTML("afterbegin", `<div class="aide-ok">${OK(L("Problème signalé à l'équipe technique. Vous suivez l'intervention ici.", "Problem reported to the maintenance team. Follow the repair here.") + (d.photoRefusee ? L(" (La photo n'a pas pu être jointe.)", " (The photo could not be attached.)") : ""))}</div>`); }, 900);
  } catch (er) { $("#pn-retour").innerHTML = KO(er.message); }
  b.disabled = false; b.textContent = L("Envoyer à l'équipe technique", "Send to the maintenance team");
});

// --- Colis et accès : lus dans Nexudus (livraisons et visiteurs) ---
let SITE = null;
const ICO_COLIS = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8l9-4 9 4-9 4z"/><path d="M3 8v8l9 4 9-4V8M12 12v8"/></svg>`;
function rendreSite() {
  if (!SITE) return;
  const c = SITE.colis;
  if (c === null) $("#colis").innerHTML = `<p class="mute" style="margin:0">${L("Colis indisponibles pour le moment.", "Parcels unavailable right now.")}</p>`;
  else {
    const att = c.filter(x => !x.retire), der = c.find(x => x.retire);
    $("#colis").innerHTML = att.length ? `<p class="colis-titre"><b>${att.length === 1 ? L("1 colis vous attend", "1 parcel is waiting for you") : L(`${att.length} colis vous attendent`, `${att.length} parcels are waiting for you`)}</b></p><ul class="colis-l">${att.map(x => `<li><span class="ci">${ICO_COLIS}</span><span class="ct"><b>${sur(x.nom)}</b><small class="mute">${L("Reçu", "Received")} ${quandCourt(x.recu)} · ${sur(x.ou)}${x.signature ? L(" · signature au retrait", " · signature on collection") : ""}</small></span><button class="btn btn-v petit" type="button" data-retire="${x.id}">${L("Récupéré", "Collected")}</button></li>`).join("")}</ul>`
      : `<p class="colis-vide"><span class="ci">${ICO_COLIS}</span><span><b>${L("Aucun colis en attente", "No parcels waiting")}</b>${der ? `<small class="mute">${L("Dernier récupéré", "Last collected")} ${quandCourt(der.retireLe || der.recu)}</small>` : ""}</span></p>`;
  }
  T("colis-adr", PRO() ? L(`Faites livrer à : ${E.pro.societe || E.client.nom}, cellule ${E.pro.cellule}, ${SITE.adresse}. L'accueil du parc réceptionne en votre absence.`, `Delivery address: ${E.pro.societe || E.client.nom}, unit ${E.pro.cellule}, ${SITE.adresse}. Site reception signs for it when you're out.`) : L(`Faites livrer à : ${SITE.adresse}, à votre nom, box ${E ? E.box.nom : ""}. L'accueil réceptionne et vous prévient.`, `Delivery address: ${SITE.adresse}, in your name, unit ${E ? E.box.nom : ""}. Reception signs for it and lets you know.`));
  const a = SITE.acces;
  $("#acces-liste").innerHTML = a === null ? `<li class="mute">${L("Accès indisponibles pour le moment.", "Access unavailable right now.")}</li>` : a.length ? a.map(v => `<li><span class="av" aria-hidden="true">${sur((v.nom || "?").trim()[0].toUpperCase())}</span><span class="ct"><b>${sur(v.nom)}</b><small class="mute">${sur(motifTrad(v.motif))} · ${jour(v.quand)} · ${heure(v.quand)}</small></span><span class="code-a">${v.arrive ? L("Arrivé", "Arrived") : v.code ? `${L("Code", "Code")} ${sur(v.code)}` : L("Accès envoyé", "Access sent")}</span></li>`).join("") : `<li class="vide mute">${L("Aucun accès prévu.", "No access planned.")}</li>`;
}
const motifTrad = m => EN ? ({ "Livraison": "Delivery", "Déménageurs": "Movers", "Collaborateur": "Colleague", "Artisan, technicien": "Tradesperson" })[m] || m : m;
async function chargerSite() {
  try { const r = await fetch("/api/espace?site"); const d = await r.json(); if (!d.ok) throw new Error(d.erreur); SITE = d; rendreSite(); }
  catch (er) { $("#colis").innerHTML = KO(er.message); }
}
$("#colis").addEventListener("click", async e => {
  const b = e.target.closest("[data-retire]"); if (!b) return; b.disabled = true;
  try { await api({ action: "colis-retire", colis: +b.dataset.retire }); const x = SITE.colis.find(c => c.id === +b.dataset.retire); if (x) { x.retire = true; x.retireLe = new Date().toISOString(); } rendreSite(); }
  catch (er) { b.disabled = false; $("#colis").insertAdjacentHTML("beforeend", KO(er.message)); }
});
// Donner un accès ponctuel : motif, personne, jour et créneau -> visiteur Nexudus
const MOTIFS_A = [["livraison", L("Livraison", "Delivery")], ["demenageurs", L("Déménageurs", "Movers")], ["collaborateur", L("Collaborateur", "Colleague")], ["artisan", L("Artisan", "Tradesperson")]];
let AC = { motif: "livraison", j: 0, c: 0 };
function dessinerAcces() {
  $("#ac-motifs").innerHTML = MOTIFS_A.map(([k, l]) => `<button type="button" class="chip" aria-pressed="${k === AC.motif}" data-motif="${k}">${l}</button>`).join("");
  $("#ac-jours").innerHTML = J.map((x, i) => `<button type="button" class="chip jour" aria-pressed="${i === AC.j}" data-j="${i}"><small>${x.j}</small><b>${x.n}</b></button>`).join("");
  $("#ac-creneaux").innerHTML = C.map((x, i) => `<button type="button" class="chip" aria-pressed="${i === AC.c}" data-c="${i}"${passe(AC.j, i) ? ` disabled title="${L("Créneau déjà commencé", "Slot already started")}"` : ""}>${x}</button>`).join("");
}
$("#acces-donner").addEventListener("click", () => {
  AC = { motif: "livraison", j: 0, c: 0 }; if (passe(0, 0)) { const i = CR.findIndex((_, k) => !passe(0, k)); if (i >= 0) AC.c = i; else AC.j = 1; }
  ["#ac-nom", "#ac-email", "#ac-tel"].forEach(s => { $(s).value = ""; }); $("#ac-retour").innerHTML = "";
  dessinerAcces(); $("#modale-acces").showModal(); $("#ac-nom").focus();
});
$("#form-acces").addEventListener("click", e => {
  const m = e.target.closest("[data-motif]"), j = e.target.closest("[data-j]"), c = e.target.closest("[data-c]");
  if (m) AC.motif = m.dataset.motif; else if (j) { AC.j = +j.dataset.j; if (passe(AC.j, AC.c)) { const i = CR.findIndex((_, k) => !passe(AC.j, k)); AC.c = i >= 0 ? i : 0; } } else if (c && !c.disabled) AC.c = +c.dataset.c; else return;
  dessinerAcces();
});
$("#form-acces").addEventListener("submit", async e => {
  e.preventDefault();
  const b = $("#ac-envoyer"); b.disabled = true; b.textContent = L("Enregistrement dans Nexudus…", "Saving in Nexudus…");
  try {
    const quand = heureDeParis(J[AC.j].iso, CR[AC.c][0]).toISOString();
    const d = await api({ action: "acces", nom: $("#ac-nom").value, email: $("#ac-email").value, tel: $("#ac-tel").value, motif: AC.motif, quand });
    $("#modale-acces").close();
    if (SITE && SITE.acces) { SITE.acces.push({ id: d.acces.id, nom: d.acces.nom, quand: d.acces.quand, motif: d.acces.motif, code: d.acces.code }); SITE.acces.sort((a, b) => a.quand < b.quand ? -1 : 1); rendreSite(); }
    $("#acces-retour").innerHTML = OK(L(`Accès donné à ${sur(d.acces.nom)} pour ${J[AC.j].j.toLowerCase()} ${J[AC.j].n}, ${C[AC.c]}. ${d.acces.code ? `Son code : ${sur(d.acces.code)}.` : "Nexudus lui envoie son accès par e-mail."}`, `Access given to ${sur(d.acces.nom)} for ${J[AC.j].j} ${J[AC.j].n}, ${C[AC.c]}. ${d.acces.code ? `Their code: ${sur(d.acces.code)}.` : "Nexudus emails them their access."}`));
  } catch (er) { $("#ac-retour").innerHTML = KO(er.message); }
  b.disabled = false; b.textContent = L("Donner l'accès", "Give access");
});
$("#acces-permanent").addEventListener("click", () => { $("#au-nom").value = ""; $("#au-contact").value = ""; $("#au-retour").innerHTML = ""; $("#modale-autoriser").showModal(); $("#au-nom").focus(); });
$("#form-autoriser").addEventListener("submit", async e => {
  e.preventDefault(); const b = $("#au-envoyer"); b.disabled = true;
  try { await api({ action: "autoriser", nom: $("#au-nom").value, contact: $("#au-contact").value }); $("#modale-autoriser").close(); aideCharge = false; $("#acces-retour").innerHTML = OK(L("Demande envoyée à l'équipe. Vous la suivez dans Aide, rubrique Mes demandes.", "Request sent to the team. Follow it in Help, under My requests.")); }
  catch (er) { $("#au-retour").innerHTML = KO(er.message); }
  b.disabled = false;
});
chargerSite();

// Plan, une fois l'état connu.
const attendre = setInterval(() => { if (E) { clearInterval(attendre); if (!E.pro) plan(E.box.etage, E.box.nom); } }, 200);

// ---------- Aide (helpdesk Nexudus) ----------
const sur = t => String(t || "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const quandCourt = d => `${jour(d)}, ${heure(d)}`;
// ---------- Aide : trois onglets (demandes, écrire, FAQ) ; sur mobile, une demande s'ouvre en plein écran ----------
let TICKETS = [], ongletChoisi = null, ticketOuvert = null;
const mobile = () => matchMedia("(max-width: 767.98px)").matches;
function onglet(o, choisi) {
  if (choisi) ongletChoisi = o;
  document.querySelectorAll("[data-ao]").forEach(b => b.setAttribute("aria-selected", String(b.dataset.ao === o)));
  ["dem", "new", "faq"].forEach(k => { $("#av-" + k).hidden = k !== o; });
}
document.querySelectorAll("[data-ao]").forEach(b => b.addEventListener("click", () => onglet(b.dataset.ao, true)));
$(".aide-onglets").addEventListener("keydown", e => {
  if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return;
  const l = [...document.querySelectorAll("[data-ao]")], i = l.findIndex(b => b.getAttribute("aria-selected") === "true");
  const n = l[(i + (e.key === "ArrowRight" ? 1 : -1) + l.length) % l.length]; onglet(n.dataset.ao, true); n.focus();
});
const etatTicket = t => t.ferme ? ["ferme", L("Résolue", "Resolved")] : t.fil.length && !t.fil[t.fil.length - 1].moi ? ["recue", L("Réponse reçue", "Reply received")] : ["ouvert", L("En cours", "Open")];
const auteur = m => m.moi ? L("Vous", "You") : (!m.auteur || m.auteur === "Équipe StockBox" ? L("Équipe StockBox", "StockBox team") : sur(m.auteur));
const filHtml = t => `<div class="fil">${t.fil.map(m => `<div class="bulle ${m.moi ? "moi" : ""}">${sur(m.texte)}<small>${auteur(m)} · ${quandCourt(m.date)}</small></div>`).join("")}</div>`;
const repHtml = t => t.ferme ? `<p class="mute s13" style="margin:0">${L("Demande résolue. Pour une suite, écrivez une nouvelle demande.", "Request resolved. For a follow-up, send a new request.")}</p>` : `<form class="repondre" data-rep="${t.id}"><input maxlength="2000" placeholder="${L("Répondre à l'équipe…", "Reply to the team…")}" aria-label="${L("Votre réponse", "Your reply")}"><button class="ajout" type="submit">${L("Envoyer", "Send")}</button></form>`;
function rendreTickets() {
  const ouverts = TICKETS.filter(t => !t.ferme);
  const nb = $("#ao-nb"); nb.hidden = !ouverts.length; nb.textContent = ouverts.length;
  if (ticketOuvert === null && ouverts.length) ticketOuvert = ouverts[0].id;
  $("#tickets").innerHTML = TICKETS.length ? TICKETS.map(t => {
    const [c, l] = etatTicket(t), der = t.fil[t.fil.length - 1], ouvert = t.id === ticketOuvert;
    return `<div class="ticket gl${ouvert ? " deplie" : ""}${t.ferme ? " clos" : ""}" data-ticket="${t.id}">
      <button type="button" class="h" data-voir="${t.id}" aria-expanded="${ouvert}">${c === "recue" ? '<span class="pt" aria-hidden="true"></span>' : ""}<span class="tx"><b>${sur(t.sujet)}</b><span class="mute s13 meta">${sur(t.departement || "")} · ${quandCourt(t.date)}</span><span class="apercu">${der ? (der.moi ? L("Vous : ", "You: ") : L("Équipe : ", "Team: ")) + sur(der.texte) : ""}</span></span><span class="badge ${c}">${l}</span><span class="chev" aria-hidden="true">›</span></button>
      <div class="corps">${filHtml(t)}${repHtml(t)}</div>
    </div>`; }).join("") : `<div class="gl" style="padding:20px"><p class="mute" style="margin:0">${L(`Aucune demande pour l'instant. <a href="#aide" data-ao-lien="new">Écrire à l'équipe</a> ou parcourir les <a href="#aide" data-ao-lien="faq">questions fréquentes</a>.`, `No requests yet. <a href="#aide" data-ao-lien="new">Write to the team</a> or browse the <a href="#aide" data-ao-lien="faq">FAQ</a>.`)}</p></div>`;
  if (!$("#conv-plein").hidden) ouvrirPlein(+$("#conv-plein").dataset.t);
}
function ouvrirPlein(id) {
  const t = TICKETS.find(x => x.id === id); if (!t) return;
  const [c, l] = etatTicket(t), z = $("#conv-plein");
  z.dataset.t = id;
  z.innerHTML = `<div class="cp-tete"><button type="button" class="cp-retour" data-fermer-plein aria-label="${L("Retour aux demandes", "Back to requests")}">‹</button><span class="tx"><b>${sur(t.sujet)}</b><span class="mute s13">${sur(t.departement || "")} · ${jourMois(t.date)}</span></span><span class="badge ${c}">${l}</span></div>
    <div class="cp-corps">${filHtml(t)}</div><div class="cp-pied">${repHtml(t)}</div>`;
  z.hidden = false; document.body.classList.add("plein-ouvert");
  const c2 = z.querySelector(".cp-corps"); c2.scrollTop = c2.scrollHeight;
  z.querySelector(".cp-retour").focus();
}
function fermerPlein() { const z = $("#conv-plein"), id = z.dataset.t; z.hidden = true; document.body.classList.remove("plein-ouvert"); const b = document.querySelector(`[data-voir="${id}"]`); if (b) b.focus(); }
$("#tickets").addEventListener("click", e => {
  const l = e.target.closest("[data-ao-lien]"); if (l) { e.preventDefault(); onglet(l.dataset.aoLien, true); return; }
  const b = e.target.closest("[data-voir]"); if (!b) return;
  const id = +b.dataset.voir;
  if (mobile()) { ouvrirPlein(id); return; }
  ticketOuvert = ticketOuvert === id ? -1 : id; rendreTickets();
});
$("#conv-plein").addEventListener("click", e => { if (e.target.closest("[data-fermer-plein]")) fermerPlein(); });
document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("#conv-plein").hidden) fermerPlein(); });
window.addEventListener("hashchange", () => { if (!$("#conv-plein").hidden) fermerPlein(); });
async function chargerAide() {
  aideCharge = true;
  try {
    const d = await api_get_aide();
    dep = dep || d.departements[0].id;
    FAQ = d.faq || []; rendreFaq();
    $("#departements").innerHTML = d.departements.map(x => `<button type="button" class="chip" aria-pressed="${x.id === dep}" data-dep="${x.id}">${sur(x.nom)}</button>`).join("");
    TICKETS = d.tickets || []; rendreTickets();
    if (!ongletChoisi) onglet(TICKETS.some(t => !t.ferme) ? "dem" : "faq");
  } catch (er) { $("#tickets").innerHTML = KO(er.message); aideCharge = false; }
}
async function api_get_aide() {
  const r = await fetch("/api/espace?aide");
  const d = await r.json().catch(() => ({ ok: false, erreur: L("Réponse illisible.", "Unreadable response.") }));
  if (d.connexion) { location.replace(RACINE + "/connexion/?suite=%23aide"); throw new Error(L("Connexion requise", "Sign-in required")); }
  if (!d.ok) throw new Error(tr(d.erreur) || L("Erreur", "Error"));
  return d;
}
$("#departements").addEventListener("click", e => { const b = e.target.closest("[data-dep]"); if (!b) return; dep = +b.dataset.dep; $("#departements").querySelectorAll("[data-dep]").forEach(x => x.setAttribute("aria-pressed", String(+x.dataset.dep === dep))); });
$("#ticket").addEventListener("submit", async e => {
  e.preventDefault();
  const b = $("#t-envoyer"), sujet = $("#t-sujet").value.trim(), message = $("#t-message").value.trim();
  if (sujet.length < 3 || message.length < 5) { $("#ticket-retour").innerHTML = KO(L("Indiquez un sujet et décrivez votre demande.", "Enter a subject and describe your request.")); return; }
  b.disabled = true; b.textContent = L("Envoi dans Nexudus…", "Sending to Nexudus…");
  try {
    await api({ action: "ticket", departement: dep, sujet, message });
    $("#ticket-retour").innerHTML = ""; $("#t-sujet").value = ""; $("#t-message").value = "";
    ticketOuvert = null; await chargerAide(); onglet("dem", true);
    $("#tickets").insertAdjacentHTML("afterbegin", `<div class="aide-ok">${OK(L("Demande envoyée. Elle est dans le helpdesk de l'équipe StockBox.", "Request sent. It is in the StockBox team's helpdesk."))}</div>`);
  } catch (er) { $("#ticket-retour").innerHTML = KO(er.message); }
  b.disabled = false; b.textContent = L("Envoyer ma demande", "Send my request");
});
async function envoyerReponse(e) {
  const f = e.target.closest("[data-rep]"); if (!f) return; e.preventDefault();
  const i = f.querySelector("input"), v = i.value.trim(); if (!v) return;
  f.querySelector("button").disabled = true;
  try { await api({ action: "repondre", ticket: +f.dataset.rep, message: v }); ticketOuvert = +f.dataset.rep; await chargerAide(); }
  catch (er) { f.insertAdjacentHTML("afterend", KO(er.message)); f.querySelector("button").disabled = false; }
}
$("#tickets").addEventListener("submit", envoyerReponse);
$("#conv-plein").addEventListener("submit", envoyerReponse);
// La FAQ vient de Nexudus : on n'en garde que le texte (paragraphes simples), sans balises.
const texte = h => { const d = document.createElement("div"); d.innerHTML = h; return d.textContent.trim(); };
function rendreFaq() {
  const q = $("#faq-q").value.trim().toLowerCase();
  const l = FAQ.filter(a => !q || (a.question + " " + texte(a.reponse)).toLowerCase().includes(q));
  let g = null;
  $("#faq").innerHTML = l.length ? l.map(a => (a.groupe !== g ? `<div class="faq-g">${sur(g = a.groupe)}</div>` : "") + `<details><summary>${sur(a.question)}</summary><div class="rep"><p>${sur(texte(a.reponse))}</p></div></details>`).join("")
    : `<p class="mute" style="margin:6px 0 0">${L("Pas de réponse toute faite. Envoyez-nous une demande, l'équipe vous répond.", "No ready-made answer. Send us a request and the team will reply.")}</p>`;
}
$("#faq-q").addEventListener("input", rendreFaq);
// ---------- Historique ----------
// Libellés de l'historique (écrits par le serveur en français) pour la page anglaise.
const HIST_EN = [[/^Début du contrat /, "Contract start: "], [/^Fin du contrat /, "Contract end: "], [/^Souscription : /, "Insurance taken: "], [/^Facture /, "Invoice "], [/^Réservation : /, "Booking: "], [/^Passage au portail$/, "Through the gate"], [/^Passage au box$/, "Visit to the unit"], [/^Demande : /, "Request: "],
  [/ · box /, " · unit "], [/ € par mois, sans engagement$/, " € a month, no minimum term"], [/^Préavis donné$/, "Notice given"], [/^Contrat terminé$/, "Contract ended"], [/^Ajoutée au loyer mensuel$/, "Added to the monthly rent"], [/ · payée$/, " · paid"], [/ · à payer$/, " · to pay"],
  [/^Facturé$/, "Invoiced"], [/^Sur la prochaine facture$/, "On the next invoice"], [/^À venir$/, "Upcoming"], [/^Passée$/, "Past"], [/^Ouverture enregistrée$/, "Opening recorded"], [/^Portail ouvert$/, "Gate opened"], [/^Résolue$/, "Resolved"], [/^En cours$/, "Open"]];
const trH = t => EN ? HIST_EN.reduce((s, [a, b]) => s.replace(a, b), String(t)) : t;
const COUL = { contrat: "#7FE0B4", fin: "#FF8A7A", assurance: "#9EC9FF", facture: "#FFB061", achat: "#F28C28", reservation: "#C9A7FF", passage: "#3EE09A", demande: "#FFE08A" };
async function chargerHistorique() {
  if (Date.now() - histT < 30e3) return; histT = Date.now();
  try {
    const r = await fetch("/api/espace?historique"); const d = await r.json();
    if (!d.ok) throw new Error(d.erreur);
    $("#historique").innerHTML = d.evenements.length ? d.evenements.map(e => `<li style="--c:${COUL[e.type] || "#fff"}"><b>${sur(trH(e.titre))}</b><span class="mute">${sur(trH(e.detail || ""))}</span><br><small>${quandCourt(e.date)}</small></li>`).join("") : `<li>${L("Rien pour l'instant.", "Nothing yet.")}</li>`;
  } catch (er) { $("#historique").innerHTML = `<li>${sur(tr(er.message) || L("Historique indisponible.", "History unavailable."))}</li>`; histT = 0; }
}

// ---------- Documents : contrat et attestation rangés dans le dossier client Nexudus ----------
var dossT = 0;
async function chargerDossier() {
  if (Date.now() - dossT < 30e3) return; dossT = Date.now();
  try {
    const r = await fetch("/api/espace?dossier"); const d = await r.json();
    if (!d.ok || !d.fichiers.length) { dossT = d.ok ? Date.now() - 20e3 : 0; return; }      // pas encore rangé : liens par défaut
    for (const type of ["contrat", "assurance"]) {
      const f = d.fichiers.find(x => x.type === type), a = $("#doc-" + type); if (!f || !a) continue;
      a.href = "/api/espace?fichier=" + f.id;
      T(`doc-${type}-d`, L(`Rangé dans votre dossier Nexudus le ${jour(f.date)}${f.signe ? " · signé" : ""}`, `Filed in your Nexudus folder on ${jour(f.date)}${f.signe ? " · signed" : ""}`));
    }
  } catch { dossT = 0; }
}

// ---------- Mes passages (Venues) ----------
function rendrePassages() {
  const el = $("#passages"); if (!el || PASSAGES === null) return;
  let l = PASSAGES.slice(0, 8), exemple = false;
  if (!l.length && E && E.demo) { exemple = true; l = [3, 11, 26].map(j => new Date(Date.now() - j * 864e5 - 5 * 3600e3).toISOString()); }
  el.innerHTML = l.length ? l.map(d => `<li><span class="pp"></span><span><b>${quandDit(d)}</b><small class="mute">${jour(d)} · ${L("passage au portail", "through the gate")}${exemple ? L(" · exemple", " · example") : ""}</small></span></li>`).join("")
    : `<li class="vide"><span>${L("Vos passages s'afficheront ici.", "Your visits will show here.")}</span></li>`;
}

// ---------- Prélèvement automatique (SEPA, simulé) ----------
// Le mandat signé ici est rangé dans le dossier client Nexudus ; l'IBAN complet n'est jamais conservé.
function rendreMoyen(m) {
  const typeM = m && (m.sepa ? L("Prélèvement SEPA", "SEPA direct debit") : m.type);
  T("moyen", m ? `${typeM}${m.fin ? " •••• " + m.fin : ""}` : L("Pas encore en place", "Not set up yet"));
  T("moyen-d", m ? (m.sepa ? L(`Mandat ${m.rum || ""} signé le ${jour(m.signe)}`, `Mandate ${m.rum || ""} signed on ${jour(m.signe)}`) + (m.titulaire ? " · " + m.titulaire : "") : L("Utilisé à chaque échéance", "Used for every payment")) : L("Mettez en place le prélèvement : vos échéances seront réglées sans y penser", "Set up direct debit and your payments are taken care of"));
  $("#moyen-modifier").textContent = m ? L("Changer de compte", "Change account") : L("Mettre en place", "Set up");
}
async function chargerPaiement() {
  try { const r = await fetch("/api/espace?paiement"); const d = await r.json(); if (!d.ok) throw new Error(d.erreur); rendreMoyen(d.moyen); }
  catch (er) { T("moyen", L("Indisponible", "Unavailable")); T("moyen-d", tr(er.message) || L("Nexudus ne répond pas pour le moment.", "Nexudus is not responding right now.")); }
}
function ouvrirSepa() {
  $("#sepa-retour").innerHTML = ""; $("#sepa-accord").checked = false; $("#sepa-iban").value = "";
  $("#sepa-titulaire").value = (E && E.client.nom) || "";
  const dues = E ? E.factures.filter(f => !f.payee && f.du > 0) : [];
  $("#sepa-du").hidden = !dues.length; if (dues.length) $("#sepa-du").textContent = $("#du-note").textContent;
  $("#modale-sepa").showModal(); $("#sepa-iban").focus();
}
$("#moyen-modifier").addEventListener("click", ouvrirSepa);
document.addEventListener("click", ev => {
  const b = ev.target.closest("[data-sepa]"); if (!b) return;
  ev.preventDefault();
  if (location.hash !== "#paiements") location.hash = "#paiements";
  setTimeout(ouvrirSepa, 220);
});
document.querySelectorAll("#modale-sepa [data-fermer]").forEach(b => b.addEventListener("click", () => $("#modale-sepa").close()));
$("#sepa-iban").addEventListener("input", e => { const i = e.target, v = i.value.replace(/\s+/g, "").toUpperCase(); i.value = v.replace(/(.{4})/g, "$1 ").trim(); });
$("#form-sepa").addEventListener("submit", async e => {
  e.preventDefault();
  const b = $("#sepa-signer"); b.disabled = true; b.textContent = L("Signature…", "Signing…");
  try {
    const d = await api({ action: "sepa", titulaire: $("#sepa-titulaire").value, iban: $("#sepa-iban").value, accord: $("#sepa-accord").checked });
    rendreMoyen(d.moyen); if (E) { E.moyen = d.moyen; remplir(E); }
    dossT = 0; $("#modale-sepa").close();
    $("#moyen-retour").innerHTML = OK(L("Prélèvement en place. Le mandat est rangé dans votre dossier Nexudus et votre portail membre.", "Direct debit set up. The mandate is filed in your Nexudus folder and your member portal."));
  } catch (er) { $("#sepa-retour").innerHTML = KO(er.message); }
  b.disabled = false; b.textContent = L("Signer le mandat", "Sign the mandate");
});

// ---------- Atlas (connaît le compte, agit dans Nexudus) ----------
const HIST = [];
function bulle(texte, moi, attente) { const d = document.createElement("div"); d.className = "m" + (moi ? " moi" : "") + (attente ? " attente" : ""); d.textContent = texte; $("#atlas-fil").appendChild(d); $("#atlas-fil").scrollTop = 1e6; return d; }
function ouvrirAtlas() {
  $("#atlas").hidden = false; $("#atlas-fab").hidden = true; $("#atlas-fab").setAttribute("aria-expanded", "true");
  if (!HIST.length && !$("#atlas-fil").children.length) bulle(L(`Bonjour${E && E.client.prenom ? " " + E.client.prenom : ""}. Je connais votre box et votre contrat : je peux ouvrir le portail, préparer votre venue, ouvrir une demande ou répondre à vos questions.`, `Hello${E && E.client.prenom ? " " + E.client.prenom : ""}. I know your unit and your contract: I can open the gate, prepare your visit, open a request or answer your questions.`));
  setTimeout(() => $("#atlas-in").focus(), 50);
}
function fermerAtlas() { $("#atlas").hidden = true; $("#atlas-fab").hidden = false; $("#atlas-fab").setAttribute("aria-expanded", "false"); }
document.addEventListener("click", e => { if (e.target.closest("[data-ouvrir-atlas]")) { e.preventDefault(); ouvrirAtlas(); } });
$("#atlas-x").addEventListener("click", fermerAtlas);
document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("#atlas").hidden) fermerAtlas(); });
async function envoyerAtlas(texte) {
  if (!texte.trim()) return;
  $("#atlas-sugg").hidden = true; bulle(texte, true); HIST.push({ role: "user", content: texte });
  const att = bulle(L("Atlas regarde votre compte…", "Atlas is checking your account…"), false, true); $("#atlas-in").disabled = true;
  try {
    const d = await api({ action: "atlas", historique: HIST, langue: EN ? "en" : "fr" });
    const rep = d.texte || L("C'est fait.", "Done.");
    att.remove(); bulle(rep); HIST.push({ role: "assistant", content: rep });
    if ((d.rafraichir || []).length) { charger(); histT = 0; aideCharge = false; compteCharge = false; const p = location.hash.slice(1); if (p === "aide") chargerAide(); if (p === "compte") chargerCompte(); if (p === "paiements") { chargerHistorique(); chargerDossier(); chargerPaiement(); } }
  } catch (er) { att.remove(); bulle(tr(er.message) || L("Atlas ne répond pas pour le moment.", "Atlas is not responding right now.")); }
  $("#atlas-in").disabled = false; $("#atlas-in").focus();
}
$("#atlas-f").addEventListener("submit", e => { e.preventDefault(); const v = $("#atlas-in").value; $("#atlas-in").value = ""; envoyerAtlas(v); });
$("#atlas-sugg").addEventListener("click", e => { const b = e.target.closest("button"); if (b) envoyerAtlas(b.textContent); });
if (location.hash === "#atlas") { history.replaceState(null, "", "#box"); setTimeout(ouvrirAtlas, 600); }

// ---------- Mon compte (fiche client Nexudus) : enregistrement automatique ----------
// Chaque champ est écrit dans Nexudus quand on le quitte, les interrupteurs dès qu'on les touche.
// Les écritures passent l'une après l'autre (Nexudus relit la fiche avant chaque mise à jour).
const SAUVE = {};                                                    // dernière valeur enregistrée par champ
function remplirCompte(c) {
  document.querySelectorAll("#fiche-compte [data-c]").forEach(i => {
    if (i.type === "checkbox") i.checked = !!c[i.dataset.c]; else if (document.activeElement !== i) i.value = c[i.dataset.c] || "";
    SAUVE[i.dataset.c] = i.type === "checkbox" ? i.checked : i.value;
  });
  $("#c-email").value = c.email || "";
  T("c-paiement", c.paiement ? (EN ? c.paiement.replace(/^Prélèvement SEPA/, "SEPA direct debit") : c.paiement) : L("Aucun", "None"));
  T("c-depuis", c.depuis ? new Date(c.depuis).toLocaleDateString(LOC, { day: "numeric", month: "long", year: "numeric" }) : "—");
  T("c-ref", String(c.reference || "—"));
  T("compte-kick", c.email || "");
}
async function chargerCompte() {
  compteCharge = true;
  try {
    const r = await fetch("/api/espace?compte"); const d = await r.json();
    if (d.connexion) return location.replace(RACINE + "/connexion/?suite=%23compte");
    if (!d.ok) throw new Error(d.erreur); DEMO = d.demo; remplirCompte(d.compte);
  } catch (er) { $("#compte-retour").innerHTML = KO(er.message || L("Fiche illisible.", "Profile unreadable.")); compteCharge = false; }
}
// Indicateur à côté du libellé du champ, message d'erreur sous le champ.
function etatChamp(i) {
  if (i.type === "checkbox") return $("#etat-notif");
  const champ = i.closest(".champ"), lab = champ.querySelector("label");
  let e = champ.querySelector(".etat-champ");
  if (!e) { e = document.createElement("span"); e.className = "etat-champ"; e.setAttribute("aria-live", "polite"); lab.after(e); champ.classList.add("avec-etat"); }
  return e;
}
function erreurChamp(i, m) {
  const champ = i.closest(".champ"); if (!champ) return;
  let e = champ.querySelector(".err-champ");
  if (!m) { if (e) e.remove(); i.removeAttribute("aria-invalid"); return; }
  if (!e) { e = document.createElement("div"); e.className = "err-champ"; e.id = "err-" + i.id; champ.appendChild(e); }
  e.textContent = m; i.setAttribute("aria-invalid", "true"); i.setAttribute("aria-describedby", e.id);
}
let file = Promise.resolve();
function enregistrer(i) {
  const k = i.dataset.c, v = i.type === "checkbox" ? i.checked : i.value.trim();
  if (i.type !== "checkbox" && v === String(SAUVE[k] ?? "").trim()) return;
  const etat = etatChamp(i);
  etat.className = "etat-champ en-cours"; etat.textContent = L("Enregistrement…", "Saving…");
  file = file.then(async () => {
    try {
      const d = await api({ action: "compte", champs: { [k]: v } });
      SAUVE[k] = v; erreurChamp(i, null);
      etat.className = "etat-champ fait"; etat.textContent = L("Enregistré ✓", "Saved ✓");
      if (k === "nom" && d.compte.nom) { T("prenom", " " + d.compte.nom.split(" ")[0]); T("pm-nom", d.compte.nom); }
      setTimeout(() => { if (etat.textContent === L("Enregistré ✓", "Saved ✓")) { etat.textContent = ""; etat.className = "etat-champ"; } }, 2600);
    } catch (er) {
      etat.className = "etat-champ"; etat.textContent = "";
      if (i.type === "checkbox") { i.checked = !!SAUVE[k]; $("#compte-retour").innerHTML = KO(er.message); }
      else erreurChamp(i, tr(er.message) || L("Nexudus n'a pas pu enregistrer ce champ.", "Nexudus could not save this field."));
    }
  });
}
$("#fiche-compte").addEventListener("submit", e => e.preventDefault());
document.querySelectorAll("#fiche-compte input[data-c]").forEach(i => {
  if (i.type === "checkbox") i.addEventListener("change", () => enregistrer(i));
  else { i.addEventListener("blur", () => enregistrer(i)); i.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); i.blur(); } }); i.addEventListener("input", () => erreurChamp(i, null)); }
});
$("#mdp").addEventListener("click", async ev => {
  const b = ev.currentTarget; b.disabled = true;
  try { const d = await api({ action: "motdepasse" }); $("#mdp-retour").innerHTML = OK(L(`Lien envoyé par Nexudus à ${sur(d.email)}. Il est valable peu de temps.`, `Link sent by Nexudus to ${sur(d.email)}. It is valid for a short time only.`)); }
  catch (er) { $("#mdp-retour").innerHTML = KO(er.message); b.disabled = false; }
});
montrer();
// Les ancres de page portent le même nom qu'un élément (#compte, #paiement…) : on reste en haut de page.
requestAnimationFrame(() => scrollTo(0, 0));
