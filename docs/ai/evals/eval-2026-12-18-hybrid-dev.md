# AI salesperson evaluation: hybrid mode, dev set (2026-12-18)

Catalog: public snapshot of https://nyvara.net (2026-11-29T20:08:25.074Z) · 248 active products · 221 purchasable with photo.
Dev set: used to tune the assistant.
Real website screenshots: 44 storefront pages captured with chrome.exe (2026-11-29T23:20:21.829Z).


| Category | Scenarios | Passed | Accuracy |
|---|---|---|---|
| darija | 30 | 30 | 100 % |
| context | 20 | 20 | 100 % |
| image | 30 | 28 | 93.3 % |
| special | 3 | 3 | 100 % |
| hard | 15 | 14 | 93.3 % |
| screenshot | 33 | 27 | 81.8 % |
| **total** | **131** | **122** | **93.1 %** |

| Measure | Result |
|---|---|
| Product identification | 92.9 % (104/112) |
| Color availability | 94.1 % (16/17) |
| Context understanding (multi-turn scenarios) | 100 % |
| Real screenshot recognition (scenarios) | 81.8 % (27/33) |
| Live price in reply | 93.3 % |
| Validator (no unverified facts) | 100 % |
| **Wrong-product answers** | images claimed confidently but wrong: **1**/55 · text resolved to another product: **0** · deleted product claimed: **0** |
| Naturalness proxies | language match 100 % · repeated greetings 0 · replies with 2+ questions 0 · robotic phrases 0 · emojis/reply 0 · avg 15 words · opener diversity 52.7 % |
| Latency | p50 92 ms · p95 4536 ms · text p50 78 ms · image p50 1674 ms · image p95 6079 ms |
| API requests | 58 (0.44/conversation, 0.34/turn) · {"understand":12,"reply":9,"vision_extract":27,"vision_compare":12} · AI-written replies 6/169 · AI interpretation used 0 (accepted 0) |
| Tokens | in 95973 / out 8292 · 796 per conversation |
| Cost if paid (0.3/2.5 $ per M tokens) | this run $0.049522 · ≈ $0.38 per 1,000 conversations |
| Free-tier consumption | 58 requests · ≈ 903 conversations/day within the 400 requests/day local limit |

## Failures

- **[image] mobile: Monture Géométrique Métal Argenté**
  - turn 1 (b9adeh hedhi?): product — got null
  - turn 1 (b9adeh hedhi?): current price in reply — 55 not in "Tqassed anehou fihom? 1) Monture Géométrique Métal Argenté · 2) D&G - Lunettes d"
  - replies: “Tqassed anehou fihom? 1) Monture Géométrique Métal Argenté · 2) D&G - Lunettes de Soleil Geometric · 3) Monture Écaille Géométrique”
- **[image] mobile: Monture Écaille Dégradée Sepori**
  - turn 1 (b9adeh hedhi?): product — got null
  - turn 1 (b9adeh hedhi?): current price in reply — 59 not in "Tqassed anehou fihom? 1) Lunettes de soleil sans monture dégradées · 2) Monture "
  - replies: “Tqassed anehou fihom? 1) Lunettes de soleil sans monture dégradées · 2) Monture Écaille Dégradée Sepori · 3) Monture audacieuse dégradée”
- **[hard] typo + Arabic-script price word**
  - turn 1 (قداه miu miu eegance): product — got null
  - replies: “تقصد أنهو فيهم؟ 1) Lunettes Élégantes Miu Miu Style · 2) Lunettes Miu Miu Élégance · 3) MIU MIU — Glimpse”
- **[screenshot] plain · desktop · full · prada Hexa-Curve**
  - turn 1 (b9adeh hedhi?): product — got null
  - replies: “Tqassed anehou fihom? 1) Prada style 2026 · 2) prada Hexa-Curve”
- **[screenshot] plain · desktopHd · lowres · Monture Écaille Tiffany**
  - turn 1 (image): product — got null
  - replies: “Tqassed anehou fihom? 1) Monture Écaille Tiffany · 2) Monture Écaille Tiffany · 3) Monture Écaille Géométrique”
- **[screenshot] plain · mobile · photoCrop · Monture Optique Rectangulaire de vue chic**
  - turn 1 (image): product — got null
  - replies: “Ma l9itouch fel catalogue mte3na. Ab3athli capture o5ra wala esm el modèle w nchoufhoulek.”
- **[screenshot] color_variant · mobile · photoCrop · Monture Iconique XSL**
  - turn 1 (image): color variant — got null
  - replies: “Monture Iconique XSL b 59 DT (9bal 120 DT). Mawjoud b Noir Brillant w Écaille et Or. Ken t7eb, n7adherlek el commande.”
- **[screenshot] lookalike · desktop · photoCrop · Lunettes de Soleil Urbaines Chic**
  - turn 1 (b9adeh hedhi?): product — got null
  - replies: “Ma l9itouch fel catalogue mte3na. Ab3athli capture o5ra wala esm el modèle w nchoufhoulek.”
- **[screenshot] lookalike · desktop · photoCrop · Monture Optique Noire Minimaliste**
  - turn 1 (image): product — got 24d61cb6-1dc1-49c3-9749-0c5b0268d65c
  - replies: “Monture Optique Noire Ray-Ban b 59 DT (9bal 120 DT). Ken t7eb, n7adherlek el commande.”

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