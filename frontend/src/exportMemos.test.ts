import { describe, expect, it } from 'vitest'
import { makeZip } from './exportMemos'

describe('makeZip', () => {
  it('파일을 STORE 방식으로 담고, CRC와 목록 위치를 맞게 적어요', async () => {
    const hello = new TextEncoder().encode('hello')
    const name = '회사/메모.md'
    const zip = new DataView(await makeZip([{ name, data: hello }]).arrayBuffer())
    const nameLen = new TextEncoder().encode(name).length

    expect(zip.getUint32(0, true)).toBe(0x04034b50)
    expect(zip.getUint16(6, true)).toBe(0x0800) // UTF-8 이름
    expect(zip.getUint32(14, true)).toBe(0x3610a686) // crc32("hello")
    expect(zip.getUint32(18, true)).toBe(5)

    const end = zip.byteLength - 22
    expect(zip.getUint32(end, true)).toBe(0x06054b50)
    expect(zip.getUint16(end + 10, true)).toBe(1)
    const dirAt = zip.getUint32(end + 16, true)
    expect(dirAt).toBe(30 + nameLen + 5)
    expect(zip.getUint32(dirAt, true)).toBe(0x02014b50)
    expect(zip.getUint32(dirAt + 42, true)).toBe(0) // 첫 파일은 맨 앞
  })
})
