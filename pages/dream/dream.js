const journal = require('../../utils/dreams.js')
const theme = require('../../utils/theme.js')
const store = require('../../utils/store.js')
const app = getApp()
const PAGE_SIZE = 18
const POSITIONS = [
  'left:13%;top:32%', 'left:76%;top:17%', 'left:88%;top:63%'
]
const EMPTY = { composeShow: false, panel: '', panelTitle: '', draft: '', tagText: '', editId: '', selected: null, chosenLetter: null, formError: '' }
function notify(title) { wx.showToast({ title, icon: 'none' }) }
function reason(err) {
  if (err && err.message && /[\u4e00-\u9fa5]/.test(err.message)) return err.message
  return '未能读写记录，请检查设备可用空间'
}
function typeLabel(key) { return journal.TYPES.find(t => t.key === key).label }
function itemId(e) { return e.currentTarget.dataset.id }
function decoratedRows(filtered) {
  let previous = ''
  return filtered.map(row => {
    const key = row.dateKey.slice(0, 7)
    const heading = key !== previous ? key.slice(0, 4) + ' 年 ' + Number(key.slice(5)) + ' 月' : ''
    previous = key
    // Only dates, types and pin state go to the shelf.
    return {
      id: row.id, type: row.type, label: typeLabel(row.type), heading,
      day: row.dateKey.slice(-2), pinned: !!row.pinnedAt,
      title: journal.prettyDate(row.dateKey) + '，' + typeLabel(row.type) + (row.pinnedAt ? '，已挂到岛上' : '') + '，打开梦瓶'
    }
  })
}
function decorateMail(rows, now) {
  const arrived = rows.filter(x => x.unlockAt <= now).sort((a, b) => Number(!!a.readAt) - Number(!!b.readAt) || b.unlockAt - a.unlockAt)
  const pending = rows.filter(x => x.unlockAt > now)
  // 未打开前只传日期和状态到视图，信件内容不会出现在列表或搜索里。
  return arrived.concat(pending).map(r => {
    const locked = now < r.unlockAt
    const stamp = journal.when(r.unlockAt)
    return {
      id: r.id, state: locked ? 'sealed' : r.readAt ? 'seen' : 'fresh',
      symbol: locked ? '✧' : '✦',
      title: locked ? '寄往未来 · 已封存' : r.readAt ? '重读这封信' : '有一封信到了',
      date: stamp + (locked ? ' 拆封' : ' 抵达')
    }
  })
}

