const { SharedLibCore } = require("../dist/shared_lib_core.js");

// Builds a SharedLibCore without loading the desktop app, whose library returns the given error.
const coreReturningError = (errorPayload) => {
  const core = Object.create(SharedLibCore.prototype);
  core.lib = {
    sendMessage: async () =>
      Buffer.from(
        JSON.stringify({
          success: false,
          payload: [...Buffer.from(errorPayload, "utf8")],
        }),
      ),
  };
  return core;
};

test("error payloads with non-ASCII text are decoded as UTF-8", async () => {
  const core = coreReturningError("This item doesn’t exist");

  await expect(core.initClient("{}")).rejects.toThrow("This item doesn’t exist");
});
