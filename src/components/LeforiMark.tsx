/**
 * The Lefori bracket icon (brand manual, Icon Sets), redrawn from the manual.
 * Replace the paths with the designer's SVG when it arrives.
 */
export function LeforiMark({ size = 26, front, back }: { size?: number; front: string; back: string }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 32 32">
    <path fill={front} d="M0 8.1h16v7.6H7.5v8.1H16v7.5H0z" />
    <path fill={back} d="M16 0h16v23.2H16v-7.5h8.5V7.5H16z" />
  </svg>;
}
