export class ApiError extends Error {
  constructor(status, message, code = 'INVALID_REQUEST') {
    super(message)
    this.status = status
    this.code = code
  }
}

export function requireInput(test, message = '请求内容不正确，请检查后重试。') {
  if (!test) throw new ApiError(400, message)
}

// Reject unexpected data rather than forwarding a wider object than the user approved.
export function fields(input, keys) {
  requireInput(input && typeof input === 'object' && !Array.isArray(input) &&
    Object.keys(input).every(key => keys.includes(key)), '请求中有不支持的字段。')
}

export function validVersion(v) {
  requireInput(Number.isSafeInteger(v) && v >= 0, '请先读取备份版本。')
}

export const DATA_LIMIT = 1024 * 1024
export function validEnvelope(value) {
  if (typeof value === 'string' && value.length > DATA_LIMIT) {
    throw new ApiError(413, '密文超过 1 MiB，请减小备份后重试。', 'TOO_LARGE')
  }
  requireInput(typeof value === 'string' && value.startsWith('MOON2.'), '只接受枕星月眠的加密备份。')
  const base64 = value.slice(6)
  const decoded = Buffer.from(base64, 'base64')
  // Salt, IV, encrypted bytes and authentication tag. Decryption stays on the client.
  requireInput(decoded.length > 16 + 12 + 16 && decoded.toString('base64') === base64,
    '备份格式不正确，请重新加密。')
}
