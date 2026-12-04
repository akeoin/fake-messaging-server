'use strict';

const { settings, updateSettings } = require('../lib/smpp-realism');
const { info } = require('../lib/log');

const getSmppSettings = (_req, res) => res.json(settings);

/** Applies to every client of this server at once, until it restarts. */
const putSmppSettings = (req, res) => {
  const error = updateSettings(req.body);
  if (error) return res.status(400).json({ error });
  info('api', 'SMPP realism settings changed', settings);
  return res.json(settings);
};

module.exports = { getSmppSettings, putSmppSettings };
