const ALLOWED_PROXY_HOSTS = new Set(["bash.ws", "1.1.1.1"]);

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/proxy") {
      return handleProxy(request, url);
    }
    return env.ASSETS.fetch(request);
  }
};

async function handleProxy(request, url) {
  if (request.method !== "GET") {
    return new Response("Method Not Allowed", { status: 405 });
  }
  const target = url.searchParams.get("url");
  let targetUrl;
  try {
    targetUrl = new URL(target);
  } catch {
    return new Response("Invalid url", { status: 400 });
  }
  if (targetUrl.protocol !== "https:" || !ALLOWED_PROXY_HOSTS.has(targetUrl.hostname)) {
    return new Response("Forbidden", { status: 403 });
  }
  const upstream = await fetch(targetUrl, {
    headers: { "User-Agent": "IP1234/1.0 (+https://ip1234.cc/)" },
    redirect: "follow"
  });
  return new Response(upstream.body, {
    status: upstream.status,
    headers: {
      "Content-Type": upstream.headers.get("Content-Type") || "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": "*"
    }
  });
}
