// Espace client StockBox : tout est lu et écrit dans Nexudus via /api/espace (voir functions/api/espace.js).
const $ = s => document.querySelector(s);
const T = (k, v) => document.querySelectorAll(`[data-t="${k}"]`).forEach(e => { e.textContent = v; });
const eur = v => (Number.isInteger(v) ? v.toLocaleString("fr-FR") : v.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })) + " €";
const jour = d => new Date(d).toLocaleDateString("fr-FR", { day: "numeric", month: "long", timeZone: "Europe/Paris" });
const heure = d => new Date(d).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" }).replace(":", "h");
const quandDit = d => { const x = new Date(d), j = Math.floor((Date.now() - x) / 864e5); return (j < 1 && new Date().toDateString() === x.toDateString() ? "Aujourd'hui" : j < 2 ? "Hier" : x.toLocaleDateString("fr-FR", { weekday: "long", timeZone: "Europe/Paris" }).replace(/^./, c => c.toUpperCase())) + " " + heure(d); };
const OK = t => `<div class="ok"><svg viewBox="0 0 24 24"><path d="M5 12l5 5L20 7"/></svg><span>${t}</span></div>`;
const KO = t => `<div class="ko">${t}</div>`;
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
if (h < 6 || h >= 22) document.querySelectorAll("[data-ouvert]").forEach(e => { e.querySelector("span:last-child").textContent = e.classList.contains("kick") ? "Centre fermé · accès 6h – 22h" : "Fermé"; e.querySelector(".pt").style.background = "#FF8A7A"; });

async function api(corps, essai = 0) {
  const r = await fetch("/api/espace", corps ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corps) } : {});
  const d = await r.json().catch(() => null);
  if (!d) {                                                       // réponse coupée en route : une nouvelle tentative pour une lecture
    if (!corps && essai < 1) { await new Promise(ok => setTimeout(ok, 1200)); return api(corps, essai + 1); }
    throw new Error(`Le serveur n'a pas répondu correctement (code ${r.status}). Rechargez la page.`);
  }
  if (d.connexion) { location.replace("/espace/connexion/?suite=" + encodeURIComponent(location.hash || "")); throw new Error("Connexion requise"); }
  if (!d.ok) throw new Error(d.erreur || "Erreur");
  return d;
}

// ---------- Plan de l'étage ----------
async function plan(etage, nom) {
  if (etage == null) return;
  const z = await fetch("/data/zones.json").then(r => r.json()).catch(() => null);
  const p = z && z.etages[etage] && z.etages[etage][nom];
  $("#plan").innerHTML = `<img src="/img/etage-${etage}.webp" alt="" width="1536" height="1024">` + (p ? `<svg viewBox="0 0 1536 1024" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><polygon class="cible" points="${p.map(q => q.join(",")).join(" ")}"/></svg>` : "");
}

