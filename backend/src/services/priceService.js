// Sale price = the customer's own price in effect on the sale date, else the product price.
// Prices never come from the request.
const { Op } = require('sequelize');
const { CustomerPrice, Product, Customer, sequelize } = require('../models');
const v = require('../utils/validate');
const AppError = require('../utils/AppError');
const audit = require('./auditService');

async function priceFor(customerId, product, onDate, transaction) {
  const own = await CustomerPrice.findOne({
    where: { customer_id: customerId, product_id: product.id, effective_from: { [Op.lte]: onDate } },
    order: [['effective_from', 'DESC']],
    transaction,
  });
  return own ? own.price : product.sale_price;
}

async function listForCustomer(customerId) {
  return CustomerPrice.findAll({
    where: { customer_id: v.id(customerId, 'id') },
    include: [{ model: Product, as: 'product', attributes: ['id', 'code', 'name', 'unit'] }],
    order: [['product_id', 'ASC'], ['effective_from', 'DESC']],
  });
}

// Same customer, product and start date replaces the price; a new start date keeps history
async function setPrice(customerId, body, ctx) {
  const data = {
    customer_id: v.id(customerId, 'id'),
    product_id: v.id(body.product_id, 'product_id'),
    price: v.lak(body.price, 'price'),
    effective_from: v.date(body.effective_from, 'effective_from'),
  };
  return sequelize.transaction(async (t) => {
    if (!(await Customer.findByPk(data.customer_id, { transaction: t }))) throw AppError.notFound('Customer not found');
    const product = await Product.findByPk(data.product_id, { transaction: t });
    if (!product || !product.is_sellable) throw AppError.badRequest('product_id: not a sellable product');
    const existing = await CustomerPrice.findOne({
      where: { customer_id: data.customer_id, product_id: data.product_id, effective_from: data.effective_from },
      transaction: t, lock: t.LOCK.UPDATE,
    });
    const before = existing ? existing.get({ plain: true }) : null;
    const row = existing ? await existing.update({ price: data.price }, { transaction: t }) : await CustomerPrice.create(data, { transaction: t });
    await audit.log(ctx, { action: existing ? 'UPDATE' : 'CREATE', table: 'customer_prices', recordId: row.id, before, after: row }, t);
    return row;
  });
}

module.exports = { priceFor, listForCustomer, setPrice };
