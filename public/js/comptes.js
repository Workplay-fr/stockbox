// « Voir le compte d'un client » : remplace l'icône de connexion de l'en-tête par un bouton explicite,
// qui ouvre les deux comptes de démonstration (Camille, cliente self-stockage ; Thomas, locataire du parc).
// Utilisé par le site self-stockage et par le parc d'activités, en français et en anglais.
const EN = document.documentElement.lang === "en";
const L = (fr, en) => (EN ? en : fr);
const PARC = location.pathname.includes("/parcs");
const ESPACE = EN ? "/en/espace/" : "/espace/";

const COMPTES = [
  { cle: true, ini: "CM", nom: "Camille Moreau", role: L("Cliente self-stockage", "Self-storage customer"),
    detail: L("Son box, ses factures, son inventaire, ses accès", "Her unit, invoices, inventory and access") },
  { cle: "pro", ini: "TM", nom: "Thomas Mercier", role: L("Locataire du parc d'activités", "Business park tenant"),
    detail: L("Sa cellule, son bail, ses colis, les signalements", "His unit, lease, parcels and issue reports") },
];
if (PARC) COMPTES.reverse();

const css = `
.cc-btn{display:inline-flex;align-items:center;gap:10px;height:40px;padding:0 16px 0 5px;border-radius:999px;border:1px solid rgba(255,255,255,.34);background:#fff;color:#13241E;font:600 13.5px/1 "Instrument Sans",system-ui,sans-serif;cursor:pointer;text-decoration:none;transition:transform .3s cubic-bezier(.22,1,.36,1),box-shadow .3s;box-shadow:0 8px 24px rgba(4,20,15,.22)}
.cc-btn:hover{transform:translateY(-1px);box-shadow:0 12px 30px rgba(4,20,15,.3)}
.cc-btn:focus-visible{outline:3px solid #F28C28;outline-offset:3px}
.cc-av{display:flex}
.cc-av i{width:30px;height:30px;border-radius:50%;display:grid;place-items:center;font:700 11px/1 "Instrument Sans",system-ui,sans-serif;font-style:normal;color:#fff;border:2px solid #fff}
.cc-av i+i{margin-left:-9px}
.cc-a{background:#0F5C45}.cc-b{background:#F28C28;color:#1d1306!important}
.cc-pan{position:fixed;z-index:60;width:min(360px,calc(100vw - 24px));background:#fff;color:#13241E;border-radius:22px;padding:18px;box-shadow:0 30px 80px rgba(4,20,15,.35);font-family:"Instrument Sans",system-ui,sans-serif}
.cc-pan[hidden]{display:none}
.cc-pan h2{font:700 20px/1.15 "Bricolage Grotesque",system-ui,sans-serif;letter-spacing:-.02em;margin:2px 4px 4px}
.cc-pan>p{margin:0 4px 14px;font-size:14px;color:#5D6B65;line-height:1.45}
.cc-l{display:grid;gap:8px}
.cc-c{display:grid;grid-template-columns:44px 1fr 20px;gap:12px;align-items:center;width:100%;text-align:left;border:1.5px solid rgba(19,36,30,.12);background:#fff;border-radius:16px;padding:12px;cursor:pointer;font:inherit;color:inherit;transition:border-color .2s,background .2s}
.cc-c:hover,.cc-c:focus-visible{border-color:#0F5C45;background:#F4F8F6;outline:none}
.cc-c .cc-i{width:44px;height:44px;border-radius:50%;display:grid;place-items:center;font:700 14px/1 "Instrument Sans",system-ui,sans-serif;color:#fff}
.cc-c b{display:block;font-size:15.5px;color:#13241E}
.cc-c span{display:block;font-size:13px;color:#5D6B65;margin-top:2px}
.cc-c em{font-style:normal;display:block;font-size:12.5px;color:#0F5C45;margin-top:4px}
.cc-c svg{color:#0F5C45}
.cc-c[aria-busy=true]{opacity:.6;pointer-events:none}
.cc-pied{margin:12px 4px 2px;font-size:13px;color:#5D6B65}
.cc-pied a{color:#0F5C45;font-weight:600}
.cc-fin{margin-top:22px;padding:18px;border-radius:20px;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.18);display:flex;align-items:center;gap:14px;text-align:left;max-width:460px;margin-inline:auto}
.cc-fin p{margin:0!important;font-size:14.5px!important;color:rgba(255,255,255,.85)!important;opacity:1!important;transform:none!important}
.cc-fin b{color:#fff}
.cc-fin .cc-btn{flex:none;border:0}
.cc-fin.clair{background:#F4F5F1;border-color:rgba(19,36,30,.1)}
.cc-fin.clair p{color:#5D6B65!important}.cc-fin.clair b{color:#13241E}
@media (max-width:640px){.cc-btn .cc-t{display:none}.cc-btn{padding:0 5px}.cc-fin{flex-direction:column;align-items:stretch;text-align:center}}
`;
document.head.append(Object.assign(document.createElement("style"), { textContent: css }));