// ---------- Remplissage ----------
function remplir(e) {
  E = e;
  $("#bandeau-demo").hidden = !e.demo;
  T("prenom", e.client.prenom ? " " + e.client.prenom : "");
  T("box", e.box.nom || "—");
  T("code", e.codePortail || "—");
  const t = e.box.taille === "C" ? "Casier" : e.box.taille + " m²";
  T("box-detail", `${t} · ${e.box.etageNom || ""}`);
  T("plan-titre", `${e.box.etageNom}, box ${e.box.nom}`);
  T("mini-box", `Box ${e.box.nom} · ${t}`);
  // Total réellement facturé chaque mois (Nexudus : loyer + produits du contrat), avec son détail.
  const mensuel = e.contrat.prix || e.contrat.loyer;
  const detail = e.assurance ? `${eur(e.contrat.loyer)} de loyer + ${eur(e.assurance.prix)} d'assurance` : `${eur(e.contrat.loyer)} de loyer`;
  T("mini-loyer", `${eur(mensuel)} par mois`); $("[data-t=mini-loyer]").title = detail;
  T("pm-box", `Box ${e.box.nom} · ${t} · ${eur(mensuel)} par mois`); $("[data-t=pm-box]").title = detail;
  T("maj", "à " + heure(e.maj));
  T("assurance-pill", e.assurance ? `Assuré · ${e.assurance.nom.replace(/^Assurance contenu\s*[—-]\s*/i, "")}` : "Sans assurance StockBox");
  T("passage", e.dernierPassage ? quandDit(e.dernierPassage) : "Aucun pour l'instant");
  T("passage-detail", e.dernierPassage ? "Enregistré dans Nexudus" : "Vos passages s'afficheront ici");
  T("echeance", e.contrat.prochaineEcheance ? `${eur(mensuel)} · ${jour(e.contrat.prochaineEcheance)}` : eur(mensuel));
  T("echeance-detail", e.contrat.fin ? `Fin du contrat le ${jour(e.contrat.fin)}` : e.moyen ? (e.moyen.sepa ? `Prélèvement SEPA •••• ${e.moyen.fin}` : "Prélèvement automatique") : "Prélèvement pas encore en place");
  // Factures à régler : une seule source, Nexudus (montant dû de chaque facture).
  const dues = e.factures.filter(f => !f.payee && f.du > 0), du = dues.reduce((a, f) => a + f.du, 0);
  $("#bandeau-du").hidden = !dues.length;
  const sepa = e.moyen && e.moyen.sepa;
  $("#bandeau-du").classList.toggle("prevu", !!sepa);
  if (dues.length) {
    T("du-texte", sepa ? `${dues.length} facture${dues.length > 1 ? "s" : ""} · ${eur(du)} · prélevée${dues.length > 1 ? "s" : ""} le ${jourMois(datePrelevement(dues[0]))}` : `${dues.length} facture${dues.length > 1 ? "s" : ""} à régler · ${eur(du)}`);
    const a = $("#du-payer");
    if (sepa) { a.textContent = "Voir"; a.href = "#paiements"; a.removeAttribute("target"); a.className = "btn btn-v petit"; }
    const dates = dues.map(datePrelevement), immediat = dates.every(d => d - Date.now() < 2 * 864e5);
    T("du-note", sepa ? "" : dues.length > 1
      ? `Les ${dues.length} factures (${eur(du)}) seront prélevées ${immediat ? "dès la mise en place" : "à leur échéance"}.`
      : `La facture de ${eur(du)} sera prélevée ${immediat ? "dès la mise en place" : "le " + jourMois(dates[0])}.`);
    $("#du-note").hidden = !!sepa;
    if (!sepa) { a.textContent = "Activer le prélèvement"; a.href = "#paiements"; a.removeAttribute("target"); a.dataset.sepa = "1"; a.className = "btn btn-tg petit"; }
    else delete a.dataset.sepa;
  }
  if (e.prochaineVenue) { T("venue-sur", "Votre prochaine venue"); T("venue-titre", `${jour(e.prochaineVenue.debut)} · ${heure(e.prochaineVenue.debut)}`); T("venue-detail", "Chariot réservé dans Nexudus"); }
  T("venue-kick", `Box ${e.box.nom} · Saint-Ouen`);
  T("initiale", (e.client.prenom || "·").slice(0, 1).toUpperCase());
  T("pm-nom", e.client.nom || "Mon profil"); T("pm-email", e.demo ? "Compte de démonstration" : (e.client.email || ""));
  T("c-box", `${e.box.nom} · ${t} · ${e.box.etageNom || ""}`);
  T("c-loyer", `${eur(mensuel)} par mois`); T("c-loyer-d", detail);
  T("c-echeance", e.contrat.prochaineEcheance ? `${jour(e.contrat.prochaineEcheance)} · ${eur(mensuel)}` : "—");
  T("assurance-pill2", e.assurance ? e.assurance.nom.replace(/^Assurance contenu\s*[—-]\s*/i, "Jusqu'à ") : "Non souscrite");
  if ($("#bloc-attestation")) $("#bloc-attestation").hidden = !e.assurance;
  PASSAGES = e.passages || (e.dernierPassage ? [e.dernierPassage] : []); rendrePassages();
  T("depuis", `Depuis le ${jour(e.contrat.debut)} · sans engagement`);
  T("formule", e.box.formule || "");
  etatPreavis(e);
  if (e.plusGrand) {
    T("plus-texte", `Le box ${e.plusGrand.nom} (${e.plusGrand.taille} m², ${e.plusGrand.etage == e.box.etage ? "même étage" : "étage " + e.plusGrand.etage}) est libre en ce moment, à ${eur(e.plusGrand.prix)} par mois, soit ${eur(e.plusGrand.ecart)} de plus. Nous y déplaçons vos affaires.`);
    T("plus-bouton", `Demander le box ${e.plusGrand.nom}`);
  } else { T("plus-texte", "Aucun box plus grand n'est libre pour l'instant. Atlas peut vous prévenir dès qu'il y en a un."); $("#agrandir").hidden = true; }
  T("assur-texte", e.assurance ? `Votre contrat inclut ${e.assurance.nom} (${eur(e.assurance.prix)} par mois). Vous pouvez demander une couverture différente.` : "Vos biens ne sont pas couverts par l'assurance StockBox. Choisissez une couverture, l'équipe l'ajoute à votre contrat.");
  $("#assurances").innerHTML = e.assurances.filter(a => !e.assurance || a.id !== e.assurance.id).map(a => `<button class="ajout" type="button" data-assur="${a.id}">${a.nom.replace(/^Assurance contenu\s*[—-]\s*/i, "Jusqu'à ")} · ${eur(a.prix)}/mois</button>`).join("");
  $("#liste-factures").innerHTML = e.factures.length ? e.factures.map(f => `<div class="fact"><span>${f.numero}<span class="mute" style="font-size:13px"> · ${jour(f.date)}</span><br><span class="badge ${f.payee ? "payee" : sepa ? "prevu" : "due"}">${f.payee ? "Payée" : f.du > 0 ? (sepa ? `Prélèvement le ${jourMois(datePrelevement(f))}` : `À régler · ${eur(f.du)}`) : "À payer"}</span></span><span class="fact-a"><b style="font-weight:600">${eur(f.total)}</b><a class="lien" href="/api/espace?facture=${f.id}" target="_blank" rel="noopener">Télécharger</a>${!f.payee && f.du > 0 && !sepa ? `<button class="btn btn-tg petit" type="button" data-sepa="1">Régler par prélèvement</button>` : ""}</span></div>`).join("") : `<p class="mute" style="margin:0">Pas encore de facture.</p>`;
  T("cp-texte", `Votre préavis est de ${e.contrat.preavisJours} jours. La demande part dans le helpdesk Nexudus de l'équipe StockBox, qui vous confirme la date et le rendez-vous de restitution. Vous la suivez dans Aide, rubrique Mes demandes.`);
}

