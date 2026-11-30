// Accès par e-mail aux démonstrateurs (fichier partagé par bdl.workplay.fr et stockbox.workplay.fr).
// workplay.fr vérifie l'anti-robot (Turnstile), enregistre l'accès, envoie l'e-mail de bienvenue et suit les vidéos.
export const TURNSTILE_SITEKEY = "0x4AAAAAAGVzzXfru-m6sNPZ";
const CENTRAL = "https://workplay.fr/api/demo";

const b64 = s => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const deb64 = s => { try { return decodeURIComponent(escape(atob(s.replace(/-/g, "+").replace(/_/g, "/")))); } catch { return ""; } };
async function hmac(cle, texte) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode("acces-email-v2|" + cle), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const s = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(texte));
  return [...new Uint8Array(s)].slice(0, 16).map(b => b.toString(16).padStart(2, "0")).join("");
}

// Valeur du cookie d'accès : v2.<e-mail>.<jeton de suivi>.<signature du site>
export async function cookieEmail(cleSite, email, jeton) {
  return `v2.${b64(email)}.${jeton}.${await hmac(cleSite, email + "|" + jeton)}`;
}
export async function lireCookieEmail(cleSite, valeur) {
  const [v, e, jeton, sig] = String(valeur || "").split(".");
  if (v !== "v2" || !e || !jeton || !sig) return null;
  const email = deb64(e);
  if (!email || sig !== await hmac(cleSite, email + "|" + jeton)) return null;
  return { email, jeton };
}

export async function demanderAcces({ email, site, ts, page, req }) {
  const cf = req.cf || {};
  try {
    const r = await fetch(CENTRAL + "/acces", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, site, ts, page, ip: req.headers.get("cf-connecting-ip") || "", lieu: [cf.city, cf.country].filter(Boolean).join(", "), nav: (req.headers.get("user-agent") || "").slice(0, 200) }) });
    const j = await r.json().catch(() => ({}));
    return r.ok && j.ok ? { ok: true, jeton: j.jeton } : { ok: false, erreur: j.erreur || "indisponible" };
  } catch { return { ok: false, erreur: "indisponible" }; }
}

export function suivre(acces, site, donnees) {
  return fetch(CENTRAL + "/vu", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...donnees, site, email: acces.email, jeton: acces.jeton }) }).catch(() => {});
}

// Suivi de lecture des vidéos de démonstration (celles qui ont des contrôles), injecté dans les pages.
export const SCRIPT_VIDEOS = `<script>(()=>{const vus=new WeakMap();function suivre(v){if(vus.has(v))return;const m={p:new Set(),max:0};vus.set(v,m);const nom=()=>(v.currentSrc||v.src||"").split("/").pop().split("?")[0];const envoi=p=>{try{navigator.sendBeacon("/__vu",JSON.stringify({video:nom(),pct:p,secondes:Math.round(m.max)}))}catch(e){}};v.addEventListener("play",()=>{if(!m.p.has(0)){m.p.add(0);envoi(0)}});v.addEventListener("timeupdate",()=>{m.max=Math.max(m.max,v.currentTime||0);const p=v.duration?Math.floor(v.currentTime/v.duration*100):0;for(const s of [25,50,75,95])if(p>=s&&!m.p.has(s)){m.p.add(s);envoi(s)}});v.addEventListener("pause",()=>{if(m.max>5&&!v.ended)envoi(v.duration?Math.floor(m.max/v.duration*100):0)})}const scan=()=>document.querySelectorAll("video[controls]").forEach(suivre);scan();new MutationObserver(scan).observe(document.documentElement,{childList:true,subtree:true})})();</script>`;

// Ajoute le script de suivi aux pages HTML.
export function injecter(reponse) {
  const type = reponse.headers.get("content-type") || "";
  if (!type.includes("text/html")) return reponse;
  return new HTMLRewriter().on("body", { element(el) { el.append(SCRIPT_VIDEOS, { html: true }); } }).transform(reponse);
}

// POST /__vu depuis la page : relayé à workplay.fr avec l'e-mail du cookie.
export async function relaisVu(request, acces, site) {
  const d = await request.json().catch(() => ({}));
  await suivre(acces, site, { type: "video", video: String(d.video || "").slice(0, 80), pct: +d.pct || 0, secondes: +d.secondes || 0 });
  return new Response(null, { status: 204 });
}

export const estPageHtml = (req, p) => req.method === "GET" && (req.headers.get("accept") || "").includes("text/html") && !/\.[a-z0-9]{2,5}$/i.test(p);
