import './style.css'
import { Atlas } from './atlas'
import { missionPins } from '../systems/missions'
import { raceModes } from '../systems/remasterRaces'

type Point = { x: number; z: number }
export interface HudState extends Point {
  yaw: number; district: string; cash: number; health: number; stars: number; speed: number
  vehicle: string; hour: number; objective: string; prompt: string; station: string; target: Point | null
  missions?: (Point & { name?: string })[]
}
type Mode = 'main' | 'pause' | 'playing'
const mountain = `<svg viewBox="0 0 46 36" fill="none" aria-hidden="true"><path d="M2 29 17 5l8 13 5-8 14 22H2z" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"/><path d="m8 30 9-15 5 8 3-5m-8 9 3-5m5 5 5-8 7 12" stroke="currentColor" stroke-width="1.9"/><circle cx="36" cy="5" r="3" fill="currentColor"/></svg>`
const arrow = `<svg viewBox="0 0 22 14" fill="none" aria-hidden="true"><path d="M1 7h18m-6-6 6 6-6 6" stroke="currentColor" stroke-width="1.8"/></svg>`
const primary = (id: string, text: string) => `<button type="button" class="oz-button" data-action="${id}">${text}${arrow}</button>`
const link = (id: string, text: string) => `<button type="button" class="oz-link" data-action="${id}">${text}</button>`
const controls = [
  ['W A S D', 'Move / drive'], ['Mouse', 'Look around'], ['Shift', 'Sprint / handbrake'], ['Space', 'Jump / handbrake'],
  ['Ctrl', 'Sneak'], ['E', 'Mount / exit'], ['F', 'Interact'], ['C', 'Camera'], ['R', 'Radio station'], ['M', 'Field map'], ['Esc / P', 'Pause'],
]
const prices = [450, 700, 1100, 1600], vehicles = ['Courier', 'Wagon', 'Sprint', 'GT']
const money = (v: number) => '$' + Math.round(v).toLocaleString('en-US')
const settings: Record<string, [number, string][]> = {
  shadows: [[0, 'Off'], [1, 'On']],
  resolution: [[0, 'Auto (70–100%)'], [.4, 'Low · Fixed 40%'], [.7, 'Fixed 70%'], [.8, 'Fixed 80%'], [.9, 'Fixed 90%'], [1, 'Fixed 100%'], [1.25, 'Fixed 125%']],
  distance: [[180, '180 m'], [250, '250 m'], [350, '350 m'], [500, '500 m'], [750, '750 m']],
}
export class UI {
  private root = document.createElement('div')
  private nodes: Record<string, HTMLElement> = {}
  private atlas: Atlas
  private mode: Mode = 'main'
  private save = false
  private racing = false
  private openMap = false
  private page = 'home'
  private state?: HudState
  private settings: Record<string, number>
  private quality: string
  private timer = 0
  constructor(private callback: (action: string, value?: number | string) => void, initial: {shadows:number;resolution:number;distance:number;quality?:string}) {
    this.settings={shadows:initial.shadows,resolution:initial.resolution,distance:initial.distance}
    this.quality=initial.quality??'balanced'
    this.root.className = 'oz-ui'
    this.root.innerHTML = `
      <section class="oz-menu" data-ui="menu" aria-label="Game menu">
        <header class="oz-top"><div class="oz-brand">${mountain}<div><b>OZARK FIELDWORKS</b><small>INTERACTIVE FIELD GUIDES</small></div></div><div class="oz-eyebrow oz-issue"><i></i> ARKANSAS &nbsp;/&nbsp; VOL. 01</div></header>
        <div class="oz-body"><div data-ui="page"></div></div>
        <aside class="oz-caption"><div><small>FIELD LOCATION &nbsp;01</small><b>Bentonville, Arkansas</b></div><span class="oz-cross">⌖</span></aside>
        <footer class="oz-foot"><span class="oz-foot-label">Northwest Arkansas</span><span><b class="oz-foot-idx">36°22′ N</b>094°12′ W</span></footer>
      </section>
      <section class="oz-hud" data-ui="hud" aria-label="Field information" hidden>
        <div class="oz-task" data-ui="task"><small>FIELD OBJECTIVE</small><b data-ui="objective"></b></div>
        <div class="oz-status"><div class="oz-time" data-ui="time"></div><div class="oz-cash" data-ui="cash"></div><div class="oz-stars" data-ui="stars"></div></div>
        <div class="oz-navigation"><div class="oz-map-frame"><canvas class="oz-mini" data-ui="mini" aria-label="Local map"></canvas></div><div class="oz-locator"><b data-ui="district"></b><kbd class="oz-key">M</kbd></div><div class="oz-hp" role="meter" aria-label="Health" aria-valuemin="0" aria-valuemax="100" data-ui="meter"><i data-ui="health"></i></div></div>
        <div class="oz-readout" data-ui="readout"><div class="oz-speed"><strong data-ui="speed"></strong> <span>MPH</span></div><small data-ui="vehicle"></small><small data-ui="station"></small></div>
        <div class="oz-prompt" data-ui="prompt" hidden></div>
      </section>
      <section class="oz-atlas" data-ui="map" aria-label="Bentonville map" hidden><header><div><h2>Bentonville</h2><span class="oz-eyebrow">Regional field map &nbsp;/&nbsp; 01</span></div><button type="button" data-action="mapClose">Close map ×</button></header>
        <div class="oz-map-wrap"><canvas class="oz-full" data-ui="full" aria-label="Interactive field map. Drag to pan, click to mark a waypoint."></canvas><div class="oz-map-tools"><button type="button" data-action="zoomIn" aria-label="Zoom in">+</button><button type="button" data-action="zoomOut" aria-label="Zoom out">−</button><button type="button" data-action="locate">Locate me</button></div>
        <details class="oz-index"${innerWidth >= 980 ? ' open' : ''}><summary>Contract index <span>03</span></summary><div class="oz-index-list">${missionPins.map((p,i)=>`<button type="button" data-action="markContract" data-index="${i}"><i>0${i + 1}</i><div><b>${p.name}</b><small>${['Courier dispatch','Trail time trial','Museum operation'][i]}</small></div><em>↗</em></button>`).join('')}</div></details></div>
        <footer class="oz-legend"><div><span><b class="you">▲</b>You</span><span><b class="target">◆</b>Contract</span><span><b class="pin">◆</b>Waypoint</span></div><span>Drag to pan · Click to mark · <a class="oz-link" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a></span></footer></section>
      <section class="oz-veil" data-ui="veil" role="dialog" aria-modal="true" aria-labelledby="oz-dialog-title" hidden><div class="oz-card" data-ui="card"></div></section>
      <div class="oz-toast" data-ui="toast" role="status" hidden></div>`
    document.body.appendChild(this.root)
    for (const node of this.root.querySelectorAll<HTMLElement>('[data-ui]')) this.nodes[node.dataset.ui!] = node
    this.atlas = new Atlas(this.nodes.mini as HTMLCanvasElement, this.nodes.full as HTMLCanvasElement, text => this.toast(text))
    this.root.addEventListener('click', e => {
      const button = (e.target as Element).closest<HTMLButtonElement>('button[data-action]')
      if (!button) return
      const a = button.dataset.action!
      if (['controls', 'settings', 'home', 'confirm', 'races'].includes(a)) { this.page = a; this.showPage(); this.focus(this.nodes.page); return }
      if (a === 'zoomIn' || a === 'zoomOut') { this.atlas.scale(a === 'zoomIn' ? 1.45 : 1 / 1.45); return }
      if (a === 'locate') { this.atlas.locate(); return }
      if (a === 'markContract') { const p = missionPins[Number(button.dataset.index)]; if (p) this.atlas.markContract(p); return }
      this.callback(a, a === 'buy' ? Number(button.dataset.index) : undefined)
    })
    this.root.addEventListener('change', e => {
      const select = e.target as HTMLSelectElement, name = select.dataset.setting
      if (!name) return
      if(name==='quality'){this.quality=select.value;this.callback(name,select.value);return}
      const value = Number(select.value); this.settings[name] = value; this.callback(name, value)
    })
    this.root.addEventListener('keydown', e => {
      if (e.key === 'Escape' && this.mode !== 'playing' && this.page !== 'home') {
        e.preventDefault(); e.stopPropagation(); this.page = 'home'; this.showPage(); this.focus(this.nodes.page)
      }
    })
    this.menu('main', false)
  }
  private focus(el: HTMLElement) { el.querySelector<HTMLElement>('button:not([disabled]), select')?.focus({ preventScroll: true }) }
  private text(k: string, v: string) { if (this.nodes[k].textContent !== v) this.nodes[k].textContent = v }
  private showPage() {
    const p = this.nodes.page; p.className = this.page === 'home' ? 'oz-main' : 'oz-page'
    this.nodes.menu.querySelector<HTMLElement>('.oz-caption')!.hidden = this.page !== 'home'
    if (this.page === 'settings') {
      p.innerHTML = `<div class="oz-eyebrow oz-kicker"><i></i> Field manual / 02</div><h2>Graphics settings</h2><label class="oz-pair"><span>Graphics preset</span><select class="oz-value" data-setting="quality">${['performance','balanced','cinematic'].map(x=>`<option value="${x}"${this.quality===x?' selected':''}>${x[0].toUpperCase()+x.slice(1)}</option>`).join('')}</select></label>${Object.entries(settings).map(([name, opts], i) => `<label class="oz-pair"><span>${['Dynamic shadows', 'Render resolution', 'View distance'][i]}</span><select class="oz-value" data-setting="${name}">${opts.map(([value, label]) => `<option value="${value}"${this.settings[name] === value ? ' selected' : ''}>${label}</option>`).join('')}</select></label>`).join('')}<div class="oz-links">${link('home', '← Back')}</div>`; return
    }
    if (this.page === 'controls') {
      p.innerHTML = `<div class="oz-eyebrow oz-kicker"><i></i> Field manual / 01</div><h2>In the field</h2><div class="oz-controls">${controls.map(([key, use]) => `<div class="oz-pair"><span>${use}</span><kbd class="oz-key">${key}</kbd></div>`).join('')}</div><p class="oz-desc">Xbox: left stick moves or steers, RT accelerates, LT brakes, right stick looks, LB enters or exits, B interacts, A jumps or handbrakes, Menu pauses.</p><div class="oz-links">${link('home', '← Back')}<a class="oz-link" href="./pad-check.html" target="_blank" rel="noopener">Controller checker ↗</a></div>`; return
    }
    if (this.page === 'races') {
      p.innerHTML = `<div class="oz-eyebrow oz-kicker"><i></i> Exhibition races</div><h2>Race Bentonville</h2><p class="oz-desc">Loaner vehicles only. Race results do not change your contracts, cash, or saved game.</p><div class="oz-catalog">${raceModes.map(m=>`<button type="button" data-action="race-${m.id}" title="${m.tagline}"><strong>${m.name}</strong>${m.vehicle} →</button>`).join('')}</div><div class="oz-links">${link('home', '← Back')}</div>`; return
    }
    if (this.page === 'confirm') {
      p.innerHTML = `<div class="oz-eyebrow oz-kicker"><i></i> Field journal</div><h2>Start a new field guide?</h2><p class="oz-desc">This replaces your saved session in Bentonville.</p>${primary('new', 'Start new game')}<div class="oz-links">${link('home', '← Keep my save')}</div>`; return
    }
    const paused = this.mode === 'pause'
    p.innerHTML = `<div class="oz-eyebrow oz-kicker"><i></i>${paused ? 'Field journal / Session paused' : 'An open-world field guide'}</div>
      <h1 class="oz-wordmark"><strong>OZARK</strong><em>After Hours</em></h1>
      <p class="oz-desc">${this.racing ? 'Your field journal is unchanged while racing.' : paused ? 'Your place in Bentonville is saved.' : 'Back roads, late shifts, and open trails in Bentonville, Arkansas.'}</p>
      ${primary(paused ? 'resume' : this.save ? 'continue' : 'new', paused ? 'Resume game' : this.save ? 'Continue game' : 'Start new game')}
      <nav class="oz-links" aria-label="Field guide menu">${link('controls', 'Controls')}${link('settings', 'Settings')}${this.racing ? link('endRace', 'Leave race') : `${link('races', 'Exhibition races')}${paused ? link('quit', 'Save & quit') : this.save ? link('confirm', 'New game') : ''}`}</nav>`
  }
  menu(mode: Mode, hasSave: boolean, racing = false) {
    this.mode = mode; this.save = hasSave; this.racing = racing; this.page = 'home'; this.openMap = false
    this.nodes.menu.hidden = mode === 'playing'; this.nodes.hud.hidden = mode !== 'playing'; this.nodes.map.hidden = this.nodes.veil.hidden = true
    if (mode !== 'playing') {
      this.nodes.toast.hidden = true; this.showPage()
      if (mode === 'pause') this.focus(this.nodes.page)
    } else if (this.root.contains(document.activeElement)) (document.activeElement as HTMLElement)?.blur()
  }
  update(s: HudState) {
    this.state = s
    if (this.openMap) { this.drawMap(true); return }
    if (this.mode !== 'playing' || !this.nodes.veil.hidden) return
    const minutes = ((Math.floor(s.hour * 60) % 1440) + 1440) % 1440
    this.text('time', `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')} CT`)
    this.text('cash', money(s.cash)); this.text('district', s.district); this.text('objective', s.objective)
    this.nodes.task.hidden = !s.objective
    this.text('stars', '★'.repeat(Math.max(0, Math.min(3, Math.round(s.stars))))); this.nodes.stars.hidden = !s.stars
    this.nodes.meter.setAttribute('aria-valuenow', String(s.health)); this.nodes.health.style.transform = `scaleX(${Math.max(0, Math.min(1, s.health / 100))})`
    this.text('speed', String(Math.round(Math.abs(s.speed)))); this.text('vehicle', s.vehicle.toUpperCase())
    this.text('station', s.station.toUpperCase()); this.nodes.readout.hidden = !s.vehicle
    this.text('prompt', s.prompt); this.nodes.prompt.hidden = !s.prompt; this.drawMap(false)
  }
  private drawMap(full: boolean) {
    if (this.state) this.atlas.update({ ...this.state, missions: this.state.missions ?? missionPins }, full)
    else this.atlas.render(full)
  }
  toast(text: string) {
    window.clearTimeout(this.timer); this.text('toast', text); this.nodes.toast.hidden = !text
    this.timer = window.setTimeout(() => { this.nodes.toast.hidden = true }, 3200)
  }
  private dialog(html: string) {
    this.nodes.menu.hidden = this.nodes.hud.hidden = this.nodes.map.hidden = true; this.openMap = false
    this.nodes.veil.hidden = false; this.nodes.toast.hidden = true; this.nodes.card.innerHTML = html
    this.focus(this.nodes.card)
  }
  result(title: string, body: string, success: boolean) {
    this.dialog(`<div class="oz-eyebrow">Contract log &nbsp;/&nbsp; ${success ? 'Completed' : 'Unfinished'}</div><h2 id="oz-dialog-title"></h2><p></p>${primary(success ? 'dismiss' : 'retry', success ? 'Return to town' : 'Retry contract')}${success ? '' : `<div class="oz-links">${link('dismiss', 'Return to town')}</div>`}`)
    this.nodes.card.querySelector('h2')!.textContent = title; this.nodes.card.querySelector('p')!.textContent = body
  }
  raceResult(title: string, body: string, success: boolean) {
    this.dialog(`<div class="oz-eyebrow">Exhibition &nbsp;/&nbsp; ${success ? 'Completed' : 'Unfinished'}</div><h2 id="oz-dialog-title"></h2><p></p>${primary('endRace', 'Leave race')}`)
    this.nodes.card.querySelector('h2')!.textContent = title; this.nodes.card.querySelector('p')!.textContent = body
  }
  garage(cash: number) {
    this.dialog(`<div class="oz-eyebrow">Motor Works &nbsp;/&nbsp; Garage</div><h2 id="oz-dialog-title">The motor pool</h2><p>Purchase a set of wheels or recall one you own. Cash on hand: <strong>${money(cash)}</strong>.</p><div class="oz-catalog">${vehicles.map((v, i) => `<button type="button" data-action="buy" data-index="${i}"><strong><span>0${i + 1}</span>${v}</strong>${money(prices[i])} →</button>`).join('')}</div>${link('dismiss', '← Leave garage')}`)
  }
  map(show: boolean) {
    this.openMap = show; this.nodes.map.hidden = !show; this.nodes.hud.hidden = show || this.mode !== 'playing'
    if (show) { this.nodes.menu.hidden = this.nodes.veil.hidden = this.nodes.toast.hidden = true; this.atlas.reset(); this.drawMap(true); this.focus(this.nodes.map) }
  }
}
