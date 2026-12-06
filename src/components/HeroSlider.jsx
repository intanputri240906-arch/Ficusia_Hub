import { useEffect, useState } from 'react'
import { L, workSrc } from '../ui'
import './hero-slider.css'

const EVERY = 6000 // ms per karya

/** Latar hero beranda: karya-karya unggulan berganti otomatis. Satu karya = tampil statis seperti semula. */
export default function HeroSlider({ works, creators }) {
  const [i, setI] = useState(0)
  const n = works.length
  const cur = works[Math.min(i, n - 1)]

  useEffect(() => {
    if (n < 2) return
    const t = setTimeout(() => setI((x) => (x + 1) % n), EVERY)
    return () => clearTimeout(t)
  }, [i, n])

  useEffect(() => { // muat karya berikutnya lebih dulu supaya pergantiannya mulus
    if (n < 2) return
    const img = new Image(); img.src = workSrc(works[(i + 1) % n])
  }, [i, n, works])

  if (!n) return null
  const by = creators.find((c) => c.id === cur.creator)?.name
  return <>
    {works.map((w, k) => <img key={w.id} className={`hs-img k${k % 4}` + (k === i ? ' on' : '')} src={workSrc(w)} alt="" aria-hidden={k !== i} loading={k === 0 ? 'eager' : 'lazy'} decoding="async" />)}
    {n > 1 && <div className="hs-dots" role="group" aria-label="Featured works" style={{ '--hs-ms': EVERY + 'ms' }}>
      {works.map((w, k) => <button key={w.id} className={'hs-dot' + (k === i ? ' on' : k < i ? ' done' : '')} aria-label={`Show ${w.title}`} aria-current={k === i} onClick={() => setI(k)}><i /></button>)}
    </div>}
    <L to={`/works/${cur.id}`} className="credit hs-credit">Featured: {cur.title}{by ? ` by ${by}` : ''}</L>
  </>
}
