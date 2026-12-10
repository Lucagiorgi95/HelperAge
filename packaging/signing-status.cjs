// @ts-check
// `npm run signing:check`: mostra quale firma verrà applicata con le variabili attuali.
const { statoFirma, pulisciEnv } = require('./signing.cjs');

const s = statoFirma(pulisciEnv({ ...process.env }));
const etichette = { azure: 'Azure Artifact Signing', certificato: 'certificato .pfx/.p12', nessuna: 'NESSUNA (build non firmata)' };
console.log(`Windows: ${etichette[s.windows]}`);
console.log(`Firma obbligatoria (HELPERAGE_FORCE_SIGNING): ${s.obbligatoria ? 'sì' : 'no'}`);
