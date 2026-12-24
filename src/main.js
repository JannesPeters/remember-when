import QRCode from 'qrcode'
import { AVATARS, cleanQuestion, createGame, EXTRA_OPTIONS, HARD_BONUS, HARD_PENALTY, INTRO_MS, MAX_PHOTOS, MAX_PLAYERS, modeOf, OWNER_QUESTION,
  STORY_OPTIONS, TRUE_FALSE, oneQuestion, validMarks, validPhoto, validQuestion } from './game.js'
import { compress, load, loadHost, save, saveHost } from './storage.js'
import { DEMO_PHONE, demoGame } from './demo.js'
import { GUEST_ENABLED, isPreview, loadGuest } from './guest.js'
import { hostGame, joinGame, newRoom, normalizeRoom, validRoom } from './network.js'
import '@fontsource-variable/fredoka'
import '@fontsource-variable/nunito'
import heroArt from './hero.svg'
import { finaleView, points, resetFinale } from './finale.js'
import './style.css'

const root = document.querySelector('#app')
let room = ''
let view = 'home'
let current = ''
let album = { id: crypto.randomUUID(), photos: [] }
let identity = {}
let host
let connection
let state
let online = new Set()
let clockOffset = 0
let status = ''
let message = ''
let busy = false
let qr
let drafts = []
let editing = 0
let joinName = ''
let joinRoom = ''
let joinAvatar = null
let picks = { index: -1, set: [] }
const face = (avatar, label) => avatar && el('span', { class: 'face', ...(label ? { title: label } : { 'aria-hidden': 'true' }) }, avatar)
let demo = null
let animatedReveal
let introTimer
let stageVideo = null

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(attrs)) {
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value)
    else if (value === true) node.setAttribute(key, '')
    else if (value !== false && value != null) node.setAttribute(key, value)
  }
  for (const child of children.flat(Infinity)) {
    if (child != null && child !== false) node.append(child)
  }
  return node
}

const title = (tag, text) => el(tag, {}, text)
const note = text => el('p', { class: 'muted' }, text)
const button = (text, run, options = {}) => el('button', {
  type: 'button', class: options.secondary ? 'secondary' : 'primary', onclick: run,
  disabled: options.disabled, 'data-focus': text,
}, text)
const group = (...children) => el('div', { class: 'actions' }, children)
const panel = (...children) => el('section', { class: 'panel' }, children)
const photoCount = n => `${n} ${n === 1 ? 'Foto' : 'Fotos'}`
const marks = (double, hard, ...lead) => (double || hard || lead.some(Boolean)) && el('div', { class: 'marks' }, lead,
  double && el('span', { class: 'mark double' }, '2× Punkte'), hard && el('span', { class: 'mark hard' }, '🔥 Extra schwer'))
const pill = text => el('span', { class: 'pill' }, text)
const multiChip = () => el('span', { class: 'mark multi' }, '☑ Mehrere Antworten möglich')
const hardRule = own => own
  ? `Rät niemand richtig, bekommst du +${HARD_BONUS}. Jede richtige Antwort kostet dich ${HARD_PENALTY} Punkt.`
  : `Rät niemand richtig, bekommt die fragende Person +${HARD_BONUS}. Jede richtige Antwort kostet sie ${HARD_PENALTY} Punkt.`
// Time left in the host's intro splash for 2× and extra hard questions; answers open when it reaches 0.
const introLeft = () => state?.phase === 'question' && state.round?.askedAt
  ? state.round.askedAt - (Date.now() + clockOffset) : 0
function introSplash(r, own) {
  const elapsed = Math.max(0, INTRO_MS - introLeft())
  return el('div', { class: `intro intro-${r.double ? 'double' : 'hard'}`, role: 'status', style: `--elapsed: -${elapsed}ms` },
    r.double
      ? [el('div', { class: 'intro-sparks', 'aria-hidden': 'true' }, Array.from({ length: 18 }, (_, i) =>
          el('i', { style: `--a: ${i * 20}deg; --d: ${9 + (i * 7) % 5 * 1.5}em` }))),
        el('strong', {}, '2×', el('span', {}, 'Doppelte'), el('span', {}, 'Punkte')), el('small', {}, 'Diese Frage zählt doppelt.')]
      : [el('div', { class: 'intro-flames', 'aria-hidden': 'true' }),
        el('strong', {}, '🔥 Extra', el('span', {}, 'schwer')), el('small', {}, hardRule(own))])
}
const banner = (kind, icon, heading, text) => el('div', { class: `banner banner-${kind}` },
  el('span', { class: 'banner-icon', 'aria-hidden': 'true' }, icon), el('div', {}, el('strong', {}, heading), text && el('small', {}, text)))
const label = (name, input) => el('label', { class: 'field' }, el('span', {}, name), input)
const lead = (eyebrow, heading, text) => el('div', { class: 'lead' },
  el('p', { class: 'eyebrow' }, eyebrow), title('h1', heading), text && note(text))
const paths = { home: '#/', prep: '#/album', edit: '#/album/edit', join: '#/join' }
const navigate = (hash, replace = false) => {
  message = ''
  if (location.hash === hash) {
    current = ''
    return route()
  }
  if (replace) {
    history.replaceState(null, '', hash)
    return route()
  }
  location.hash = hash
}
const go = target => navigate(paths[target] ?? target)
const parent = () => ({ edit: '#/album', player: '#/', host: '#/' })[view] ?? '#/'
const backButton = () => el('button', { type: 'button', class: 'back', 'aria-label': 'Zurück', title: 'Zurück',
  'data-focus': 'back', onclick: () => navigate(demo && view === 'player' ? '#/demo' : demo ? '#/' : parent()) }, '←')
const setStatus = text => {
  if (status === text) return
  status = text
  render()
}
const receive = (snapshot, devices) => {
  state = snapshot
  clockOffset = devices ? 0 : snapshot.hostTime - Date.now()
  if (devices) online = devices
  render()
}

async function run(action, errorText) {
  if (busy) return
  busy = true
  message = ''
  render()
  try {
    await action()
  } catch (error) {
    console.error(error)
    message = errorText
  } finally {
    busy = false
    render()
  }
}

const invite = code => new URL(`${location.pathname}#/join/${code}`, location.origin).href

async function openHost(game, creating = false) {
  qr = await QRCode.toDataURL(invite(game.room), { width: 260, margin: 2, errorCorrectionLevel: 'M' })
  if (creating) await saveHost(game)
  await save('active', { mode: 'host' })
  current = `#/host/${game.room}`
  history.replaceState(null, '', current)
  view = 'host'
  status = 'Raum wird geöffnet …'
  const session = host = hostGame(game, receive, setStatus)
  if (GUEST_ENABLED && game.phase === 'lobby') {
    loadGuest().then(guest => guest && host === session && session.dispatch('guest', { guest })).catch(console.error)
  }
}

