// In-app page size for phones whose browser zoom or display size leaves too little room.
// A viewport scale of s lays the page out at device-width / s, so the whole page,
// map included, shrinks or grows without breaking touch positions.
export const SIZE_KEY = "pageSize";
export const SIZE_MIN = 50;
export const SIZE_MAX = 150;
export const SIZE_STEP = 10;
const META = "page-size";

// Runs before first paint (see layout.tsx), so a saved size never flashes at 100%.
// The browser obeys the viewport meta it processed last, and React adds the framework's
// own meta again while hydrating, so ours is moved back to the end whenever that happens.
export const sizeScript = `try {
  var head = document.head;
  var size = +localStorage.getItem("${SIZE_KEY}");
  if (size >= ${SIZE_MIN} && size <= ${SIZE_MAX} && size !== 100) {
    var meta = document.createElement("meta");
    meta.name = "viewport";
    meta.id = "${META}";
    meta.content = "initial-scale=" + size / 100 + ", minimum-scale=" + size / 100 + ", viewport-fit=cover";
    head.appendChild(meta);
  }
  new MutationObserver(function (changes) {
    var own = document.getElementById("${META}");
    if (!own) return;
    for (var i = 0; i < changes.length; i++)
      for (var j = 0; j < changes[i].addedNodes.length; j++) {
        var node = changes[i].addedNodes[j];
        if (node !== own && node.nodeName === "META" && node.name === "viewport") {
          head.appendChild(own);
          return;
        }
      }
  }).observe(head, { childList: true });
} catch (e) {}`;

export function savedSize() {
  try {
    const value = Number(localStorage.getItem(SIZE_KEY));
    return value >= SIZE_MIN && value <= SIZE_MAX ? value : 100;
  } catch {
    return 100;
  }
}

// Desktop browsers ignore the viewport meta, so the control is only offered on phones and tablets.
export function canResize() {
  const agent = navigator.userAgent;
  return (
    /Android|iPhone|iPad|iPod|Mobile/i.test(agent) ||
    (agent.includes("Macintosh") && navigator.maxTouchPoints > 1)
  );
}

export function applySize(percent: number) {
  let meta = document.getElementById(META) as HTMLMetaElement | null;
  if (!meta) {
    if (percent === 100) return;
    meta = document.createElement("meta");
    meta.name = "viewport";
    meta.id = META;
    document.head.appendChild(meta);
  }
  // Keep ours in place at 100% too, so the browser resets the scale.
  meta.content =
    percent === 100
      ? "width=device-width, initial-scale=1, viewport-fit=cover"
      : `initial-scale=${percent / 100}, minimum-scale=${percent / 100}, viewport-fit=cover`;
  // Re-inserting makes it the last one processed.
  document.head.appendChild(meta);
}
