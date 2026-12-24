// Look up the current element, including controls replaced by a menu render.
/** @overload @param {'sheet'|'breaks'} id @returns {HTMLDialogElement} */
/** @overload @param {'scene'} id @returns {HTMLCanvasElement} */
/** @overload @param {string} id @returns {HTMLElement} */
export function $(id){
  return document.getElementById(id);
}

// Return keyboard controls after a pointer action without moving the viewport.
export function focusGame(){
  $('scene').focus({preventScroll:true});
}
