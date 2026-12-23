import Peer from 'peerjs'
import { everyoneAnswered, MAX_IMAGE, MAX_PHOTOS, MAX_PLAYERS, MIN_PHOTOS, REVEAL_DELAY_MS, snapshot, transition, validPhoto } from './game.js'
import { saveHost } from './storage.js'

const CHUNK = 10_000
const PULSE = 3000
const TIMEOUT = 15_000
const ROOM = /^[A-HJ-NP-Z2-9]{8}$/
const UUID = /^[a-f0-9-]{36}$/
const isId = value => typeof value === 'string' && UUID.test(value)
const peerId = room => `weiss-du-noch-v1-${room}`
const send = (connection, message) => {
  if (connection?.open) connection.send(message)
}
const supported = error => {
  console.error(error)
  return 'Verbindung unterbrochen. Neuer Versuch läuft …'
}

export const normalizeRoom = text => text.trim().toUpperCase().replace(/[\s-]/g, '')
export const validRoom = text => ROOM.test(text)
export function newRoom() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), byte => chars[byte % chars.length]).join('')
}

export function hostGame(initial, onState, onStatus) {
  let game = initial
  let stopped = false
  let queue = Promise.resolve()
  const peers = new Map()
  const pending = new Set()
  const peer = new Peer(peerId(initial.room))
  let autoReveal = null
  const update = () => {
    const broadcast = [...peers.values()]
    onState(snapshot(game), new Set(peers.keys()))
    for (const { channel, id } of broadcast) send(channel, { type: 'state', state: snapshot(game, id) })
    if (autoReveal === null && everyoneAnswered(game, new Set(peers.keys()))) {
      const { index } = game
      autoReveal = index
      setTimeout(() => serialize(async () => {
        await apply({ type: 'reveal', index })
      }).finally(() => { autoReveal = null }), REVEAL_DELAY_MS)
    }
  }
  const serialize = operation => {
    queue = queue.then(async () => {
      if (!stopped) await operation()
    }).catch(error => {
      console.error(error)
      onStatus('Aktion nicht gespeichert. Prüfe den lokalen Speicher und versuche es erneut.')
    })
    return queue
  }
  async function apply(action) {
    const next = transition(game, action)
    if (game === next) return false
    await saveHost(next, action.type === 'deck' ? action.id : null)
    game = next
    update()
    return true
  }

  function process(client, msg) {
    return serialize(async () => {
      if (!msg || typeof msg !== 'object' || client.closed) return
      const { channel } = client
      const reply = (type, extra) => send(channel, { type, ...extra })
      if (msg.type === 'heartbeat') return reply('heartbeat')
      if (msg.type === 'join' && !client.id && isId(msg.id) &&
          typeof msg.name === 'string' && msg.name.trim() && msg.name.length <= 30) {
        if (!game.players.some(p => p.id === msg.id)) await apply({ type: 'join', id: msg.id, name: msg.name.trim(), avatar: msg.avatar })
        if (!game.players.some(p => p.id === msg.id)) {
          client.denied = true
          return reply('denied', { text: game.phase === 'lobby'
            ? `Der Raum ist voll (max. ${MAX_PLAYERS} Spieler).` : 'Das Spiel läuft bereits.' })
        }
        if (client.closed) return
        client.id = msg.id
        const old = peers.get(msg.id)
        peers.set(msg.id, client)
        old?.channel.close()
        return update()
      }
      const { id } = client
      if (!id || peers.get(id) !== client) return
      if (msg.type === 'answer') return apply({ type: 'answer', id, index: msg.index, choice: msg.choice })
      if (game.phase !== 'lobby') return
      if (msg.type === 'begin' && isId(msg.deckId) && Number.isInteger(msg.count) &&
          msg.count >= MIN_PHOTOS && msg.count <= MAX_PHOTOS) {
        client.upload = { id: msg.deckId, count: msg.count, photos: [], image: '' }
        return reply('upload-next', { deckId: msg.deckId, index: 0 })
      }
      const upload = client.upload
      if (!upload || msg.deckId !== upload.id || msg.index !== upload.photos.length) return
      if (msg.type === 'chunk' && typeof msg.data === 'string' && msg.data.length <= CHUNK &&
          upload.image.length + msg.data.length <= MAX_IMAGE) {
        upload.image += msg.data
        return
      }
      if (msg.type !== 'photo' || upload.photos.length >= upload.count) return
      const photo = { id: msg.id, questions: msg.questions, image: upload.image, ...(msg.double === true ? { double: true } : {}) }
      if (!validPhoto(photo) || upload.photos.some(p => p.id === photo.id)) {
        client.upload = null
        return reply('upload-error', { text: 'Ein Foto oder eine Frage ist ungültig.' })
      }
      upload.photos.push(photo)
      upload.image = ''
      if (upload.photos.length < upload.count) return reply('upload-next', { deckId: upload.id, index: upload.photos.length })
      client.upload = null
      try {
        await apply({ type: 'deck', id, deckId: upload.id, photos: upload.photos })
      } catch (error) {
        reply('upload-error', { text: 'Das Spielalbum konnte nicht auf der Spielleitung gespeichert werden.' })
        throw error
      }
    })
  }

  // peer.destroy() in stop() emits 'disconnected' itself; a deliberate shutdown must not report status.
  const status = text => { if (!stopped) onStatus(text) }
  peer.on('open', () => status(''))
  peer.on('disconnected', () => status('Anmeldung beim Verbindungsdienst wird wiederholt …'))
  peer.on('error', error => status(error.type === 'unavailable-id'
    ? 'Dieser Raum ist schon auf einem anderen Gerät geöffnet. Schließe dort das Spiel und lade diese Seite neu.'
    : supported(error)))
  peer.on('connection', channel => {
    if (pending.size >= 32) return channel.close()
    const client = { channel, seen: Date.now() }
    pending.add(client)
    const close = () => {
      client.closed = true
      pending.delete(client)
      if (peers.get(client.id) === client) {
        peers.delete(client.id)
        if (!stopped) update()
      }
    }
    channel.on('data', msg => {
      client.seen = Date.now()
      void process(client, msg)
    })
    channel.on('close', close)
    channel.on('error', error => {
      console.error(error)
      channel.close()
      close()
    })
  })
  const pulse = setInterval(() => {
    if (peer.disconnected && !peer.destroyed) peer.reconnect()
    for (const client of pending) {
      if (Date.now() - client.seen > TIMEOUT) client.channel.close()
    }
  }, PULSE)
  update()
  return {
    dispatch: (type, data) => serialize(() => apply({ ...data, type })),
    stop() {
      stopped = true
      clearInterval(pulse)
      peer.destroy()
    },
  }
}

