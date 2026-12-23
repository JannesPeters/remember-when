import { createGame, currentPhoto, everyoneAnswered, lastQuestionOfPhoto, modeOf, OWNER_QUESTION, REVEAL_DELAY_MS, roundOptions, snapshot,
  transition } from './game.js'

export const DEMO_PHONE = 'demo-oma'

const ask = (text, options, correct = 0, extra = {}) => ({ mode: 'single', text, options, correct, ...extra })
const multi = (text, options, correct, extra = {}) => ({ mode: 'multi', text, options, correct, ...extra })
const truth = (text, correct, extra = {}) => ({ mode: 'truefalse', text, correct, ...extra })
const owner = (extra = {}) => ({ mode: 'owner', text: OWNER_QUESTION, ...extra })
const hard = { hard: true }
// [scene, question, photo extras]; every player has at most one 2× photo and one extra hard question.
const players = [
  { id: 'demo-oma', name: 'Oma', avatar: '🦉', photos: [
    ['beach', ask('Wo haben wir diesen Sommer verbracht?', ['An der Ostsee', 'Am Gardasee', 'Auf Mallorca'], 0, hard)],
    ['cake', multi('Wer war bei diesem Geburtstag dabei?', ['Opa', 'Lena', 'Onkel Ben'], [0, 2])],
  ] },
  { id: 'demo-opa', name: 'Opa', avatar: '🐻', photos: [
    ['mountain', ask('Wer ist bei dieser Wanderung zuerst oben angekommen?', ['Opa', 'Der Hund', 'Lena'], 1), { double: true }],
    ['snow', truth('In diesem Winter fiel eine Woche lang die Schule aus.', 0)],
  ] },
  { id: 'demo-lena', name: 'Lena', avatar: '🦄', photos: [
    ['tree', owner()],
    ['garden', multi('Was wuchs in diesem Beet?', ['Kürbisse', 'Erdbeeren', 'Kakteen'], [0, 1]), { double: true }],
  ] },
  { id: 'demo-mama', name: 'Mama', avatar: '🦊', photos: [
    ['tent', ask('Was ist in dieser Campingnacht passiert?', ['Das Zelt ist weggeflogen', 'Ein Igel kam zu Besuch', 'Es hat geschneit'], 1, hard)],
    ['balloons', truth('Die Luftballons waren für eine Hochzeit.', 1)],
  ] },
  { id: 'demo-papa', name: 'Papa', avatar: '🐧', photos: [
    ['boat', owner(hard)],
    ['pizza', multi('Was lag auf dieser Pizza?', ['Salami', 'Ananas', 'Pilze'], [0, 2]), { double: true }],
  ] },
  { id: 'demo-ben', name: 'Onkel Ben', avatar: '🎅', photos: [
    ['bike', truth('Die große Radtour ging bis nach Holland.', 0), { double: true }],
    ['night', ask('Welches Jahr begrüßen wir hier?', ['2000', '2015', '1995'], 0, hard)],
  ] },
]