// Paiement d'une facture : page Factures du portail membre Nexudus (paiement en ligne).
// Prélèvement : à l'échéance de la facture, ou le lendemain si elle est déjà passée.
const datePrelevement = f => { const d = new Date(f.echeance || Date.now()); return d > new Date() ? d : new Date(Date.now() + 864e5); };

async function charger() {
  try { remplir(await api()); }
  catch (er) { $("#vue").insertAdjacentHTML("afterbegin", KO(`Impossible de lire votre espace : ${er.message}`)); }
}
charger();

// ---------- Ouvrir mon box ----------
$("#ouvrir").addEventListener("click", async ev => {
  const b = ev.currentTarget; b.disabled = true;
  try { const d = await api({ action: "ouvrir" }); $("#ouvrir-retour").innerHTML = OK(`Box ouvert à ${heure(d.quand)}. Le passage est enregistré dans Nexudus.`); T("passage", quandDit(d.quand)); T("passage-detail", "Enregistré dans Nexudus"); }
  catch (er) { $("#ouvrir-retour").innerHTML = KO(er.message); }
  setTimeout(() => { b.disabled = false; }, 4000);
});

// ---------- Préparer ma venue ----------
// Les 7 prochains jours, aujourd'hui compris, et les créneaux de 2 h qui couvrent l'accès 6h-22h (heure de Paris).
const fmt = (o, d) => new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", ...o }).format(d);
const J = Array.from({ length: 7 }, (_, i) => { const d = new Date(Date.now() + i * 864e5); return { iso: new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(d), j: i === 0 ? "Auj." : fmt({ weekday: "short" }, d).replace(".", "").replace(/^./, c => c.toUpperCase()) + ".", n: Number(fmt({ day: "numeric" }, d)) }; });
const CR = [[6, 8], [8, 10], [10, 12], [12, 14], [14, 16], [16, 18], [18, 20], [20, 22]];
const C = CR.map(([a, b]) => `${a}h–${b}h`);
const heureParis = () => Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", hour: "2-digit", hourCycle: "h23" }).format(new Date()));
const passe = (jj, cc) => jj === 0 && CR[cc][0] <= heureParis();                 // créneau d'aujourd'hui déjà commencé : le matériel ne serait pas prêt
const P = [
  { k: "cartons", n: "Cartons moyens", s: "2,50 € pièce", p: 2.5, q: 5 },
  { k: "ruban", n: "Ruban adhésif et marqueur", s: "4,90 €", p: 4.9, q: 1 },
  { k: "bulle", n: "Papier bulle, 10 m", s: "7,90 €", p: 7.9, q: 0 },
  { k: "chariot", n: "Chariot et diable", s: "Offert, réservé à votre nom", p: 0, q: 1, un: 1 },
  { k: "quai", n: "Quai de chargement", s: "Offert, 30 minutes au début du créneau", p: 0, q: 0, un: 1 },
  { k: "van", n: "Utilitaire 12 m³", s: "39 € les 3 heures, dès le début du créneau", p: 39, q: 0, un: 1 },
  { k: "aide", n: "Aide au chargement", s: "35 € l’heure, un agent vous aide", p: 35, q: 0 },
];
let j = 0, c = 0;
function premierLibre() { if (passe(j, c)) { const i = CR.findIndex((_, k) => !passe(j, k)); if (i >= 0) c = i; else { j = 1; c = 0; } } }
premierLibre();
function rendre() {
  $("#jours").innerHTML = J.map((d, i) => `<button type="button" class="chip" aria-pressed="${i === j}" data-j="${i}"><span class="j">${d.j}</span><span class="d">${d.n}</span></button>`).join("");
  $("#creneaux").innerHTML = C.map((t, i) => `<button type="button" class="chip" aria-pressed="${i === c}" data-c="${i}"${passe(j, i) ? ' disabled title="Créneau déjà commencé"' : ""}>${t}</button>`).join("");
  // Produits à quantité : compteur. Chariot, quai, utilitaire : un seul par venue, bouton bascule.
  $("#produits").innerHTML = P.map((x, i) => `<div class="prod gl"><div style="flex:1"><b>${x.n}</b><div class="mute" style="font-size:13.5px;margin-top:3px">${x.s}</div></div><div class="act">${x.un
    ? `<button type="button" class="ajout bascule-a" aria-pressed="${!!x.q}" data-t1="${i}">${x.q ? "Ajouté ✓" : "Ajouter"}</button>`
    : x.q ? `<span class="pas"><button type="button" aria-label="Retirer" data-m="${i}">−</button><span>${x.q}</span><button type="button" aria-label="Ajouter" data-a="${i}">+</button></span>`
    : `<button type="button" class="ajout" data-a="${i}">Ajouter</button>`}</div></div>`).join("");
  const pris = P.filter(x => x.q);
  const [h0] = CR[c], HORAIRE = { quai: `${h0}h–${h0}h30`, van: `${h0}h–${h0 + 3}h` };
  $("#lignes").innerHTML = pris.map(x => `<div class="l"><span>${x.un ? "" : x.q + " × "}${x.n}${HORAIRE[x.k] ? `<small class="mute" style="display:block;font-size:12.5px">${HORAIRE[x.k]}</small>` : ""}</span><b style="font-weight:600">${x.p ? eur(x.p * x.q) : "Offert"}</b></div>`).join("") || '<div class="mute">Rien pour l’instant.</div>';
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
  const b = ev.currentTarget; b.disabled = true; b.textContent = "Enregistrement dans Nexudus…";
  try {
    const d = await api({ action: "venue", jour: J[j].iso, creneau: c, articles: Object.fromEntries(P.map(x => [x.k, x.q])) });
    const n = d.faits.length;
    $("#venue-retour").innerHTML = OK(`C'est noté pour ${J[j].j.toLowerCase()} ${J[j].n}, ${C[c]}. ${n} ligne${n > 1 ? "s" : ""} enregistrée${n > 1 ? "s" : ""} dans Nexudus${d.ratés.length ? `, ${d.ratés.length} refusée${d.ratés.length > 1 ? "s" : ""} (créneau déjà pris ?)` : ""}.`);
    T("venue-sur", "Votre prochaine venue"); T("venue-titre", `${jour(d.debut)} · ${heure(d.debut)}`); T("venue-detail", "Enregistrée dans Nexudus");
  } catch (er) { $("#venue-retour").innerHTML = KO(er.message); }
  b.textContent = "Réserver ce matériel"; b.disabled = false;
});

