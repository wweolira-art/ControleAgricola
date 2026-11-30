import type { Express, Request, Response } from "express";
import { randomBytes } from "node:crypto";
import * as http from "node:http";
import * as tls from "node:tls";
import { readBearerToken, verifySessionToken } from "./auth.js";
import { canAccessPermission } from "./permissions.js";
import { certificadoRhValido } from "./rh-certificado.js";

const prefix = "/plataforma-rh";
const host = "192.168.1.194";
const sessions = new Map<string, { token: string; expires: number }>();
const sessionCookie = "rh_ponte_sessao";
const ttl = 60 * 60 * 1000;
const pinnedAgent = new http.Agent({ keepAlive: false });
pinnedAgent.createConnection = ((_options: unknown, callback: (error: Error | null, socket?: tls.TLSSocket) => void) => {
  verifiedSocket(callback);
  return undefined;
}) as typeof pinnedAgent.createConnection;

function cookie(req: Request, name: string) {
  const pair = (req.headers.cookie ?? "").split(";").map(x => x.trim()).find(x => x.startsWith(`${name}=`));
  return pair?.slice(name.length + 1) ?? "";
}
function autorizado(token: string | null) {
  const user = verifySessionToken(token);
  return Boolean(user && canAccessPermission(user.permissions ?? [], "page:recursosHumanos"));
}
function verifiedSocket(callback: (error: Error | null, socket?: tls.TLSSocket) => void) {
  let finished = false;
  const finish = (error: Error | null, socket?: tls.TLSSocket) => { if (!finished) { finished = true; callback(error, socket); } };
  // O certificado é conferido pelo hash exato antes de qualquer requisição ou senha ser enviada.
  const socket = tls.connect({ host, port: 443, rejectUnauthorized: false });
  socket.setTimeout(10000, () => socket.destroy(new Error("Tempo esgotado ao conectar à plataforma de RH.")));
  socket.once("error", error => finish(error));
  socket.once("secureConnect", () => {
    const cert = socket.getPeerCertificate();
    if (!certificadoRhValido(cert)) {
      socket.destroy(); finish(new Error("O certificado da plataforma de RH não corresponde ao certificado autorizado ou está fora da validade.")); return;
    }
    finish(null, socket);
  });
}

export function registerRhPonte(app: Express) {
  // Chamada pela aplicação autenticada; o token original nunca é enviado ao equipamento.
  app.post("/api/rh-ponte/sessao", (req, res) => {
    const token = readBearerToken(req.headers.authorization);
    if (!autorizado(token)) return res.status(403).json({error:"Sem acesso a Recursos Humanos."});
    for (const [key, session] of sessions) if (session.expires <= Date.now()) sessions.delete(key);
    const key = randomBytes(32).toString("base64url");
    sessions.set(key, {token: token!, expires: Date.now() + ttl});
    res.cookie(sessionCookie, key, {httpOnly:true, secure:req.secure, sameSite:"strict", path:prefix, maxAge:ttl});
    return res.json({url:`${prefix}/#page=login`});
  });
  app.use(prefix, (req: Request, res: Response) => {
    const session = sessions.get(cookie(req, sessionCookie));
    if (!session || session.expires <= Date.now() || !autorizado(session.token)) return res.status(401).send("Sessão da plataforma de RH expirada. Volte a Recursos Humanos e abra a plataforma novamente.");
    const origin = req.get("origin");
    if (origin && origin !== `${req.protocol}://${req.get("host")}`) return res.status(403).send("Origem não autorizada.");
    const caminho = req.originalUrl.slice(prefix.length) || "/";
    if (!caminho.startsWith("/") || caminho.startsWith("//") || /[\r\n]/.test(caminho)) return res.status(400).send("Endereço inválido.");
    const headers: http.OutgoingHttpHeaders = { ...req.headers, host, "accept-encoding":"identity" };
    delete headers.authorization; delete headers["x-forwarded-for"]; delete headers["x-forwarded-host"]; delete headers["x-forwarded-proto"];
    // Encaminha somente os cookies de login identificados na plataforma, nunca os do site agrícola.
    headers.cookie = (req.headers.cookie ?? "").split(";").map(x => x.trim()).filter(x => /^(session|login|password)=/i.test(x)).join("; ");
    if (headers.origin) headers.origin = `https://${host}`;
    if (headers.referer) headers.referer = `https://${host}/`;
    const upstream = http.request({host, port:443, method:req.method, path:caminho, headers, agent:pinnedAgent}, response => {
      res.status(response.statusCode ?? 502);
      for (const [name, value] of Object.entries(response.headers)) {
        if (value == null || ["content-length","content-security-policy","x-frame-options","transfer-encoding","connection","set-cookie","location"].includes(name)) continue;
        res.setHeader(name, value);
      }
      const localPath = (url: string) => url.replace(new RegExp(`^https?://${host.replace(/\./g,"\\.")}(?::443)?`, "i"), "").replace(/^\/(?!\/)/, `${prefix}/`);
      if (response.headers.location) res.setHeader("Location", localPath(response.headers.location));
      if (response.headers["set-cookie"]) res.setHeader("Set-Cookie", response.headers["set-cookie"].map(item => {
        const parts = item.split(";").filter(part => !/^\s*(domain|path)=/i.test(part));
        return `${parts.join(";")}; Path=${prefix}/`;
      }));
      if ((response.headers["content-type"] ?? "").toLowerCase().includes("text/html")) {
        const chunks: Buffer[] = []; let size = 0;
        response.on("data", (chunk: Buffer) => { size += chunk.length; if (size > 8 * 1024 * 1024) response.destroy(new Error("Página excedeu o limite.")); else chunks.push(chunk); });
        response.on("end", () => {
          let html = Buffer.concat(chunks).toString("utf8");
          html = html.replace(/<head([^>]*)>/i, `<head$1><base href="${prefix}/">`);
          html = html.replace(/\b(href|src|action)=(['"])\/(?!\/)/gi, `$1=$2${prefix}/`);
          res.send(html);
        });
        response.on("error", () => { if (!res.headersSent) res.status(502).send("Não foi possível carregar a página de RH."); else res.destroy(); });
      } else response.pipe(res);
    });
    upstream.on("error", () => { if (!res.headersSent) res.status(502).send("Não foi possível conectar à plataforma de RH ou conferir seu certificado."); else res.destroy(); });
    req.pipe(upstream);
  });
}
