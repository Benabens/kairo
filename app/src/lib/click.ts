/** Un clic qui n'est pas un simple clic principal (nouvel onglet, menu, sélection…) : le navigateur le garde. */
export function modifiedClick(e: { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }): boolean {
  return e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey;
}
