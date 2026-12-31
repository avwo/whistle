# Local Agent API

Whistle's local API, for AI agents or third-party processes to programmatically operate the Whistle proxy service. It supports core functions such as rule management, plugin control, packet capture data retrieval, HTTPS proxy toggling, certificate management, and more. Usage details are as follows (ensure Whistle is globally installed and version >= 2.10.7):

``` javascript
const cp = require('child_process');
const qs = require('querystring');

const loadModule = require;
let w2Api;

/**
 * @async Asynchronously load the Whistle API module
 * @function loadApi
 * @description
 * Attempts to load Whistle's API module and verifies that its version meets the minimum requirement (>= 2.10.7).
 * If the version is too low, or if any error occurs during loading (e.g., child process invocation failure, module loading exception,
 * network status retrieval failure, etc.), the corresponding error is thrown.
 *
 * @returns {Promise<Object>} Returns the Whistle API module object (typically containing interfaces such as network and rules)
 *
 * @throws {Error} Thrown when executing the `w2 root bin/api` command fails (e.g., whistle is not installed or not in PATH; install it via `npm install -g whistle`)
 * @throws {Error} Thrown when calling `api.network.getStatus()` fails (e.g., the whistle or whistle client service is not running)
 * @throws {Error} Thrown when the Whistle version is lower than 2.10.7, with the error message 'Whistle version must be >= 2.10.7'
 *
 * @example
 * try {
 *   const api = await loadApi();
 *   // use api.network.getStatus() etc.
 * } catch (err) {
 *   console.error('Failed to load Whistle API:', err.message);
 * }
 */
const loadApi = async () => {
  if (!w2Api) {
    w2Api = loadModule(cp.spawnSync('w2', ['root', 'bin/api']).stdout.toString().trim());
  }
  const { version } = await w2Api.network.getStatus();
  const [major, minor, patch] = version.split('.').map(Number);
  w2Api.version = version;
  if (major > 2 || (major == 2 && (minor > 10 || (minor == 10 && patch >= 7)))) {
    return w2Api;
  }
  throw new Error('Whistle version must be >= 2.10.7');
};

/**
 * Set the version source policy.
 *
 * If the provided value is not in POLICY, it falls back to the default policy POLICY[0] ('cliClient').
 *
 * @param {string} p - The policy to set.
 *   Supported policy values include 'cliClient', 'cli', 'clientCli', 'client':
 *   - 'cliClient': CLI version takes precedence, client version as fallback
 *   - 'cli'      : use only the CLI version
 *   - 'clientCli': client version takes precedence, CLI version as fallback
 *   - 'client'   : use only the client version
 * @returns {void}
 */
const setPolicy = async (p) => {
  const api = await loadApi();
  return await api.setPolicy(p);
};

/**
 * Get the currently effective version source policy.
 *
 * @returns {string} The current policy value; see POLICY for possible values.
 */
const getPolicy = async () => {
  return policy;
};

/**
 * Generate a URL for accessing the Whistle capture UI. Open it in Chrome or the system's default browser to view captured data.
 *
 * The input is optional and supports the following sources:
 * - captured sessions
 * - local file directory
 * - temp file directory
 * - remote URL
 *
 * When no argument is passed, returns the default Whistle capture UI URL.
 *
 * @param sessions Optional. Captured sessions, a local file directory, a temp file directory, or a remote URL;
 *                 or `network`, `rules`, `values`, `plugins` to open the corresponding page;
 *                 when omitted, returns the default Whistle capture UI URL
 * @returns The URL for accessing the Whistle capture UI
 */
const createUrl = async (sessions) => {
  const api = await loadApi();
  return await api.createUrl(sessions);
};

/**
 * @abstract Check whether the current Whistle instance has HTTPS proxying enabled
 * @function isEnabledHTTPS
 * @description
 * Uses the Whistle API to check whether HTTPS proxying is currently enabled.
 * Depends on `loadApi()` to load the API module; if loading fails or the version is too low, an exception is thrown.
 *
 * @returns {Promise<boolean>} Whether HTTPS proxying is currently enabled
 * @throws {Error} Failed to load the Whistle API (e.g., the w2 command is unavailable, or a module loading error)
 * @throws {Error} Whistle version is lower than 2.10.7
 * @throws {Error} Whistle service is not running or `api.isEnabledHTTPS()` call fails
 *
 * @example
 * try {
 *   const enabled = await isEnabledHTTPS();
 *   console.log(`Is HTTPS proxying currently enabled: ${enabled}`);
 * } catch (err) {
 *   console.error('Failed to check HTTPS proxy status:', err.message);
 * }
 */
const isEnabledHTTPS = async () => {
  const api = await loadApi();
  return await api.isEnabledHTTPS();
};

/**
 * @async Set whether Whistle has HTTPS proxying enabled
 * @function setEnableHTTPS
 * @description
 * Uses the Whistle API to set whether HTTPS proxying is enabled on the current instance.
 * Depends on `loadApi()` to load the API module; if loading fails or the version is too low, an exception is thrown.
 *
 * @param {boolean} enable - Whether to enable HTTPS proxying
 * @returns {Promise<void>} No return value; the Promise resolves to empty on success
 * @throws {Error} Failed to load the Whistle API (e.g., the w2 command is unavailable, or a module loading error)
 * @throws {Error} Whistle version is lower than 2.10.7
 * @throws {Error} Whistle service is not running or `api.setEnableHTTPS()` call fails
 *
 * @example
 * try {
 *   await setEnableHTTPS(true);
 *   console.log('Successfully set HTTPS proxy enable state');
 * } catch (err) {
 *   console.error('Failed to set HTTPS proxy status:', err.message);
 * }
 */
const setEnableHTTPS = async (enable) => {
  const api = await loadApi();
  await api.setEnableHTTPS(enable);
};

/**
 * @async Get Whistle's root CA information
 * @function getRootCA
 * @description
 * Uses the Whistle API to retrieve the current instance's root CA information, including the certificate content and private key.
 * Depends on `loadApi()` to load the API module; if loading fails or the version is too low, an exception is thrown.
 *
 * @returns {Promise<Buffer>} Returns the root CA as a Buffer, which can be saved as a .crt file or used otherwise
 * @throws {Error} Failed to load the Whistle API (e.g., the w2 command is unavailable, or a module loading error)
 * @throws {Error} Whistle version is lower than 2.10.7
 * @throws {Error} Whistle service is not running or `api.getRootCA()` call fails
 */
const getRootCA = async () => {
  const api = await loadApi();
  return await api.getRootCA();
};

/**
 * @async Create a temp file and write the specified content
 * @function createFile
 * @description
 * Uses the Whistle API to create a temp file and write the specified content into it.
 * Depends on `loadApi()` to load the API module; if loading fails or the version is too low, an exception is thrown.
 *
 * @param {Buffer|string} data - The file content to write; can be a Buffer or a string
 * @returns {Promise<string>} Returns the path of the created file
 * @throws {Error} Failed to load the Whistle API (e.g., the w2 command is unavailable, or a module loading error)
 * @throws {Error} Whistle version is lower than 2.10.7
 * @throws {Error} Whistle service is not running or `api.createFile()` call fails
 *
 * @example
 * try {
 *   const filePath = await createFile('test');
 *   console.log(`Temp file created: ${filePath}`);
 *   // Temp file created: temp/7d2e9a424672279e5bcaab948a7a63fd47cb381626555835e828438762f86a96
 * } catch (err) {
 *   console.error('Failed to create temp file:', err.message);
 * }
 */
const createFile = async (data) => {
  const api = await loadApi();
  return await api.createFile(data);
};

/**
 * @async Get the content of the specified file
 * @function getFile
 * @description
 * Uses the Whistle API to read the content of the file at the specified path and returns it as a string.
 * Depends on `loadApi()` to load the API module; if loading fails or the version is too low, an exception is thrown.
 *
 * @param {string} filePath - The path of the file to read
 * @returns {Promise<string>} Returns the file content as a string
 * @throws {Error} Failed to load the Whistle API (e.g., the w2 command is unavailable, or a module loading error)
 * @throws {Error} Whistle version is lower than 2.10.7
 * @throws {Error} Whistle service is not running or `api.getFile()` call fails (e.g., the file does not exist)
 */
const getFile = async (filePath) => {
  const api = await loadApi();
  return await api.getFile(filePath);
};

/**
 * @async Get the current status configuration of the Whistle rules engine
 * @function getRulesStatus
 * @description
 * Uses the Whistle API to retrieve the rule list, enabled state, and priority policy, etc.
 * Depends on `loadApi()` to load the API module; if loading fails or the version is too low, an exception is thrown.
 *
 * @returns {Promise<{
 *   laterRulesFirst: boolean,   // Whether the "later rules first" policy is enabled (i.e., later matched rules override earlier ones)
 *   multiSelect: boolean,       // Whether multi-select mode is enabled
 *   pluginsDisabled: boolean,   // Whether all plugin rules are globally disabled
 *   disabled: boolean,          // Whether the Whistle proxy is globally disabled (all rules are inactive)
 *   list: Array<{
 *     name: string,            // Name of the rule file/config
 *     selected: boolean        // Whether it is currently active (checked)
 *   }>
 * }>} Returns an object containing the rule status and list
 *
 * @throws {Error} Failed to load the Whistle API (e.g., the w2 command is unavailable, or a module loading error)
 * @throws {Error} Whistle version is lower than 2.10.7
 * @throws {Error} Whistle service is not running or `api.rules.getStatus()` call fails
 *
 * @example
 * try {
 *   const { list, disabled, multiSelect, laterRulesFirst } = await getRulesStatus();
 *   const activeRules = list.filter(r => r.selected);
 *   console.log(`Active rules (${activeRules.length}):`, activeRules.map(r => r.name));
 * } catch (err) {
 *   console.error('Failed to get rules status:', err.message);
 * }
 */
const getRulesStatus = async () => {
  const api = await loadApi();
  return await api.rules.getStatus();
};

/**
 * @async Turn off the Whistle rules engine
 * @function turnOffRules
 * @description
 * Globally disables all rules (excluding plugin rules) via the Whistle API.
 * This takes effect immediately and affects request handling for the current proxy session.
 * Depends on `loadApi()` to load the API module; if loading fails or the Whistle service is not running or the version is incompatible, it fails.
 *
 * @returns {Promise<void>} No return value; the Promise resolves to empty on success
 *
 * @throws {Error} Failed to load the Whistle API (e.g., the `w2` command is unavailable, or a module loading error)
 * @throws {Error} Whistle version is lower than 2.10.7
 * @throws {Error} Whistle service is not started or `api.rules.turnOff()` call fails (e.g., network error)
 *
 * @example
 * try {
 *   await turnOffRules();
 *   console.log('Rules have been turned off; requests will no longer be affected by Whistle rules');
 * } catch (err) {
 *   console.error('Failed to turn off rules:', err.message);
 *   // You may downgrade or retry based on the error type
 * }
 */
const turnOffRules = async () => {
  const api = await loadApi();
  await api.rules.turnOff();
};

/**
 * @async Turn on the Whistle rules engine
 * @function turnOnRules
 * @description
 * Globally enables all previously configured rules (excluding plugin rules) via the Whistle API.
 * This takes effect immediately and restores the rule-processing logic for proxied requests.
 * Depends on `loadApi()` to load the API module; if loading fails or the Whistle service is not running or the version is incompatible, it fails.
 *
 * @returns {Promise<void>} No return value; the Promise resolves to empty on success
 *
 * @throws {Error} Failed to load the Whistle API (e.g., the `w2` command is unavailable, or a module loading error)
 * @throws {Error} Whistle version is lower than 2.10.7
 * @throws {Error} Whistle service is not started or `api.rules.turnOn()` call fails (e.g., network error)
 *
 * @example
 * try {
 *   await turnOnRules();
 *   console.log('Rules have been enabled; requests will be processed according to the configured rules');
 * } catch (err) {
 *   console.error('Failed to enable rules:', err.message);
 *   // You may downgrade or retry based on the error type
 * }
 */
const turnOnRules = async () => {
  const api = await loadApi();
  await api.rules.turnOn();
};

/**
 * @async Select (activate) the specified Whistle rule file and automatically enable the rules engine
 * @function selectRule
 * @description
 * Calls the Whistle API to select the rule file with the specified name (typically from the rule list).
 * If the selection succeeds (returns a truthy value), it automatically calls `turnOnRules()` to enable the global rules engine,
 * making the rule take effect immediately. Depends on `loadApi()` to load the API module.
 *
 * @param {string} ruleName - The name of the rule file to activate (must exactly match a name in the rule list)
 *
 * @returns {Promise<boolean>} Whether the corresponding ruleName exists
 *
 * @throws {Error} Failed to load the Whistle API (e.g., the `w2` command is unavailable, or a module loading error)
 * @throws {Error} Whistle version is lower than 2.10.7
 * @throws {Error} Whistle service is not started or `api.rules.select()` call fails (e.g., network error)
 * @throws {Error} Thrown if selection succeeds but enabling the rules engine (`turnOnRules()`) fails
 *
 * @example
 * try {
 *   await selectRule('dev-rules');
 *   console.log('Rule "dev-rules" has been selected and enabled');
 * } catch (err) {
 *   console.error('Operation failed:', err.message);
 * }
 */
const selectRule = async (ruleName) => {
  const api = await loadApi();
  const result = await api.rules.select(ruleName);
  if (result) {
    await turnOnRules();
  }
  await result;
};

/**
 * @async Unselect (deactivate) the specified Whistle rule file
 * @function unselectRule
 * @description
 * Calls the Whistle API to unselect the rule file with the specified name (typically from the rule list).
 * Depends on `loadApi()` to load the API module.
 *
 * @param {string} ruleName - The name of the rule file to deactivate (must exactly match a name in the rule list; if ruleName is omitted, unselects all rules)
 *
 * @returns {Promise<boolean>} Whether the corresponding ruleName exists
 *
 * @throws {Error} Failed to load the Whistle API (e.g., the `w2` command is unavailable, or a module loading error)
 * @throws {Error} Whistle version is lower than 2.10.7
 * @throws {Error} Whistle service is not started or `api.rules.unselect()` call fails (e.g., network error)
 *
 * @example
 * try {
 *   await unselectRule('dev-rules');
 *   console.log('Rule "dev-rules" has been unselected');
 * } catch (err) {
 *   console.error('Operation failed:', err.message);
 * }
 */
const unselectRule = async (ruleName) => {
  const api = await loadApi();
  const result = await api.rules.unselect(ruleName);
  await result;
};

/**
 * @async Get the content details of the specified rule file
 * @function getRule
 * @description
 * Uses the Whistle API to read the content of the rule file with the specified name and returns its detailed configuration.
 * Depends on `loadApi()` to load the API module.
 *
 * @param {string} ruleName - The name of the rule file (must exactly match a name in the Whistle rule list)
 *
 * @returns {Promise<{
 *   value: string,         // The rule content (e.g., "* www.example.com 127.0.0.1")
 *   selected: boolean,     // Whether it is currently selected
 * }>} Returns the rule object; the exact fields may vary between Whistle versions
 *
 * @throws {Error} Failed to load the Whistle API (e.g., the `w2` command is unavailable, or a module loading error)
 * @throws {Error} Whistle version is lower than 2.10.7
 * @throws {Error} Whistle service is not started or `api.rules.get()` call fails (e.g., the rule name does not exist)
 *
 * @example
 * try {
 *   const rule = await getRule('my-rules');
 *   console.log(`Rule content:\n${rule.value}`);
 *   if (rule.selected) {
 *     console.log('This rule is currently active');
 *   }
 * } catch (err) {
 *   console.error('Failed to get rule:', err.message);
 * }
 */
const getRule = async (ruleName) => {
  const api = await loadApi();
  return await api.rules.get(ruleName);
};

/**
 * @async Get the current Whistle rule list
 * @function getRuleList
 * @description
 * Uses the Whistle API to retrieve the list of all configured rule files, including each rule's name, content, and active state.
 * Depends on `loadApi()` to load the API module.
 *
 * @returns {Promise<Array<{
 *   name: string,      // Rule file name
 *   value: string,     // Rule content (e.g., "* www.example.com 127.0.0.1")
 *   selected: boolean  // Whether it is currently selected (active)
 * }>>} Returns an array of rule objects; may be an empty array
 *
 * @throws {Error} Failed to load the Whistle API (e.g., the `w2` command is unavailable, or a module loading error)
 * @throws {Error} Whistle version is lower than 2.10.7
 * @throws {Error} Whistle service is not started or `api.rules.getList()` call fails (e.g., network error)
 *
 * @example
 * try {
 *   const rules = await getRuleList();
 *   console.log(`Total ${rules.length} rules`);
 *   const activeRules = rules.filter(r => r.selected);
 *   console.log(`Active rules (${activeRules.length}):`, activeRules.map(r => r.name));
 * } catch (err) {
 *   console.error('Failed to get rule list:', err.message);
 * }
 */
const getRuleList = async () => {
  const api = await loadApi();
  return await api.rules.getList();
};

/**
 * @async Check whether the current Whistle instance has multi-select mode enabled
 * @function isMultiSelect
 * @description
 * Uses the Whistle API to check whether multi-select mode is enabled on the current rules engine.
 * Depends on `loadApi()` to load the API module; if loading fails or the version is too low, an exception is thrown.
 *
 * @returns {Promise<boolean>} Whether multi-select mode is currently enabled
 * @throws {Error} Failed to load the Whistle API (e.g., the w2 command is unavailable, or a module loading error)
 * @throws {Error} Whistle version is lower than 2.10.7
 * @throws {Error} Whistle service is not running or `api.rules.isMultiSelect()` call fails
 *
 * @example
 * try {
 *   const multiSelect = await isMultiSelect();
 *   console.log(`Is multi-select mode currently enabled: ${multiSelect}`);
 * } catch (err) {
 *   console.error('Failed to check multi-select mode status:', err.message);
 * }
 */
const isMultiSelect = async () => {
  const api = await loadApi();
  return await api.rules.isMultiSelect();
};

/**
 * @async Set whether Whistle rules engine has multi-select mode enabled
 * @function setMultiSelect
 * @description
 * Uses the Whistle API to set whether multi-select mode is enabled on the current rules engine.
 * Depends on `loadApi()` to load the API module; if loading fails or the version is too low, an exception is thrown.
 *
 * @param {boolean} enable - Whether to enable multi-select mode
 * @returns {Promise<void>} No return value; the Promise resolves to empty on success
 * @throws {Error} Failed to load the Whistle API (e.g., the w2 command is unavailable, or a module loading error)
 * @throws {Error} Whistle version is lower than 2.10.7
 * @throws {Error} Whistle service is not running or `api.rules.setMultiSelect()` call fails
 *
 * @example
 * try {
 *   await setMultiSelect(true);
 *   console.log('Multi-select mode has been enabled');
 * } catch (err) {
 *   console.error('Failed to set multi-select mode:', err.message);
 * }
 */
const setMultiSelect = async (enable) => {
  const api = await loadApi();
  await api.rules.setMultiSelect(enable);
};

/**
 * @async Set whether Whistle rules engine has later-rules-first enabled
 * @function setLaterRulesFirst
 * @description
 * Uses the Whistle API to set whether the later-rules-first policy is enabled on the current rules engine.
 * Depends on `loadApi()` to load the API module; if loading fails or the version is too low, an exception is thrown.
 *
 * @param {boolean} enable - Whether to enable later-rules-first
 * @returns {Promise<void>} No return value; the Promise resolves to empty on success
 * @throws {Error} Failed to load the Whistle API (e.g., the w2 command is unavailable, or a module loading error)
 * @throws {Error} Whistle version is lower than 2.10.7
 * @throws {Error} Whistle service is not running or `api.rules.setLaterRulesFirst()` call fails
 *
 * @example
 * try {
 *   await setLaterRulesFirst(true);
 *   console.log('Later-rules-first has been enabled');
 * } catch (err) {
 *   console.error('Failed to set later-rules-first:', err.message);
 * }
 */
const setLaterRulesFirst = async (enable) => {
  const api = await loadApi();
  await api.rules.setLaterFirst(enable);
};

/**
 * @async Add a new rule file to the Whistle rules engine
 * @function addRule
 * @description
 * Uses the Whistle API to add a new rule file, optionally selecting (activating) it immediately.
 * Depends on `loadApi()` to load the API module; if loading fails or the version is too low, an exception is thrown.
 *
 * @param {string} name - The rule name
 * @param {string} value - The rule content
 * @param {boolean} selected - Whether to select it
 * @returns {Promise<void>} No return value; the Promise resolves to empty on success
 * @throws {Error} Failed to load the Whistle API (e.g., the w2 command is unavailable, or a module loading error)
 * @throws {Error} Whistle version is lower than 2.10.7
 * @throws {Error} Whistle service is not running or `api.rules.add()` call fails
 *
 * @example
 * try {
 *   await addRule('my-rule', '* www.example.com 127.0.0.1', true);
 *   console.log('Rule has been added');
 * } catch (err) {
 *   console.error('Failed to add rule:', err.message);
 * }
 */
const addRule = async (name, value, selected) => {
  const api = await loadApi();
  await api.rules.add(name, value, selected);
};

/**
 * @async Move the specified rule file to the top of the rule list
 * @function moveRuleToTop
 * @description
 * Uses the Whistle API to move the specified rule file to the top of the rule list.
 * Depends on `loadApi()` to load the API module; if loading fails or the version is too low, an exception is thrown.
 *
 * @param {string} ruleName - The name of the rule file (must exactly match a name in the rule list)
 * @returns {Promise<void>} No return value; the Promise resolves to empty on success
 * @throws {Error} Failed to load the Whistle API (e.g., the w2 command is unavailable, or a module loading error)
 * @throws {Error} Whistle version is lower than 2.10.7
 * @throws {Error} Whistle service is not running or `api.rules.moveToTop()` call fails
 *
 * @example
 * try {
 *   await moveRuleToTop('my-rule');
 *   console.log('Rule has been moved to the top');
 * } catch (err) {
 *   console.error('Failed to move rule:', err.message);
 * }
 */
const moveRuleToTop = async (ruleName) => {
  const api = await loadApi();
  await api.rules.moveToTop(ruleName);
};

/**
 * @async Get the Whistle Values list
 * @function getValueList
 * @description
 * Uses the Whistle API to retrieve the currently configured Values list, returning each Value's name and value.
 * Depends on `loadApi()` to load the API module; if loading fails or the version is too low, an exception is thrown.
 *
 * @returns {Promise<Array<{ name: string, value: string }>>} Returns an array of Value objects; may be an empty array
 * @throws {Error} Failed to load the Whistle API (e.g., the w2 command is unavailable, or a module loading error)
 * @throws {Error} Whistle version is lower than 2.10.7
 * @throws {Error} Whistle service is not running or `api.values.getList()` call fails
 *
 * @example
 * try {
 *   const values = await getValueList();
 *   console.log(`Total ${values.length} Values`);
 *   values.forEach(v => console.log(`${v.name}: ${v.value}`));
 * } catch (err) {
 *   console.error('Failed to get Values list:', err.message);
 * }
 */
const getValueList = async () => {
  const api = await loadApi();
  return await api.values.getList();
};

/**
 * @async Get the specified Value
 * @function getValue
 * @description
 * Uses the Whistle API to retrieve the specified Value.
 * Depends on `loadApi()` to load the API module; if loading fails or the version is too low, an exception is thrown.
 *
 * @param {string} name - The name of the Value
 * @returns {Promise<{ name: string, value: string }>} Returns the Value object; returns `null` or `undefined` if it does not exist
 * @throws {Error} Failed to load the Whistle API (e.g., the w2 command is unavailable, or a module loading error)
 * @throws {Error} Whistle version is lower than 2.10.7
 * @throws {Error} Whistle service is not running or `api.values.get()` call fails
 *
 * @example
 * try {
 *   const value = await getValue('my-value');
 *   console.log(`${value.name}: ${value.value}`);
 * } catch (err) {
 *   console.error('Failed to get Value:', err.message);
 * }
 */
const getValue = async (name) => {
  const api = await loadApi();
  return await api.values.get(name);
};

/**
 * @async Add a new Value
 * @function addValue
 * @description
 * Uses the Whistle API to add a new Value.
 * Depends on `loadApi()` to load the API module; if loading fails or the version is too low, an exception is thrown.
 *
 * @param {string} name - The name of the Value
 * @param {string} value - The value of the Value
 * @returns {Promise<void>} No return value; the Promise resolves to empty on success
 * @throws {Error} Failed to load the Whistle API (e.g., the w2 command is unavailable, or a module loading error)
 * @throws {Error} Whistle version is lower than 2.10.7
 * @throws {Error} Whistle service is not running or `api.values.add()` call fails
 *
 * @example
 * try {
 *   await addValue('my-value', 'some-value');
 *   console.log('Value has been added');
 * } catch (err) {
 *   console.error('Failed to add Value:', err.message);
 * }
 */
const addValue = async (name, value) => {
  const api = await loadApi();
  await api.values.add(name, value);
};

/**
 * @async Get status information for Whistle plugins
 * @function getPluginsStatus
 * @description
 * Uses the Whistle API to retrieve status information for currently installed plugins, including each plugin's name and enabled state.
 * Depends on `loadApi()` to load the API module; if loading fails or the version is too low, an exception is thrown.
 *
 * @returns {Promise<Array<{ name: string, moduleName: string, version: string, selected: boolean }>>} Returns an array of plugin status objects; may be an empty array
 * @throws {Error} Failed to load the Whistle API (e.g., the w2 command is unavailable, or a module loading error)
 * @throws {Error} Whistle version is lower than 2.10.7
 * @throws {Error} Whistle service is not running or `api.plugins.getStatus()` call fails
 *
 * @example
 * try {
 *   const plugins = await getPluginsStatus();
 *   console.log(`Total ${plugins.length} plugins`);
 *   plugins.forEach(p => console.log(`${p.name}: ${p.selected ? 'enabled' : 'disabled'}`));
 * } catch (err) {
 *   console.error('Failed to get plugin status:', err.message);
 * }
 */
const getPluginsStatus = async () => {
  const api = await loadApi();
  return await api.plugins.getStatus();
};

/**
 * @async Enable Whistle plugins
 * @function turnOnPlugins
 * @description
 * Uses the Whistle API to enable all installed plugins.
 * Depends on `loadApi()` to load the API module; if loading fails or the version is too low, an exception is thrown.
 *
 * @returns {Promise<void>} No return value; the Promise resolves to empty on success
 * @throws {Error} Failed to load the Whistle API (e.g., the w2 command is unavailable, or a module loading error)
 * @throws {Error} Whistle version is lower than 2.10.7
 * @throws {Error} Whistle service is not running or `api.plugins.turnOn()` call fails
 *
 * @example
 * try {
 *   await turnOnPlugins();
 *   console.log('All plugins have been enabled');
 * } catch (err) {
 *   console.error('Failed to enable plugins:', err.message);
 * }
 */
const turnOnPlugins = async () => {
  const api = await loadApi();
  await api.plugins.turnOn();
};

/**
 * @async Disable Whistle plugins
 * @function turnOffPlugins
 * @description
 * Uses the Whistle API to disable all installed plugins.
 * Depends on `loadApi()` to load the API module; if loading fails or the version is too low, an exception is thrown.
 *
 * @returns {Promise<void>} No return value; the Promise resolves to empty on success
 * @throws {Error} Failed to load the Whistle API (e.g., the w2 command is unavailable, or a module loading error)
 * @throws {Error} Whistle version is lower than 2.10.7
 * @throws {Error} Whistle service is not running or `api.plugins.turnOff()` call fails
 *
 * @example
 * try {
 *   await turnOffPlugins();
 *   console.log('All plugins have been disabled');
 * } catch (err) {
 *   console.error('Failed to disable plugins:', err.message);
 * }
 */
const turnOffPlugins = async () => {
  const api = await loadApi();
  await api.plugins.turnOff();
};

/**
 * @async Get the Whistle plugin list
 * @function getPluginList
 * @description
 * Uses the Whistle API to retrieve information for all currently installed plugins, including plugin metadata, version, description, rule configuration, and active state.
 * Depends on `loadApi()` to load the API module; if loading fails or the version is too low, an exception is thrown.
 *
 * @returns {Promise<Array<{
 *   moduleName: string,          // Plugin module name (e.g., 'whistle.inspect')
 *   name: string,                // Plugin short name (e.g., 'inspect')
 *   mtime: number,               // Plugin last modified time (Unix millisecond timestamp)
 *   version: string,             // Plugin version (e.g., '2.3.0')
 *   description: string,         // Plugin description
 *   homepage: string,            // Plugin homepage URL
 *   rules: string,               // Custom rules content (may be empty)
 *   _rules: string,              // Internal rules expression (usually contains dynamic substitution logic)
 *   resRules: string,            // Response rules content (may be empty)
 *   selected: boolean            // Whether the plugin is currently enabled
 * }>>} Returns an array of plugin objects; returns an empty array if there are no plugins
 *
 * @throws {Error} Failed to load the Whistle API (e.g., the `w2` command is unavailable, or a module loading error)
 * @throws {Error} Whistle version is lower than 2.10.7
 * @throws {Error} Whistle service is not running or `api.plugins.getList()` call fails
 *
 * @example
 * try {
 *   const plugins = await getPluginList();
 *   console.log(`Total ${plugins.length} plugins`);
 *   plugins.forEach(p => {
 *     console.log(`${p.name} (${p.version}): ${p.selected ? 'enabled' : 'disabled'}`);
 *     console.log(`  Description: ${p.description}`);
 *   });
 * } catch (err) {
 *   console.error('Failed to get plugin list:', err.message);
 * }
 */
const getPluginList = async () => {
  const api = await loadApi();
  return await api.plugins.getList();
};

/**
 * @async Get the specified Whistle plugin
 * @function getPlugin
 * @description
 * Uses the Whistle API to retrieve information for the specified plugin.
 * Depends on `loadApi()` to load the API module; if loading fails or the version is too low, an exception is thrown.
 *
 * @param {string} name - The plugin name
 * @returns {Promise<{
 *   moduleName: string,          // Plugin module name (e.g., 'whistle.inspect')
 *   name: string,                // Plugin short name (e.g., 'inspect')
 *   mtime: number,               // Plugin last modified time (Unix millisecond timestamp)
 *   version: string,             // Plugin version (e.g., '2.3.0')
 *   description: string,         // Plugin description
 *   homepage: string,            // Plugin homepage URL
 *   rules: string,               // Custom rules content (may be empty)
 *   _rules: string,              // Internal rules expression (usually contains dynamic substitution logic)
 *   resRules: string,            // Response rules content (may be empty)
 *   selected: boolean            // Whether the plugin is currently enabled
 * }>} Returns the plugin object; returns `null` or `undefined` if it does not exist
 * @throws {Error} Failed to load the Whistle API (e.g., the w2 command is unavailable, or a module loading error)
 * @throws {Error} Whistle version is lower than 2.10.7
 * @throws {Error} Whistle service is not running or `api.plugins.get()` call fails
 *
 * @example
 * try {
 *   const plugin = await getPlugin('my-plugin');
 *   console.log(`${plugin.name}: ${plugin.enabled ? 'enabled' : 'disabled'}`);
 * } catch (err) {
 *   console.error('Failed to get plugin:', err.message);
 * }
 */
const getPlugin = async (name) => {
  const api = await loadApi();
  return await api.plugins.get(name);
};

/**
 * @async Select the specified Whistle plugin
 * @function selectPlugin
 * @description
 * Uses the Whistle API to select the specified plugin.
 * Depends on `loadApi()` to load the API module; if loading fails or the version is too low, an exception is thrown.
 *
 * @param {string} name - The plugin name
 * @returns {Promise<boolean>} Returns the selection result: `true` on success, `false` on failure
 * @throws {Error} Failed to load the Whistle API (e.g., the w2 command is unavailable, or a module loading error)
 * @throws {Error} Whistle version is lower than 2.10.7
 * @throws {Error} Whistle service is not running or `api.plugins.select()` call fails
 *
 * @example
 * try {
 *   const result = await selectPlugin('my-plugin');
 *   if (result) {
 *     console.log('Plugin selected and enabled');
 *   } else {
 *     console.log('Failed to select plugin; it may not exist');
 *   }
 * } catch (err) {
 *   console.error('Failed to select plugin:', err.message);
 * }
 */
const selectPlugin = async (name) => {
  const api = await loadApi();
  const result = await api.plugins.select(name);
  if (result) {
    await turnOnPlugins();
  }
  return result;
};

/**
 * @async Unselect the specified Whistle plugin
 * @function unselectPlugin
 * @description
 * Uses the Whistle API to unselect the specified plugin.
 * Depends on `loadApi()` to load the API module; if loading fails or the version is too low, an exception is thrown.
 *
 * @param {string} name - The plugin name
 * @returns {Promise<boolean>} Returns the unselect result: `true` on success, `false` on failure
 * @throws {Error} Failed to load the Whistle API (e.g., the w2 command is unavailable, or a module loading error)
 * @throws {Error} Whistle version is lower than 2.10.7
 * @throws {Error} Whistle service is not running or `api.plugins.unselect()` call fails
 * @example
 * try {
 *   const result = await unselectPlugin('my-plugin');
 *   if (result) {
 *     console.log('Plugin unselected and disabled');
 *   } else {
 *     console.log('Failed to unselect plugin; it may not exist');
 *   }
 * } catch (err) {
 *   console.error('Failed to unselect plugin:', err.message);
 * }
 */
const unselectPlugin = async (name) => {
  const api = await loadApi();
  return await api.plugins.unselect(name);
};

const URLENCODED_RE = /application\/x-www-form-urlencoded/i;
const POST_RE = /^post$/i;
const isUrlEncoded = (req) => {
  var type = req.headers?.['content-type'];
  if (!type || !POST_RE.test(req.method)) {
    return;
  }
  return URLENCODED_RE.test(type);
};

const formatData = (session, utils, isRes) => {
  let data = session[isRes ? 'res' : 'req'];
  let body = data.body || '';
  let raw;
  let json;

  const getBody = () => {
    if (body == null) {
      raw = raw || (isRes ? utils.getRawRes(data) : utils.getRawReq(data));
      body = raw ? raw.substring(raw.indexOf('\r\n\r\n') + 4) : '';
    }
    return body;
  };

  Object.defineProperties(data, {
    body: {
      configurable: true,
      get: getBody,
    },
    json: {
      configurable: true,
      get() {
        if (json) {
          return json;
        }
        getBody();
        if (body) {
          if (!isRes && isUrlEncoded(data)) {
            json = qs.parse(body);
          } else {
            try {
              json = JSON.parse(body);
            } catch (e) {}
          }
        }
        json = json || {};
        return json;
      }
    },
    raw: {
      configurable: true,
      get() {
        if (raw == null) {
          raw = isRes ? utils.getRawRes(data) : utils.getRawReq(data);
        }
        return raw;
      }
    },
  });
};

const formatSession = (session, utils) => {
  let timings;
  let rules;
  Object.defineProperties(session, {
    timings: {
      configurable: true,
      get() {
        timings = timings || utils.getTimings(session);
        return timings;
      }
    },
    rawRules: {
      configurable: true,
      get() {
        rules = rules || utils.getRules(session);
        return rules.join('\n');
      }
    },
  });
  formatData(session, utils);
  formatData(session, utils, false);
  return session;
};

/**
 * @async Get captured sessions (supports automatic pagination)
 * @function getSessions
 * @description
 * Retrieves captured records for HTTP/WebSocket and other protocols by conditions. Supports combined filtering by cursor, time, resource type, URL keyword, request method, status code, and request/response headers.
 *
 * **Filtering logic**:
 * - All non-empty conditions are combined with **AND** (all must be satisfied);
 * - For `method` and `statusCode`, multiple values are combined with **OR** (any match satisfies the condition);
 * - `latest` has the highest priority; once true, at most 120 of the latest records are returned regardless of count;
 * - If both `startId` and `startTime` are provided, the **first request** uses the newer of the two as the starting point, and subsequent pages use only `startId` (`startTime` is cleared automatically);
 * - `reqHeader` and `resHeader` are objects that support substring matching by header name and value.
 *
 * **Pagination**:
 * - Each call fetches at most 120 records from the Whistle service (underlying API limit); the function **automatically loops through pages** until `count` is reached or the end of the latest data is reached.
 * - The pagination cursor automatically uses the `id` of the last record on the previous page as the next `startId` and clears `startTime`, ensuring subsequent pages are cursor-based only.
 * - If `latest=true`, only one request is made, returning the latest several records (at most 120), ignoring `count` and any cursor/time parameters.
 * - **Important limitation**: because the Whistle API's `startId` has "**greater than**" semantics (i.e., it can only scroll forward in time), **if neither `startId` nor `startTime` is provided**, the function starts from the latest data and **can only retrieve the first page (at most 120 records)**; subsequent requests attempting to fetch newer data are typically empty. To fetch large amounts of historical data, first obtain an earlier `startId` by other means as the starting point.
 *
 * @param {Object} options - Configuration object
 * @param {number} [options.count=3600] - The maximum number of records to fetch. The actual count ≤ this value, and is subject to the 120-per-page limit and the actual data volume. Ignored when `latest=true`.
 * @param {boolean} [options.latest=false] - Whether to fetch only the latest records.
 *                                           - `true`: make a single request, returning the latest several records (at most 120);
 *                                           - `false`: combined with `startId` or `startTime` for incremental fetching, automatically paginating until `count` is reached or the end of data is reached.
 * @param {string|number} [options.startId] - Cursor ID (typically the record's auto-increment primary key or unique sequence, formatted like `"1784905385300-003"`).
 *                                            Fetches incremental data with record IDs **greater than** this value (i.e., newer data).
 *                                            If `startTime` is also provided, the first request uses whichever is closer to the latest data as the starting point; subsequent pages use only `startId`.
 * @param {number} [options.startTime] - Start timestamp (Unix milliseconds).
 *                                       Fetches incremental data with record generation time **greater than** this value.
 *                                       Only effective on the first request (if `startId` is also provided, the newer one is used); cleared on subsequent pages.
 * @param {string} [options.type] - Resource type filter, matching the options in the Network bottom filter bar of the capture UI (case-insensitive).
 *                                  Supported enum values (other strings mean no filtering):
 *                                  - `JSON`: JSON request/response
 *                                  - `HTML`: HTML document
 *                                  - `CSS`: stylesheet
 *                                  - `JS`: JavaScript script
 *                                  - `Font`: font file
 *                                  - `Img`: image resource
 *                                  - `Media`: audio/video media
 *                                  - `WS`: WebSocket frame data
 *                                  - `Tunnel`: tunnel connection (e.g., WebSocket upgrade)
 *                                  - `Wasm`: WebAssembly module
 *                                  - `Mock`: Mock data
 *                                  - `Rules`: requests matching a rule
 *                                  - `Import`: imported data
 *                                  - `Composer`: requests sent via Composer
 *                                  - `Error`: error requests (status code >= 400, captureError, aborted requests, etc.)
 *                                  - `captureError`: Tunnel requests whose HTTPS parsing failed
 * @param {string} [options.subUrl] - Requests whose URL contains this string (case-insensitive).
 *                                    For example, `"/api/user"` matches all URLs containing that path.
 * @param {string|string[]} [options.method] - HTTP request method(s); supports multiple (array or comma-separated string such as `"GET,POST"`, case-insensitive).
 *                                             Matching any of the methods satisfies the condition.
 * @param {number|number[]} [options.statusCode] - HTTP response status code(s); supports multiple (array or comma-separated string such as `"200,404"`).
 *                                                 Matching any of the status codes satisfies the condition.
 * @param {Object} [options.reqHeader] - Request header filter condition.
 * @param {string} options.reqHeader.name - Request header field name (e.g., `"X-Request-Id"`, case-insensitive).
 * @param {string} [options.reqHeader.subValue] - Optional; substring that the request header value must contain (case-insensitive).
 *                                                If omitted, only the presence of the request header field is required (regardless of value).
 * @param {Object} [options.resHeader] - Response header filter condition.
 * @param {string} options.resHeader.name - Response header field name (e.g., `"Content-Type"`, case-insensitive).
 * @param {string} [options.resHeader.subValue] - Optional; substring that the response header value must contain (case-insensitive).
 *                                                If omitted, only the presence of the response header field is required (regardless of value).
 *
 * @returns {Promise<Array<Object>>} Returns an array of matching captured records (formatted by `formatSession`).
 *                                    Each record contains the following main fields (may vary slightly due to `formatSession` processing):
 *                                    - `id` (string): Unique record identifier, formatted as `"timestamp-seq"` (e.g., `"1785144349945-573"`)
 *                                    - `startTime` (number): Request start timestamp (Unix milliseconds)
 *                                    - `url` (string): Full request URL
 *                                    - `req` (Object): Request details
 *                                      - `method` (string): Request method
 *                                      - `ip` (string): Client IP
 *                                      - `port` (string): Client port
 *                                      - `headers` (Object): Request header key-value pairs
 *                                      - `json` (Object): Parsed JSON request body (if present)
 *                                      - `body` (string): Raw request body (may be empty)
 *                                      - `raw` (string): Raw request data
 *                                    - `res` (Object): Response details
 *                                      - `ip` (string): Server IP
 *                                      - `port` (string): Server port
 *                                      - `statusCode` (number): HTTP status code
 *                                      - `headers` (Object): Response header key-value pairs
 *                                      - `json` (Object): Parsed JSON response body (if present)
 *                                      - `body` (string): Raw response body (may be empty)
 *                                      - `raw` (string): Raw response data
 *                                    - `timings` (Object): Time spent in each phase of the request (unit: milliseconds)
 *                                      - `start` (number): Request start timestamp (relative to some baseline)
 *                                      - `ttfb` (number | null): Time to first byte
 *                                      - `dns` (number | null): DNS resolution time
 *                                      - `connect` (number | null): TCP connection time (from DNS completion to connection established)
 *                                      - `request` (number | null): Request sending time (from DNS completion to request end)
 *                                      - `response` (number | null): Response receiving time (from request end to receiving response headers)
 *                                      - `download` (number | null): Download time (from receiving response headers to receiving the full response body)
 *                                      - `total` (number | null): Total time
 *                                    - `rules` (Object): Matched rule object
 *                                    - `rawRules` (string): Raw rule string
 *                                    - `version` (string): Whistle version
 *                                    - `nodeVersion` (string): Node.js version
 *                                    - `dnsTime` (number): DNS completion timestamp
 *                                    - `requestTime` (number): Request sending completion timestamp
 *                                    - `connectTime` (number): Connection established timestamp
 *                                    - `responseTime` (number): Response headers received timestamp
 *                                    - `endTime` (number): Request end timestamp
 *
 * @throws {Error} Failed to load the Whistle API (e.g., the `w2` command is unavailable, or a module loading error; make sure whistle is installed globally)
 * @throws {Error} Whistle version is lower than 2.10.7
 * @throws {Error} Whistle service is not started or `api.network.getSessions()` call fails (e.g., network error or invalid parameters)
 * @throws {Error} The underlying API call may throw other runtime errors (e.g., timeout, malformed data)
 *
 * @example
 * // Incremental fetch using a cursor (up to 100 records)
 * const sessions = await getSessions({ startId: '1784905385300-003', count: 100 });
 *
 * @example
 * // Get the latest JSON-type records (up to 120)
 * const sessions = await getSessions({ latest: true, type: 'JSON' });
 *
 * @example
 * // Combined filters: query GET requests with status 200 or 304, URL containing "/v1", and a specific request header present
 * const sessions = await getSessions({
 *   subUrl: '/v1',
 *   method: 'GET',
 *   statusCode: [200, 304],
 *   reqHeader: { name: 'X-Token', subValue: 'abc' },
 *   count: 50
 * });
 */
const getSessions = async (options) => {
  options = { ...options };
  let count = +options.count || 3600;
  const result = [];
  const api = await loadApi();
  while (count > 0) {
    const sessions = await api.network.getSessions(options);
    const len = sessions.length;
    for (let i = 0; i < len; i++) {
      result.push(formatSession(sessions[i], api.utils));
    }
    if (len < 120 || options.latest) {
      break;
    }
    options.startId = sessions[len - 1]?.id;
    options.startTime = undefined;
    count = count - len;
  }
  return result;
};


const formatFrame = (frame, utils) => {
  let body;
  let json;

  const getBody = () => {
    if (body == null) {
      body = utils.getText(frame);
    }
    return body;
  };
  Object.defineProperties(frame, {
    body: {
      configurable: true,
      get: getBody,
    },
    json: {
      configurable: true,
      get() {
        getBody();
        if (body) {
          try {
            json = JSON.parse(getBody());
          } catch (e) {}
        }
        json = json || {};
        return json;
      },
    }
  });
  return frame;
}

/**
 * @async Get WebSocket/Socket frame data (supports automatic pagination)
 * @function getFrames
 * @description
 * Retrieves WebSocket/Socket frames of the specified connection (associated via `reqId`) by conditions. Supports combined filtering by cursor, time, and source direction.
 *
 * **Filtering logic**:
 * - `from` filters the frame direction: `client` (client→server), `server` (server→client); if omitted, returns frames in all directions;
 * - `latest` has the highest priority; once true, count is capped at 120;
 * - If both `startId` and `startTime` are provided, the **first request** uses the newer of the two as the starting point, and subsequent pages use only `startId` (`startTime` is cleared automatically);
 *
 * **Pagination**:
 * - Each call fetches at most 120 frames from the Whistle service (underlying API limit); the function **automatically loops through pages** until `count` is reached or the end of the latest frames is reached.
 * - The pagination cursor automatically uses the `id` of the last frame on the previous page as the next `startId` and clears `startTime`, ensuring subsequent pages are cursor-based only.
 * - If `latest=true`, only one request is made, returning the latest several frames (at most 120), ignoring `count`.
 * - **Important limitation**: because the Whistle API's `startId` has "**greater than**" semantics (i.e., it can only scroll forward in time), **if neither `startId` nor `startTime` is provided**, the function starts from the latest frames and **can only retrieve the first page (at most 120 frames)**; subsequent requests attempting to fetch newer frames are typically empty. To fetch large amounts of historical frames, first obtain an earlier `startId` by other means as the starting point.
 *
 * @param {Object} options - Configuration object
 * @param {string} options.reqId - Session ID corresponding to the `id` field of a captured record, used to associate the frames with their connection
 * @param {number} [options.count=3600] - The maximum number of frames to fetch. The actual count ≤ this value, and is subject to the 120-per-page limit and the actual frame count. Ignored when `latest=true`.
 * @param {boolean} [options.latest=false] - Whether to fetch only the latest frames.
 *                                           - `true`: make a single request, returning the latest several frames (at most 120);
 *                                           - `false`: combined with `startId` or `startTime` for incremental fetching, automatically paginating until `count` is reached or the end of data is reached.
 * @param {string|number} [options.startId] - Cursor ID (the unique sequence number of a frame); fetches incremental data with frame IDs **greater than** this value (i.e., newer frames).
 *                                            If `startTime` is also provided, the first request uses whichever is closer to the latest data as the starting point; subsequent pages use only `startId`.
 * @param {number} [options.startTime] - Start timestamp (Unix milliseconds); fetches incremental data with frame generation time **greater than** this value.
 *                                       Only effective on the first request (if `startId` is also provided, the newer one is used); cleared on subsequent pages.
 * @param {string} [options.from] - Frame source direction filter (case-insensitive):
 *                                  - `'client'`: only fetch client→server frames
 *                                  - `'server'`: only fetch server→client frames
 *                                  - omitted or any other value: fetch all frames of the connection
 *
 * @returns {Promise<Array<Object>>} Returns an array of matching frame data (formatted by `formatFrame`).
 *                                    Each frame contains the following main fields:
 *                                    - `reqId` (string): The session ID the frame belongs to, corresponding to the captured record's `id`
 *                                    - `frameId` (string): Unique frame identifier (usable as a cursor)
 *                                    - `mask` (boolean): Whether this is a masked frame (WebSocket masking)
 *                                    - `compressed` (boolean): Whether the frame data is compressed
 *                                    - `length` (number): The original byte length of the frame data
 *                                    - `opcode` (number): Frame opcode; `1` for text frames, `2` for binary frames
 *                                    - `base64` (string): Base64-encoded frame data (for binary or large text)
 *                                    - `body` (string): Decoded frame content (text or readable string)
 *                                    - `json` (Object): If the frame data is JSON, parsed into an object; otherwise an empty object `{}`
 *
 * @throws {Error} Errors that may be thrown by `loadApi` (e.g., Whistle not installed, version too low, service not started)
 * @throws {Error} The underlying `api.network.getFrames()` call fails (e.g., `reqId` does not exist, invalid parameters, network error)
 *
 * @example
 * // Incremental fetch using a cursor, retrieving the first 10 frames sent by the client
 * const frames = await getFrames({
 *   reqId: '1784885309943-086',
 *   startId: '1784903620142-000',
 *   startTime: 1784903620156,
 *   count: 10,
 *   from: 'client'
 * });
 *
 * @example
 * // Get the latest frames (up to 120)
 * const frames = await getFrames({
 *   reqId: '1784885309943-086',
 *   latest: true
 * });
 *
 * @example
 * // Fetch all subsequent frames from a given cursor (until the latest)
 * const frames = await getFrames({
 *   reqId: '1784885309943-086',
 *   startId: '1784903620142-000',
 *   count: 3600
 * });
 */
const getFrames = async (options) => {
  options = { ...options };
  let count = +options.count || 3600;
  const result = [];
  const api = await loadApi();
  while (count > 0) {
    const frames = await api.network.getFrames(options);
    const len = frames.length;
    for (let i = 0; i < len; i++) {
      result.push(formatFrame(frames[i], api.utils));
    }
    if (len < 120 || options.latest) {
      break;
    }
    options.startId = frames[len - 1]?.frameId;
    options.startTime = undefined;
    count = count - len;
  }
  return result;
};

/**
 * @param {string} reqId - Session ID corresponding to the `id` field of a captured record, used to associate the frames with their connection
 */
const abortRequest = async (reqId) => {
  const api = await loadApi();
  await api.network.abort(reqId);
};
```
