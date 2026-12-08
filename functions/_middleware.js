// Accès au site : par e-mail (avec anti-robot Turnstile, vérifié par workplay.fr qui enregistre la visite),
// ou par mot de passe pour l'équipe (secret SITE_PASSWORD, second mot de passe facultatif SITE_PASSWORD_2).
// Sans cookie valide : écran d'accès pour les pages, 401 pour /api/*. Les images restent servies pour l'écran d'accès.
// Les visiteurs entrés par e-mail sont suivis (pages vues, lecture de la vidéo) dans le back-office admin.workplay.fr.
import { TURNSTILE_SITEKEY, cookieEmail, lireCookieEmail, demanderAcces, suivre, injecter, relaisVu, estPageHtml } from "../lib/demo-acces.mjs";
const COOKIE = "sb_acces";
const DUREE = 60 * 60 * 24 * 30;

async function jeton(secret) {
  const cle = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", cle, new TextEncoder().encode("stockbox-acces-v1"));
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, "0")).join("");
}
function egal(a, b) { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; }
const lireCookie = (req, nom) => (req.headers.get("cookie") || "").split(/;\s*/).map(c => c.split("=")).find(([k]) => k === nom)?.[1] || "";
const sur = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const versInterne = s => (typeof s === "string" && s.startsWith("/") && !s.startsWith("//") ? s : "/");
// Entrée par l'accueil : le visiteur choisit d'abord son univers (self-stockage ou parc d'activités).
const apres = s => (s === "/" ? "/univers/" : s === "/en/" ? "/en/univers/" : s);

export async function onRequest({ request, env, next, waitUntil }) {
  const url = new URL(request.url), p = url.pathname;
  if (p.startsWith("/img/") || p === "/favicon.svg" || p === "/robots.txt") return next();
  if (p.startsWith("/attestation/") || p.startsWith("/mandat/")) return next();   // liens signés, vérifiés par la fonction (lus par Nexudus)
  const secrets = [env.SITE_PASSWORD, env.SITE_PASSWORD_2].filter(Boolean);
  const jetons = await Promise.all(secrets.map(jeton));

  if (p === "/deconnexion") return new Response(null, { status: 303, headers: { location: "/", "set-cookie": `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax` } });

  if (p === "/connexion" && request.method === "POST") {
    const f = await request.formData().catch(() => null);
    const suite = versInterne(f && f.get("suite"));
    const mdp = String((f && f.get("mot_de_passe")) || "");
    const email = String((f && f.get("email")) || "").trim().toLowerCase();
    if (mdp) {
      if (!secrets.length) return page(suite, "L'accès n'est pas encore configuré. Revenez un peu plus tard.", 503, email, true);
      const saisi = await jeton(mdp);
      const bon = jetons.find(j => egal(saisi, j));
      if (bon) return new Response(null, { status: 303, headers: { location: apres(suite), "set-cookie": `${COOKIE}=${bon}; Path=/; Max-Age=${DUREE}; HttpOnly; Secure; SameSite=Lax` } });
      await new Promise(r => setTimeout(r, 700));
      return page(suite, "Ce mot de passe n'est pas le bon.", 401, email, true);
    }
    if (!/^[^\s@<>"]{1,64}@[^\s@<>"]+\.[a-z]{2,}$/i.test(email)) return page(suite, "Indiquez une adresse e-mail valide.", 400, email);
    const r = await demanderAcces({ email, site: "stockbox", ts: String((f && f.get("cf-turnstile-response")) || ""), page: suite, req: request });
    if (!r.ok) return page(suite, r.erreur === "robot" ? "La vérification anti-robot n'a pas abouti. Réessayez." : "L'accès est momentanément indisponible. Réessayez dans un instant.", 403, email);
    return new Response(null, { status: 303, headers: { location: apres(suite), "set-cookie": `${COOKIE}=${await cookieEmail(secrets[0] || "stockbox", email, r.jeton)}; Path=/; Max-Age=${DUREE}; HttpOnly; Secure; SameSite=Lax` } });
  }

  const recu = lireCookie(request, COOKIE);
  const acces = recu.startsWith("v2.") ? await lireCookieEmail(secrets[0] || "stockbox", recu) : null;
  if (acces || (recu && jetons.some(j => egal(recu, j)))) {
    if (acces && p === "/__vu" && request.method === "POST") return relaisVu(request, acces, "stockbox");
    if (acces && estPageHtml(request, p)) waitUntil(suivre(acces, "stockbox", { type: "page", chemin: p }));
    let r = await next();
    if (acces) r = injecter(r);
    const h = new Headers(r.headers); h.set("x-robots-tag", "noindex, nofollow");
    return new Response(r.body, { status: r.status, headers: h });
  }
  if (p.startsWith("/api/")) return new Response(JSON.stringify({ ok: false, erreur: "Session expirée. Rechargez la page pour vous reconnecter." }), { status: 401, headers: { "content-type": "application/json; charset=utf-8" } });
  let suiteInit = p === "/connexion" ? "/" : p + url.search;
  // Première visite sur l'accueil depuis un navigateur qui n'est pas en français : écran et site en anglais.
  if (suiteInit === "/" && !/^fr\b/i.test(request.headers.get("accept-language") || "fr")) suiteInit = "/en/";
  return page(suiteInit, "", 401);
}

