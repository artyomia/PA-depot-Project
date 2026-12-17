/**
 * Phuoc An Depot brand mark "PAD", traced from the supplied logo artwork (the letters only,
 * without the "PHUOC AN DEPOT" words under them).
 * Three shapes (P and A blue, D orange) in normalised coordinates: x 0..1, y 0..ASPECT.
 */
export const LOGO_ASPECT = 0.27;
export const LOGO_ORANGE = '#f5581b';
export const LOGO_BLUE = '#2b3990';

export const LOGO_SHAPES = [
  { c: 'b', p: [[0,.0003],[.2682,0],[.2833,.0021],[.2908,.0041],[.2988,.0071],[.3088,.0121],[.3157,.0166],[.3232,.0226],[.3302,.0295],[.3359,.0362],[.3409,.0437],[.345,.0512],[.3484,.0592],[.3519,.0712],[.3534,.0808],[.3539,.1047],[.3535,.1143],[.3524,.1217],[.3499,.1318],[.3474,.1388],[.343,.1482],[.3373,.1573],[.3309,.1653],[.3232,.1729],[.3142,.1799],[.3033,.1863],[.2938,.1903],[.2833,.1934],[.2737,.195],[.2637,.1955],[.0932,.1956],[.0927,.27],[.0003,.2701],[.0003,.121],[.2497,.1209],[.2532,.1199],[.2557,.1184],[.2579,.1163],[.2599,.1128],[.2608,.1082],[.2608,.0877],[.2599,.0828],[.2579,.0793],[.2532,.0756],[.2487,.0745],[.0003,.0745]] },
  { c: 'b', p: [[.441,.0003],[.4778,0],[.4788,.0004],[.6364,.2692],[.6362,.27],[.4158,.27],[.416,.2687],[.4452,.2185],[.5321,.2182],[.4597,.0934],[.3575,.2697],[.2831,.2697]] },
  { c: 'o', p: [[.6461,.0003],[.9147,.0001],[.9273,.0016],[.9367,.0041],[.9483,.0086],[.9597,.0152],[.9683,.0216],[.9758,.0289],[.9824,.0367],[.9874,.0442],[.9929,.0553],[.9959,.0633],[.9979,.0707],[.9994,.0803],[1,.0907],[1,.1792],[.9994,.1898],[.9974,.2013],[.9945,.2107],[.9909,.2193],[.9845,.2303],[.9784,.2382],[.9706,.2462],[.9633,.2524],[.9557,.2574],[.9483,.2614],[.9397,.2649],[.9317,.2674],[.9207,.2694],[.9093,.2701],[.6462,.27],[.6462,.1211],[.7391,.1212],[.7392,.1948],[.7398,.1955],[.8958,.1954],[.9002,.1939],[.9035,.1913],[.9058,.1878],[.9069,.1837],[.9069,.0877],[.9064,.0838],[.904,.0793],[.9002,.0761],[.8952,.0745],[.6462,.0744]] },
];

/** Draw the mark on a 2D canvas context, top-left at (x, y), width w. */
export function drawLogoMark(ctx, x, y, w, { mono = null, alpha = 1 } = {}) {
  ctx.save();
  ctx.globalAlpha = alpha;
  for (const s of LOGO_SHAPES) {
    ctx.fillStyle = mono || (s.c === 'o' ? LOGO_ORANGE : LOGO_BLUE);
    ctx.beginPath();
    s.p.forEach(([px, py], i) => (i ? ctx.lineTo(x + px * w, y + py * w) : ctx.moveTo(x + px * w, y + py * w)));
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/** Inline SVG markup of the mark (for the UI, loader and favicon). */
export function logoSVG(cls = '', viewBox = null) {
  const pts = (p) => p.map(([px, py]) => `${+(px * 100).toFixed(2)},${+(py * 100).toFixed(2)}`).join(' ');
  const shapes = LOGO_SHAPES.map((s) => `<polygon points="${pts(s.p)}" fill="${s.c === 'o' ? LOGO_ORANGE : LOGO_BLUE}"/>`).join('');
  const vb = viewBox || `0 0 100 ${+(LOGO_ASPECT * 100).toFixed(2)}`;
  return `<svg class="${cls}" viewBox="${vb}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${shapes}</svg>`;
}
