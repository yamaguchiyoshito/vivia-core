// Comparison only. Preserve case, spacing, Unicode composition and percent escapes.
export function canonicalTitle(title) {
  return title.replaceAll('_', ' ')
}

// Pass the original title, never the comparison key. The caller authorizes the destination.
export function pagePath(project, title) {
  if (typeof project !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(project)) throw Error('Invalid project')
  return '/' + project + '/' + encodeURIComponent(title)
}
