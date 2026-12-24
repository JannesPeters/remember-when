import assert from 'node:assert/strict'
import { test } from 'node:test'
import { finishDemoGame } from '../src/demo.js'
import { answerPoints, cleanQuestion, createGame, everyoneAnswered, GUEST, INTRO_MS, oneQuestion, scoreRound, snapshot, STORY_MS, transition, validPhoto, validQuestion } from '../src/game.js'

const question = { text: 'Wo war das?', options: ['Am Meer', 'Im Wald', 'Zu Hause'], correct: 0 }
const photos = () => Array.from({ length: 10 }, (_, i) => ({
  id: `foto-${i}`, image: 'data:image/jpeg;base64,YQ==', questions: [question],
}))
const send = (state, type, data, time = 1000) => transition(state, { type, ...data }, time, () => .9999)

function lobby() {
  let game = createGame('ABCDEFGH')
  for (const id of ['a', 'b', 'c']) game = send(game, 'join', { id, name: id.toUpperCase() })
  game = send(game, 'deck', { id: 'a', deckId: 'a1', photos: photos() })
  return send(game, 'deck', { id: 'b', deckId: 'b1', photos: photos() })
}

test('demo fast-forward fills all answers and records one varied story per photo', () => {
  const samples = [0.2, 0.8, 0.1, 0.5, 0.9, 0.3, 0.7]
  let i = 0
  const game = finishDemoGame(lobby(), 1000, () => samples[i++ % samples.length])
  assert.equal(game.phase, 'final')
  assert.equal(game.log.length, 20)
  assert.equal(game.stories.length, 20)
  const answerTimes = []
  for (const { owner, answers, times, correct } of game.log) {
    assert.deepEqual(Object.keys(answers).sort(), ['a', 'b', 'c'].filter(id => id !== owner))
    for (const ms of Object.values(times)) {
      assert.ok(ms >= 1000 && ms < 4000)
      answerTimes.push(ms)
    }
    assert.equal(correct, 0)
  }
  assert.ok(new Set(answerTimes).size > 1)
  assert.ok(game.stories.every(({ ms }) => ms > 0 && ms <= STORY_MS))
  assert.ok(new Set(game.stories.map(({ ms }) => ms)).size > 1)
  const totalScore = game.players.reduce((sum, p) => sum + p.score, 0)
  assert.ok(totalScore > 0 && totalScore < 60)
})

test('demo fast-forward preserves answered questions, earned scores and paused story time', () => {
  const started = send(lobby(), 'start')
  const answered = send(started, 'answer', { id: 'b', index: 0, choice: 0 }, 2500)
  const finishedQuestion = finishDemoGame(answered, 3000, () => 0.9)
  assert.equal(finishedQuestion.log[0].answers.b, 0)
  assert.equal(finishedQuestion.log[0].times.b, 1500)
  assert.equal(finishedQuestion.players.find(p => p.id === 'b').score, 1)

  const revealed = send(answered, 'reveal', {}, 3000)
  const story = send(revealed, 'story', {}, 4000)
  const paused = send(story, 'pause', {}, 9000)
  const finishedStory = finishDemoGame(paused, 30000, () => 0.9)
  assert.deepEqual(finishedStory.log[0], revealed.log[0])
  assert.equal(finishedStory.players.find(p => p.id === 'b').score, 1)
  assert.equal(finishedStory.stories[0].ms, 5000)
  assert.equal(finishDemoGame(finishedStory), finishedStory)
})

