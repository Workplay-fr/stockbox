// StockBox Parc d'activités : plan du parc, cellules libres et demande de visite. Tout vient de /api/parc (Nexudus).
import { blocSuite, ouvrirCompte } from "./comptes.js?v=20261210104152";
const EN = document.documentElement.lang === "en";
const L = (fr, en) => (EN ? en : fr);
const LOC = EN ? "en-GB" : "fr-FR";
const $ = s => document.querySelector(s);
const eur = n => new Intl.NumberFormat(LOC, { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(n);
const ht = n => `${eur(n)} ${L("HT", "excl. VAT")}`;
const T = (k, v) => document.querySelectorAll(`[data-t="${k}"]`).forEach(el => { el.textContent = v; });
const echap = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const CELLULE_LOCATAIRE = "A12";   // cellule du compte de démonstration (Mercier Agencement)

let P = null, choix = null;

// Les mentions des fiches Nexudus sont en français : traduction des tournures employées.
const DETAIL_EN = [[/Atelier/g, "Workshop"], [/Entrepôt/g, "Warehouse"], [/mezzanine bureaux/g, "mezzanine offices"], [/bureaux/g, "offices"], [/bureau/g, "office"],
  [/porte sectionnelle/g, "sectional door"], [/hauteur/g, "clear height"], [/quai privé/g, "private loading bay"], [/,/g, "."]];
const detail = s => EN ? DETAIL_EN.reduce((t, [a, b]) => t.replace(a, b), s) : s;

// ---------- Plan : deux rangées de part et d'autre d'une cour, largeur de chaque cellule à sa surface ----------
function dessiner() {
  const W = 1600, x0 = 230, x1 = 1560, rangs = [[], []];
  for (const c of P.cellules) (rangs[c.rang] || rangs[1]).push(c);
  const geo = {};
  rangs.forEach((r, i) => {
    // largeur à la racine de la surface : les grandes cellules restent plus larges sans écraser les petites
    const k = c => Math.sqrt(c.surface || 100), tot = r.reduce((a, c) => a + k(c), 0); let x = x0;
    for (const c of r) { const w = (x1 - x0) * k(c) / tot; geo[c.nom] = { x, y: i ? 520 : 110, w, h: 270, bas: !!i }; x += w; }
  });
  const cel = P.cellules.map(c => {
    const g = geo[c.nom], porteY = g.bas ? g.y : g.y + g.h - 14, cx = g.x + g.w / 2;
    const cls = ["cel", c.libre ? "libre" : "loue", c.nom === CELLULE_LOCATAIRE ? "locataire" : "", choix && choix.nom === c.nom ? "choisie" : ""].join(" ");
    const lab = `${L("Cellule", "Unit")} ${c.nom}, ${c.surface} m², ${c.libre ? L("libre", "available") : L("louée", "let")}`;
    return `<g class="${cls}" data-c="${c.nom}" ${c.libre ? `tabindex="0" role="button" aria-label="${lab}"` : `aria-label="${lab}"`}>
      <rect class="fond" x="${g.x + 3}" y="${g.y}" width="${g.w - 6}" height="${g.h}" rx="10"/>
      <rect class="porte" x="${cx - Math.min(40, g.w / 4)}" y="${porteY}" width="${Math.min(80, g.w / 2)}" height="14" rx="3"/>
      <text x="${cx}" y="${g.y + g.h / 2 + 2}" text-anchor="middle">${c.nom}</text>
      <text class="s" x="${cx}" y="${g.y + g.h / 2 + 32}" text-anchor="middle">${c.surface} m²</text></g>`;
  }).join("");
  const parking = y => Array.from({ length: 6 }, (_, i) => `<rect x="${40 + (i % 2) * 84}" y="${y + Math.floor(i / 2) * 82}" width="68" height="62" rx="6"/>`).join("");
  $("#plan").innerHTML = `<svg viewBox="0 0 ${W} 900" role="group" aria-label="${L("Plan du parc d'activités", "Business park site plan")}">
    <rect class="sol" x="0" y="0" width="${W}" height="900" rx="24"/>
    <rect class="cour" x="0" y="392" width="${W}" height="116"/><path class="axe" d="M30 450H1570"/>
    <g class="parking">${parking(126)}${parking(540)}</g>
    <text class="libelle" x="110" y="96" text-anchor="middle">${L("Parking", "Parking")}</text>
    <g class="entree"><rect x="0" y="408" width="14" height="84" rx="3"/><text x="30" y="494">${L("Entrée A", "Gate A")}</text></g>
    <g class="entree"><rect x="${W - 14}" y="408" width="14" height="84" rx="3"/><text x="${W - 30}" y="494" text-anchor="end">${L("Entrée B", "Gate B")}</text></g>
    <text class="libelle" x="${W / 2}" y="432" text-anchor="middle">${L("Cour de manœuvre, accès poids lourds", "Yard, HGV access")}</text>
    ${cel}</svg>`;
}

function fiche() {
  const c = choix, f = $("#fiche");
  if (!c) { f.hidden = true; return; }
  f.hidden = false; f.classList.toggle("loue", !c.libre);
  f.innerHTML = `<span class="etat${c.libre ? "" : " loue"}">${c.libre ? L("Libre maintenant", "Available now") : c.nom === CELLULE_LOCATAIRE ? L("Louée · compte de démo", "Let · demo account") : L("Louée", "Let")}</span>
    <h3>${L("Cellule", "Unit")} ${c.nom}<small>${c.surface} m²</small></h3>
    <ul>${c.detail.map(d => `<li>${echap(detail(d))}</li>`).join("")}</ul>
    <div class="prix"><b>${eur(c.loyer)}</b><span>${L("HT par mois", "excl. VAT a month")}</span></div>
    <p class="charges">${c.charges ? L(`+ ${ht(c.charges)} de charges par mois`, `+ ${ht(c.charges)} service charge a month`) : ""}</p>
    <p class="bail-l">${L("Bail commercial 3-6-9 · dépôt de garantie : trois mois de loyer", "3-6-9 commercial lease · deposit: three months' rent")}</p>
    ${c.libre ? `<button class="btn btn-tg" type="button" data-visite="${c.nom}">${L(`Visiter la cellule ${c.nom}`, `Visit unit ${c.nom}`)}</button>`
      : c.nom === CELLULE_LOCATAIRE ? `<button class="btn btn-ligne" type="button" data-demo>${L("Voir son espace locataire", "See the tenant account")}</button>` : ""}`;
}

function choisir(nom) {
  choix = P.cellules.find(c => c.nom === nom) || null;
  document.querySelectorAll("#plan .cel").forEach(g => g.classList.toggle("choisie", g.dataset.c === nom));
  fiche();
}

function libres() {
  const l = P.cellules.filter(c => c.libre);
  $("#libres").innerHTML = l.length ? l.map(c => `<article class="carte">
      <div class="tete"><h3>${c.nom}</h3><span class="surf">${c.surface} m²</span></div>
      <p>${c.detail.map(d => echap(detail(d))).join(" · ")}</p>
      <div class="prix"><b>${eur(c.loyer)}</b><small>${L("HT / mois", "excl. VAT / month")}${c.charges ? L(` + ${eur(c.charges)} de charges`, ` + ${eur(c.charges)} service charge`) : ""}</small></div>
      <button class="btn btn-ligne" type="button" data-visite="${c.nom}">${L("Demander une visite", "Book a visit")}</button></article>`).join("")
    : `<p class="vide">${L("Toutes les cellules sont louées. Laissez-nous vos coordonnées : nous vous prévenons dès qu'une se libère.", "Every unit is let. Leave your details and we will tell you as soon as one becomes available.")}</p>`;
}

async function charger() {
  try {
    const r = await fetch("/api/parc"); const d = await r.json();
    if (!d.ok) throw new Error(d.erreur);
    P = d;
    const ch = d.chiffres, s = ch.surfaces;
    T("libres", String(ch.libres)); T("occupation", `${ch.occupation} %`); T("loyer-min", eur(ch.loyerMin));
    T("surfaces", s.length ? `${s[0]} ${L("à", "to")} ${s[s.length - 1]} m²` : "");
    T("total", String(ch.total));
    const a = d.cellules.find(c => c.nom === CELLULE_LOCATAIRE);
    if (a) { T("a12-surface", `${a.surface} m²`); T("a12-prix", `${eur(a.loyer + (a.charges || 0))} ${L("HT / mois", "excl. VAT / month")}`); }
    dessiner(); libres();
    const premier = d.cellules.find(c => c.libre);
    if (premier) choisir(premier.nom);
    remplirCellules();
  } catch (er) {
    $("#plan").innerHTML = `<p style="padding:40px;color:#fff">${L("Le plan du parc n'est pas disponible pour le moment.", "The site plan is not available right now.")}</p>`;
    console.warn(er);
  }
}

$("#plan").addEventListener("click", e => { const g = e.target.closest(".cel"); if (g) choisir(g.dataset.c); });
$("#plan").addEventListener("keydown", e => { const g = e.target.closest(".cel.libre"); if (g && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); choisir(g.dataset.c); } });

// ---------- Compte de démonstration du locataire ----------
async function ouvrirDemo(bouton) {
  if (bouton) { bouton.disabled = true; }
  try {
    const r = await fetch("/api/connexion", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ demo: "pro" }) });
    const d = await r.json();
    if (d.ok) { location.href = EN ? "/en/espace/" : "/espace/"; return; }
  } catch {}
  location.href = EN ? "/en/espace/connexion/" : "/espace/connexion/";
}