function openPlayer(info) {
  view = 'player'
  state = null
  status = 'Verbindung zur Spielleitung wird gesucht …'
  connection = joinGame({ ...info, album, onState: receive, onStatus: setStatus })
}

async function join(event) {
  event.preventDefault()
  const data = new FormData(event.currentTarget)
  const code = normalizeRoom(String(data.get('room')))
  const name = String(data.get('name')).trim()
  joinName = name
  joinRoom = code
  if (!validRoom(code) || !name) {
    message = 'Bitte gib deinen Namen und einen gültigen achtstelligen Raumcode ein.'
    return render()
  }
  await run(async () => {
    const nextIdentity = { ...identity, [code]: { room: code, id: identity[code]?.id ?? crypto.randomUUID(), name, avatar: pickedAvatar() } }
    await save('identities', nextIdentity)
    await save('active', { mode: 'player', room: code })
    identity = nextIdentity
    navigate(`#/join/${code}`, true)
  }, 'Beitritt konnte nicht gespeichert werden. Prüfe den lokalen Speicher.')
}

const leave = target => navigate(paths[target])
const startDemo = () => navigate('#/demo')
const toggleDemoPhone = () => navigate(view === 'host' ? '#/demo/phone' : '#/demo')
const endDemo = () => navigate('#/')
const startHost = () => navigate('#/host')

