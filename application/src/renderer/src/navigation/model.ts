import type { ContentRef } from '@renderer/notebook'

/** Where an internal link points: a heading (in a known text box or not) or a text box, on a chapter note or page. */
export type JumpTarget =
  | { kind: 'heading'; headingId: string; page: ContentRef; boxId: string | null }
  | { kind: 'box'; boxId: string; page: ContentRef }
