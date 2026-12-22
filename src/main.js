import QRCode from 'qrcode'
import { createGame, MAX_PHOTOS, validPhoto, validQuestion } from './game.js'
import { compress, load, loadHost, save, saveHost } from './storage.js'
import { DEMO_PHONE, demoGame } from './demo.js'
import { hostGame, joinGame, newRoom, normalizeRoom, validRoom } from './network.js'
import '@fontsource-variable/fredoka'
import '@fontsource-variable/nunito'
import heroArt from './hero.svg'
import './style.css'

const root = document.querySelector('#app')
const url = new URL(location.href)
let room = normalizeRoom(url.searchParams.get('raum') ?? '')
let view = room ? 'join' : 'home'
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
let joinRoom = room
let demo = null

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
const pill = text => el('span', { class: 'pill' }, text)
const label = (name, input) => el('label', { class: 'field' }, el('span', {}, name), input)
const lead = (eyebrow, heading, text) => el('div', { class: 'lead' },
  el('p', { class: 'eyebrow' }, eyebrow), title('h1', heading), text && note(text))
const go = target => {
  message = ''
  view = target
  render()
  window.scrollTo(0, 0)
}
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

const invite = code => {
  const link = new URL(location.pathname, location.origin)
  link.searchParams.set('raum', code)
  return link.href
}

async function openHost(game, creating = false) {
  qr = await QRCode.toDataURL(invite(game.room), { width: 260, margin: 2, errorCorrectionLevel: 'M' })
  if (creating) await saveHost(game)
  await save('active', { mode: 'host' })
  view = 'host'
  status = 'Raum wird geöffnet …'
  host = hostGame(game, receive, setStatus)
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
    const nextIdentity = { ...identity, [code]: { room: code, id: identity[code]?.id ?? crypto.randomUUID(), name } }
    await save('identities', nextIdentity)
    await save('active', { mode: 'player', room: code })
    identity = nextIdentity
    room = code
    history.replaceState(null, '', invite(code))
    openPlayer(identity[code])
  }, 'Beitritt konnte nicht gespeichert werden. Prüfe den lokalen Speicher.')
}

function leave(target) {
  return run(async () => {
    await save('active', null)
    connection?.stop()
    host?.stop()
    connection = host = demo = null
    state = null
    status = ''
    go(target)
  }, 'Das Spiel konnte nicht geschlossen werden. Prüfe den lokalen Speicher.')
}

function startDemo() {
  message = status = ''
  room = null
  demo = demoGame(receive)
  host = connection = demo
  go('host')
}

function toggleDemoPhone() {
  const phone = view === 'host'
  view = phone ? 'player' : 'host'
  demo.view(phone ? DEMO_PHONE : null)
  window.scrollTo(0, 0)
}

function endDemo() {
  demo.stop()
  demo = host = connection = state = null
  go('home')
}

