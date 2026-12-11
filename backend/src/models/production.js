const { DataTypes, money, enumOf, createdOnly } = require('./_types');

module.exports = (sequelize) => {
  const ProductionBatch = sequelize.define('ProductionBatch', {
    batch_no: { type: DataTypes.STRING(20), allowNull: false, unique: true },
    batch_date: { type: DataTypes.DATEONLY, allowNull: false },
    shift: DataTypes.ENUM('MORNING', 'EVENING', 'EXTRA'),
    team_name: { type: DataTypes.STRING(60), allowNull: false },
    qty_washed: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    plant_qty: DataTypes.INTEGER.UNSIGNED,
    caps_used: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    rate: money(),
    wage_total: money(),
    status: { ...enumOf('ACTIVE', 'VOID'), defaultValue: 'ACTIVE' },
    void_reason: DataTypes.STRING(255),
    note: DataTypes.STRING(255),
    created_by: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
  }, { tableName: 'production_batches' });

  const ProductionWorker = sequelize.define('ProductionWorker', {
    batch_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    employee_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    share_qty_x100: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    wage_amount: money(),
    wash_payment_id: DataTypes.INTEGER.UNSIGNED,
  }, { tableName: 'production_workers', timestamps: false });

  // Whose tanks a wash record washed (customer_id NULL = plant tanks), and by whom when counted per person
  const ProductionLine = sequelize.define('ProductionLine', {
    batch_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    employee_id: DataTypes.INTEGER.UNSIGNED,
    customer_id: DataTypes.INTEGER.UNSIGNED,
    qty: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
  }, { tableName: 'production_lines', timestamps: false });

  // Wash wages paid to a person for the wash records not paid yet (any day, not only at month end)
  const WashPayment = sequelize.define('WashPayment', {
    payment_no: { type: DataTypes.STRING(20), allowNull: false, unique: true },
    employee_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    paid_at: { type: DataTypes.DATE, allowNull: false },
    up_to: { type: DataTypes.DATEONLY, allowNull: false },
    qty_x100: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    amount: money(),
    carry_in: money(),
    carry_out: money(),
    money_account_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    status: { ...enumOf('ACTIVE', 'VOID'), defaultValue: 'ACTIVE' },
    void_reason: DataTypes.STRING(255),
    voided_at: DataTypes.DATE,
    voided_by: DataTypes.INTEGER.UNSIGNED,
    note: DataTypes.STRING(255),
    created_by: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
  }, { tableName: 'wash_payments' });

  const StockMovement = sequelize.define('StockMovement', {
    id: { type: DataTypes.BIGINT.UNSIGNED, primaryKey: true, autoIncrement: true },
    moved_at: { type: DataTypes.DATE, allowNull: false },
    product_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    type: enumOf('OPENING', 'PURCHASE', 'SALE', 'PRODUCE_USE', 'ADJUST', 'DAMAGE', 'VOID'),
    qty: { type: DataTypes.INTEGER, allowNull: false },
    ref_table: DataTypes.STRING(40),
    ref_id: DataTypes.BIGINT.UNSIGNED,
    note: DataTypes.STRING(255),
    created_by: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
  }, { tableName: 'stock_movements', ...createdOnly });

  const Purchase = sequelize.define('Purchase', {
    purchase_no: { type: DataTypes.STRING(20), allowNull: false, unique: true },
    purchased_at: { type: DataTypes.DATEONLY, allowNull: false },
    supplier_id: DataTypes.INTEGER.UNSIGNED,
    total: money(),
    currency: { type: DataTypes.CHAR(3), allowNull: false, defaultValue: 'LAK' },
    foreign_amount: DataTypes.DECIMAL(14, 2),
    money_account_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    status: { ...enumOf('ACTIVE', 'VOID'), defaultValue: 'ACTIVE' },
    void_reason: DataTypes.STRING(255),
    note: DataTypes.STRING(255),
    created_by: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
  }, { tableName: 'purchases' });

  const PurchaseItem = sequelize.define('PurchaseItem', {
    purchase_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    product_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    qty: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    unit_cost: money(),
    line_total: money(),
  }, { tableName: 'purchase_items', timestamps: false });

  // An agent dropping off its own tanks at the plant
  const TankIntake = sequelize.define('TankIntake', {
    intake_no: { type: DataTypes.STRING(20), allowNull: false, unique: true },
    intake_date: { type: DataTypes.DATEONLY, allowNull: false },
    customer_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    qty: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    note: DataTypes.STRING(255),
    status: { ...enumOf('ACTIVE', 'VOID'), defaultValue: 'ACTIVE' },
    void_reason: DataTypes.STRING(255),
    voided_at: DataTypes.DATE,
    voided_by: DataTypes.INTEGER.UNSIGNED,
    created_by: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
  }, { tableName: 'tank_intakes' });

  // Ledger of tanks at the plant: AGENT = an agent's own tanks left with us, FULL = the plant's full tanks ready
  const TankStockMove = sequelize.define('TankStockMove', {
    id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
    moved_at: { type: DataTypes.DATE, allowNull: false },
    move_date: { type: DataTypes.DATEONLY, allowNull: false },
    pool: enumOf('AGENT', 'FULL', 'AGENT_FULL'),
    customer_id: DataTypes.INTEGER.UNSIGNED,
    type: enumOf('INTAKE', 'TAKE', 'WASH', 'LOAD', 'BACK', 'SALE', 'COUNT', 'VOID'),
    qty: { type: DataTypes.INTEGER, allowNull: false },
    counted: DataTypes.INTEGER.UNSIGNED,
    ref_table: DataTypes.STRING(40),
    ref_id: DataTypes.BIGINT.UNSIGNED,
    note: DataTypes.STRING(255),
    created_by: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
  }, { tableName: 'tank_stock_moves', ...createdOnly });

  TankIntake.associate = (m) => {
    TankIntake.belongsTo(m.Customer, { foreignKey: 'customer_id', as: 'customer' });
    TankIntake.belongsTo(m.User, { foreignKey: 'created_by', as: 'creator' });
  };
  TankStockMove.associate = (m) => TankStockMove.belongsTo(m.Customer, { foreignKey: 'customer_id', as: 'customer' });
  ProductionBatch.associate = (m) => {
    ProductionBatch.hasMany(m.ProductionWorker, { foreignKey: 'batch_id', as: 'workers' });
    ProductionBatch.hasMany(m.ProductionLine, { foreignKey: 'batch_id', as: 'lines' });
  };
  ProductionLine.associate = (m) => {
    ProductionLine.belongsTo(m.Employee, { foreignKey: 'employee_id', as: 'employee' });
    ProductionLine.belongsTo(m.Customer, { foreignKey: 'customer_id', as: 'customer' });
  };
  WashPayment.associate = (m) => {
    WashPayment.belongsTo(m.Employee, { foreignKey: 'employee_id', as: 'employee' });
    WashPayment.belongsTo(m.MoneyAccount, { foreignKey: 'money_account_id', as: 'account' });
    WashPayment.hasMany(m.ProductionWorker, { foreignKey: 'wash_payment_id', as: 'workers' });
  };
  ProductionWorker.associate = (m) => {
    ProductionWorker.belongsTo(m.ProductionBatch, { foreignKey: 'batch_id', as: 'batch' });
    ProductionWorker.belongsTo(m.Employee, { foreignKey: 'employee_id', as: 'employee' });
  };
  StockMovement.associate = (m) => StockMovement.belongsTo(m.Product, { foreignKey: 'product_id', as: 'product' });
  Purchase.associate = (m) => {
    Purchase.belongsTo(m.Supplier, { foreignKey: 'supplier_id', as: 'supplier' });
    Purchase.belongsTo(m.MoneyAccount, { foreignKey: 'money_account_id', as: 'account' });
    Purchase.hasMany(m.PurchaseItem, { foreignKey: 'purchase_id', as: 'items' });
  };
  PurchaseItem.associate = (m) => PurchaseItem.belongsTo(m.Product, { foreignKey: 'product_id', as: 'product' });

  return { ProductionBatch, ProductionWorker, ProductionLine, WashPayment, StockMovement, Purchase, PurchaseItem, TankIntake, TankStockMove };
};
