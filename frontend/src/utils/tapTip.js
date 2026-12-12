// v-bind="tapTip" on a v-tooltip that must also open by tap. On a touch screen one tap fires hover, focus and click:
// with all three on, the first two open the tip and the click closes it again, so there only the click counts.
const canHover = typeof window === 'undefined' || !window.matchMedia || window.matchMedia('(hover: hover)').matches;
export const tapTip = canHover ? { openOnClick: true } : { openOnHover: false, openOnFocus: false, openOnClick: true };
