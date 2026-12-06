import './ai-detect.css'

/** Teks label untuk karya yang terdeteksi / dideklarasikan sebagai AI. null = tidak perlu label. */
export const aiLabel = (ai) => (!ai ? null : ai.declared ? 'AI-Assisted' : ai.status === 'ai' ? 'AI Detected' : null)

export default function AiBadge({ ai, inline }) {
  const t = aiLabel(ai)
  return t ? <span className={'ai-tag' + (inline ? ' inline' : '')} title="This work was made with AI">{t}</span> : null
}
