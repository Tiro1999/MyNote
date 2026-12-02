import { Editor, getSchema, isMarkActive, type JSONContent } from '@tiptap/core'
import { EditorState, NodeSelection, TextSelection } from '@tiptap/pm/state'
import { afterEach, describe, expect, it } from 'vitest'
import { buildExtensions } from '../extensions'
import { BLOCKED_LINK_INPUTS } from './blockedUrls.testing'
import {
  applyHyperlink,
  canLink,
  linkAtSelection,
  menuSelection,
  menuStart,
  targetHint,
  type MenuForm,
  type MenuStart
} from './hyperlinkForm'

const copied = { link: 'mynote://heading/h1?page=page:p1&box=b1', text: 'Pumpe – Wartung' }
const boxLink = 'mynote://box/b1?page=page:p1'
const nothing = { selectedText: '', linkHref: null, linkText: null }

function fakeEditor(empty = false): { editor: Editor; calls: string[] } {
  const calls: string[] = []
  const chain = {
    focus: () => {
      calls.push('focus')
      return chain
    },
    extendMarkRange: (name: string) => {
      calls.push(`extendMarkRange ${name}`)
      return chain
    },
    setLink: (attributes: { href: string }) => {
      calls.push(`setLink ${attributes.href}`)
      return chain
    },
    unsetLink: () => {
      calls.push('unsetLink')
      return chain
    },
    insertContent: (content: unknown) => {
      calls.push(`insertContent ${JSON.stringify(content)}`)
      return chain
    },
    unsetMark: (name: string) => {
      calls.push(`unsetMark ${name}`)
      return chain
    },
    run: () => {
      calls.push('run')
      return true
    }
  }
  const editor = { chain: () => chain, state: { selection: { empty } } } as unknown as Editor
  return { editor, calls }
}

const start = (over: Partial<MenuStart> = {}): MenuStart => ({ tab: 'web', label: '', target: '', editing: false, ...over })
const linked = (text: string, href: string): string =>
  `insertContent ${JSON.stringify({ type: 'text', text, marks: [{ type: 'link', attrs: { href } }] })}`

describe('menuStart', () => {
  it('starts on the link under the caret', () => {
    expect(menuStart({ selectedText: '', linkHref: boxLink, linkText: 'Pumpe' }, null)).toEqual({
      tab: 'internal',
      label: 'Pumpe',
      target: boxLink,
      editing: true
    })
  })

  it('starts a web link on the Web tab, also with a copied link waiting', () => {
    expect(menuStart({ selectedText: '', linkHref: 'https://a.de', linkText: 'A' }, copied)).toEqual({
      tab: 'web',
      label: 'A',
      target: 'https://a.de',
      editing: true
    })
  })

  it('prefills a copied internal link, with its text when nothing is selected', () => {
    expect(menuStart(nothing, copied)).toEqual({ tab: 'internal', label: copied.text, target: copied.link, editing: false })
  })

  it('keeps the selected text as label over the copied text', () => {
    expect(menuStart({ ...nothing, selectedText: 'hier' }, copied).label).toBe('hier')
  })

  it('starts on Web with the selection and no target otherwise', () => {
    expect(menuStart({ ...nothing, selectedText: 'hier' }, null)).toEqual({ tab: 'web', label: 'hier', target: '', editing: false })
    expect(menuStart(nothing, null)).toEqual({ tab: 'web', label: '', target: '', editing: false })
  })
})

