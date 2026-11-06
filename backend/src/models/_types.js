// Shared column helpers so every model maps money and flags the same way
const { DataTypes } = require('sequelize');

const money = (extra = {}) => ({ type: DataTypes.BIGINT, allowNull: false, defaultValue: 0, ...extra });
const flag = (defaultValue = false) => ({ type: DataTypes.BOOLEAN, allowNull: false, defaultValue });
const enumOf = (...values) => ({ type: DataTypes.ENUM(...values), allowNull: false });

// Tables with created_at only (append-only ledgers)
const createdOnly = { timestamps: true, createdAt: 'created_at', updatedAt: false };

module.exports = { DataTypes, money, flag, enumOf, createdOnly };
