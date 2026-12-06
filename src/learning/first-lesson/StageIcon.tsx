import type { Stage } from './contract'

// Each glyph follows a 16-pixel grid so that it reads on the small stage selector.
const shapes: Record<Stage, string> = {
  predict: 'M1 6h2V4h3V3h4v1h3v2h2v4h-2v2h-3v1H6v-1H3v-2H1z M3 7v2h2v1h6V9h2V7h-2V6H5v1z M7 6h3v4H7z',
  compare: 'M1 2h11v7H7l-3 3V9H1z M3 4v3h7V4z M13 6h2v7h-2v2l-3-2H8v-2h5z',
  review: 'M3 1h8v2h2v5h-2V4H5v8h3v2H3z M7 5h3v2H7z M8 10h2v2h2v-2h2V8h2v4h-2v2h-2v2h-2v-2H8z',
  build: 'M2 2h3v2h2V2h3v2h2v5H0V4h2z M5 10h11v5H4v-5z',
  break: 'M2 4h10v1h3v5h-3v2h-2v1H4v-1H2z M12 7v1h1V7z M1 14h13v2H1z',
  peer: 'M2 2h4v4H2z M9 4h4v4H9z M1 8h6v2h1v4H0v-4h1z M10 10h4v1h2v4H9v-5z',
  revise: 'M11 1h2v1h2v2h-1v1h-2V4h-2V2h1z M8 4h2v2h2v2h-2v2H8v2H6v2H2v-4h2V8h2V6h2z M1 15h13v1H1z',
  blind: 'M2 2h8v2H4v8H2z M5 5h9v10H5z M8 7v2h2v1H9v1h2V9h1V7z M9 12v1h2v-1z',
  export: 'M7 1h2v2h2v2h2v2h-3V6H9v5H7V6H6v1H3V5h2V3h2z M2 10h2v3h8v-3h2v5H2z',
}

export function StageIcon({ stage }: { stage: Stage }) {
  return <svg className="lf-stage-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false"
    shapeRendering="crispEdges"><path fill="currentColor" fillRule="evenodd" d={shapes[stage]} /></svg>
}
