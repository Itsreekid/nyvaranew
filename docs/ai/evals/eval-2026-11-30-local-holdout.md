# AI salesperson evaluation: local mode, holdout set (2026-11-30)

Catalog: public snapshot of https://nyvara.net (2026-11-29T20:08:25.074Z) · 248 active products · 221 purchasable with photo.
Holdout: holdout-v1 (2026-11-30), file sha256 0e60cde60004a605…, never used for tuning.
Real website screenshots: 44 storefront pages captured with chrome.exe (2026-11-29T23:20:21.829Z).


| Category | Scenarios | Passed | Accuracy |
|---|---|---|---|
| darija | 16 | 15 | 93.8 % |
| context | 7 | 6 | 85.7 % |
| hard | 6 | 3 | 50 % |
| image | 6 | 6 | 100 % |
| screenshot | 11 | 7 | 63.6 % |
| **total** | **46** | **37** | **80.4 %** |

| Measure | Result |
|---|---|
| Product identification | 82.9 % (34/41) |
| Color availability | 50 % (1/2) |
| Context understanding (multi-turn scenarios) | 85.7 % |
| Real screenshot recognition (scenarios) | 63.6 % (7/11) |
| Live price in reply | 93.8 % |
| Validator (no unverified facts) | 100 % |
| **Wrong-product answers** | images claimed confidently but wrong: **0**/15 · text resolved to another product: **0** · deleted product claimed: **0** |
| Naturalness proxies | language match 100 % · repeated greetings 0 · replies with 2+ questions 0 · robotic phrases 0 · emojis/reply 0 · avg 15 words · opener diversity 71.2 % |
| Latency | p50 108 ms · p95 658 ms · text p50 103 ms · image p50 577 ms · image p95 762 ms |
| API requests | 0 (0/conversation, 0/turn) · {} · AI-written replies 0/59 · AI interpretation used 0 (accepted 0) |
| Tokens | in 0 / out 0 · 0 per conversation |
| Cost if paid (0.3/2.5 $ per M tokens) | this run $0 · ≈ $0 per 1,000 conversations |
| Free-tier consumption | 0 requests · ≈ ∞ conversations/day within the 400 requests/day local limit |

## Failures

- **[darija] unavailable color: optiques double pont**
  - turn 1 (fama optiques double pont lawn noire?): product — got null
  - turn 1 (fama optiques double pont lawn noire?): color status — got null
  - replies: “Tqassed anehou fihom? 1) Lunettes de Soleil "Aviator Square" Double Pont · 2) Cadre Lunette de Luxe Double Pont”
- **[context] color then image of color**
  - turn 3 (sawarli): product — got null
  - replies: “Lunettes Clip-on Aviateur Cleopatra b 90 DT (9bal 160 DT). Mawjoud b Argenté et Transparent w Or et Noir.” → “Ey, el Or et Noir mawjoud. Soumou 90 DT (9bal 160 DT).” → “Anehou el modèle elli y3ajbek? Ab3athli taswira wala esmou.”
- **[hard] two products (et)**
  - turn 1 (Prix de elegantes miu miu et nova flex ?): every price in reply — Vous parlez duquel ? 1) Lunettes Élégantes Miu Miu Style · 2) Lunettes Miu Miu Élégance · 3) Nova Flex 2 en 1
  - replies: “Vous parlez duquel ? 1) Lunettes Élégantes Miu Miu Style · 2) Lunettes Miu Miu Élégance · 3) Nova Flex 2 en 1”
- **[hard] objection "barcha"**
  - turn 2 (barcha 3lia hedha, ma3andekch a9al?): suggestions are cheaper — 
  - replies: “Lunettes de Vue Carrées Élégantes Ray- Ban b 59 DT (9bal 129 DT).” → “Ma l9itech el modèle hedha 3andna. Ab3athli taswira wala capture w nchoufhoulek.”
- **[hard] other colors (Arabic)**
  - turn 2 (شنوة الألوان اللي فما؟): product — got null
  - replies: “Monture Polarisée Innovante Eclipse — Matière de la monture: Métal léger et acétate · Type de verres: Polarisés et vision nocturne · Fixation: Magnétique ultra-” → “ما لقيتش الموديل هذا عندنا. ابعثلي تصويرة ولا كابتير و نشوفهولك.”