function draw(scene) {
  const canvas = document.createElement('canvas')
  canvas.width = 960
  canvas.height = 640
  const c = canvas.getContext('2d')
  const fill = (color, shape) => { c.fillStyle = color; c.beginPath(); shape(); c.fill() }
  const sky = { beach: '#8fd3f4', cake: '#f6d6c8', mountain: '#c9e4f2', snow: '#b8c6db', tree: '#1d2a4f', garden: '#bfe3c0',
    tent: '#24305a', balloons: '#fbe7c6', boat: '#a9d8f0', pizza: '#f3e2c7', bike: '#cdeccd', night: '#121a36' }[scene]
  c.fillStyle = sky
  c.fillRect(0, 0, 960, 640)
  if (scene === 'beach') {
    fill('#fcd96a', () => c.arc(760, 140, 70, 0, 7))
    c.fillStyle = '#3a86c8'; c.fillRect(0, 330, 960, 140)
    c.fillStyle = '#f2dca3'; c.fillRect(0, 470, 960, 170)
    fill('#e5383b', () => { c.moveTo(300, 470); c.lineTo(380, 330); c.lineTo(460, 470) })
  } else if (scene === 'cake') {
    c.fillStyle = '#fff8ec'; c.fillRect(300, 340, 360, 180)
    c.fillStyle = '#e5383b'; c.fillRect(300, 340, 360, 40)
    for (let x = 350; x <= 610; x += 65) {
      c.fillStyle = '#fcc531'; c.fillRect(x, 270, 14, 70)
      fill('#ff9f1c', () => c.ellipse(x + 7, 255, 10, 18, 0, 0, 7))
    }
    c.fillStyle = '#8a5a3b'; c.fillRect(0, 520, 960, 120)
  } else if (scene === 'mountain') {
    fill('#7d8ea8', () => { c.moveTo(-50, 560); c.lineTo(330, 140); c.lineTo(700, 560) })
    fill('#5c6f8c', () => { c.moveTo(350, 560); c.lineTo(690, 220); c.lineTo(1010, 560) })
    fill('#fff', () => { c.moveTo(285, 190); c.lineTo(330, 140); c.lineTo(375, 190) })
    c.fillStyle = '#4c8b5a'; c.fillRect(0, 540, 960, 100)
  } else if (scene === 'snow') {
    c.fillStyle = '#f4f7fb'; c.fillRect(0, 430, 960, 210)
    c.fillStyle = '#a8442e'; c.fillRect(360, 270, 240, 170)
    fill('#fff', () => { c.moveTo(330, 280); c.lineTo(480, 160); c.lineTo(630, 280) })
    c.fillStyle = '#fcc531'; c.fillRect(450, 330, 60, 60)
    for (let i = 0; i < 70; i++) fill('#fff', () => c.arc((i * 137) % 960, (i * 89) % 430, 5, 0, 7))
  } else if (scene === 'tree') {
    fill('#2f8a5f', () => { c.moveTo(480, 90); c.lineTo(660, 520); c.lineTo(300, 520) })
    c.fillStyle = '#7a4b2a'; c.fillRect(455, 520, 50, 60)
    fill('#fcc531', () => c.arc(480, 95, 24, 0, 7))
    for (const [x, y, color] of [[430, 300, '#e5383b'], [530, 360, '#fcc531'], [400, 440, '#fff'], [560, 470, '#e5383b']]) {
      fill(color, () => c.arc(x, y, 16, 0, 7))
    }
  } else if (scene === 'tent') {
    c.fillStyle = '#2f5a3f'; c.fillRect(0, 470, 960, 170)
    fill('#fcc531', () => { c.moveTo(260, 480); c.lineTo(480, 220); c.lineTo(700, 480) })
    fill('#5a3a1e', () => { c.moveTo(440, 480); c.lineTo(480, 330); c.lineTo(520, 480) })
    fill('#fff8ec', () => c.arc(780, 110, 45, 0, 7))
    fill('#8a6a50', () => c.ellipse(180, 520, 45, 25, 0, 0, 7))
  } else if (scene === 'balloons') {
    for (const [x, y, color] of [[260, 220, '#e5383b'], [400, 160, '#fcc531'], [540, 230, '#2f8a5f'], [680, 170, '#7cc4ff'], [330, 330, '#d0607a']]) {
      c.strokeStyle = '#555'; c.lineWidth = 3; c.beginPath(); c.moveTo(x, y + 70); c.lineTo(480, 600); c.stroke()
      fill(color, () => c.ellipse(x, y, 55, 70, 0, 0, 7))
    }
  } else if (scene === 'boat') {
    c.fillStyle = '#2f6fa8'; c.fillRect(0, 380, 960, 260)
    fill('#fff8ec', () => { c.moveTo(480, 120); c.lineTo(480, 360); c.lineTo(640, 360) })
    fill('#e5383b', () => { c.moveTo(330, 380); c.lineTo(650, 380); c.lineTo(600, 440); c.lineTo(370, 440) })
    c.fillStyle = '#5a3a1e'; c.fillRect(474, 110, 8, 270)
  } else if (scene === 'pizza') {
    fill('#d9a05b', () => c.arc(480, 340, 230, 0, 7))
    fill('#e5383b', () => c.arc(480, 340, 200, 0, 7))
    fill('#fff3c4', () => c.arc(480, 340, 185, 0, 7))
    for (const [x, y] of [[400, 270], [560, 290], [470, 420], [380, 390], [570, 400], [480, 220]]) fill('#b3262c', () => c.arc(x, y, 26, 0, 7))
  } else if (scene === 'bike') {
    c.fillStyle = '#9b8c6c'; c.fillRect(0, 500, 960, 140)
    c.strokeStyle = '#1d2a4f'; c.lineWidth = 14
    for (const x of [330, 630]) { c.beginPath(); c.arc(x, 440, 90, 0, 7); c.stroke() }
    c.strokeStyle = '#e5383b'; c.beginPath(); c.moveTo(330, 440); c.lineTo(450, 300); c.lineTo(600, 300); c.lineTo(630, 440); c.moveTo(450, 300); c.lineTo(480, 440); c.lineTo(600, 300); c.stroke()
  } else if (scene === 'night') {
    for (const [x, y, color] of [[300, 220, '#fcc531'], [620, 170, '#e5383b'], [460, 300, '#4fc08a'], [760, 280, '#7cc4ff']]) {
      for (let a = 0; a < 12; a++) fill(color, () => c.arc(x + Math.cos(a / 1.91) * 80, y + Math.sin(a / 1.91) * 80, 8, 0, 7))
      fill('#fff', () => c.arc(x, y, 10, 0, 7))
    }
    c.fillStyle = '#0b1025'; c.fillRect(0, 520, 960, 120)
  } else {
    c.fillStyle = '#7a4b2a'; c.fillRect(0, 420, 960, 220)
    for (let x = 80; x < 960; x += 160) {
      fill('#2f8a5f', () => c.ellipse(x, 400, 50, 30, 0, 0, 7))
      fill('#ff8c2b', () => c.arc(x, 470, 38, 0, 7))
    }
    fill('#fcd96a', () => c.arc(160, 120, 60, 0, 7))
  }
  return canvas.toDataURL('image/jpeg', 0.8)
}

