import { initialCreators, initialWorks, initialJobs, experience, education, honors, initialBadgeRequests, initialReports } from './seed-data.js'

const HOUR = 3600e3
const agoToIso = (s = '') => {
  const m = /(\d+)\s*(hour|day)/.exec(s)
  const ms = m ? Number(m[1]) * (m[2] === 'day' ? 24 * HOUR : HOUR) : HOUR
  return new Date(Date.now() - ms).toISOString()
}

/** First-run database. demo=false keeps only the portfolio owner (Riki) and his works. */
export function makeSeed({ demo, adminEmail, adminHash }) {
  const now = new Date().toISOString()
  const creators = initialCreators.filter((c) => demo || c.id === 'riki')
  const users = [
    { id: 'admin', role: 'admin', name: 'Admin', email: adminEmail, hash: adminHash, tv: 0, active: true, createdAt: now },
    ...creators.map((c) => ({ ...c, role: 'creator', hash: null, tv: 0, createdAt: now, ...(c.id === 'riki' ? { education, honors } : {}) })),
  ]
  const works = initialWorks.filter((w) => demo || w.creator === 'riki').map(({ likes, comments, ...w }) => ({
    ...w, baseLikes: demo ? likes : 0, likedBy: [], createdAt: now,
    comments: demo ? comments.map((c, i) => ({ id: `${w.id}c${i}`, userId: null, user: c.user, text: c.text, at: agoToIso(c.ago) })) : [],
  }))
  const reqs = demo ? [
    ...initialBadgeRequests,
    { id: 'h2', creator: 'riki', from: 'Sprout', to: 'Sapling', date: '2026-09-01', status: 'Approved', works: 3, exp: 1, showreel: true, reason: 'Alumni status verified.', note: 'Alumni status verified' },
    { id: 'h3', creator: 'riki', from: 'Sapling', to: 'Ficus', date: '2026-09-28', status: 'Approved', works: 6, exp: 6, showreel: true, reason: 'Commercial projects and showreel.', note: 'Commercial experience and showreel verified' },
  ] : []
  return {
    users, works,
    jobs: demo ? initialJobs : [],
    exp: { riki: experience.riki },
    reqs,
    reports: demo ? initialReports : [],
  }
}
