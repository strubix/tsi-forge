# Bug — `setValueTo` (et tail CMAD) non exposé par la projection `MappingJSON`

> Rapport interne. Découvert en tentant de générer un layer **hotcues** (4 hotcues × 4 decks) pour le Xone:K3 via le MCP.

> **✅ RÉSOLU (2026-05-26)** — `setValueTo` + `setValueType` ajoutés à `MappingEntry`,
> packés/lus dans `jsonToMapping` / `mappingToJson` (`packSetValueTo`, int32 par défaut,
> float optionnel). Round-trip JSON byte-exact. 5 tests ajoutés (`mapping-json.test.ts`),
> 51/51 verts, typecheck clean.
>
> **✅ SUITE (2026-05-26, session 2)** — plusieurs points "Reste ouvert" traités :
> - **plages LED** : `MappingEntry.ledRange` exposé + round-trip (déjà fait dans `mapping-json.ts`).
> - **validation sémantique #5** : implémentée — `TraktorAction.needsSetValue`/`setValueMax`
>   sur les sélecteurs (2196/2317/2318/2328/2331) ; `validate.ts` avertit si un sélecteur
>   `in` laisse `setValueTo` à 0.
> - **helper LED** : `mapping/led.ts` (`ledOutputEntry`, `withLedFeedback`) + outil MCP
>   `add_led_feedback` — génère les entrées `out`/LED appairées (hotcues routés vers
>   `Hotcue N Type`). Catalogue : `ledRange` par action (hotcue type `{-1,5}`).
> - **découvrabilité** : `listActionCategories()` + `list_traktor_actions` renvoie les
>   catégories valides quand 0 résultat ; exemples de doc corrigés (`FXUnit`, pas `FX Unit`).
> - **15 ids manquants** : reconnus dans le catalogue (direction factuelle, `name: null`).
> - 63/63 tests verts, typecheck strict clean, build OK.
>
> **Reste ouvert** : `conditionOne/Two` (modifiers), et un *vrai* label Traktor pour les
> 15 ids `name: null` (à lire dans le Controller Manager — interdit de copier cmdr).

## Résumé

La projection `MappingJSON` (`packages/core/src/mapping/mapping-json.ts`) **n'expose pas** le champ `setValueTo` du frame `CMAD`. À l'encodage il est **figé à `Buffer.alloc(4)` (= 0)** ; au décodage il est **ignoré**. Conséquence : toute action Traktor dont le comportement dépend de « Set to value » est **inexprimable** via la lib (et donc via les outils MCP `encode_mapping` / `decode_tsi`, qui consomment ce schéma).

Le cas le plus visible : **les hotcues**. Dans Traktor, les 4 boutons hotcue d'un deck partagent la même action (`2328` *Select/Set+Store Hotcue*) et ne se distinguent que par `setValueTo` (0,1,2,3). Avec la projection actuelle, les 16 boutons d'un layer hotcue déclencheraient **tous le hotcue 1**.

## Sévérité

**Haute (fonctionnelle).** Bloque une famille entière de mappings — pas un cas de niche. Ne casse pas le round-trip *byte-exact* du niveau frame (`frames/document.ts`), qui reste correct ; le défaut est strictement dans la couche de projection « clean ».

## Localisation

