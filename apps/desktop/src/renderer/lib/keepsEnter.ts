// `:focus-visible` can't tell these apart: it turns on as soon as any key is pressed.
let clicked = false;
window.addEventListener('pointerdown', () => (clicked = true), true);
window.addEventListener('keydown', (e) => e.key === 'Tab' && (clicked = false), true);

/** Is Enter for this button? Yes when it was reached with Tab; after a click, Enter still means "go on". */
export const keepsEnter = (target: Element): boolean => !clicked && !!target.closest('button');
