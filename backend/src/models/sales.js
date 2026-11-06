const { DataTypes, money, enumOf, createdOnly } = require('./_types');

const SHIFTS = ['MORNING', 'EVENING', 'EXTRA'];
const bigId = { type: DataTypes.BIGINT.UNSIGNED, primaryKey: true, autoIncrement: true };

module.exports = (sequelize) => {
  const DeliveryRun = sequelize.define('DeliveryRun', {
    run_no: { type: DataTypes.STRING(20), allowNull: false, unique: true },
    run_date: { type: DataTypes.DATEONLY, allowNull: false },
    shift: enumOf(...SHIFTS),
    vehicle_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    driver_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    qty_loaded: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    qty_returned_full: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    status: { ...enumOf('OPEN', 'CLOSED', 'VOID'), defaultValue: 'OPEN' },
    closed_at: DataTypes.DATE,
    note: DataTypes.STRING(255),
    created_by: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
  }, { tableName: 'delivery_runs' });

  const DeliveryStop = sequelize.define('DeliveryStop', {
    run_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    customer_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    seq: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    qty_planned: DataTypes.INTEGER.UNSIGNED,
    qty_owed: DataTypes.INTEGER.UNSIGNED,
    status: { ...enumOf('PENDING', 'DELIVERED', 'SKIPPED', 'CARRIED'), defaultValue: 'PENDING' },
    sale_id: DataTypes.BIGINT.UNSIGNED,
    skip_reason: DataTypes.STRING(255),
    carried_from_id: DataTypes.INTEGER.UNSIGNED,
    done_at: DataTypes.DATE,
    note: DataTypes.STRING(255),
    created_by: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
  }, { tableName: 'delivery_stops' });

  const BonusPeriod = sequelize.define('BonusPeriod', {
    customer_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    period: { type: DataTypes.CHAR(7), allowNull: false },
    base_qty: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    bonus_bp: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    entitled_qty: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    used_qty: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    status: { ...enumOf('OPEN', 'CLOSED'), defaultValue: 'OPEN' },
  }, { tableName: 'bonus_periods' });

  const Sale = sequelize.define('Sale', {
    id: bigId,
    sale_no: { type: DataTypes.STRING(20), allowNull: false, unique: true },
    sale_date: { type: DataTypes.DATEONLY, allowNull: false },
    shift: enumOf(...SHIFTS),
    channel: enumOf('AGENT', 'WEEKEND', 'VILLAGE'),
    customer_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    delivery_run_id: DataTypes.INTEGER.UNSIGNED,
    subtotal: money(),
    discount: money(),
    total: money(),
    deposit_amount: money(),
    opening_amount: money(),
    grand_total: money(),
    paid_amount: money(),
    balance_due: money(),
    payment_status: { ...enumOf('UNPAID', 'PARTIAL', 'PAID'), defaultValue: 'UNPAID' },
    status: { ...enumOf('PENDING', 'COMPLETED', 'VOID'), defaultValue: 'COMPLETED' },
    void_reason: DataTypes.STRING(255),
    voided_at: DataTypes.DATE,
    voided_by: DataTypes.INTEGER.UNSIGNED,
    note: DataTypes.STRING(255),
    created_by: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
  }, { tableName: 'sales' });

  const SaleItem = sequelize.define('SaleItem', {
    id: bigId,
    sale_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
    product_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    qty_total: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    qty_free: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    qty_charged: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    unit_price: money(),
    line_total: money(),
    free_reason: DataTypes.ENUM('BONUS', 'GIFT'),
    bonus_period_id: DataTypes.INTEGER.UNSIGNED,
  }, { tableName: 'sale_items', timestamps: false });

  const Payment = sequelize.define('Payment', {
    id: bigId,
    payment_no: { type: DataTypes.STRING(20), allowNull: false, unique: true },
    paid_at: { type: DataTypes.DATE, allowNull: false },
    customer_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    amount: money(),
    tank_count: DataTypes.INTEGER.UNSIGNED,
    method: enumOf('CASH', 'TRANSFER'),
    money_account_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    transfer_ref: DataTypes.STRING(80),
    status: { ...enumOf('ACTIVE', 'VOID'), defaultValue: 'ACTIVE' },
    void_reason: DataTypes.STRING(255),
    voided_at: DataTypes.DATE,
    voided_by: DataTypes.INTEGER.UNSIGNED,
    note: DataTypes.STRING(255),
    created_by: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
  }, { tableName: 'payments' });

  const PaymentAllocation = sequelize.define('PaymentAllocation', {
    id: bigId,
    payment_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
    sale_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
    amount: money(),
  }, { tableName: 'payment_allocations', ...createdOnly });

  const TankMovement = sequelize.define('TankMovement', {
    id: bigId,
    moved_at: { type: DataTypes.DATE, allowNull: false },
    customer_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    sale_id: DataTypes.BIGINT.UNSIGNED,
    type: enumOf('OUT', 'RETURN', 'DAMAGED', 'LOST', 'ADJUST'),
    qty: { type: DataTypes.INTEGER, allowNull: false },
    deposit_amount: money(),
    note: DataTypes.STRING(255),
    created_by: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
  }, { tableName: 'tank_movements', ...createdOnly });

  DeliveryRun.associate = (m) => {
    DeliveryRun.belongsTo(m.Vehicle, { foreignKey: 'vehicle_id', as: 'vehicle' });
    DeliveryRun.belongsTo(m.Employee, { foreignKey: 'driver_id', as: 'driver' });
    DeliveryRun.hasMany(m.Sale, { foreignKey: 'delivery_run_id', as: 'sales' });
    DeliveryRun.hasMany(m.DeliveryStop, { foreignKey: 'run_id', as: 'stops' });
    DeliveryRun.belongsTo(m.User, { foreignKey: 'created_by', as: 'creator' });
  };
  DeliveryStop.associate = (m) => {
    DeliveryStop.belongsTo(m.DeliveryRun, { foreignKey: 'run_id', as: 'run' });
    DeliveryStop.belongsTo(m.Customer, { foreignKey: 'customer_id', as: 'customer' });
    DeliveryStop.belongsTo(m.Sale, { foreignKey: 'sale_id', as: 'sale' });
    DeliveryStop.belongsTo(m.DeliveryStop, { foreignKey: 'carried_from_id', as: 'carriedFrom' });
  };
  BonusPeriod.associate = (m) => BonusPeriod.belongsTo(m.Customer, { foreignKey: 'customer_id', as: 'customer' });
  Sale.associate = (m) => {
    Sale.belongsTo(m.Customer, { foreignKey: 'customer_id', as: 'customer' });
    Sale.belongsTo(m.DeliveryRun, { foreignKey: 'delivery_run_id', as: 'deliveryRun' });
    Sale.belongsTo(m.User, { foreignKey: 'created_by', as: 'creator' });
    Sale.hasMany(m.SaleItem, { foreignKey: 'sale_id', as: 'items' });
    Sale.hasMany(m.PaymentAllocation, { foreignKey: 'sale_id', as: 'allocations' });
  };
  SaleItem.associate = (m) => {
    SaleItem.belongsTo(m.Sale, { foreignKey: 'sale_id' });
    SaleItem.belongsTo(m.Product, { foreignKey: 'product_id', as: 'product' });
    SaleItem.belongsTo(m.BonusPeriod, { foreignKey: 'bonus_period_id', as: 'bonusPeriod' });
  };
  Payment.associate = (m) => {
    Payment.belongsTo(m.Customer, { foreignKey: 'customer_id', as: 'customer' });
    Payment.belongsTo(m.MoneyAccount, { foreignKey: 'money_account_id', as: 'account' });
    Payment.hasMany(m.PaymentAllocation, { foreignKey: 'payment_id', as: 'allocations' });
  };
  PaymentAllocation.associate = (m) => {
    PaymentAllocation.belongsTo(m.Payment, { foreignKey: 'payment_id' });
    PaymentAllocation.belongsTo(m.Sale, { foreignKey: 'sale_id', as: 'sale' });
  };
  TankMovement.associate = (m) => {
    TankMovement.belongsTo(m.Customer, { foreignKey: 'customer_id', as: 'customer' });
    TankMovement.belongsTo(m.Sale, { foreignKey: 'sale_id', as: 'sale' });
  };

  return { DeliveryRun, DeliveryStop, BonusPeriod, Sale, SaleItem, Payment, PaymentAllocation, TankMovement };
};