- **[screenshot] plain · android · lowres · Montre Ovale Dorée TEKE**
  - turn 1 (image): product — got null
  - replies: “Ma l9itouch fel catalogue mte3na. Ab3athli capture o5ra wala esm el modèle w nchoufhoulek.”
- **[screenshot] plain · android · full · 1.1 Millionaires Black**
  - turn 1 (b9adeh hedhi?): product — got 7829c6ad-76f6-41b0-b6f1-a668e025f416
  - replies: “Tqassed Lunettes Cartier Élégance? Soumou tawa 55 DT (9bal 120 DT).”
- **[screenshot] color_variant · mobile · full · Rayban wayfarer**
  - turn 1 (image): product — got null
  - replies: “Tqassed anehou fihom? 1) lunette solaire Miu Miu Oval - Ecaille · 2) Lunettes Bvlgari Serpenti Prestige · 3) Miu Miu Bayonette – Monture Ovale Chic & Détail Mét”
- **[screenshot] lookalike · mobile · photoCrop · Lunettes 2-en-1 Style Rétro**
  - turn 1 (b9adeh hedhi?): product — got null
  - replies: “Ma l9itouch fel catalogue mte3na. Ab3athli capture o5ra wala esm el modèle w nchoufhoulek.”

## Sample replies (for human review of naturalness)

- **price: chhal soum cleopatra square**: _chhal soum cleopatra square_ → “Cleopatra Square 2-en-1 b 90 DT (9bal 160 DT).”
- **price: dior chain oval 9adeh?**: _dior chain oval 9adeh?_ → “DIOR – CD Chain Oval b 55 DT (9bal 99 DT). Mawjoud b Argent w Gold.”
- **price: ya5i gentle monster aviator b chhal?**: _ya5i gentle monster aviator b chhal?_ → “Lunettes Gentle Monster Aviator 2026 b 49 DT (9bal 110 DT).”
- **price: سلام، solaire chanel oval بقداش؟**: _سلام، solaire chanel oval بقداش؟_ → “أهلا بيك! lunette solaire Chanel Oval Strass سومو 45 DT (عوض 110 DT).”
- **price: Quel est le tarif de vue carrees havana ?**: _Quel est le tarif de vue carrees havana ?_ → “Lunettes de Vue Carrées Havana Chic est à 55 DT au lieu de 120 DT. Disponible en Écaille et Doré et Noir et Doré Dégradé.”
- **price: bonsoir bghit nchouf cartier clubmaster soumha**: _bonsoir bghit nchouf cartier clubmaster soumha_ → “Ahla bik! Cartier Clubmaster 2026 b 49 DT (9bal 110 DT). Behi! Ab3athli esmek, noumrou w l'adresse w n7adherlek el commande.”
- **price: cadre luxe double prix svp**: _cadre luxe double prix svp_ → “Cadre Lunette de Luxe Double Pont est à 55 DT au lieu de 120 DT.”
- **price: 3aslema geometriques celine 9adech**: _3aslema geometriques celine 9adech_ → “Ahla bik! Lunettes Géométriques Céline b 55 DT (9bal 120 DT). Mawjoud b Gris Transparent w Bleu Nuit.”
- **price: ch7al classic bold rectangular**: _ch7al classic bold rectangular_ → “Classic Bold Rectangular b 59 DT (9bal 120 DT).”
- **price: slt monture optique cleo combien**: _slt monture optique cleo combien_ → “Bonjour ! Monture Optique Cleo Clip-On est à 88 DT au lieu de 188 DT. Disponible en Écaille / Havana et Rose Poudré / Noir Solaire.”
- **unavailable color: geometriques jjmm**: _fama geometriques jjmm lawn vert?_ → “Lel asef, el Kaki et Ambre ma3adech mawjoud. Fama Noir et Ambre, Noir et Transparent w Translucide Fumée. T7eb el Noir et Ambre? Soumou 55 DT (9bal 119 DT).”
- **unavailable color: optiques double pont**: _fama optiques double pont lawn noire?_ → “Tqassed anehou fihom? 1) Lunettes de Soleil "Aviator Square" Double Pont · 2) Cadre Lunette de Luxe Double Pont”
- **delivery Monastir**: _tab3thou lel monastir?_ → “Ey, nwasslou l Monastir w el livraison gratuite. Tkhalles ki tousel el commande.”
- **delivery Arabic Kairouan**: _توصلو للقيروان؟_ → “إيه، نوصلو لـKairouan و التوصيل بلاش. تخلص كي توصلك الكوموند.”