Page({
  data: {
    navTop: 20, isDay: false, shelf: 'journal', unread: 0, inboxTitle: '未来信箱', heroLine: '',
    types: journal.TYPES, occasions: journal.OCCASIONS, dreamCount: 0, letterCount: 0,
    skyStars: [], rows: [], mail: [], moreCount: 0, months: 0, breakdown: [], allWords: [],
    searchOpen: false, query: '', exact: false, filterType: '',
    dateKey: '', dateLabel: '', today: '', tomorrow: '', customDay: '', customLabel: '', mood: 'hazy',
    occasion: 'tomorrow', unlockLabel: '', ...EMPTY
  },

  onLoad() {
    this._limit = PAGE_SIZE
    this._rows = []
    this._active = false
    this._ready = false
    this._dirty = false
    this.setData({ navTop: (app && app.globalData && app.globalData.statusBarHeight) || 20 })
  },
  syncTheme() {
    const isDay = theme.resolve(store.getRecords(), Date.now()).mode === 'day'
    this.setData({ isDay })
    try {
      wx.setTabBarStyle({
        backgroundColor: isDay ? '#f5eee4' : '#080e1c',
        color: isDay ? '#8a97a8' : '#5f6f8f', selectedColor: isDay ? '#c08a3e' : '#f0c987',
        borderStyle: isDay ? 'white' : 'black'
      })
    } catch (_) {}
  },
  onShow() {
    this._active = true
    this.syncTheme()
    this.refresh()
    if (this._ready) this.drawArt()
    const action = wx.getStorageSync('dream_action')
    if (action) {
      wx.removeStorageSync('dream_action')
      if (action === 'write') this.writeDream()
      if (action === 'letter') this.writeLetter()
      if (action === 'inbox') this.toLetters()
    }
    this.syncBar()
  },
  onReady() { this._ready = true; this.drawArt() },
  onResize() { this.drawArt() },
  resizeDream() { this.drawArt() },
  onHide() {
    this._active = false
    clearTimeout(this._dueTimer)
    clearTimeout(this._artTimer)
    try { wx.showTabBar({ animation: false }) } catch (_) {}
  },
  onUnload() { this.onHide() },
  noop() {},
  syncBar() {
    try {
      if (this.data.composeShow) wx.hideTabBar({ animation: false })
      else wx.showTabBar({ animation: false })
    } catch (_) {}
  },
  refresh() {
    try {
      this._rows = journal.dreams()
      const stats = journal.summarize(this._rows)
      const now = Date.now()
      const letters = journal.letters()
      const unread = letters.filter(r => !r.readAt && r.unlockAt <= now).length
      const skyStars = journal.pinned(this._rows).map((r, i) => ({
        id: r.id, label: r.dateKey.slice(5).replace('-', '.'), position: POSITIONS[i], type: r.type,
        title: '岛上的' + typeLabel(r.type) + '，' + journal.prettyDate(r.dateKey)
      }))
      this.setData({
        today: journal.keyOf(now), dreamCount: this._rows.length, letterCount: letters.length, unread,
        inboxTitle: unread ? unread + ' 封新信' : '未来信箱', mail: decorateMail(letters, now),
        months: stats.months, breakdown: stats.types, allWords: stats.keywords.slice(0, 36),
        skyStars,
        heroLine: skyStars.length ? '' : this._rows.length ? '打开梦瓶，把最喜欢的梦挂到岛上。' : '这里，等着你的第一场梦。'
      })
      if (this.data.panel === 'sealed' && this.data.chosenLetter) {
        const latest = letters.find(l => l.id === this.data.chosenLetter.id)
        if (latest && latest.unlockAt <= now) this.hidePanel()
      }
      this.filter()
      // WeChat may suspend the timer in the background. onShow also refreshes.
      clearTimeout(this._dueTimer)
      const next = letters.find(r => r.unlockAt > now)
      // Keep a long-open inbox in sync across dawn, dusk and midnight.
      const boundary = new Date(now)
      const minute = boundary.getHours() * 60 + boundary.getMinutes()
      const change = [theme.DAY_START, theme.DAY_END, 1440].find(t => t > minute)
      boundary.setHours(Math.floor(change / 60), change % 60, 0, 0)
      const wake = Math.min(boundary.getTime(), next ? next.unlockAt : Infinity)
      this._dueTimer = setTimeout(() => {
        if (!this._active) return
        const previous = this.data.isDay
        this.syncTheme()
        this.refresh()
        if (previous !== this.data.isDay) this.drawArt()
      }, wake - now + 150)
    } catch (err) { notify(reason(err)) }
  },
  filter() {
    const d = this.data
    const hits = this._rows.filter(r => journal.matches(r, d.query, d.filterType, d.exact))
    this.setData({ rows: decoratedRows(hits.slice(0, this._limit)), moreCount: Math.max(hits.length - this._limit, 0) })
  },
  moreDreams() { this._limit += PAGE_SIZE; this.filter() },
  toJournal() { this.setData({ shelf: 'journal' }) },
  toLetters() { this.setData({ shelf: 'letters' }); this.refresh() },
  toggleInbox() { if (this.data.shelf === 'letters') this.toJournal(); else this.toLetters() },
  clearSearch() {
    this._limit = PAGE_SIZE
    this.setData({ searchOpen: false, query: '', exact: false, filterType: '' })
    this.filter()
  },
  toggleSearch() {
    if (this.data.searchOpen) this.clearSearch()
    else this.setData({ searchOpen: true })
  },
  onSearch(e) {
    this._limit = PAGE_SIZE
    this.setData({ query: e.detail.value, exact: false })
    this.filter()
  },
  filterKind(e) {
    this._limit = PAGE_SIZE
    this.setData({ filterType: e.currentTarget.dataset.type || '' })
    this.filter()
  },
  findWord(e) {
    if (this.data.composeShow) this.hidePanel()
    this._limit = PAGE_SIZE
    this.setData({ shelf: 'journal', searchOpen: true, exact: true, query: e.currentTarget.dataset.word, filterType: '' })
    this.filter()
  },
  showPanel(panel, panelTitle, fields) {
    this._dirty = false
    this.setData(Object.assign({}, EMPTY, { panel, panelTitle, composeShow: true }, fields))
    this.syncBar()
    if (panel === 'detail') this.drawArt()
  },
  hidePanel() {
    this._dirty = false
    this.setData(EMPTY)
    this.syncBar()
    this.drawArt()
  },
  closeCompose() {
    if (!this._dirty) { this.hidePanel(); return }
    wx.showModal({
      title: '放弃这次修改？', content: '尚未保存的内容会丢失。',
      confirmText: '放弃', cancelText: '继续写',
      success: r => { if (r.confirm) this.hidePanel() }
    })
  },
  showInsights() { this.showPanel('insights', '梦境统计') },
  writeDream() { this.formDream(null) },
  formDream(r) {
    const today = journal.keyOf(Date.now())
    const dateKey = r ? r.dateKey : today
    this.showPanel('dream', r ? '编辑梦境' : '记一场梦', {
      today, dateKey, dateLabel: journal.prettyDate(dateKey),
      mood: r ? r.type : 'hazy', editId: r ? r.id : '',
      draft: r ? r.text : '', tagText: r ? r.tags.join(' ') : ''
    })
  },
  openStar(e) { this.toJournal(); this.openDream(e) },
  openDream(e) {
    const row = this._rows.find(r => r.id === itemId(e))
    if (!row) return
    this.showPanel('detail', typeLabel(row.type), {
      selected: {
        id: row.id, label: typeLabel(row.type), type: row.type, when: journal.prettyDate(row.dateKey), pinned: !!row.pinnedAt,
        text: row.text || '只留下了醒来时的感觉。', tags: row.tags
      }
    })
  },
  pinDream() {
    const selected = this.data.selected
    if (!selected || this.data.panel !== 'detail') return
    const apply = replaceId => {
      try {
        const updated = journal.togglePin(selected.id, Date.now(), replaceId)
        const pinned = !!updated.pinnedAt
        this.setData({ selected: Object.assign({},selected,{pinned}) })
        this.refresh()
        notify(pinned ? '梦瓶已挂到岛上' : '已取下，仍保留在梦境里')
      } catch (e) { notify(reason(e)) }
    }
    const current = journal.pinned(this._rows)
    if (!selected.pinned && current.length >= journal.PIN_LIMIT) {
      wx.showActionSheet({
        alertText: '小岛挂满了，选一场梦换下来',
        itemList: current.map(r => '换下 ' + r.dateKey.slice(5).replace('-', '.') + ' · ' + typeLabel(r.type) +
          (r.tags.length ? ' · ' + r.tags[0].slice(0,6) : '')),
        success: r => { if (current[r.tapIndex]) apply(current[r.tapIndex].id) }
      })
    } else apply()
  },
  editDream() {
    const row = this._rows.find(r => r.id === this.data.selected.id)
    if (row) this.formDream(row)
  },
  writeLetter() {
    const now = Date.now()
    const customDay = journal.keyOf(journal.unlockTime('month', now))
    this.showPanel('letter', '写给未来', {
      occasion: 'tomorrow', customDay, customLabel: journal.prettyDate(customDay),
      tomorrow: journal.keyOf(journal.unlockTime('tomorrow', now))
    })
    this.previewDue()
  },
  previewDue() {
    const key = this.data.occasion
    const due = journal.unlockTime(key, Date.now(), this.data.customDay)
    this._displayedDue = due
    this.setData({ tomorrow: journal.keyOf(journal.unlockTime('tomorrow', Date.now())),
      unlockLabel: due ? (key === 'moon' ? '满月时刻（估算） · ' : '拆信时间 · ') + journal.when(due) : '请选择未来的日期' })
  },
  openLetter(e) {
    const id = itemId(e)
    try {
      const now = Date.now()
      const mail = journal.letters().find(r => r.id === id)
      if (!mail) { this.refresh(); return }
      const chosenLetter = {
        id, sent: journal.prettyDate(journal.keyOf(mail.createdAt)), due: journal.when(mail.unlockAt)
      }
      const opened = journal.openLetter(id, now)
      if (!opened) {
        this.showPanel('sealed', '等待拆封', { chosenLetter })
        return
      }
      chosenLetter.text = opened.text
      this.showPanel('opened', '来自过去的信', { chosenLetter })
      this.refresh()
    } catch (err) { notify(reason(err)) }
  },
  change(fields) {
    this._dirty = true
    this.setData(Object.assign({ formError: '' }, fields))
  },
  onTags(e) { this.change({ tagText: e.detail.value }) },
  onDraft(e) { this.change({ draft: e.detail.value }) },
  pickMood(e) { this.change({ mood: e.currentTarget.dataset.type }) },
  onPickDay(e) {
    const dateKey = e.detail.value
    if (!journal.isDate(dateKey) || dateKey > journal.keyOf(Date.now())) { notify('请选择今天或更早的日期'); return }
    this.change({ dateKey, dateLabel: journal.prettyDate(dateKey) })
  },
  pickOccasion(e) { this.change({ occasion: e.currentTarget.dataset.key }); this.previewDue() },
  onPickCustom(e) {
    const customDay = e.detail.value
    if (!journal.isDate(customDay)) return
    this.change({ customDay, customLabel: journal.prettyDate(customDay) })
    this.previewDue()
  },
  saveEntry() {
    const d = this.data
    const writing = d.panel === 'dream'
    if (!writing && d.panel !== 'letter') return
    try {
      if (writing) {
        journal.saveDream({ type: d.mood, id: d.editId, dateKey: d.dateKey, text: d.draft, tags: journal.splitTags(d.tagText) })
      } else {
        const now = Date.now()
        if (this._displayedDue !== journal.unlockTime(d.occasion, now, d.customDay)) {
          this.previewDue()
          throw new Error('拆信时间已更新，请确认后再次封信')
        }
        journal.postLetter({ text: d.draft, occasion: d.occasion, dateKey: d.customDay }, now)
      }
      this.hidePanel()
      this.setData({ shelf: writing ? 'journal' : 'letters' })
      if (writing) this.clearSearch()
      this.refresh()
      notify(writing ? '梦境已保存' : '信已封好')
    } catch (err) {
      const msg = reason(err)
      this.setData({ formError: msg })
      notify(msg)
    }
  },
  deleteEntry() {
    const isDream = this.data.panel === 'detail'
    const id = isDream ? this.data.selected.id : this.data.chosenLetter.id
    wx.showModal({
      title: isDream ? '删除这场梦？' : '删除这封信？', content: '删除后无法恢复。',
      confirmText: '删除', confirmColor: '#c05550',
      success: r => {
        if (!r.confirm) return
        try {
          journal.remove(isDream ? 'dreams' : 'future_letters', id)
          this.hidePanel()
          this.refresh()
          if (!this.data.dreamCount) this.clearSearch()
          notify('已删除')
        } catch (err) { notify(reason(err)) }
      }
    })
  },
  drawArt() {
    if (!this._ready || !this._active) return
    const selected = this.data.panel === 'detail' ? this.data.selected : null
    const id = selected ? '#dream-art' : '#dream-sky'
    const version = this._version = (this._version || 0) + 1
    clearTimeout(this._artTimer)
    const attempt = tries => {
      if (!this._active || version !== this._version) return
      wx.createSelectorQuery().in(this).select(id).fields({ node: true, size: true }).exec(results => {
        if (!this._active || version !== this._version) return
        const entry = results && results[0]
        if (!entry || !entry.node || !entry.width || !entry.height) {
          if (tries < 4) this._artTimer = setTimeout(() => attempt(tries + 1), 90)
          return
        }
        const canvas = entry.node
        const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
        const scale = Math.min(3, info.pixelRatio || 2)
        canvas.width = Math.round(entry.width * scale)
        canvas.height = Math.round(entry.height * scale)
        const ctx = canvas.getContext('2d')
        ctx.setTransform(canvas.width / 750, 0, 0, canvas.height / (selected ? 320 : 388), 0, 0)
        if (selected) postcard(ctx, selected)
        else island(ctx, this.data.isDay)
      })
    }
    wx.nextTick(() => attempt(0))
  }
})

