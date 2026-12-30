const { DataTypes, money, enumOf, createdOnly } = require('./_types');

const status = { ...enumOf('ACTIVE', 'VOID'), defaultValue: 'ACTIVE' };
const userId = { type: DataTypes.INTEGER.UNSIGNED, allowNull: false };

module.exports = (sequelize) => {
  const Payroll = sequelize.define('Payroll', {
    payroll_no: { type: DataTypes.STRING(20), allowNull: false, unique: true },
    employee_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    period: { type: DataTypes.CHAR(7), allowNull: false },
    wash_qty_x100: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    wash_amount: money(),
    monthly_salary: money(),
    extra_amount: money(),
    advance_deducted: money(),
    net_amount: money(),
    carry_in: money(),
    carry_out: money(),
    status: { ...enumOf('DRAFT', 'PAID', 'VOID'), defaultValue: 'DRAFT' },
    money_account_id: DataTypes.INTEGER.UNSIGNED,
    paid_at: DataTypes.DATE,
    note: DataTypes.STRING(255),
    created_by: userId,
  }, { tableName: 'payrolls' });

  const SalaryAdvance = sequelize.define('SalaryAdvance', {
    employee_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    advanced_at: { type: DataTypes.DATEONLY, allowNull: false },
    amount: money(),
    money_account_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    payroll_id: DataTypes.INTEGER.UNSIGNED,
    status,
    note: DataTypes.STRING(255),
    created_by: userId,
  }, { tableName: 'salary_advances' });

  const Debt = sequelize.define('Debt', {
    debt_no: { type: DataTypes.STRING(20), allowNull: false, unique: true },
    direction: enumOf('PAYABLE', 'LOAN_OUT'),
    title: { type: DataTypes.STRING(160), allowNull: false },
    customer_id: DataTypes.INTEGER.UNSIGNED,
    party_name: DataTypes.STRING(160),
    principal: money(),
    balance: money(),
    opened_at: { type: DataTypes.DATEONLY, allowNull: false },
    status: { ...enumOf('OPEN', 'CLOSED', 'VOID'), defaultValue: 'OPEN' },
    note: DataTypes.STRING(255),
    created_by: userId,
  }, { tableName: 'debts' });

  const DebtTransaction = sequelize.define('DebtTransaction', {
    debt_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    txn_at: { type: DataTypes.DATEONLY, allowNull: false },
    amount: money(),
    money_account_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    status,
    note: DataTypes.STRING(255),
    created_by: userId,
  }, { tableName: 'debt_transactions', ...createdOnly });

  const Expense = sequelize.define('Expense', {
    expense_no: { type: DataTypes.STRING(20), allowNull: false, unique: true },
    expense_date: { type: DataTypes.DATEONLY, allowNull: false },
    category_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    amount: money(),
    currency: { type: DataTypes.CHAR(3), allowNull: false, defaultValue: 'LAK' },
    foreign_amount: DataTypes.DECIMAL(14, 2),
    money_account_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    vehicle_id: DataTypes.INTEGER.UNSIGNED,
    employee_id: DataTypes.INTEGER.UNSIGNED,
    purchase_id: DataTypes.INTEGER.UNSIGNED,
    payroll_id: DataTypes.INTEGER.UNSIGNED,
    wash_payment_id: DataTypes.INTEGER.UNSIGNED,
    debt_transaction_id: DataTypes.INTEGER.UNSIGNED,
    description: { type: DataTypes.STRING(255), allowNull: false },
    attachment_path: DataTypes.STRING(255),
    status,
    void_reason: DataTypes.STRING(255),
    created_by: userId,
  }, { tableName: 'expenses' });

  const MoneyTransfer = sequelize.define('MoneyTransfer', {
    transfer_no: { type: DataTypes.STRING(20), allowNull: false, unique: true },
    transferred_at: { type: DataTypes.DATE, allowNull: false },
    from_account_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    to_account_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    amount: money(),
    status,
    note: DataTypes.STRING(255),
    created_by: userId,
  }, { tableName: 'money_transfers' });

  const MoneyMovement = sequelize.define('MoneyMovement', {
    id: { type: DataTypes.BIGINT.UNSIGNED, primaryKey: true, autoIncrement: true },
    moved_at: { type: DataTypes.DATE, allowNull: false },
    money_account_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    amount: money(),
    source: enumOf('PAYMENT', 'EXPENSE', 'TRANSFER', 'ADVANCE', 'PAYROLL', 'DEBT', 'OPENING', 'ADJUST', 'DEPOSIT', 'SPLIT'),
    ref_table: DataTypes.STRING(40),
    ref_id: DataTypes.BIGINT.UNSIGNED,
    note: DataTypes.STRING(255),
    created_by: userId,
  }, { tableName: 'money_movements', ...createdOnly });

  const CashCount = sequelize.define('CashCount', {
    money_account_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    counted_at: { type: DataTypes.DATE, allowNull: false },
    system_balance: money(),
    counted_amount: money(),
    diff: money(),
    note: DataTypes.STRING(255),
    counted_by: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
  }, { tableName: 'cash_counts', ...createdOnly });

  // Investors and the monthly split of the money collected (profitSplitService)
  const Partner = sequelize.define('Partner', {
    name: { type: DataTypes.STRING(120), allowNull: false },
    share_bp: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  }, { tableName: 'partners' });

  const ProfitSplit = sequelize.define('ProfitSplit', {
    split_no: { type: DataTypes.STRING(20), allowNull: false, unique: true },
    period: { type: DataTypes.CHAR(7), allowNull: false },
    split_on: { type: DataTypes.DATEONLY, allowNull: false },
    collected: money(),
    deposits: money(),
    expenses: money(),
    total: money(),
    status,
    void_reason: DataTypes.STRING(255),
    voided_at: DataTypes.DATE,
    voided_by: DataTypes.INTEGER.UNSIGNED,
    note: DataTypes.STRING(255),
    created_by: userId,
  }, { tableName: 'profit_splits' });

  const ProfitSplitLine = sequelize.define('ProfitSplitLine', {
    split_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    partner_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    share_bp: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    amount: money(),
    money_account_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
  }, { tableName: 'profit_split_lines', timestamps: false });

  ProfitSplit.associate = (m) => ProfitSplit.hasMany(m.ProfitSplitLine, { foreignKey: 'split_id', as: 'lines' });
  ProfitSplitLine.associate = (m) => {
    ProfitSplitLine.belongsTo(m.Partner, { foreignKey: 'partner_id', as: 'partner' });
    ProfitSplitLine.belongsTo(m.MoneyAccount, { foreignKey: 'money_account_id', as: 'account' });
  };

  Payroll.associate = (m) => {
    Payroll.belongsTo(m.Employee, { foreignKey: 'employee_id', as: 'employee' });
    Payroll.hasMany(m.SalaryAdvance, { foreignKey: 'payroll_id', as: 'advances' });
    Payroll.belongsTo(m.MoneyAccount, { foreignKey: 'money_account_id', as: 'account' });
  };
  SalaryAdvance.associate = (m) => {
    SalaryAdvance.belongsTo(m.Employee, { foreignKey: 'employee_id', as: 'employee' });
    SalaryAdvance.belongsTo(m.MoneyAccount, { foreignKey: 'money_account_id', as: 'account' });
  };
  Debt.associate = (m) => {
    Debt.belongsTo(m.Customer, { foreignKey: 'customer_id', as: 'customer' });
    Debt.hasMany(m.DebtTransaction, { foreignKey: 'debt_id', as: 'transactions' });
  };
  DebtTransaction.associate = (m) => DebtTransaction.belongsTo(m.Debt, { foreignKey: 'debt_id', as: 'debt' });
  Expense.associate = (m) => {
    Expense.belongsTo(m.ExpenseCategory, { foreignKey: 'category_id', as: 'category' });
    Expense.belongsTo(m.MoneyAccount, { foreignKey: 'money_account_id', as: 'account' });
  };
  MoneyTransfer.associate = (m) => {
    MoneyTransfer.belongsTo(m.MoneyAccount, { foreignKey: 'from_account_id', as: 'fromAccount' });
    MoneyTransfer.belongsTo(m.MoneyAccount, { foreignKey: 'to_account_id', as: 'toAccount' });
  };
  MoneyMovement.associate = (m) => MoneyMovement.belongsTo(m.MoneyAccount, { foreignKey: 'money_account_id', as: 'account' });
  CashCount.associate = (m) => CashCount.belongsTo(m.MoneyAccount, { foreignKey: 'money_account_id', as: 'account' });

  return { Payroll, SalaryAdvance, Debt, DebtTransaction, Expense, MoneyTransfer, MoneyMovement, CashCount, Partner, ProfitSplit, ProfitSplitLine };
};