function parse(hash) {
  const [name = '', code = ''] = hash.replace(/^#\/?/, '').split('/')
  return { name, code: normalizeRoom(code) }
}

async function teardown(next) {
  if (demo && next.name !== 'demo') {
    demo.stop()
    demo = host = connection = state = null
  }
  if (host && !demo && !(next.name === 'host' && next.code === state?.room)) {
    host.stop()
    host = state = null
    status = ''
    await save('active', null)
  }
  if (connection && !demo && !(next.name === 'join' && next.code === room)) {
    connection.stop()
    connection = state = null
    status = ''
    room = ''
    await save('active', null)
  }
}

let routing = Promise.resolve()
function route() {
  routing = routing.then(applyRoute).catch(error => {
    console.error(error)
    message = 'Diese Seite konnte nicht geöffnet werden. Prüfe den lokalen Speicher und lade die Seite neu.'
    render()
  })
  return routing
}

async function applyRoute() {
  const hash = location.hash || '#/'
  if (hash === current) return
  const next = parse(hash)
  const hosting = host && !demo && state && state.phase !== 'final'
  if (hosting && !(next.name === 'host' && next.code === state.room) &&
      !confirm('Spielleitung verlassen? Das Spiel bleibt gespeichert. Über „Spielleitung öffnen“ oder die Adresse dieses Raums geht es später weiter.')) {
    history.pushState(null, '', current)
    return
  }
  const previous = current
  current = hash
  if (parse(previous).name !== next.name || parse(previous).code !== next.code) window.scrollTo(0, 0)
  await teardown(next)
  if (next.name === 'album') {
    view = hash === '#/album/edit' && drafts[editing] ? 'edit' : 'prep'
    if (view === 'prep' && hash !== '#/album') history.replaceState(null, '', current = '#/album')
  } else if (next.name === 'join') {
    if (next.code && connection && room === next.code) view = 'player'
    else if (validRoom(next.code) && identity[next.code]) {
      room = joinRoom = next.code
      await save('active', { mode: 'player', room })
      openPlayer(identity[room])
    } else {
      if (next.code) joinRoom = next.code
      view = 'join'
    }
  } else if (next.name === 'host') {
    if (!(host && state?.room === next.code)) {
      status = 'Raum wird geöffnet …'
      view = 'host'
      render()
      const saved = await loadHost()
      const game = !next.code || saved?.room === next.code ? saved : validRoom(next.code) ? createGame(next.code) : null
      await openHost(game ?? createGame(newRoom()), game !== saved || !saved)
    } else view = 'host'
  } else if (next.name === 'demo') {
    if (!demo) {
      status = ''
      const session = demo = demoGame(receive)
      host = connection = demo
      if (await isPreview(next.code)) {
        loadGuest().then(guest => guest && demo === session && session.dispatch('guest', { guest })).catch(console.error)
      }
    }
    const phone = next.code === 'PHONE' || hash === '#/demo/phone'
    view = phone ? 'player' : 'host'
    demo.view(phone ? DEMO_PHONE : null)
  } else {
    if (hash !== '#/') history.replaceState(null, '', current = '#/')
    view = 'home'
  }
  render()
}

function home() {
  return [
    el('section', { class: 'hero' },
      el('div', { class: 'lead' }, el('p', { class: 'eyebrow' }, '★ Das Familienquiz'),
        el('h1', {}, 'Weißt du noch', el('em', {}, '?')),
        note('Alte Fotos, überraschende Antworten und Geschichten, die nur ihr kennt.')),
      el('img', { class: 'hero-art', src: heroArt, alt: '' })),
    el('div', { class: 'cards' },
      panel(pill('01 · Vorbereiten'), title('h2', 'Deine Fotos'), note('Wähle alte Fotos aus und schreibe Fragen dazu. Ohne eigene Fotos kannst du trotzdem mitraten. Dein Album bleibt auf diesem Gerät.'),
        button('Album vorbereiten', () => go('prep'))),
      panel(pill('02 · Mitspielen'), title('h2', 'Raum beitreten'), note('Hol dir den Raumcode von der Spielleitung und spiel auf deinem Handy mit.'),
        button('Code eingeben', () => go('join'), { secondary: true })),
      panel(pill('03 · Spiel leiten'), title('h2', 'Der große Bildschirm'), note('Öffne das Spiel am Fernseher oder Laptop und lade die Familie ein.'),
        button('Spielleitung öffnen', startHost, { secondary: true, disabled: busy }))),
    el('p', { class: 'demo-link' }, 'Erst mal ausprobieren? ',
      el('button', { type: 'button', class: 'link', onclick: startDemo, 'data-focus': 'demo' }, 'Demo starten'),
      ' – mit Beispielfotos und Testfamilie.'),
  ]
}

function pickedAvatar() {
  return joinAvatar ?? identity[joinRoom]?.avatar ?? Object.values(identity).at(-1)?.avatar ?? AVATARS[0]
}

function joinForm() {
  const picked = pickedAvatar()
  return [lead('Mitspielen', 'Komm dazu', 'Den Raumcode findest du auf dem Bildschirm der Spielleitung.'),
    panel(el('form', { onsubmit: join, class: 'form' },
      label('Dein Name', el('input', { name: 'name', required: true, maxlength: 30, autocomplete: 'given-name',
        value: joinName || identity[joinRoom]?.name || '', oninput: event => { joinName = event.target.value } })),
      el('fieldset', { class: 'avatar-pick' }, el('legend', {}, 'Dein Avatar'),
        el('div', { class: 'avatar-grid' }, AVATARS.map(a => el('button', { type: 'button', class: a === picked ? 'active' : null,
          'aria-pressed': String(a === picked), 'aria-label': `Avatar ${a}`, 'data-focus': `avatar-${a}`,
          onclick: () => { joinAvatar = a; render() } }, a)))),
      label('Raumcode', el('input', { class: 'code-input', name: 'room', required: true, maxlength: 12, value: joinRoom,
        autocapitalize: 'characters', autocomplete: 'off', spellcheck: 'false', oninput: event => { joinRoom = event.target.value } })),
      el('button', { class: 'primary', disabled: busy }, 'Beitreten')),
    note(album.photos.length ? `${photoCount(album.photos.length)} vorbereitet.` : 'Keine eigenen Fotos? Kein Problem, du kannst trotzdem mitraten.'),
    button('Zum Fotoalbum', () => go('prep'), { secondary: true }))]
}

function blankQuestion() {
  return { mode: 'single', text: '', options: ['', '', ''], correct: 0, hard: false }
}

// Editor drafts keep every field so switching modes back and forth doesn't lose typed answers.
const draftPhoto = photo => ({ ...structuredClone(oneQuestion(photo)), double: !!photo.double, questions: oneQuestion(photo).questions.map(q => ({
  ...blankQuestion(), ...structuredClone(q), mode: modeOf(q), hard: !!q.hard, options: q.options ? [...q.options] : ['', '', ''],
})) })

const MODE_LABELS = { single: 'Einzelwahl', multi: 'Mehrfachauswahl', truefalse: 'Wahr / Falsch', owner: 'Wer hat’s fotografiert?' }

function setMode(q, mode) {
  if (mode === 'multi') q.correct = Array.isArray(q.correct) ? q.correct : [Math.min(q.correct, 2)]
  else {
    const first = Array.isArray(q.correct) ? q.correct[0] ?? 0 : q.correct
    q.correct = mode === 'truefalse' ? Math.min(first, 1) : first
  }
  if (mode === 'owner' && !q.text.trim()) q.text = OWNER_QUESTION
  if (q.mode === 'owner' && q.text === OWNER_QUESTION) q.text = ''
  q.mode = mode
}

async function addFiles(event) {
  const files = [...event.target.files].slice(0, MAX_PHOTOS - album.photos.length)
  if (!files.length) return
  await run(async () => {
    let failures = 0
    const next = []
    for (const file of files) {
      try {
        next.push({ id: crypto.randomUUID(), image: await compress(file), double: false, questions: [blankQuestion()] })
      } catch (error) {
        failures++
        console.error(error)
      }
    }
    if (next.length) {
      drafts = next
      editing = 0
      go('edit')
    }
    const skipped = event.target.files.length - files.length
    message = [failures && `${failures} Foto(s) konnten nicht geöffnet werden. Verwende JPEG oder PNG.`,
      skipped && `Es passen höchstens ${MAX_PHOTOS} Fotos ins Album.`].filter(Boolean).join(' ')
  }, 'Fotos konnten nicht verarbeitet werden.')
}

function saveAlbum(photos) {
  const next = { id: crypto.randomUUID(), photos }
  return save('album', next).then(() => { album = next })
}

function prep() {
  return [lead('Vorbereiten', 'Dein Fotoalbum', 'Schreibe zu jedem Foto eine Frage. Deine Familie sieht die Fotos erst im Spiel.'),
    panel(title('h2', `${album.photos.length} vorbereitete Fotos`),
      note(album.photos.length ? 'Wenn du beitrittst, wird das Album direkt an die Spielleitung übertragen.'
        : 'Noch keine Fotos. Du kannst auch ohne eigene Fotos mitspielen.'),
      el('label', { class: 'upload secondary' }, 'Fotos auswählen', el('input', { type: 'file', accept: 'image/*',
        multiple: true, disabled: busy || album.photos.length >= MAX_PHOTOS, onchange: addFiles })),
      button('Zum Raumcode', () => go('join'), { secondary: true })),
    el('div', { class: 'album-grid' }, album.photos.map((photo, i) =>
      el('article', { class: 'panel thumbnail' },
        el('img', { src: photo.image, alt: `Albumfoto ${i + 1}`, loading: 'lazy' }),
        title('h3', `Foto ${i + 1}`), marks(photo.double, photo.questions.some(q => q.hard)),
        group(button('Bearbeiten', () => { drafts = [draftPhoto(photo)]; editing = 0; go('edit') }, { secondary: true }),
          button('Entfernen', () => run(() => saveAlbum(album.photos.filter(p => p.id !== photo.id)),
            'Foto konnte nicht entfernt werden.'), { secondary: true, disabled: busy })))))]
}

function questionFields(photo, q) {
  const mode = q.mode
  const answers = mode === 'single' || mode === 'multi'
    ? q.options.map((option, i) => el('div', { class: 'option-row' },
      label(`Antwort ${String.fromCharCode(65 + i)}`, el('input', { required: true, maxlength: 160, value: option,
        oninput: event => { q.options[i] = event.target.value } })),
      el('label', { class: 'radio' }, el('input', { type: mode === 'multi' ? 'checkbox' : 'radio', name: 'correct',
        checked: mode === 'multi' ? q.correct.includes(i) : q.correct === i,
        onchange: event => {
          if (mode === 'single') q.correct = i
          else q.correct = event.target.checked ? [...q.correct, i].sort() : q.correct.filter(c => c !== i)
        } }), 'Richtig')))
    : mode === 'truefalse'
      ? el('div', { class: 'choice-chips', role: 'radiogroup', 'aria-label': 'Richtige Antwort' }, el('span', {}, 'Richtig ist'),
        TRUE_FALSE.map((text, i) => el('button', { type: 'button', class: q.correct === i ? 'chip active' : 'chip', role: 'radio',
          'aria-checked': String(q.correct === i), 'data-focus': `tf-${i}`, onclick: () => { q.correct = i; render() } }, text)))
      : note('Alle Mitspielenden stehen automatisch zur Wahl. Richtig bist du – du setzt bei dieser Frage aus.')
  return panel(el('h2', {}, 'Frage', photo.double && el('span', { class: 'mark double' }, '2×'),
      q.hard && el('span', { class: 'mark hard' }, '🔥 Extra schwer')),
    el('div', { class: 'mode-chips', role: 'radiogroup', 'aria-label': 'Fragetyp' }, Object.entries(MODE_LABELS).map(([value, text]) =>
      el('button', { type: 'button', class: mode === value ? 'chip active' : 'chip', role: 'radio', 'aria-checked': String(mode === value),
        'data-focus': `mode-${value}`, onclick: () => { setMode(q, value); render() } }, text))),
    label('Deine Frage', el('input', { required: true, maxlength: 160, value: q.text,
      placeholder: mode === 'truefalse' ? 'z. B. „Auf diesem Foto regnet es.“' : null,
      oninput: event => { q.text = event.target.value } })),
    mode === 'multi' && note('Markiere alle richtigen Antworten. Wer nur einen Teil ohne Fehler erwischt, bekommt einen halben Punkt.'),
    answers)
}

// One bonus per photo: 2× doubles its question, extra hard turns it into the album's extra hard question.
function bonusPicker(photo) {
  const others = album.photos.filter(p => p.id !== photo.id)
  const bonus = photo.double ? 'double' : photo.questions.some(q => q.hard) ? 'hard' : 'none'
  const choose = value => {
    photo.double = value === 'double'
    photo.questions.forEach(q => { q.hard = value === 'hard' })
    render()
  }
  // Each bonus belongs to one photo per album; another photo has to go back to Normal before it can move.
  const taken = { double: others.some(p => p.double), hard: others.some(p => p.questions.some(q => q.hard)) }
  const takenNames = [taken.double && '2×', taken.hard && 'Extra schwer'].filter(Boolean)
  const takenHint = takenNames.length > 0 && `${takenNames.join(' und ')} ${takenNames.length > 1 ? 'sind' : 'ist'} schon bei einem anderen Foto vergeben. Stell es dort auf Normal, um es hier zu nutzen.`
  const hint = bonus === 'double' ? 'Die Frage zu diesem Foto zählt doppelt. Ein Foto pro Album.'
    : bonus === 'hard' ? `Liegt niemand richtig: +${HARD_BONUS} für dich. Pro richtiger Antwort −${HARD_PENALTY}. Ein Foto pro Album.`
      : 'Kein Bonus.'
  return el('div', { class: 'bonus' }, el('span', { class: 'bonus-label', id: 'bonus-label' }, 'Bonus für dieses Foto'),
    el('div', { class: 'segmented', role: 'radiogroup', 'aria-labelledby': 'bonus-label' },
      [['none', 'Normal'], ['double', '2× Punkte'], ['hard', '🔥 Extra schwer']].map(([value, text]) =>
        el('button', { type: 'button', class: `segment segment-${value}${bonus === value ? ' active' : ''}`, role: 'radio',
          'aria-checked': String(bonus === value), 'data-focus': `bonus-${value}`, disabled: !!taken[value] && bonus !== value,
          'aria-describedby': taken[value] ? 'bonus-taken' : null, onclick: () => choose(value) },
          text, taken[value] && bonus !== value && el('small', {}, 'Schon vergeben')))),
    el('small', {}, hint),
    takenHint && el('small', { class: 'bonus-taken', id: 'bonus-taken' }, takenHint))
}

function editor() {
  const photo = drafts[editing]
  if (!photo) return prep()
  const frame = photo.double ? ' frame-double' : photo.questions.some(q => q.hard) ? ' frame-hard' : ''
  return [lead('Fotoalbum', 'Frage zum Foto', drafts.length > 1 ? `Foto ${editing + 1} von ${drafts.length}` :
    'Wähle einen Fragetyp und markiere die richtige Antwort.'),
    el('img', { class: `edit-photo${frame}`, src: photo.image, alt: 'Ausgewähltes Albumfoto' }),
    bonusPicker(photo),
    el('form', { class: 'form', inert: busy, onsubmit: event => {
      event.preventDefault()
      const questions = photo.questions.map(q => ({ ...q, text: q.text.trim() ? q.text : '' }))
      if (!questions.every(q => q.text && validQuestion(cleanQuestion(q)))) {
        message = 'Die Frage braucht einen Text, bei Einzel- und Mehrfachauswahl drei unterschiedliche Antworten und mindestens eine richtige.'
        return render()
      }
      const saved = { id: photo.id, image: photo.image, questions: questions.map(cleanQuestion), ...(photo.double ? { double: true } : {}) }
      if (!validPhoto(saved)) {
        message = 'Ein Foto kann nicht gleichzeitig 2× und „Extra schwer“ sein.'
        return render()
      }
      const photos = album.photos.map(p => p.id === saved.id ? saved : p)
      if (!photos.some(p => p.id === saved.id)) photos.push(saved)
      if (!validMarks(photos)) {
        message = '2× und „Extra schwer“ gibt es nur einmal pro Album. Stell das andere Foto zuerst auf Normal.'
        return render()
      }
      void run(async () => {
        await saveAlbum(photos)
        if (++editing >= drafts.length) go('prep')
        else window.scrollTo(0, 0)
      }, 'Foto und Fragen konnten nicht gespeichert werden.')
    } },
    questionFields(photo, photo.questions[0]),
    group(el('button', { class: 'primary', disabled: busy },
      editing + 1 < drafts.length ? 'Speichern und nächstes Foto' : 'Foto speichern'),
    button('Zurück zum Album', () => go('prep'), { secondary: true })))]
}

function scoreTable(players) {
  const sorted = [...players].sort((a, b) => b.score - a.score)
  return el('ol', { class: 'scores' }, sorted.map(p => el('li', {},
    el('span', { class: 'rank' }, String(sorted.findIndex(x => x.score === p.score) + 1)),
    el('strong', {}, face(p.avatar), p.name), el('span', { class: 'points' }, points(p.score)))))
}

const answerLetter = index => String.fromCharCode(65 + index)
const answerSeconds = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

const formatAnswerTime = ms => ms === null ? null : `${answerSeconds.format(ms / 1000)} s`

const score = n => String(n).replace('.', ',').replace('-', '−')
const signed = n => `${n > 0 ? '+' : ''}${score(n)}`
const letters = choice => (Array.isArray(choice) ? choice : [choice]).map(answerLetter).join('+')

function tvLeaderboard(players, r, note) {
  const { results, ownerId } = r
  const byPlayer = new Map(results.map(result => [result.playerId, result]))
  const full = r.double ? 2 : 1
  // Rounds revealed before question modes have no logged points: one per exact answer.
  const earned = id => id === ownerId ? r.ownerPoints ?? 0
    : r.points?.[id] ?? Number(byPlayer.get(id)?.choice === r.correct)
  const before = player => player.score - earned(player.id)
  const previous = [...players].sort((a, b) => before(b) - before(a))
  const current = [...players].sort((a, b) => b.score - a.score)
  const describe = p => {
    const answer = byPlayer.get(p.id)
    const got = earned(p.id)
    const outcome = answer ? got >= full ? 'right' : got > 0 ? 'partial' : 'wrong' : 'none'
    const status = outcome === 'right' ? '✓ Richtig' : outcome === 'partial' ? '◐ Teilweise' : outcome === 'wrong' ? '✗ Falsch'
      : p.id === ownerId ? got ? 'Setzt aus · 🔥' : 'Setzt aus' : 'Keine Antwort'
    return { answer, outcome, status, got, total: points(p.score) }
  }
  const icon = { right: '✓', partial: '◐', wrong: '✗' }
  // Lower ranks collapse into this compact row when full rows would get too small to read (see fitLeaderboard).
  const more = el('li', { class: 'tv-board-more', hidden: true }, el('span', { class: 'tv-more-count' }),
    current.map(p => {
      const { outcome, status, total } = describe(p)
      return el('span', { class: `tv-more-player tv-more-${outcome}`, title: p.name, 'aria-label': `${p.name}: ${total}, ${status}` },
        face(p.avatar), score(p.score), outcome !== 'none' && el('small', { 'aria-hidden': 'true' }, icon[outcome]))
    }))
  return el('div', { class: 'tv-board' }, el('div', { class: 'tv-board-head' }, title('h2', 'Punktestand'), note),
    el('ol', { class: 'tv-list', style: `--rows: ${Math.max(1, players.length)}` }, current.map(p => {
      const oldRank = previous.findIndex(other => before(other) === before(p)) + 1
      const rank = current.findIndex(other => other.score === p.score) + 1
      const { answer, outcome, status, got, total } = describe(p)
      return el('li', { class: `tv-${outcome}`, 'data-previous-index': String(previous.indexOf(p)),
        'data-previous-rank': String(oldRank) },
        el('span', { class: 'tv-rank' }, String(rank)),
        el('strong', { title: p.name }, face(p.avatar), p.name),
        el('small', { class: 'tv-outcome' }, status,
          answer && ` · ${letters(answer.choice)}`),
        el('span', { class: 'tv-points' }, el('span', { 'aria-label': total }, score(p.score)),
          got !== 0 && el('small', { class: `tv-gain${got < 0 ? ' tv-loss' : ''}`,
            'aria-label': `${points(Math.abs(got))} ${got > 0 ? 'hinzugewonnen' : 'verloren'}` }, signed(got))))
    }), more))
}

// Keeps the single-column leaderboard readable without scrolling: rows stop shrinking at a minimum size,
// and the lowest ranks that no longer fit move into one compact row of avatars and points.
function fitLeaderboard() {
  const list = root.querySelector('.tv-board ol')
  if (!list) return
  const rows = [...list.querySelectorAll('li[data-previous-index]')]
  const more = list.querySelector('.tv-board-more')
  const chips = [...more.querySelectorAll('.tv-more-player')]
  for (let shown = rows.length; shown >= 1; shown--) {
    // A "+1" row would take the same space as the row it replaces.
    if (shown === rows.length - 1) continue
    rows.forEach((row, i) => { row.hidden = i >= shown })
    chips.forEach((chip, i) => { chip.hidden = i < shown })
    more.hidden = shown === rows.length
    more.firstChild.textContent = `+${rows.length - shown}`
    list.style.setProperty('--rows', String(shown === rows.length ? shown : shown + 1))
    if (list.scrollHeight <= list.clientHeight + 1) break
  }
}

// Marks the open-question answer rows in place, so the reveal keeps the exact question layout.
function markRevealedAnswers(options, players, results, correct) {
  const has = (value, i) => Array.isArray(value) ? value.includes(i) : value === i
  const playerById = new Map(players.map(p => [p.id, p]))
  const picks = [...results].sort((a, b) => (a.ms ?? Infinity) - (b.ms ?? Infinity))
  for (const [i, row] of [...options.children].entries()) {
    const chosen = picks.filter(result => has(result.choice, i) && playerById.has(result.playerId))
    const right = has(correct, i)
    row.classList.add(right ? 'tv-right' : 'tv-wrong')
    const box = row.querySelector('.answer-static')
    box.querySelector('small')?.remove()
    box.append(el('span', { class: 'tv-picks' },
      right && el('b', { class: 'tv-check', 'aria-label': 'Richtige Antwort' }, '✓'),
      chosen.map(result => {
        const p = playerById.get(result.playerId)
        const time = formatAnswerTime(result.ms)
        return el('span', { class: 'tv-pick', title: p.name },
          face(p.avatar), el('span', { class: 'tv-pick-name' }, p.name),
          !right && el('span', { 'aria-label': 'falsch' }, '✗'),
          time && el('time', {}, time))
      }),
      el('span', { class: 'tv-pick-more', hidden: true })))
  }
}

// Shrinks the pick chips (name+time → name → avatar → "+n") until they fit beside the answer text.
function fitRevealPicks() {
  for (const picks of root.querySelectorAll('.tv-picks')) {
    const chips = [...picks.querySelectorAll('.tv-pick')]
    const more = picks.querySelector('.tv-pick-more')
    chips.forEach(chip => { chip.hidden = false })
    more.hidden = true
    picks.style.maxWidth = ''
    const row = picks.parentElement
    const text = row.children[1]
    const style = getComputedStyle(row)
    const space = row.getBoundingClientRect().right - parseFloat(style.paddingRight) -
      text.getBoundingClientRect().right - parseFloat(style.columnGap || 0)
    picks.style.maxWidth = `${Math.max(0, space)}px`
    const fits = () => picks.scrollWidth <= Math.max(0, space) + .5
    for (const level of ['full', 'name', 'face']) {
      picks.dataset.fit = level
      if (fits()) break
    }
    for (let shown = chips.length - 1; !fits() && shown >= 0; shown--) {
      chips[shown].hidden = true
      more.hidden = false
      more.textContent = `+${chips.length - shown}`
    }
  }
}

function animateTvLeaderboard() {
  if (state?.phase !== 'reveal') { animatedReveal = null; return }
  if (view !== 'host') return
  const reveal = `${state.room}:${state.index}`
  if (animatedReveal === reveal) return
  animatedReveal = reveal
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const rows = [...root.querySelectorAll('.tv-board li[data-previous-index]')]
  const positions = rows.map(row => row.getBoundingClientRect())
  for (const [i, row] of rows.entries()) {
    if (row.hidden) continue
    const { left, top } = positions[row.dataset.previousIndex]
    const dx = left - positions[i].left
    const dy = top - positions[i].top
    if ((dx || dy) && !rows[row.dataset.previousIndex].hidden) row.animate([
      { transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0)' },
    ], { duration: 750, delay: 280, fill: 'backwards', easing: 'ease-in-out' })
    const rank = row.querySelector('.tv-rank')
    if (rank.textContent !== row.dataset.previousRank) {
      const previous = el('span', { class: 'tv-previous-rank', 'aria-hidden': 'true' }, row.dataset.previousRank)
      rank.append(previous)
      previous.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 250, delay: 750, fill: 'both' })
    }
    row.querySelector('.tv-gain')?.animate([
      { opacity: 0, transform: 'translateY(.4em)' }, { opacity: 1, transform: 'translateY(0)' },
    ], { duration: 250, fill: 'backwards', easing: 'ease-out' })
  }
}

