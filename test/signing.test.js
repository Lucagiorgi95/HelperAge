const test = require('node:test');
const assert = require('node:assert');
const { creaConfig, statoFirma, pulisciEnv } = require('../packaging/signing.cjs');

const base = require('../package.json').build;
const azure = {
  AZURE_TENANT_ID: 't',
  AZURE_CLIENT_ID: 'c',
  AZURE_CLIENT_SECRET: 's',
  AZURE_TRUSTED_SIGNING_ENDPOINT: 'https://weu.codesigning.azure.net/',
  AZURE_TRUSTED_SIGNING_ACCOUNT: 'acc',
  AZURE_TRUSTED_SIGNING_PROFILE: 'prof',
  AZURE_TRUSTED_SIGNING_PUBLISHER: 'Luca Giorgi',
};

test('senza credenziali: build non firmata, configurazione base invariata', () => {
  const c = creaConfig(base, {});
  assert.strictEqual(statoFirma({}).windows, 'nessuna');
  assert.strictEqual(c.win.azureSignOptions, undefined);
  assert.strictEqual(c.win.signAndEditExecutable, true); // icona e versione nel .exe
  assert.strictEqual(c.win.icon, 'build/icon.ico');
  assert.deepStrictEqual(c.publish, base.publish);
  assert.strictEqual(c.forceCodeSigning, false);
});

test('segreti vuoti della CI contano come assenti', () => {
  const env = pulisciEnv({ WIN_CSC_LINK: '', AZURE_TENANT_ID: '  ' });
  assert.deepStrictEqual(env, {});
  assert.strictEqual(statoFirma(env).windows, 'nessuna');
});

test('Azure: opzioni di firma attive', () => {
  const c = creaConfig(base, azure);
  assert.strictEqual(statoFirma(azure).windows, 'azure');
  assert.strictEqual(c.win.signAndEditExecutable, true);
  assert.strictEqual(c.win.azureSignOptions.publisherName, 'Luca Giorgi');
});

test('certificato .pfx', () => {
  const env = { WIN_CSC_LINK: 'cert.pfx', WIN_CSC_KEY_PASSWORD: 'x', HELPERAGE_FORCE_SIGNING: '1' };
  const c = creaConfig(base, env);
  assert.strictEqual(statoFirma(env).windows, 'certificato');
  assert.strictEqual(c.win.signAndEditExecutable, true);
  assert.strictEqual(c.forceCodeSigning, true);
});
