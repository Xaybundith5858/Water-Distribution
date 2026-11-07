// Phone numbers compared by their digits: "020 5555 1234", "+856 20 5555 1234" and 2055551234
// (an Excel cell that lost its leading 0) are the same number.
function phoneKey(value) {
  if (value === null || value === undefined) return '';
  let d = String(value).replace(/\D/g, '');
  if (d.startsWith('856')) d = `0${d.slice(3)}`;
  else if (d && !d.startsWith('0') && (d.length === 9 || d.length === 10)) d = `0${d}`;
  return d.length >= 6 ? d : '';
}

module.exports = { phoneKey };