describe('menuSelection', () => {
  const schema = getSchema(buildExtensions([]))
  const link = (href: string): JSONContent['marks'] => [{ type: 'link', attrs: { href } }]
  // "Siehe " is 1..7, "Pumpe" 7..12, " hier" 12..17
  const doc = schema.nodeFromJSON({
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Siehe ' },
          { type: 'text', text: 'Pumpe', marks: link(boxLink) },
          { type: 'text', text: ' hier' }
        ]
      }
    ]
  })
  const at = (from: number, to = from): ReturnType<typeof menuSelection> =>
    menuSelection(EditorState.create({ doc, selection: TextSelection.create(doc, from, to) }))

  it('reads the whole link around the caret', () => {
    expect(at(9)).toEqual({ selectedText: '', linkHref: boxLink, linkText: 'Pumpe' })
  })

  it('reads the selected text and no link outside one', () => {
    expect(at(13, 17)).toEqual({ selectedText: 'hier', linkHref: null, linkText: null })
  })

  it('sees no link when the selection reaches past it', () => {
    expect(at(8, 14)).toEqual({ selectedText: 'umpe h', linkHref: null, linkText: null })
  })

  it('sees no link at a caret right before one', () => {
    expect(at(7)).toEqual(nothing)
  })

  // applyHyperlink ends an inserted link with unsetMark, which leaves stored marks without the link
  it('sees no link at a caret right after an inserted one', () => {
    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 12), storedMarks: [] })
    expect(menuSelection(state)).toEqual(nothing)
  })

  it("agrees with the toolbar's isActive('link') at every caret", () => {
    for (let pos = 1; pos <= 17; pos++) {
      const state = EditorState.create({ doc, selection: TextSelection.create(doc, pos) })
      expect(menuSelection(state).linkHref !== null, `caret at ${pos}`).toBe(isMarkActive(state, 'link'))
    }
  })
})

describe('linkAtSelection', () => {
  const schema = getSchema(buildExtensions([]))
  const doc = schema.nodeFromJSON({
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Pumpe', marks: [{ type: 'link', attrs: { href: boxLink } }] }] }]
  })

  it('gives the href and the whole range of the link the caret is on', () => {
    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 3) })
    expect(linkAtSelection(state)).toEqual({ href: boxLink, from: 1, to: 6 })
  })
})