test('players without photos join the shuffled game and one photo in total is enough to start', () => {
  const state = lobby()
  assert.equal(send(state, 'deck', { id: 'c', deckId: 'bad', photos: [] }), state)
  assert.equal(send(state, 'deck', { id: 'c', deckId: 'bad', photos: photos().fill(photos()[0]) }), state)
  const started = send(state, 'start')
  assert.deepEqual(started.players.map(p => p.id), ['a', 'b', 'c'])
  assert.equal(started.rounds.length, 20)
  assert.notDeepEqual(transition(state, { type: 'start' }, 1000, () => 0).rounds, started.rounds)
  assert.equal(send(started, 'deck', { id: 'a', deckId: 'new', photos: photos() }), started)

  let empty = createGame('ABCDEFGH')
  for (const id of ['a', 'b']) empty = send(empty, 'join', { id, name: id })
  assert.equal(send(empty, 'start'), empty)
  const single = send(empty, 'deck', { id: 'a', deckId: 'a1', photos: photos().slice(0, 1) })
  assert.equal(single.players[0].photos.length, 1)
  assert.equal(send(single, 'start').rounds.length, 1)
})

test('host ignores stale, duplicate, owner and unknown answers and awards exactly once', () => {
  const started = send(lobby(), 'start')
  for (const answer of [{ id: 'a', index: 0 }, { id: 'z', index: 0 }, { id: 'b', index: 1 }]) {
    assert.equal(send(started, 'answer', { choice: 0, ...answer }), started)
  }
  const answered = send(started, 'answer', { id: 'b', index: 0, choice: 0 })
  assert.equal(send(answered, 'answer', { id: 'b', index: 0, choice: 2 }), answered)
  const phone = snapshot(answered, 'b')
  assert.equal(phone.round.choice, 0)
  assert.equal(phone.round.correct, undefined)
  assert.equal(phone.round.image, undefined)
  assert.equal(phone.round.owner, undefined)
  assert.equal(snapshot(answered).round.image, photos()[0].image)
  const revealed = send(answered, 'reveal')
  assert.equal(send(revealed, 'reveal'), revealed)
  assert.equal(snapshot(revealed, 'b').round.owner, 'A')
  assert.deepEqual(revealed.players.map(p => p.score), [0, 1, 0])
})

test('only the host reveal exposes accepted choices and elapsed host time', () => {
  const started = send(lobby(), 'start', {}, 2_000)
  let state = send(started, 'answer', { id: 'b', index: 0, choice: 1 }, 3_250)
  state = send(state, 'answer', { id: 'b', index: 0, choice: 0 }, 3_400)
  assert.equal(snapshot(state).round.ownerId, 'a')
  assert.deepEqual(snapshot(state).round.answeredBy, ['b'])
  assert.equal(snapshot(state).round.results, undefined)
  assert.equal(snapshot(state, 'c').round.ownerId, undefined)
  assert.equal(snapshot(state, 'c').round.choice, undefined)
  state = send(state, 'reveal', {}, 4_000)
  assert.deepEqual(snapshot(state).round.results, [{ playerId: 'b', choice: 1, ms: 1_250 }])
  assert.equal(snapshot(state, 'c').round.results, undefined)
  assert.equal(snapshot(send(state, 'story')).round.results, undefined)
  state = send(send(state, 'next', {}, 5_000), 'answer', { id: 'c', index: 1, choice: 0 }, 5_700)
  assert.deepEqual(snapshot(send(state, 'reveal')).round.results, [{ playerId: 'c', choice: 0, ms: 700 }])
})

test('paused timer and points survive serialization', () => {
  let state = send(lobby(), 'start')
  state = send(send(state, 'answer', { id: 'b', index: 0, choice: 0 }), 'reveal')
  state = send(state, 'story')
  state = send(state, 'pause', {}, 5_000)
  state = JSON.parse(JSON.stringify(state))
  assert.deepEqual(state.timer, { deadline: null, remaining: 26_000 })
  state = send(state, 'extend', {}, 6_000)
  assert.equal(state.timer.remaining, 86_000)
  state = send(state, 'resume', {}, 7_000)
  assert.equal(state.timer.deadline, 93_000)
  state = send(state, 'next')
  while (state.phase !== 'final') state = send(send(state, 'reveal'), 'next')
  assert.equal(state.players.find(p => p.id === 'b').score, 1)
  assert.equal(snapshot(state, 'a').round, null)
})