// ---------- Contrat ----------
$("#agrandir").addEventListener("click", async ev => {
  const b = ev.currentTarget; b.disabled = true;
  try { await api({ action: "demande", sujet: "agrandir" }); $("#agrandir-retour").innerHTML = OK("Demande envoyée. Elle apparaît dans le CRM StockBox, l'équipe vous rappelle pour fixer le déménagement."); }
  catch (er) { $("#agrandir-retour").innerHTML = KO(er.message); b.disabled = false; }
});
$("#assurances").addEventListener("click", async e => {
  const b = e.target.closest("[data-assur]"); if (!b) return;
  $("#assurances").querySelectorAll("button").forEach(x => { x.disabled = true; });
  try { await api({ action: "demande", sujet: "assurance", assurance: b.dataset.assur }); $("#assur-retour").innerHTML = OK("Demande envoyée dans le CRM StockBox. La nouvelle couverture sera ajoutée à votre contrat."); }
  catch (er) { $("#assur-retour").innerHTML = KO(er.message); $("#assurances").querySelectorAll("button").forEach(x => { x.disabled = false; }); }
});
// Préavis : date de fin calculée (aujourd'hui + préavis du contrat), puis demande dans le helpdesk Nexudus.
function etatPreavis(e) {
  const pv = e.preavis || (e.contrat.fin ? { fin: e.contrat.fin } : null);
  $("#preavis").hidden = !!pv;
  T("preavis", pv ? `Préavis demandé · fin le ${jourMois(pv.fin)}` : `Préavis de ${e.contrat.preavisJours} jours`);
  $("[data-t=preavis]").classList.toggle("pv-fait", !!pv);
}
const jourMois = d => new Date(d).toLocaleDateString("fr-FR", { day: "numeric", month: "long", timeZone: "Europe/Paris" });
$("#preavis").addEventListener("click", () => {
  if (!E) return;
  T("cp-fin", `Votre dernier jour serait le ${jourMois(Date.now() + E.contrat.preavisJours * 864e5)}.`);
  $("#conf-preavis").showModal();
});
$("#conf-preavis").addEventListener("close", async () => {
  if ($("#conf-preavis").returnValue !== "oui") return;
  const b = $("#preavis"); b.disabled = true;
  try { const d = await api({ action: "preavis" }); E.preavis = { demande: new Date().toISOString(), fin: d.fin }; etatPreavis(E); aideCharge = false; }
  catch (er) { T("preavis", er.message); b.disabled = false; }
});

