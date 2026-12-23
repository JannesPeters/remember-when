import { finale } from './finale-data.js'

export const MIN_PHOTOS = 1
export const MAX_PHOTOS = 40
export const MAX_IMAGE = 500_000
export const MAX_PLAYERS = 12
export const STORY_MS = 30_000
export const STORY_OPTIONS = [15_000, 30_000, 45_000, 60_000, 90_000]
export const REVEAL_DELAY_MS = 1_000
export const EXTENSION_MS = 30_000

export const createGame = room => ({
  room, phase: 'lobby', players: [], rounds: [], index: 0, answers: {}, timer: null, storyMs: STORY_MS,
})

export function validQuestion(q) {
  const text = value => typeof value === 'string' && !!value.trim() && value.length <= 160
  return !!q && text(q.text) && Array.isArray(q.options) && q.options.length === 3 &&
    q.options.every(text) && new Set(q.options.map(x => x.trim().toLowerCase())).size === 3 &&
    Number.isInteger(q.correct) && q.correct >= 0 && q.correct < 3
}

export function validPhoto(photo) {
  return !!photo && typeof photo.id === 'string' && /^[\w-]{1,64}$/.test(photo.id) &&
    typeof photo.image === 'string' && photo.image.length <= MAX_IMAGE &&
    /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(photo.image) &&
    Array.isArray(photo.questions) && photo.questions.length >= 1 &&
    photo.questions.length <= 3 && photo.questions.every(validQuestion)
}

export const AVATARS = ['🦊', '🐻', '🐼', '🐨', '🐸', '🦉', '🐧', '🦄', '🐷', '🐱', '🐶', '🦁', '🎅', '⛄', '🦌', '🧝']

const round = game => game.rounds[game.index]

export function transition(game, action, now = Date.now(), random = Math.random) {
  switch (action.type) {
    case 'join': {
      if (game.phase !== 'lobby' || game.players.length >= MAX_PLAYERS || game.players.some(p => p.id === action.id)) break
      return { ...game, players: [...game.players, { id: action.id, name: action.name,
        avatar: AVATARS.includes(action.avatar) ? action.avatar : AVATARS[game.players.length % AVATARS.length], photos: [], deckId: null, score: 0 }] }
    }
    case 'deck': {
      if (game.phase !== 'lobby' || !game.players.some(p => p.id === action.id) ||
          action.photos.length < MIN_PHOTOS || action.photos.length > MAX_PHOTOS ||
          !action.photos.every(validPhoto) || new Set(action.photos.map(p => p.id)).size !== action.photos.length) break
      return { ...game, players: game.players.map(p => p.id === action.id
        ? { ...p, photos: action.photos, deckId: action.deckId } : p) }
    }
    case 'story-length': {
      if (game.phase !== 'lobby' || !STORY_OPTIONS.includes(action.ms)) break
      return { ...game, storyMs: action.ms }
    }
    case 'start': {
      if (game.phase !== 'lobby') break
      const { players } = game
      if (players.length < 2 || !players.some(p => p.photos.length)) break
      const photos = players.flatMap(p => p.photos.map(photo => ({
        owner: p.id, photo: photo.id, questions: photo.questions.length,
      })))
      for (let i = photos.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1))
        ;[photos[i], photos[j]] = [photos[j], photos[i]]
      }
      const rounds = photos.flatMap(({ owner, photo, questions }) =>
        Array.from({ length: questions }, (_, question) => ({ owner, photo, question })))
      return { ...game, rounds, phase: 'question', askedAt: now, times: {}, log: [], stories: [] }
    }
    case 'answer': {
      if (game.phase !== 'question' || action.index !== game.index || !game.players.some(p => p.id === action.id) ||
          action.id === round(game).owner || Object.hasOwn(game.answers, action.id) ||
          !Number.isInteger(action.choice) || action.choice < 0 || action.choice > 2) break
      return { ...game, answers: { ...game.answers, [action.id]: action.choice },
        times: { ...game.times, [action.id]: now - (game.askedAt ?? now) } }
    }
    case 'reveal': {
      if (game.phase !== 'question' || (action.index !== undefined && action.index !== game.index)) break
      const { question } = currentPhoto(game)
      const { owner, photo, question: asked } = round(game)
      const entry = { owner, photo, question: asked, answers: game.answers, times: game.times ?? {}, correct: question.correct }
      return { ...game, phase: 'reveal', log: [...(game.log ?? []), entry], players: game.players.map(p =>
        game.answers[p.id] === question.correct ? { ...p, score: p.score + 1 } : p) }
    }
    case 'story': {
      if (game.phase !== 'reveal' || !lastQuestionOfPhoto(game)) break
      return { ...game, phase: 'story', storyAt: now, pausedMs: 0, timer: { deadline: now + (game.storyMs ?? STORY_MS), remaining: null } }
    }
    case 'pause': {
      if (game.phase !== 'story' || game.timer.deadline === null || game.timer.deadline <= now) break
      return { ...game, pausedAt: now, timer: { deadline: null, remaining: game.timer.deadline - now } }
    }
    case 'resume': {
      if (game.phase !== 'story' || game.timer.remaining === null) break
      return { ...game, pausedMs: (game.pausedMs ?? 0) + now - (game.pausedAt ?? now), pausedAt: undefined,
        timer: { deadline: now + game.timer.remaining, remaining: null } }
    }
    case 'extend': {
      if (game.phase !== 'story') break
      const { deadline, remaining } = game.timer
      return { ...game, timer: deadline === null
        ? { deadline, remaining: remaining + EXTENSION_MS }
        : { deadline: Math.max(now, deadline) + EXTENSION_MS, remaining } }
    }
    case 'next': {
      if (game.phase !== 'story' && game.phase !== 'reveal') break
      const { owner, photo } = round(game)
      // Talk time stops at the timer's end and excludes paused time.
      const end = game.timer?.deadline === null ? game.pausedAt ?? now : Math.min(now, game.timer?.deadline ?? now)
      const stories = game.phase === 'story' && game.storyAt !== undefined
        ? [...(game.stories ?? []), { owner, photo, ms: Math.max(0, end - game.storyAt - (game.pausedMs ?? 0)) }] : game.stories
      return game.index + 1 === game.rounds.length
        ? { ...game, phase: 'final', answers: {}, times: {}, timer: null, stories, pausedAt: undefined }
        : { ...game, phase: 'question', index: game.index + 1, answers: {}, times: {}, timer: null, stories, askedAt: now,
          pausedAt: undefined }
    }
  }
  return game
}

