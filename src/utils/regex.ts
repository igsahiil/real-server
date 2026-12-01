/**
 * Escape user-supplied strings before constructing a RegExp
 * to prevent ReDoS and invalid regular expression SyntaxErrors.
 */
export function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
