import styles from './WinterFlakes.module.css';

/**
 * Decorative crystal snowflakes for light sections (winter theme only, CSS-gated).
 * Original vector: six arms with two pairs of branches, ice-blue body and a white highlight.
 * Placed in the section corners, behind the content, ignored by screen readers and clicks.
 */
const ARM = 'M0 -4V-46M0 -17L-11 -27M0 -17L11 -27M0 -30L-8 -38M0 -30L8 -38';

function Flake({ className }: { className: string }) {
  return (
    <svg className={className} viewBox="-56 -56 112 112" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="nv-ice" x1="0" y1="-1" x2="0" y2="1">
          <stop offset="0" stopColor="#E4F0FC" />
          <stop offset="1" stopColor="#8DB4DF" />
        </linearGradient>
      </defs>
      {[0, 60, 120, 180, 240, 300].map(a => (
        <g key={a} transform={`rotate(${a})`}>
          <path d={ARM} stroke="url(#nv-ice)" strokeWidth="6" strokeLinecap="round" fill="none" />
          <path d={ARM} stroke="#fff" strokeOpacity=".85" strokeWidth="1.6" strokeLinecap="round" fill="none" />
          <path d="M0 -44L4 -50L0 -56L-4 -50Z" fill="url(#nv-ice)" />
        </g>
      ))}
      <polygon points="0,-9 7.8,-4.5 7.8,4.5 0,9 -7.8,4.5 -7.8,-4.5" fill="url(#nv-ice)" stroke="#fff" strokeOpacity=".9" strokeWidth="1.4" />
    </svg>
  );
}

export default function WinterFlakes({ variant = 'corners' }: { variant?: 'corners' | 'right' }) {
  return (
    <div className={`${styles.flakes} ${variant === 'right' ? styles.right : styles.corners}`} aria-hidden="true">
      <Flake className={styles.big} />
      <Flake className={styles.small} />
    </div>
  );
}