export function joinGame({ room, id, name, avatar, album, onState, onStatus }) {
  let peer
  let channel
  let lastSeen = Date.now()
  let stopped = false
  let denied = false
  let activeDeck
  let uploadFailed = false
  let state
  function connect() {
    if (stopped || denied || channel || !peer?.open) return
    lastSeen = Date.now()
    const connection = peer.connect(peerId(room), { reliable: true, serialization: 'json' })
    if (!connection) return
    channel = connection
    const fail = () => {
      if (channel !== connection) return
      channel = null
      activeDeck = null
      connection.close()
      if (!stopped && !denied) onStatus('Verbindung zur Spielleitung wird gesucht …')
    }
    connection.on('open', () => send(connection, { type: 'join', id, name, avatar }))
    connection.on('close', fail)
    connection.on('error', error => {
      console.error(error)
      fail()
    })
    connection.on('data', msg => {
      if (channel !== connection) return
      lastSeen = Date.now()
      if (msg.type === 'denied') {
        denied = true
        onStatus(msg.text)
        fail()
      } else if (msg.type === 'state') {
        state = msg.state
        onState(state)
        if (state.deckId === activeDeck || state.phase !== 'lobby') activeDeck = null
        if (activeDeck || uploadFailed) return
        onStatus('')
        upload()
      } else if (msg.type === 'upload-next' && activeDeck && msg.deckId === activeDeck) {
        const photo = album.photos[msg.index]
        if (!photo) return
        onStatus(`Fotos werden geteilt: ${msg.index + 1} / ${album.photos.length} …`)
        const { image, ...rest } = photo
        const base = { deckId: activeDeck, index: msg.index }
        for (let offset = 0; offset < image.length; offset += CHUNK) {
          send(connection, { ...base, type: 'chunk', data: image.slice(offset, offset + CHUNK) })
        }
        send(connection, { ...base, ...rest, type: 'photo' })
      } else if (msg.type === 'upload-error') {
        activeDeck = null
        uploadFailed = true
        onStatus(msg.text)
      }
    })
  }
  function upload() {
    if (channel?.open && state?.phase === 'lobby' && state.deckId !== album.id &&
        album.photos.length >= MIN_PHOTOS && !activeDeck && !uploadFailed) {
      activeDeck = album.id
      onStatus('Spielalbum wird geteilt …')
      send(channel, { type: 'begin', deckId: activeDeck, count: album.photos.length })
    }
  }
  function init() {
    peer = new Peer()
    peer.on('open', connect)
    peer.on('error', error => {
      console.error(error)
      if (stopped) return
      if (channel || !state) onStatus('Verbindung zur Spielleitung wird gesucht …')
      if (error.type === 'peer-unavailable') {
        const previous = channel
        channel = null
        activeDeck = null
        previous?.close()
      }
    })
  }
  init()
  const pulse = setInterval(() => {
    if (stopped || denied) return
    if (peer.destroyed) init()
    else if (peer.disconnected) peer.reconnect()
    if (channel && Date.now() - lastSeen > TIMEOUT) {
      const previous = channel
      channel = null
      activeDeck = null
      previous.close()
      onStatus('Verbindung zur Spielleitung wird gesucht …')
    }
    send(channel, { type: 'heartbeat' })
    connect()
  }, PULSE)
  return {
    answer: (index, choice) => send(channel, { type: 'answer', index, choice }),
    stop() {
      stopped = true
      clearInterval(pulse)
      peer.destroy()
    },
  }
}
