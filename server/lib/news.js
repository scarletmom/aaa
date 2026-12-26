const { config } = require("./config");

/** The blogsite's page for a video, where its player and Up next links lead. */
function watchUrl(tag) {
  const url = new URL("videos/", config.newsSite);
  url.searchParams.set("v", tag);
  return url.href;
}

module.exports = { watchUrl };
