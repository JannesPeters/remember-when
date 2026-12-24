import { finale } from './finale-data.js'

export const MIN_PHOTOS = 1
export const MAX_PHOTOS = 40
export const MAX_IMAGE = 500_000
export const MAX_PLAYERS = 12
export const STORY_MS = 30_000
export const STORY_OPTIONS = [15_000, 30_000, 45_000, 60_000, 90_000]
export const REVEAL_DELAY_MS = 1_000
// Each player's extra story time for the whole game, on top of the story length per photo.
export const EXTRA_MS = 60_000
export const EXTRA_OPTIONS = [0, 30_000, 60_000, 120_000]
// 2× and extra hard questions open with a short splash; answers (and answer times) start after it.
export const INTRO_MS = 1_500
export const GUEST = 'guest'

export const createGame = room => ({
  room, phase: 'lobby', players: [], rounds: [], index: 0, answers: {}, timer: null, storyMs: STORY_MS, extraMs: EXTRA_MS,
})

export const MODES = ['single', 'multi', 'truefalse', 'owner']
export const TRUE_FALSE = ['Wahr', 'Falsch']
export const OWNER_QUESTION = 'Wer hat dieses Foto gemacht?'
export const HARD_BONUS = 2
export const HARD_PENALTY = 1

// Questions saved before modes existed have no mode and are single choice.
export const modeOf = q => q?.mode ?? 'single'
const text = value => typeof value === 'string' && !!value.trim() && value.length <= 160
const flag = value => value === undefined || typeof value === 'boolean'
const indices = (value, count) => Array.isArray(value) && value.length >= 1 && value.length <= count &&
  value.every(i => Number.isInteger(i) && i >= 0 && i < count) && new Set(value).size === value.length

function checkQuestion(q, maxOptions) {
  if (!q || !text(q.text) || !flag(q.hard) || !MODES.includes(modeOf(q))) return false
  const mode = modeOf(q)
  if (mode === 'owner') return true
  if (mode === 'truefalse') return q.correct === 0 || q.correct === 1
  const count = Array.isArray(q.options) ? q.options.length : 0
  if (count < 3 || count > maxOptions || !q.options.every(text) ||
      new Set(q.options.map(x => x.trim().toLowerCase())).size !== count) return false
  return mode === 'multi' ? indices(q.correct, count) : Number.isInteger(q.correct) && q.correct >= 0 && q.correct < count
}

// Players write exactly three answers; guest questions may have a fourth.
export const MAX_GUEST_OPTIONS = 4
export const validQuestion = q => checkQuestion(q, 3)
export const validGuestQuestion = q => checkQuestion(q, MAX_GUEST_OPTIONS) && modeOf(q) !== 'owner'

// Keeps only the fields that belong to the question's mode, e.g. after switching modes in the editor.
export function cleanQuestion(q) {
  const mode = modeOf(q)
  const base = { mode, text: q.text.trim(), ...(q.hard ? { hard: true } : {}) }
  if (mode === 'owner') return base
  if (mode === 'truefalse') return { ...base, correct: q.correct }
  return { ...base, options: q.options.map(o => o.trim()), correct: mode === 'multi' ? [...q.correct].sort((a, b) => a - b) : q.correct }
}

export const validPhoto = photo => checkPhoto(photo, validQuestion)

function checkPhoto(photo, question) {
  return !!photo && typeof photo.id === 'string' && /^[\w-]{1,64}$/.test(photo.id) &&
    typeof photo.image === 'string' && photo.image.length <= MAX_IMAGE &&
    /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(photo.image) &&
    Array.isArray(photo.questions) && photo.questions.length >= 1 &&
    photo.questions.length <= 3 && photo.questions.every(q => question(q)) && flag(photo.double) &&
    !(photo.double && photo.questions.some(q => q.hard))
}

// One question per photo. Older albums may hold up to three; keep the extra hard one, otherwise the first.
export const oneQuestion = photo => photo.questions.length <= 1 ? photo
  : { ...photo, questions: [photo.questions.find(q => q.hard) ?? photo.questions[0]] }

