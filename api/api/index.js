const { createApp } = require("../src/index");

let appPromise;

module.exports = async function handler(req, res) {
  if (!appPromise) {
    // If start-up fails, forget it so the next request tries again
    // instead of this copy failing every request until it is recycled.
    appPromise = createApp().catch((e) => {
      appPromise = undefined;
      throw e;
    });
  }
  const app = await appPromise;
  return app(req, res);
};
