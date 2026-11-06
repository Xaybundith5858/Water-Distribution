// A customer's place is one village id; its district and province come through the areas tree.
// placeInclude(m) loads the chain; flattenPlace(plain) turns it into flat names and ids for the screens.
const placeInclude = (m) => ({
  model: m.Area,
  as: 'villageArea',
  attributes: ['id', 'name', 'parent_id'],
  include: [{ model: m.Area, as: 'parent', attributes: ['id', 'name', 'parent_id'], include: [{ model: m.Area, as: 'parent', attributes: ['id', 'name'] }] }],
});

function flattenPlace(c) {
  if (!c) return c;
  const village = c.villageArea;
  const district = village?.parent;
  const province = district?.parent;
  Object.assign(c, {
    village: village?.name ?? null,
    district_id: district?.id ?? null,
    district: district?.name ?? null,
    province_id: province?.id ?? null,
    province: province?.name ?? null,
  });
  delete c.villageArea;
  return c;
}

module.exports = { placeInclude, flattenPlace };
