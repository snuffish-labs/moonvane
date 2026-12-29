/** Whether a text is where a marketplace of plugins is, `owner/repo` or an address, and not words to find one by. */
export const isMarketplace = (text: string): boolean =>
  /^[\w][\w.-]*\/[\w.-]+$/.test(text) || /^(https:\/\/|git@)\S+$/.test(text);
