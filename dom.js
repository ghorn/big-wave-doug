// Look up the current element, including controls replaced by a menu render.
/** @overload @param {'sheet'|'breaks'|'turnDevice'} id @returns {HTMLDialogElement} */
/** @overload @param {'flowMode'|'windMode'|'currentMode'|'flightLevel'} id @returns {HTMLSelectElement} */
/** @overload @param {`weather-${string}`|'tipDrag'|'freeDeck'|'watchTime'|'replaySeek'|'neighbors'|'startOutside'|'startApproach'|'startQuick'|'waveSets'|'variedSets'|'varySwell'|'highSplash'} id @returns {HTMLInputElement} */
/** @overload @param {'replayBranch'|'replayData'|'resetShape'} id @returns {HTMLButtonElement} */
/** @overload @param {'scene'} id @returns {HTMLCanvasElement} */
/** @overload @param {string} id @returns {HTMLElement} */
export function $(id){
  return document.getElementById(id);
}

// Return keyboard controls after a pointer action without moving the viewport.
export function focusGame(){
  $('scene').focus({preventScroll:true});
}

// Select by tag as well as the data attribute. Only buttons participate
// in keyboard navigation and pointer capture.
/** @param {ParentNode} root @param {string} selector */
export function buttons(root,selector){
  return [...root.querySelectorAll('button'+selector)].filter(el=>el instanceof HTMLButtonElement);
}
