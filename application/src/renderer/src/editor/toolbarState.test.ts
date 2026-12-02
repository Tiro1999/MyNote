import { Editor, type JSONContent } from '@tiptap/core'
import { afterEach, describe, expect, it } from 'vitest'
import { buildExtensions } from './extensions'
import { toolbarState } from './toolbarState'

const extensions = buildExtensions([])
const editors: Editor[] = []
const paragraph: JSONContent = { type: 'paragraph', content: [{ type: 'text', text: 'A' }] }

afterEach(() => editors.splice(0).forEach((editor) => editor.destroy()))

// The caret starts in the first block
function editorOn(block: JSONContent): Editor {
  const editor = new Editor({ extensions, content: { type: 'doc', content: [block] } })
  editors.push(editor)
  return editor
}

// A caret in a paragraph; 'heading:2' stands for isActive('heading', { level: 2 })
function editorWith(...active: string[]): Editor {
  const isActive = (name: string, attributes?: { level?: number }): boolean =>
    active.includes(attributes?.level === undefined ? name : `${name}:${attributes.level}`)
  return Object.assign(editorOn(paragraph), { isActive })
}

describe('toolbarState', () => {
  it('has nothing active in plain text', () => {
    const { linkable, ...active } = toolbarState(editorWith())
    const states = Object.values(active)
    expect(states).toHaveLength(11)
    expect(states.every((on) => on === false)).toBe(true)
    expect(linkable).toBe(true)
  })

  it('reports each mark, block and heading level on its own', () => {
    expect(toolbarState(editorWith('bold', 'underline', 'heading:2', 'orderedList'))).toEqual({
      bold: true,
      italic: false,
      underline: true,
      strike: false,
      heading1: false,
      heading2: true,
      heading3: false,
      bulletList: false,
      orderedList: true,
      codeBlock: false,
      link: false,
      linkable: true
    })
  })

  it('reports a link under the caret', () => {
    expect(toolbarState(editorWith('link')).link).toBe(true)
  })

  it('reports a code block as no place for a link, so the hyperlink button is disabled there', () => {
    expect(toolbarState(editorOn({ type: 'codeBlock', content: [{ type: 'text', text: 'code' }] })).linkable).toBe(false)
  })
})
