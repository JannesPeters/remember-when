import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const app = process.env.APP_URL ?? 'http://127.0.0.1:5173/'
const executablePath = process.env.CHROME_PATH
if (!executablePath) throw new Error('Set CHROME_PATH to an installed Chrome or Chromium executable.')

const browser = await chromium.launch({ executablePath })
const errors = []
async function page(viewport) {
  const context = await browser.newContext({ viewport })
  // Only the albums made in this test take part; external media hosts stay offline.
  await context.route(url => !/^(localhost|127\.0\.0\.1|0\.peerjs\.com)$/.test(url.hostname) && /\.(json|jpe?g|mp4)$/.test(url.pathname), route => route.abort())
  const tab = await context.newPage()
  tab.on('pageerror', error => errors.push(error))
  return tab
}

const shots = process.env.SCREENSHOT_DIR
const shot = (tab, name) => shots ? tab.screenshot({ path: `${shots}/${name}.png` }) : null
const button = (tab, name) => tab.getByRole('button', { name, exact: true })
const visible = (tab, text, timeout = 15_000) => tab.getByText(text, { exact: true }).first().waitFor({ timeout })

async function fitsTv(tab) {
  const viewport = tab.viewportSize()
  for (const [width, height] of [[1920, 1080], [1440, 900], [932, 430], [844, 390]]) {
    await tab.setViewportSize({ width, height })
    const clipped = await tab.locator('.tv').evaluate(tv => {
      const bounds = tv.getBoundingClientRect()
      return [...tv.querySelectorAll('h1, h2, .stage, li, button, .timer')].find(el => {
        if (!el.getClientRects().length) return false
        const rect = el.getBoundingClientRect()
        return rect.bottom > Math.min(bounds.bottom, innerHeight) + 1 || rect.right > bounds.right + 1 ||
          rect.top < bounds.top - 1 || rect.left < bounds.left - 1
      })?.textContent ?? null
    })
    assert.equal(clipped, null, `${width}×${height}: clipped ${clipped}`)
  }
  await tab.setViewportSize(viewport)
}

async function storyTv(tab) {
  const story = tab.locator('.tv.phase-story')
  await story.waitFor()
  assert.equal(await tab.locator('.site-header').count(), 0)
  assert.equal(await button(tab, 'Zurück').count(), 1)
  await story.locator('.stage').getByRole('button', { name: 'Zurück', exact: true }).waitFor()
  await story.getByRole('timer').waitFor()
  await fitsTv(tab)
}

