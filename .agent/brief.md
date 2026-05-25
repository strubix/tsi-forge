# Projet : `tsi-forge`

> Nom validé le 2026-05-25. Alternatives écartées : `traktor-mapper`, `mcp-traktor` (trademark Native Instruments / Allen & Heath), `mapwright`, `mapsmith`, `cuesmith`.
> Ce fichier est le brief de référence — le re-feed à Claude au début d'une session si le contexte manque.

## Pitch en 1 ligne
Un **MCP server** qui permet à n'importe quel client LLM (Claude Desktop, Cursor, Claude Code) de générer des fichiers `.tsi` Traktor valides depuis une description en langage naturel, en commençant par le contrôleur **Allen & Heath Xone:K3** + **Traktor Pro 3**.

## Pain résolu
Configurer manuellement un mapping Traktor (40+ contrôles × modifiers × layers) dans le Controller Manager est notoirement pénible. L'utilisateur décrit son intent en français/anglais à son LLM préféré, le MCP fournit les primitives déterministes (encode/decode/catalog), et un `.tsi` importable sort à la fin.

## Architecture cible

```
@tsi-forge/core           (lib TS pure, npm, MIT)
  ├─ encode(json) → Buffer  // JSON typé → XML wrapper + base64 + binaire big-endian
  ├─ decode(.tsi) → json
  ├─ catalogs/              // tables TraktorControlId + layouts contrôleurs
  └─ schemas/               // zod schemas + types pour MappingJSON

@tsi-forge/mcp-server     (consomme core, npm, MIT, registry MCP officiel)
  Tools exposés :
    - generate_mapping_template   // squelette pour un contrôleur donné
    - encode_mapping              // MappingJSON → .tsi blob
    - decode_tsi                  // .tsi blob → MappingJSON
    - list_traktor_actions        // catalogue des actions mappables (filtrable)
    - list_controller_layout      // contrôles physiques du device (K3, K2…)
    - validate_mapping            // schéma + cohérence (pas de double-binding, etc.)
```

**Important** : le serveur MCP **n'appelle JAMAIS de LLM lui-même**. Il expose des primitives déterministes. Le raisonnement est fait par le LLM hôte côté utilisateur → coût $0 pour le mainteneur, BYOK natif par design.

## Scope v1 (~4 semaines part-time)

- **Contrôleur** : Xone:K3 *only*
- **Traktor** : Pro 3 *only* (Plus / Traktor 4 = v2, format binaire change)
- **Distribution** : npm + listing dans le registry MCP officiel
- **Pas de CLI** en v1 (peut venir en v2 si demande)
- **Pas de web app** en v1

## Ressources d'analyse (à étudier AVANT toute ligne de code)

| Source | URL | À en tirer |
|---|---|---|
| `cmdr` (C#/.NET, TP3.3, juil. 2020) | https://github.com/cmdr-editor/cmdr | **Référence vivante** de l'encodeur binaire — impl la plus récente et fonctionnelle, à porter en TS |
| `ivanz` wiki (TP2, 2014) | https://github.com/ivanz/TraktorMappingFileFormat/wiki/File-Format-Specification | Spec lisible du format (frames `DEVI`/`DDDC`/`DCDT`/`CMAI`/`CMAD`, layout big-endian style ID3v2) |
| Super Xtreme Mapper (Swift, macOS, AI-powered) | https://superxtrememapper.github.io/super-xtreme-mapper/ | **Concurrent direct** mais form-factor différent (app native). Étudier leur approche LLM pour s'en démarquer |

## Stack technique imposée

- **TypeScript NodeNext ESM strict**
- **Bun** pour scripts/tooling/tests (cohérent avec conventions globales)
- `@modelcontextprotocol/sdk` officiel pour le serveur MCP
- `bun test` (préférence) ou `vitest` pour les tests
- `zod` pour la validation runtime de `MappingJSON`
- **Aucune** dépendance LLM (`@anthropic-ai/sdk`, `openai`, etc.) — le serveur n'appelle pas de modèle
- Code, identifiers, commentaires, README : **anglais**
- Conversations et plans internes : **français**

## Tests critiques

- **Round-trip** : `decode(encode(x)) === x` doit passer pour 100% des `.tsi` de référence collectés (au moins un export propre fourni par Lucas).
- **Validation contre `cmdr`** : exporter le même mapping depuis `cmdr` (Windows/Mono) et depuis `@tsi-forge/core`, comparer les blobs binaires → bit-équivalents (modulo ordre des frames si nécessaire).

## Contraintes process

- **Ne jamais commit sans demande explicite**
- **Jamais signer** les commits (pas de `-S`, pas de `Co-Authored-By`)
- Préférer l'édition d'existant à la création de nouveaux fichiers
- Pas de docs / README markdown non demandés

## Objectif portfolio

Vitrine **"AI engineer"** : démontrer maîtrise du protocole MCP, design de tools déterministes, lib publiée sur npm, RE de format binaire propre. Soigner le README final et la démo (vidéo screen-share avec Claude Desktop importable dans Traktor).

## Plan d'attaque — Phase 1 Audit (1-2 jours, NE PAS CODER)

1. Lire les 3 ressources externes (cmdr en priorité) → cartographier l'encodeur binaire. _(audit en cours → voir [.agent/audit-phase1.md](audit-phase1.md))_
2. Obtenir un export `.tsi` réel (mapping K3 vide ou existant) pour disséquer un cas concret. **← bloquant, fourni par Lucas.** _(résolu : fixtures K2 disséquées byte-exact ; doc officielle A&H confirme **K3 Factory Map ≡ K2** → [k3-layout.md](k3-layout.md). Reste optionnel : un export Factory-Map K3 pour grounder les CC L2/L3.)_
3. Proposer : structure du repo (mono-package vs monorepo), schéma TS initial de `MappingJSON`, plan semaine par semaine sur 4 semaines.
4. Créer `CLAUDE.md` à la racine. _(fait)_
5. **Attendre validation explicite** du plan avant tout `tsc --init` ou code applicatif.