describe('applyHyperlink', () => {
  it('sets the link on the selected text when the label is unchanged', () => {
    const { editor, calls } = fakeEditor()
    const form: MenuForm = { tab: 'internal', label: 'hier', target: copied.link }
    expect(applyHyperlink(editor, form, start({ tab: 'internal', label: 'hier', target: copied.link }))).toBe('done')
    expect(calls).toEqual(['focus', `setLink ${copied.link}`, 'run'])
  })

  it('sets the typed web address with https:// in front when the scheme is missing', () => {
    const { editor, calls } = fakeEditor()
    expect(applyHyperlink(editor, { tab: 'web', label: 'hier', target: ' example.com/x ' }, start({ label: 'hier' }))).toBe('done')
    expect(calls).toEqual(['focus', 'setLink https://example.com/x', 'run'])
  })

  it('keeps an http, https or mailto address as typed', () => {
    for (const target of ['http://a.de', 'https://a.de/b?c=d', 'mailto:someone@example.com']) {
      const { editor, calls } = fakeEditor()
      expect(applyHyperlink(editor, { tab: 'web', label: 'x', target }, start({ label: 'x' }))).toBe('done')
      expect(calls).toContain(`setLink ${target}`)
    }
  })

  it('inserts the label as linked text without a selection and ends the link after it', () => {
    const { editor, calls } = fakeEditor(true)
    const form: MenuForm = { tab: 'internal', label: copied.text, target: copied.link }
    expect(applyHyperlink(editor, form, start({ tab: 'internal', label: copied.text, target: copied.link }))).toBe('done')
    expect(calls).toEqual(['focus', linked(copied.text, copied.link), 'unsetMark link', 'run'])
  })

  it('keeps the linked text while editing with an unchanged label', () => {
    const { editor, calls } = fakeEditor(true)
    const editing = start({ tab: 'internal', label: 'Pumpe', target: boxLink, editing: true })
    expect(applyHyperlink(editor, { tab: 'internal', label: 'Pumpe', target: copied.link }, editing)).toBe('done')
    expect(calls).toEqual(['focus', 'extendMarkRange link', `setLink ${copied.link}`, 'run'])
  })

  it('replaces the linked text when the label changed while editing', () => {
    const { editor, calls } = fakeEditor(true)
    const editing = start({ tab: 'internal', label: 'Pumpe', target: boxLink, editing: true })
    expect(applyHyperlink(editor, { tab: 'internal', label: 'Die Pumpe', target: boxLink }, editing)).toBe('done')
    expect(calls).toEqual(['focus', 'extendMarkRange link', linked('Die Pumpe', boxLink), 'unsetMark link', 'run'])
  })

  it('removes the link for a blank target', () => {
    for (const target of ['', '   ']) {
      const { editor, calls } = fakeEditor()
      expect(applyHyperlink(editor, { tab: 'web', label: '', target }, start({ editing: true }))).toBe('done')
      expect(calls).toEqual(['focus', 'extendMarkRange link', 'unsetLink', 'run'])
    }
  })

  it.each(BLOCKED_LINK_INPUTS)('rejects %j on the Web tab and changes nothing', (input) => {
    const { editor, calls } = fakeEditor()
    expect(applyHyperlink(editor, { tab: 'web', label: 'x', target: input }, start({ label: 'x' }))).toBe('web-invalid')
    expect(calls).toEqual([])
  })

  it('rejects an internal link on the Web tab', () => {
    const { editor, calls } = fakeEditor()
    expect(applyHyperlink(editor, { tab: 'web', label: 'x', target: boxLink }, start({ label: 'x' }))).toBe('web-invalid')
    expect(calls).toEqual([])
  })

  it('rejects a web URL on the Internal tab and a blank label', () => {
    const { editor, calls } = fakeEditor()
    const internal = start({ tab: 'internal' })
    expect(applyHyperlink(editor, { tab: 'internal', label: 'x', target: 'https://a.de' }, internal)).toBe('internal-invalid')
    expect(applyHyperlink(editor, { tab: 'internal', label: 'x', target: 'mynote://box/b1' }, internal)).toBe('internal-invalid')
    expect(applyHyperlink(editor, { tab: 'internal', label: '  ', target: boxLink }, internal)).toBe('label-missing')
    expect(applyHyperlink(editor, { tab: 'web', label: '', target: 'https://a.de' }, start())).toBe('label-missing')
    expect(calls).toEqual([])
  })
})

