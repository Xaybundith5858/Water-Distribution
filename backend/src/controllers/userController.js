const userService = require('../services/userService');
const roleService = require('../services/roleService');
const { ctxOf } = require('../utils/paging');

const list = async (req, res) => res.json(await userService.list(req.query));
const roles = async (req, res) => res.json(await userService.roles());
const create = async (req, res) => res.status(201).json(await userService.create(req.body || {}, ctxOf(req)));
const update = async (req, res) => res.json(await userService.update(req.params.id, req.body || {}, ctxOf(req)));
const setPassword = async (req, res) => res.json(await userService.setPassword(req.params.id, req.body || {}, ctxOf(req)));

const permissionMatrix = async (req, res) => res.json(await roleService.matrix());
const setRolePermissions = async (req, res) => res.json(await roleService.setPermissions(req.params.id, req.body || {}, ctxOf(req)));

module.exports = { list, roles, create, update, setPassword, permissionMatrix, setRolePermissions };
