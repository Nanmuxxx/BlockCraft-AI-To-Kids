/** Both objects share the same body and sticker. The lid is the clue. */
export function CupSprite({ buttonLid, tagged }: { buttonLid: boolean; tagged?: boolean }) {
  const ink = '#344953'
  return (
    <svg className="lf-cup-sprite" viewBox="0 0 57 64" role="img"
      aria-label={buttonLid ? 'B 号蓝色猫贴纸水杯，盖子上有方形按钮' : 'A 号蓝色猫贴纸水杯，盖子上有环形细纹'}
      shapeRendering="crispEdges">
      <path fill={ink} d="M38 13h9v2h5v3h2v12h-2v5h-3v4H37v-5h8v-3h3V20h-4v-2h-6z"/>
      <path fill="#e7b36a" d="M40 15h7v2h4v3h1v9h-2v5h-3v3h-7v-2h6v-4h3V19h-4v-2h-5z"/>
      <path fill={ink} d="M8 13h33v3h3v40h-2v4h-3v2H10v-2H7v-4H5V18h3z"/>
      <path fill="#5397a5" d="M9 17h30v3h2v34h-2v4h-3v1H12v-2H9z"/>
      <path fill="#8bcbd0" d="M10 20h25v32h-2v4H12v-2h-2z"/>
      <path fill="#b8e2de" d="M12 21h4v28h-3v-3h-1zM17 21h14v2H17z"/>
      <path fill="#6bb2bb" d="M30 24h5v27h-2v4h-4v-3h2z"/>
      <path fill="#487986" d="M10 57h27v2H12z"/>
      <path fill={ink} d="M7 4h3V2h26v2h4v3h3v10h-2v3H8v-2H5V7h2z"/>
      <path fill="#608796" d="M8 7h31v2h2v6H8z"/>
      <path fill="#a1c4ca" d="M11 5h24v1h3v2H9V6h2z"/>
      <path fill="#426777" d="M8 15h32v2H8z"/>
      {buttonLid
        ? <><path fill={ink} d="M19 8h13v8h-2v2h-9v-2h-2z"/><path fill="#f8ae5f" d="M21 9h9v6h-9z"/><path fill="#ffe4ac" d="M22 10h6v2h-6z"/></>
        : <path fill="#3e606d" d="M10 9h2v5h-2zM15 9h2v5h-2zM20 9h2v5h-2zM25 9h2v5h-2zM30 9h2v5h-2zM35 9h2v5h-2z"/>}
      <path fill="#436d75" d="M13 29h4l4 4h5l4-4h4v14h-2v3h-4v2h-9v-2h-4v-3h-2z"/>
      <path fill="#fff2c8" d="M15 31h2v2h2v2h9v-2h2v-2h2v11h-2v3h-4v1h-6v-2h-4v-3h-1z"/>
      <path fill="#df9d65" d="M16 33h2v3h-2zM29 33h2v3h-2zM20 35h3v2h-3z"/>
      <path fill={ink} d="M18 38h2v3h-2zM27 38h2v3h-2zM22 41h3v2h-3z"/>
      <path fill="#efb29a" d="M16 41h3v1h-3zM29 41h2v1h-2z"/>
      {tagged && <g aria-hidden="true">
        <path fill="#5e4d3b" d="M30 47h15v13H30z"/><path fill="#fff0c3" d="M31 48h13v11H31z"/>
        <path fill="#504437" d={buttonLid ? 'M34 50h5v1h2v2h-1v1h1v2h-2v1h-5zm2 1v2h3v-2zm0 3v2h3v-2z' : 'M36 50h3v1h1v2h1v4h-2v-2h-3v2h-2v-4h1v-2h1zm0 3h3v-1h-3z'} fillRule="evenodd"/>
      </g>}
    </svg>
  )
}

export function CupCounter({tagged=false}: {tagged?:boolean} = {}) {
  return (
    <div className="lf-cups" aria-label="两件候选水杯">
      <span className="lf-counter-awning" aria-hidden="true" />
      <span className="lf-counter-bricks" aria-hidden="true"><i /><i /></span>
      {[false, true].map((buttonLid) => (
        <figure key={String(buttonLid)}>
          <CupSprite buttonLid={buttonLid} tagged={tagged} />
          {!tagged && <figcaption><b>{buttonLid ? 'B' : 'A'}</b> 号水杯</figcaption>}
        </figure>
      ))}
    </div>
  )
}
