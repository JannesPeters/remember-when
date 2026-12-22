// Builds a deployable "Gastbeiträge" folder from a local folder with photos, videos and gast.json.
// Usage: node scripts/guest-pack.mjs <ordner>   → writes ./guest-pack/ (gitignored, never commit it)
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { MAX_IMAGE, MAX_PHOTOS, modeOf, validQuestion } from '../src/game.js'

const source = process.argv[2]
const fail = text => { console.error(`✖ ${text}`); process.exit(1) }
if (!source) fail('Aufruf: node scripts/guest-pack.mjs <ordner mit gast.json>')
const spec = JSON.parse(readFileSync(join(source, 'gast.json'), 'utf8'))
if (typeof spec.name !== 'string' || !spec.name.trim() || spec.name.length > 30) fail('„name“ fehlt oder ist länger als 30 Zeichen.')
if (!Array.isArray(spec.photos) || !spec.photos.length || spec.photos.length > MAX_PHOTOS) fail(`1 bis ${MAX_PHOTOS} Einträge in „photos“ angeben.`)
spec.photos.forEach((photo, i) => {
  for (const key of ['image', 'video']) if (!existsSync(join(source, photo[key] ?? ''))) fail(`Foto ${i + 1}: Datei „${photo[key]}“ fehlt.`)
  if (!Array.isArray(photo.questions) || photo.questions.length !== 1 || !validQuestion(photo.questions[0]) || modeOf(photo.questions[0]) === 'owner') {
    fail(`Foto ${i + 1}: genau eine Frage angeben (z. B. drei unterschiedliche Antworten und „correct“ 0, 1 oder 2; „Wer hat dieses Foto gemacht?“ geht hier nicht).`)
  }
})

const run = (cmd, args) => execFileSync(cmd, args, { stdio: 'pipe' })
const has = cmd => { try { run('which', [cmd]); return true } catch { return false } }
if (!has('sips')) fail('Dieses Skript braucht macOS (sips und avconvert).')

const out = resolve('guest-pack')
const token = (existsSync(out) && readdirSync(out).find(name => /^[a-f0-9]{32}$/.test(name))) || randomBytes(16).toString('hex')
// Keep the Vercel link (.vercel/) so redeploys go to the same project.
for (const name of existsSync(out) ? readdirSync(out) : []) if (name !== '.vercel') rmSync(join(out, name), { recursive: true, force: true })
const dir = join(out, token)
mkdirSync(dir, { recursive: true })

const blank = '<!doctype html><meta name="robots" content="noindex, nofollow"><title></title>\n'
writeFileSync(join(out, 'index.html'), blank)
writeFileSync(join(dir, 'index.html'), blank)
writeFileSync(join(out, 'robots.txt'), 'User-agent: *\nDisallow: /\n')
writeFileSync(join(out, 'vercel.json'), `${JSON.stringify({
  headers: [{ source: '/(.*)', headers: [
    { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive, nosnippet' },
    { key: 'Access-Control-Allow-Origin', value: '*' },
    { key: 'Cache-Control', value: 'public, max-age=300' },
  ] }],
}, null, 2)}\n`)

const photos = spec.photos.map((photo, i) => {
  const image = `${i + 1}.jpg`
  const target = join(dir, image)
  let ok = false
  for (const [size, quality] of [[1280, 75], [1280, 60], [1024, 60], [800, 55], [600, 50]]) {
    run('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', String(quality), '-Z', String(size), join(source, photo.image), '--out', target])
    if (Math.ceil(statSync(target).size / 3) * 4 + 23 <= MAX_IMAGE) { ok = true; break }
  }
  if (!ok) fail(`Foto ${i + 1} lässt sich nicht klein genug speichern.`)

  const video = `${i + 1}.mp4`
  const input = join(source, photo.video)
  if (has('avconvert')) {
    console.log(`Video ${i + 1} wird auf 720p verkleinert …`)
    run('avconvert', ['--preset', 'Preset1280x720', '--source', input, '--output', join(dir, video), '--replace'])
  } else if (extname(input).toLowerCase() === '.mp4') copyFileSync(input, join(dir, video))
  else fail(`Video ${i + 1}: avconvert fehlt, bitte als MP4 (H.264) liefern.`)
  return { image, video, questions: photo.questions }
})

writeFileSync(join(dir, 'pack.json'), `${JSON.stringify({ name: spec.name.trim(), photos }, null, 2)}\n`)
const total = readdirSync(dir).reduce((sum, name) => sum + statSync(join(dir, name)).size, 0)
console.log(`✔ ${photos.length} Beiträge in ${out} (${(total / 1e6).toFixed(1)} MB)`)
if (total > 95e6) console.warn('⚠ Über 95 MB: Vercel Hobby erlaubt beim CLI-Upload höchstens 100 MB. Videos kürzen.')
console.log(`Adresse für das Secret GUEST_PACK_URL: https://<dein-projekt>.vercel.app/${token}/pack.json`)
