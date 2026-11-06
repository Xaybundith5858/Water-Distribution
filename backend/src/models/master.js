const { DataTypes, money, flag, enumOf } = require('./_types');

module.exports = (sequelize) => {
  const Customer = sequelize.define('Customer', {
    code: { type: DataTypes.STRING(20), allowNull: false, unique: true },
    name: { type: DataTypes.STRING(160), allowNull: false },
    category: enumOf('AGENT', 'RETAIL'),
    phone: DataTypes.STRING(40),
    address: DataTypes.STRING(255),
    village: DataTypes.STRING(120),
    district: DataTypes.STRING(120),
    delivery_seq: DataTypes.INTEGER.UNSIGNED,
    lat: DataTypes.DECIMAL(10, 7),
    lng: DataTypes.DECIMAL(10, 7),
    bonus_bp: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    credit_limit: { type: DataTypes.BIGINT, allowNull: true },
    balance_due: money(),
    tanks_held: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    note: DataTypes.STRING(255),
    is_active: flag(true),
  }, { tableName: 'customers' });

  const Product = sequelize.define('Product', {
    code: { type: DataTypes.STRING(20), allowNull: false, unique: true },
    name: { type: DataTypes.STRING(160), allowNull: false },
    unit: { type: DataTypes.STRING(20), allowNull: false },
    kind: enumOf('FILL', 'WATER', 'CAP', 'MATERIAL', 'TANK'),
    sale_price: money(),
    is_sellable: flag(),
    track_stock: flag(),
    stock_qty: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    min_stock: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    is_active: flag(true),
  }, { tableName: 'products' });

  const CustomerPrice = sequelize.define('CustomerPrice', {
    customer_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    product_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    price: money(),
    effective_from: { type: DataTypes.DATEONLY, allowNull: false },
  }, { tableName: 'customer_prices' });

  const Vehicle = sequelize.define('Vehicle', {
    plate_no: { type: DataTypes.STRING(30), allowNull: false, unique: true },
    name: DataTypes.STRING(80),
    is_active: flag(true),
  }, { tableName: 'vehicles' });

  const Supplier = sequelize.define('Supplier', {
    name: { type: DataTypes.STRING(160), allowNull: false },
    phone: DataTypes.STRING(40),
    address: DataTypes.STRING(255),
    note: DataTypes.STRING(255),
    is_active: flag(true),
  }, { tableName: 'suppliers' });

  const ExpenseCategory = sequelize.define('ExpenseCategory', {
    code: { type: DataTypes.STRING(20), allowNull: false, unique: true },
    name: { type: DataTypes.STRING(120), allowNull: false },
    is_system: flag(),
    is_active: flag(true),
  }, { tableName: 'expense_categories' });

  const MoneyAccount = sequelize.define('MoneyAccount', {
    name: { type: DataTypes.STRING(120), allowNull: false },
    type: enumOf('CASH', 'BANK'),
    holder_employee_id: DataTypes.INTEGER.UNSIGNED,
    bank_name: DataTypes.STRING(60),
    account_no: DataTypes.STRING(60),
    qr_image: DataTypes.STRING(255),
    balance: money(),
    is_active: flag(true),
  }, { tableName: 'money_accounts' });

  Customer.associate = (m) => {
    Customer.hasMany(m.CustomerPrice, { foreignKey: 'customer_id', as: 'prices' });
    Customer.hasMany(m.Sale, { foreignKey: 'customer_id' });
    Customer.hasMany(m.BonusPeriod, { foreignKey: 'customer_id', as: 'bonusPeriods' });
  };
  CustomerPrice.associate = (m) => {
    CustomerPrice.belongsTo(m.Customer, { foreignKey: 'customer_id', as: 'customer' });
    CustomerPrice.belongsTo(m.Product, { foreignKey: 'product_id', as: 'product' });
  };
  MoneyAccount.associate = (m) => {
    MoneyAccount.belongsTo(m.Employee, { foreignKey: 'holder_employee_id', as: 'holder' });
    MoneyAccount.hasMany(m.MoneyMovement, { foreignKey: 'money_account_id', as: 'movements' });
  };

  return { Customer, Product, CustomerPrice, Vehicle, Supplier, ExpenseCategory, MoneyAccount };
};