test('extra time is a budget per player for the whole game and only used time is charged', () => {
  let state = lobby()
  assert.equal(snapshot(state).extraMs, 60_000)
  assert.equal(send(state, 'extra-length', { ms: 40_000 }), state)
  state = send(send(state, 'extra-length', { ms: 30_000 }), 'start')
  assert.equal(send(state, 'extra-length', { ms: 60_000 }), state)
  const story = (from, at) => send(send(send(from, 'next', {}, at), 'reveal', {}, at), 'story', {}, at)

  // The clock has run out; the whole budget goes on it. Stopping takes the unused rest off again.
  state = send(send(state, 'reveal'), 'story', {}, 1_000)
  assert.deepEqual([snapshot(state).round.extra, snapshot(state).round.extraLeft], [0, 30_000])
  state = send(state, 'extend', {}, 40_000)
  assert.equal(state.timer.deadline, 70_000)
  assert.deepEqual([snapshot(state).round.extra, snapshot(state).round.extraLeft], [30_000, 0])
  state = send(state, 'extend', {}, 50_000)
  assert.equal(state.timer.deadline, 50_000)
  assert.deepEqual([snapshot(state).round.extra, snapshot(state).round.extraLeft], [0, 20_000])
  // It can be started again in the same story; Weiter charges the same way as stopping.
  state = send(state, 'extend', {}, 55_000)
  assert.equal(state.timer.deadline, 75_000)

  // Started with 20 s of story time left and stopped while paused: the story time is used up first.
  state = story(state, 60_000)
  assert.equal(snapshot(state).round.extraLeft, 15_000)
  state = send(send(state, 'extend', {}, 70_000), 'pause', {}, 90_000)
  assert.equal(state.timer.remaining, 15_000)
  state = send(state, 'extend', {}, 95_000)
  assert.deepEqual(state.timer, { deadline: null, remaining: 0 })
  assert.deepEqual(state.extraUsed, { a: 15_000 })

  state = send(story(state, 200_000), 'extend', {}, 201_000)
  assert.equal(state.timer.deadline, 245_000)
  state = story(state, 300_000)
  assert.equal(snapshot(state).round.extraLeft, 0)
  assert.equal(send(state, 'extend', {}, 301_000), state)
  assert.deepEqual(state.extraUsed, { a: 30_000 })

  // Stopping before the story time ends banks nothing, and Aus switches extra time off.
  state = send(send(send(lobby(), 'start'), 'reveal'), 'story', {}, 1_000)
  assert.equal(story(state, 5_000).extraUsed, undefined)
  state = send(send(send(send(lobby(), 'extra-length', { ms: 0 }), 'start'), 'reveal'), 'story')
  assert.equal(send(state, 'extend'), state)
})

test('the host picks the story length in the lobby and every story phase uses it', () => {
  let state = lobby()
  assert.equal(state.storyMs, STORY_MS)
  assert.equal(STORY_MS, 30_000)
  assert.equal(send(state, 'story-length', { ms: 40_000 }), state)
  state = send(state, 'story-length', { ms: 90_000 })
  assert.equal(snapshot(state).storyMs, 90_000)
  state = send(state, 'start')
  assert.equal(send(state, 'story-length', { ms: 15_000 }), state)
  state = send(send(state, 'reveal'), 'story', {}, 2_000)
  assert.equal(state.timer.deadline, 92_000)
  state = send(send(send(state, 'next'), 'reveal'), 'story', {}, 5_000)
  assert.equal(state.timer.deadline, 95_000)
})

test('a question is ready to close once every connected non-owner has answered', () => {
  let state = send(lobby(), 'start')
  const owner = state.rounds[0].owner
  const others = ['a', 'b', 'c'].filter(id => id !== owner)
  const all = new Set(['a', 'b', 'c'])
  assert.equal(everyoneAnswered(state, all), false)
  state = send(state, 'answer', { id: others[0], index: 0, choice: 1 })
  assert.equal(everyoneAnswered(state, all), false)
  assert.equal(everyoneAnswered(state, new Set([owner, others[0]])), true)
  assert.equal(everyoneAnswered(state, new Set([owner])), false)
  state = send(state, 'answer', { id: others[1], index: 0, choice: 0 })
  assert.equal(everyoneAnswered(state, all), true)
  assert.equal(send(state, 'reveal', { index: 1 }), state)
  const revealed = send(state, 'reveal', { index: 0 })
  assert.equal(revealed.phase, 'reveal')
  assert.equal(everyoneAnswered(revealed, all), false)
})