| Fichier | Ligne | Problème |
|---|---|---|
| [mapping-json.ts](/home/lucas/tsi-forge/packages/core/src/mapping/mapping-json.ts#L25) | 25-42 | `MappingEntry` (zod) ne déclare aucun champ `setValueTo`. |
| [mapping-json.ts](/home/lucas/tsi-forge/packages/core/src/mapping/mapping-json.ts#L108) | 108 | Encode : `setValueTo: Buffer.alloc(4)` — figé à 0. |
| [mapping-json.ts](/home/lucas/tsi-forge/packages/core/src/mapping/mapping-json.ts#L69) | 69-86 | Decode (`mappingToJson`) : ne lit jamais `s.setValueTo`. |
| [mapping-settings.ts](/home/lucas/tsi-forge/packages/core/src/frames/mapping-settings.ts#L35) | 35, 71, 114 | Le frame `CMAD`, lui, porte bien `setValueTo: Buffer` (4 octets) et le round-trip frame est correct. |
| [server.ts](/home/lucas/tsi-forge/packages/mcp-server/src/server.ts#L123) | 15, 123, 135 | Le serveur MCP réutilise `MappingJson` du core comme `inputSchema` → **un seul correctif dans le core propage aux outils MCP**. |

## Cause racine

La projection est volontairement « lossy » (cf. docstring du fichier : *« generating fills the opaque/low-level CMAD fields with sensible defaults »*). Mais `setValueTo` n'est **pas** un détail opaque cosmétique : pour les actions à sélecteur, c'est **la donnée porteuse de sens**. Le défaut « valeur par défaut = 0 » est inoffensif pour un fader continu, mais destructeur pour un hotcue / une taille de boucle / un beatjump.

## Preuve empirique

Décodage de [k2-4decks-4fx.tsi](/home/lucas/tsi-forge/packages/core/test/fixtures/k2-4decks-4fx.tsi) au niveau frame (lecture de `setValueTo` en `readInt32BE`) :

```
# Hotcues — action 2328, même action, setValueTo = index du hotcue (N-1)
id=2328  tgt=0  setVal=0  im=2(Hold)  midi=Ch15.Note.C#8   # deck A, hotcue 1
id=2328  tgt=0  setVal=1  im=2        midi=Ch15.Note.A7    # deck A, hotcue 2
id=2328  tgt=0  setVal=2  im=2        midi=Ch15.Note.F7    # deck A, hotcue 3
id=2328  tgt=0  setVal=3  im=2        midi=Ch15.Note.C#7   # deck A, hotcue 4
id=2328  tgt=1  setVal=0..3 ...                            # deck B, hotcues 1-4
# Delete Hotcue — action 2331, idem
id=2331  tgt=0  setVal=0..3  im=3(Direct)
# Loop Size Selector — action 2196, setValueTo = taille
id=2196  tgt=0  setVal=7  im=4(Relative)  midi=Ch15.CC.045
```

`setValueTo` est aussi utilisé comme **valeur cible flottante** en mode `Direct` (mixer interne du même fixture) :

```
id=102  setVal=1065353216  # = 1.0f  (volume → 1.0)
id=301  setVal=1056964608  # = 0.5f  (EQ    → 0.5)
```

→ Le champ est **bi-typé** selon l'action / l'`interactionMode` : entier (index discret) pour les sélecteurs, motif binaire `float32` pour les « set to value ».

## Reproduction

```bash
# encode_mapping de deux boutons hotcue (action 2328, deck A) sur deux notes
# distinctes → les deux ressortent avec setValueTo=0 → même hotcue dans Traktor.
# decode_tsi de k2-4decks-4fx.tsi → tous les 2328 ressortent identiques côté JSON,
# l'index de hotcue est perdu : decode→encode via MappingJSON corrompt les hotcues.
```

## Champs CMAD également perdus par la projection (secondaire)

Même mécanisme de hardcode, à arbitrer séparément :

- `conditionOne` / `conditionTwo` ([L110-111](/home/lucas/tsi-forge/packages/core/src/mapping/mapping-json.ts#L110)) — **modifiers** (indispensables pour des mappings conditionnés par SHIFT/modifier).
- `ledMin/MaxControllerRange` + `ledInvert` / `ledBlend` — **plage et comportement du feedback LED** (mappings `out`).
- `rotaryAcceleration`, `hasValueUI` / `valueUIType` — cosmétiques, défauts acceptables a priori.

## Correctif proposé

### 1. Schéma — `MappingEntry`

Ajouter un champ optionnel. Recommandation : exposer l'entier (couvre hotcues, loop size, beatjump). Prévoir un mode `float` pour les « Direct value set ».

```ts
// mapping-json.ts, dans MappingEntry
/** "Set to value" (CMAD.setValueTo). Index discret (hotcue, loop size, …)
 *  ou, si valueType==="float", valeur cible flottante (Direct mode). */
setValueTo: z.number().optional(),
setValueType: z.enum(["int", "float"]).optional(), // défaut "int"
```

### 2. Encode — `jsonToMapping` (remplacer la ligne 108)

```ts
setValueTo: encodeSetValueTo(entry.setValueTo, entry.setValueType),
// helper :
function encodeSetValueTo(v = 0, t: "int" | "float" = "int"): Buffer {
  const b = Buffer.alloc(4);
  if (t === "float") b.writeFloatBE(v, 0); else b.writeInt32BE(v, 0);
  return b;
}
```

### 3. Decode — `mappingToJson`

Lire `s.setValueTo` et le re-projeter (par défaut en `int` ; `float` si le catalogue indique que l'action attend un flottant). À ce stade, exposer l'entier suffit à rendre le round-trip JSON **non destructif** pour les hotcues.

### 4. Propagation MCP

Aucune modif côté `mcp-server` : `server.ts` réutilise `MappingJson`. Vérifier juste que `encode_mapping` / `validate_mapping` exposent bien le nouveau champ dans leur JSON Schema généré.

### 5. (Optionnel) Validation sémantique

Dans [validate.ts](/home/lucas/tsi-forge/packages/core/src/mapping/validate.ts) : avertir si une action « à sélecteur » connue (hotcue `2328`/`2331`, loop size `2196`, beatjump `2380`…) a `setValueTo` absent/0 alors qu'un index ≥ 1 est probablement attendu. Nécessite un flag `needsSetValue` dans le catalogue d'actions.

## Tests à ajouter

- **Non-régression round-trip JSON** : décoder `k2-4decks-4fx.tsi` → `MappingJSON` → ré-encoder, et asserter que les `setValueTo` des `2328`/`2331`/`2196` survivent (0,1,2,3 / 7).
- **Encode ciblé** : construire 4 entrées hotcue (action `2328`, deck A, `setValueTo` 0-3), encoder, re-décoder au niveau frame, vérifier `setVal` = 0,1,2,3.
- **Float** : une entrée `Direct` `setValueTo: 1.0, setValueType: "float"` → vérifier le motif `0x3F800000`.

## Note de contournement (en attendant le fix)

La génération d'un layer hotcue est possible **hors MCP** via la lib core : appeler `mappingsFromJson`, puis patcher `settings.setValueTo` par hotcue avant `encodeDocument`. Le résultat est identique à ce que produira le MCP une fois `setValueTo` exposé.
