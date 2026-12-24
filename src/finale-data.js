import { contributors } from './game.js'
const seconds = ms => `${(ms / 1000).toFixed(1).replace('.', ',')} s`
const clock = ms => {
  const s = Math.round(ms / 1000)
  return s < 60 ? `${s} Sek.` : `${Math.floor(s / 60)} Min. ${s % 60} Sek.`
}
const average = list => list.reduce((a, b) => a + b, 0) / list.length
const short = (text, max = 32) => text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text

// Small seeded PRNG, so every device and re-render shows the same facts for one game while games differ.
function seeded(text) {
  let h = 2166136261
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return () => {
    h = (h + 0x6d2b79f5) | 0
    let t = Math.imul(h ^ (h >>> 15), 1 | h)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Every fact the game's data supports, grouped by theme and rated by how interesting it is (0–1).
export function candidates(game) {
  const players = game.players
  const everyone = contributors(game)
  const name = id => everyone.find(p => p.id === id)?.name ?? '?'
  const of = id => { const n = name(id); return /[sßxz]$/i.test(n) ? `${n}’` : `${n}s` }
  const log = game.log ?? []
  const stories = game.stories ?? []
  const facts = []
  const add = (theme, interest, icon, title, text, people = [], about) => facts.push({ theme, interest, icon, title, text, people, about })

  // Who knows whom
  if (players.length >= 3) {
    const pairs = new Map()
    for (const e of log) for (const [id, choice] of Object.entries(e.answers)) {
      const key = `${id}\n${e.owner}`
      const pair = pairs.get(key) ?? { id, owner: e.owner, right: 0, total: 0 }
      pair.total++
      if (choice === e.correct) pair.right++
      pairs.set(key, pair)
    }
    const rated = [...pairs.values()].filter(p => p.total >= 2).map(p => ({ ...p, rate: p.right / p.total }))
    const weight = p => Math.min(1, p.total / 3)
    const best = rated.filter(p => p.rate >= 0.75).sort((a, b) => b.rate - a.rate || b.total - a.total)[0]
    if (best) add('pair', best.rate * weight(best), '💞', `Kennt ${name(best.owner)} am besten`,
      `${name(best.id)} – ${best.right} von ${best.total} richtig`, [best.id, best.owner])
    const worst = rated.filter(p => p.rate <= 1 / 3).sort((a, b) => a.rate - b.rate || b.total - a.total)[0]
    if (worst) add('pair', (1 - worst.rate) * weight(worst) * 0.9, '🙈', `Nachholbedarf bei ${name(worst.owner)}`,
      `${name(worst.id)} – ${worst.right} von ${worst.total} richtig`, [worst.id, worst.owner])

    const overall = players.map(p => {
      const given = log.filter(e => Object.hasOwn(e.answers, p.id))
      return { id: p.id, total: given.length, right: given.filter(e => e.answers[p.id] === e.correct).length }
    }).filter(p => p.total >= 4).sort((a, b) => b.right / b.total - a.right / a.total)
    if (overall.length > 1 && overall[0].right / overall[0].total > overall[1].right / overall[1].total)
      add('pair', overall[0].right / overall[0].total * 0.6, '🔮', 'Gedankenleser',
        `${name(overall[0].id)} – ${overall[0].right} von ${overall[0].total} richtig`, [overall[0].id])
  }

  // Speed
  const pace = players.map(p => {
    const times = log.filter(e => e.answers[p.id] === e.correct && Number.isFinite(e.times[p.id])).map(e => e.times[p.id])
    return { id: p.id, count: times.length, ms: times.length ? average(times) : 0 }
  }).filter(p => p.count >= 2).sort((a, b) => a.ms - b.ms)
  if (pace.length >= 2 && pace[0].count >= 3) {
    add('speed', 0.7, '⚡', 'Blitzmerker', `${name(pace[0].id)} – im Schnitt ${seconds(pace[0].ms)}`, [pace[0].id])
    const slow = pace.at(-1)
    if (slow.ms - pace[0].ms >= 1_000) add('speed', 0.45, '🐢', 'Lässt sich Zeit',
      `${name(slow.id)} – ${seconds(slow.ms)}, aber richtig`, [slow.id])
  }

  // Streaks: a wrong or missing answer breaks the run; the player's own photos don't count.
  const streaks = players.map(p => {
    let run = 0
    let longest = 0
    for (const e of log) {
      if (e.owner === p.id) continue
      run = e.answers[p.id] === e.correct ? run + 1 : 0
      longest = Math.max(longest, run)
    }
    return { id: p.id, longest }
  }).sort((a, b) => b.longest - a.longest)
  if (streaks[0]?.longest >= 3 && streaks[0].longest > (streaks[1]?.longest ?? 0)) add('streak', Math.min(1, streaks[0].longest / 5),
    '🔥', 'Lauf', `${name(streaks[0].id)} – ${streaks[0].longest} richtig in Folge`, [streaks[0].id])

  // Photos
  const rated = log.filter(e => Object.keys(e.answers).length).map(e => {
    const given = Object.values(e.answers)
    return { ...e, given: given.length, right: given.filter(c => c === e.correct).length }
  }).map(e => ({ ...e, rate: e.right / e.given }))
  const tricky = rated.filter(e => e.given >= 2 && e.rate < 1).sort((a, b) => a.rate - b.rate)[0]
  if (tricky) add('photo', 1 - tricky.rate, '🤯', 'Kniffligstes Foto', tricky.rate === 0
    ? `Niemand richtig – ${of(tricky.owner)} Foto`
    : `${Math.round(tricky.rate * 100)} % richtig – ${of(tricky.owner)} Foto`, [tricky.owner], tricky)
  const easy = rated.find(e => e.rate === 1 && e.given >= 2)
  if (easy) add('photo', 0.5, '🎯', 'Von allen erraten', `${of(easy.owner)} Foto`, [easy.owner], easy)
  const option = e => everyone.find(p => p.id === e.owner)?.photos.find(p => p.id === e.photo)?.questions[e.question ?? 0]?.options
  const astray = rated.map(e => {
    const counts = (option(e) ?? [0, 1, 2]).map((_, c) => c).filter(c => c !== e.correct).map(c => ({ c, n: Object.values(e.answers).filter(x => x === c).length }))
    const top = counts.sort((a, b) => b.n - a.n)[0]
    return { ...e, choice: top.c, n: top.n, share: top.n / e.given }
  }).filter(e => e.given >= 2 && e.share > 0.5 && option(e)?.[e.choice]).sort((a, b) => b.share - a.share)[0]
  if (astray) add('photo', 0.6 + astray.share * 0.4, '🙃', 'Alle auf dem Holzweg',
    `${astray.n} von ${astray.given} tippten „${short(option(astray)[astray.choice], 20)}“`, [astray.owner], astray)
  const byOwner = new Map()
  for (const e of rated) byOwner.set(e.owner, [...(byOwner.get(e.owner) ?? []), e.rate])
  const puzzler = [...byOwner].map(([id, rates]) => ({ id, rate: average(rates) })).sort((a, b) => a.rate - b.rate)[0]
  if (puzzler && byOwner.size > 1 && puzzler.rate < 0.75)
    add('photo', (1 - puzzler.rate) * 0.7, '🧩', 'Rätselmeister', `${of(puzzler.id)} Fotos waren am kniffligsten`, [puzzler.id])

  // Stories: talk time per photo owner, without paused time.
  const talk = new Map()
  for (const s of stories) talk.set(s.owner, [...(talk.get(s.owner) ?? []), s.ms])
  const talkers = [...talk].map(([id, list]) => ({ id, total: list.reduce((a, b) => a + b, 0), avg: average(list) }))
    .sort((a, b) => b.total - a.total)
  if (stories.length >= 2 && talkers[0]?.total >= 20_000)
    add('story', 0.8, '🗣️', 'Plaudertasche', `${name(talkers[0].id)} – ${clock(talkers[0].total)} erzählt`, [talkers[0].id])
  if (talkers.length >= 2) {
    const brief = [...talkers].sort((a, b) => a.avg - b.avg)[0]
    if (brief.avg >= 3_000 && brief.id !== talkers[0].id) add('story', 0.4, '✂️', 'Kurz und knapp',
      `${name(brief.id)} – ${clock(brief.avg)} pro Geschichte`, [brief.id])
  }

  // Score race, replayed from the log
  const scores = Object.fromEntries(players.map(p => [p.id, 0]))
  let leader = null
  let changes = 0
  const wasLast = new Set()
  log.forEach((e, i) => {
    // Logs from before question modes have no points: one per exact answer.
    for (const [id, choice] of Object.entries(e.answers)) if (id in scores) scores[id] += e.points?.[id] ?? (choice === e.correct ? 1 : 0)
    if (e.owner in scores) scores[e.owner] += e.ownerPoints ?? 0
    const values = Object.values(scores)
    const top = Math.max(...values)
    const leaders = players.filter(p => scores[p.id] === top)
    if (leaders.length === 1 && leaders[0].id !== leader) {
      if (leader !== null) changes++
      leader = leaders[0].id
    }
    const low = players.filter(p => scores[p.id] === Math.min(...values))
    if (i >= 2 && low.length === 1 && players.length >= 3) wasLast.add(low[0].id)
  })
  const final = [...players].sort((a, b) => scores[b.id] - scores[a.id])
  if (log.length && final.length >= 2) {
    const [first, second] = final
    const lead = scores[first.id] - scores[second.id]
    const tied = final.filter(p => scores[p.id] === scores[first.id])
    if (tied.length > 1 && scores[first.id] > 0) add('race', 0.9, '🤝', 'Kopf an Kopf', tied.length === 2
      ? `${name(first.id)} und ${name(second.id)} gleichauf`
      : `${tied.length} teilen sich Platz 1`, tied.map(p => p.id))
    else if (lead > 0 && lead <= 1) add('race', 0.85, '📸', 'Fotofinish',
      `${name(first.id)} gewinnt mit ${String(lead).replace('.', ',')} ${lead === 1 ? 'Punkt' : 'Punkten'} Vorsprung`, [first.id, second.id])
    if (wasLast.has(first.id) && scores[first.id] > scores[second.id]) add('race', 1, '🚀', 'Aufholjagd',
      `${name(first.id)} – vom letzten Platz zum Sieg`, [first.id])
    if (changes >= 2) add('race', Math.min(1, changes / 5) * 0.75, '🔄', 'Führungswechsel',
      `Die Führung wechselte ${changes}-mal`)
  }
  return facts
}

// Leads with up to `count` varied facts (one per theme, at most two about the same person), rotated per game,
// then appends the remaining facts up to `max` (at most three per person) for the scrolling list.
export function pickFacts(facts, seed, count = 4, max = 8) {
  const random = seeded(seed)
  const ranked = facts.map(f => ({ f, rank: f.interest + random() * 0.3 })).sort((a, b) => b.rank - a.rank).map(x => x.f)
  const themes = new Set()
  const mentions = new Map()
  const picked = []
  const take = f => {
    themes.add(f.theme)
    for (const id of f.people) mentions.set(id, (mentions.get(id) ?? 0) + 1)
    picked.push(f)
  }
  const crowded = (f, limit) => f.people.some(id => (mentions.get(id) ?? 0) >= limit)
  for (const f of ranked) {
    if (picked.length === count) break
    if (!themes.has(f.theme) && !crowded(f, 2)) take(f)
  }
  for (const f of ranked) {
    if (picked.length >= max) break
    if (!picked.includes(f) && !crowded(f, 3)) take(f)
  }
  return picked
}

// Fun facts and photo thumbnails for the final screen, derived from the host's game log.
export function finale(game, withImages) {
  const photoOf = (owner, photo) => contributors(game).find(p => p.id === owner)?.photos.find(p => p.id === photo)
  const facts = pickFacts(candidates(game), `${game.room}/${game.rounds.map(r => r.photo).join()}`).map(({ icon, title, text, about }) =>
    ({ icon, title, text, image: withImages && about ? photoOf(about.owner, about.photo)?.image : undefined }))
  const shown = [...new Map(game.rounds.map(r => [`${r.owner}/${r.photo}`, r])).values()]
  return {
    facts,
    photos: shown.length,
    images: withImages ? shown.map(r => photoOf(r.owner, r.photo)?.image).filter(Boolean) : [],
  }
}