function page(suite, erreur, status, email = "", equipe = false) {
  const en = /^\/en(\/|$)/.test(String(suite || ""));
  const T = (fr, an) => (en ? an : fr);
  const EN = { "Ce mot de passe n'est pas le bon.": "Incorrect password.", "Indiquez une adresse e-mail valide.": "Please enter a valid email address.", "La vérification anti-robot n'a pas abouti. Réessayez.": "The anti-bot check failed. Please try again.", "L'accès est momentanément indisponible. Réessayez dans un instant.": "Access is temporarily unavailable. Please try again shortly." };
  if (en && erreur) erreur = EN[erreur] || erreur;
  const html = `<!doctype html><html lang="${en ? "en" : "fr"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex, nofollow"><title>StockBox · ${T("Accès à la démo", "Demo access")}</title><link rel="icon" href="/favicon.svg">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500;12..96,700&family=Instrument+Sans:wght@400;500;600&display=swap">
<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>
<style>
:root{--em:#0F5C45;--em2:#0A4433;--tg:#F28C28;--f:"Instrument Sans",system-ui,sans-serif;--t:"Bricolage Grotesque",var(--f)}
*{box-sizing:border-box}html,body{height:100%}body{margin:0;font:400 16px/1.55 var(--f);color:#fff;background:#0b2a22 url(/img/facade.webp) center/cover no-repeat;-webkit-font-smoothing:antialiased}
body::before{content:"";position:fixed;inset:0;background:linear-gradient(180deg,rgba(6,24,19,.55),rgba(6,24,19,.25) 45%,rgba(6,24,19,.8))}
main{position:relative;min-height:100%;display:grid;place-items:center;padding:24px}
.carte{position:relative;width:min(460px,100%);padding:34px 30px 28px;border-radius:28px;background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.28);backdrop-filter:blur(18px) saturate(1.3);-webkit-backdrop-filter:blur(18px) saturate(1.3);box-shadow:0 30px 80px rgba(0,0,0,.35);animation:up .8s cubic-bezier(.22,1,.36,1) both}
.logo{display:flex;align-items:center;gap:10px;font:700 22px/1 var(--t);letter-spacing:-.01em}
h1{font:700 clamp(28px,5vw,36px)/1.08 var(--t);letter-spacing:-.02em;margin:22px 0 8px}
p{margin:0 0 22px;color:rgba(255,255,255,.82)}
.champ{display:flex;background:#fff;border-radius:999px;padding:5px 5px 5px 20px;gap:6px}
input{flex:1;min-width:0;border:0;outline:none;font:500 16px/1 var(--f);color:#14231e;background:transparent}
button{border:0;border-radius:999px;background:var(--tg);color:#1a1205;font:600 15px/1 var(--f);padding:14px 22px;cursor:pointer;transition:transform .2s,filter .2s;white-space:nowrap}
button:hover{filter:brightness(1.06);transform:translateY(-1px)}
.ts{margin-top:12px;min-height:0}
.err{min-height:1.4em;margin:10px 4px 0;color:#FFD3AE;font-size:14px}
.rgpd{margin:4px 4px 0;font-size:12.5px;color:rgba(255,255,255,.66)}
.equipe{background:none;border:0;padding:0;margin-top:14px;color:rgba(255,255,255,.7);font:400 13px/1.4 var(--f);text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.equipe:hover{color:#fff;transform:none}
.mdp{display:none;margin-top:14px}.mdp.on{display:flex}
.note{margin:22px 0 6px;padding-top:18px;border-top:1px solid rgba(255,255,255,.2);font-size:13px;color:rgba(255,255,255,.72)}
.note b{color:#fff;font-weight:600}.note a{color:#fff}
.langue{position:absolute;top:26px;right:26px;display:flex;gap:2px;font:600 11px/1 var(--f);letter-spacing:.12em}
.langue a{color:rgba(255,255,255,.65);text-decoration:none;padding:7px 8px;border-radius:999px}.langue a:hover{color:#fff}.langue a[aria-current]{color:#1a1205;background:var(--tg)}
.autre{display:flex;align-items:center;gap:12px;margin-top:10px;padding:8px 12px 8px 8px;border-radius:16px;background:rgba(255,255,255,.08);color:rgba(255,255,255,.8);font-size:13px;text-decoration:none;transition:background .2s}
.autre:hover{background:rgba(255,255,255,.16);color:#fff}.autre img{width:56px;height:38px;object-fit:cover;border-radius:10px;flex:none}.autre b{color:#fff;font-weight:600}.autre i{margin-left:auto;font-style:normal;color:var(--tg)}
@keyframes up{from{opacity:0;transform:translateY(18px)}to{opacity:1;transform:none}}
.m-hero,.m-lib,.champ .ct{display:none}
/* ===== Téléphone : photo et accroche en haut, formulaire dans une feuille blanche ===== */
@media (max-width:640px){
  body{background-position:58% top;background-size:auto 64svh;background-color:#F4F5F1;background-attachment:scroll}
  body::before{position:absolute;height:64svh;inset:0 0 auto;background:linear-gradient(180deg,rgba(6,24,19,.55),rgba(6,24,19,.12) 40%,rgba(6,24,19,.72))}
  main{display:block;padding:0;min-height:0}
  .m-hero{display:flex;flex-direction:column;position:relative;min-height:56svh;padding:calc(18px + env(safe-area-inset-top)) 22px 52px}
  .m-top{display:flex;align-items:center;justify-content:space-between}
  .m-hero .logo{font-size:23px}
  .m-langue{display:flex;padding:3px;border-radius:12px;background:rgba(10,30,24,.5);border:1px solid rgba(255,255,255,.28);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px)}
  .m-langue a{min-width:46px;height:38px;display:grid;place-items:center;border-radius:9px;color:#fff;text-decoration:none;font:600 14px/1 var(--f);letter-spacing:.04em}
  .m-langue a[aria-current]{background:#fff;color:#0B2A21}
  .m-accroche{margin-top:auto}
  .m-accroche h2{font:700 40px/1.02 var(--t);letter-spacing:-.025em;margin:0 0 12px;text-wrap:balance}
  .m-accroche p{margin:0;font-size:17px;line-height:1.45;color:rgba(255,255,255,.88);max-width:30ch}
  .carte{width:100%;margin-top:-26px;border-radius:28px 28px 0 0;padding:14px 22px calc(28px + env(safe-area-inset-bottom));background:#fff;color:#13241E;border:0;box-shadow:0 -12px 40px rgba(0,0,0,.18);backdrop-filter:none;-webkit-backdrop-filter:none;animation:feuille .7s cubic-bezier(.22,1,.36,1) both}
  .carte::before{content:"";display:block;width:44px;height:5px;border-radius:3px;background:#DADDD7;margin:0 auto 18px}
  .carte>.logo,.carte>.langue{display:none}
  h1{font-size:32px;margin:0 0 8px;color:#0B2A21}
  .carte>p{color:#56645E;font-size:16px;margin-bottom:20px}
  .m-lib{display:block;font-size:13.5px;color:#56645E;margin:0 0 6px 4px}
  .champ{flex-direction:column;gap:12px;padding:0;background:none;border-radius:0}
  .champ input{flex:none;width:100%;height:56px;padding:0 18px;border-radius:16px;background:#F4F5F1;border:1.5px solid #DADDD7;font-size:17px;transition:border-color .15s,background .15s}
  .champ input:focus{border-color:var(--em);background:#fff}
  .champ button{height:56px;border-radius:16px;font-size:17px;box-shadow:0 10px 24px -12px rgba(242,140,40,.9)}
  button:hover{transform:none}
  .champ .lg{display:none}.champ .ct{display:inline}
  .err{color:#B4471A;min-height:0;margin:8px 4px 0}
  .err:empty{display:none}
  .ts{margin-top:8px}
  .rgpd{color:#6B7872;font-size:13px;line-height:1.5;margin-top:6px}
  .equipe{color:#56645E;font-size:14px;padding:10px 0;margin-top:4px}
  .equipe:hover{color:#0B2A21}
  .mdp.on{display:flex}
  .note{border-top-color:#E6E8E3;color:#56645E;font-size:14px}
  .note b{color:#13241E}.note a{color:var(--em);font-weight:600}
  .autre{background:#F4F5F1;color:#56645E;min-height:56px}
  .autre:hover{background:#ECEEE9;color:#13241E}.autre b{color:#13241E}.autre i{color:var(--em)}
}
@keyframes feuille{from{transform:translateY(40px);opacity:0}to{transform:none;opacity:1}}
@media (prefers-reduced-motion:reduce){.carte{animation:none}}
</style></head><body><main>
<header class="m-hero"><div class="m-top"><div class="logo">${LOGO}StockBox</div><nav class="m-langue" aria-label="${T("Langue", "Language")}"><a href="${en ? "/" : sur(suite)}" lang="fr" ${en ? "" : 'aria-current="true"'}>FR</a><a href="${en ? sur(suite) : "/en/"}" lang="en" ${en ? 'aria-current="true"' : ""}>EN</a></nav></div>
<div class="m-accroche"><h2>${T("Le stockage, digital et autonome.", "Storage, digital and self-service.")}</h2><p>${T("Votre box réservé en deux minutes, accessible 7 j/7 avec votre code.", "Book your unit in two minutes, open 7 days a week with your code.")}</p></div></header>
<form class="carte" method="post" action="/connexion" id="f">
<nav class="langue" aria-label="${T("Langue", "Language")}"><a href="${en ? "/" : sur(suite)}" lang="fr" ${en ? "" : 'aria-current="true"'}>FR</a><a href="${en ? sur(suite) : "/en/"}" lang="en" ${en ? 'aria-current="true"' : ""}>EN</a></nav>
<div class="logo">${LOGO}StockBox</div>
<h1>${T("Accès à la démo", "Demo access")}</h1><p>${T("Indiquez votre e-mail professionnel pour visiter le site et voir la vidéo côté exploitant.", "Enter your work email to visit the site and watch the operator-side video.")}</p>
<label class="m-lib" for="email-acces">E-mail</label><div class="champ"><input id="email-acces" name="email" type="email" value="${sur(email)}" placeholder="${T("nom@entreprise.fr", "name@company.com")}" autocomplete="email" inputmode="email" aria-label="E-mail" ${equipe ? "" : "required autofocus"}><button type="submit"><span class="lg">${T("Entrer", "Enter")}</span><span class="ct">${T("Entrer dans StockBox", "Enter StockBox")}</span></button></div>
<div class="ts cf-turnstile" data-sitekey="${TURNSTILE_SITEKEY}" data-theme="dark" data-appearance="interaction-only" data-size="flexible"></div>
<input type="hidden" name="suite" value="${sur(suite)}"><p class="err" role="alert">${sur(erreur)}</p>
<p class="rgpd">${T("Votre e-mail sert uniquement à vous donner accès à la démonstration et à vous recontacter à ce sujet. Vous recevrez un e-mail avec les liens des deux démonstrateurs.", "Your email is only used to give you access to the demo and to contact you about it. You will receive an email with links to both demos.")}</p>
<button class="equipe" type="button" id="eq">${T("Accès équipe : mot de passe", "Team access: password")}</button>
<div class="champ mdp ${equipe ? "on" : ""}" id="mdp"><input name="mot_de_passe" type="password" placeholder="${T("Mot de passe", "Password")}" autocomplete="current-password" aria-label="${T("Mot de passe", "Password")}"><button type="submit">OK</button></div>
<div class="note"><b>${T("Un lieu imaginaire.", "An imaginary place.")}</b> ${T("StockBox est un centre de self-stockage fictif. Disponibilités, réservations et contrats fonctionnent avec", "StockBox is a fictional self-storage centre. Availability, bookings and contracts run on")} <b>Nexudus</b>${T(", la plateforme de gestion utilisée par plus de 4 000 espaces dans 90 pays.", ", the management platform used by more than 4,000 spaces in 90 countries.")} <a href="https://nexudus.com" target="_blank" rel="noopener">${T("Découvrir Nexudus", "Discover Nexudus")}</a></div>
<a class="autre" href="https://bdl.workplay.fr/${en ? "en/" : ""}" target="_blank" rel="noopener"><img src="/img/demos/bdl.webp" alt="" width="64" height="44" onerror="this.remove()"><span>${T("Voir aussi", "See also")} <b>${T("Bureau des Légendes, le site démo d'un espace de coworking", "Bureau des Légendes, the demo site of a coworking space")}</b></span><i aria-hidden="true">→</i></a>
<a class="autre" href="https://atrium.workplay.fr/" target="_blank" rel="noopener"><img src="/img/demos/atrium.webp" alt="" width="64" height="44" onerror="this.remove()"><span>${T("Voir aussi", "See also")} <b>${T("Atrium, le portail collaborateur d'un immeuble opéré", "Atrium, the employee portal of an operated building")}</b></span><i aria-hidden="true">→</i></a>
</form></main>
<script>document.getElementById("eq").addEventListener("click",()=>{const m=document.getElementById("mdp");m.classList.toggle("on");if(m.classList.contains("on")){document.querySelector("[name=email]").removeAttribute("required");m.querySelector("input").focus()}})</script>
</body></html>`;
  return new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" } });
}
const LOGO = `<svg width="30" height="30" viewBox="0 0 32 32" aria-hidden="true"><path d="M16 3 28 9.5v13L16 29 4 22.5v-13Z" fill="#F28C28"/><path d="M16 3 28 9.5 16 16 4 9.5Z" fill="#FFB061"/><path d="M16 16v13L4 22.5v-13Z" fill="#D9741A"/></svg>`;
