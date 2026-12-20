'use strict';
const { Codex } = require('./codex');
const { Claude } = require('./claude');
const { Antigravity } = require('./antigravity');
const { WorkBuddy } = require('./workbuddy');

const createAdapters = (options) => [new Codex(options), new Claude(options), new Antigravity(options), new WorkBuddy(options)];

module.exports = { createAdapters };
