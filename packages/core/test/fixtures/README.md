# Test fixtures

Real `.tsi` exports are **git-ignored** (see `.gitignore`) — they may be
third-party controller mappings we don't redistribute.

`roundtrip.test.ts` runs the byte-exact binary round-trip against any `.tsi`
dropped in this folder, and is skipped when the folder is empty. To exercise it:

1. In Traktor: **Preferences → Controller Manager → Edit… → Export**.
2. Copy the `.tsi` here.
3. `bun test`.

Fixture-free codec coverage (synthetic frame tree + primitives) lives in
`codec.test.ts` and always runs.
