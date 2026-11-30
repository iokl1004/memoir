// 내 메모 내보내기: 섹션은 폴더, 메모는 Markdown 파일, 그림은 images 폴더에 넣은 zip 하나로 받아요.
// 서버 없이 이 기기의 저장소(store)에서 만들어요. 체험(/demo)에서도 돼요.
import type { Memo, Section } from './api'

// ------------------------------------------------------------------ HTML → Markdown

/** 편집기 본문(TipTap HTML)을 Markdown으로. img는 imageName이 돌려준 경로로 바꿔요. */
export function htmlToMarkdown(html: string, imageName: (src: string) => string = s => s): string {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html')

  const inline = (n: Node): string => {
    if (n.nodeType === Node.TEXT_NODE) return (n.textContent ?? '').replace(/([*_`\\])/g, '\\$1')
    if (!(n instanceof HTMLElement)) return ''
    const kids = () => [...n.childNodes].map(inline).join('')
    switch (n.tagName) {
      case 'STRONG': case 'B': return `**${kids()}**`
      case 'EM': case 'I': return `*${kids()}*`
      case 'S': case 'DEL': return `~~${kids()}~~`
      case 'CODE': return `\`${n.textContent ?? ''}\``
      case 'A': return `[${kids()}](${n.getAttribute('href') ?? ''})`
      case 'BR': return '  \n'
      case 'IMG': return `![](${imageName(n.getAttribute('src') ?? '')})`
      default: return kids()
    }
  }

  const block = (n: Node, indent = ''): string[] => {
    if (n.nodeType === Node.TEXT_NODE) return n.textContent?.trim() ? [indent + inline(n)] : []
    if (!(n instanceof HTMLElement)) return []
    const children = (el: Element, pre = indent) => [...el.childNodes].flatMap(c => block(c, pre))
    switch (n.tagName) {
      case 'P': return [indent + [...n.childNodes].map(inline).join('')]
      case 'H1': case 'H2': case 'H3': case 'H4':
        return [indent + '#'.repeat(Number(n.tagName[1])) + ' ' + [...n.childNodes].map(inline).join('')]
      case 'IMG': return [indent + inline(n)]
      case 'HR': return [indent + '---']
      case 'PRE': return [[indent + '```', ...(n.textContent ?? '').replace(/\n$/, '').split('\n').map(l => indent + l), indent + '```'].join('\n')]
      case 'BLOCKQUOTE': return children(n, indent + '> ')
      case 'UL': case 'OL': {
        const task = n.getAttribute('data-type') === 'taskList'
        // 목록은 한 덩어리로, 항목 사이는 줄만 바꿔요.
        return [[...n.children].flatMap((li, i) => {
          const mark = task ? (li.getAttribute('data-checked') === 'true' ? '- [x] ' : '- [ ] ') : n.tagName === 'OL' ? `${i + 1}. ` : '- '
          // 항목 안의 첫 문단은 표시 뒤에 붙이고, 나머지(하위 목록 등)는 들여써요.
          const lines = [...(task ? li.querySelector(':scope > div') ?? li : li).childNodes].flatMap(c => block(c, ''))
          const [first = '', ...rest] = lines
          return [indent + mark + first, ...rest.map(l => l.split('\n').map(x => indent + '   ' + x).join('\n'))]
        }).join('\n')]
      }
      default: return children(n)
    }
  }

  return [...doc.body.childNodes].flatMap(n => block(n)).join('\n\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'
}

// ------------------------------------------------------------------ zip (압축 없이 담기만)

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc32(data: Uint8Array): number {
  let c = 0xffffffff
  for (const b of data) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/**
 * 파일들을 zip으로 묶어요. 이름은 UTF-8(한글 그대로). 그림은 이미 압축돼 있고 글은 작아서 압축하지 않아요(STORE).
 * shortcut: 4GB 넘는 zip(ZIP64)은 못 만들어요. 그림 저장 공간이 한 사람에 50MB라 넘을 일이 없어요.
 */
export function makeZip(files: { name: string; data: Uint8Array }[], date = new Date()): Blob {
  const enc = new TextEncoder()
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1)
  const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
  const parts: BlobPart[] = []
  const central: Uint8Array[] = []
  let offset = 0
  for (const f of files) {
    const name = enc.encode(f.name)
    const crc = crc32(f.data)
    const head = new DataView(new ArrayBuffer(30))
    head.setUint32(0, 0x04034b50, true)
    head.setUint16(4, 20, true)
    head.setUint16(6, 0x0800, true) // 이름이 UTF-8
    head.setUint16(10, time, true)
    head.setUint16(12, day, true)
    head.setUint32(14, crc, true)
    head.setUint32(18, f.data.length, true)
    head.setUint32(22, f.data.length, true)
    head.setUint16(26, name.length, true)
    parts.push(head.buffer, name, f.data as Uint8Array<ArrayBuffer>)

    const dir = new DataView(new ArrayBuffer(46))
    dir.setUint32(0, 0x02014b50, true)
    dir.setUint16(4, 20, true)
    dir.setUint16(6, 20, true)
    dir.setUint16(8, 0x0800, true)
    dir.setUint16(12, time, true)
    dir.setUint16(14, day, true)
    dir.setUint32(16, crc, true)
    dir.setUint32(20, f.data.length, true)
    dir.setUint32(24, f.data.length, true)
    dir.setUint16(28, name.length, true)
    dir.setUint32(42, offset, true)
    central.push(new Uint8Array(dir.buffer), name)
    offset += 30 + name.length + f.data.length
  }
  const size = central.reduce((n, c) => n + c.length, 0)
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, files.length, true)
  end.setUint16(10, files.length, true)
  end.setUint32(12, size, true)
  end.setUint32(16, offset, true)
  return new Blob([...parts, ...central as Uint8Array<ArrayBuffer>[], end.buffer], { type: 'application/zip' })
}

// ------------------------------------------------------------------ 메모 → 파일들

/** 파일·폴더 이름에 쓸 수 없는 글자를 바꾸고, 같은 이름이 있으면 " (2)"를 붙여요. */
function namer() {
  const used = new Set<string>()
  return (dir: string, base: string, ext: string) => {
    const clean = base.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/^[.\s]+|[.\s]+$/g, '').slice(0, 80) || '제목 없음'
    let name = `${dir}${clean}${ext}`
    for (let i = 2; used.has(name.toLowerCase()); i++) name = `${dir}${clean} (${i})${ext}`
    used.add(name.toLowerCase())
    return name
  }
}

const EXT: Record<string, string> = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp', 'image/svg+xml': '.svg' }
const timeFmt = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short' })

/**
 * 메모와 섹션으로 zip에 넣을 파일들을 만들어요. image(번호)는 그 그림 파일을 돌려줘요(못 받으면 undefined).
 * 섹션은 폴더(하위 섹션은 그 안), 미분류는 맨 바깥이에요.
 */
export async function memoFiles(memos: Memo[], sections: Section[], image: (id: number) => Promise<Blob | undefined>) {
  const enc = new TextEncoder()
  const byId = new Map(sections.map(s => [s.id, s]))
  const folderName = namer()
  const folders = new Map<number, string>()
  const folderOf = (id: number): string => {
    const s = byId.get(id)
    if (!s || s.isDefault) return ''
    if (!folders.has(id)) folders.set(id, folderName(folderOf(s.parentId ?? -1), s.name, '/'))
    return folders.get(id)!
  }
  const fileName = namer()
  const files: { name: string; data: Uint8Array }[] = []
  const images = new Map<string, string>()

  for (const m of [...memos].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const dir = folderOf(m.sectionId)
    const up = '../'.repeat(dir.split('/').length - 1)
    const html = m.contentHtml ?? m.content.split('\n').map(l => `<p>${l.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>`).join('')
    // 그림 주소 "/img/번호" → images/번호.확장자 (먼저 다 받아 둬요)
    for (const [, id] of html.matchAll(/src="\/img\/(-?\d+)"/g)) {
      if (images.has(id)) continue
      const blob = await image(Number(id)).catch(() => undefined)
      if (!blob) { images.set(id, ''); continue }
      const name = `images/${id.replace('-', 'n')}${EXT[blob.type] ?? ''}`
      images.set(id, name)
      files.push({ name, data: new Uint8Array(await blob.arrayBuffer()) })
    }
    const body = htmlToMarkdown(html, src => {
      const name = images.get(/^\/img\/(-?\d+)$/.exec(src)?.[1] ?? '')
      return name ? up + name : src
    })
    const head = `# ${m.title || '제목 없음'}\n\n> 작성 ${timeFmt.format(new Date(m.createdAt))} · 수정 ${timeFmt.format(new Date(m.updatedAt))}${m.pinned ? ' · 고정' : ''}\n\n`
    files.push({ name: fileName(dir, m.title || '제목 없음', '.md'), data: enc.encode(head + body) })
  }
  return files
}
