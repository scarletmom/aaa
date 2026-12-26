import { toCookieHeader } from "../lib/cookies.js";
import { randomIPv4 } from "../lib/ip.js";
import { saveTeraboxVideo } from "../lib/teraboxVideos.js";

const NEXT_URL = "https://iteraplay.com/api/stream";

export default {
  url: "https://iteraplay.com",
  // method: "POST",
  // headers: { "Content-Type": "application/json" },
  // body: JSON.stringify({}),

  extract: ({ cookies }) => cookies,

  params: ["url"],
  next: ({ data, params }) => ({
    url: NEXT_URL,
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "https://iteraplay.com",
      Referer: "https://iteraplay.com/",
      Cookie: toCookieHeader(data),
      "X-Forwarded-For": randomIPv4(),
    },
    body: JSON.stringify({ url: params.get("url") }),
  }),

  // After a successful reply: keep the share in the database for the Terabox Videos page.
  afterReply: ({ data, params, env }) => saveTeraboxVideo(env, params.get("url"), data),
};
