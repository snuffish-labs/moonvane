/** What Claude wrote in a few words, with what it put in backticks as code. Not Markdown: a star in it stays a star. */
export const WithCode = ({ text }: { text: string }) =>
  // biome-ignore lint/suspicious/noArrayIndexKey: a piece's place in the text is its identity.
  text.split(/`([^`]+)`/).map((piece, i) => (i % 2 === 1 ? <code key={i}>{piece}</code> : piece));
