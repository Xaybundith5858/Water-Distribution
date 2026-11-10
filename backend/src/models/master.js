const { DataTypes, money, flag, enumOf } = require('./_types');

module.exports = (sequelize) => {
  const Customer = sequelize.define('Customer', {
    code: { type: DataTypes.STRING(20), allowNull: false, unique: true },
    name: { type: DataTypes.STRING(160), allowNull: false },
    category: enumOf('AGENT', 'RETAIL'),
    phone: DataTypes.STRING(40),
    address: DataTypes.STRING(255),
    village_id: DataTypes.INTEGER.UNSIGNED,
    delivery_seq: DataTypes.INTEGER.UNSIGNED,
    lat: DataTypes.DECIMAL(10, 7),
    lng: DataTypes.DECIMAL(10, 7),
    bonus_bp: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    credit_limit: { type: DataTypes.BIGINT, allowNull: true },
    balance_due: money(),
    tanks_held: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    deposit_required: flag(),
    deposit_balance: money(),
    tanks_stored: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    tanks_ready: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    note: DataTypes.STRING(255),
    import_batch_id: DataTypes.INTEGER.UNSIGNED,
    is_active: flag(true),
  }, { tableName: 'customers' });

  // One customer import from a file; undone = its customers deactivated
  const ImportBatch = sequelize.define('ImportBatch', {
    kind: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'CUSTOMERS' },
    file_name: DataTypes.STRING(255),
    row_count: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    status: { type: DataTypes.ENUM('ACTIVE', 'UNDONE'), allowNull: false, defaultValue: 'ACTIVE' },
    undo_reason: DataTypes.STRING(255),
    undone_at: DataTypes.DATE,
    undone_by: DataTypes.INTEGER.UNSIGNED,
    created_by: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
  }, { tableName: 'import_batches' });

  // Places in three levels: a province holds districts, a district holds villages
  const Area = sequelize.define('Area', {
    level: enumOf('PROVINCE', 'DISTRICT', 'VILLAGE'),
    parent_id: DataTypes.INTEGER.UNSIGNED,
    name: { type: DataTypes.STRING(120), allowNull: false },
    is_active: flag(true),
  }, { tableName: 'areas' });

  // Short editable lists for dropdowns (staff position, delivery skip reasons)
  const ListItem = sequelize.define('ListItem', {
    list_key: { type: DataTypes.STRING(30), allowNull: false },
    name: { type: DataTypes.STRING(120), allowNull: false },
    sort_order: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    is_active: flag(true),
  }, { tableName: 'list_items' });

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
    Customer.belongsTo(m.Area, { foreignKey: 'village_id', as: 'villageArea' });
    Customer.belongsTo(m.ImportBatch, { foreignKey: 'import_batch_id', as: 'importBatch' });
  };
  ImportBatch.associate = (m) => {
    ImportBatch.hasMany(m.Customer, { foreignKey: 'import_batch_id', as: 'customers' });
    ImportBatch.belongsTo(m.User, { foreignKey: 'created_by', as: 'creator' });
  };
  Area.associate = (m) => {
    Area.belongsTo(m.Area, { foreignKey: 'parent_id', as: 'parent' });
    Area.hasMany(m.Area, { foreignKey: 'parent_id', as: 'children' });
  };
  CustomerPrice.associate = (m) => {
    CustomerPrice.belongsTo(m.Customer, { foreignKey: 'customer_id', as: 'customer' });
    CustomerPrice.belongsTo(m.Product, { foreignKey: 'product_id', as: 'product' });
  };
  MoneyAccount.associate = (m) => {
    MoneyAccount.belongsTo(m.Employee, { foreignKey: 'holder_employee_id', as: 'holder' });
    MoneyAccount.hasMany(m.MoneyMovement, { foreignKey: 'money_account_id', as: 'movements' });
  };

  return { Customer, ImportBatch, Area, ListItem, Product, CustomerPrice, Vehicle, Supplier, ExpenseCategory, MoneyAccount };
};
