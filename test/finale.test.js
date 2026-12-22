import assert from 'node:assert/strict'
import { test } from 'node:test'
import { candidates, finale, pickFacts } from '../src/finale-data.js'
import { createGame, transition } from '../src/game.js'

const image = 'data:image/jpeg;base64,YQ=='
const photo = id => ({ id, image, questions: [{ text: 'Wo?', options: ['Am Meer', 'Im Wald', 'Auf dem Mond'], correct: 0 }] })
const people = ids => ids.map(id => ({ id, name: id.toUpperCase(), score: 0, photos: [photo(`${id}1`), photo(`${id}2`), photo(`${id}3`)] }))
const entry = (owner, answers, times = {}, n = 1) => ({ owner, photo: `${owner}${n}`, question: 0, answers, times, correct: 0 })
const game = (ids, log, stories = [], room = 'ROOM1') => ({ room, players: people(ids), rounds: [], log, stories })
const find = (facts, title) => facts.find(f => f.title === title)

test('pair facts name who knew whose photos best and worst, but only with three or more players', () => {
  const log = [1, 2, 3].map(n => entry('a', { b: 0, c: 1 }, {}, n))
  const facts = candidates(game(['a', 'b', 'c'], log))
  assert.equal(find(facts, 'Kennt A am besten').text, 'B – 3 von 3 richtig')
  assert.equal(find(facts, 'Nachholbedarf bei A').text, 'C – 0 von 3 richtig')
  const two = candidates(game(['a', 'b'], log.map(e => ({ ...e, answers: { b: e.answers.b } }))))
  assert.equal(two.some(f => f.theme === 'pair'), false)
})

test('talk time adds up every story per person and needs enough of it', () => {
  const stories = [{ owner: 'a', ms: 15_000 }, { owner: 'b', ms: 30_000 }, { owner: 'a', ms: 25_000 }]
  assert.equal(find(candidates(game(['a', 'b'], [], stories)), 'Plaudertasche').text, 'A – 40 Sek. erzählt')
  assert.equal(find(candidates(game(['a', 'b'], [], [{ owner: 'a', ms: 60_000 }])), 'Plaudertasche'), undefined)
  assert.equal(find(candidates(game(['a', 'b'], [], [{ owner: 'a', ms: 9_000 }, { owner: 'b', ms: 9_000 }])), 'Plaudertasche'), undefined)
})

test('story time excludes pauses and stops when the timer runs out', () => {
  let state = createGame('ROOM1')
  for (const id of ['a', 'b']) state = transition(state, { type: 'join', id, name: id })
  state = transition(state, { type: 'deck', id: 'a', deckId: 'd', photos: [photo('p1'), photo('p2')] })
  state = transition(state, { type: 'start' }, 0, () => 0)
  const story = (s, at) => transition(transition(s, { type: 'reveal' }, at), { type: 'story' }, at)
  state = story(state, 0)
  state = transition(state, { type: 'pause' }, 10_000)
  state = transition(state, { type: 'resume' }, 70_000)
  state = transition(state, { type: 'next' }, 75_000)
  assert.equal(state.stories[0].ms, 15_000)
  state = story(state, 100_000)
  state = transition(state, { type: 'next' }, 100_000 + 5 * 60_000)
  assert.equal(state.stories[1].ms, 30_000)
  assert.equal(state.log[0].question, 0)
})

test('speed, streak, astray and score-race facts appear when the log supports them', () => {
  const log = [
    entry('a', { b: 0, c: 0 }, { b: 1_000, c: 4_000 }, 1),
    entry('a', { b: 0, c: 0 }, { b: 1_200, c: 3_000 }, 2),
    entry('a', { b: 0, c: 1 }, { b: 800, c: 5_000 }, 3),
    entry('b', { a: 2, c: 2 }, {}, 1),
    entry('c', { a: 0, b: 1 }, {}, 1),
  ]
  const facts = candidates(game(['a', 'b', 'c'], log))
  assert.equal(find(facts, 'Blitzmerker').text, 'B – im Schnitt 1,0 s')
  assert.equal(find(facts, 'Lauf').text, 'B – 3 richtig in Folge')
  assert.equal(find(facts, 'Alle auf dem Holzweg').text, '2 von 2 tippten „Auf dem Mond“')
  assert.equal(find(facts, 'Fotofinish').text, 'B gewinnt mit 1 Punkt Vorsprung')
  const tie = candidates(game(['a', 'b', 'c', 'd'], [entry('a', { b: 0, c: 0, d: 0 })]))
  assert.equal(find(tie, 'Kopf an Kopf').text, '3 teilen sich Platz 1')
})