// Both canvases use paths rather than raster assets. No running animation loop;
// the three lanterns are independent touch targets over the island.
function brush(c, seed) {
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 4294967296
  }
  function gradient(x, y, x1, y1, colors) {
    const g = c.createLinearGradient(x, y, x1, y1)
    colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color))
    return g
  }
  function halo(x, y, radius, rgb, alpha) {
    const g = c.createRadialGradient(x, y, 0, x, y, radius)
    g.addColorStop(0, 'rgba(' + rgb + ',' + alpha + ')')
    g.addColorStop(1, 'rgba(' + rgb + ',0)')
    c.fillStyle = g
    c.fillRect(x - radius, y - radius, radius * 2, radius * 2)
  }
  function oval(x, y, a, b, color) {
    c.save()
    c.translate(x, y)
    c.scale(a, b)
    c.beginPath()
    c.arc(0, 0, 1, 0, Math.PI * 2)
    c.fillStyle = color
    c.fill()
    c.restore()
  }
  function path(points, color, thickness) {
    c.beginPath()
    points.forEach((point, i) => {
      if (!i) c.moveTo(point[0], point[1])
      else if (point.length === 6) c.bezierCurveTo(...point)
      else if (point.length === 4) c.quadraticCurveTo(...point)
      else c.lineTo(point[0], point[1])
    })
    if (thickness) {
      c.lineWidth = thickness
      c.strokeStyle = color
      c.stroke()
    } else {
      c.closePath()
      c.fillStyle = color
      c.fill()
    }
  }
  function pine(x, y, h, color) {
    c.fillStyle = color
    c.fillRect(x - h * .022, y - h * .78, h * .044, h * .78)
    for (let i = 0; i < 6; i++) {
      const bottom = y - h * (.08 + i * .118)
      const half = h * (.205 - i * .023) * (.8 + random() * .3)
      path([[x, bottom - h * .33], [x - half * .35, bottom - h * .08, x - half, bottom],
        [x, bottom - h * .024], [x + half, bottom + random() * h * .04 - .5],
        [x + half * .33, bottom - h * .09, x, bottom - h * .33]], color)
    }
  }
  function birds(x, y, s, color) {
    for (const [dx, dy, r] of [[0, 0, 1], [24, -12, .78], [40, 0, .62]]) {
      const a = x + dx * s, b = y + dy * s, k = r * s
      path([[a - 11 * k, b - 5 * k], [a - 3 * k, b - 7 * k, a, b], [a + 5 * k, b - 7 * k, a + 11 * k, b - 5 * k]], color, 1.8 * s)
    }
  }
  return { random, gradient, halo, oval, path, pine, birds }
}

