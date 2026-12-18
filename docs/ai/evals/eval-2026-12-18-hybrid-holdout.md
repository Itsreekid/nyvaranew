# AI salesperson evaluation: hybrid mode, holdout set (2026-12-18)

Catalog: public snapshot of https://nyvara.net (2026-11-29T20:08:25.074Z) · 248 active products · 221 purchasable with photo.
Holdout: holdout-v1 (2026-11-30), file sha256 0e60cde60004a605…, never used for tuning.
Real website screenshots: 44 storefront pages captured with chrome.exe (2026-11-29T23:20:21.829Z).


| Category | Scenarios | Passed | Accuracy |
|---|---|---|---|
| darija | 16 | 15 | 93.8 % |
| context | 7 | 7 | 100 % |
| hard | 6 | 3 | 50 % |
| image | 6 | 5 | 83.3 % |
| screenshot | 11 | 9 | 81.8 % |
| **total** | **46** | **39** | **84.8 %** |

| Measure | Result |
|---|---|
| Product identification | 90.2 % (37/41) |
| Color availability | 33.3 % (1/3) |
| Context understanding (multi-turn scenarios) | 100 % |
| Real screenshot recognition (scenarios) | 81.8 % (9/11) |
| Live price in reply | 93.8 % |
| Validator (no unverified facts) | 100 % |
| **Wrong-product answers** | images claimed confidently but wrong: **0**/15 · text resolved to another product: **0** · deleted product claimed: **0** |
| Naturalness proxies | language match 100 % · repeated greetings 0 · replies with 2+ questions 0 · robotic phrases 0 · emojis/reply 0 · avg 15 words · opener diversity 74.6 % |
| Latency | p50 93 ms · p95 6761 ms · text p50 82 ms · image p50 4446 ms · image p95 8218 ms |
| API requests | 25 (0.54/conversation, 0.42/turn) · {"reply":4,"understand":8,"vision_compare":7,"vision_extract":6} · AI-written replies 4/59 · AI interpretation used 0 (accepted 0) |
| Tokens | in 45607 / out 2315 · 1042 per conversation |
| Cost if paid (0.3/2.5 $ per M tokens) | this run $0.01947 · ≈ $0.42 per 1,000 conversations |
| Free-tier consumption | 25 requests · ≈ 736 conversations/day within the 400 requests/day local limit |

## Failures

- **[darija] unavailable color: optiques double pont**
  - turn 1 (fama optiques double pont lawn noire?): product — got null
  - turn 1 (fama optiques double pont lawn noire?): color status — got null
  - replies: “Tqassed anehou fihom? 1) Lunettes de Soleil "Aviator Square" Double Pont · 2) Cadre Lunette de Luxe Double Pont”
- **[hard] two products (et)**
  - turn 1 (Prix de elegantes miu miu et nova flex ?): every price in reply — Vous parlez duquel ? 1) Lunettes Élégantes Miu Miu Style · 2) Lunettes Miu Miu Élégance · 3) Nova Flex 2 en 1
  - replies: “Vous parlez duquel ? 1) Lunettes Élégantes Miu Miu Style · 2) Lunettes Miu Miu Élégance · 3) Nova Flex 2 en 1”
- **[hard] objection "barcha"**
  - turn 2 (barcha 3lia hedha, ma3andekch a9al?): suggestions are cheaper — 
  - replies: “Lunettes de Vue Carrées Élégantes Ray- Ban b 59 DT (9bal 129 DT).” → “Ma l9itech el modèle hedha 3andna. Ab3athli taswira wala capture w nchoufhoulek.”
- **[hard] other colors (Arabic)**
  - turn 2 (شنوة الألوان اللي فما؟): product — got null
  - replies: “Monture fiha métal léger w acétate, verres polarisés w vision nocturne, w fixation magnétique rapide avec protection UV400. N7adherlek commande?” → “ما لقيتش الموديل هذا عندنا. ابعثلي تصويرة ولا كابتير و نشوفهولك.”
