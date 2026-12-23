import assert from 'node:assert/strict'
import { test } from 'node:test'
import { finishDemoGame } from '../src/demo.js'
import { createGame, everyoneAnswered, snapshot, STORY_MS, transition } from '../src/game.js'

const question = { text: 'Wo war das?', options: ['Am Meer', 'Im Wald', 'Zu Hause'], correct: 0 }
const photos = (double = false) => Array.from({ length: 10 }, (_, i) => ({
  id: `foto-${i}`, image: 'data:image/jpeg;base64,YQ==', questions: double ? [question, question] : [question],
}))
const send = (state, type, data, time = 1000) => transition(state, { type, ...data }, time, () => .9999)

function lobby(double = false) {
  let game = createGame('ABCDEFGH')
  for (const id of ['a', 'b', 'c']) game = send(game, 'join', { id, name: id.toUpperCase() })
  game = send(game, 'deck', { id: 'a', deckId: 'a1', photos: photos(double) })
  return send(game, 'deck', { id: 'b', deckId: 'b1', photos: photos() })
}

test('demo fast-forward fills all answers and records one varied story per photo', () => {
  const samples = [0.2, 0.8, 0.1, 0.5, 0.9, 0.3, 0.7]
  let i = 0
  const game = finishDemoGame(lobby(true), 1000, () => samples[i++ % samples.length])
  assert.equal(game.phase, 'final')
  assert.equal(game.log.length, 30)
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

test('multiple questions stay with their photo; paused timer and points survive serialization', () => {
  let state = send(lobby(true), 'start')
  state = send(send(state, 'answer', { id: 'b', index: 0, choice: 0 }), 'reveal')
  assert.equal(send(state, 'story'), state)
  state = send(send(state, 'next'), 'reveal')
  state = send(state, 'story')
  state = send(state, 'pause', {}, 5_000)
  state = JSON.parse(JSON.stringify(state))
  assert.deepEqual(state.timer, { deadline: null, remaining: 26_000 })
  state = send(state, 'extend', {}, 6_000)
  assert.equal(state.timer.remaining, 56_000)
  state = send(state, 'resume', {}, 7_000)
  assert.equal(state.timer.deadline, 63_000)
  state = send(state, 'extend', {}, 94_000)
  assert.equal(state.timer.deadline, 124_000)
  state = send(state, 'next')
  while (state.phase !== 'final') state = send(send(state, 'reveal'), 'next')
  assert.equal(state.players.find(p => p.id === 'b').score, 1)
  assert.equal(snapshot(state, 'a').round, null)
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
