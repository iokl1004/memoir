import { describe, expect, it, vi } from 'vitest'
import { remote } from './api'
import { DEMO_USER } from './demo'
import { store } from './store'

// 진짜 Supabase 클라이언트는 만들지 않아요(서버를 부르면 아래 확인에서 걸려요).
vi.mock('./supabase', () => ({ supabase: {}, authStorage: {}, AUTO_LOGIN_KEY: 'memoir-auto-login' }))

// 체험(/demo)에서 저장소의 모든 쓰기가 메모리에서만 돌고 서버는 한 번도 부르지 않는지 봐요.
describe('체험 모드 저장소', () => {
  it('예시 메모로 열리고, 모든 기능이 서버 없이 돌아가요', async () => {
    const calls = Object.keys(remote).map(k => vi.spyOn(remote, k as keyof typeof remote))
    await store.open(DEMO_USER)

    const sections = await store.sections()
    expect(sections.map(s => s.name)).toEqual(['미분류', '회사', '회의록', '공부', '영어', '생활'])
    const life = sections.find(s => s.name === '생활')!
    const all = await store.memos({}, 'UPDATED_DESC', 0, 50)
    expect(all.items[0].title).toBe('memoir 체험 안내')
    expect((await store.trash()).length).toBe(1)

    // 섹션 만들기, 이름 바꾸기, 옮기기
    await store.createSection('운동', null)
    const gym = (await store.sections()).find(s => s.name === '운동')!
    await store.renameSection(gym.id, '헬스')
    await store.moveSection(gym.id, life.id)
    expect((await store.sections()).find(s => s.id === gym.id)).toMatchObject({ name: '헬스', parentId: life.id })

    // 새 메모와 고치기, 검색
    const made = await store.createMemo({ sectionId: gym.id, title: '하체 운동', contentHtml: '<p>스쿼트</p>', content: '스쿼트' })
    await store.updateMemo(made.id, { sectionId: gym.id, title: '하체 운동', contentHtml: '<p>스쿼트 런지</p>', content: '스쿼트 런지' }, made)
    expect((await store.memo(made.id)).content).toBe('스쿼트 런지')
    expect((await store.memos({ q: '런지' }, 'UPDATED_DESC', 0)).items.map(m => m.id)).toEqual([made.id])

    // 고정, 섹션 옮기기, 순서 바꾸기
    const [a, b] = (await store.memos({ sectionId: life.id }, 'CUSTOM', 0)).items
    await store.pinMemos([b.id], true)
    expect((await store.memo(b.id)).pinned).toBe(true)
    await store.moveMemos([a.id], gym.id)
    expect((await store.memo(a.id)).sectionId).toBe(gym.id)
    await store.moveMemo(made.id, a.id, null)

    // 그림: 이 탭에만 두고 주소를 돌려줘요
    const { id: img } = await store.uploadImage(new Blob(['GIF89a'], { type: 'image/gif' }))
    expect(img).toBeLessThan(0)
    expect(await store.imageSrc(img)).toMatch(/^blob:/)

    // 휴지통: 넣고, 되살리고, 완전히 지우기. 섹션 지우기
    await store.deleteMemos([made.id])
    expect((await store.trash()).map(m => m.id)).toContain(made.id)
    await store.restoreMemos([made.id])
    expect((await store.memo(made.id)).deletedAt).toBeNull()
    await store.deleteMemo(made.id)
    await store.purgeMemos([made.id])
    await expect(store.memo(made.id)).rejects.toThrow()
    await store.deleteSection(gym.id)
    expect((await store.sections()).some(s => s.id === gym.id)).toBe(false)

    expect(store.pending()).toBe(0)
    for (const spy of calls) expect(spy).not.toHaveBeenCalled()

    // 다시 열면 처음 예시로 돌아가요
    store.close()
    await store.open(DEMO_USER)
    expect((await store.sections()).length).toBe(6)
    store.close()
  })
})
