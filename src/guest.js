import { MAX_IMAGE, STORY_MS } from './game.js'

// Optional "Gastbeiträge": photos with questions and a story video from someone who is not playing.
// The pack lives on a separate static host; VITE_GUEST_PACK can point a build at another one.
const PACK = import.meta.env.VITE_GUEST_PACK || 'https://rw-media-k7q3.vercel.app/01755624d193e97f9a3cb9aa2ce0ca52/pack.json'
// Every new host game loads the pack. The normal demo never does; the preview demo below always does.
export const GUEST_ENABLED = true
const PREVIEW = '6ca9e178ba1f9c5e4b33d3a3ea10ffd0aad5711dd98661832de63da9aaf0f7e6'

export async function isPreview(code) {
  if (!code || !crypto.subtle) return false
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code))
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('') === PREVIEW
}

const base64 = buffer => {
  const bytes = new Uint8Array(buffer)
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(text)
}

const videoLength = src => new Promise(resolve => {
  const video = document.createElement('video')
  const done = ms => {
    video.removeAttribute('src')
    resolve(ms)
  }
  video.preload = 'metadata'
  video.onloadedmetadata = () => done(Number.isFinite(video.duration) && video.duration > 0
    ? Math.min(600_000, (Math.ceil(video.duration) + 1) * 1000) : STORY_MS)
  video.onerror = () => done(null)
  setTimeout(() => done(STORY_MS), 15_000)
  video.src = src
})

export async function loadGuest(pack = PACK) {
  if (!pack) return null
  const url = new URL(pack, location.href)
  const response = await fetch(url, { cache: 'no-cache' })
  if (!response.ok) throw new Error(`Gastbeiträge nicht erreichbar (${response.status})`)
  const data = await response.json()
  const photos = await Promise.all(data.photos.map(async (photo, i) => {
    const image = await fetch(new URL(photo.image, url))
    if (!image.ok) throw new Error(`Gastfoto ${i + 1} fehlt`)
    const video = new URL(photo.video, url).href
    const storyMs = await videoLength(video)
    if (storyMs === null) throw new Error(`Gastvideo ${i + 1} fehlt`)
    const dataUrl = `data:image/jpeg;base64,${base64(await image.arrayBuffer())}`
    if (dataUrl.length > MAX_IMAGE) throw new Error(`Gastfoto ${i + 1} ist zu groß`)
    return { id: `g${i + 1}`, image: dataUrl, questions: photo.questions, video, storyMs }
  }))
  return { name: data.name, photos }
}
