import { createCipheriv, createDecipheriv, randomBytes, scrypt } from 'node:crypto'

export function getKey(input: string, salt: Uint8Array) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(input, salt, 32, { N: 65536, r: 8, p: 2, maxmem: 96 * 1024 * 1024 }, (err, key) =>
      err ? reject(err) : resolve(key),
    )
  })
}

// Preserve the original backup format. Binding ciphertext to its purpose also
// prevents a valid blob from being substituted for a different account or photo.
export function encrypt(data: Uint8Array, context: string, key: Buffer) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(Buffer.from(context))
  const payload = Buffer.concat([cipher.update(data), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), payload])
}
export function decrypt(data: Uint8Array, context: string, key: Buffer) {
  const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12))
  decipher.setAAD(Buffer.from(context))
  decipher.setAuthTag(data.subarray(12, 28))
  return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()])
}