test('players keep a valid avatar and fall back for unknown ones', () => {
  let game = send(createGame('ABCDEFGH'), 'join', { id: 'a', name: 'Anna', avatar: '🦄' })
  game = send(game, 'join', { id: 'b', name: 'Ben', avatar: '<img>' })
  assert.deepEqual(snapshot(game).players.map(p => p.avatar), ['🦄', '🐻'])
})

test('a room holds at most twelve players', () => {
  let game = createGame('ABCDEFGH')
  for (let i = 0; i < 13; i++) game = send(game, 'join', { id: `p${i}`, name: `P${i}` })
  assert.equal(game.players.length, 12)
  assert.equal(game.players.some(p => p.id === 'p12'), false)
})

const image = 'data:image/jpeg;base64,YQ=='
const options = ['Rot', 'Grün', 'Blau']

test('every question mode validates its own answer key; old questions default to single choice', () => {
  assert.equal(validQuestion(question), true)
  assert.equal(validQuestion({ ...question, mode: 'single', correct: [0] }), false)
  assert.equal(validQuestion({ mode: 'multi', text: 'Welche Farben?', options, correct: [0, 2] }), true)
  assert.equal(validQuestion({ mode: 'multi', text: 'Welche Farben?', options, correct: [] }), false)
  assert.equal(validQuestion({ mode: 'multi', text: 'Welche Farben?', options, correct: [1, 1] }), false)
  assert.equal(validQuestion({ mode: 'truefalse', text: 'Es hat geregnet.', correct: 1 }), true)
  assert.equal(validQuestion({ mode: 'truefalse', text: 'Es hat geregnet.', correct: 2 }), false)
  assert.equal(validQuestion({ mode: 'owner', text: 'Wer hat dieses Foto gemacht?' }), true)
  assert.equal(validQuestion({ mode: 'quiz', text: 'Was?' }), false)
  assert.equal(validQuestion({ ...question, hard: 'ja' }), false)
  assert.deepEqual(cleanQuestion({ mode: 'truefalse', text: ' Wahr? ', options: ['', '', ''], correct: 0, hard: false }),
    { mode: 'truefalse', text: 'Wahr?', correct: 0 })
  assert.deepEqual(cleanQuestion({ mode: 'multi', text: 'Q', options: [' a', 'b', 'c'], correct: [2, 0] }).correct, [0, 2])
})

test('multiple choice gives full, half or no credit', () => {
  assert.equal(answerPoints('multi', [0, 2], [2, 0]), 1)
  assert.equal(answerPoints('multi', [0, 2], [0]), 0.5)
  assert.equal(answerPoints('multi', [0, 2], [0, 1]), 0)
  assert.equal(answerPoints('multi', [0, 2], [0, 1, 2]), 0)
  assert.equal(answerPoints('multi', [1], [1]), 1)
  assert.equal(answerPoints('single', 1, 1), 1)
  assert.equal(answerPoints('single', 1, 2), 0)
  assert.equal(answerPoints('single', 1, undefined), 0)
})

test('2× doubles answer points including partial credit; extra hard rewards or costs the owner', () => {
  const answers = { b: [0, 2], c: [0], d: [1] }
  assert.deepEqual(scoreRound({ mode: 'multi', correct: [0, 2], answers, double: true }),
    { points: { b: 2, c: 1, d: 0 }, owner: 0, right: 1 })
  assert.equal(scoreRound({ mode: 'single', correct: 0, answers: { b: 1, c: 2 }, hard: true }).owner, 2)
  assert.equal(scoreRound({ mode: 'single', correct: 0, answers: { b: 0, c: 0, d: 1 }, hard: true }).owner, -2)
  assert.equal(scoreRound({ mode: 'multi', correct: [0, 2], answers: { b: [0] }, hard: true }).owner, 2)
  assert.equal(scoreRound({ mode: 'single', correct: 0, answers: {}, hard: true }).owner, 0)
})

