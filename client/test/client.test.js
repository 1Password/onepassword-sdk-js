const { createClientWithCore } = require("../dist/client_builder.js");
const { clientAuthConfig, getOsName, VERSION, LANGUAGE, DesktopAuth } = require("../dist/configuration.js");
const fs = require("fs");
const os = require("os");
const { SharedCore } = require("../dist/core.js");
const { TestCore } = require("./test_core");

// Creates a client on a TestCore and returns each call the SDK made to set it up, with the
// configuration exactly as serialized for the core.
const callsToCore = async (config) => {
  const calls = [];
  const core = new TestCore();
  core.initClient = async (serializedConfig) => {
    calls.push(["initClient", serializedConfig]);
    return "0";
  };
  core.initClientOidc = async (serializedConfig) => {
    calls.push(["initClientOidc", serializedConfig]);
    return "0";
  };
  const sharedCore = new SharedCore();
  sharedCore.setInner(core);
  await createClientWithCore(config, sharedCore);
  return calls;
};

// The fields every service account and desktop app configuration ends with, serialized.
const clientFields = `"programmingLanguage":"JS","sdkVersion":"${VERSION}","integrationName":"test integration","integrationVersion":"v1","requestLibraryName":"Fetch API","requestLibraryVersion":"Fetch API","os":"${getOsName()}","osVersion":"0.0.0","architecture":"${os.arch()}"`;

test("the right configuration is created", () => {
  const config = clientAuthConfig({
    auth: "ops_...",
    integrationName: "Test app",
    integrationVersion: "v1",
  });

  expect(config.serviceAccountToken).toBe("ops_...");
  expect(config.integrationName).toBe("Test app");
  expect(config.integrationVersion).toBe("v1");
  expect(config.requestLibraryName).toBe("Fetch API");
  expect(config.requestLibraryVersion).toBe("Fetch API");
  expect(config.programmingLanguage).toBe(LANGUAGE);
  expect(config.sdkVersion).toBe(VERSION);
  expect(config.os).toBe(getOsName());
  expect(config.osVersion).toBe("0.0.0");
  expect(config.architecture).toContain("64");
});

test("createClient throws when neither auth nor oidcFetcher is provided", async () => {
  const core = new TestCore();
  const sharedCore = new SharedCore();
  sharedCore.setInner(core);

  await expect(
    createClientWithCore(
      {
        integrationName: "test integration",
        integrationVersion: "test integration",
      },
      sharedCore,
    ),
  ).rejects.toThrow(/either `auth`.*or `oidcFetcher`/);
});

test("createClient throws when oidcFetcher is set without workloadDetails", async () => {
  const core = new TestCore();
  const sharedCore = new SharedCore();
  sharedCore.setInner(core);

  await expect(
    createClientWithCore(
      {
        oidcFetcher: async () => "token",
        integrationName: "test integration",
        integrationVersion: "test integration",
      },
      sharedCore,
    ),
  ).rejects.toThrow(/`workloadDetails`/);
});

test("createClient throws when both auth and oidcFetcher are provided", async () => {
  await expect(
    callsToCore({
      auth: "ops_token",
      oidcFetcher: async () => "token",
      workloadDetails: { customerManagedSecret: "ops_secret", workloadUuid: "workload-uuid" },
      integrationName: "test integration",
      integrationVersion: "v1",
    }),
  ).rejects.toThrow(/not both/);
});

test("a service account client sends the core its configuration", async () => {
  expect(
    await callsToCore({
      auth: "ops_token",
      integrationName: "test integration",
      integrationVersion: "v1",
    }),
  ).toEqual([["initClient", `{"serviceAccountToken":"ops_token",${clientFields}}`]]);
});

test("a desktop app client sends the desktop app its configuration", async () => {
  const requests = [];
  // Stand in for the desktop app's shared library.
  const existsSync = jest.spyOn(fs, "existsSync").mockReturnValue(true);
  const dlopen = jest.spyOn(process, "dlopen").mockImplementation((module) => {
    module.exports = {
      sendMessage: async (message) => {
        requests.push(JSON.parse(message.toString()));
        return Buffer.from(JSON.stringify({ success: true, payload: [...Buffer.from("0")] }));
      },
    };
  });

  try {
    await createClientWithCore(
      {
        auth: new DesktopAuth("my-account"),
        integrationName: "test integration",
        integrationVersion: "v1",
      },
      new SharedCore(),
    );
  } finally {
    existsSync.mockRestore();
    dlopen.mockRestore();
  }

  expect(
    requests.map(({ kind, payload }) => [kind, Buffer.from(payload, "base64").toString()]),
  ).toEqual([
    ["init_client", `{"serviceAccountToken":"","accountName":"my-account",${clientFields}}`],
  ]);
});

test("a workload identity client sends the core only the workload configuration", async () => {
  // The core reads a configuration that also has the service account fields as a service
  // account configuration, and rejects it for having no token.
  expect(
    await callsToCore({
      oidcFetcher: async () => "token",
      workloadDetails: { customerManagedSecret: "ops_secret", workloadUuid: "workload-uuid" },
      integrationName: "test integration",
      integrationVersion: "v1",
    }),
  ).toEqual([
    [
      "initClientOidc",
      '{"integrationName":"test integration","integrationVersion":"v1","workloadDetails":{"customerManagedSecret":"ops_secret","workloadUuid":"workload-uuid"}}',
    ],
  ]);
});

test("authenticated client resolves secrets correctly", () => {
  const core = new TestCore();
  const sharedCore = new SharedCore();
  sharedCore.setInner(core);
  createClientWithCore(
    {
      auth: "test token",
      integrationName: "test integration",
      integrationVersion: "test integration",
    },
    sharedCore,
  ).then((client) => {
    expect(client.secrets).toBeDefined();
    expect(core.id).toBe(1);
    client.secrets.resolve("secret_ref").then((secret) => {
      expect(secret).toBe(
        "method SecretsResolve called on client 0 with parameters {\"secret_reference\":\"secret_ref\"}",
      );
    });
  });
});

test("createClient with desktop auth rejects without logging when the desktop app isn't found", async () => {
  // Force "not installed", so the test doesn't depend on whether 1Password is on this machine.
  const existsSync = jest.spyOn(fs, "existsSync").mockReturnValue(false);
  const consoleError = jest.spyOn(console, "error").mockImplementation(() => {});

  try {
    const sharedCore = new SharedCore();
    sharedCore.setInner(new TestCore());

    await expect(
      createClientWithCore(
        {
          auth: new DesktopAuth("my-account"),
          integrationName: "test integration",
          integrationVersion: "test integration",
        },
        sharedCore,
      ),
    ).rejects.toThrow("1Password desktop application not found");

    // The caller handles the error; the SDK doesn't print its own copy (#196).
    expect(consoleError).not.toHaveBeenCalled();
  } finally {
    existsSync.mockRestore();
    consoleError.mockRestore();
  }
});