function island(c, day) {
  const { random, gradient, halo, oval, path, pine, birds } = brush(c, 57338)
  const tint = day ? 'rgba(108,147,180,.45)' : 'rgba(178,215,247,.46)'
  const glint = day ? '#fffbe3' : '#fff1ba'
  const glow = '255,210,120'
  c.lineCap = 'round'
  c.lineJoin = 'round'
  halo(396, 165, 183, day ? '255,250,219' : '94,137,220', day ? .72 : .34)
  for (let i = 0; i < 92; i++) {
    const x = 15 + random() * 720, y = 10 + random() * 340
    const r = random() * 1.65 + .45
    oval(x, y, r, r, day ? 'rgba(255,255,255,.74)' : tint)
  }
  // A faint orbit behind the island, and one in front of the rocky ledges.
  for (let i = 0; i < 135; i++) {
    const t = i / 135 * Math.PI * 2
    const x = 370 + Math.cos(t) * 292
    const y = 189 + Math.sin(t) * 100 + Math.cos(t) * 42
    oval(x, y, 1.1, 1.1, tint)
  }
  // Drifting cloud banks with bright upper edges.
  function cloud(x, y, w, h, alpha) {
    c.save()
    c.globalAlpha = alpha
    const base = day ? '255,253,241' : '141,179,232'
    const g = gradient(x, y - h, x, y + h * .48, ['rgba(' + base + ',.76)', 'rgba(' + base + ',.22)', 'rgba(' + base + ',0)'])
    path([[x - w, y + 2], [x - .92*w, y - h*.4, x - w*.48, y - h*.25],
      [x - w*.41, y - h*.79, x - w*.2, y - h*.73], [x, y - h*1.15, x + w*.23, y - h*.92, x + w*.4, y - h*.34],
      [x + w*.9, y - h*.37, x + w, y + 1], [x + w, y + h], [x - w, y + h]], g)
    c.restore()
  }
  cloud(125, 231, 133, 28, day ? .77 : .32)
  cloud(599, 150, 134, 32, day ? .8 : .27)
  cloud(481, 195, 138, 24, day ? .76 : .34)
  cloud(202, 167, 110, 33, day ? .9 : .32)
  // Pearl moon and two slender orbital traces.
  halo(292, 113, 103, glow, day ? .32 : .45)
  oval(292, 113, 54, 54, gradient(268, 51, 302, 165, ['#fffdf0', '#ffdea2', '#eaa383']))
  oval(266, 107, 10, 10, 'rgba(251,175,107,.12)')
  oval(291, 86, 7, 7, 'rgba(229,150,97,.09)')
  oval(297, 122, 16, 16, 'rgba(226,154,111,.10)')
  cloud(246, 136, 108, 22, day ? .88 : .47)
  path([[201, 105], [220, 99, 262, 99, 288, 101]], 'rgba(255,251,225,.55)', 2)
  path([[307, 88], [337, 86, 356, 87, 381, 89]], 'rgba(244,237,211,.45)', 2)
  birds(503, 119, .96, day ? '#5e7995' : '#9ab5cf')
  // Tilted ochre / indigo cliffs.
  const light = day ? '#7b94aa' : '#394e77'
  const deep = day ? '#374f74' : '#101d3c'
  const core = day ? '#506e90' : '#1f3158'
  const rim = day ? '#4c8b88' : '#245369'
  function shard(x, y, w, h) {
    path([[x - w, y], [x + w, y - 3], [x + w*.68, y + .55*h], [x + w*.14, y + h], [x - w*.79, y + .32*h]], core)
    path([[x - w, y], [x + w*.4, y + 1], [x + w*.14, y + h], [x - w*.79, y + h*.32]], light)
    path([[x + w*.4, y], [x + w, y - 3], [x + w*.14, y + h]], deep)
    oval(x, y - 1, w, w * .23, rim)
  }
  shard(129, 243, 34, 35)
  pine(121, 241, 26, rim)
  pine(137, 243, 38, core)
  shard(608, 182, 26, 34)
  pine(610, 180, 26, rim)
  shard(551, 292, 12, 18)
  shard(222, 293, 19, 24)
  const edge = [[170,201],[202,222],[233,227],[257,244],[288,245],[317,250],[355,248],[392,254],[425,247],[469,245],[495,231],[525,225],[557,216],[577,191]]
  const rocks = [[184,231],[214,241],[243,273],[266,262],[304,304],[331,295],[355,337],[381,309],[411,320],[451,294],[480,272],[515,262],[551,232]]
  path(edge.concat(rocks.slice().reverse()), gradient(334,199,370,340,[core,deep,light]))
  for (let i = 0; i < rocks.length; i++) {
    const p = edge[i], q = edge[i + 1], r = rocks[i]
    const f = [p[0] + (q[0] - p[0]) * .62, p[1] + (q[1] - p[1]) * .51]
    path([p, f, r], i%3 === 0 ? light : core)
    path([f, q, r], i%3 === 1 ? deep : core)
    if (i > 0) path([p, rocks[i-1], r], i%2 === 0 ? deep : light)
  }
  // Cascading water dissipates into pinpoints below the rock.
  const fall = (x,y,w,h) => {
    for (let i = 0; i < w; i += 2) {
      const k = Math.min(i, w - i) / w
      const drop = h * (.37 + k + .32 * random())
      const line = gradient(x,y,x,y+drop, [day ? '#f5ffff' : '#bdeaff', 'rgba(144,218,254,.64)', 'rgba(157,221,248,0)'])
      path([[x+i,y],[x+i+random()*3,y+drop*.43,x+i-1,y+drop]], line, 1.8 + random()*2)
      const z = x + i + random() * 6
      oval(z, y + drop + 7, 1.6, 1.6, tint)
    }
  }
  fall(287, 238, 22, 91)
  fall(419, 247, 39, 109)
  fall(461, 243, 4, 66)
  // Moss, lake, and a winding path towards a little keeper's cottage.
  path([[170,201],[191,174,239,187,261,174],[300,160,342,168,381,157],[435,143,487,176,527,177],[557,177,571,186,577,191]].concat(edge.slice().reverse()),
    gradient(300,163,372,250,[day?'#99b9a2':'#467978',rim,day?'#427b80':'#1e425d']))
  path([[213,209],[263,190,294,202,330,197],[394,188,453,173,526,201],[492,214,459,224,387,230],[298,240,267,225,213,209]],
    gradient(302,198,412,233, [day?'#79bec0':'#2e7b8e',day?'#b1dad1':'#438e9d']))
  path([[417,170],[395,185,456,203,390,216],[354,223,375,236,419,247],[459,245],[447,233,410,231,429,216],[470,190,422,177,417,170]],
    gradient(419,167,424,248,['#5b919e', '#c2eaf0', '#7ed0e3']))
  for (let i = 0; i < 28; i++) {
    const x = 292 + random()*178, y = 199 + random()*23
    path([[x,y],[x+random()*20,y]], 'rgba(255,239,198,.42)',1.5)
  }
  path([[388,174],[368,191,313,188,344,201],[379,215,306,219,295,242]], '#ffdfa0', 4.5)
  path([[413,175],[374,197,334,182,327,196]], 'rgba(254,218,149,.51)', 2)
  const forest = day ? ['#54948b','#326c72','#305767'] : ['#376773','#193952','#112843']
  for (let i=0;i<28;i++) {
    const x = i < 16 ? 194 + random()*141 : 448 + random()*109
    const y = 176 + Math.abs(x-379)*.09 + random()*8
    const size = (38+random()*45)*(1-Math.abs(x-(i<16?261:496))/145)
    pine(x,y,size,forest[i%3])
  }
  pine(246,202,86,forest[2]); pine(512,201,91,forest[1]);pine(529,208,56,forest[2])
  for(let i=0;i<16;i++){
    const x=i<8?210+random()*78:459+random()*79
    const y=240-Math.abs(x-370)*.17
    pine(x,y,14+random()*30,forest[i%3])
  }
  // Fresnel beam, tower, light room and cabin.
  const beam = gradient(389,92,607,35,['rgba(255,224,150,.47)','rgba(255,229,165,0)'])
  path([[387,91],[611,12],[604,82],[387,97]],beam)
  path([[358,176],[371,102],[400,102],[409,176]],gradient(360,130,412,133,['#fde5b8','#e7ab78','#775779']))
  path([[364,143],[405,135],[404,123],[366,130]],'#9b5655')
  path([[360,164],[409,155],[406,143],[362,151]],'#9b5655')
  path([[374,104],[379,102],[376,172],[368,174]],'rgba(255,225,155,.42)')
  c.fillStyle=deep;c.fillRect(363,100,45,7);c.fillRect(370,78,31,23)
  c.fillStyle='#ffdc94';c.fillRect(374,80,23,18)
  c.fillStyle='#fffbdf';c.fillRect(380,81,10,17)
  path([[363,80],[385,61],[408,80]],'#364462')
  path([[363,80],[385,61],[380,80]],'#db946c')
  path([[385,62],[385,45]],'#bb8559',2)
  path([[385,45],[401,50],[385,55]],'#d47355')
  path([[382,173],[382,163],[386,155,391,163],[391,173]],deep)
  halo(386,90,65,glow,.53); halo(386,90,21,glow,.65)
  path([[319,182],[319,161],[335,146],[354,162],[354,182]], '#ecbd8d')
  c.fillStyle='#b97058';c.fillRect(353,161,24,21)
  path([[312,163],[335,141],[363,141],[382,163],[350,163],[335,150],[319,163]],deep)
  for(const x of [327,338,359]){
    c.fillStyle='#fff0b2';c.fillRect(x,166,7,10);halo(x+3,171,18,glow,.55)
  }
  for(let i=0;i<43;i++){
    const x=202+random()*339, y=172+random()*50
    const r=1+random()*1.8
    oval(x,y,r,r,glint)
    if(i%3===0)halo(x,y,10,glow,.55)
  }
  cloud(311,286,128,26,day ? .91 : .35)
  cloud(541,266,152,32,day ? .94 : .37)
  path([[105,281],[180,350,436,366,570,299]],tint,1.2)
  for (const [x,y] of [[120,297],[183,326],[334,340],[511,321]]) {
    halo(x,y,13,glow,.4)
    oval(x,y,2.9,2.9,glint)
  }
}