const fleche = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>`;
const avatars = () => `<span class="cc-av" aria-hidden="true">${COMPTES.map((c, i) => `<i class="${c.cle === "pro" ? "cc-b" : "cc-a"}">${c.ini}</i>`).join("")}</span>`;

// Ouvre un compte de démonstration, puis l'espace client.
export async function ouvrirCompte(cle, el) {
  if (el) el.setAttribute("aria-busy", "true");
  try {
    const r = await fetch("/api/connexion", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ demo: cle }) });
    const d = await r.json();
    if (d.ok) { location.href = ESPACE; return; }
  } catch {}
  location.href = EN ? "/en/espace/connexion/" : "/espace/connexion/";
}

// ---------- Bouton de l'en-tête et son panneau ----------
const lien = document.querySelector(`header a.connexion, header a[href="${ESPACE}"]`);
if (lien) {
  const b = document.createElement("button");
  b.type = "button"; b.className = "cc-btn"; b.setAttribute("aria-haspopup", "dialog"); b.setAttribute("aria-expanded", "false");
  b.innerHTML = `${avatars()}<span class="cc-t">${L("Voir le compte d'un client", "See a customer account")}</span>`;
  b.setAttribute("aria-label", L("Voir le compte d'un client de démonstration", "See a demo customer account"));
  lien.replaceWith(b);

  const pan = document.createElement("div");
  pan.className = "cc-pan"; pan.hidden = true; pan.setAttribute("role", "dialog"); pan.setAttribute("aria-label", L("Comptes clients de démonstration", "Demo customer accounts"));
  pan.innerHTML = `<h2>${L("Entrez chez un client.", "Step into a customer's account.")}</h2>
    <p>${L("Deux comptes de démonstration, avec leurs vraies données Nexudus. Tout ce que vous y faites arrive dans Nexudus Admin.", "Two demo accounts, with their real Nexudus data. Everything you do there lands in Nexudus Admin.")}</p>
    <div class="cc-l">${COMPTES.map(c => `<button class="cc-c" type="button" data-cc="${c.cle}"><span class="cc-i ${c.cle === "pro" ? "cc-b" : "cc-a"}">${c.ini}</span><span><b>${c.nom}</b><span>${c.role}</span><em>${c.detail}</em></span>${fleche}</button>`).join("")}</div>
    <p class="cc-pied">${L("Vous avez votre propre compte ?", "Have your own account?")} <a href="${EN ? "/en/espace/connexion/" : "/espace/connexion/"}">${L("Se connecter", "Sign in")}</a></p>`;
  document.body.append(pan);

  const placer = () => { const r = b.getBoundingClientRect(); pan.style.top = `${r.bottom + 10}px`; pan.style.right = `${Math.max(12, innerWidth - r.right)}px`; };
  const fermer = () => { pan.hidden = true; b.setAttribute("aria-expanded", "false"); };
  b.addEventListener("click", e => { e.stopPropagation(); if (pan.hidden) { placer(); pan.hidden = false; b.setAttribute("aria-expanded", "true"); pan.querySelector(".cc-c").focus(); } else fermer(); });
  pan.addEventListener("click", e => { e.stopPropagation(); const c = e.target.closest("[data-cc]"); if (c) ouvrirCompte(c.dataset.cc === "pro" ? "pro" : true, c); });
  document.addEventListener("click", fermer);
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !pan.hidden) { fermer(); b.focus(); } });
  addEventListener("resize", () => { if (!pan.hidden) placer(); });
  addEventListener("scroll", () => { if (!pan.hidden) placer(); }, { passive: true });
}

// ---------- Fin de parcours : « voici ce que votre client voit ensuite » ----------
export function blocSuite(cle, clair) {
  const c = COMPTES.find(x => x.cle === cle) || COMPTES[0];
  const d = document.createElement("div");
  d.className = "cc-fin" + (clair ? " clair" : "");
  d.innerHTML = `<p>${cle === "pro"
      ? L(`<b>Et ensuite ?</b> Voyez l'espace d'un locataire déjà installé : celui de ${c.nom}.`, `<b>What happens next?</b> See the account of a tenant already on site: ${c.nom}.`)
      : L(`<b>Et ensuite ?</b> Voyez ce que votre client retrouve dans son espace : celui de ${c.nom}.`, `<b>What happens next?</b> See what your customer finds in their account: ${c.nom}'s.`)}</p>
    <button class="cc-btn" type="button"><span class="cc-av" aria-hidden="true"><i class="${cle === "pro" ? "cc-b" : "cc-a"}">${c.ini}</i></span><span class="cc-t" style="display:inline">${L("Ouvrir son espace", "Open the account")}</span></button>`;
  d.querySelector("button").addEventListener("click", e => ouvrirCompte(cle, e.currentTarget));
  return d;
}
