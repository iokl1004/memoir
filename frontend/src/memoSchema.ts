import Image from '@tiptap/extension-image'

/** 그림 기능 전에 쓴 메모(글자만)를 문단 HTML로 바꿔요. */
export function textToHtml(text: string): string {
  const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  return text.split('\n').map(line => `<p>${escape(line)}</p>`).join('')
}

/** 그림 번호(data-img)를 편집기 안에서도 잃지 않게 해요. 저장할 때 이 번호로 "/img/번호" 주소를 만들어요. */
export const MemoImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      imageId: {
        default: null,
        parseHTML: el => el.getAttribute('data-img'),
        renderHTML: attrs => (attrs.imageId ? { 'data-img': attrs.imageId } : {}),
      },
    }
  },
})