async function prepare(tab) {
  await tab.goto(app)
  await button(tab, 'Album vorbereiten').click()
  const jpeg = await tab.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 1600
    canvas.height = 1000
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#edc795'
    ctx.fillRect(0, 0, 1600, 1000)
    ctx.fillStyle = '#f8e6b0'
    ctx.beginPath()
    ctx.arc(1250, 240, 145, 0, Math.PI * 2)
    ctx.fill()
    for (const [fill, left, top, right] of [['#786c70', -280, 240, 1600], ['#58716e', 460, 360, 1900]]) {
      ctx.fillStyle = fill
      ctx.beginPath()
      ctx.moveTo(left, 850)
      ctx.lineTo((left + right) / 2, top)
      ctx.lineTo(right, 1030)
      ctx.closePath()
      ctx.fill()
    }
    ctx.fillStyle = '#344e49'
    ctx.fillRect(0, 820, 1600, 180)
    return canvas.toDataURL('image/jpeg').split(',')[1]
  })
  await tab.locator('input[type=file]').setInputFiles(Array.from({ length: 10 }, (_, i) => ({
    name: `foto-${i}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from(jpeg, 'base64'),
  })))
  for (let i = 0; i < 10; i++) {
    await visible(tab, `Foto ${i + 1} von 10`)
    await tab.getByLabel('Deine Frage').fill('Wo sind wir in den Ferien gelandet?')
    for (const [letter, option] of [['A', 'In den Bergen'], ['B', 'Am Meer'], ['C', 'Im Garten']]) {
      await tab.getByLabel(`Antwort ${letter}`).fill(option)
    }
    await button(tab, i < 9 ? 'Speichern und nächstes Foto' : 'Foto speichern').click()
  }
  await visible(tab, '10 vorbereitete Fotos')
  assert.equal(new URL(tab.url()).hash, '#/album')
  await tab.reload()
  await visible(tab, '10 vorbereitete Fotos')
}

async function join(tab, code, name, invite) {
  if (invite) await tab.goto(invite)
  else {
    await button(tab, 'Zum Raumcode').click()
    await tab.getByLabel('Raumcode').fill(code)
  }
  await tab.getByLabel('Dein Name').fill(name)
  await button(tab, 'Beitreten').click()
  await visible(tab, 'Bereit', 60_000)
}

try {
  const host = await page({ width: 1440, height: 900 })
  const players = await Promise.all([page({ width: 390, height: 844 }), page({ width: 390, height: 844 })])
  await host.goto(app)
  await button(host, 'Spielleitung öffnen').click()
  await visible(host, 'Hereinspaziert!')
  assert.equal(await host.getByAltText('QR-Code zum Beitreten').count(), 1)
  const code = await host.locator('.room-code').innerText()
  assert.match(code, /^[A-HJ-NP-Z2-9]{8}$/)
  assert.equal(new URL(host.url()).hash, `#/host/${code}`)
  host.once('dialog', dialog => dialog.accept())
  await button(host, 'Zurück').click()
  await visible(host, 'Der große Bildschirm')
  assert.equal(await host.locator('.notice').count(), 0, 'Leaving the host must not show a connection notice')
  await host.goBack()
  await visible(host, 'Hereinspaziert!')
  assert.equal(await host.locator('.room-code').innerText(), code)
  const storyLength = host.getByRole('group', { name: 'Erzählzeit pro Foto' })
  await storyLength.getByRole('button', { name: '60 s', exact: true }).click()
  await storyLength.locator('.chip.active', { hasText: '60 s' }).waitFor()
  await Promise.all(players.map(prepare))
  await shot(players[0], 'phone-album')
  await Promise.all(players.map((tab, i) => join(tab, code, ['Fuchs', 'Eule'][i], i === 0 ? `${app}#/join/${code}` : null)))
  const guest = await page({ width: 390, height: 844 })
  await join(guest, code, 'Elch', `${app}?raum=${code}`)
  await visible(guest, 'Du rätst ohne eigene Fotos mit. Gleich geht es los.')
  await visible(host, 'Ohne Fotos')
  await visible(host, '3/12')
  assert.equal(await host.getByText('10 Fotos', { exact: true }).count(), 2)
  await shot(host, 'host-lobby')
  await button(host, 'Spiel starten').click()
  await visible(host, 'Frage 1 von 20')
  await Promise.all(players.map(tab => visible(tab, 'Frage 1 von 20')))
  assert.equal(await host.getByAltText('Aktuelles Quizfoto').count(), 1)
  const hasAnswer = await Promise.all(players.map(tab => tab.getByRole('button', { name: /In den Bergen/ }).count()))
  assert.equal(hasAnswer[0] + hasAnswer[1], 1)
  const guesser = players[hasAnswer[0] ? 0 : 1]
  const owner = players[guesser === players[0] ? 1 : 0]
  assert.equal(await owner.getByRole('button', { name: /In den Bergen/ }).count(), 0)
  assert.equal(await guesser.locator('img').count(), 0)
  await visible(host, '0 von 2 haben geantwortet.')
  assert.equal(await host.locator('.tv-roster li').filter({ hasText: 'Offen' }).count(), 2)
  assert.equal(await host.locator('.tv-picks').count(), 0)
  await fitsTv(host)
  const answerBoxes = () => host.locator('.tv .answers li, .stage').evaluateAll(nodes => nodes.map(node => {
    const { x, y, width, height } = node.getBoundingClientRect()
    return [x, y, width, height].map(Math.round)
  }))
  const questionBoxes = await answerBoxes()
  await shot(host, 'host-question')
  await shot(guesser, 'phone-question')
  await guesser.getByRole('button', { name: /In den Bergen/ }).click()
  await visible(host, '1 von 2 haben geantwortet.')
  assert.equal(await host.locator('.tv-roster li').filter({ hasText: 'Offen' }).count(), 1)
  assert.equal(await host.locator('.tv-roster li').filter({ hasText: 'Geantwortet' }).count(), 1)
  await guesser.reload()
  await visible(guesser, 'Deine Wahl', 45_000)
  await guest.getByRole('button', { name: /Am Meer/ }).click()
  await host.locator('.answers li.tv-right .tv-check').waitFor()
  assert.deepEqual(await answerBoxes(), questionBoxes)
  assert.equal(await host.locator('.tv-board .tv-wrong').count(), 1)
  await host.locator('.tv-points [aria-label="1 Punkt"]').waitFor()
  const times = await host.locator('.tv-pick time').allTextContents()
  assert.equal(times.length, 2)
  assert.ok(times.every(time => /^\d+,\d s$/.test(time)))
  assert.equal(await button(host, 'Antwort auflösen').count(), 0)
  await host.locator('.tv-board li').first().evaluate(async row => {
    await Promise.all(row.getAnimations({ subtree: true }).map(animation => animation.finished))
  })
  await fitsTv(host)
  await visible(guesser, 'Richtig')
  await shot(host, 'host-reveal')
  await shot(guesser, 'phone-reveal')
  await button(host, 'Erzählzeit starten').click()
  await button(host, 'Pausieren').click()
  await visible(guesser, 'Pausiert')
  await guesser.locator('.site-header').waitFor()
  assert.equal(await host.locator('.tv :is(.answers, .tv-picks, .tv-board)').count(), 0)
  assert.equal(await host.getByAltText('Aktuelles Quizfoto').count(), 1)
  await storyTv(host)
  await shot(host, 'host-story-paused')
  const before = await host.getByRole('timer').innerText()
  const seconds = clock => clock.split(':').reduce((sum, part) => sum * 60 + Number(part), 0)
  assert.ok(seconds(before) > 30 && seconds(before) <= 60, `story timer should start at 60 s, got ${before}`)
  await button(host, 'Extrazeit +1:00').click()
  await visible(host, `${before} + 1:00`)
  const after = await host.getByRole('timer').innerText()
  await host.reload()
  await visible(host, 'Pausiert', 45_000)
  assert.equal(await host.getByRole('timer').innerText(), after)
  const hostUrl = host.url()
  host.once('dialog', dialog => dialog.dismiss())
  await host.getByRole('button', { name: 'Zurück' }).click()
  await host.waitForURL(hostUrl)
  await visible(host, 'Pausiert')
  host.once('dialog', dialog => dialog.accept())
  await host.locator('.stage').getByRole('button', { name: 'Zurück', exact: true }).click()
  await visible(host, 'Der große Bildschirm')
  assert.equal(new URL(host.url()).hash, '#/')
  await host.goBack()
  await host.waitForURL(hostUrl)
  await visible(host, 'Pausiert', 45_000)
  assert.equal(await host.getByRole('timer').innerText(), after)
  await guest.getByRole('button', { name: 'Zurück' }).click()
  await visible(guest, 'Der große Bildschirm')
  await guest.goBack()
  await visible(guest, 'Pausiert', 45_000)
  await guest.goForward()
  await visible(guest, 'Der große Bildschirm')
  await guest.goBack()
  await visible(guest, 'Pausiert', 45_000)
  await button(host, 'Fortsetzen').click()
  await visible(guesser, 'Die Bühne gehört der Geschichte.', 45_000)
  await button(host, 'Weiter').click()
  await host.locator('.site-header').getByRole('link', { name: /zur Startseite/ }).waitFor()

  for (let i = 2; i <= 20; i++) {
    await visible(host, `Frage ${i} von 20`)
    await button(host, 'Antwort auflösen').click()
    await button(host, 'Erzählzeit überspringen').click()
  }
  for (const tab of [host, ...players, guest]) {
    await visible(tab, 'Das waren Erinnerungen!')
    await visible(tab, '1 Punkt')
  }
  await shot(host, 'host-final-scores')
  await shot(players[0], 'phone-final-scores')
  await host.getByRole('link', { name: /zur Startseite/ }).click()
  await visible(host, 'Der große Bildschirm')
  assert.equal(new URL(host.url()).hash, '#/')
  const demo = await page({ width: 844, height: 390 })
  await demo.goto(app)
  await button(demo, 'Demo starten').click()
  await visible(demo, 'Demo · Lobby')
  await button(demo, 'Spiel starten').click()
  await visible(demo, 'Frage 1 von 12')
  assert.equal(new URL(demo.url()).hash, '#/demo')
  await button(demo, 'Handy-Ansicht').click()
  await button(demo, 'TV-Ansicht').waitFor()
  assert.equal(new URL(demo.url()).hash, '#/demo/phone')
  assert.equal(await demo.locator('img').count(), 0)
  const omaOwns = await demo.getByText('Das ist dein Foto. Du setzt bei dieser Frage aus.').count()
  if (!omaOwns) {
    const choice = demo.locator('.answers button:not([disabled])').first()
    if (await choice.count()) await choice.click()
  }
  await demo.goBack()
  await button(demo, 'Handy-Ansicht').waitFor()
  assert.equal(new URL(demo.url()).hash, '#/demo')
  assert.equal(await demo.evaluate(() => document.documentElement.scrollHeight - innerHeight), 0)
  await button(demo, 'Erzählzeit starten').click({ timeout: 15_000 })
  await storyTv(demo)
  await button(demo, 'Weiter').click()
  await button(demo, 'Handy-Ansicht').waitFor()
  for (let i = 2; i <= 12; i++) {
    await visible(demo, `Frage ${i} von 12`)
    await button(demo, 'Erzählzeit überspringen').click({ timeout: 15_000 })
  }
  await visible(demo, 'Das waren Erinnerungen!')
  await button(demo, 'Demo beenden').click()
  await visible(demo, 'Demo starten')
  assert.deepEqual(errors, [])
  console.log('Host, two phones with albums and one without completed all 20 rounds, including phone/host reload recovery, plus a full demo game.')
} finally {
  await browser.close()
}
