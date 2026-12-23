import './finale.css'

const COLORS = ['#fcc531', '#e5383b', '#4fc08a', '#fff8ec']
const AVATAR = ['#e5383b', '#7a8aa8', '#2f8a5f', '#c88f0e', '#7c5cc4', '#d0607a']
let startedAt = null
let scrolled = 0

export const points = n => `${String(n).replace('.', ',').replace('-', '−')} ${Math.abs(n) === 1 ? 'Punkt' : 'Punkte'}`

// Animated end screen. Animations are offset by the time already elapsed, so re-renders don't restart them.
export function finaleView(el, state, isHost, actions, avatar = p => p.avatar ? el('span', { class: 'avatar emoji' }, p.avatar) : el('span', { class: 'avatar', style: `--a:${AVATAR[state.players.indexOf(p) % AVATAR.length]}` }, p.name.trim()[0]?.toUpperCase() ?? '?')) {
  startedAt ??= performance.now()
  const elapsed = Math.round(performance.now() - startedAt)
  const sorted = [...state.players].sort((a, b) => b.score - a.score)
  const rank = p => sorted.findIndex(x => x.score === p.score) + 1
  const top = sorted.slice(0, 3)
  const rest = sorted.slice(3)
  const { facts = [], images = [] } = state.finale ?? {}
  const step = (player, place) => player && el('div', { class: `place p${place}` },
    place === 1 && el('span', { class: 'crown', 'aria-hidden': 'true' }, '👑'),
    avatar(player), el('strong', { class: 'name' }, player.name), el('span', { class: 'pts' }, points(player.score)),
    el('span', { class: 'bar' }, String(rank(player))))
  const order = top.length === 1 ? [[top[0], 1]] : top.length === 2 ? [[top[1], 2], [top[0], 1]] : [[top[1], 2], [top[0], 1], [top[2], 3]]
  const tiles = images.length ? Array.from({ length: Math.max(16, images.length) }, (_, i) => images[i % images.length]) : []
  return el('section', { class: `finale${isHost ? ' finale-tv' : ''}`, style: `--t:-${elapsed}ms` },
    tiles.length > 0 && el('div', { class: 'wall', 'aria-hidden': 'true' }, [0, 1, 2].map(row => el('div', { class: 'row' },
      [...tiles, ...tiles].map((_, i) => el('img', { src: tiles[(i + row * 5) % tiles.length], alt: '', style: `--r:${((i + row) % 5 - 2) * 3}deg` }))))),
    el('div', { class: 'confetti', 'aria-hidden': 'true' }, Array.from({ length: 40 }, (_, i) => el('i', {
      style: `left:${(i * 37) % 100}%;background:${COLORS[i % 4]};--dur:${4 + (i * 13 % 40) / 10}s;--d:${2 + (i * 7 % 50) / 10}s`,
    }))),
    el('header', { class: 'finale-head' }, el('span', { class: 'eyebrow' }, 'Spielende'), el('h1', {}, 'Das waren Erinnerungen!')),
    el('div', { class: `finale-main${facts.length ? '' : ' solo'}` },
      el('section', { class: 'panel podium-card' }, el('div', { class: 'podium', 'aria-label': 'Siegertreppchen' },
        order.map(([p, place]) => step(p, place)))),
      facts.length > 0 && el('section', { class: 'panel facts' }, el('h2', {}, 'Wusstet ihr schon?'), factList(el, facts, isHost))),
    el('div', { class: 'finale-foot' },
      rest.length > 0 && el('ol', { class: 'others', 'aria-label': 'Weitere Plätze' }, rest.map(p => el('li', {},
        el('span', { class: 'rank' }, String(rank(p))), el('strong', {}, p.avatar ? `${p.avatar} ${p.name}` : p.name), el('span', {}, points(p.score))))),
      actions))
}

const fact = (el, f, i, copy) => el('div', { class: 'fact', style: `--i:${i}`, 'aria-hidden': copy ? 'true' : null },
  el('span', { class: 'ico', 'aria-hidden': 'true' }, f.icon),
  el('div', {}, el('b', {}, f.title), el('span', {}, f.text)),
  f.image && el('img', { class: 'thumb', src: f.image, alt: '' }))

// Facts beyond the box scroll: the TV loops them slowly (nobody can scroll a TV), phones show four and scroll by touch.
function factList(el, facts, isHost) {
  const track = el('div', { class: 'fact-track' }, facts.map((f, i) => fact(el, f, i)))
  const hint = () => list.classList.toggle('more', list.scrollTop + list.clientHeight < list.scrollHeight - 1)
  const list = el('div', { class: 'fact-list', onscroll: () => { scrolled = list.scrollTop; hint() } }, track)
  const measure = () => {
    if (!list.isConnected) return observer.disconnect()
    if (list.classList.contains('loop')) return
    if (!isHost) {
      const fourth = track.children[3]
      list.style.maxHeight = facts.length > 4 && fourth ? `${fourth.offsetTop + fourth.offsetHeight}px` : ''
      list.scrollTop = scrolled
    }
    if (list.scrollHeight > list.clientHeight + 1 && isHost && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      track.append(...facts.map((f, i) => fact(el, f, i, true)))
      list.style.setProperty('--n', facts.length)
      list.classList.add('loop')
    } else hint()
  }
  const observer = new ResizeObserver(measure)
  observer.observe(list)
  return list
}

export const resetFinale = () => { startedAt = null; scrolled = 0 }
