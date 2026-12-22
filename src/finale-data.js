const seconds = ms => `${(ms / 1000).toFixed(1).replace('.', ',')} s`
const clock = ms => {
  const s = Math.round(ms / 1000)
  return s < 60 ? `${s} Sek.` : `${Math.floor(s / 60)} Min. ${s % 60} Sek.`
}

// Fun facts and photo thumbnails for the final screen, derived from the host's game log.
export function finale(game, withImages) {
  const name = id => game.players.find(p => p.id === id)?.name ?? '?'
  const of = id => { const n = name(id); return /[sßxz]$/i.test(n) ? `${n}’` : `${n}s` }
  const photoOf = (owner, photo) => game.players.find(p => p.id === owner)?.photos.find(p => p.id === photo)
  const log = game.log ?? []
  const facts = []

  const image = e => withImages ? photoOf(e.owner, e.photo)?.image : undefined
  const fact = (icon, title, text, e) => facts.push({ icon, title, text, image: e && image(e) })

  const fastest = log.flatMap(e => Object.entries(e.times)
    .filter(([id, ms]) => e.answers[id] === e.correct && Number.isFinite(ms)).map(([id, ms]) => ({ id, ms, e })))
    .sort((a, b) => a.ms - b.ms)[0]
  if (fastest) fact('⚡', 'Schnellste Antwort', `${name(fastest.id)} in ${seconds(fastest.ms)}`, fastest.e)

  const rated = log.filter(e => Object.keys(e.answers).length).map(e => {
    const given = Object.values(e.answers)
    return { ...e, given: given.length, rate: given.filter(c => c === e.correct).length / given.length }
  })
  const tricky = [...rated].sort((a, b) => a.rate - b.rate)[0]
  if (tricky && tricky.rate < 1) fact('🤯', 'Kniffligstes Foto', tricky.rate === 0
    ? `Niemand lag richtig – ${of(tricky.owner)} Foto`
    : `Nur ${Math.round(tricky.rate * 100)} % richtig – ${of(tricky.owner)} Foto`, tricky)

  const easy = rated.find(e => e.rate === 1 && e.given > 1)
  if (easy) fact('🎯', 'Von allen erraten', `${of(easy.owner)} Foto`, easy)

  const story = [...(game.stories ?? [])].sort((a, b) => b.ms - a.ms)[0]
  if (story && story.ms >= 5_000) fact('🗣️', 'Längste Geschichte', `${name(story.owner)} – ${clock(story.ms)}`, story)

  if (facts.length < 4) {
    const byOwner = new Map()
    for (const e of rated) byOwner.set(e.owner, [...(byOwner.get(e.owner) ?? []), e.rate])
    const puzzler = [...byOwner].map(([id, rates]) => ({ id, rate: rates.reduce((a, b) => a + b, 0) / rates.length }))
      .sort((a, b) => a.rate - b.rate)[0]
    if (puzzler && byOwner.size > 1 && puzzler.rate < 1) fact('🧩', 'Rätselmeister', `${of(puzzler.id)} Fotos haben am meisten verwirrt`)
  }

  const shown = [...new Map(game.rounds.map(r => [`${r.owner}/${r.photo}`, r])).values()]
  return {
    facts: facts.slice(0, 4),
    photos: shown.length,
    images: withImages ? shown.map(r => photoOf(r.owner, r.photo)?.image).filter(Boolean) : [],
  }
}
