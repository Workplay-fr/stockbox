// Inventaire du box : chaque objet déclaré par le client est un article d'inventaire Nexudus rattaché à l'unité
// du plan (le box) et attribué au client. Le gestionnaire le retrouve dans Flow > Articles d'inventaire.
import { nx, lire, CFG, isoZ, API } from "./nexudus.js";

// Chemin REST des articles d'inventaire : résolu une fois puis gardé en mémoire.
let BASE = null;
async function base(env) {
  if (BASE) return BASE;
  const erreurs = [];
  for (const p of ["/content", "/spaces", "/sys", "/billing", "/support", "/community", "/crm"]) {
    try { const d = await lire(env, `${p}/inventoryassets?size=1`); if (d && Array.isArray(d.Records)) return (BASE = p); } catch (e) { erreurs.push(`${p} ${e.status || ""}`); }
  }
  console.error("inventoryassets : aucun chemin", erreurs.join(", "));
  throw new Error("Articles d'inventaire introuvables dans l'API Nexudus.");
}

export async function lister(env, boxId) {
  if (!boxId) return [];
  const b = await base(env);
  const d = await lire(env, `${b}/inventoryassets?InventoryAsset_FloorPlanDesk=${boxId}&InventoryAsset_Business=${CFG.business}&size=100&orderBy=CreatedOn&dir=0`);
  return (d.Records || []).filter(a => Number(a.FloorPlanDeskId) === Number(boxId))
    .map(a => ({ id: a.Id, nom: a.Name, valeur: a.Value != null ? Number(a.Value) : null, photo: !!a.ImageFileName, maj: a.UpdatedOn }));
}

export async function ajouter(env, id, boxId, nomBox, nom, valeur, photo) {
  const b = await base(env);
  const corps = {
    BusinessId: CFG.business, Name: nom, AssignToType: 3, FloorPlanDeskId: boxId,
    Description: `Déclaré par le client depuis l'espace client · box ${nomBox}`,
    ...(valeur != null ? { Value: valeur } : {}),
  };
  // La photo part directement dans la requête (image réduite sur l'appareil). Si Nexudus la refuse,
  // l'objet est quand même enregistré, sans photo.
  let r, photoOk = false;
  if (photo) {
    try { r = await nx(env, "POST", `${b}/inventoryassets`, { ...corps, NewImageUrl: photo }); photoOk = true; }
    catch (e) { console.error("photo inventaire refusée", e.message); }
  }
  if (!r) r = await nx(env, "POST", `${b}/inventoryassets`, corps);
  const assetId = r.Value && r.Value.Id;
  if (assetId) {
    await nx(env, "POST", `${b}/coworkerinventoryassets`, {
      CoworkerId: id.client, BusinessId: CFG.business, InventoryAssetId: assetId, AssignedFrom: isoZ(new Date()),
      Notes: `Rangé dans le box ${nomBox}`,
    }).catch(e => console.error("attribution inventaire", e.message));
  }
  let aPhoto = false;
  if (photoOk && assetId) aPhoto = !!(await lire(env, `${b}/inventoryassets/${assetId}`).catch(() => ({}))).ImageFileName;
  return { id: assetId, nom, valeur: valeur ?? null, photo: aPhoto, photoRefusee: !!photo && !aPhoto };
}

// Photo d'un objet : relue dans Nexudus (le chemin de l'image est résolu une fois puis gardé en mémoire).
let CHEMIN_PHOTO = null;
export async function photo(env, boxId, assetId) {
  const b = await base(env);
  const a = await lire(env, `${b}/inventoryassets/${assetId}`);
  if (Number(a.FloorPlanDeskId) !== Number(boxId) || !a.ImageFileName) return null;
  const auth = "Basic " + btoa(`${env.NEXUDUS_USER}:${env.NEXUDUS_PASSWORD}`);
  const essais = CHEMIN_PHOTO ? [CHEMIN_PHOTO] : [`${b}/inventoryassets/getimage/{id}`, `${b}/inventoryassets/{id}/image`, `${b}/inventoryassets/image/{id}`, `${b}/inventoryassets/getimage?id={id}`];
  for (const c of essais) {
    const r = await fetch(API + c.replace("{id}", assetId), { headers: { authorization: auth } }).catch(() => null);
    if (r && r.ok && /^image\//.test(r.headers.get("content-type") || "")) { CHEMIN_PHOTO = c; return r; }
  }
  console.error("photo inventaire : aucun chemin d'image ne répond", a.ImageFileName);
  return null;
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