// ---------- Inventaire du box : articles d'inventaire Nexudus rattachés au box ----------
let INV = null;
const echapH = v => String(v).replace(/[<>&"]/g, c => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c]));
function inventaire() {
  const z = $("#inventaire");
  if (INV === null) { z.innerHTML = `<span class="mute inv-vide">Chargement…</span>`; return; }
  z.innerHTML = INV.length ? INV.map(o => `<button type="button" class="inv-o${o.photo ? " a-photo" : ""}" data-o="${o.id}" title="Retirer ${echapH(o.nom)}" aria-label="Retirer ${echapH(o.nom)}">${o.photo ? `<img src="${o.apercu || `/api/espace?photo=${o.id}&v=${encodeURIComponent(o.maj || "")}`}" alt="" loading="lazy" onerror="this.remove()">` : ""}<b>${echapH(o.nom)}</b>${o.valeur != null ? `<small>${eur(o.valeur)}</small>` : ""}<span class="x" aria-hidden="true">×</span></button>`).join("")
    : `<span class="mute inv-vide">Notez ce que vous rangez : vous le retrouverez ici, et l'équipe aussi.</span>`;
  // Total déclaré, comparé au plafond de l'assurance quand il est connu.
  const tot = INV.reduce((t, o) => t + (o.valeur || 0), 0), t = $("#inv-total");
  const plafond = E && E.assurance ? Number(String(E.assurance.nom).replace(/\s|\u202f|\u00a0/g, "").match(/(\d{4,})/)?.[1]) || null : null;
  t.hidden = !tot;
  if (tot) { t.innerHTML = `Valeur déclarée : ${eur(tot)}` + (plafond ? (tot > plafond ? ` · au-delà de votre assurance (${eur(plafond)}), <a href="#assurance">ajuster mon assurance</a>` : ` · couverte par votre assurance jusqu'à ${eur(plafond)}`) : E && !E.assurance ? ` · <a href="#assurance">aucune assurance sur ce box</a>` : ""); t.classList.toggle("alerte", !!plafond && tot > plafond); }
}
// Photo réduite sur l'appareil (1200 px, JPEG) avant l'envoi.
let PHOTO = null;
function reduire(f) {
  return new Promise((ok, ko) => {
    const u = URL.createObjectURL(f), im = new Image();
    im.onload = () => { const k = Math.min(1, 1200 / Math.max(im.width, im.height)), c = document.createElement("canvas"); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); c.getContext("2d").drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(u); ok(c.toDataURL("image/jpeg", .8)); };
    im.onerror = () => { URL.revokeObjectURL(u); ko(new Error("Cette image ne peut pas être lue.")); };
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
  catch (er) { $("#inventaire").innerHTML = `<span class="mute inv-vide">Inventaire indisponible : ${echapH(er.message || "Nexudus ne répond pas.")}</span>`; }
}
$("#inv-form").addEventListener("submit", async e => {
  e.preventDefault(); const i = $("#inv-objet"), v = i.value.trim(); if (!v || INV === null) return;
  const btn = $("#inv-form .ajout"); btn.disabled = true; i.disabled = true; btn.textContent = PHOTO ? "Envoi…" : "Ajout…";
  try {
    const d = await api({ action: "inventaire-ajout", nom: v, valeur: $("#inv-valeur").value, photo: PHOTO });
    if (d.objet.photo) d.objet.apercu = PHOTO;
    INV.push(d.objet); i.value = ""; $("#inv-valeur").value = ""; PHOTO = null; $("#inv-fichier").value = ""; $("#inv-apercu").hidden = true; $(".inv-photo").classList.remove("pris");
    inventaire();
    $("#inv-retour").innerHTML = d.objet.photoRefusee ? KO("Objet ajouté, mais Nexudus n'a pas accepté la photo.") : "";
  }
  catch (er) { $("#inv-retour").innerHTML = KO(er.message); }
  btn.disabled = false; i.disabled = false; btn.textContent = "Ajouter"; i.focus();
});
$("#inventaire").addEventListener("click", async e => {
  const s = e.target.closest("[data-o]"); if (!s) return;
  s.disabled = true; s.classList.add("part");
  try { await api({ action: "inventaire-retrait", objet: +s.dataset.o }); INV = INV.filter(o => String(o.id) !== s.dataset.o); inventaire(); $("#inv-retour").innerHTML = ""; }
  catch (er) { s.disabled = false; s.classList.remove("part"); $("#inv-retour").innerHTML = KO(er.message); }
});
inventaire(); chargerInventaire();

// ---------- Annonces de l'équipe (Flow > Annonces) : bandeau défilant en bas de l'écran ----------
const VUES = "sb-annonces-masquees";
const masquees = () => { try { return JSON.parse(localStorage.getItem(VUES)) || []; } catch { return []; } };
let ANN = [];
const lienAnnonce = a => {
  let href = a.bouton && a.bouton.url, ext = true;
  try { const u = new URL(href, location.href); if (u.origin === location.origin && u.pathname.replace(/\/$/, "") === "/espace") { href = u.hash || "#box"; ext = false; } } catch {}
  return { href, ext };
};
function rendreAnnonces() {
  const l = ANN.filter(a => !masquees().includes(a.id)), t = $("#ticker");
  t.hidden = !l.length; document.body.classList.toggle("a-ticker", !!l.length);
  if (!l.length) return;
  const un = l.map(a => `<span class="tk-item" data-an="${a.id}"><b>${sur(a.titre)}</b>${a.texte ? `<span>${sur(a.texte)}</span>` : ""}${a.bouton ? `<em>${sur(a.bouton.label)} ›</em>` : ""}</span>`).join('<i class="tk-sep" aria-hidden="true">✦</i>');
  // Deux copies à la suite : la piste glisse d'une copie et reboucle sans à-coup.
  $("#tk-piste").innerHTML = `<span class="tk-copie">${un}<i class="tk-sep" aria-hidden="true">✦</i></span><span class="tk-copie" aria-hidden="true">${un}<i class="tk-sep" aria-hidden="true">✦</i></span>`;
  $("#tk-fil").setAttribute("aria-label", "Annonce : " + l.map(a => a.titre).join(" ; ") + ". Lire la suite");
  requestAnimationFrame(() => { const w = $("#tk-piste .tk-copie").offsetWidth; $("#tk-piste").style.setProperty("--duree", Math.max(18, w / 55) + "s"); });
}
function ouvrirAnnonce(id) {
  const a = ANN.find(x => x.id === id) || ANN.find(x => !masquees().includes(x.id)); if (!a) return;
  const { href, ext } = lienAnnonce(a);
  $("#ad-corps").innerHTML = `<div class="fl"><span class="an-meta">Annonce<span class="an-lg"> de l'équipe StockBox</span>${a.depuis ? " · " + jourMois(a.depuis) : ""}</span><button type="button" class="atlas-x" data-fermer-an aria-label="Fermer">×</button></div>
    <h2 id="ad-titre">${sur(a.titre)}</h2>${a.texte ? `<p>${sur(a.texte)}</p>` : ""}
    <div class="ad-act">${a.bouton ? `<a class="btn btn-tg" href="${sur(href)}"${ext ? ' target="_blank" rel="noopener"' : ""} data-fermer-an>${sur(a.bouton.label)}</a>` : ""}<button type="button" class="btn btn-v" data-masquer-an="${a.id}">Ne plus afficher</button></div>`;
  $("#annonce-d").showModal();
}
function masquer(id) { try { localStorage.setItem(VUES, JSON.stringify([...masquees(), id].slice(-30))); } catch {} rendreAnnonces(); }
async function chargerAnnonces() {
  try { const r = await fetch("/api/espace?annonces"); const d = await r.json(); if (d.detail) console.warn("Annonces Nexudus :", d.detail); if (d.ok) { ANN = d.annonces || []; rendreAnnonces(); } } catch (er) { console.warn("Annonces Nexudus :", er.message); }
}
$("#tk-fil").addEventListener("click", e => { const i = e.target.closest("[data-an]"); ouvrirAnnonce(i ? +i.dataset.an : null); });
$("#tk-x").addEventListener("click", () => ANN.filter(a => !masquees().includes(a.id)).forEach(a => masquer(a.id)));
$("#annonce-d").addEventListener("click", e => {
  if (e.target === $("#annonce-d") || e.target.closest("[data-fermer-an]")) $("#annonce-d").close();
  const m = e.target.closest("[data-masquer-an]"); if (m) { masquer(+m.dataset.masquerAn); $("#annonce-d").close(); }
});
chargerAnnonces();

// Plan, une fois l'état connu.
const attendre = setInterval(() => { if (E) { clearInterval(attendre); plan(E.box.etage, E.box.nom); } }, 200);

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
const etatTicket = t => t.ferme ? ["ferme", "Résolue"] : t.fil.length && !t.fil[t.fil.length - 1].moi ? ["recue", "Réponse reçue"] : ["ouvert", "En cours"];
const filHtml = t => `<div class="fil">${t.fil.map(m => `<div class="bulle ${m.moi ? "moi" : ""}">${sur(m.texte)}<small>${m.moi ? "Vous" : sur(m.auteur || "Équipe StockBox")} · ${quandCourt(m.date)}</small></div>`).join("")}</div>`;
const repHtml = t => t.ferme ? `<p class="mute s13" style="margin:0">Demande résolue. Pour une suite, écrivez une nouvelle demande.</p>` : `<form class="repondre" data-rep="${t.id}"><input maxlength="2000" placeholder="Répondre à l'équipe…" aria-label="Votre réponse"><button class="ajout" type="submit">Envoyer</button></form>`;
function rendreTickets() {
  const ouverts = TICKETS.filter(t => !t.ferme);
  const nb = $("#ao-nb"); nb.hidden = !ouverts.length; nb.textContent = ouverts.length;
  if (ticketOuvert === null && ouverts.length) ticketOuvert = ouverts[0].id;
  $("#tickets").innerHTML = TICKETS.length ? TICKETS.map(t => {
    const [c, l] = etatTicket(t), der = t.fil[t.fil.length - 1], ouvert = t.id === ticketOuvert;
    return `<div class="ticket gl${ouvert ? " deplie" : ""}${t.ferme ? " clos" : ""}" data-ticket="${t.id}">
      <button type="button" class="h" data-voir="${t.id}" aria-expanded="${ouvert}">${c === "recue" ? '<span class="pt" aria-hidden="true"></span>' : ""}<span class="tx"><b>${sur(t.sujet)}</b><span class="mute s13 meta">${sur(t.departement || "")} · ${quandCourt(t.date)}</span><span class="apercu">${der ? (der.moi ? "Vous : " : "Équipe : ") + sur(der.texte) : ""}</span></span><span class="badge ${c}">${l}</span><span class="chev" aria-hidden="true">›</span></button>
      <div class="corps">${filHtml(t)}${repHtml(t)}</div>
    </div>`; }).join("") : `<div class="gl" style="padding:20px"><p class="mute" style="margin:0">Aucune demande pour l'instant. <a href="#aide" data-ao-lien="new">Écrire à l'équipe</a> ou parcourir les <a href="#aide" data-ao-lien="faq">questions fréquentes</a>.</p></div>`;
  if (!$("#conv-plein").hidden) ouvrirPlein(+$("#conv-plein").dataset.t);
}
function ouvrirPlein(id) {
  const t = TICKETS.find(x => x.id === id); if (!t) return;
  const [c, l] = etatTicket(t), z = $("#conv-plein");
  z.dataset.t = id;
  z.innerHTML = `<div class="cp-tete"><button type="button" class="cp-retour" data-fermer-plein aria-label="Retour aux demandes">‹</button><span class="tx"><b>${sur(t.sujet)}</b><span class="mute s13">${sur(t.departement || "")} · ${jourMois(t.date)}</span></span><span class="badge ${c}">${l}</span></div>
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
  const d = await r.json().catch(() => ({ ok: false, erreur: "Réponse illisible." }));
  if (d.connexion) { location.replace("/espace/connexion/?suite=%23aide"); throw new Error("Connexion requise"); }
  if (!d.ok) throw new Error(d.erreur || "Erreur");
  return d;
}
$("#departements").addEventListener("click", e => { const b = e.target.closest("[data-dep]"); if (!b) return; dep = +b.dataset.dep; $("#departements").querySelectorAll("[data-dep]").forEach(x => x.setAttribute("aria-pressed", String(+x.dataset.dep === dep))); });
$("#ticket").addEventListener("submit", async e => {
  e.preventDefault();
  const b = $("#t-envoyer"), sujet = $("#t-sujet").value.trim(), message = $("#t-message").value.trim();
  if (sujet.length < 3 || message.length < 5) { $("#ticket-retour").innerHTML = KO("Indiquez un sujet et décrivez votre demande."); return; }
  b.disabled = true; b.textContent = "Envoi dans Nexudus…";
  try {
    await api({ action: "ticket", departement: dep, sujet, message });
    $("#ticket-retour").innerHTML = ""; $("#t-sujet").value = ""; $("#t-message").value = "";
    ticketOuvert = null; await chargerAide(); onglet("dem", true);
    $("#tickets").insertAdjacentHTML("afterbegin", `<div class="aide-ok">${OK("Demande envoyée. Elle est dans le helpdesk de l'équipe StockBox.")}</div>`);
  } catch (er) { $("#ticket-retour").innerHTML = KO(er.message); }
  b.disabled = false; b.textContent = "Envoyer ma demande";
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
    : `<p class="mute" style="margin:6px 0 0">Pas de réponse toute faite. Envoyez-nous une demande, l'équipe vous répond.</p>`;
}
$("#faq-q").addEventListener("input", rendreFaq);
// ---------- Historique ----------
const COUL = { contrat: "#7FE0B4", fin: "#FF8A7A", assurance: "#9EC9FF", facture: "#FFB061", achat: "#F28C28", reservation: "#C9A7FF", passage: "#3EE09A", demande: "#FFE08A" };
async function chargerHistorique() {
  if (Date.now() - histT < 30e3) return; histT = Date.now();
  try {
    const r = await fetch("/api/espace?historique"); const d = await r.json();
    if (!d.ok) throw new Error(d.erreur);
    $("#historique").innerHTML = d.evenements.length ? d.evenements.map(e => `<li style="--c:${COUL[e.type] || "#fff"}"><b>${sur(e.titre)}</b><span class="mute">${sur(e.detail || "")}</span><br><small>${quandCourt(e.date)}</small></li>`).join("") : "<li>Rien pour l'instant.</li>";
  } catch (er) { $("#historique").innerHTML = `<li>${sur(er.message || "Historique indisponible.")}</li>`; histT = 0; }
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
      T(`doc-${type}-d`, `Rangé dans votre dossier Nexudus le ${jour(f.date)}${f.signe ? " · signé" : ""}`);
    }
  } catch { dossT = 0; }
}

// ---------- Mes passages (Venues) ----------
function rendrePassages() {
  const el = $("#passages"); if (!el || PASSAGES === null) return;
  let l = PASSAGES.slice(0, 8), exemple = false;
  if (!l.length && E && E.demo) { exemple = true; l = [3, 11, 26].map(j => new Date(Date.now() - j * 864e5 - 5 * 3600e3).toISOString()); }
  el.innerHTML = l.length ? l.map(d => `<li><span class="pp"></span><span><b>${quandDit(d)}</b><small class="mute">${jour(d)} · ouverture du box ${sur(E ? E.box.nom : "")}${exemple ? " · exemple" : ""}</small></span></li>`).join("")
    : `<li class="vide"><span>Vos passages s'afficheront ici.</span></li>`;
}

// ---------- Prélèvement automatique (SEPA, simulé) ----------
// Le mandat signé ici est rangé dans le dossier client Nexudus ; l'IBAN complet n'est jamais conservé.
function rendreMoyen(m) {
  T("moyen", m ? `${m.type}${m.fin ? " •••• " + m.fin : ""}` : "Pas encore en place");
  T("moyen-d", m ? (m.sepa ? `Mandat ${m.rum || ""} signé le ${jour(m.signe)}${m.titulaire ? " · " + m.titulaire : ""}` : "Utilisé à chaque échéance") : "Mettez en place le prélèvement : vos échéances seront réglées sans y penser");
  $("#moyen-modifier").textContent = m ? "Changer de compte" : "Mettre en place";
}
async function chargerPaiement() {
  try { const r = await fetch("/api/espace?paiement"); const d = await r.json(); if (!d.ok) throw new Error(d.erreur); rendreMoyen(d.moyen); }
  catch (er) { T("moyen", "Indisponible"); T("moyen-d", er.message || "Nexudus ne répond pas pour le moment."); }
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
  const b = $("#sepa-signer"); b.disabled = true; b.textContent = "Signature…";
  try {
    const d = await api({ action: "sepa", titulaire: $("#sepa-titulaire").value, iban: $("#sepa-iban").value, accord: $("#sepa-accord").checked });
    rendreMoyen(d.moyen); if (E) { E.moyen = d.moyen; remplir(E); }
    dossT = 0; $("#modale-sepa").close();
    $("#moyen-retour").innerHTML = OK("Prélèvement en place. Le mandat est rangé dans votre dossier Nexudus et votre portail membre.");
  } catch (er) { $("#sepa-retour").innerHTML = KO(er.message); }
  b.disabled = false; b.textContent = "Signer le mandat";
});