test('the host rejects a photo or album that combines or repeats 2× and extra hard', () => {
  const hard = { ...question, hard: true }
  const photo = (id, extra = {}) => ({ id, image, questions: [question], ...extra })
  assert.equal(validPhoto(photo('x', { double: true, questions: [hard] })), false)
  assert.equal(validPhoto(photo('x', { double: 'yes' })), false)
  let game = createGame('ABCDEFGH')
  for (const id of ['a', 'b']) game = send(game, 'join', { id, name: id })
  const deck = photos => send(game, 'deck', { id: 'a', deckId: 'a1', photos })
  assert.equal(deck([photo('x', { double: true, questions: [hard] })]), game)
  assert.equal(deck([photo('x', { double: true }), photo('y', { double: true })]), game)
  assert.equal(deck([photo('x', { questions: [hard] }), photo('y', { questions: [hard] })]), game)
  assert.notEqual(deck([photo('x', { double: true }), photo('y', { questions: [hard] })]), game)
})

test('older albums with several questions per photo keep one: the extra hard one, otherwise the first', () => {
  const second = { ...question, text: 'Zweite Frage' }
  const hard = { ...second, hard: true }
  assert.deepEqual(oneQuestion({ id: 'x', image, questions: [question, second] }).questions, [question])
  assert.deepEqual(oneQuestion({ id: 'x', image, questions: [question, hard] }).questions, [hard])
  let game = createGame('ABCDEFGH')
  for (const id of ['a', 'b']) game = send(game, 'join', { id, name: id })
  game = send(game, 'deck', { id: 'a', deckId: 'a1', photos: [{ id: 'x', image, questions: [question, hard, second] }] })
  assert.deepEqual(game.players[0].photos[0].questions, [hard])
  assert.equal(send(game, 'start').rounds.length, 1)
})

function play(questions, extra = {}) {
  let game = createGame('ABCDEFGH')
  for (const id of ['a', 'b', 'c', 'd']) game = send(game, 'join', { id, name: id.toUpperCase(), avatar: '🦊' })
  game = send(game, 'deck', { id: 'a', deckId: 'a1', photos: [{ id: 'p', image, questions, ...extra }] })
  return send(game, 'start')
}

test('who took this photo lists every player and the owner is the right answer', () => {
  let game = play([{ mode: 'owner', text: 'Wer hat dieses Foto gemacht?', hard: true }])
  const phone = snapshot(game, 'b').round
  assert.deepEqual(phone.options, ['🦊 A', '🦊 B', '🦊 C', '🦊 D'])
  assert.equal(phone.mode, 'owner')
  assert.equal(phone.correct, undefined)
  assert.equal(snapshot(game, 'a').round.own, true)
  assert.equal(send(game, 'answer', { id: 'b', index: 0, choice: 4 }), game)
  game = send(game, 'answer', { id: 'b', index: 0, choice: 0 })
  game = send(game, 'answer', { id: 'c', index: 0, choice: 3 })
  game = send(game, 'reveal')
  assert.deepEqual(game.players.map(p => p.score), [-1, 1, 0, 0])
  assert.equal(snapshot(game, 'b').round.correct, 0)
  assert.equal(snapshot(game, 'b').round.gained, 1)
  assert.equal(snapshot(game, 'a').round.ownerPoints, -1)
  assert.equal(game.log[0].answers.b, game.log[0].correct)
})