// Right about 60 % of the time; wrong multiple-choice answers are either a partial pick or include a wrong option.
function botAnswer(game, question, owner, random = Math.random) {
  const mode = modeOf(question)
  const count = roundOptions(game, question).length
  const correct = mode === 'owner' ? game.players.findIndex(p => p.id === owner) : question.correct
  const pick = list => list[Math.floor(random() * list.length)]
  const right = random() < 0.6
  const wrong = Array.from({ length: count }, (_, i) => i).filter(i => mode === 'multi' ? !correct.includes(i) : i !== correct)
  const choice = mode !== 'multi' ? (right ? correct : pick(wrong))
    : right ? correct : correct.length > 1 && random() < 0.5 ? [pick(correct)] : [pick(wrong), correct[0]]
  return { choice, delay: 1000 + Math.floor(random() * 3000) }
}

export function finishDemoGame(game, now = Date.now(), random = Math.random) {
  game = transition(game, { type: 'start' }, now, random)
  while (game.phase === 'question' || game.phase === 'reveal' || game.phase === 'story') {
    if (game.phase === 'question') {
      const { player, question } = currentPhoto(game)
      const { index } = game
      let latest = now
      for (const { id } of game.players) {
        if (id === player.id || Object.hasOwn(game.answers, id)) continue
        const { choice, delay } = botAnswer(game, question, player.id, random)
        const answeredAt = game.askedAt + delay
        game = transition(game, { type: 'answer', id, index, choice }, answeredAt)
        latest = Math.max(latest, answeredAt)
      }
      now = latest + REVEAL_DELAY_MS
      game = transition(game, { type: 'reveal', index }, now)
    }
    if (game.phase === 'reveal' && lastQuestionOfPhoto(game)) {
      game = transition(game, { type: 'story' }, now)
      now += Math.round((game.timer.deadline - now) * (0.25 + 0.75 * random()))
    }
    game = transition(game, { type: 'next' }, now)
  }
  return game
}

export function demoGame(onState) {
  let game = createGame('DEMO')
  let viewer = null
  let stopped = false
  const timers = new Set()
  const emit = () => {
    if (!stopped) onState(viewer ? snapshot(game, viewer) : snapshot(game), viewer ? undefined : new Set(game.players.map(p => p.id)))
  }
  const later = (ms, run) => {
    const timer = setTimeout(() => { timers.delete(timer); if (!stopped) run() }, ms)
    timers.add(timer)
  }
  const clearTimers = () => {
    for (const timer of timers) clearTimeout(timer)
    timers.clear()
  }
  const apply = action => {
    const next = transition(game, action)
    if (next === game) return
    const newQuestion = next.phase === 'question' && (game.phase !== 'question' || next.index !== game.index)
    game = next
    emit()
    if (newQuestion) simulateAnswers()
    if (everyoneAnswered(game, new Set(game.players.map(p => p.id)))) {
      const { index } = game
      later(REVEAL_DELAY_MS, () => apply({ type: 'reveal', index }))
    }
  }
  function simulateAnswers() {
    const { index } = game
    const { question, player } = currentPhoto(game)
    for (const p of players) {
      if (p.id === player.id) continue
      const { choice, delay } = botAnswer(game, question, player.id)
      later(Math.max(0, game.askedAt - Date.now()) + delay, () => apply({ type: 'answer', id: p.id, index, choice }))
    }
  }

  for (const p of players) {
    game = transition(game, { type: 'join', id: p.id, name: p.name, avatar: p.avatar })
    game = transition(game, { type: 'deck', id: p.id, deckId: `${p.id}-deck`, photos: p.photos.map(([scene, question, extra = {}], i) => ({
      id: `${p.id}-${i}`, image: draw(scene), questions: [question], ...extra,
    })) })
  }
  later(0, emit)

  return {
    dispatch: (type, data) => apply({ ...data, type }),
    answer: (index, choice) => apply({ type: 'answer', id: DEMO_PHONE, index, choice }),
    finish() {
      if (stopped || game.phase === 'final') return
      clearTimers()
      game = finishDemoGame(game)
      emit()
    },
    view(id) {
      viewer = id
      emit()
    },
    stop() {
      stopped = true
      clearTimers()
    },
  }
}