// ---------- Atlas (connaît le compte, agit dans Nexudus) ----------
const HIST = [];
function bulle(texte, moi, attente) { const d = document.createElement("div"); d.className = "m" + (moi ? " moi" : "") + (attente ? " attente" : ""); d.textContent = texte; $("#atlas-fil").appendChild(d); $("#atlas-fil").scrollTop = 1e6; return d; }
function ouvrirAtlas() {
  $("#atlas").hidden = false; $("#atlas-fab").hidden = true; $("#atlas-fab").setAttribute("aria-expanded", "true");
  if (!HIST.length && !$("#atlas-fil").children.length) bulle(`Bonjour${E && E.client.prenom ? " " + E.client.prenom : ""}. Je connais votre box et votre contrat : je peux ouvrir votre box, préparer votre venue, ouvrir une demande ou répondre à vos questions.`);
  setTimeout(() => $("#atlas-in").focus(), 50);
}
function fermerAtlas() { $("#atlas").hidden = true; $("#atlas-fab").hidden = false; $("#atlas-fab").setAttribute("aria-expanded", "false"); }
document.addEventListener("click", e => { if (e.target.closest("[data-ouvrir-atlas]")) { e.preventDefault(); ouvrirAtlas(); } });
$("#atlas-x").addEventListener("click", fermerAtlas);
document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("#atlas").hidden) fermerAtlas(); });
async function envoyerAtlas(texte) {
  if (!texte.trim()) return;
  $("#atlas-sugg").hidden = true; bulle(texte, true); HIST.push({ role: "user", content: texte });
  const att = bulle("Atlas regarde votre compte…", false, true); $("#atlas-in").disabled = true;
  try {
    const d = await api({ action: "atlas", historique: HIST });
    att.remove(); bulle(d.texte || "C'est fait."); HIST.push({ role: "assistant", content: d.texte || "C'est fait." });
    if ((d.rafraichir || []).length) { charger(); histT = 0; aideCharge = false; compteCharge = false; const p = location.hash.slice(1); if (p === "aide") chargerAide(); if (p === "compte") chargerCompte(); if (p === "paiements") { chargerHistorique(); chargerDossier(); chargerPaiement(); } }
  } catch (er) { att.remove(); bulle(er.message || "Atlas ne répond pas pour le moment."); }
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
  T("c-paiement", c.paiement || "Aucun");
  T("c-depuis", c.depuis ? new Date(c.depuis).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }) : "—");
  T("c-ref", String(c.reference || "—"));
  T("compte-kick", c.email || "");
}
async function chargerCompte() {
  compteCharge = true;
  try {
    const r = await fetch("/api/espace?compte"); const d = await r.json();
    if (d.connexion) return location.replace("/espace/connexion/?suite=%23compte");
    if (!d.ok) throw new Error(d.erreur); DEMO = d.demo; remplirCompte(d.compte);
  } catch (er) { $("#compte-retour").innerHTML = KO(er.message || "Fiche illisible."); compteCharge = false; }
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
  etat.className = "etat-champ en-cours"; etat.textContent = "Enregistrement…";
  file = file.then(async () => {
    try {
      const d = await api({ action: "compte", champs: { [k]: v } });
      SAUVE[k] = v; erreurChamp(i, null);
      etat.className = "etat-champ fait"; etat.textContent = "Enregistré ✓";
      if (k === "nom" && d.compte.nom) { T("prenom", " " + d.compte.nom.split(" ")[0]); T("pm-nom", d.compte.nom); }
      setTimeout(() => { if (etat.textContent === "Enregistré ✓") { etat.textContent = ""; etat.className = "etat-champ"; } }, 2600);
    } catch (er) {
      etat.className = "etat-champ"; etat.textContent = "";
      if (i.type === "checkbox") { i.checked = !!SAUVE[k]; $("#compte-retour").innerHTML = KO(er.message); }
      else erreurChamp(i, er.message || "Nexudus n'a pas pu enregistrer ce champ.");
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
  try { const d = await api({ action: "motdepasse" }); $("#mdp-retour").innerHTML = OK(`Lien envoyé par Nexudus à ${sur(d.email)}. Il est valable peu de temps.`); }
  catch (er) { $("#mdp-retour").innerHTML = KO(er.message); b.disabled = false; }
});
montrer();
// Les ancres de page portent le même nom qu'un élément (#compte, #paiement…) : on reste en haut de page.
requestAnimationFrame(() => scrollTo(0, 0));