// Each player may mark one photo as 2× and one question as extra hard, never both on the same photo.
export const validMarks = photos => photos.filter(p => p.double).length <= 1 &&
  photos.flatMap(p => p.questions).filter(q => q.hard).length <= 1

export function roundOptions(game, question) {
  const mode = modeOf(question)
  return mode === 'owner' ? game.players.map(p => `${p.avatar} ${p.name}`)
    : mode === 'truefalse' ? TRUE_FALSE : question.options
}

const correctOf = (game, question, owner) =>
  modeOf(question) === 'owner' ? game.players.findIndex(p => p.id === owner) : question.correct

// 1 for an exact answer; multiple choice earns ½ for some correct picks without any wrong one.
export function answerPoints(mode, correct, choice) {
  if (choice === undefined) return 0
  if (mode !== 'multi') return choice === correct ? 1 : 0
  if (!choice.every(c => correct.includes(c))) return 0
  return choice.length === correct.length ? 1 : 0.5
}

export function scoreRound({ mode, correct, answers, double = false, hard = false }) {
  const points = Object.fromEntries(Object.entries(answers)
    .map(([id, choice]) => [id, answerPoints(mode, correct, choice) * (double ? 2 : 1)]))
  const given = Object.keys(answers).length
  const right = Object.values(answers).filter(choice => answerPoints(mode, correct, choice) === 1).length
  const owner = !hard || !given ? 0 : right ? -HARD_PENALTY * right : HARD_BONUS
  return { points, owner, right }
}

const answerKey = choice => Array.isArray(choice) ? [...choice].sort((a, b) => a - b).join(',') : choice

export const AVATARS = ['🦊', '🐻', '🐼', '🐨', '🐸', '🦉', '🐧', '🦄', '🐷', '🐱', '🐶', '🦁', '🎅', '⛄', '🦌', '🧝']
// Guest photos come from a contributor who is not playing: they join the shuffle but not the scoreboard.
export function validGuest(guest) {
  return !!guest && typeof guest.name === 'string' && !!guest.name.trim() && guest.name.length <= 30 &&
    Array.isArray(guest.photos) && guest.photos.length >= MIN_PHOTOS && guest.photos.length <= MAX_PHOTOS &&
    new Set(guest.photos.map(p => p.id)).size === guest.photos.length &&
    guest.photos.every(p => checkPhoto(p, validGuestQuestion) && p.questions.length === 1 &&
      typeof p.video === 'string' && /^https?:\/\//.test(p.video) &&
      Number.isInteger(p.storyMs) && p.storyMs > 0 && p.storyMs <= 600_000)
}

const round = game => game.rounds[game.index]
const extraLeft = game => Math.max(0, (game.extraMs ?? EXTRA_MS) - (game.extraUsed?.[round(game).owner] ?? 0))

// Takes unused extra time off the clock again and charges the storyteller only for what was used.
function stopExtra(game, now) {
  if (!game.extra) return game
  const { owner } = round(game)
  const { deadline, remaining } = game.timer
  const unused = Math.min(game.extra, deadline === null ? remaining : Math.max(0, deadline - now))
  const used = game.extra - unused
  return { ...game, extra: 0, extraUsed: used ? { ...game.extraUsed, [owner]: (game.extraUsed?.[owner] ?? 0) + used } : game.extraUsed,
    timer: deadline === null ? { deadline, remaining: remaining - unused } : { deadline: deadline - unused, remaining } }
}

export function contributors(game) {
  return game.guest ? [...game.players, { ...game.guest, id: GUEST }] : game.players
}