// ---------- Demande de visite ----------
const dlg = $("#visite");
let creneau = { jour: null, heure: null };
// Heure de Paris → instant UTC, quel que soit le fuseau du visiteur.
function paris(y, m, d, h, mi) {
  const g = Date.UTC(y, m, d, h, mi);
  const p = new Date(new Date(g).toLocaleString("en-US", { timeZone: "Europe/Paris" })), u = new Date(new Date(g).toLocaleString("en-US", { timeZone: "UTC" }));
  return new Date(g - (p - u));
}
function jours() {
  const l = []; const t = new Date();
  for (let i = 1; l.length < 8 && i < 20; i++) {
    const d = new Date(t.getFullYear(), t.getMonth(), t.getDate() + i);
    if (d.getDay() !== 0 && d.getDay() !== 6) l.push(d);
  }
  return l;
}
const HEURES = [[9, 30], [11, 0], [14, 0], [16, 30]];
function remplirCellules() {
  const sel = $("#v-cellule"); if (!sel || !P) return;
  sel.innerHTML = `<option value="">${L("Je ne sais pas encore", "Not sure yet")}</option>` + P.cellules.filter(c => c.libre).map(c => `<option value="${c.nom}">${L("Cellule", "Unit")} ${c.nom} · ${c.surface} m² · ${eur(c.loyer)} ${L("HT/mois", "/month")}</option>`).join("");
}
function ouvrirVisite(nom) {
  $("#v-form").hidden = false; $("#v-merci").hidden = true; $("#v-retour").innerHTML = "";
  remplirCellules(); $("#v-cellule").value = nom || "";
  const js = jours(); creneau = { jour: js[0], heure: null };
  $("#v-jours").innerHTML = js.map((d, i) => `<button type="button" data-j="${i}" aria-pressed="${i === 0}">${d.toLocaleDateString(LOC, { weekday: "short" })}<b>${d.getDate()}</b>${d.toLocaleDateString(LOC, { month: "short" })}</button>`).join("");
  $("#v-jours").dataset.dates = JSON.stringify(js.map(d => [d.getFullYear(), d.getMonth(), d.getDate()]));
  $("#v-heures").innerHTML = HEURES.map(([h, m], i) => `<button type="button" data-h="${i}" aria-pressed="false">${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}</button>`).join("");
  dlg.showModal();
  setTimeout(() => $("#v-societe").focus(), 50);
}
$("#v-jours").addEventListener("click", e => { const b = e.target.closest("[data-j]"); if (!b) return; $("#v-jours").querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", x === b)); creneau.jour = JSON.parse($("#v-jours").dataset.dates)[b.dataset.j]; });
$("#v-heures").addEventListener("click", e => { const b = e.target.closest("[data-h]"); if (!b) return; $("#v-heures").querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", x === b)); creneau.heure = HEURES[b.dataset.h]; });
$("#v-fermer").addEventListener("click", () => dlg.close());
dlg.addEventListener("click", e => { if (e.target === dlg) dlg.close(); });

$("#v-form").addEventListener("submit", async e => {
  e.preventDefault();
  const ko = m => { $("#v-retour").innerHTML = `<div class="ko">${m}</div>`; };
  if (!creneau.heure) return ko(L("Choisissez une heure de visite.", "Choose a visit time."));
  const j = Array.isArray(creneau.jour) ? creneau.jour : [creneau.jour.getFullYear(), creneau.jour.getMonth(), creneau.jour.getDate()];
  const quand = paris(j[0], j[1], j[2], creneau.heure[0], creneau.heure[1]);
  const f = new FormData(e.target), b = $("#v-envoyer");
  b.disabled = true; const avant = b.textContent; b.textContent = L("Envoi…", "Sending…");
  try {
    const r = await fetch("/api/parc", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({
      societe: f.get("societe"), nom: f.get("nom"), email: f.get("email"), tel: f.get("tel"), activite: f.get("activite"),
      cellule: f.get("cellule"), message: f.get("message"), site: f.get("site"), creneau: quand.toISOString(), langue: EN ? "en" : "fr" }) });
    const d = await r.json();
    if (!d.ok) throw new Error(d.erreur || L("La demande n'a pas pu être envoyée.", "Your request could not be sent."));
    const lisible = quand.toLocaleString(LOC, { timeZone: "Europe/Paris", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
    $("#v-merci-texte").textContent = L(`Rendez-vous ${lisible}${d.cellule ? `, cellule ${d.cellule}` : ""}. L'équipe du parc vous confirme la visite par e-mail.`,
      `See you on ${lisible}${d.cellule ? `, unit ${d.cellule}` : ""}. The site team will confirm the visit by email.`);
    if (!$("#v-merci .cc-fin")) $("#v-merci").append(blocSuite("pro", true));
    $("#v-form").hidden = true; $("#v-merci").hidden = false;
  } catch (er) { ko(er.message); }
  b.disabled = false; b.textContent = avant;
});

document.addEventListener("click", e => {
  const v = e.target.closest("[data-visite]"); if (v) { ouvrirVisite(v.dataset.visite || ""); return; }
  const d = e.target.closest("[data-demo]"); if (d) ouvrirCompte("pro", d);
});

charger();
