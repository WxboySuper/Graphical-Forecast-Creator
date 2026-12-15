import { useId } from 'react';

/** Draws SHIFT as two misregistered vector plates split along the year’s fault line. */
export const ShiftWordmark = ({ className = '' }: { className?: string }) => {
  const id = useId().replace(/:/g, '');
  const glyphs = 'M119 29 H54 Q38 29 38 45 V59 Q38 70 54 76 L107 95 Q123 101 123 117 V133 Q123 151 105 151 H43 Q27 151 27 134 M169 29 V151 M259 29 V151 M169 89 H259 M299 29 H376 M337 29 V151 M299 151 H376 M416 151 V29 H508 M416 89 H486 M548 29 H657 M602 29 V151';

  return (
    <svg className={`yif-shift-wordmark ${className}`} viewBox="0 0 690 180" role="img" aria-label="SHIFT">
      <defs>
        <clipPath id={`${id}-upper`}><rect x="0" y="0" width="690" height="88" /></clipPath>
        <clipPath id={`${id}-lower`}><rect x="0" y="96" width="690" height="84" /></clipPath>
      </defs>
      <g clipPath={`url(#${id}-upper)`}><path d={glyphs} /></g>
      <g className="yif-shift-wordmark-lower" clipPath={`url(#${id}-lower)`} transform="translate(13 3)"><path d={glyphs} /></g>
      <path className="yif-shift-wordmark-cut" d="M20 92 H668" />
      <path className="yif-shift-wordmark-tick" d="M332 84 L344 92 L332 100" />
    </svg>
  );
};
