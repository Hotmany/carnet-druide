// Lit un personnage WoW Forever chez Blizzard (accès développeur gardé sur Netlify).
// Variables à définir sur Netlify : BLIZZARD_CLIENT_ID et BLIZZARD_CLIENT_SECRET.
let tok = null, tokExp = 0;

async function token() {
  if (tok && Date.now() < tokExp) return tok;
  const id = (process.env.BLIZZARD_CLIENT_ID || "").trim(), sec = (process.env.BLIZZARD_CLIENT_SECRET || "").trim();
  if (!id || !sec) throw Object.assign(new Error("config"), { code: "config" });
  const r = await fetch("https://oauth.battle.net/token", {
    method: "POST",
    headers: {
      Authorization: "Basic " + Buffer.from(id + ":" + sec).toString("base64"),
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: "grant_type=client_credentials"
  });
  if (!r.ok) throw Object.assign(new Error("auth " + r.status), { code: "auth", detail: { statut: r.status, longueurId: id.length, longueurSecret: sec.length } });
  const j = await r.json();
  tok = j.access_token;
  tokExp = Date.now() + Math.max(60, (j.expires_in || 3600) - 300) * 1000;
  return tok;
}

const json = (data, status = 200, extra = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", ...extra } });

// garde les statistiques sous forme de nombres simples
function flatStats(st) {
  const out = {};
  for (const [k, v] of Object.entries(st || {})) {
    if (typeof v === "number") out[k] = v;
    else if (v && typeof v === "object") {
      if (typeof v.effective === "number") out[k] = v.effective;
      else if (typeof v.value === "number") out[k] = v.value;
      else if (typeof v.rating_bonus === "number") out[k] = v.rating_bonus;
    }
  }
  return out;
}

export default async (req) => {
  const u = new URL(req.url);
  const nom = (u.searchParams.get("nom") || "").trim().toLowerCase().replace(/\s+/g, "-");
  const rg = (u.searchParams.get("region") || "eu").toLowerCase();
  const region = ["eu", "us", "kr", "tw"].includes(rg) ? rg : "eu";
  if (!/^[^\/?#\\]{1,40}-[^\/?#\\]{1,40}$/.test(nom)) return json({ erreur: "nom" }, 400);

  let t;
  try { t = await token(); }
  catch (e) { return json({ erreur: e.code || "auth", detail: e.detail || null, v: 3 }, 500); }

  const base = `https://${region}.api.blizzard.com/profile/wow/character/${encodeURIComponent(nom)}`;
  const q = `?namespace=profile-forever-${region}&locale=fr_FR`;
  const get = async (p) => {
    const r = await fetch(base + p + q, { headers: { Authorization: "Bearer " + t } });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error("api " + r.status);
    return r.json();
  };

  try {
    const [prof, eq, st, media] = await Promise.all([
      get(""),
      get("/equipment").catch(() => null),
      get("/statistics").catch(() => null),
      get("/character-media").catch(() => null)
    ]);
    if (!prof) return json({ erreur: "introuvable" }, 404);
    return json({
      nom: prof.name,
      niveau: prof.level,
      race: prof.race && prof.race.name,
      classe: prof.character_class && prof.character_class.name,
      derniereConnexion: prof.last_login_timestamp || null,
      equipement: ((eq && eq.equipped_items) || []).map((i) => ({
        emplacement: i.slot && i.slot.type,
        emplacementNom: i.slot && i.slot.name,
        id: i.item && i.item.id,
        nom: i.name,
        qualite: i.quality && i.quality.type,
        stats: (i.stats || []).map((s) => (s.display && s.display.display_string) || "").filter(Boolean)
      })),
      stats: st ? flatStats(st) : null,
      images: media ? Object.fromEntries((media.assets || []).map((a) => [a.key, a.value])) : null
    }, 200, { "Cache-Control": "public, max-age=300" });
  } catch (e) {
    return json({ erreur: "api" }, 502);
  }
};

export const config = { path: "/api/perso" };
