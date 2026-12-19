import { MAX_IMAGE } from './game.js'

const database = new Promise((resolve, reject) => {
  const request = indexedDB.open('weiss-du-noch', 1)
  request.onupgradeneeded = () => request.result.createObjectStore('local')
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(request.error)
})

async function transaction(mode, operation) {
  const db = await database
  return new Promise((resolve, reject) => {
    const tx = db.transaction('local', mode)
    const request = operation(tx.objectStore('local'))
    tx.oncomplete = () => resolve(request.result)
    tx.onabort = () => reject(tx.error)
  })
}

export const load = key => transaction('readonly', store => store.get(key))
export const save = (key, value) => transaction('readwrite', store => store.put(value, key))

export function saveHost(game, deckOwner) {
  const { room, players } = game
  return transaction('readwrite', store => {
    if (deckOwner) store.put(players.find(p => p.id === deckOwner).photos, `deck:${room}:${deckOwner}`)
    return store.put({ ...game, players: players.map(({ photos, ...player }) => player) }, 'host')
  })
}

export async function loadHost() {
  const game = await load('host')
  if (!game) return null
  const players = await Promise.all(game.players.map(async player => {
    const photos = player.deckId ? await load(`deck:${game.room}:${player.id}`) : []
    if (!photos) throw new Error('Ein Spielalbum fehlt.')
    return { ...player, photos }
  }))
  return { ...game, players }
}

export async function compress(file) {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  try {
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { alpha: false })
    for (const size of [1280, 1024, 800, 600]) {
      const scale = Math.min(1, size / Math.max(bitmap.width, bitmap.height))
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      const jpeg = canvas.toDataURL('image/jpeg', .76)
      if (jpeg.startsWith('data:image/jpeg;base64,') && jpeg.length <= MAX_IMAGE) return jpeg
    }
    throw new Error('Das Foto ist zu groß.')
  } finally {
    bitmap.close()
  }
}
