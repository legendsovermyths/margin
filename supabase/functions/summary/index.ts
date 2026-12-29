// How a game went, told by a model.
//
// The apps send the game's story as facts (no names, no moves). This function
// checks who is asking, counts it against their daily limit and asks the
// model. The apps check the answer against the review's facts before showing
// it, and fall back on their own wording.
//
// Secrets: OPENAI_API_KEY (the Azure key). Optional: OPENAI_URL,
// SUMMARY_MODEL, SUMMARY_DAILY_LIMIT (default 60 requests per person).
// Deploy: supabase functions deploy summary

import { createClient } from "npm:@supabase/supabase-js@2";
import { isStory, readStory, writeStory } from "./story.ts";
import { HttpError, readInput, writeSummary } from "./write.ts";

const DAILY_LIMIT = Number(Deno.env.get("SUMMARY_DAILY_LIMIT") ?? "60");
const PROJECT_URL = Deno.env.get("SUPABASE_URL")!;
const MAX_CHARS = 100_000;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

async function callerId(req: Request): Promise<string> {
  const token = /^Bearer (.+)$/.exec(req.headers.get("Authorization") ?? "")?.[1];
  if (!token) throw new HttpError(401, "Not signed in");
  const client = createClient(PROJECT_URL, Deno.env.get("SUPABASE_ANON_KEY")!, { auth: { persistSession: false } });
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) throw new HttpError(401, "Not signed in");
  return data.user.id;
}

async function consumeQuota(user: string): Promise<void> {
  const admin = createClient(PROJECT_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data, error } = await admin.rpc("summary_consume_quota", { p_user: user, p_limit: DAILY_LIMIT });
  if (error) throw new HttpError(500, "Could not check the daily limit");
  if (data !== true) throw new HttpError(429, "Daily limit reached");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });
  try {
    const user = await callerId(req);
    const body = await req.text();
    if (body.length > MAX_CHARS) throw new HttpError(413, "Too large");
    let raw: unknown;
    try {
      raw = JSON.parse(body);
    } catch {
      throw new HttpError(400, "Bad JSON");
    }
    // Older apps send the moves and get two or three lines back.
    const write = isStory(raw) ? ((s) => () => writeStory(s))(readStory(raw)) : ((i) => () => writeSummary(i))(readInput(raw));
    await consumeQuota(user);
    return json(200, await write());
  } catch (e) {
    if (e instanceof HttpError) return json(e.status, { error: e.message });
    console.error(e);
    return json(500, { error: "Something went wrong" });
  }
});
