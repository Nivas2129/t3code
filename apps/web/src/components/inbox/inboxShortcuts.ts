/** A bare key pressed outside any field, control or popup, so it can stand for an Inbox action. */
export function isPlainShortcut(event: KeyboardEvent): boolean {
  if (event.defaultPrevented || event.repeat) return false;
  if (event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return false;
  const target = event.target instanceof Element ? event.target : null;
  if (target?.closest("input, textarea, select, [contenteditable], [role=menu], [role=dialog]"))
    return false;
  return document.querySelector("[role=dialog], [role=menu], [role=alertdialog]") === null;
}
