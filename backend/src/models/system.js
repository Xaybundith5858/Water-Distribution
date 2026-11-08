const { DataTypes, money, flag, createdOnly } = require('./_types');

module.exports = (sequelize) => {
  const CompanySetting = sequelize.define('CompanySetting', {
    name: { type: DataTypes.STRING(160), allowNull: false },
    phone: DataTypes.STRING(40),
    address: DataTypes.STRING(255),
    logo_path: DataTypes.STRING(255),
    receipt_footer: DataTypes.STRING(255),
    default_bonus_bp: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 1200 },
    wash_rate: money({ defaultValue: 1000 }),
    tank_deposit_amount: money(),
    debt_alert_days: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 30 },
    go_live_date: DataTypes.DATEONLY,
  }, { tableName: 'company_settings' });

  const Role = sequelize.define('Role', {
    code: { type: DataTypes.STRING(30), allowNull: false, unique: true },
    name: { type: DataTypes.STRING(80), allowNull: false },
    is_system: flag(),
  }, { tableName: 'roles' });

  const RolePermission = sequelize.define('RolePermission', {
    role_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    permission_code: { type: DataTypes.STRING(60), allowNull: false },
  }, { tableName: 'role_permissions', ...createdOnly });

  const Employee = sequelize.define('Employee', {
    code: { type: DataTypes.STRING(20), allowNull: false, unique: true },
    nickname: { type: DataTypes.STRING(60), allowNull: false },
    full_name: DataTypes.STRING(160),
    phone: DataTypes.STRING(40),
    position_id: DataTypes.INTEGER.UNSIGNED,
    monthly_salary: money(),
    is_washer: flag(),
    is_driver: flag(),
    is_active: flag(true),
    note: DataTypes.STRING(255),
  }, { tableName: 'employees' });

  const User = sequelize.define('User', {
    username: { type: DataTypes.STRING(60), allowNull: false, unique: true },
    password_hash: { type: DataTypes.STRING(100), allowNull: false },
    role_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    employee_id: DataTypes.INTEGER.UNSIGNED,
    is_active: flag(true),
    last_login_at: DataTypes.DATE,
  }, {
    tableName: 'users',
    defaultScope: { attributes: { exclude: ['password_hash'] } },
    scopes: { withPassword: { attributes: { include: ['password_hash'] } } },
  });

  const AuditLog = sequelize.define('AuditLog', {
    id: { type: DataTypes.BIGINT.UNSIGNED, primaryKey: true, autoIncrement: true },
    user_id: DataTypes.INTEGER.UNSIGNED,
    action: { type: DataTypes.STRING(20), allowNull: false },
    table_name: { type: DataTypes.STRING(60), allowNull: false },
    record_id: DataTypes.BIGINT.UNSIGNED,
    before_json: DataTypes.JSON,
    after_json: DataTypes.JSON,
    ip: DataTypes.STRING(45),
  }, { tableName: 'audit_logs', ...createdOnly });

  const DocumentSequence = sequelize.define('DocumentSequence', {
    prefix: { type: DataTypes.STRING(10), allowNull: false },
    year: { type: DataTypes.SMALLINT.UNSIGNED, allowNull: false },
    last_no: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
  }, { tableName: 'document_sequences', timestamps: true, createdAt: false, updatedAt: 'updated_at' });

  Role.associate = (m) => {
    Role.hasMany(m.RolePermission, { foreignKey: 'role_id', as: 'permissions' });
    Role.hasMany(m.User, { foreignKey: 'role_id' });
  };
  User.associate = (m) => {
    User.belongsTo(m.Role, { foreignKey: 'role_id', as: 'role' });
    User.belongsTo(m.Employee, { foreignKey: 'employee_id', as: 'employee' });
  };
  AuditLog.associate = (m) => AuditLog.belongsTo(m.User, { foreignKey: 'user_id', as: 'user' });

  Employee.associate = (m) => Employee.belongsTo(m.ListItem, { foreignKey: 'position_id', as: 'position' });

  return { CompanySetting, Role, RolePermission, Employee, User, AuditLog, DocumentSequence };
};
