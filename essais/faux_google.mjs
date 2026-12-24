// Exécute le VRAI scripts/liste-partagee.gs avec des services Google imités (aucun réseau).
//   node essais/faux_google.mjs [fichier.gs]   → affiche le port
// Comme Google Sheets, transforme « 2027-03-02 » en objet Date, et refuse plus de 9 Ko par propriété.
// GET /_mode?m=ok|coupe|perdue|panne (perdue = action traitée mais réponse jamais reçue ; panne = page d'erreur de Google) ; GET /_etat = ce qui est rangé.
import http from "http"; import fs from "fs"; import vm from "vm";
const gs = fs.readFileSync(process.argv[2] || new URL("../scripts/liste-partagee.gs", import.meta.url), "utf8");
const props = {}, onglets = {};
let mode = "ok";
const ctx = { console };
vm.createContext(ctx);
vm.runInContext("var _date = (x) => new Date(x);", ctx); // les dates doivent être celles du script (instanceof Date)
const tape = (x) => (typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x) ? ctx._date(x + "T00:00:00+01:00") : x);
const feuille = (l) => ({ appendRow: (r) => l.push(r.map(tape)), setFrozenRows() {}, deleteRow: (n) => l.splice(n - 1, 1),
  getDataRange: () => ({ getValues: () => l.map((x) => x.slice()) }), getRange: (n) => ({ setValues: (v) => { l[n - 1] = v[0].map(tape); } }) });
Object.assign(ctx, {
  PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null,
    setProperty: (k, v) => { if (Buffer.byteLength(v) > 9 * 1024) throw new Error("Argument too large: value"); props[k] = v; } }) },
  SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSpreadsheetTimeZone: () => "Europe/Paris",
    getSheetByName: (n) => (onglets[n] ? feuille(onglets[n]) : null), insertSheet: (n) => feuille(onglets[n] = []) }) },
  Utilities: { formatDate: (d, tz) => new Date(d.getTime()).toLocaleDateString("sv-SE", { timeZone: tz }) },
  ContentService: { MimeType: { JSON: "json" }, createTextOutput: (t) => ({ t, setMimeType() { return this; } }) },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
});
vm.runInContext(gs, ctx);
const srv = http.createServer((q, r) => {
  const rep = (t) => { r.writeHead(200, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" }); r.end(t); };
  const u = new URL(q.url, "http://x");
  if (u.pathname === "/_mode") { mode = u.searchParams.get("m"); return rep("{}"); }
  if (u.pathname === "/_etat") return rep(JSON.stringify({ etat: JSON.parse(props.etat || "{}"), onglets }));
  let b = "";
  q.on("data", (x) => { b += x; });
  q.on("end", () => {
    if (mode === "coupe") return q.socket.destroy();
    let t;
    if (mode === "panne") { r.writeHead(500, { "Content-Type": "text/html" }); return r.end("<html>Erreur</html>"); } // sans en-tête CORS
    try { t = (q.method === "POST" ? ctx.doPost({ postData: { contents: b } }) : ctx.doGet()).t; } catch (e) { t = `<html>Erreur : ${e.message}</html>`; }
    if (mode === "perdue") return q.socket.destroy();
    rep(t);
  });
});
srv.listen(0, "127.0.0.1", () => console.log(srv.address().port));
