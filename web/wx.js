// The app runs in a phone-sized frame. Always query its own document and clock.
function createWX({ root, storage, tabbar, navigate }) {
  const doc = root.ownerDocument
  const win = doc.defaultView
  const frame = win.requestAnimationFrame.bind(win)
  const cancelFrame = win.cancelAnimationFrame.bind(win)
  const getWindowInfo = () => ({
    windowWidth: win.innerWidth, windowHeight: win.innerHeight,
    screenWidth: win.innerWidth, screenHeight: win.innerHeight,
    statusBarHeight: 20,
    pixelRatio: Math.min(2, Math.max(1.5, win.devicePixelRatio || 1))
  })

  // Both canvases use the node-local animation clock exposed by WeChat.
  function createSelectorQuery() {
    const jobs = []
    let selector
    return {
      in() { return this },
      select(value) { selector = value; return this },
      fields(spec, cb) { jobs.push({ selector, spec, cb }); return this },
      boundingClientRect(cb) { return this.fields({ rect: true, size: true }, cb) },
      exec(callback) {
        const batch = jobs.splice(0)
        frame(() => {
          const results = batch.map(({ selector, spec, cb }) => {
            const el = root.querySelector(selector)
            const result = el ? {} : null
            if (el) {
              const rect = el.getBoundingClientRect()
              if (spec.size) Object.assign(result, { width: rect.width, height: rect.height })
              if (spec.rect) {
                const { left, top, right, bottom } = rect
                Object.assign(result, { left, top, right, bottom })
              }
              if (spec.node) {
                if (el.tagName === 'CANVAS') {
                  el.requestAnimationFrame = frame
                  el.cancelAnimationFrame = cancelFrame
                }
                result.node = el
              }
            }
            cb?.(result)
            return result
          })
          callback?.(results)
        })
        return this
      }
    }
  }

  function element(tag, className, text) {
    const el = doc.createElement(tag)
    el.className = className
    if (text != null) el.textContent = text
    return el
  }
  if (!doc.head.querySelector('style[data-wx-preview]')) {
    const style = doc.createElement('style')
    style.dataset.wxPreview = ''
    style.textContent = `
      .wxp-toast {
        position: fixed; z-index: 2147483646; top: 48%; left: 50%;
        transform: translate(-50%, -50%); pointer-events: none;
        width: max-content; max-width: 78%; box-sizing: border-box;
        padding: 13px 20px; border-radius: 13px; text-align: center;
        font: inherit; font-size: 14px; line-height: 1.5; letter-spacing: .6px;
        background: #10192dec; color: #fff9ed; box-shadow: 0 6px 22px #080e1c25;
        border: 1px solid #ffffff1f; overflow-wrap: anywhere;
      }
      dialog.wxp-dialog {
        --wxp-text: #ecf0fc; --wxp-muted: #b3bfd8; --wxp-accent: #f0c987;
        --wxp-line: #ffffff1a; --wxp-surface: #162039; --wxp-hover: #ffffff0d;
        box-sizing: border-box; border-radius: 18px; overflow: auto;
        width: min(82vw, 330px); max-height: 88vh; padding: 0;
        margin: auto; position: fixed; inset: 0; text-align: center;
        color: var(--wxp-text); background: var(--wxp-surface);
        box-shadow: 0 14px 60px #03071244; border: 1px solid var(--wxp-line);
        font: inherit; overscroll-behavior: contain;
      }
      dialog.wxp-light {
        --wxp-text: #22304a; --wxp-muted: #536482; --wxp-accent: #8b6227;
        --wxp-line: #22304a1a; --wxp-surface: #fffdf9; --wxp-hover: #22304a0d;
      }
      dialog.wxp-dialog::backdrop { background: #040b1e80; backdrop-filter: blur(3px) }
      .wxp-title { margin: 25px 22px 8px; font-size: 17px; font-weight: 600; letter-spacing: .8px }
      .wxp-desc {
        margin: 0 24px 22px; color: var(--wxp-muted); font-size: 14px;
        line-height: 1.7; text-wrap: pretty; white-space: pre-wrap;
      }
      .wxp-actions { display: flex; border-top: 1px solid var(--wxp-line) }
      .wxp-dialog .wxp-btn {
        display: block; flex: 1; width: 100%; box-sizing: border-box; border: 0;
        color: inherit; cursor: pointer; padding: 14px 10px; margin: 0; border-radius: 0;
        line-height: 1.4; font: inherit; font-size: 15px; letter-spacing: .7px;
        background: none; min-height: 50px; touch-action: manipulation;
      }
      .wxp-dialog .wxp-btn:is(:hover,:focus-visible,:active) { background: var(--wxp-hover) }
      .wxp-dialog .wxp-btn:focus-visible { outline: 2px solid var(--wxp-accent); outline-offset: -4px }
      .wxp-actions .wxp-btn + .wxp-btn { border-left: 1px solid var(--wxp-line) }
      .wxp-dialog .wxp-confirm { color: var(--wxp-accent); font-weight: 600 }
      dialog.wxp-sheet {
        top: auto; width: 100%; max-width: none; border-radius: 21px 21px 0 0;
        padding: 4px 0 env(safe-area-inset-bottom, 0px); border-bottom: none;
      }
      .wxp-sheet .wxp-btn + .wxp-btn { border-top: 1px solid var(--wxp-line) }
      .wxp-sheet .wxp-btn.wxp-cancel { border-top-width: 6px; color: var(--wxp-muted) }
      @media (prefers-reduced-motion: no-preference) {
        .wxp-dialog[open] { animation: wxp-enter .16s ease-out }
        @keyframes wxp-enter { from { opacity: 0; transform: translateY(10px) } }
      }
    `
    doc.head.append(style)
  }

  function complete(options, name, data = {}, reason) {
    const value = { errMsg: name + (reason ? ':fail ' + reason : ':ok'), ...data }
    options?.[reason ? 'fail' : 'success']?.(value)
    options?.complete?.(value)
  }

  let toast
  let toastTimer
  function showToast(options) {
    win.clearTimeout(toastTimer)
    toast?.remove()
    toast = element('div', 'wxp-toast', options.title)
    toast.setAttribute('role', 'status')
    root.append(toast)
    toastTimer = win.setTimeout(() => toast.remove(), options.duration ?? 1500)
    complete(options, 'showToast')
  }

  // Native modal dialogs keep focus inside the sheet and make the page inert.
  // The option list uses fail on cancellation; a modal returns success + cancel.
  function prompt(options, sheet) {
    const dialog = element('dialog', 'wxp-dialog')
    if (root.querySelector('.page.day')) dialog.classList.add('wxp-light')
    dialog.setAttribute('aria-label', options.title || (sheet ? '选择操作' : '提示'))
    function finish(choice) {
      if (!dialog.open) return
      dialog.close()
      dialog.remove()
      if (sheet) {
        if (choice == null) complete(options, 'showActionSheet', {}, 'cancel')
        else complete(options, 'showActionSheet', { tapIndex: choice })
      } else {
        complete(options, 'showModal', { confirm: !!choice, cancel: !choice })
      }
    }
    function button(text, choice, color, type = '') {
      const el = element('button', 'wxp-btn ' + type, text)
      el.type = 'button'
      if (color) el.style.color = color
      el.onclick = () => finish(choice)
      return el
    }
    if (sheet) {
      dialog.classList.add('wxp-sheet')
      if(options.alertText)dialog.append(element('div','wxp-desc',options.alertText))
      options.itemList.forEach((label, i) => {
        const color = options.itemColor || (label.startsWith('删除') ? '#e05a5a' : '')
        dialog.append(button(label, i, color))
      })
      dialog.append(button('取消', null, '', 'wxp-cancel'))
    } else {
      const row = element('div', 'wxp-actions')
      if (options.showCancel !== false) {
        row.append(button(options.cancelText || '取消', false, options.cancelColor))
      }
      row.append(button(options.confirmText || '确定', true, options.confirmColor, 'wxp-confirm'))
      dialog.append(element('div', 'wxp-title', options.title || '提示'),
        element('div', 'wxp-desc', options.content), row)
    }
    dialog.oncancel = e => { e.preventDefault(); finish(null) }
    dialog.onkeydown = e => {
      e.stopPropagation()
      if (e.key === 'Escape') { e.preventDefault(); finish(null) }
    }
    // Require a new press on the backdrop; lifting a long-press must not dismiss it.
    let pressedOutside = false
    dialog.onpointerdown = e => { pressedOutside = e.target === dialog }
    dialog.onclick = e => {
      e.stopPropagation()
      if (pressedOutside && e.target === dialog) finish(null)
    }
    root.append(dialog)
    dialog.showModal()
  }

  return {
    webPreview:true,
    demoMode:win.parent.preview.demo(),
    readSession:()=>win.parent.preview.readSession(),
    writeSession:o=>win.parent.preview.writeSession(o),
    openCompanion:()=>win.parent.preview.openCompanion(),
    realTime:()=>Date.now(),
    player:win.parent.preview.player,
    serviceRoot:win.parent.preview.serviceRoot,
    request:o=>win.parent.preview.request(o),
    readLegacy:storage.readLegacy,
    replaceRecords:storage.replaceRecords,
    importText:()=>win.parent.preview.importText(),
    downloadText:(name,txt)=>win.parent.preview.download(name,win.URL.createObjectURL(new win.Blob([txt],{type:'application/octet-stream'}))),
    arrayBufferToBase64(b){
      const u=new Uint8Array(b);let s=''
      for(let i=0;i<u.length;i+=8192)s+=String.fromCharCode(...u.subarray(i,i+8192))
      return win.btoa(s)
    },
    base64ToArrayBuffer:s=>Uint8Array.from(win.atob(s),c=>c.charCodeAt(0)).buffer,
    getRandomValues(o){try{o.success({randomValues:win.crypto.getRandomValues(new Uint8Array(o.length)).buffer})}catch{o.fail?.()}},
    canvasToTempFilePath(o){
      try{
        const cv=o.canvas
        const out=doc.createElement('canvas')
        out.width=o.destWidth||cv.width;out.height=o.destHeight||cv.height
        out.getContext('2d').drawImage(cv,0,0,out.width,out.height)
        out.toBlob(blob=>{
          if(blob)o.success({tempFilePath:win.URL.createObjectURL(blob)})
          else o.fail?.({errMsg:'无法保存海报'})
          o.complete?.()
        },'image/png')
      }catch(e){o.fail?.(e);o.complete?.()}
    },
    saveImageToPhotosAlbum(o){
      win.parent.preview.download('枕星月眠·年度星图.png',o.filePath)
      o.success?.({});o.complete?.()
    },
    setClipboardData(o){if(!win.navigator.clipboard)return o.fail?.({});win.navigator.clipboard.writeText(o.data).then(()=>o.success?.({}),()=>o.fail?.({}))},
    getWindowInfo, getSystemInfoSync: getWindowInfo, createSelectorQuery,
    nextTick(callback) { frame(() => callback()) },
    getStorageSync(key) { return storage.get(key) ?? '' },
    setStorageSync(key, value) { storage.set(key, value) },
    removeStorageSync(key) { storage.remove(key) },
    setTabBarStyle(opts) { tabbar.style(opts); complete(opts, 'setTabBarStyle') },
    showTabBar(opts) { tabbar.show(); complete(opts, 'showTabBar') },
    hideTabBar(opts) { tabbar.hide(); complete(opts, 'hideTabBar') },
    switchTab(opts) { navigate(opts.url); complete(opts, 'switchTab') },
    // A web preview cannot register WeChat's native sharing menu.
    showShareMenu(opts) { complete(opts, 'showShareMenu', {}, 'not supported in web preview') },
    showToast,
    showModal(opts) { prompt(opts, false) },
    showActionSheet(opts) { prompt(opts, true) }
  }
}