test('multiple choice answers are sets, scored with 2× and logged as comparable keys', () => {
  let game = play([{ mode: 'multi', text: 'Welche Farben?', options, correct: [0, 2] }], { double: true })
  assert.equal(snapshot(game).round.double, true)
  for (const choice of [1, [], [0, 0], [0, 3]]) assert.equal(send(game, 'answer', { id: 'b', index: 0, choice }), game)
  game = send(game, 'answer', { id: 'b', index: 0, choice: [2, 0] })
  game = send(game, 'answer', { id: 'c', index: 0, choice: [2] })
  game = send(game, 'answer', { id: 'd', index: 0, choice: [1, 2] })
  assert.deepEqual(snapshot(game, 'b').round.choice, [0, 2])
  game = send(game, 'reveal')
  assert.deepEqual(game.players.map(p => p.score), [0, 2, 1, 0])
  assert.deepEqual(game.log[0].answers, { b: '0,2', c: '2', d: '1,2' })
  assert.equal(game.log[0].correct, '0,2')
  assert.deepEqual(snapshot(game).round.points, { b: 2, c: 1, d: 0 })
  assert.equal(snapshot(game).round.right, 1)
})

test('true/false uses fixed options and extra hard pays the owner when nobody is right', () => {
  let game = play([{ mode: 'truefalse', text: 'Es hat geregnet.', correct: 0, hard: true }])
  assert.deepEqual(snapshot(game, 'b').round.options, ['Wahr', 'Falsch'])
  assert.equal(send(game, 'answer', { id: 'b', index: 0, choice: 2 }), game)
  game = send(send(game, 'answer', { id: 'b', index: 0, choice: 1 }), 'reveal')
  assert.deepEqual(game.players.map(p => p.score), [2, 0, 0, 0])
})

test('2× and extra hard questions open after a short intro that never counts as answer time', () => {
  const plain = play([question])
  assert.equal(plain.askedAt, 1000)
  assert.equal(snapshot(plain, 'b').round.askedAt, 1000)
  for (const marks of [[[question], { double: true }], [[{ ...question, hard: true }]]]) {
    let game = play(...marks)
    assert.equal(game.askedAt, 1000 + INTRO_MS)
    assert.equal(snapshot(game, 'b').round.askedAt, 1000 + INTRO_MS)
    game = send(game, 'answer', { id: 'b', index: 0, choice: 0 }, 1200)
    game = send(game, 'answer', { id: 'c', index: 0, choice: 0 }, 1000 + INTRO_MS + 700)
    assert.deepEqual(game.times, { b: 0, c: 700 })
    assert.equal(snapshot(send(game, 'reveal'), 'b').round.askedAt, undefined)
  }
  let game = createGame('ABCDEFGH')
  for (const id of ['a', 'b']) game = send(game, 'join', { id, name: id })
  game = send(game, 'deck', { id: 'a', deckId: 'a1', photos: [{ id: 'p', image, questions: [question] }, { id: 'q', image, questions: [{ ...question, hard: true }] }] })
  game = send(game, 'start')
  assert.equal(game.askedAt, 1000)
  game = send(send(send(game, 'reveal'), 'story'), 'next', {}, 5000)
  assert.equal(game.askedAt, 5000 + INTRO_MS)
})