test('picking leads with one fact per theme and at most two per person, is stable per room but varies between rooms', () => {
  const facts = [
    { theme: 'x', interest: 1, people: ['a'] }, { theme: 'x', interest: 0.9, people: ['b'] },
    { theme: 'y', interest: 0.8, people: ['a'] }, { theme: 'z', interest: 0.8, people: ['a'] },
    { theme: 'w', interest: 0.1, people: [] }, { theme: 'v', interest: 0.1, people: ['c'] },
    { theme: 'u', interest: 0.05, people: ['a'] },
  ]
  const lead = pickFacts(facts, 'ROOM1', 4, 4)
  assert.equal(new Set(lead.map(f => f.theme)).size, lead.length)
  assert.ok(lead.filter(f => f.people.includes('a')).length <= 2)
  assert.deepEqual(pickFacts(facts, 'ROOM1', 4, 4), lead)
  const rooms = Array.from({ length: 20 }, (_, i) => pickFacts(facts, `R${i}`, 4, 4).map(f => f.theme).join())
  assert.ok(new Set(rooms).size > 1)
})

test('the scrolling list appends the remaining facts after the varied lead, up to eight and three per person', () => {
  const facts = [
    { theme: 'x', interest: 1, people: ['a'] }, { theme: 'x', interest: 0.9, people: ['b'] },
    { theme: 'y', interest: 0.8, people: ['a'] }, { theme: 'z', interest: 0.8, people: ['a'] },
    { theme: 'w', interest: 0.1, people: [] }, { theme: 'v', interest: 0.1, people: ['c'] },
    { theme: 'u', interest: 0.05, people: ['a'] },
  ]
  const all = pickFacts(facts, 'ROOM1')
  const lead = pickFacts(facts, 'ROOM1', 4, 4)
  assert.deepEqual(all.slice(0, lead.length), lead)
  assert.equal(all.length, 6)
  assert.equal(all.filter(f => f.people.includes('a')).length, 3)
  const many = Array.from({ length: 12 }, (_, i) => ({ theme: `t${i}`, interest: 1, people: [] }))
  assert.equal(pickFacts(many, 'ROOM1').length, 8)
})

test('finale shows at most eight facts and only real ones with tiny data', () => {
  assert.deepEqual(finale(game(['a', 'b'], []), true).facts, [])
  const log = [1, 2, 3].flatMap(n => [entry('a', { b: 0, c: n === 1 ? 1 : 0 }, { b: 900, c: 2_000 }, n),
    entry('b', { a: 1, c: 1 }, { a: 3_000, c: 2_000 }, n), entry('c', { a: 0, b: 0 }, { a: 1_000, b: 3_000 }, n)])
  const stories = [{ owner: 'a', ms: 30_000 }, { owner: 'b', ms: 12_000 }]
  const { facts } = finale(game(['a', 'b', 'c'], log, stories), true)
  assert.ok(facts.length >= 3 && facts.length <= 8)
  assert.ok(facts.every(f => f.icon && f.title && f.text))
})

test('the score race replays logged points, including half points, 2× and the extra-hard owner bonus', () => {
  const partial = { ...entry('a', { b: '0,2', c: '0' }), correct: '0,2', points: { b: 1, c: 0.5 }, ownerPoints: 0 }
  assert.equal(find(candidates(game(['a', 'b', 'c'], [partial])), 'Fotofinish').text, 'B gewinnt mit 0,5 Punkten Vorsprung')
  const hard = { ...entry('a', { b: 1, c: 2 }), points: { b: 0, c: 0 }, ownerPoints: 2 }
  const double = { ...entry('c', { a: 1, b: 0 }), points: { a: 0, b: 2 }, ownerPoints: 0 }
  const facts = candidates(game(['a', 'b', 'c'], [hard, double]))
  assert.equal(find(facts, 'Kopf an Kopf').text, 'A und B gleichauf')
  assert.equal(find(facts, 'Fotofinish'), undefined)
})
