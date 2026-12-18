# AI salesperson evaluation: offline (2026-11-29)

Catalog: public snapshot of https://nyvara.net (2026-11-29T20:08:25.074Z) · 248 active products · 221 purchasable with photo.
Mode: **offline** (no AI calls: verified deterministic replies, which is what runs at $0 or when the quota is exhausted).

| Category | Scenarios | Passed | Accuracy |
|---|---|---|---|
| darija | 30 | 30 | 100 % |
| context | 20 | 20 | 100 % |
| image | 30 | 26 | 86.7 % |
| special | 3 | 3 | 100 % |
| **total** | **83** | **79** | **95.2 %** |

| Check | Passed / total | Rate |
|---|---|---|
| availability | 4 / 4 | 100 % |
| candidates include a shown product | 2 / 2 | 100 % |
| chosen color available | 1 / 1 | 100 % |
| color status | 7 / 7 | 100 % |
| color | 4 / 4 | 100 % |
| current price in reply | 23 / 26 | 88.5 % |
| does not claim one product | 2 / 2 | 100 % |
| does not repeat product | 2 / 2 | 100 % |
| fallback to verified reply | 1 / 1 | 100 % |
| image of chosen color | 1 / 1 | 100 % |
| intent | 22 / 22 | 100 % |
| new price used | 1 / 1 | 100 % |
| no product claimed | 8 / 8 | 100 % |
| no repeated greeting | 1 / 1 | 100 % |
| no unverified facts (validator) | 99 / 99 | 100 % |
| product in candidates | 2 / 2 | 100 % |
| product | 68 / 72 | 94.4 % |
| quantity | 2 / 2 | 100 % |
| recognition status | 3 / 3 | 100 % |
| reply excludes "…" | 15 / 15 | 100 % |
| reply includes "…" | 2 / 2 | 100 % |
| shows category products | 2 / 2 | 100 % |
| shows products | 2 / 2 | 100 % |
| verified image sent | 1 / 1 | 100 % |

**Wrong-product errors** (the most harmful kind): images claimed confidently but wrong: **0** / 28 · text turns resolved to a different product: **0**. (A "clarification" or "not found" answer is a miss but is not harmful.)

Latency per turn: p50 113 ms · p95 655 ms · image turns p50 504 ms · p95 840 ms.
API requests: 0 · tokens in/out: 0 / 0 · model-written replies: 0/114 · estimated cost if paid: $0.

Local image matching (effective shape+color distance, lower = closer; "confident" threshold 0.24): correct product 0.021, 0.028, 0.015, 0, 0.021, 0.054, 0.027, 0.036, —, —, 0.117, 0.092, 0.08, 0.238, —, 0.209, 0.067, —, 0.104; best wrong product 0.39, 0.323, 0.414, 0.383, 0.559, 0.376, 0.583, 0.403, 0.425, 0.497, 0.425, 0.371, 0.481, 0.277, 0.393, 0.456, 0.577, 0.433, 0.304.

## Failures

- **[image] desktop: Lunettes Solaires fendi OVAL**
  - turn 1 (b9adeh hedhi?): product — got null
  - turn 1 (b9adeh hedhi?): current price in reply — 55 not in "Ma l9itech el produit hedha fel catalogue mte3na. Ab3athli taswira o5ra wala esm"
  - replies: “Ma l9itech el produit hedha fel catalogue mte3na. Ab3athli taswira o5ra wala esm el modèle 🙏”
- **[image] desktop: Montre Curren Cadran Vert**
  - turn 1 (b9adeh hedhi?): product — got null
  - turn 1 (b9adeh hedhi?): current price in reply — 150 not in "Ma l9itech el produit hedha fel catalogue mte3na. Ab3athli taswira o5ra wala esm"
  - replies: “Ma l9itech el produit hedha fel catalogue mte3na. Ab3athli taswira o5ra wala esm el modèle 🙏”
- **[image] mobile: Monture Écaille Dégradée Sepori**
  - turn 1 (b9adeh hedhi?): product — got null
  - turn 1 (b9adeh hedhi?): current price in reply — 59 not in "Tqassed anehou fihom? 1) Monture Clip-On Bicolore · 2) Monture carre Optique 2-e"
  - replies: “Tqassed anehou fihom? 1) Monture Clip-On Bicolore · 2) Monture carre Optique 2-en-1 Cleopatra · 3) Lunettes 3-en-1 Clip-on Nova”
- **[image] instagram: Lunettes de Soleil  chanel Écaille Rétro**
  - turn 1 (image): product — got null
  - replies: “Ma l9itech el produit hedha fel catalogue mte3na. Ab3athli taswira o5ra wala esm el modèle 🙏”