const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store"
};

let cachedToken = null;
let tokenExpiresAt = 0;

function json(data, status=200) {
  return new Response(JSON.stringify(data), { status, headers: corsHeaders });
}

async function getIgdbToken(env) {
  if (cachedToken && Date.now() < tokenExpiresAt - 60000) return cachedToken;
  if (!env.TWITCH_CLIENT_ID || !env.TWITCH_CLIENT_SECRET) {
    throw new Error("Cloudflare WorkerにTwitch認証情報が設定されていません");
  }
  const tokenUrl = new URL("https://id.twitch.tv/oauth2/token");
  tokenUrl.searchParams.set("client_id", env.TWITCH_CLIENT_ID);
  tokenUrl.searchParams.set("client_secret", env.TWITCH_CLIENT_SECRET);
  tokenUrl.searchParams.set("grant_type", "client_credentials");
  const response = await fetch(tokenUrl, { method: "POST" });
  const payload = await response.json();
  if (!response.ok || !payload.access_token) {
    throw new Error("Twitch認証に失敗しました");
  }
  cachedToken = payload.access_token;
  tokenExpiresAt = Date.now() + Number(payload.expires_in || 3600) * 1000;
  return cachedToken;
}

function cleanCover(url) {
  if (!url) return "";
  const secure = url.startsWith("//") ? `https:${url}` : url;
  return secure.replace(/t_[a-z0-9_]+(?=\.)/, "t_cover_big");
}

function normalizeGame(game) {
  const companies = game.involved_companies || [];
  const publisher = companies.find(x => x.publisher && x.company)?.company?.name || "";
  const developer = companies.find(x => x.developer && x.company)?.company?.name || "";
  const platformNames = (game.platforms || []).map(x => x.name).filter(Boolean);
  return {
    id: game.id,
    name: game.name || "",
    releaseDate: game.first_release_date ? new Date(game.first_release_date * 1000).toISOString().slice(0,10) : "",
    summary: game.summary || "",
    coverUrl: cleanCover(game.cover?.url),
    platforms: platformNames,
    publisher,
    developer,
    genres: (game.genres || []).map(x => x.name).filter(Boolean),
    franchise: game.franchise?.name || "",
    source: "IGDB",
    sourceUrl: `https://www.igdb.com/games/${game.slug || game.id}`
  };
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
    const url = new URL(request.url);
    if (request.method !== "GET" || url.pathname !== "/api/search") {
      return json({ error: "Not found" }, 404);
    }
    const query = (url.searchParams.get("q") || "").trim().slice(0, 100);
    if (query.length < 2) return json({ error: "検索語は2文字以上入力してください" }, 400);
    try {
      const token = await getIgdbToken(env);
      const body = [
        `search "${query.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}";`,
        "fields id,name,slug,first_release_date,summary,cover.url,platforms.name,genres.name,involved_companies.company.name,involved_companies.developer,involved_companies.publisher,franchise.name;",
        "limit 20;",
      ].join("\n");
      const response = await fetch("https://api.igdb.com/v4/games", {
        method: "POST",
        headers: {
          "Client-ID": env.TWITCH_CLIENT_ID,
          "Authorization": `Bearer ${token}`,
          "Content-Type": "text/plain"
        },
        body
      });
      if (!response.ok) {
        const detail = await response.text();
        console.error("IGDB error", response.status, detail.slice(0, 300));
        return json({ error: `IGDB検索に失敗しました (${response.status})` }, 502);
      }
      const games = await response.json();
      return json({ source: "IGDB", results: games.map(normalizeGame) });
    } catch (error) {
      console.error(error);
      return json({ error: error.message || "検索処理に失敗しました" }, 500);
    }
  }
};
