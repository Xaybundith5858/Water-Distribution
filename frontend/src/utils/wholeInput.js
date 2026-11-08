// Number fields with min="0" or min="1" (tanks, kip, days) take digits only: the minus sign,
// "e", "+" and a decimal point cannot be typed or pasted. A field with step="any" (percent) keeps its point.
// Fields without a min (a money adjustment, which may be negative) are left alone.
const guarded = (el) => el instanceof HTMLInputElement && el.type === 'number' && el.min !== '' && Number(el.min) >= 0;
const allowsPoint = (el) => el.step === 'any';

export function installWholeInput(root = document) {
  root.addEventListener('keydown', (e) => {
    const el = e.target;
    if (!guarded(el) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (['-', '+', 'e', 'E'].includes(e.key) || ((e.key === '.' || e.key === ',') && !allowsPoint(el))) e.preventDefault();
  }, true);
  root.addEventListener('paste', (e) => {
    const el = e.target;
    if (!guarded(el)) return;
    const text = e.clipboardData?.getData('text') ?? '';
    const ok = allowsPoint(el) ? /^\d*\.?\d*$/ : /^\d*$/;
    if (!ok.test(text.trim().replace(/[\s,]/g, ''))) e.preventDefault();
  }, true);
}
