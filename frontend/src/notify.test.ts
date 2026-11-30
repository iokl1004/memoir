import { describe, expect, it } from 'vitest'
import { josa } from './notify'

describe('josa', () => {
  it('받침에 맞는 조사를 골라요', () => {
    expect(josa("'단어장'", '을')).toBe('을')
    expect(josa("'체험 안내'", '을')).toBe('를')
    expect(josa('메모 3개', '을')).toBe('를')
    expect(josa("'공부'", '로')).toBe('로')
    expect(josa("'생활'", '로')).toBe('로')
    expect(josa("'회사 / 회의록'", '로')).toBe('으로')
    expect(josa("'SQL'", '을')).toBe('을(를)')
  })
})
