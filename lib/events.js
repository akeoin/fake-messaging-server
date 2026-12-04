'use strict';

const { EventEmitter } = require('events');

/** Shared bus: message:created | messages:deleted */
const bus = new EventEmitter();
bus.setMaxListeners(100);

module.exports = { bus };
