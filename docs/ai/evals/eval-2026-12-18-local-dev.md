# AI salesperson evaluation: local mode, dev set (2026-12-18)

Catalog: public snapshot of https://nyvara.net (2026-11-29T20:08:25.074Z) · 248 active products · 221 purchasable with photo.
Dev set: used to tune the assistant.
Real website screenshots: 44 storefront pages captured with chrome.exe (2026-11-29T23:20:21.829Z).


| Category | Scenarios | Passed | Accuracy |
|---|---|---|---|
| darija | 30 | 30 | 100 % |
| context | 20 | 20 | 100 % |
| image | 30 | 26 | 86.7 % |
| special | 3 | 3 | 100 % |
| hard | 15 | 14 | 93.3 % |
| screenshot | 33 | 21 | 63.6 % |
| **total** | **131** | **114** | **87 %** |

| Measure | Result |
|---|---|
| Product identification | 84.8 % (95/112) |
| Color availability | 100 % (16/16) |
| Context understanding (multi-turn scenarios) | 100 % |
| Real screenshot recognition (scenarios) | 63.6 % (21/33) |
| Live price in reply | 90 % |
| Validator (no unverified facts) | 100 % |
| **Wrong-product answers** | images claimed confidently but wrong: **0**/55 · text resolved to another product: **0** · deleted product claimed: **0** |
| Naturalness proxies | language match 100 % · repeated greetings 1 · replies with 2+ questions 0 · robotic phrases 0 · emojis/reply 0 · avg 14 words · opener diversity 49.7 % |
| Latency | p50 91 ms · p95 565 ms · text p50 80 ms · image p50 423 ms · image p95 613 ms |
| API requests | 0 (0/conversation, 0/turn) · {"reply":1} · AI-written replies 0/169 · AI interpretation used 0 (accepted 0) |
| Tokens | in 0 / out 0 · 0 per conversation |
| Cost if paid (0.3/2.5 $ per M tokens) | this run $0 · ≈ $0 per 1,000 conversations |
| Free-tier consumption | 0 requests · ≈ ∞ conversations/day within the 400 requests/day local limit |

## Failures

- **[image] desktop: Lunettes Solaires fendi OVAL**
  - turn 1 (b9adeh hedhi?): product — got null
  - turn 1 (b9adeh hedhi?): current price in reply — 55 not in "Ma l9itouch fel catalogue mte3na. Ab3athli capture o5ra wala esm el modèle w nch"
  - replies: “Ma l9itouch fel catalogue mte3na. Ab3athli capture o5ra wala esm el modèle w nchoufhoulek.”
- **[image] desktop: Montre Curren Cadran Vert**
  - turn 1 (b9adeh hedhi?): product — got null
  - turn 1 (b9adeh hedhi?): current price in reply — 150 not in "Ma l9itouch fel catalogue mte3na. Ab3athli capture o5ra wala esm el modèle w nch"
  - replies: “Ma l9itouch fel catalogue mte3na. Ab3athli capture o5ra wala esm el modèle w nchoufhoulek.”
- **[image] mobile: Monture Écaille Dégradée Sepori**
  - turn 1 (b9adeh hedhi?): product — got null
  - turn 1 (b9adeh hedhi?): current price in reply — 59 not in "Tqassed anehou fihom? 1) Monture carre Optique 2-en-1 Cleopatra · 2) Monture Cli"
  - replies: “Tqassed anehou fihom? 1) Monture carre Optique 2-en-1 Cleopatra · 2) Monture Clip-On Bicolore · 3) Lunettes 3-en-1 Clip-on Nova”
- **[image] instagram: Lunettes de Soleil  chanel Écaille Rétro**
  - turn 1 (image): product — got null
  - replies: “Ma l9itouch fel catalogue mte3na. Ab3athli capture o5ra wala esm el modèle w nchoufhoulek.”
- **[hard] typo + Arabic-script price word**
  - turn 1 (قداه miu miu eegance): product — got null
  - replies: “تقصد أنهو فيهم؟ 1) Lunettes Élégantes Miu Miu Style · 2) Lunettes Miu Miu Élégance · 3) MIU MIU — Glimpse”
- **[screenshot] plain · desktopHd · lowres · Lunettes de soleil Boss Noir Mat**
  - turn 1 (image): product — got null
  - replies: “Ma l9itouch fel catalogue mte3na. Ab3athli capture o5ra wala esm el modèle w nchoufhoulek.”
- **[screenshot] plain · mobile · photoCrop · DITA FLIGHT**
  - turn 1 (b9adeh hedhi?): product — got 5f078e3b-e0e8-4992-89ac-37915f4ba08f
  - replies: “Tqassed Lunettes Élégance Léopard? Ama kemel tawa lel asef.”
- **[screenshot] plain · desktop · full · prada Hexa-Curve**
  - turn 1 (b9adeh hedhi?): product — got null
  - replies: “Ma l9itouch fel catalogue mte3na. Ab3athli capture o5ra wala esm el modèle w nchoufhoulek.”
- **[screenshot] plain · desktopHd · lowres · Lunettes "The Chameleon" 3-in-1 Magnetic**
  - turn 1 (b9adeh hedhi?): product — got null
  - replies: “Ma l9itouch fel catalogue mte3na. Ab3athli capture o5ra wala esm el modèle w nchoufhoulek.”
- **[screenshot] plain · desktopHd · lowres · Monture Écaille Tiffany**
  - turn 1 (image): product — got null
  - replies: “Ma l9itouch fel catalogue mte3na. Ab3athli capture o5ra wala esm el modèle w nchoufhoulek.”