test('guest photos join the shuffle, are answered by every player and use their own story length', () => {
  const guestPhoto = { id: 'g1', image: 'data:image/jpeg;base64,YQ==', questions: [question],
    video: 'https://example.com/x/g1.mp4', storyMs: 42_000 }
  let game = createGame('ABCDEFGH')
  for (const id of ['a', 'b']) game = send(game, 'join', { id, name: id.toUpperCase() })
  assert.equal(send(game, 'start'), game)
  for (const guest of [{ name: '', photos: [guestPhoto] }, { name: 'Gast', photos: [{ ...guestPhoto, video: 'javascript:x' }] },
    { name: 'Gast', photos: [{ ...guestPhoto, storyMs: undefined }] }, { name: 'Gast', photos: [] },
    { name: 'Gast', photos: [{ ...guestPhoto, questions: [question, question] }] },
    { name: 'Gast', photos: [{ ...guestPhoto, questions: [{ mode: 'owner', text: 'Wer?' }] }] },
    { name: 'Gast', photos: [{ ...guestPhoto, questions: [{ text: 'Wo?', options: ['A', 'B', 'C', 'D', 'E'], correct: 0 }] }] }]) {
    assert.equal(send(game, 'guest', { guest }), game)
  }
  game = send(game, 'guest', { guest: { name: ' Gast ', photos: [guestPhoto] } })
  assert.equal(game.guest.name, 'Gast')
  assert.equal(snapshot(game).guestCount, 1)
  assert.equal(snapshot(game, 'a').guestCount, undefined)

  const started = send(game, 'start')
  assert.deepEqual(started.rounds, [{ owner: GUEST, photo: 'g1', question: 0 }])
  assert.deepEqual(started.players.map(p => p.id), ['a', 'b'])
  assert.equal(send(started, 'guest', { guest: { name: 'X', photos: [guestPhoto] } }), started)
  assert.equal(snapshot(started).round.eligible, 2)
  assert.equal(snapshot(started).round.video, guestPhoto.video)
  assert.equal(snapshot(started, 'a').round.video, undefined)
  assert.equal(snapshot(started, 'a').round.own, false)

  let answered = send(started, 'answer', { id: 'a', index: 0, choice: 0 })
  assert.equal(everyoneAnswered(answered, new Set(['a'])), true)
  answered = send(answered, 'answer', { id: 'b', index: 0, choice: 1 })
  const revealed = send(answered, 'reveal')
  assert.equal(snapshot(revealed, 'b').round.owner, 'Gast')
  assert.deepEqual(revealed.players.map(p => p.score), [1, 0])
  assert.equal(send(revealed, 'story', {}, 1000).timer.deadline, 43_000)
  const story = send(revealed, 'story', {}, 1000)
  const paused = send(story, 'pause', {}, 41_000)
  const replayed = send(paused, 'replay', {}, 50_000)
  assert.deepEqual(replayed.timer, { deadline: 92_000, remaining: null })
  assert.equal(replayed.pausedAt, undefined)
  assert.equal(replayed.pausedMs, 9_000)
  assert.equal(send(revealed, 'replay', {}, 2000), revealed)
  assert.equal(send(story, 'hold', { ms: 5000 }, 40_000).timer.deadline, 45_000)
  assert.equal(send(story, 'hold', { ms: 1000 }, 40_000).timer.deadline, 43_000)
  assert.equal(send(story, 'hold', { ms: 43_000 }, 40_000), story)
  assert.equal(send(paused, 'hold', { ms: 5000 }, 42_000), paused)
  const playerStory = send(send(play([question]), 'reveal'), 'story')
  assert.equal(send(playerStory, 'replay'), playerStory)
  assert.equal(send(playerStory, 'hold', { ms: 5000 }), playerStory)
})

test('guest questions may offer a fourth answer, player questions keep exactly three', () => {
  const four = { text: 'Wo?', options: ['Berlin', 'Valencia', 'Bremen', 'Seoul'], correct: 3 }
  assert.equal(validQuestion(four), false)
  assert.equal(validPhoto({ id: 'p', image: 'data:image/jpeg;base64,YQ==', questions: [four] }), false)
  const guestPhoto = { id: 'g1', image: 'data:image/jpeg;base64,YQ==', questions: [four], video: 'https://example.com/g1.mp4', storyMs: 5000 }
  let game = createGame('ABCDEFGH')
  for (const id of ['a', 'b']) game = send(game, 'join', { id, name: id.toUpperCase() })
  game = send(send(game, 'guest', { guest: { name: 'Gast', photos: [guestPhoto] } }), 'start')
  assert.deepEqual(snapshot(game, 'a').round.options, four.options)
  assert.equal(send(game, 'answer', { id: 'a', index: 0, choice: 4 }), game)
  game = send(send(game, 'answer', { id: 'a', index: 0, choice: 3 }), 'answer', { id: 'b', index: 0, choice: 2 })
  assert.deepEqual(send(game, 'reveal').players.map(p => p.score), [1, 0])
})