function tvRoundView({ phase, round: r, players, index, total, timer }, options, story, controls, result) {
  const ribbon = phase !== 'story' && (r.double ? el('span', { class: 'mark double stage-ribbon' }, '2× Punkte')
    : r.hard && el('span', { class: 'mark hard stage-ribbon' }, '🔥 Extra schwer'))
  const video = r.video && phase !== 'question' ? storyVideo(r.video) : null
  const stage = caption => el('figure', { class: 'stage' },
    phase === 'story' && video ? video : el('img', { src: r.image, alt: 'Aktuelles Quizfoto' }), ribbon,
    caption && el('figcaption', {}, face(r.ownerAvatar), caption),
    // Covers the photo while the story is paused or its time is up; the clock tick below shows it at 0:00.
    phase === 'story' && el('div', { class: 'stage-stop', role: 'status', 'data-stop': true,
      hidden: timer.deadline !== null && (timer.deadline > Date.now() + clockOffset || videoPending()) }, timer.deadline === null ? 'Pause' : 'Stop'),
    phase === 'story' && video && el('button', { type: 'button', class: 'secondary replay', onclick: replayVideo,
      'data-focus': 'replay' }, '↻ Nochmal abspielen'),
    phase === 'story' && backButton())
  const frame = phase === 'story' ? '' : r.double ? ' tv-double' : r.hard ? ' tv-hard' : ''
  const screen = (...children) => [el('div', { class: `tv phase-${phase}${players.length > 8 ? ' tv-dense' : ''}${frame}` }, children),
    phase === 'question' && introLeft() > 0 && introSplash(r, false)]
  if (phase === 'story') return screen(stage(), el('div', { class: 'tv-bar' }, story, controls))

  const heading = el('div', { class: 'tv-heading' }, el('p', { class: 'eyebrow' }, `Frage ${index + 1} von ${total}`),
    marks(r.double, r.hard, r.mode === 'multi' && phase === 'question' && multiChip()))
  if (phase === 'question') {
    const pending = players.filter(p => p.id !== r.ownerId && online.has(p.id) && !r.answeredBy.includes(p.id)).length
    // Who already answered (and who sits out) would give away the owner, so this mode only shows the count.
    const secret = r.mode === 'owner'
    return screen(
      el('section', { class: 'tv-card tv-question' }, heading, title('h1', r.text), options,
        el('div', { class: 'tv-roster' },
        title('h2', `${r.answered} von ${r.answered + pending} haben geantwortet.`),
        !secret && el('small', { class: 'tv-status-key', 'aria-hidden': 'true' },
          '✓ Geantwortet · ○ Offen · – Setzt aus · × Nicht verbunden'),
        el('ul', { class: 'tv-list' }, players.map(p => {
          if (secret) return el('li', {}, el('strong', { title: p.name }, face(p.avatar), p.name))
          const answered = r.answeredBy.includes(p.id)
          const waiting = p.id !== r.ownerId && online.has(p.id) && !answered
          const label = p.id === r.ownerId ? 'Setzt aus' : answered ? 'Geantwortet' : waiting ? 'Offen' : 'Nicht verbunden'
          const icon = p.id === r.ownerId ? '–' : answered ? '✓' : waiting ? '○' : '×'
          return el('li', { class: answered ? 'tv-answered' : null },
            el('strong', { title: p.name }, face(p.avatar), p.name),
            el('small', {}, el('span', { class: 'tv-status-icon', 'aria-hidden': 'true', title: label }, icon),
              el('span', { class: 'tv-status-label' }, label)))
        }))), controls),
      stage())
  }

  markRevealedAnswers(options, players, r.results, r.correct)
  return screen(
    el('section', { class: 'tv-card tv-question tv-reveal' }, heading, title('h1', r.text), options,
      tvLeaderboard(players, r, result), controls),
    stage(`Foto von ${r.owner}`))
}