function startHost() {
  return run(async () => {
    const game = await loadHost()
    await openHost(game ?? createGame(newRoom()), !game)
  }, 'Der Raum konnte nicht geöffnet werden. Prüfe den lokalen Speicher und lade die Seite neu.')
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

function joinForm() {
  return [lead('Mitspielen', 'Komm dazu', 'Den Raumcode findest du auf dem Bildschirm der Spielleitung.'),
    panel(el('form', { onsubmit: join, class: 'form' },
      label('Dein Name', el('input', { name: 'name', required: true, maxlength: 30, autocomplete: 'given-name',
        value: joinName || identity[joinRoom]?.name || '', oninput: event => { joinName = event.target.value } })),
      label('Raumcode', el('input', { class: 'code-input', name: 'room', required: true, maxlength: 12, value: joinRoom,
        autocapitalize: 'characters', autocomplete: 'off', spellcheck: 'false', oninput: event => { joinRoom = event.target.value } })),
      el('button', { class: 'primary', disabled: busy }, 'Beitreten')),
    note(album.photos.length ? `${photoCount(album.photos.length)} vorbereitet.` : 'Keine eigenen Fotos? Kein Problem, du kannst trotzdem mitraten.'),
    button('Zum Fotoalbum', () => go('prep'), { secondary: true }))]
}

function blankQuestion() {
  return { text: '', options: ['', '', ''], correct: 0 }
}

async function addFiles(event) {
  const files = [...event.target.files].slice(0, MAX_PHOTOS - album.photos.length)
  if (!files.length) return
  await run(async () => {
    let failures = 0
    const next = []
    for (const file of files) {
      try {
        next.push({ id: crypto.randomUUID(), image: await compress(file), questions: [blankQuestion()] })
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
  return [lead('Vorbereiten', 'Dein Fotoalbum', 'Schreibe pro Foto ein bis drei Fragen mit je drei Antworten. Deine Familie sieht die Fotos erst im Spiel.'),
    panel(title('h2', `${album.photos.length} vorbereitete Fotos`),
      note(album.photos.length ? 'Wenn du beitrittst, wird das Album direkt an die Spielleitung übertragen.'
        : 'Noch keine Fotos. Du kannst auch ohne eigene Fotos mitspielen.'),
      el('label', { class: 'upload secondary' }, 'Fotos auswählen', el('input', { type: 'file', accept: 'image/*',
        multiple: true, disabled: busy || album.photos.length >= MAX_PHOTOS, onchange: addFiles })),
      button('Zum Raumcode', () => go('join'), { secondary: true })),
    el('div', { class: 'album-grid' }, album.photos.map((photo, i) =>
      el('article', { class: 'panel thumbnail' },
        el('img', { src: photo.image, alt: `Albumfoto ${i + 1}`, loading: 'lazy' }),
        title('h3', `Foto ${i + 1}`),
        group(button('Bearbeiten', () => { drafts = [structuredClone(photo)]; editing = 0; go('edit') }, { secondary: true }),
          button('Entfernen', () => run(() => saveAlbum(album.photos.filter(p => p.id !== photo.id)),
            'Foto konnte nicht entfernt werden.'), { secondary: true, disabled: busy })))))]
}

function editor() {
  const photo = drafts[editing]
  return [lead('Fotoalbum', 'Fragen zum Foto', drafts.length > 1 ? `Foto ${editing + 1} von ${drafts.length}` :
    'Markiere für jede Frage genau eine richtige Antwort.'),
    el('img', { class: 'edit-photo', src: photo.image, alt: 'Ausgewähltes Albumfoto' }),
    el('form', { class: 'form', inert: busy, onsubmit: event => {
      event.preventDefault()
      if (!photo.questions.every(validQuestion) || !validPhoto(photo)) {
        message = 'Gib für jede Frage drei unterschiedliche Antworten und eine richtige Antwort an.'
        return render()
      }
      void run(async () => {
        const index = album.photos.findIndex(item => item.id === photo.id)
        const photos = [...album.photos]
        if (index === -1) photos.push(photo)
        else photos[index] = photo
        await saveAlbum(photos)
        if (++editing >= drafts.length) go('prep')
        else window.scrollTo(0, 0)
      }, 'Foto und Fragen konnten nicht gespeichert werden.')
    } },
    photo.questions.map((q, index) => panel(title('h2', `Frage ${index + 1}`),
      label('Deine Frage', el('input', { required: true, maxlength: 160, value: q.text,
        oninput: event => { q.text = event.target.value } })),
      ...q.options.map((option, i) => el('div', { class: 'option-row' },
        label(`Antwort ${String.fromCharCode(65 + i)}`, el('input', { required: true, maxlength: 160, value: option,
          oninput: event => { q.options[i] = event.target.value } })),
        el('label', { class: 'radio' }, el('input', { type: 'radio', name: `correct-${index}`, checked: q.correct === i,
          onchange: () => { q.correct = i } }), 'Richtig'))),
      index > 0 && button('Frage entfernen', () => { photo.questions.splice(index, 1); render() }, { secondary: true }))),
    group(el('button', { class: 'primary', disabled: busy },
      editing + 1 < drafts.length ? 'Speichern und nächstes Foto' : 'Foto speichern'),
    photo.questions.length < 3 && button('Frage hinzufügen', () => {
      photo.questions.push(blankQuestion())
      render()
    }, { secondary: true }),
    button('Zurück zum Album', () => go('prep'), { secondary: true })))]
}

function scoreTable(players) {
  const sorted = [...players].sort((a, b) => b.score - a.score)
  return el('ol', { class: 'scores' }, sorted.map(p => el('li', {},
    el('span', { class: 'rank' }, String(sorted.findIndex(x => x.score === p.score) + 1)),
    el('strong', {}, p.name), el('span', { class: 'points' }, `${p.score} ${p.score === 1 ? 'Punkt' : 'Punkte'}`))))
}

function hostLobby() {
  const ready = state.players.filter(p => online.has(p.id)).length
  const photos = state.players.reduce((sum, p) => sum + p.count, 0)
  return [lead(demo ? 'Demo · Lobby' : 'Spielleitung · Lobby', 'Hereinspaziert!', demo
    ? 'Oma, Opa und Lena sind mit Beispielfotos da und antworten von selbst. Über „Handy-Ansicht“ siehst du Omas Handy.'
    : 'Scannt den QR-Code oder gebt den Raumcode auf eurem Handy ein.'),
    el('div', { class: demo ? 'lobby solo' : 'lobby' },
      !demo && panel(el('div', { class: 'invite' },
        el('img', { src: qr, alt: 'QR-Code zum Beitreten', width: 164, height: 164 }),
        el('div', {}, el('p', { class: 'eyebrow' }, 'Euer Raumcode'), el('strong', { class: 'room-code' }, state.room),
          button('Einladungslink kopieren', () => run(async () => {
            await navigator.clipboard.writeText(invite(state.room))
            message = 'Einladungslink kopiert.'
          }, 'Der Link konnte nicht kopiert werden. Nutze den QR-Code oder Raumcode.'), { secondary: true })))),
      panel(title('h2', 'Wer spielt mit?'),
        state.players.length ? el('ul', { class: 'roster' }, state.players.map(p => el('li', {},
          el('strong', {}, p.name), pill(!online.has(p.id) ? 'Nicht verbunden' : p.count ? photoCount(p.count) : 'Ohne Fotos'))))
          : note('Noch ist niemand im Raum.'),
        button('Spiel starten', () => host.dispatch('start'), { disabled: ready < 2 || !photos }),
        ready >= 2 && !photos ? el('p', { class: 'notice' }, 'Noch keine Fotos im Spiel. Mindestens eine Person braucht ein Album mit Fotos.')
          : note(`${photoCount(photos)} im Spiel. Zum Start braucht ihr mindestens zwei Personen und ein Foto.`)))]
}

function roundView(isHost) {
  const { phase, index, round: r } = state
  const revealed = phase !== 'question'
  const selected = r.choice !== undefined
  const options = el('ol', { class: 'answers' }, r.options.map((text, i) => {
    const correct = revealed && r.correct === i
    const content = [el('span', { class: 'letter', 'aria-hidden': 'true' }, String.fromCharCode(65 + i)),
      el('span', {}, text), correct && el('small', {}, 'Richtig'), r.choice === i && el('small', {}, 'Deine Wahl')]
    return el('li', { class: correct ? 'correct' : r.choice === i ? 'chosen' : null },
      !isHost && !r.own && !revealed
        ? el('button', { type: 'button', disabled: selected || Boolean(status), 'data-focus': `answer-${i}`,
          onclick: () => connection.answer(index, i) }, content)
        : el('div', { class: 'answer-static' }, content))
  }))
  const remaining = state.timer && Math.max(0, state.timer.deadline === null
    ? state.timer.remaining : state.timer.deadline - (Date.now() + clockOffset))
  const controls = !isHost ? null : phase === 'question'
    ? group(button('Antwort auflösen', () => host.dispatch('reveal')))
    : phase === 'reveal'
      ? group(button(r.lastOfPhoto ? 'Erzählzeit starten' : 'Nächste Frage', () => host.dispatch(r.lastOfPhoto ? 'story' : 'next')),
        r.lastOfPhoto && button('Erzählzeit überspringen', () => host.dispatch('next'), { secondary: true }))
      : group(button(state.timer.deadline === null ? 'Fortsetzen' : 'Pausieren',
        () => host.dispatch(state.timer.deadline === null ? 'resume' : 'pause'),
        { secondary: true, disabled: remaining === 0 && state.timer.deadline !== null }),
      button('+30 Sekunden', () => host.dispatch('extend'), { secondary: true }),
      button('Weiter', () => host.dispatch('next')))
  return [el('div', { class: `round phase-${phase}${isHost ? ' host-round' : ''}` },
    isHost && el('figure', { class: 'photo-frame' }, el('img', { src: r.image, alt: 'Aktuelles Quizfoto' }),
      revealed && el('figcaption', {}, `Dieses Foto gehört ${r.owner}.`)),
    panel(lead(`Frage ${state.index + 1} von ${state.total}`, r.text),
      phase === 'story' && el('div', { class: 'story' }, title('h2', `${r.owner} erzählt`),
        el('p', { class: 'timer', 'data-timer': true, role: 'timer' }, formatTimer(remaining)),
        note(state.timer.deadline === null ? 'Pausiert' : 'Die Bühne gehört der Geschichte.')),
      !isHost && revealed && phase !== 'story' && pill(`Foto von ${r.owner}`),
      !isHost && r.own && !revealed && note('Das ist dein Foto. Du setzt bei dieser Frage aus.'),
      options,
      phase === 'question' && note(`${r.answered} von ${r.eligible} haben geantwortet.`),
      controls)),
    revealed && el('section', { class: 'panel score-panel' }, title('h2', 'Punktestand'), scoreTable(state.players))]
}

function formatTimer(ms) {
  const seconds = Math.ceil(ms / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

function gameView(isHost) {
  if (!state) return [lead('Mitspielen', 'Wir verbinden dich …'),
    button('Zurück zum Raumcode', () => leave('join'), { secondary: true, disabled: busy })]
  if (state.phase === 'final') return [lead('Spielende', 'Das waren Erinnerungen!', 'Danke fürs Raten und Erzählen.'),
    panel(title('h2', 'Endstand'), scoreTable(state.players)),
    demo ? button('Demo beenden', endDemo, { secondary: true }) :
    isHost ? button('Neuer Raum', () => run(() => openHostAfterFinish(), 'Der neue Raum konnte nicht geöffnet werden.'),
      { secondary: true, disabled: busy }) : button('Raum verlassen', () => leave('home'), { secondary: true, disabled: busy })]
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
  root.replaceChildren(el('header', { class: 'site-header' }, el('div', { class: 'header-inner' },
    el('span', { class: 'brand' }, el('span', { class: 'brand-icon', 'aria-hidden': 'true' }, '★'), 'Weißt du noch?'),
    ['join', 'prep'].includes(view) && button('Startseite', () => go('home'), { secondary: true }),
    demo ? el('div', { class: 'actions' }, pill('Demo'),
      button(view === 'host' ? 'Handy-Ansicht' : 'TV-Ansicht', toggleDemoPhone, { secondary: true }),
      button('Beenden', endDemo, { secondary: true })) : [
      view === 'host' && pill('Spielleitung'),
      view === 'player' && room && pill(`Raum ${room}`)])),
  el('main', { class: view === 'host' ? 'main wide' : ['home', 'prep'].includes(view) ? 'main' : 'main narrow' },
    (message || status) && el('p', { class: 'notice', role: 'status' }, message || status),
    view === 'home' ? home() : view === 'join' ? joinForm() : view === 'prep' ? prep() :
      view === 'edit' ? editor() : gameView(view === 'host')),
  el('footer', {}, 'Ein Abend. Viele Geschichten.'))
  if (focus) [...root.querySelectorAll('[data-focus]')].find(node => node.dataset.focus === focus)?.focus({ preventScroll: true })
}

setInterval(() => {
  if (state?.phase !== 'story' || state.timer.deadline === null) return
  const timer = root.querySelector('[data-timer]')
  if (!timer) return
  const now = Date.now() + clockOffset
  timer.textContent = formatTimer(Math.max(0, state.timer.deadline - now))
  const pause = root.querySelector('button[data-focus="Pausieren"]')
  if (pause) pause.disabled = state.timer.deadline <= now
}, 250)

async function init() {
  try {
    const [storedAlbum, storedIdentity, active] = await Promise.all([load('album'), load('identities'), load('active')])
    album = storedAlbum ?? album
    identity = storedIdentity ?? identity
    if (!room && active?.mode === 'host') await startHost()
    if (active?.mode === 'player' && (!room || room === active.room) && identity[active.room]) {
      room = active.room
      joinRoom = room
      openPlayer(identity[room])
    }
    render()
  } catch (error) {
    console.error(error)
    root.replaceChildren(el('main', { class: 'main narrow' },
      lead('Lokaler Speicher', 'Das Spiel kann nicht geladen werden.', 'Erlaube lokalen Speicher im Browser und lade die Seite neu.')))
  }
}

void init()
