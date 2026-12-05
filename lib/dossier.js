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
      type: f.DocumentTemplateGuid === MODELE_CONTRAT ? "contrat" : /assurance/i.test(f.Name || "") ? "assurance" : "autre",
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
