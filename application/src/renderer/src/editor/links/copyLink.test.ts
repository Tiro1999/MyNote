import { Editor, getSchema, type JSONContent } from '@tiptap/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useNavigationStore } from '@renderer/navigation'
import { isValidId } from '@renderer/storage'
import { buildExtensions } from '../extensions'
import { BOX_LABEL_LENGTH, boxLabel, copyHeadingLink, copyTextBoxLink } from './copyLink'

const { copyText, notify } = vi.hoisted(() => ({ copyText: vi.fn(), notify: vi.fn() }))

vi.mock('./clipboard', () => ({ copyText }))

vi.mock('@renderer/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@renderer/ui')>()),
  notify
}))

const extensions = buildExtensions([])
const schema = getSchema(extensions)
const place = { page: { kind: 'page' as const, id: 'p1' }, boxId: 'b1' }

const heading = (text: string, id: string | null = null): JSONContent => ({
  type: 'heading',
  attrs: { level: 2, id },
  content: text ? [{ type: 'text', text }] : []
})
const paragraph = (text: string): JSONContent => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] })
const docJson = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content })

const editors: Editor[] = []

function editorWith(...content: JSONContent[]): Editor {
  const editor = new Editor({ extensions, content: docJson(...content) })
  editors.push(editor)
  return editor
}

afterEach(() => {
  editors.splice(0).forEach((editor) => editor.destroy())
  useNavigationStore.setState({ copied: null })
  vi.clearAllMocks()
})

describe('boxLabel', () => {
  const label = (...content: JSONContent[]): string => boxLabel(schema.nodeFromJSON(docJson(...content)))

  it('labels a box by its first heading, also below other text', () => {
    expect(label(paragraph('Intro'), heading('Pumpe – Wartung'), heading('Später'))).toBe('Pumpe – Wartung')
  })

  it('takes the first text when the box has no heading with text', () => {
    expect(label(heading(''), paragraph(''), paragraph('  Erste Zeile  '), paragraph('Zweite'))).toBe('Erste Zeile')
  })

  it('takes the first line of a text, which ends at a hard break', () => {
    const lines = (...texts: string[]): JSONContent => ({
      type: 'paragraph',
      content: texts.flatMap((text, index) => [...(index ? [{ type: 'hardBreak' }] : []), ...(text ? [{ type: 'text', text }] : [])])
    })
    expect(label(lines(' Erste Zeile ', 'Zweite'))).toBe('Erste Zeile')
    expect(label(lines('', 'Nach einer leeren Zeile'))).toBe('Nach einer leeren Zeile')
    expect(label(lines('x'.repeat(80), 'y'))).toBe('x'.repeat(BOX_LABEL_LENGTH))
  })

  it(`cuts the label to ${BOX_LABEL_LENGTH} characters`, () => {
    expect(BOX_LABEL_LENGTH).toBe(60)
    expect(label(paragraph('x'.repeat(80)))).toBe('x'.repeat(60))
    expect(label(paragraph('😀'.repeat(61)))).toBe('😀'.repeat(60))
  })

  it('is empty for a box without text', () => {
    expect(label(paragraph(''))).toBe('')
  })
})

describe('copyHeadingLink', () => {
  it('copies a heading link, remembers it with the heading text and confirms', async () => {
    const editor = editorWith(heading('Pumpe – Wartung', 'h1'))
    await copyHeadingLink(editor, 0, place)
    const link = 'mynote://heading/h1?page=page:p1&box=b1'
    expect(copyText).toHaveBeenCalledWith(link)
    expect(useNavigationStore.getState().copied).toEqual({ link, text: 'Pumpe – Wartung' })
    expect(notify).toHaveBeenCalledWith('Heading link copied.')
  })

  it('gives a heading without an id a new one and links that', async () => {
    const editor = editorWith(paragraph('Intro'), heading('Pumpe'))
    await copyHeadingLink(editor, 7, place)
    const id: unknown = editor.state.doc.nodeAt(7)?.attrs.id
    expect(isValidId(id)).toBe(true)
    expect(copyText).toHaveBeenCalledWith(`mynote://heading/${String(id)}?page=page:p1&box=b1`)
  })

  it('reports a failed clipboard write and remembers nothing', async () => {
    copyText.mockRejectedValueOnce(new Error('The clipboard is busy'))
    await copyHeadingLink(editorWith(heading('Pumpe', 'h1')), 0, place)
    expect(notify).toHaveBeenCalledWith("Couldn't copy the link: The clipboard is busy", 'error')
    expect(notify).toHaveBeenCalledTimes(1)
    expect(useNavigationStore.getState().copied).toBeNull()
  })
})

describe('copyTextBoxLink', () => {
  it('copies a text box link, remembers it with the box label and confirms', async () => {
    await copyTextBoxLink(editorWith(paragraph('Intro'), heading('Pumpe')), place)
    const link = 'mynote://box/b1?page=page:p1'
    expect(copyText).toHaveBeenCalledWith(link)
    expect(useNavigationStore.getState().copied).toEqual({ link, text: 'Pumpe' })
    expect(notify).toHaveBeenCalledWith('Text box link copied.')
  })

  it('reports a failed clipboard write and remembers nothing', async () => {
    copyText.mockRejectedValueOnce('denied')
    await copyTextBoxLink(editorWith(paragraph('Intro')), place)
    expect(notify).toHaveBeenCalledWith("Couldn't copy the link: denied", 'error')
    expect(useNavigationStore.getState().copied).toBeNull()
  })
})