// Every connected player except the photo's owner has answered; disconnected players are not waited for.
export function everyoneAnswered(game, connected) {
  if (game.phase !== 'question') return false
  const { owner } = round(game)
  const waiting = game.players.filter(p => p.id !== owner && connected.has(p.id))
  return waiting.length > 0 && waiting.every(p => Object.hasOwn(game.answers, p.id))
}

export function currentPhoto(game) {
  const r = round(game)
  if (!r) return null
  const player = game.players.find(p => p.id === r.owner)
  const photo = player.photos.find(p => p.id === r.photo)
  return { player, photo, question: photo.questions[r.question] }
}

export function lastQuestionOfPhoto(game) {
  const current = round(game)
  const next = game.rounds[game.index + 1]
  return !next || next.photo !== current.photo || next.owner !== current.owner
}

export function snapshot(game, id = null) {
  const current = ['question', 'reveal', 'story'].includes(game.phase) ? currentPhoto(game) : null
  const disclosed = game.phase === 'reveal' || game.phase === 'story'
  return {
    room: game.room, phase: game.phase, index: game.index, total: game.rounds.length, timer: game.timer, hostTime: Date.now(),
    storyMs: game.storyMs ?? STORY_MS,
    players: game.players.map(({ id, name, avatar, score, photos }) => ({ id, name, avatar, score, count: photos.length })),
    deckId: game.players.find(p => p.id === id)?.deckId,
    round: current && {
      text: current.question.text, options: current.question.options,
      answered: Object.keys(game.answers).length, answeredBy: Object.keys(game.answers), eligible: game.players.length - 1,
      own: id === current.player.id, choice: game.answers[id],
      ...(id === null ? { image: current.photo.image } : {}),
      ...(id === null && game.phase === 'question' ? { ownerId: current.player.id } : {}),
      ...(id === null && game.phase === 'reveal' ? {
        ownerId: current.player.id,
        results: Object.entries(game.answers).map(([playerId, choice]) => ({ playerId, choice, ms: game.times?.[playerId] ?? null })),
      } : {}),
      ...(disclosed ? { correct: current.question.correct, owner: current.player.name, ownerAvatar: current.player.avatar } : {}),
      lastOfPhoto: lastQuestionOfPhoto(game),
    },
    ...(game.phase === 'final' ? { finale: finale(game, id === null) } : {}),
  }
}
