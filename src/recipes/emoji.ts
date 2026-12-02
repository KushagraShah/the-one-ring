// Keep input bounded and require one emoji grapheme, not ordinary text.
export function isRecipeEmoji(value: unknown): value is string {
  if (typeof value !== 'string' || !value || value.length > 64) return false
  return /^(?:\p{Regional_Indicator}{2}|\u{1F3F4}[\u{E0061}-\u{E007A}]{1,16}\u{E007F}|[0-9#*][\uFE0E\uFE0F]?\u20E3|\p{Extended_Pictographic}[\uFE0E\uFE0F]?\p{Emoji_Modifier}?(?:\u200D\p{Extended_Pictographic}[\uFE0E\uFE0F]?\p{Emoji_Modifier}?)*|\p{Emoji_Presentation}[\uFE0E\uFE0F]?)$/u.test(value)
}

export function titleEmojiPrefixLength(title: string, emoji: string): number {
  const Segmenter = (Intl as unknown as { Segmenter: new (locale?: string, options?: { granularity: 'grapheme' }) => { segment: (value: string) => Iterable<{ segment: string }> } }).Segmenter
  const prefix = [...new Segmenter(undefined, { granularity: 'grapheme' }).segment(title)][0]?.segment || ''
  const presentationNeutral = (value: string) => value.replace(/[\uFE0E\uFE0F]/g, '')
  return prefix && presentationNeutral(prefix) === presentationNeutral(emoji) ? prefix.length : 0
}
