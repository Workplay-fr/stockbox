// Dossier client dans Nexudus (fichiers du client) : contrat généré par Nexudus depuis son modèle de document,
// attestation d'assurance déposée comme le ferait un courtier. Tout est partagé dans le portail membre.
import { nx, lire, liste, CFG, PRODUITS } from "./nexudus.js";
import { jetonDoc } from "./client.js";

export const MODELE_CONTRAT = "4b6d863c-5598-4cd5-8990-49b74ea75616";   // « Contrat de location de box · StockBox »
export const NOM_ATTESTATION = "Attestation d'assurance";
const ORIGINE = "https://stockbox.workplay.fr";

export async function dossier(env, id) {
  const l = await liste(env, "/spaces/coworkerdatafiles", `CoworkerDataFile_Coworker=${id.client}`, 1).catch(() => []);
  return l.filter(f => Number(f.CoworkerId) === id.client && Number(f.BusinessId) === CFG.business)
    .sort((a, b) => String(b.CreatedOn).localeCompare(String(a.CreatedOn)))
    .map(f => ({
      id: f.Id, nom: (f.Name || "").replace(/\.pdf$|\.html?$/i, "").replace(/^.*? - /, "").replace(/\s{2,}/g, " · "),
      type: f.DocumentTemplateGuid === MODELE_CONTRAT ? "contrat" : /^Mandat de prélèvement/i.test(f.Name || "") ? "mandat" : /assurance/i.test(f.Name || "") ? "assurance" : "autre",
      description: f.Description || "",
      date: f.CreatedOn, partage: !!f.AvailableToUser, signe: !!f.Signed, signature: !!f.RequestDigitalSignature,
    }));
}

// Range ce qui manque : le contrat (généré par Nexudus) et, si le client a pris l'assurance StockBox, l'attestation.
export async function ranger(env, id, connus) {
  const deja = connus || await dossier(env, id);
  const faits = [];
  if (!deja.some(f => f.type === "contrat")) {
    const c = await lire(env, `/billing/coworkercontracts/${id.contrat}`);
    if (c && c.UniqueId && Number(c.CoworkerId) === id.client) {
      await nx(env, "POST", "/spaces/coworkerdatafiles", {
        BusinessId: CFG.business, CoworkerId: id.client, Name: "Contrat de location de box", Description: "Votre contrat de location StockBox.",
        AvailableToUser: true, DocumentTemplateGuid: MODELE_CONTRAT, CoworkerContractGuid: c.UniqueId,
      });
      faits.push("contrat");
    }
  }
  if (!deja.some(f => f.type === "assurance")) {
    const produits = await liste(env, "/billing/contractproducts", `ContractProduct_CoworkerContract=${id.contrat}`, 1).catch(() => []);
    if (produits.some(p => Number(p.CoworkerContractId) === id.contrat && PRODUITS.assurances.includes(Number(p.ProductId)))) {
      await nx(env, "POST", "/spaces/coworkerdatafiles", {
        BusinessId: CFG.business, CoworkerId: id.client, Name: NOM_ATTESTATION, Extension: ".html",
        Description: "Attestation de la Mutuelle des Entrepôts pour le contenu de votre box.",
        AvailableToUser: true, NewFileDataUrl: `${ORIGINE}/attestation/${await jetonDoc(env, id.client, id.contrat)}.html`,
      });
      faits.push("assurance");
    }
  }
  return faits;
}

// ---------- Prélèvement SEPA (simulé) ----------
// Le mandat est rangé dans le dossier du client comme un fichier signé. Seuls le titulaire, le pays et les
// 4 derniers chiffres de l'IBAN sont conservés : l'IBAN complet ne quitte jamais la requête.
export const NOM_MANDAT = "Mandat de prélèvement SEPA";
export function lireMandat(f) {
  if (!f || f.type !== "mandat") return null;
  const g = (re) => (f.description.match(re) || [])[1] || null;
  return { id: f.id, titulaire: g(/Titulaire : ([^·]+?)\s*·/), pays: g(/IBAN ([A-Z]{2})/), fin: g(/•••• (\d{4})/), rum: g(/RUM ([A-Z0-9-]+)/), signe: f.date };
}
export function ibanValide(iban) {
  const v = String(iban || "").replace(/\s+/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(v)) return null;
  const r = (v.slice(4) + v.slice(0, 4)).replace(/[A-Z]/g, c => String(c.charCodeAt(0) - 55));
  let m = 0; for (const ch of r) m = (m * 10 + Number(ch)) % 97;
  return m === 1 ? v : null;
}
export async function signerMandat(env, id, titulaire, iban) {
  const fin = iban.slice(-4), pays = iban.slice(0, 2);
  const jour = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date());
  const rum = `SBX-${id.contrat}-${jour.split("/").reverse().join("")}`;
  await nx(env, "POST", "/spaces/coworkerdatafiles", {
    BusinessId: CFG.business, CoworkerId: id.client, Name: NOM_MANDAT, Extension: ".html", AvailableToUser: true,
    Description: `Titulaire : ${titulaire} · IBAN ${pays}•• •••• ${fin} · RUM ${rum} · signé le ${jour} depuis l'espace client`,
    NewFileDataUrl: `${ORIGINE}/mandat/${await jetonDoc(env, id.client, id.contrat)}.html`,
  });
  return { type: "Prélèvement SEPA", fin, rum, titulaire, signe: new Date().toISOString() };
}
