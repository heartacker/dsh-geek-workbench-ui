;window.__ModuleLoader__.load({
  id: 'dsh-geek-workbench-ui/client.prefs.js',
  factory() {
    /* ============ 统一偏好 Schema：导出 / 导入 / 本地→远程单向同步 ============
       仅涵盖偏好类键（功能开关、标题栏布局、聊天宽度、提示音、Tab 显示开关、
       片段库、主题），刻意排除会话队列 / 草稿 / 输入历史 / 胶囊坐标等本地状态。 */
    const SCHEMA_VERSION = 1
    const APP_ID = 'dsh-geek-workbench-ui'
    const SEEDED_FLAG = 'dsh-ctb-prefs-seeded'
    const MAX_BUNDLE_BYTES = 512 * 1024

    const SYNC_KEYS = Object.freeze([
      'dsh-ctb-features',
      'dsh-ctb-strip',
      'dsh.chatWidth.mode',
      'dsh-ctb-sound',
      'dsh-ctb-tabs-wsgroup',
      'dsh-ctb-tabs-showrun',
      'dsh-ctb-tabs-showunread',
      'dsh-ctb-tabs-showread',
      'dsh-ctb-frontfold',
      'dsh-ctb-snippets',
    ])

    const CHAT_WIDTH_MODES = new Set(['default', '1080', '1200', '1440', 'full'])
    const SOUND_MODES = new Set(['pending', 'all', 'off'])
    const BOOL_KEYS = new Set([
      'dsh-ctb-tabs-wsgroup',
      'dsh-ctb-tabs-showrun',
      'dsh-ctb-tabs-showunread',
      'dsh-ctb-tabs-showread',
      'dsh-ctb-frontfold',
    ])
    const VALID_THEMES = new Set(['light', 'dark', 'system'])

    const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

    const isValidPrefValue = (key, val) => {
      if (typeof val !== 'string') return false
      if (BOOL_KEYS.has(key)) return val === '0' || val === '1'
      if (key === 'dsh.chatWidth.mode') return CHAT_WIDTH_MODES.has(val)
      if (key === 'dsh-ctb-sound') return SOUND_MODES.has(val)
      if (key === 'dsh-ctb-features') {
        try {
          const p = JSON.parse(val)
          return isPlainObject(p) && Array.isArray(p.off) && p.off.every(x => typeof x === 'string')
        } catch { return false }
      }
      if (key === 'dsh-ctb-strip') {
        try {
          const p = JSON.parse(val)
          return isPlainObject(p)
            && Array.isArray(p.hidden) && p.hidden.every(x => typeof x === 'string')
            && Array.isArray(p.order) && p.order.every(x => typeof x === 'string')
            && (p.v === undefined || typeof p.v === 'number')
        } catch { return false }
      }
      if (key === 'dsh-ctb-snippets') {
        try {
          const p = JSON.parse(val)
          return Array.isArray(p) && p.every(s => isPlainObject(s)
            && typeof s.title === 'string' && typeof s.text === 'string'
            && (s.category === undefined || typeof s.category === 'string'))
        } catch { return false }
      }
      return false
    }

    const resolveStorage = (storage) => {
      if (storage !== undefined && storage !== null) return storage
      try { return typeof localStorage === 'object' ? localStorage : null } catch { return null }
    }

    const exportBundle = (opts = {}) => {
      const storage = resolveStorage(opts.storage)
      const prefs = {}
      if (storage !== null) {
        for (const key of SYNC_KEYS) {
          let val = null
          try { val = storage.getItem(key) } catch { val = null }
          if (typeof val === 'string' && isValidPrefValue(key, val)) {
            prefs[key] = val
          }
        }
      }
      let theme
      if (typeof opts.getTheme === 'function') {
        try {
          const t = opts.getTheme()
          if (typeof t === 'string' && VALID_THEMES.has(t)) theme = t
        } catch { /* 忽略 */ }
      }
      return {
        version: SCHEMA_VERSION,
        app: APP_ID,
        exportedAt: new Date().toISOString(),
        ...(theme !== undefined ? { theme } : {}),
        prefs,
      }
    }

    const validateBundle = (raw) => {
      if (!isPlainObject(raw)) return null
      try {
        if (JSON.stringify(raw).length > MAX_BUNDLE_BYTES) return null
      } catch { return null }
      if (raw.version !== undefined && raw.version !== SCHEMA_VERSION) return null
      if (raw.app !== undefined && raw.app !== APP_ID) return null
      if (!isPlainObject(raw.prefs)) return null
      const prefs = {}
      for (const key of SYNC_KEYS) {
        if (!Object.prototype.hasOwnProperty.call(raw.prefs, key)) continue
        const val = raw.prefs[key]
        if (isValidPrefValue(key, val)) prefs[key] = val
      }
      const theme = typeof raw.theme === 'string' && VALID_THEMES.has(raw.theme) ? raw.theme : undefined
      return {
        version: SCHEMA_VERSION,
        app: APP_ID,
        ...(theme !== undefined ? { theme } : {}),
        prefs,
      }
    }

    const importBundle = (raw, opts = {}) => {
      const bundle = validateBundle(raw)
      if (bundle === null) return { ok: false, applied: 0, cleared: 0 }
      const storage = resolveStorage(opts.storage)
      const replace = opts.replace !== false
      let applied = 0
      let cleared = 0
      if (storage !== null) {
        for (const key of SYNC_KEYS) {
          if (Object.prototype.hasOwnProperty.call(bundle.prefs, key)) {
            try {
              storage.setItem(key, bundle.prefs[key])
              applied += 1
            } catch { /* 存储不可写时跳过 */ }
          } else if (replace) {
            try {
              if (storage.getItem(key) !== null) {
                storage.removeItem(key)
                cleared += 1
              }
            } catch { /* 忽略 */ }
          }
        }
      }
      if (bundle.theme !== undefined && typeof opts.setTheme === 'function') {
        try { opts.setTheme(bundle.theme) } catch { /* 忽略 */ }
      }
      return { ok: true, applied, cleared, theme: bundle.theme }
    }

    const buildInjectScript = (rawBundle, opts = {}) => {
      const bundle = validateBundle(rawBundle)
      if (bundle === null) throw new Error('Invalid preference bundle')
      const force = opts.force === true
      const payload = JSON.stringify(bundle)
      const keysJson = JSON.stringify(SYNC_KEYS)
      const flagJson = JSON.stringify(SEEDED_FLAG)
      return '(function(){'
        + 'var bundle=' + payload + ';'
        + 'var keys=' + keysJson + ';'
        + 'var flag=' + flagJson + ';'
        + 'var force=' + (force ? 'true' : 'false') + ';'
        + 'try{'
        + 'if(!force&&localStorage.getItem(flag)==="1"){'
        + 'return{skipped:true,applied:false,live:false,needsReload:false};'
        + '}'
        + 'if(typeof window.__dshCtbApplyPrefs==="function"){'
        + 'window.__dshCtbApplyPrefs(bundle);'
        + 'localStorage.setItem(flag,"1");'
        + 'return{skipped:false,applied:true,live:true,needsReload:false};'
        + '}'
        + 'for(var i=0;i<keys.length;i++){'
        + 'var k=keys[i];'
        + 'if(Object.prototype.hasOwnProperty.call(bundle.prefs,k)){localStorage.setItem(k,bundle.prefs[k]);}'
        + 'else{localStorage.removeItem(k);}'
        + '}'
        + 'localStorage.setItem(flag,"1");'
        + 'return{skipped:false,applied:true,live:false,needsReload:true};'
        + '}catch(e){'
        + 'return{skipped:false,applied:false,error:String(e)};'
        + '}'
        + '})()'
    }

    return {
      SCHEMA_VERSION,
      SEEDED_FLAG,
      SYNC_KEYS,
      isValidPrefValue,
      exportBundle,
      validateBundle,
      importBundle,
      buildInjectScript,
    }
  },
})
