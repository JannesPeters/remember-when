import { createGame, currentPhoto, everyoneAnswered, REVEAL_DELAY_MS, snapshot, transition } from './game.js'

export const DEMO_PHONE = 'demo-oma'

const ask = (text, options, correct = 0) => ({ text, options, correct })
const players = [
  { id: 'demo-oma', name: 'Oma', photos: [
    ['beach', ask('Wo haben wir diesen Sommer verbracht?', ['An der Ostsee', 'Am Gardasee', 'Auf Mallorca'])],
    ['cake', ask('Welcher Geburtstag wurde hier gefeiert?', ['Opas 70.', 'Lenas 10.', 'Omas 60.'], 2)],
  ] },
  { id: 'demo-opa', name: 'Opa', photos: [
    ['mountain', ask('Wer ist bei dieser Wanderung zuerst oben angekommen?', ['Opa', 'Der Hund', 'Lena'], 1)],
    ['snow', ask('In welchem Winter lag so viel Schnee?', ['1987', '2010', '1999'])],
  ] },
  { id: 'demo-lena', name: 'Lena', photos: [
    ['tree', ask('Was war an diesem Weihnachten anders?', ['Der Baum fiel um', 'Es gab Fondue', 'Wir waren im Urlaub'])],
    ['garden', ask('Was ist aus diesem Beet geworden?', ['Kürbisse', 'Ein Teich', 'Ein Fußballtor'], 1)],
  ] },
]

function draw(scene) {
  const canvas = document.createElement('canvas')
  canvas.width = 960
  canvas.height = 640
  const c = canvas.getContext('2d')
  const fill = (color, shape) => { c.fillStyle = color; c.beginPath(); shape(); c.fill() }
  const sky = { beach: '#8fd3f4', cake: '#f6d6c8', mountain: '#c9e4f2', snow: '#b8c6db', tree: '#1d2a4f', garden: '#bfe3c0' }[scene]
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
      const right = Math.random() < 0.6
      const wrong = [0, 1, 2].filter(i => i !== question.correct)
      const choice = right ? question.correct : wrong[Math.floor(Math.random() * 2)]
      later(1000 + Math.random() * 3000, () => apply({ type: 'answer', id: p.id, index, choice }))
    }
  }

  for (const p of players) {
    game = transition(game, { type: 'join', id: p.id, name: p.name })
    game = transition(game, { type: 'deck', id: p.id, deckId: `${p.id}-deck`, photos: p.photos.map(([scene, question], i) => ({
      id: `${p.id}-${i}`, image: draw(scene), questions: [question],
    })) })
  }
  later(0, emit)

  return {
    dispatch: (type, data) => apply({ ...data, type }),
    answer: (index, choice) => apply({ type: 'answer', id: DEMO_PHONE, index, choice }),
    view(id) {
      viewer = id
      emit()
    },
    stop() {
      stopped = true
      for (const timer of timers) clearTimeout(timer)
      timers.clear()
    },
  }
}
