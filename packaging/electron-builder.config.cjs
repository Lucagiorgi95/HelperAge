// @ts-check
// Punto d'ingresso per electron-builder (--config): la configurazione base è "build" in package.json,
// la firma (se ci sono le credenziali) è aggiunta da signing.cjs.
const { creaConfig, pulisciEnv } = require('./signing.cjs');

module.exports = creaConfig(require('../package.json').build, pulisciEnv(process.env));