function hostLobby() {
  const ready = state.players.filter(p => online.has(p.id)).length
  const photos = state.players.reduce((sum, p) => sum + p.count, 0) + (state.guestCount ?? 0)
  return [lead(demo ? 'Demo · Lobby' : 'Spielleitung · Lobby', 'Hereinspaziert!', demo
    ? 'Oma, Opa, Lena, Mama, Papa und Onkel Ben sind mit Beispielfotos da und antworten von selbst. Über „Handy-Ansicht“ siehst du Omas Handy.'
    : 'Scannt den QR-Code oder gebt den Raumcode auf eurem Handy ein.'),
    el('div', { class: demo ? 'lobby solo' : 'lobby' },
      !demo && panel(el('div', { class: 'invite' },
        el('img', { src: qr, alt: 'QR-Code zum Beitreten', width: 164, height: 164 }),
        el('div', {}, el('p', { class: 'eyebrow' }, 'Euer Raumcode'), el('strong', { class: 'room-code' }, state.room),
          button('Einladungslink kopieren', () => run(async () => {
            await navigator.clipboard.writeText(invite(state.room))
            message = 'Einladungslink kopiert.'
          }, 'Der Link konnte nicht kopiert werden. Nutze den QR-Code oder Raumcode.'), { secondary: true })))),
      panel(el('div', { class: 'roster-head' }, title('h2', 'Wer spielt mit?'),
        el('span', { class: 'pill', 'aria-label': `${state.players.length} von ${MAX_PLAYERS} Plätzen belegt` },
          `${state.players.length}/${MAX_PLAYERS}`)),
        state.players.length ? el('ul', { class: 'roster' }, state.players.map(p => el('li', {},
          el('strong', {}, face(p.avatar), p.name), pill(!online.has(p.id) ? 'Nicht verbunden' : p.count ? photoCount(p.count) : 'Ohne Fotos'))))
          : note('Noch ist niemand im Raum.'),
        lengthChips('Erzählzeit', 'Erzählzeit pro Foto', 'story-length', STORY_OPTIONS, state.storyMs),
        lengthChips('Extrazeit', 'Extrazeit pro Person für das ganze Spiel', 'extra-length', EXTRA_OPTIONS, state.extraMs),
        button('Spiel starten', () => host.dispatch('start'), { disabled: ready < 2 || !photos }),
        ready >= 2 && !photos ? el('p', { class: 'notice' }, 'Noch keine Fotos im Spiel. Mindestens eine Person braucht ein Album mit Fotos.')
          : note(`${photoCount(photos)} im Spiel. Zum Start braucht ihr mindestens zwei Personen und ein Foto.`)))]
}

