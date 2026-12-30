// Categories payroll posts itself (wash pay and salaries)
export const AUTO_POSTED = ['WASH', 'PAYROLL'];
const rank = (c) => (AUTO_POSTED.includes(c.code) ? 2 : c.code === 'OTHER' ? 1 : 0);
// By name, with "other" and the payroll ones last
export const sortCategories = (list) => [...list].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'lo'));
