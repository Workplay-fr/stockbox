// Inventaire du box : chaque objet déclaré par le client est un article d'inventaire Nexudus rattaché à l'unité
// du plan (le box) et attribué au client. Le gestionnaire le retrouve dans Flow > Articles d'inventaire.
import { nx, lire, CFG, isoZ } from "./nexudus.js";

// Chemin REST des articles d'inventaire : résolu une fois puis gardé en mémoire.
let BASE = null;
async function base(env) {
  if (BASE) return BASE;
  for (const p of ["/spaces", "/sys", "/billing"]) {
    try { await lire(env, `${p}/inventoryassets?size=1`); return (BASE = p); } catch (e) { if (e.status !== 404) throw e; }
  }
  throw new Error("Articles d'inventaire introuvables dans l'API Nexudus.");
}

export async function lister(env, boxId) {
  if (!boxId) return [];
  const b = await base(env);
  const d = await lire(env, `${b}/inventoryassets?InventoryAsset_FloorPlanDesk=${boxId}&InventoryAsset_Business=${CFG.business}&size=100&orderBy=CreatedOn&dir=0`);
  return (d.Records || []).filter(a => Number(a.FloorPlanDeskId) === Number(boxId)).map(a => ({ id: a.Id, nom: a.Name }));
}

export async function ajouter(env, id, boxId, nomBox, nom) {
  const b = await base(env);
  const r = await nx(env, "POST", `${b}/inventoryassets`, {
    BusinessId: CFG.business, Name: nom, AssignToType: 3, FloorPlanDeskId: boxId,
    Description: `Déclaré par le client depuis l'espace client · box ${nomBox}`,
  });
  const assetId = r.Value && r.Value.Id;
  if (assetId) {
    await nx(env, "POST", `${b}/coworkerinventoryassets`, {
      CoworkerId: id.client, BusinessId: CFG.business, InventoryAssetId: assetId, AssignedFrom: isoZ(new Date()),
      Notes: `Rangé dans le box ${nomBox}`,
    }).catch(e => console.error("attribution inventaire", e.message));
  }
  return { id: assetId, nom };
}

// Retrait demandé par le client : l'attribution puis l'article sont supprimés, seulement s'il est bien dans son box.
export async function retirer(env, boxId, assetId) {
  const b = await base(env);
  const a = await lire(env, `${b}/inventoryassets/${assetId}`);
  if (Number(a.FloorPlanDeskId) !== Number(boxId)) throw Object.assign(new Error("Cet objet n'est pas dans votre box."), { public: true, statut: 403 });
  const att = await lire(env, `${b}/coworkerinventoryassets?CoworkerInventoryAsset_InventoryAsset=${assetId}&size=50`).catch(() => ({ Records: [] }));
  for (const x of att.Records || []) if (Number(x.InventoryAssetId) === Number(assetId)) await nx(env, "DELETE", `${b}/coworkerinventoryassets/${x.Id}`).catch(e => console.error("attribution", e.message));
  await nx(env, "DELETE", `${b}/inventoryassets/${assetId}`);
}