function lengthChips(name, label, action, options, selected) {
  return el('div', { class: 'story-length', role: 'group', 'aria-label': label }, el('span', {}, name),
    options.map(ms => el('button', { type: 'button', class: ms === selected ? 'chip active' : 'chip',
      'aria-pressed': String(ms === selected), 'data-focus': `${action}-${ms}`,
      onclick: () => host.dispatch(action, { ms }) }, ms ? `${ms / 1000} s` : 'Aus')))
}

function storyVideo(src) {
  if (stageVideo?.dataset.src !== src) {
    stageVideo?.pause()
    stageVideo = el('video', { src, 'data-src': src, preload: 'auto', playsinline: true, class: 'story-video' })
    // Story time can't be skipped until the video has played to the end once (or failed to load).
    const unlock = () => { if (stageVideo?.dataset.src === src && !stageVideo.dataset.done) { stageVideo.dataset.done = '1'; render() } }
    stageVideo.addEventListener('ended', unlock)
    stageVideo.addEventListener('error', unlock)
  }
  return stageVideo
}

function replayVideo() {
  if (!stageVideo) return
  stageVideo.currentTime = 0
  playVideo()
  host.dispatch('replay')
}

const videoPending = () => !!stageVideo && !stageVideo.dataset.done && state?.round?.video === stageVideo.dataset.src

