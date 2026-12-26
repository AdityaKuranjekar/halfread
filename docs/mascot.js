// "Half", a sheet of paper that only knows what is highlighted. The eyes sit in the highlighted band.
// data-mood: calm (default), fooled (looks away), shocked (looks down at what it missed), proud
export function mascot(el, mood = "calm") {
  el.classList.add("half");
  el.dataset.mood = mood;
  el.setAttribute("aria-hidden", "true");
  el.innerHTML = `<svg viewBox="0 0 120 150">
  <path class="sheet" d="M14 6h68l24 24v108a6 6 0 0 1-6 6H14a6 6 0 0 1-6-6V12a6 6 0 0 1 6-6z"/>
  <path class="fold" d="M82 6v18a6 6 0 0 0 6 6h18z"/>
  <rect class="band" x="8" y="42" width="98" height="34"/>
  <g class="eyes"><circle class="white" cx="40" cy="59" r="12"/><circle class="white" cx="74" cy="59" r="12"/>
    <g class="pupils"><circle cx="40" cy="59" r="5.5"/><circle cx="74" cy="59" r="5.5"/></g></g>
  <path class="mouth calm" d="M50 88h14"/><path class="mouth fooled" d="M49 91q8-7 16 0"/>
  <circle class="mouth shocked" cx="57" cy="90" r="5"/><path class="mouth proud" d="M48 86q9 9 18 0"/>
  <path class="lines" d="M22 106h70M22 118h70M22 130h46"/></svg>`;
}