// A repeatable little landscape for each entry, based on the text and mood.
function postcard(c, dream) {
  const material = dream.id + dream.text + dream.tags.join(' ')
  let seed = 7
  for (let i=0;i<material.length;i++) seed = (seed * 31 + material.charCodeAt(i)) >>> 0
  const {random,gradient,halo,oval,path,pine,birds}=brush(c,seed)
  const colors = {
    sweet: ['#253d77','#da8c97','#ffdf9c','#6d587f','#2b3155','#161f3c'],
    strange: ['#1d315f','#508ba2','#b3e4cf','#35577b','#22385b','#0a1d38'],
    nightmare: ['#1e1b48','#734363','#e0a682','#554267','#282445','#101630'],
    hazy: ['#435786','#999cb5','#efdfce','#6d7593','#364965','#202c4e']
  }[dream.type]
  const horizon=208, x=176+random()*380, y=65+random()*63, r=29+random()*23
  c.fillStyle=gradient(0,0,0,horizon,colors.slice(0,3));c.fillRect(0,0,750,horizon)
  halo(x,y,140,'255,230,164',.5)
  oval(x,y,r,r,'#fff2c9')
  for(let i=0;i<75;i++){
    const z=.6+random()*1.2
    oval(random()*750,random()*138,z,z,'rgba(255,240,214,.69)')
  }
  // Sketch a motif from this particular dream on the side opposite the moon.
  if (/鲸/.test(material)) {
    c.save()
    c.translate(x < 375 ? 535 : 215, 80)
    if (x >= 375) c.scale(-1,1)
    halo(-17,0,106,'248,235,219',.42)
    path([[-88,3],[-95,-20,-62,-36,-10,-20],[25,-10,43,6,69,-17],
      [63,-26,66,-44,77,-52],[76,-40,84,-37,78,-24],
      [86,-35,102,-30,111,-35],[102,-19,88,-15,76,-15],
      [53,28,16,33,-31,28],[-65,25,-87,17,-88,3]],
      gradient(0,-20,0,28,['#fffae6','#c7e5f1','#7ca4cf']))
    path([[-87,4],[-57,13,-34,9,-21,13],[9,23,33,14,53,8],
      [18,39,-73,35,-87,4]],'#fff4e2')
    path([[-30,9],[-9,8,3,25,10,39],[-9,38,-21,30,-30,9]],
      gradient(-10,10,-10,36,['#bee1f3','#f5f5ed']))
    oval(-60,-3,2.6,2.6,colors[4])
    oval(-61,-4,1,1,'white')
    for (let j=0;j<7;j++) oval(94+8*j,-9+(j%3)*5,2.3-j*.22,2.3-j*.22,'#ffefcb')
    c.restore()
  } else birds(x<340?500:130,y+20,1.3,'rgba(31,39,71,.58)')
  for (let j=0;j<3;j++) {
    const pts=[[0,horizon]]
    const phase=random()*4
    for(let u=0;u<=750;u+=3){
      const depth=1-Math.abs(u/750-.5)*2
      const h=127+18*j+45*depth+Math.sin(phase+u/65)*16+Math.sin(u/24)*8+random()*5
      pts.push([u,h])
    }
    pts.push([750,horizon])
    path(pts,colors[3+j])
  }
  c.fillStyle=gradient(0,horizon,0,320,[colors[3],colors[4],colors[5]])
  c.fillRect(0,horizon,750,320-horizon)
  for(let i=0;i<220;i++) {
    const u=random()*750, v=horizon+random()*111
    path([[u,v],[u+random()*57,v]],'rgba(225,235,253,.19)',1.3)
  }
  for(let i=0;i<60;i++){
    const u=x+(random()-.5)*85,v=horizon+random()*110
    path([[u,v],[u+random()*27,v]],'rgba(253,211,145,.65)',1.7)
  }
  if (/列车|火车|车站/.test(material)) {
    c.save()
    if (x < 375) { c.translate(750,0); c.scale(-1,1) }
    c.fillStyle=colors[5]
    c.fillRect(0,191,425,4)
    for(let i=0;i<6;i++) c.fillRect(120+i*56,195,5,14)
    for(let j=0;j<4;j++) {
      const u=116+53*j
      path([[u,190],[u,178],[u+3,175],[u+43,175],[u+50,181],[u+50,190]],colors[3])
      path([[u,177],[u+43,177]],'#fee0a2',1.8)
      c.fillStyle='#ffdc9a'
      for(let k=0;k<5;k++) c.fillRect(u+5+k*8,180,5,5)
    }
    halo(326,186,39,'255,233,147',.87)
    oval(326,186,2.9,2.1,'#fff5d4')
    c.restore()
  }
  for(const side of [0,1]){
    const k=side===0?1:-1
    const shore=side * 750
    path([[shore,221],[shore+k*120,229],[shore+k*192,246],[shore,252]],colors[5])
    for(let i=0;i<27;i++) {
      const off=random()*139
      pine(shore+k*off,238+off*.035,(1-off/152)*(46+random()*96),colors[5])
    }
  }
  const boat=x>384?263:462
  path([[boat-24,259],[boat+32,259],[boat+20,267],[boat-12,267]],colors[5])
  path([[boat,257],[boat,219],[boat-20,257]],'#ffedc1')
  path([[boat+3,257],[boat+3,228],[boat+22,257]],'#edbc8e')
  halo(boat+18,256,22,'255,217,139',.55)
}