// Moves askedAt past the intro of a marked question, so the splash never counts as answer time.
function ask(game, now) {
  const { photo, question } = currentPhoto(game)
  return { ...game, askedAt: now + (photo.double || question.hard ? INTRO_MS : 0) }
}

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
      const photos = action.photos.map(oneQuestion)
      if (!validMarks(photos)) break
      return { ...game, players: game.players.map(p => p.id === action.id
        ? { ...p, photos, deckId: action.deckId } : p) }
    }
    case 'story-length': {
      if (game.phase !== 'lobby' || !STORY_OPTIONS.includes(action.ms)) break
      return { ...game, storyMs: action.ms }
    }
    case 'extra-length': {
      if (game.phase !== 'lobby' || !EXTRA_OPTIONS.includes(action.ms)) break
      return { ...game, extraMs: action.ms }
    }
    case 'guest': {
      if (game.phase !== 'lobby' || !validGuest(action.guest)) break
      return { ...game, guest: { name: action.guest.name.trim(), photos: action.guest.photos } }
    }
    case 'start': {
      if (game.phase !== 'lobby') break
      const players = contributors(game)
      if (game.players.length < 2 || !players.some(p => p.photos.length)) break
      const photos = players.flatMap(p => p.photos.map(photo => ({
        owner: p.id, photo: photo.id, questions: photo.questions.length,
      })))
      for (let i = photos.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1))
        ;[photos[i], photos[j]] = [photos[j], photos[i]]
      }
      const rounds = photos.flatMap(({ owner, photo, questions }) =>
        Array.from({ length: questions }, (_, question) => ({ owner, photo, question })))
      return ask({ ...game, rounds, phase: 'question', times: {}, log: [], stories: [] }, now)
    }
    case 'answer': {
      if (game.phase !== 'question' || action.index !== game.index || !game.players.some(p => p.id === action.id) ||
          action.id === round(game).owner || Object.hasOwn(game.answers, action.id)) break
      const { question } = currentPhoto(game)
      const count = roundOptions(game, question).length
      const multi = modeOf(question) === 'multi'
      if (multi ? !indices(action.choice, count)
        : !Number.isInteger(action.choice) || action.choice < 0 || action.choice >= count) break
      const choice = multi ? [...action.choice].sort((a, b) => a - b) : action.choice
      return { ...game, answers: { ...game.answers, [action.id]: choice },
        times: { ...game.times, [action.id]: Math.max(0, now - (game.askedAt ?? now)) } }
    }
    case 'reveal': {
      if (game.phase !== 'question' || (action.index !== undefined && action.index !== game.index)) break
      const { question, photo: picture } = currentPhoto(game)
      const { owner, photo, question: asked } = round(game)
      const mode = modeOf(question)
      const correct = correctOf(game, question, owner)
      const double = !!picture.double
      const hard = !!question.hard
      const result = scoreRound({ mode, correct, answers: game.answers, double, hard })
      // The log keys answers so that `answers[id] === correct` still means "fully right" for the end screen.
      const entry = { owner, photo, question: asked, mode, double, hard, times: game.times ?? {}, points: result.points, ownerPoints: result.owner,
        answers: Object.fromEntries(Object.entries(game.answers).map(([id, c]) => [id, answerKey(c)])), correct: answerKey(correct) }
      return { ...game, phase: 'reveal', log: [...(game.log ?? []), entry], players: game.players.map(p => {
        const gained = (result.points[p.id] ?? 0) + (p.id === owner ? result.owner : 0)
        return gained ? { ...p, score: p.score + gained } : p
      }) }
    }
    case 'story': {
      if (game.phase !== 'reveal' || !lastQuestionOfPhoto(game)) break
      const ms = currentPhoto(game).photo.storyMs ?? game.storyMs ?? STORY_MS
      return { ...game, phase: 'story', storyAt: now, pausedMs: 0, extra: 0, timer: { deadline: now + ms, remaining: null } }
    }
    case 'replay': {
      // Restarts a guest story video together with its timer, so the game never moves on mid-replay.
      const ms = game.phase === 'story' && currentPhoto(game).photo.storyMs
      if (!ms) break
      const stopped = stopExtra(game, now)
      return { ...stopped, pausedMs: (game.pausedMs ?? 0) + (game.pausedAt === undefined ? 0 : now - game.pausedAt),
        pausedAt: undefined, timer: { deadline: now + ms, remaining: null } }
    }
    case 'hold': {
      // Keeps the story clock running while a guest video still plays, e.g. after buffering.
      const max = game.phase === 'story' && currentPhoto(game).photo.storyMs
      if (!max || game.timer.deadline === null || !Number.isInteger(action.ms) || action.ms <= 0 || action.ms > max) break
      return { ...game, timer: { deadline: Math.max(game.timer.deadline, now + action.ms), remaining: null } }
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
      // A toggle: puts the storyteller's whole remaining extra time on the clock, or stops it again.
      if (game.phase !== 'story') break
      if (game.extra) return stopExtra(game, now)
      const left = extraLeft(game)
      if (!left) break
      const { deadline, remaining } = game.timer
      return { ...game, extra: left, timer: deadline === null
        ? { deadline, remaining: remaining + left }
        : { deadline: Math.max(now, deadline) + left, remaining } }
    }
    case 'next': {
      if (game.phase !== 'story' && game.phase !== 'reveal') break
      const { owner, photo } = round(game)
      // Talk time stops at the timer's end and excludes paused time.
      const end = game.timer?.deadline === null ? game.pausedAt ?? now : Math.min(now, game.timer?.deadline ?? now)
      const stories = game.phase === 'story' && game.storyAt !== undefined
        ? [...(game.stories ?? []), { owner, photo, ms: Math.max(0, end - game.storyAt - (game.pausedMs ?? 0)) }] : game.stories
      const rest = { ...stopExtra(game, now), answers: {}, times: {}, timer: null, stories, pausedAt: undefined }
      return game.index + 1 === game.rounds.length ? { ...rest, phase: 'final' }
        : ask({ ...rest, phase: 'question', index: game.index + 1 }, now)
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
  const player = contributors(game).find(p => p.id === r.owner)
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
    storyMs: game.storyMs ?? STORY_MS, extraMs: game.extraMs ?? EXTRA_MS,
    players: game.players.map(({ id, name, avatar, score, photos }) => ({ id, name, avatar, score, count: photos.length })),
    deckId: game.players.find(p => p.id === id)?.deckId,
    ...(id === null ? { guestCount: game.guest?.photos.length ?? 0 } : {}),
    round: current && {
      text: current.question.text, mode: modeOf(current.question), options: roundOptions(game, current.question),
      double: !!current.photo.double, hard: !!current.question.hard,
      answered: Object.keys(game.answers).length, answeredBy: Object.keys(game.answers),
      eligible: game.players.length - (current.player.id === GUEST ? 0 : 1),
      own: id === current.player.id, choice: game.answers[id],
      ...(id === null ? { image: current.photo.image, video: current.photo.video } : {}),
      ...(game.phase === 'question' ? { askedAt: game.askedAt } : {}),
      ...(id === null && game.phase === 'question' ? { ownerId: current.player.id } : {}),
      ...(id === null && game.phase === 'reveal' ? {
        ownerId: current.player.id,
        results: Object.entries(game.answers).map(([playerId, choice]) => ({ playerId, choice, ms: game.times?.[playerId] ?? null })),
      } : {}),
      ...(disclosed ? { correct: correctOf(game, current.question, current.player.id), owner: current.player.name,
        ownerAvatar: current.player.avatar, ...outcome(game.log.at(-1), id) } : {}),
      ...(game.phase === 'story' ? { extra: game.extra ?? 0, extraLeft: game.extra ? 0 : extraLeft(game) } : {}),
      lastOfPhoto: lastQuestionOfPhoto(game),
    },
    ...(game.phase === 'final' ? { finale: finale(game, id === null) } : {}),
  }
}

function outcome(entry, id) {
  if (!entry?.points) return {}
  const right = Object.keys(entry.answers).filter(p => entry.answers[p] === entry.correct).length
  return { ownerPoints: entry.ownerPoints, right, ...(id === null ? { points: entry.points } : { gained: entry.points[id] ?? 0 }) }
}