function playVideo() {
  const video = stageVideo
  video?.play().catch(() => {
    video.muted = true
    return video.play()
  }).catch(console.error)
}

// The TV's video follows the host-authoritative story timer: it plays only while the timer runs.
function syncVideo() {
  if (!stageVideo) return
  const r = view === 'host' && state?.round
  if (r?.video !== stageVideo.dataset.src) {
    stageVideo.pause()
    stageVideo = null
    return
  }
  // An unfinished video keeps playing after the timer runs out; only a pause stops it.
  const running = state.phase === 'story' && state.timer.deadline !== null &&
    (state.timer.deadline > Date.now() + clockOffset || videoPending())
  if (!running) stageVideo.pause()
  else if (stageVideo.paused && !stageVideo.ended) playVideo()
}

function roundView(isHost) {
  const { phase, index, round: r } = state
  const revealed = phase !== 'question'
  const selected = r.choice !== undefined
  const multi = r.mode === 'multi'
  const intro = phase === 'question' && introLeft() > 0
  const answering = !isHost && !r.own && !revealed && !selected && !intro
  if (picks.index !== index) picks = { index, set: [] }
  const has = (value, i) => Array.isArray(value) ? value.includes(i) : value === i
  const options = el('ol', { class: `answers mode-${r.mode}` }, r.options.map((text, i) => {
    const correct = revealed && has(r.correct, i)
    const mine = has(r.choice, i) || (answering && picks.set.includes(i))
    const content = [el('span', { class: 'letter', 'aria-hidden': 'true' }, answerLetter(i)),
      el('span', {}, text), correct && el('small', {}, 'Richtig'),
      mine && !(multi && !revealed) && el('small', {}, selected ? 'Deine Wahl' : 'Ausgewählt'),
      multi && !revealed && el('span', { class: 'tick', 'aria-hidden': 'true' }, mine ? '✓' : '')]
    return el('li', { class: correct ? 'correct' : mine ? 'chosen' : null },
      !isHost && !r.own && !revealed && !intro
        ? el('button', { type: 'button', disabled: selected || Boolean(status), 'data-focus': `answer-${i}`,
          ...(multi ? { 'aria-pressed': String(mine) } : {}),
          onclick: () => {
            if (!multi) return connection.answer(index, i)
            picks.set = picks.set.includes(i) ? picks.set.filter(x => x !== i) : [...picks.set, i]
            render()
          } }, content)
        : el('div', { class: 'answer-static' }, content))
  }))
  const submit = multi && answering && button('Antwort senden', () => connection.answer(index, [...picks.set]),
    { disabled: !picks.set.length || Boolean(status) })
  const hardResult = revealed && r.hard && r.ownerPoints !== undefined && (r.ownerPoints > 0
    ? `🔥 Niemand lag richtig – ${r.owner} bekommt +${points(r.ownerPoints)}.`
    : r.ownerPoints < 0 ? `🔥 ${r.right} ${r.right === 1 ? 'lag' : 'lagen'} richtig – ${r.owner} verliert ${points(-r.ownerPoints)}.`
      : '🔥 Niemand hat geantwortet.')
  const full = r.double ? 2 : 1
  const myResult = revealed && !isHost && !r.own && r.gained !== undefined && (r.choice === undefined ? 'Keine Antwort – 0 Punkte'
    : `${r.gained ? `+${points(r.gained)}` : '0 Punkte'}${r.gained && r.gained < full ? ' – teilweise richtig' : ''}${r.gained && r.double ? ' (2×)' : ''}`)
  const result = phase === 'reveal' && (myResult || hardResult) && el('div', { class: 'round-result' },
    myResult && el('strong', {}, myResult), hardResult && el('span', {}, hardResult))
  const remaining = state.timer && Math.max(0, state.timer.deadline === null
    ? state.timer.remaining : state.timer.deadline - (Date.now() + clockOffset))
  const controls = !isHost ? null : phase === 'question'
    ? group(button('Antwort auflösen', () => host.dispatch('reveal')))
    : phase === 'reveal'
      ? group(button(r.lastOfPhoto ? 'Erzählzeit starten' : 'Nächste Frage', () => {
        if (r.lastOfPhoto) playVideo()
        host.dispatch(r.lastOfPhoto ? 'story' : 'next')
      }),
        r.lastOfPhoto && !r.video && button('Erzählzeit überspringen', () => host.dispatch('next'), { secondary: true }))
      : group(button(state.timer.deadline === null ? 'Fortsetzen' : 'Pausieren',
        () => {
          if (state.timer.deadline === null) playVideo()
          else stageVideo?.pause()
          host.dispatch(state.timer.deadline === null ? 'resume' : 'pause')
        },
        { secondary: true, disabled: remaining === 0 && state.timer.deadline !== null }),
      state.extraMs > 0 && button(r.extra ? 'Extrazeit stoppen' : r.extraLeft ? `Extrazeit +${formatTimer(r.extraLeft)}` : 'Extrazeit aufgebraucht',
        () => host.dispatch('extend'), { secondary: true, disabled: !r.extra && !r.extraLeft }),
      button('Weiter', () => host.dispatch('next'), { disabled: videoPending() }))
  const story = phase === 'story' && el('div', { class: 'story' }, title('h2', [face(r.ownerAvatar), `${r.owner} erzählt`]),
    showTimer(el('p', { class: 'timer', 'data-timer': true, role: 'timer' }), remaining),
    note(state.timer.deadline === null ? 'Pausiert' : 'Die Bühne gehört der Geschichte.'))
  if (isHost) return tvRoundView(state, options, story, controls, result)
  const banners = !revealed && (r.double || r.hard || multi) && el('div', { class: 'banners' },
    r.double && banner('double', '2×', 'Doppelte Punkte', 'Diese Frage zählt doppelt.'),
    r.hard && banner('hard', '🔥', 'Extra schwer', hardRule(r.own)),
    multi && banner('multi', '☑', ['Mehrere', el('span', { class: 'banner-long' }, ' Antworten'), ' möglich'],
      answering && 'Tippe alle richtigen an, dann „Antwort senden“.'))
  const card = panel(banners, lead(`Frage ${state.index + 1} von ${state.total}`, r.text),
      story,
      revealed && marks(r.double, r.hard, phase !== 'story' && pill(`Foto von ${r.ownerAvatar ? `${r.ownerAvatar} ` : ''}${r.owner}`)),
      r.own && !revealed && note('Das ist dein Foto. Du setzt bei dieser Frage aus.'),
      options, submit, result,
      phase === 'question' && note(`${r.answered} von ${r.eligible} haben geantwortet.`))
  if (phase !== 'story' && (r.double || r.hard)) card.classList.add(r.double ? 'frame-double' : 'frame-hard')
  return [el('div', { class: `round phase-${phase}` }, card),
    intro && introSplash(r, r.own),
    revealed && el('section', { class: 'panel score-panel' }, title('h2', 'Punktestand'), scoreTable(state.players))]
}

