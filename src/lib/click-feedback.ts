const controls = [
  "button", "a[href]", "summary",
  "input[type=button]", "input[type=submit]", "input[type=reset]",
  "input[type=checkbox]", "input[type=radio]",
  "[role=button]", "[role=tab]", "[role=switch]", "[role=menuitem]",
].join(",");

export function installClickFeedback() {
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const layer = document.createElement("div");
  layer.className = "click-feedback";
  layer.setAttribute("aria-hidden", "true");
  document.body.append(layer);

  function showRipple(event: MouseEvent) {
    if (!event.isTrusted || event.button !== 0 || reducedMotion.matches) return;
    if (!(event.target instanceof Element)) return;
    const control = event.target.closest(controls);
    if (!control || control.closest(":disabled, [aria-disabled=true], [inert]")) return;

    let x = event.clientX;
    let y = event.clientY;
    if (event.detail === 0) {
      const bounds = control.getBoundingClientRect();
      x = bounds.left + bounds.width / 2;
      y = bounds.top + bounds.height / 2;
    }

    const ring = document.createElement("span");
    ring.style.left = `${x}px`;
    ring.style.top = `${y}px`;
    layer.append(ring);
    const pulse = ring.animate(
      [
        { transform: "scale(.24)", opacity: 0.95 },
        { transform: "scale(.72)", opacity: 0.65, offset: 0.48 },
        { transform: "scale(1)", opacity: 0 },
      ],
      { duration: 320, easing: "ease-out", fill: "forwards" },
    );
    pulse.onfinish = () => ring.remove();
  }

  // Capture before a navigation or dialog action can remove the clicked control.
  document.addEventListener("click", showRipple, true);
  return () => {
    document.removeEventListener("click", showRipple, true);
    layer.remove();
  };
}
