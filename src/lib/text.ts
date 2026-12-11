/**
 * Titles and people's names come from calendar invitations, so anyone who can send an invitation can write them. These
 * helpers turn them into one plain line before they are shown or used as a file name.
 */

/** Control characters, lone surrogates, and invisible formatting marks, direction overrides among them. The two joiners stay: Persian, Hindi and many emoji need them. */
const UNSEEN = /[\p{Cc}\p{Cs}]|(?![‌‍])\p{Cf}/gu;

export const oneLine = (text: string): string => text.replace(UNSEEN, " ").split(/\s+/).filter(Boolean).join(" ");

/** A title or name as the plugin shows it: one line, shortened when very long. */
export function shown(text: string, max = 80): string {
  const chars = Array.from(oneLine(text));
  return chars.length > max ? `${chars.slice(0, max).join("").trimEnd()}…` : chars.join("");
}
