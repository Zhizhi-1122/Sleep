import { createHash, randomBytes, randomInt } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ApiError, fields, requireInput, validEnvelope, validVersion } from './validate.mjs'

const HOUR = 3600_000
const INVITE_TTL = HOUR / 2
const STAR_TTL = 18 * HOUR
const ROOM_TTL = 90 * 24 * HOUR
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const freshToken = () => randomBytes(32).toString('base64url')

function invalidToken() {
  throw new ApiError(404, '口令已失效，请检查口令或重新连接。', 'TOKEN_INVALID')
}
function keyFor(token) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) invalidToken()
  return createHash('sha256').update(token).digest('hex')
}
function conflict() {
  throw new ApiError(409, '另一台设备已更新备份，请重新读取再决定是否覆盖。', 'VERSION_CONFLICT')
}
function inviteCode() {
  let code = ''
  for (let i = 0; i < 8; i++) code += ALPHABET[randomInt(ALPHABET.length)]
  return code
}

export function openStore(dir, now = Date.now) {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(join(dir, 'moon.sqlite'), { timeout: 3000 })
  db.exec(`PRAGMA secure_delete=ON;
    PRAGMA journal_mode=DELETE;
    PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS pairings(
      id INTEGER PRIMARY KEY, owner TEXT NOT NULL UNIQUE, guest TEXT UNIQUE,
      invite TEXT UNIQUE, expires_at INTEGER NOT NULL,
      owner_at INTEGER, owner_message TEXT, guest_at INTEGER, guest_message TEXT
    );
    CREATE INDEX IF NOT EXISTS pair_expiry ON pairings(expires_at);
    CREATE TABLE IF NOT EXISTS vaults(
      key TEXT PRIMARY KEY, version INTEGER NOT NULL DEFAULT 0,
      data TEXT, updated_at INTEGER NOT NULL
    );`)

  const pairByToken = db.prepare('SELECT * FROM pairings WHERE owner = ? OR guest = ?')
  const createRoom = db.prepare('INSERT INTO pairings(owner,invite,expires_at) VALUES(?,?,?)')
  const joinRoom = db.prepare(`UPDATE pairings SET guest=?,invite=NULL,expires_at=?
      WHERE invite=? AND guest IS NULL AND expires_at>?`)
  const roomDelete = db.prepare('DELETE FROM pairings WHERE id=?')
  const purgeRooms = db.prepare('DELETE FROM pairings WHERE expires_at<=?')
  const starStmts = new Map(['owner', 'guest'].map(role => [role, {
    expired: db.prepare('UPDATE pairings SET '+role+'_at=NULL,'+role+'_message=NULL WHERE '+role+'_at<=?'),
    update: db.prepare('UPDATE pairings SET '+role+'_at=?,'+role+'_message=?,expires_at=? WHERE id=?')
  }]))
  const createBackup = db.prepare('INSERT INTO vaults(key,updated_at) VALUES(?,?)')
  const getBackup = db.prepare('SELECT version,data,updated_at AS updatedAt FROM vaults WHERE key=?')
  const writeBackup = db.prepare(`UPDATE vaults SET version=version+1,data=?,updated_at=?
     WHERE key=? AND version=?`)
  const deleteBackup = db.prepare('DELETE FROM vaults WHERE key=? AND version=?')

  function atomic(operation) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = operation()
      db.exec('COMMIT')
      return result
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  }
  function purge() {
    const t = now()
    purgeRooms.run(t)
    for (const step of starStmts.values()) step.expired.run(t - STAR_TTL)
  }
  purge()
  function pair(action, input) {
    const t = now()
    if (action === 'create') {
      fields(input, [])
      const token = freshToken()
      let code
      do { code = inviteCode() }
      while (db.prepare('SELECT 1 FROM pairings WHERE invite=?').get(code))
      const expiresAt = t + INVITE_TTL
      createRoom.run(keyFor(token), code, expiresAt)
      return { token, code, expiresAt }
    }
    if (action === 'join') {
      fields(input, ['code'])
      const code = typeof input.code === 'string' ? input.code.trim().toUpperCase() : ''
      requireInput(/^[A-Z2-9]{8}$/.test(code), '请输入 8 位邀请码。')
      const token = freshToken()
      const { changes } = joinRoom.run(keyFor(token), t + ROOM_TTL, code, t)
      if (changes !== 1) throw new ApiError(404, '邀请码已使用、无效或已过期。', 'INVITE_INVALID')
      return { token }
    }
    fields(input, action === 'send' ? ['token','message'] : ['token'])
    const key = keyFor(input.token)
    let row = pairByToken.get(key, key)
    if (!row || row.expires_at <= t) invalidToken()
    const role = row.owner === key ? 'owner' : 'guest'
    if (action === 'leave') {
      roomDelete.run(row.id)
      return { ok: true }
    }
    if (action === 'send' || action === 'retract') {
      const sending = action === 'send'
      const value = input.message === undefined ? '' : input.message
      requireInput(typeof value === 'string' && [...value].length <= 80 &&
        !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(value),
        '晚安留言限一行，最多 80 个字。')
      const ttl = sending && row.guest ? t + ROOM_TTL : row.expires_at
      starStmts.get(role).update.run(sending ? t : null, sending ? value.trim() : null, ttl, row.id)
      row = pairByToken.get(key, key)
    }
    function star(side) {
      const at = row[side + '_at']
      return at != null && at > t - STAR_TTL ? { at, message: row[side + '_message'] } : null
    }
    return {
      paired: !!row.guest, code: row.invite || '', expiresAt: row.guest ? 0 : row.expires_at,
      me: star(role), other: star(role === 'owner' ? 'guest' : 'owner')
    }
  }

  function backup(action, input) {
    const t = now()
    if (action === 'create') {
      fields(input, [])
      const token = freshToken()
      createBackup.run(keyFor(token), t)
      return { token, version: 0 }
    }
    fields(input, action === 'read' ? ['token'] :
      action === 'write' ? ['token','version','data'] : ['token','version'])
    const key = keyFor(input.token)
    if (action === 'read') return getBackup.get(key) || invalidToken()
    validVersion(input.version)
    // The conditional update/delete is the only write. A stale version never wins.
    if (action === 'write') {
      validEnvelope(input.data)
      if (writeBackup.run(input.data,t,key,input.version).changes) {
        return { version: input.version + 1, updatedAt: t }
      }
    } else if (action === 'delete' && deleteBackup.run(key,input.version).changes) {
      return { ok: true }
    }
    if (!getBackup.get(key)) invalidToken()
    conflict()
  }

  return {
    pair: (action, input) => atomic(() => pair(action, input)), backup,
    purge, close: () => db.close()
  }
}
