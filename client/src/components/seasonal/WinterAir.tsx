import styles from './WinterAir.module.css';

/**
 * Winter snow: soft white flakes drifting over a blue surface (hero card, Boutique banner).
 * Rendered only when <html data-season="winter"> (CSS gate), behind the content, never over
 * photos, text or buttons. Desktop shows 26 flakes, phones 10; no motion for reduced-motion,
 * touch or slow screens.
 */
// [left %, top %, diameter px, duration s]
const FLAKES = [
  [4, 22, 3, 26], [93, 30, 3, 24], [12, 70, 2, 21], [86, 64, 4, 31], [20, 38, 3, 28], [80, 18, 2, 22],
  [7, 52, 4, 33], [96, 78, 3, 27], [16, 14, 2, 25], [89, 46, 3, 29],
  [25, 82, 3, 23], [75, 84, 2, 30], [2, 86, 2, 20], [98, 12, 3, 26], [30, 24, 2, 32], [70, 34, 3, 24],
  [10, 40, 3, 28], [84, 90, 2, 22], [36, 58, 2, 27], [62, 12, 3, 25], [46, 88, 2, 29], [55, 46, 2, 31],
  [42, 8, 3, 23], [66, 66, 2, 28], [50, 28, 2, 26], [58, 76, 3, 24],
];

export default function WinterAir() {
  return (
    <div className={styles.air} aria-hidden="true">
      {FLAKES.map(([left, top, size, duration], i) => (
        <i key={i} style={{ left: left + '%', top: top + '%', width: size, animationDuration: duration + 's', animationDelay: -((left + top) % 19) + 's' }} />
      ))}
    </div>
  );
}
