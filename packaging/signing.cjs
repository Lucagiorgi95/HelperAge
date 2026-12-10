// @ts-check
/**
 * Firma del codice per Windows (come in FC-Chaos): si attiva solo quando ci sono le credenziali
 * (variabili d'ambiente / segreti della CI). Senza credenziali la build resta non firmata ma funzionante.
 *
 * Windows, una delle due:
 *   - certificato .pfx/.p12: WIN_CSC_LINK (percorso, URL https o base64) + WIN_CSC_KEY_PASSWORD
 *   - Azure Artifact Signing (ex Trusted Signing): AZURE_TENANT_ID, AZURE_CLIENT_ID, AZURE_CLIENT_SECRET +
 *     AZURE_TRUSTED_SIGNING_ENDPOINT, _ACCOUNT, _PROFILE, _PUBLISHER
 * HELPERAGE_FORCE_SIGNING=1 fa fallire la build se la firma non è possibile.
 */

/** @typedef {Record<string, string | undefined>} Env */

/** Variabili di firma: se vuote (segreto non impostato in CI) vanno eliminate, non passate come "". */
const VARIABILI_FIRMA = [
  'CSC_LINK',
  'CSC_KEY_PASSWORD',
  'WIN_CSC_LINK',
  'WIN_CSC_KEY_PASSWORD',
  'AZURE_TENANT_ID',
  'AZURE_CLIENT_ID',
  'AZURE_CLIENT_SECRET',
  'AZURE_TRUSTED_SIGNING_ENDPOINT',
  'AZURE_TRUSTED_SIGNING_ACCOUNT',
  'AZURE_TRUSTED_SIGNING_PROFILE',
  'AZURE_TRUSTED_SIGNING_PUBLISHER',
];

const AZURE = [
  'AZURE_TENANT_ID',
  'AZURE_CLIENT_ID',
  'AZURE_CLIENT_SECRET',
  'AZURE_TRUSTED_SIGNING_ENDPOINT',
  'AZURE_TRUSTED_SIGNING_ACCOUNT',
  'AZURE_TRUSTED_SIGNING_PROFILE',
  'AZURE_TRUSTED_SIGNING_PUBLISHER',
];

/** @param {Env} env */
function pulisciEnv(env) {
  for (const k of VARIABILI_FIRMA) if (env[k] !== undefined && env[k].trim() === '') delete env[k];
  return env;
}

/** @param {Env} env @param {string[]} chiavi */
const tutte = (env, chiavi) => chiavi.every((k) => !!env[k] && env[k].trim() !== '');

/** @param {Env} env */
function statoFirma(env) {
  const azure = tutte(env, AZURE);
  const pfx = tutte(env, ['WIN_CSC_LINK']) || tutte(env, ['CSC_LINK']);
  return {
    /** Azure ha la precedenza sul certificato se sono configurati entrambi. */
    windows: azure ? 'azure' : pfx ? 'certificato' : 'nessuna',
    obbligatoria: env.HELPERAGE_FORCE_SIGNING === '1',
  };
}

/**
 * Parte dalla configurazione "build" di package.json e aggiunge la firma se possibile.
 * @param {Record<string, any>} base
 * @param {Env} env
 */
function creaConfig(base, env) {
  const firma = statoFirma(env);
  const win = { ...base.win, signtoolOptions: { signingHashAlgorithms: ['sha256'] } };
  if (firma.windows !== 'nessuna') {
    // per firmare electron-builder deve poter modificare l'eseguibile
    win.signAndEditExecutable = true;
  }
  if (firma.windows === 'azure') {
    win.azureSignOptions = {
      endpoint: env.AZURE_TRUSTED_SIGNING_ENDPOINT,
      codeSigningAccountName: env.AZURE_TRUSTED_SIGNING_ACCOUNT,
      certificateProfileName: env.AZURE_TRUSTED_SIGNING_PROFILE,
      publisherName: env.AZURE_TRUSTED_SIGNING_PUBLISHER,
    };
  }
  return { ...base, forceCodeSigning: firma.obbligatoria, win };
}

module.exports = { creaConfig, statoFirma, pulisciEnv, VARIABILI_FIRMA };
