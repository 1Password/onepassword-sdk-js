import { InnerClient, SharedCore } from "./core.js";
import { ClientConfiguration, clientAuthConfig } from "./configuration.js";
import { Client } from "./client.js";
import { SharedLibCore } from "./shared_lib_core.js";

const finalizationRegistry = new FinalizationRegistry(
  (heldClient: InnerClient) => {
    heldClient.core.releaseClient(heldClient.id);
  },
);

/**
 * Creates a 1Password SDK client with a given core implementation.
 * @returns The authenticated 1Password SDK client.
 */
export const createClientWithCore = async (
  config: ClientConfiguration,
  core: SharedCore,
): Promise<Client> => {
  if (!config.auth && !config.oidcFetcher) {
    throw new Error(
      "createClient requires either `auth` (service account token) or `oidcFetcher` (workload identity).",
    );
  }
  if (config.auth && config.oidcFetcher) {
    throw new Error(
      "createClient accepts either `auth` or `oidcFetcher` (workload identity), not both.",
    );
  }
  if (config.oidcFetcher && !config.workloadDetails) {
    throw new Error(
      "`oidcFetcher` (workload identity) requires `workloadDetails` to be set.",
    );
  }

  const authConfig = clientAuthConfig(config);
  if (authConfig.accountName) {
    core.setInner(new SharedLibCore(authConfig.accountName));
  }
  const clientId =
    config.oidcFetcher && config.workloadDetails
      ? await core.initClientOidc(
          {
            integrationName: config.integrationName,
            integrationVersion: config.integrationVersion,
            workloadDetails: config.workloadDetails,
          },
          config.oidcFetcher,
        )
      : await core.initClient(authConfig);
  const inner = new InnerClient(parseInt(clientId, 10), core, authConfig);
  const client = new Client(inner);
  // Cleans up associated memory from core when client instance goes out of scope.
  finalizationRegistry.register(client, inner);
  return client;
};
