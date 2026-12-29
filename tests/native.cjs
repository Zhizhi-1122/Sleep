// Run node --test tests/native.cjs. To compile offline too, set WX_COMPILERS
// to the directory of wcc and wcsc from miniprogram-compiler@0.2.3.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { spawnSync } = require('node:child_process')
const { test } = require('node:test')
const root = path.resolve(__dirname, '..')
const read = name => fs.readFileSync(path.join(root, name), 'utf8')
const app = JSON.parse(read('app.json'))
const binaries = process.env.WX_COMPILERS

test('native package files, tab assets, JSON and size budget', t => {
  const project = JSON.parse(read('project.config.json'))
  assert.equal(project.compileType, 'miniprogram')
  assert.deepEqual(app.tabBar.list.map(tab => tab.pagePath), app.pages)
  JSON.parse(read(app.sitemapLocation))
  for (const tab of app.tabBar.list) {
    for (const src of [tab.iconPath, tab.selectedIconPath]) {
      const png = fs.readFileSync(path.join(root, src))
      assert.equal(png.readUInt32BE(), 0x89504e47, src)
      assert.ok(png.length < 40 * 1024, src)
      assert.equal(png.readUInt32BE(16), png.readUInt32BE(20), src)
    }
    for (const ext of ['js', 'json', 'wxml', 'wxss']) {
      const content = read(tab.pagePath + '.' + ext)
      assert.ok(content.trim().length)
      if (ext === 'json') JSON.parse(content)
    }
  }
  const excluded = new Set(project.packOptions.ignore.map(item => item.value))
  for (const dir of ['analysis','docs','node_modules','server','tests','tools','web']) {
    assert.ok(excluded.has(dir), dir + ' should be excluded from the mini program')
  }
  function sizeOf(dir) {
    let bytes = 0
    for (const entry of fs.readdirSync(dir, {withFileTypes:true})) {
      if (dir === root && excluded.has(entry.name)) continue
      const file = path.join(dir, entry.name)
      if (entry.isDirectory()) bytes += sizeOf(file)
      if (entry.isFile()) bytes += fs.statSync(file).size
    }
    return bytes
  }
  const bytes = sizeOf(root)
  t.diagnostic(bytes + ' bytes before compilation, excluding development files')
  assert.ok(bytes < 2 * 1024 * 1024)
})

// No DOM, browser adapter, network, real timers or persistent storage.
function boot() {
  const noop = () => {}
  const saved = new Map()
  const wx = {
    getWindowInfo: () => ({statusBarHeight: 27, windowWidth: 390, windowHeight: 844, pixelRatio: 2}),
    getStorageSync: k => saved.get(k) || '',
    setStorageSync: (k, v) => saved.set(k, structuredClone(v)),
    removeStorageSync: k => saved.delete(k),
    setTabBarStyle: noop, showTabBar: noop, hideTabBar: noop, showShareMenu: noop,
    nextTick: fn => fn(),
    createSelectorQuery: () => ({
      in() { return this }, select() { return this }, fields() { return this }, exec: noop
    })
  }
  let instance, page
  const ctx = vm.createContext({
    wx, console, setTimeout: noop, clearTimeout: noop, setInterval: noop, clearInterval: noop,
    App: definition => { instance = definition }, getApp: () => instance,
    Page: definition => { page = definition }
  })
  const loaded = new Map()
  function load(file) {
    assert.ok(file.startsWith(root + path.sep) && file.endsWith('.js'), file)
    if (loaded.has(file)) return loaded.get(file).exports
    const module = {exports: {}}
    loaded.set(file, module)
    const body = fs.readFileSync(file, 'utf8')
    const run = vm.compileFunction(body, ['require', 'module', 'exports'], {filename: file, parsingContext: ctx})
    run(request => load(path.resolve(path.dirname(file), request)), module, module.exports)
    return module.exports
  }
  load(path.join(root, 'app.js'))
  instance.onLaunch()
  const data = {}
  for (const name of app.pages) {
    page = null
    load(path.join(root, name + '.js'))
    assert.ok(page && page.data, name)
    for (const m of read(name + '.wxml').matchAll(/\b(?:bind|catch):?\w+\s*=\s*["']([\w$]+)["']/g)) {
      assert.equal(typeof page[m[1]], 'function', name + ' ' + m[1])
    }
    page.setData = function (patch, cb) {
      assert.ok(Buffer.byteLength(JSON.stringify(patch)) < 1024 * 1024, name)
      Object.assign(this.data, patch)
      if (cb) cb.call(this)
    }
    page.onLoad?.({})
    page.onShow?.()
    page.onReady?.()
    assert.equal(page.data.navTop, 27, name)
    data[name] = JSON.parse(JSON.stringify(page.data))
    page.onHide?.()
    page.onUnload?.()
  }
  return data
}

test('native-only JS bootstrap, page lifecycle and event handlers', () => {
  assert.deepEqual(Object.keys(boot()), app.pages)
})

test('offline WeChat WXML render and WXSS compilation', {
  skip: !binaries && 'set WX_COMPILERS to the directory containing wcc and wcsc'
}, t => {
  function compile(tool, args) {
    const exe = path.resolve(binaries, tool + (process.platform === 'win32' ? '.exe' : ''))
    const r = spawnSync(exe, args, {cwd: root, windowsHide: true, encoding: 'utf8', maxBuffer: 16 << 20, timeout: 30000})
    if (r.error) throw r.error
    assert.equal(r.status, 0, r.stderr)
    assert.equal(r.stderr.trim(), '')
    assert.ok(r.stdout.length > 0, tool)
    t.diagnostic(tool + ' output, ' + Buffer.byteLength(r.stdout) + ' bytes')
    return r.stdout
  }
  const wxml = compile('wcc', ['-d', '-cc', '0', ...app.pages.map(p => './' + p + '.wxml')])
  const styles = app.pages.concat('app').map(p => './' + p + '.wxss')
  const wxss = compile('wcsc', ['-db', '-pc', String(app.pages.length), ...styles])
  for (const sheet of styles) assert.ok(wxss.includes('=' + sheet + '='), sheet)
  const data = boot()
  const env = {window: {__webview_engine_version__: 0.02}, console}
  vm.runInNewContext(wxml, env, {timeout: 5000})
  for (const p of app.pages) {
    const render = env.$gwx('./' + p + '.wxml')
    const tree = render(data[p])
    assert.equal(tree.tag, 'wx-page', p)
    assert.ok(tree.children.length > 0, p)
    assert.doesNotMatch(JSON.stringify(tree), /\b(?:NaN|undefined)r?px\b/, p)
  }
})