// Extra time started early shows as "story time + extra time"; once only extra time is left, the clock is red.
function showTimer(node, left) {
  const { extra } = state.round
  const regular = left - extra
  node.classList.toggle('extra', extra > 0 && regular <= 0)
  if (extra && regular > 0) node.replaceChildren(formatTimer(regular), el('span', { class: 'extra' }, ` + ${formatTimer(extra)}`))
  else node.textContent = formatTimer(left)
  return node
}

function formatTimer(ms) {
  const seconds = Math.ceil(ms / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

function gameView(isHost) {
  if (!state) return [lead('Mitspielen', 'Wir verbinden dich …'),
    button('Zurück zum Raumcode', () => leave('join'), { secondary: true, disabled: busy })]
  if (state.phase === 'final') return finaleView(el, state, isHost,
    demo ? button('Demo beenden', endDemo, { secondary: true }) :
    isHost ? button('Neuer Raum', () => run(() => openHostAfterFinish(), 'Der neue Raum konnte nicht geöffnet werden.'),
      { secondary: true, disabled: busy }) : button('Raum verlassen', () => leave('home'), { secondary: true, disabled: busy }))
  resetFinale()
  if (state.phase !== 'lobby') return roundView(isHost)
  if (isHost) return hostLobby()
  const ready = !demo && state.deckId === album.id
  const empty = demo || !album.photos.length
  return [lead('Mitspielen · Lobby', 'Du bist im Raum!', ready
    ? 'Dein Album ist da. Gleich geht es los.' : empty ? 'Du rätst ohne eigene Fotos mit. Gleich geht es los.' : 'Dein Album wird geteilt …'),
  panel(title('h2', 'Dein Spielalbum'), note(empty ? 'Keine eigenen Fotos.' : `${photoCount(album.photos.length)} vorbereitet.`),
    ready || empty ? pill('Bereit') : note('Dein Album wird direkt an die Spielleitung übertragen.'),
    !demo && button('Raum verlassen', () => leave('join'), { secondary: true, disabled: busy }))]
}

async function openHostAfterFinish() {
  const previous = host
  await openHost(createGame(newRoom()), true)
  previous.stop()
}

function render() {
  const focus = document.activeElement?.dataset.focus
  const tv = view === 'host' && ['question', 'reveal', 'story', 'final'].includes(state?.phase)
  const showHeader = (view !== 'home' || demo) && !(view === 'host' && state?.phase === 'story')
  root.className = tv ? 'host-mode tv-mode' : view === 'host' ? 'host-mode' : ''
  root.replaceChildren(...!showHeader ? [] : [el('header', { class: 'site-header' }, el('div', { class: 'header-inner' },
    el('div', { class: 'brand-row' },
      view !== 'home' && backButton(),
      el('a', { class: 'brand', href: '#/', 'aria-label': 'Weißt du noch? – zur Startseite' },
        el('span', { class: 'brand-icon', 'aria-hidden': 'true' }, '★'), 'Weißt du noch?')),
    demo ? el('div', { class: 'actions' }, pill('Demo'),
      button(view === 'host' ? 'Handy-Ansicht' : 'TV-Ansicht', toggleDemoPhone, { secondary: true }),
      state?.phase !== 'final' && button('Zum Ende ⏭', () => demo.finish(), { secondary: true }),
      button('Beenden', endDemo, { secondary: true })) : [
      view === 'host' && pill('Spielleitung'),
      view === 'player' && room && pill(`Raum ${room}`)]))],
  el('main', { class: view === 'host' ? 'main wide' : ['home', 'prep'].includes(view) ? 'main' : 'main narrow' },
    (message || status) && el('p', { class: 'notice', role: 'status' }, message || status),
    view === 'home' ? home() : view === 'join' ? joinForm() : view === 'prep' ? prep() :
      view === 'edit' ? editor() : gameView(view === 'host')),
  el('footer', {}, 'Ein Abend. Viele Geschichten.'))
  fitRevealPicks()
  fitLeaderboard()
  animateTvLeaderboard()
  clearTimeout(introTimer)
  const intro = introLeft()
  if (intro > 0) introTimer = setTimeout(render, intro + 20)
  syncVideo()
  if (focus) [...root.querySelectorAll('[data-focus]')].find(node => node.dataset.focus === focus)?.focus({ preventScroll: true })
}

setInterval(() => {
  if (state?.phase !== 'story' || state.timer.deadline === null) return
  const timer = root.querySelector('[data-timer]')
  if (!timer) return
  const now = Date.now() + clockOffset
  if (videoPending() && !stageVideo.paused && state.timer.deadline - now < 1500 && Number.isFinite(stageVideo.duration)) {
    host.dispatch('hold', { ms: Math.ceil((stageVideo.duration - stageVideo.currentTime) * 1000) + 1000 })
  }
  if (state.timer.deadline <= now) syncVideo()
  showTimer(timer, Math.max(0, state.timer.deadline - now))
  const pause = root.querySelector('button[data-focus="Pausieren"]')
  if (pause) pause.disabled = state.timer.deadline <= now
  const stop = root.querySelector('[data-stop]')
  if (stop) stop.hidden = state.timer.deadline > now || videoPending()
}, 250)
addEventListener('resize', () => { fitRevealPicks(); fitLeaderboard() })

async function init() {
  try {
    const [storedAlbum, storedIdentity, active] = await Promise.all([load('album'), load('identities'), load('active')])
    album = storedAlbum ? { ...storedAlbum, photos: storedAlbum.photos.map(oneQuestion) } : album
    identity = storedIdentity ?? identity
    const legacy = normalizeRoom(new URL(location.href).searchParams.get('raum') ?? '')
    const start = legacy ? `#/join/${legacy}` : location.hash && location.hash !== '#/' ? location.hash
      : active?.mode === 'host' ? '#/host' : active?.mode === 'player' && identity[active.room] ? `#/join/${active.room}` : '#/'
    history.replaceState(null, '', `${location.pathname}${start}`)
    window.addEventListener('hashchange', route)
    await route()
  } catch (error) {
    console.error(error)
    root.replaceChildren(el('main', { class: 'main narrow' },
      lead('Lokaler Speicher', 'Das Spiel kann nicht geladen werden.', 'Erlaube lokalen Speicher im Browser und lade die Seite neu.')))
  }
}

void init()