- **[screenshot] plain · mobile · photoCrop · Monture Optique Rectangulaire de vue chic**
  - turn 1 (image): product — got null
  - replies: “Ma l9itouch fel catalogue mte3na. Ab3athli capture o5ra wala esm el modèle w nchoufhoulek.”
- **[screenshot] unavailable_color · mobile · photoCrop · Lunettes Solaires cartier rectangulaire **
  - turn 1 (mawjouda b el couleur hedhi?): product (or asks to confirm it) — got 5a376187-80d3-4066-996d-42109c46ad3c
  - replies: “Tqassed Lunettes Photochromiques Rétro? Soumou tawa 55 DT (9bal 110 DT).”
- **[screenshot] color_variant · mobile · photoCrop · Monture Iconique XSL**
  - turn 1 (image): product — got null
  - replies: “Ma l9itouch fel catalogue mte3na. Ab3athli capture o5ra wala esm el modèle w nchoufhoulek.”
- **[screenshot] lookalike · desktop · photoCrop · Lunettes de Soleil Urbaines Chic**
  - turn 1 (b9adeh hedhi?): product — got null
  - replies: “Tqassed anehou fihom? 1) Monture Cat-Eye Ambre Prada · 2) Monture Optique Dégradée Cleopatra”
- **[screenshot] lookalike · desktop · lowres · Céline Vintage Élégance**
  - turn 1 (image): product — got null
  - replies: “Tqassed anehou fihom? 1) Lunettes de soleil moscot rectangulaire · 2) Céline Vintage Élégance · 3) Monture Écaille Dorée Céline”
- **[screenshot] lookalike · mobile · full · Monture Optique Carrée Versace**
  - turn 1 (b9adeh hedhi?): product — got null
  - replies: “Tqassed anehou fihom? 1) Monture Écaille Dégradée Sepori · 2) Lunettes Optiques Papillon Oversized Anti-Lumière Bleue en Acétate”
- **[screenshot] lookalike · desktop · photoCrop · Monture Optique Noire Minimaliste**
  - turn 1 (image): product — got null
  - replies: “Tqassed anehou fihom? 1) Monture Optique Noire Ray-Ban · 2) Lunettes Élégance Léopard · 3) Lunettes de Vue Carrées Havana Chic”

## Sample replies (for human review of naturalness)

- **price: b9adeh clip nova?**: _b9adeh clip nova?_ → “Lunettes 3-en-1 Clip-on Nova b 85 DT (9bal 160 DT).”
- **price: signature oval series soum?**: _signature oval series soum?_ → “Signature oval series b 59 DT (9bal 120 DT).”
- **price: slm, vue geo cleopatra chhal?**: _slm, vue geo cleopatra chhal?_ → “Ahla bik! Lunettes de Vue Geo Cleopatra b 49 DT (9bal 99 DT). Mawjoud b Or et Noir w Noir et Perle.”
- **price: بقداش monture ovale clip؟**: _بقداش monture ovale clip؟_ → “Monture ovale Clip-on Cleopatra سومو 85 DT (عوض 160 DT). موجود بـ Gris Translucide, Écaille de Tortue, Noir Mat و Noir Brillant.”
- **price: Combien coûte vue urban pantos ?**: _Combien coûte vue urban pantos ?_ → “Lunettes de vue Urban Pantos Eyewear est à 49 DT au lieu de 99 DT.”
- **price: aviator square double b9adech svp**: _aviator square double b9adech svp_ → “Lunettes de Soleil "Aviator Square" Double Pont b 59 DT (9bal 120 DT).”
- **price: aslema el montre chrono acier soumha?**: _aslema el montre chrono acier soumha?_ → “Ahla bik! Montre Chrono Acier sport élégance b 85 DT (9bal 180 DT). Mawjoud b Acier et Bleu Profond, Argenté Acier, Vert Émeraude et Acier w Argent et Bleu.”
- **price: prix urban edge**: _prix urban edge_ → “BV Urban Edge est à 55 DT au lieu de 120 DT.”
- **price: qadech tom ford navigator**: _qadech tom ford navigator_ → “Lunettes de Soleil Tom Ford - Style Navigator Carré b 59 DT (9bal 120 DT).”
- **price: Bonjour, le prix de cadre luxe double svp**: _Bonjour, le prix de cadre luxe double svp_ → “Bonjour ! Cadre Lunette de Luxe Double Pont est à 55 DT au lieu de 120 DT.”
- **available color: dita aviateur carre Noir Mat et Dégradé**: _dita aviateur carre fama menha noire?_ → “Ey, Lunettes de soleil dita aviateur carré mawjoud b Noir Mat et Dégradé. Soumou 49 DT (9bal 99 DT).”
- **available color: montre bicolore acier Argenté et Doré**: _montre bicolore acier fama menha doré?_ → “Ey, Montre Bicolore Acier et Or mawjoud b Argenté et Doré. Soumou 150 DT (9bal 220 DT).”
- **available color: monture ecaille geometrique Écaille Habana**: _monture ecaille geometrique fama menha écaille?_ → “Ey, Monture Écaille Géométrique mawjoud b Écaille Habana. Soumou 55 DT (9bal 110 DT).”
- **unavailable color: geometriques jjmm Kaki et Ambre**: _geometriques jjmm mawjouda b vert?_ → “Lel asef, el Kaki et Ambre ma3adech mawjoud. Fama Noir et Ambre, Noir et Transparent w Translucide Fumée. T7eb el Noir et Ambre? Soumou 55 DT (9bal 119 DT).”