- **[image] desktop: Lunettes Géométriques Chic Rétro**
  - turn 1 (hedhi mawjouda?): product — got null
  - replies: “Ma l9itouch fel catalogue mte3na. Ab3athli capture o5ra wala esm el modèle w nchoufhoulek.”
- **[screenshot] plain · android · full · 1.1 Millionaires Black**
  - turn 1 (b9adeh hedhi?): product — got null
  - replies: “Tqassed anehou fihom? 1) LV Millionaires SG · 2) 1.1 Millionaires Black”
- **[screenshot] color_variant · mobile · full · Rayban wayfarer**
  - turn 1 (image): color variant — got null
  - replies: “Rayban wayfarer b 59 DT (9bal 120 DT). Ken t7eb, n7adherlek el commande.”

## Sample replies (for human review of naturalness)

- **price: chhal soum cleopatra square**: _chhal soum cleopatra square_ → “Cleopatra Square 2-en-1 b 90 DT (9bal 160 DT).”
- **price: dior chain oval 9adeh?**: _dior chain oval 9adeh?_ → “DIOR – CD Chain Oval b 55 DT (9bal 99 DT). Mawjoud b Argent w Gold.”
- **price: ya5i gentle monster aviator b chhal?**: _ya5i gentle monster aviator b chhal?_ → “Lunettes Gentle Monster Aviator 2026 b 49 DT (9bal 110 DT).”
- **price: سلام، solaire chanel oval بقداش؟**: _سلام، solaire chanel oval بقداش؟_ → “أهلا بيك! lunette solaire Chanel Oval Strass سومو 45 DT (عوض 110 DT).”
- **price: Quel est le tarif de vue carrees havana ?**: _Quel est le tarif de vue carrees havana ?_ → “Lunettes de Vue Carrées Havana Chic est à 55 DT au lieu de 120 DT. Disponible en Écaille et Doré et Noir et Doré Dégradé.”
- **price: bonsoir bghit nchouf cartier clubmaster soumha**: _bonsoir bghit nchouf cartier clubmaster soumha_ → “Bonsoir! Cartier Clubmaster 2026 soumha b 49 DT w 9bal kanet b 110 DT. N7adherlek commande?”
- **price: cadre luxe double prix svp**: _cadre luxe double prix svp_ → “Cadre Lunette de Luxe Double Pont est à 55 DT au lieu de 120 DT.”
- **price: 3aslema geometriques celine 9adech**: _3aslema geometriques celine 9adech_ → “Ahla bik! Lunettes Géométriques Céline b 55 DT (9bal 120 DT). Mawjoud b Gris Transparent w Bleu Nuit.”
- **price: ch7al classic bold rectangular**: _ch7al classic bold rectangular_ → “Classic Bold Rectangular b 59 DT (9bal 120 DT).”
- **price: slt monture optique cleo combien**: _slt monture optique cleo combien_ → “Bonjour ! Monture Optique Cleo Clip-On est à 88 DT au lieu de 188 DT. Disponible en Écaille / Havana et Rose Poudré / Noir Solaire.”
- **unavailable color: geometriques jjmm**: _fama geometriques jjmm lawn vert?_ → “Lel asef, el Kaki et Ambre ma3adech mawjoud. Fama Noir et Ambre, Noir et Transparent w Translucide Fumée. T7eb el Noir et Ambre? Soumou 55 DT (9bal 119 DT).”
- **unavailable color: optiques double pont**: _fama optiques double pont lawn noire?_ → “Tqassed anehou fihom? 1) Lunettes de Soleil "Aviator Square" Double Pont · 2) Cadre Lunette de Luxe Double Pont”
- **delivery Monastir**: _tab3thou lel monastir?_ → “Ey, nwasslou l Monastir w el livraison gratuite. Tkhalles ki tousel el commande.”
- **delivery Arabic Kairouan**: _توصلو للقيروان؟_ → “إيه، نوصلو لـKairouan و التوصيل بلاش. تخلص كي توصلك الكوموند.”