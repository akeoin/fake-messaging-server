'use strict';

const { EventEmitter } = require('events');

/** Shared bus: message:created | messages:cleared */
const bus = new EventEmitter();
bus.setMaxListeners(100);

module.exports = { bus };