describe('applyHyperlink in an editor', () => {
  const extensions = buildExtensions([])
  const editors: Editor[] = []

  function editorWith(...content: JSONContent[]): Editor {
    const editor = new Editor({ extensions, content: { type: 'doc', content } })
    editors.push(editor)
    return editor
  }

  // Each text in document order with its marks, a link as its href
  function texts(editor: Editor): string[][] {
    const found: string[][] = []
    editor.state.doc.descendants((node) => {
      if (!node.isText) return
      const marks = node.marks.map((mark) => (mark.type.name === 'link' ? String(mark.attrs.href) : mark.type.name))
      found.push([node.text ?? '', ...marks])
    })
    return found
  }

  // The menu as it opens on the editor, then submitted with the given label and target
  function submit(editor: Editor, label: string, target: string, copiedLink: typeof copied | null = null): void {
    const begin = menuStart(menuSelection(editor.state), copiedLink)
    expect(applyHyperlink(editor, { tab: 'internal', label, target }, begin)).toBe('done')
  }

  afterEach(() => {
    editors.splice(0).forEach((editor) => editor.destroy())
  })

  it('keeps the bold of linked text whose label is unchanged', () => {
    const bold = { type: 'bold' }
    const editor = editorWith({
      type: 'paragraph',
      content: [{ type: 'text', text: 'Pumpe', marks: [bold, { type: 'link', attrs: { href: boxLink } }] }]
    })
    editor.commands.setTextSelection(3)
    submit(editor, 'Pumpe', copied.link)
    expect(texts(editor)).toEqual([['Pumpe', copied.link, 'bold']])
  })

  it('links an inserted label and not the text typed after it', () => {
    const editor = editorWith({ type: 'paragraph', content: [{ type: 'text', text: 'Siehe ' }] })
    editor.commands.setTextSelection(7)
    submit(editor, 'Pumpe', boxLink)
    editor.view.dispatch(editor.state.tr.insertText(' hier'))
    expect(texts(editor)).toEqual([['Siehe '], ['Pumpe', boxLink], [' hier']])
  })

  describe('on a selected block', () => {
    const rule: JSONContent = { type: 'horizontalRule' }
    const blockTypes = (editor: Editor): string[] => editor.state.doc.children.map((node) => node.type.name)

    function editorWithRuleSelected(): Editor {
      const editor = editorWith({ type: 'paragraph', content: [{ type: 'text', text: 'A' }] }, rule)
      editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 3)))
      return editor
    }

    it('opens like a caret: no label from the text inside the block', () => {
      const quote = { type: 'blockquote', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Zitat' }] }] }
      const editor = editorWith({ type: 'paragraph', content: [{ type: 'text', text: 'A' }] }, quote)
      editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 3)))
      expect(menuSelection(editor.state).selectedText).toBe('')
    })

    it('inserts a typed label after the block and keeps the block', () => {
      const editor = editorWithRuleSelected()
      submit(editor, 'Pumpe', boxLink)
      expect(blockTypes(editor)).toEqual(['paragraph', 'horizontalRule', 'paragraph'])
      expect(texts(editor)).toEqual([['A'], ['Pumpe', boxLink]])
    })

    it('inserts the unchanged label of a copied link after the block', () => {
      const editor = editorWithRuleSelected()
      submit(editor, copied.text, copied.link, copied)
      expect(blockTypes(editor)).toEqual(['paragraph', 'horizontalRule', 'paragraph'])
      expect(texts(editor)).toEqual([['A'], [copied.text, copied.link]])
    })
  })
})

describe('canLink', () => {
  const extensions = buildExtensions([])

  it('is true at a caret in a paragraph and on a selected block, false in a code block', () => {
    const editor = new Editor({
      extensions,
      content: {
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'A' }] },
          { type: 'horizontalRule' },
          { type: 'codeBlock', content: [{ type: 'text', text: 'code' }] }
        ]
      }
    })
    editor.commands.setTextSelection(2)
    expect(canLink(editor)).toBe(true)
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 3)))
    expect(canLink(editor)).toBe(true)
    editor.commands.setTextSelection(6)
    expect(canLink(editor)).toBe(false)
    editor.destroy()
  })

  it('is true at a caret in or right after inline code, false for a range of inline code alone', () => {
    // "foo" in inline code is 1..4, " bar" 4..8
    const editor = new Editor({
      extensions,
      content: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'foo', marks: [{ type: 'code' }] }, { type: 'text', text: ' bar' }] }]
      }
    })
    for (const caret of [1, 2, 4, 6]) {
      editor.commands.setTextSelection(caret)
      expect(canLink(editor), `caret at ${caret}`).toBe(true)
    }
    editor.commands.setTextSelection({ from: 1, to: 4 })
    expect(canLink(editor)).toBe(false)
    editor.commands.setTextSelection({ from: 1, to: 6 })
    expect(canLink(editor)).toBe(true)
    editor.destroy()
  })
})

describe('targetHint', () => {
  it('hints the kind and, for the copied link, its text', () => {
    expect(targetHint(copied.link, copied)).toBe('↳ Heading "Pumpe – Wartung"')
    expect(targetHint('mynote://heading/h2?page=section:s1', copied)).toBe('↳ Heading')
    expect(targetHint(boxLink, null)).toBe('↳ Text box')
    expect(targetHint(boxLink, { link: boxLink, text: 'Notizen' })).toBe('↳ Text box "Notizen"')
    expect(targetHint('https://a.de', null)).toBeNull()
    expect(targetHint('', copied)).toBeNull()
  })
})
