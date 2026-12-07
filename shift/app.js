// Cielo Équipe — application web (gestion + espace employé + borne de pointage)
import { createClient } from "./vendor/supabase.js";

const CFG = window.CIELO_CONFIG || {};
const $app = document.getElementById("app");
const $modale = document.getElementById("modale-racine");
const $toasts = document.getElementById("toasts");

const configOk = Boolean(CFG.supabaseUrl && CFG.supabaseAnonKey);
const sb = configOk
  ? createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, {
      auth: { flowType: "pkce", persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    })
  : null;

const etat = {
  choisirMdp: null,
  session: null,
  acces: null,
  etabId: null,
  etab: null,
  nettoyages: [],
};

// ===========================================================================
// Outils
// ===========================================================================

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const fmtArgent = new Intl.NumberFormat("fr-CA", { style: "currency", currency: "CAD" });
const argent = (n) => (n === null || n === undefined || n === "" ? "—" : fmtArgent.format(Number(n)));
const nombre = (n, d = 2) =>
  n === null || n === undefined ? "—" : Number(n).toLocaleString("fr-CA", { minimumFractionDigits: d, maximumFractionDigits: d });
const heures = (n) => (n === null || n === undefined ? "—" : `${nombre(n)} h`);
const pctTexte = (p) => (p === null || p === undefined ? "—" : `${nombre(p, 1)} %`);
const classePct = (p) => (p === null || p === undefined ? "" : p <= 30 ? "bon" : p <= 35 ? "moyen" : "haut");
const initiales = (p, n) => `${(p || "?")[0] || ""}${(n || "")[0] || ""}`.toUpperCase();
const nomComplet = (e) => `${e.prenom ?? ""} ${e.nom ?? ""}`.trim();

function fuseau() {
  return etat.etab?.fuseau || "America/Toronto";
}

// Dates au format « AAAA-MM-JJ » (jour civil, sans fuseau)
function partiesDans(ms, tz) {
  const p = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
  }).formatToParts(new Date(ms));
  const g = (t) => Number(p.find((x) => x.type === t)?.value);
  return { a: g("year"), m: g("month"), j: g("day"), h: g("hour") % 24, mi: g("minute"), s: g("second") };
}
function aujourdhui(tz = fuseau()) {
  const p = partiesDans(Date.now(), tz);
  return `${p.a}-${String(p.m).padStart(2, "0")}-${String(p.j).padStart(2, "0")}`;
}
function ajouterJours(iso, n) {
  const [a, m, j] = iso.split("-").map(Number);
  const d = new Date(Date.UTC(a, m - 1, j + n));
  return d.toISOString().slice(0, 10);
}
function joursEntre(a, b) {
  const [y1, m1, d1] = a.split("-").map(Number);
  const [y2, m2, d2] = b.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}
function lundi(iso) {
  const [a, m, j] = iso.split("-").map(Number);
  const dow = new Date(Date.UTC(a, m - 1, j)).getUTCDay(); // 0 = dimanche
  return ajouterJours(iso, dow === 0 ? -6 : 1 - dow);
}
function dateTexte(iso, opts = { weekday: "short", day: "numeric", month: "short" }) {
  const [a, m, j] = iso.split("-").map(Number);
  return new Intl.DateTimeFormat("fr-CA", { ...opts, timeZone: "UTC" }).format(new Date(Date.UTC(a, m - 1, j)));
}
function plageTexte(du, au) {
  const d1 = dateTexte(du, { day: "numeric", month: "short" });
  const d2 = dateTexte(au, { day: "numeric", month: "short", year: "numeric" });
  return `${d1} au ${d2}`;
}
// Décalage du fuseau (ms) à un instant donné
function decalage(ms, tz) {
  const p = partiesDans(ms, tz);
  return Date.UTC(p.a, p.m - 1, p.j, p.h, p.mi, p.s) - Math.floor(ms / 1000) * 1000;
}
// Heure locale d'un établissement → instant UTC (ISO)
function versUtc(iso, hhmm, tz = fuseau()) {
  const [a, m, j] = iso.split("-").map(Number);
  const [h, mi] = (hhmm || "00:00").split(":").map(Number);
  const naif = Date.UTC(a, m - 1, j, h, mi);
  let ms = naif - decalage(naif, tz);
  ms = naif - decalage(ms, tz);
  return new Date(ms).toISOString();
}
function heureDe(ts, tz = fuseau()) {
  if (!ts) return "";
  const p = partiesDans(new Date(ts).getTime(), tz);
  return `${String(p.h).padStart(2, "0")}:${String(p.mi).padStart(2, "0")}`;
}
function jourDe(ts, tz = fuseau()) {
  const p = partiesDans(new Date(ts).getTime(), tz);
  return `${p.a}-${String(p.m).padStart(2, "0")}-${String(p.j).padStart(2, "0")}`;
}
// « 09:30 » → « 9 h 30 »
function hTexte(hhmm) {
  if (!hhmm) return "";
  const [h, m] = hhmm.slice(0, 5).split(":");
  return m === "00" ? `${Number(h)} h` : `${Number(h)} h ${m}`;
}
function dureeQuart(q) {
  const [h1, m1] = q.debut.split(":").map(Number);
  const [h2, m2] = q.fin.split(":").map(Number);
  let min = h2 * 60 + m2 - (h1 * 60 + m1);
  if (min < 0) min += 1440;
  return Math.max(0, min - (q.pause_min || 0)) / 60;
}
function heuresPointage(p, maintenant = Date.now()) {
  const fin = p.fin ? new Date(p.fin).getTime() : maintenant;
  let pause = p.pause_min || 0;
  if (!p.fin && p.pause_debut) pause += (maintenant - new Date(p.pause_debut).getTime()) / 60000;
  return Math.max(0, (fin - new Date(p.debut).getTime()) / 3600000 - pause / 60);
}
// Période de paie de 2 semaines contenant une date
function periodeDe(iso) {
  const ancre = etat.etab?.debut_periode || "2026-10-26";
  const n = Math.floor(joursEntre(ancre, iso) / 14);
  const du = ajouterJours(ancre, n * 14);
  return { du, au: ajouterJours(du, 13) };
}

function params() {
  const [, q = ""] = location.hash.split("?");
  return Object.fromEntries(new URLSearchParams(q));
}
function route() {
  return (location.hash.replace(/^#\/?/, "").split("?")[0] || "").trim();
}
function aller(r, p = {}) {
  const q = new URLSearchParams(p).toString();
  const h = `#/${r}${q ? `?${q}` : ""}`;
  if (location.hash === h) rendre();
  else location.hash = h;
}

function toast(msg, type = "") {
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.textContent = msg;
  $toasts.appendChild(el);
  setTimeout(() => el.remove(), type === "erreur" ? 6000 : 3500);
}
function erreur(e) {
  console.error(e);
  let msg = e?.message || String(e);
  if (/JWT|session/i.test(msg)) msg = "Ta session a expiré. Reconnecte-toi.";
  if (/Failed to fetch|NetworkError/i.test(msg)) msg = "Pas de connexion Internet. Réessaie dans un instant.";
  toast(msg, "erreur");
}
// Résultat Supabase → données ou exception
async function q(promesse) {
  const { data, error } = await promesse;
  if (error) throw error;
  return data;
}

function telecharger(nom, contenu, type = "text/csv;charset=utf-8") {
  const blob = new Blob([contenu], { type });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = nom;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
// CSV au format Excel français (point-virgule, virgule décimale, BOM)
function csv(lignes) {
  const cell = (v) => {
    if (typeof v === "number") return String(Math.round(v * 100) / 100).replace(".", ",");
    const s = String(v ?? "");
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "﻿" + lignes.map((l) => l.map(cell).join(";")).join("\r\n");
}
async function copier(texte) {
  try {
    await navigator.clipboard.writeText(texte);
    toast("Copié.");
  } catch {
    toast("Copie impossible : sélectionne le texte et copie-le manuellement.", "erreur");
  }
}

// Icônes (traits simples)
const I = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICONES = {
  accueil: I('<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/>'),
  horaire: I('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>'),
  temps: I('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  ventes: I('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
  equipe: I('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><circle cx="17" cy="9" r="2.5"/><path d="M17 14.5c2.3 0 4 1.4 4.5 4"/>'),
  messages: I('<path d="M4 5h16v11H8l-4 4z"/>'),
  reglages: I('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  profil: I('<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>'),
  gauche: I('<path d="M15 6l-6 6 6 6"/>'),
  droite: I('<path d="M9 6l6 6-6 6"/>'),
  plus: I('<path d="M12 5v14M5 12h14"/>'),
  telecharger: I('<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>'),
  copier: I('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h9"/>'),
  fermer: I('<path d="M6 6l12 12M18 6L6 18"/>'),
  borne: I('<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M10 18h4"/>'),
  envoyer: I('<path d="M4 12l16-8-6 16-2.5-6.5z"/>'),
  photo: I('<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>'),
  lieu: I('<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>'),
};

const LOGO = `<img class="logo" src="logo-cielo.svg" alt="Cielo Montréal">`;

// ===========================================================================
// Modale et confirmation
// ===========================================================================

function ouvrirModale(html, auMontage) {
  $modale.innerHTML = `<div class="voile" data-voile><div class="modale" role="dialog" aria-modal="true">${html}</div></div>`;
  const voile = $modale.querySelector("[data-voile]");
  const boite = voile.firstElementChild;
  const fermer = () => {
    $modale.innerHTML = "";
    document.removeEventListener("keydown", surTouche);
  };
  const surTouche = (e) => { if (e.key === "Escape") fermer(); };
  document.addEventListener("keydown", surTouche);
  voile.addEventListener("mousedown", (e) => { if (e.target === voile) fermer(); });
  boite.querySelectorAll("[data-fermer]").forEach((b) => b.addEventListener("click", fermer));
  const premier = boite.querySelector("input:not([type=hidden]), select, textarea");
  if (premier) setTimeout(() => premier.focus(), 30);
  auMontage?.(boite, fermer);
  return fermer;
}
function enteteModale(titre) {
  return `<div class="entete-modale"><h2>${esc(titre)}</h2><button class="btn btn-discret btn-icone" data-fermer aria-label="Fermer">${ICONES.fermer}</button></div>`;
}
function confirmer(titre, texte, libelle = "Confirmer", danger = false) {
  return new Promise((resoudre) => {
    let ok = false;
    const fermer = ouvrirModale(
      `${enteteModale(titre)}<p>${texte}</p>
       <div class="pied-modale"><button class="btn" data-fermer>Annuler</button>
       <button class="btn ${danger ? "btn-danger" : "btn-principal"}" data-ok>${esc(libelle)}</button></div>`,
      (b) => {
        b.querySelector("[data-ok]").addEventListener("click", () => { ok = true; fermer(); resoudre(true); });
      },
    );
    const obs = new MutationObserver(() => {
      if (!$modale.innerHTML) { obs.disconnect(); if (!ok) resoudre(false); }
    });
    obs.observe($modale, { childList: true });
    void fermer;
  });
}
function valeursFormulaire(form) {
  return Object.fromEntries(new FormData(form).entries());
}

// ===========================================================================
// Démarrage et navigation
// ===========================================================================

function nettoyer() {
  etat.nettoyages.splice(0).forEach((f) => { try { f(); } catch { /* rien */ } });
  $modale.innerHTML = "";
}

async function chargerAcces() {
  etat.acces = await q(sb.rpc("mes_acces"));
  // Première connexion avec Google : relier la fiche dont le courriel correspond
  if (!(etat.acces.etablissements || []).length && !etat.acces.siege) {
    const n = await q(sb.rpc("lier_compte")).catch(() => 0);
    if (n > 0) etat.acces = await q(sb.rpc("mes_acces"));
  }
  const liste = etat.acces.etablissements || [];
  const memo = localStorage.getItem("cielo-etab");
  etat.etabId = liste.find((e) => e.id === memo)?.id || liste[0]?.id || null;
  etat.etab = etat.etabId ? await q(sb.from("etablissements").select("*").eq("id", etat.etabId).single()) : null;
}
function etabCourant() {
  return (etat.acces?.etablissements || []).find((e) => e.id === etat.etabId);
}
function gere() {
  return Boolean(etabCourant()?.gere);
}
function proprio() {
  return Boolean(etabCourant()?.proprio);
}
// Permission de gestion : propriétaire = tout ; gérant = selon ses permissions (aucune liste = tout)
const PERMISSIONS = [["horaire", "Horaire"], ["temps", "Feuilles de temps"], ["ventes", "Ventes"], ["equipe", "Équipe"], ["annonces", "Annonces"], ["reglages", "Réglages"]];
function permis(p) {
  if (proprio()) return true;
  if (!gere()) return false;
  const perm = etabCourant()?.permissions;
  return !perm || perm[p] !== false;
}
const ROLES = { proprietaire: "Propriétaire", gerant: "Gérant", employe: "Employé" };
const roleDe = (e) => (e.role === "proprietaire" || e.permissions?.proprietaire ? "proprietaire" : e.role || "employe");
function nasValide(n) {
  if (!/^\d{9}$/.test(n) || n === "000000000") return false;
  let s = 0;
  for (let i = 0; i < 9; i++) { let d = Number(n[i]); if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; } s += d; }
  return s % 10 === 0;
}
const fmtNas = (n) => (n || "").replace(/(\d{3})(\d{3})(\d{3})/, "$1 $2 $3");
let nonLus = {};
async function chargerNonLus() {
  if (!etat.etabId || !etat.session) return;
  try { nonLus = (await q(sb.rpc("non_lus", { e: etat.etabId }))) || {}; } catch { nonLus = {}; }
  const n = Object.values(nonLus).reduce((a, b) => a + Number(b), 0);
  document.querySelectorAll("[data-badge-messages]").forEach((b) => { b.textContent = n ? String(n) : ""; b.hidden = !n; });
}
async function marquerLu(cle) {
  try { await sb.from("messages_lus").upsert({ user_id: etat.session.user.id, cle: `${etat.etabId}:${cle}`, lu_le: new Date().toISOString() }); } catch { /* rien */ }
  chargerNonLus();
}

async function rendre() {
  nettoyer();
  const r = route();
  if (!configOk) return rendreSansConfig();
  if (r === "borne") return rendreBorne();

  if (!etat.session) {
    const m = etat.messageConnexion || "";
    etat.messageConnexion = "";
    return rendreConnexion(m);
  }
  try {
    if (!etat.acces) await chargerAcces();
  } catch (e) {
    erreur(e);
    return rendreConnexion();
  }
  if (etat.choisirMdp || etat.acces.mdp_temporaire) return rendreNouveauMotDePasse();
  if (!etat.etabId) {
    if (etat.acces.siege) return rendreCoquille("reglages", vueReglages);
    return rendreAucunAcces();
  }

  const vues = gere()
    ? Object.fromEntries(Object.entries({ aujourdhui: vueAujourdhui, horaire: vueHoraire, disponibilites: vueDisposGestion, temps: vueTemps, ventes: vueVentes, equipe: vueEquipe, messages: vueMessages, reglages: vueReglages, profil: vueProfil, "mon-horaire": vueMonHoraire, "mes-heures": vueMesHeures })
        .filter(([k]) => !PERMISSIONS.some(([pk]) => pk === (k === "disponibilites" ? "horaire" : k)) || permis(k === "disponibilites" ? "horaire" : k)))
    : { "mon-horaire": vueMonHoraire, "mes-dispos": vueMesDispos, "mes-heures": vueMesHeures, messages: vueMessages, profil: vueProfil };
  const defaut = gere() ? "aujourdhui" : "mon-horaire";
  const nom = vues[r] ? r : defaut;
  if (!vues[r] && r) history.replaceState(null, "", `#/${nom}`);
  rendreCoquille(nom, vues[nom]);
}

function navigation() {
  if (!etat.etabId) return [["reglages", "Réglages", ICONES.reglages]];
  return gere()
    ? [
        ["aujourdhui", "Aujourd'hui", ICONES.accueil],
        ["horaire", "Horaire", ICONES.horaire],
        ["disponibilites", "Dispos et congés", ICONES.equipe],
        ["temps", "Feuilles de temps", ICONES.temps],
        ["ventes", "Ventes", ICONES.ventes],
        ["equipe", "Équipe", ICONES.equipe],
        ["messages", "Messages", ICONES.messages],
        ["reglages", "Réglages", ICONES.reglages],
      ].filter(([r]) => { const k = r === "disponibilites" ? "horaire" : r; return !PERMISSIONS.some(([pk]) => pk === k) || permis(k); })
    : [
        ["mon-horaire", "Mon horaire", ICONES.horaire],
        ["mes-dispos", "Dispos et congés", ICONES.equipe],
        ["mes-heures", "Mes heures", ICONES.temps],
        ["messages", "Messages", ICONES.messages],
        ["profil", "Profil", ICONES.profil],
      ];
}

function rendreCoquille(nom, vue) {
  const nav = navigation();
  const liens = (cls) =>
    nav.map(([r, lib, ic]) => `<a href="#/${r}" class="${r === nom ? "actif" : ""}" ${cls}>${ic}<span>${lib}</span>${r === "messages" ? `<span class="badge-nonlus" data-badge-messages hidden></span>` : ""}</a>`).join("");
  const etabs = etat.acces?.etablissements || [];
  const selecteur =
    etabs.length > 1
      ? `<label class="etab"><span class="cache">Établissement</span><select id="choix-etab">${etabs
          .map((e) => `<option value="${e.id}" ${e.id === etat.etabId ? "selected" : ""}>${esc(e.nom)}</option>`)
          .join("")}</select></label>`
      : `<span class="etab">${esc(etat.etab?.nom || "")}</span>`;
  const qui = etabCourant()?.prenom || etat.acces?.courriel || "";
  $app.innerHTML = `
    <div class="coquille">
      <nav class="rail" aria-label="Navigation principale">
        ${LOGO}
        ${liens("")}
        <div class="pied-rail">
          <div class="doux">${esc(qui)}</div>
          ${gere() ? `<a href="#/profil" class="${nom === "profil" ? "actif" : ""}" style="padding:6px 0">Mon profil</a>` : ""}
          <button class="lien-btn" data-deconnexion>Se déconnecter</button>
        </div>
      </nav>
      <div class="principal">
        <header class="barre">
          ${LOGO.replace("logo-cielo.svg", "logo-cielo-marine.svg")}
          ${selecteur}
          <span class="espace"></span>
          ${gere() ? `<a class="btn btn-petit" href="#/profil">${ICONES.profil}<span>${esc(qui)}</span></a>` : ""}
        </header>
        <main class="contenu" id="contenu"><div class="vide">Chargement…</div></main>
      </div>
      <nav class="nav-bas" aria-label="Navigation">${liens("")}</nav>
    </div>`;
  $app.querySelector("#choix-etab")?.addEventListener("change", async (e) => {
    localStorage.setItem("cielo-etab", e.target.value);
    etat.acces = null;
    await chargerAcces().catch(erreur);
    rendre();
  });
  $app.querySelectorAll("[data-deconnexion]").forEach((b) => b.addEventListener("click", deconnexion));
  const contenu = document.getElementById("contenu");
  chargerNonLus();
  Promise.resolve(vue(contenu)).catch((e) => {
    erreur(e);
    contenu.innerHTML = `<div class="vide"><strong>Impossible de charger cette page.</strong>${esc(e.message || "")}</div>`;
  });
}

async function deconnexion() {
  await sb.auth.signOut();
  etat.session = null;
  etat.acces = null;
  location.hash = "#/connexion";
}

function rendreSansConfig() {
  $app.innerHTML = `<div class="page-connexion"><div class="visuel">${LOGO}<div class="horloge-deco">--:--</div></div>
  <div class="formulaire"><div style="max-width:420px"><h1>Configuration requise</h1>
  <p class="doux">Ajoute l'adresse du projet Supabase et la clé publique dans le fichier <code>config.js</code>, puis recharge la page.</p></div></div></div>`;
}

// ===========================================================================
// Connexion
// ===========================================================================

function rendreConnexion(message = "") {
  const aBorne = Boolean(localStorage.getItem("cielo-borne-cle"));
  $app.innerHTML = `
  <div class="page-connexion">
    <div class="visuel">
      ${LOGO}
      <div>
        <div class="horloge-deco" id="deco-heure">${heureDe(Date.now(), "America/Toronto")}</div>
        <p>Horaires, pointage et feuilles de temps de l'équipe Cielo.</p>
      </div>
    </div>
    <div class="formulaire">
      <form id="f-connexion" novalidate>
        <h1 id="t-connexion">Connexion</h1>
        <p class="doux" id="s-connexion">Entre ton courriel et ton mot de passe.</p>
        <div id="msg">${message}</div>
        <div class="champ"><label for="c-courriel">Courriel</label><input id="c-courriel" name="courriel" type="email" autocomplete="username" required></div>
        <div class="champ" id="bloc-mdp"><label for="c-mdp">Mot de passe</label><input id="c-mdp" name="mdp" type="password" autocomplete="current-password"></div>
        <button class="btn btn-principal" style="width:100%" type="submit" id="b-connexion">Se connecter</button>
        <div class="separateur"><span>ou</span></div>
        <button class="btn btn-google" style="width:100%" type="button" id="b-google">
          <svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
          Continuer avec Google</button>
        <div class="alt" id="liens-modes"></div>
        ${aBorne ? `<p class="petit" style="margin:12px 0 0"><a href="#/borne">Ouvrir la borne de pointage</a></p>` : ""}
        <p class="petit pale" style="margin:16px 0 0"><a href="confidentialite.html">Politique de confidentialité</a></p>
      </form>
    </div>
  </div>`;
  const deco = setInterval(() => {
    const el = document.getElementById("deco-heure");
    if (el) el.textContent = heureDe(Date.now(), "America/Toronto");
  }, 15000);
  etat.nettoyages.push(() => clearInterval(deco));

  const MODES = {
    mdp: { titre: "Connexion", sous: "Entre ton courriel et ton mot de passe.", bouton: "Se connecter", motDePasse: true },
    lien: { titre: "Lien de connexion", sous: "Reçois un lien par courriel pour te connecter sans mot de passe.", bouton: "M'envoyer le lien", motDePasse: false },
    oubli: { titre: "Mot de passe oublié", sous: "Reçois un lien par courriel pour choisir un nouveau mot de passe.", bouton: "M'envoyer le lien", motDePasse: false },
  };
  let mode = "mdp";
  const form = document.getElementById("f-connexion");
  const msg = document.getElementById("msg");
  const appliquer = () => {
    const m = MODES[mode];
    document.getElementById("t-connexion").textContent = m.titre;
    document.getElementById("s-connexion").textContent = m.sous;
    document.getElementById("b-connexion").textContent = m.bouton;
    document.getElementById("bloc-mdp").classList.toggle("cache", !m.motDePasse);
    const liens = mode === "mdp"
      ? [["oubli", "Mot de passe oublié ?"], ["lien", "Recevoir un lien de connexion"]]
      : [["mdp", "Revenir au mot de passe"]];
    document.getElementById("liens-modes").innerHTML = liens
      .map(([k, lib]) => `<button type="button" class="lien-btn" data-mode="${k}" style="margin-right:16px">${lib}</button>`).join("");
    document.querySelectorAll("[data-mode]").forEach((b) => b.addEventListener("click", () => { mode = b.dataset.mode; msg.innerHTML = ""; appliquer(); }));
  };
  appliquer();

  document.getElementById("b-google").addEventListener("click", async (ev) => {
    ev.currentTarget.disabled = true;
    const { error } = await sb.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: location.origin + location.pathname, queryParams: { prompt: "select_account" } },
    });
    if (error) {
      ev.currentTarget.disabled = false;
      msg.innerHTML = `<div class="message-erreur">${/provider is not enabled|Unsupported provider/i.test(error.message) ? "La connexion avec Google n'est pas encore activée. Utilise ton courriel." : esc(error.message)}</div>`;
    }
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const { courriel, mdp } = valeursFormulaire(form);
    const adresse = (courriel || "").trim().toLowerCase();
    const b = document.getElementById("b-connexion");
    if (!adresse) { msg.innerHTML = `<div class="message-erreur">Entre ton courriel.</div>`; return; }
    b.disabled = true;
    try {
      if (mode === "lien") {
        const { error } = await sb.auth.signInWithOtp({ email: adresse, options: { shouldCreateUser: false } });
        if (error && !/signups? not allowed|not found|user not found/i.test(error.message)) throw error;
        msg.innerHTML = `<div class="message-ok">Si un compte existe pour ${esc(adresse)}, un lien de connexion vient d'être envoyé. Ouvre-le sur cet appareil.</div>`;
      } else if (mode === "oubli") {
        const { error } = await sb.auth.resetPasswordForEmail(adresse, { redirectTo: location.origin + location.pathname });
        if (error) throw error;
        msg.innerHTML = `<div class="message-ok">Si un compte existe pour ${esc(adresse)}, un lien pour choisir un nouveau mot de passe vient d'être envoyé.</div>`;
      } else {
        const { data, error } = await sb.auth.signInWithPassword({ email: adresse, password: mdp || "" });
        if (error) throw error;
        etat.session = data.session;
        etat.acces = null;
        setTimeout(() => { if (document.getElementById("f-connexion")) aller(""); }, 60);
      }
    } catch (err) {
      const t = /Invalid login/i.test(err.message) ? "Courriel ou mot de passe incorrect."
        : /rate limit|too many|seconds/i.test(err.message) ? "Trop de demandes. Attends une minute avant de réessayer."
        : /sending|smtp|email/i.test(err.message) ? "Le courriel n'a pas pu être envoyé. Réessaie plus tard ou demande à ton gérant."
        : err.message;
      msg.innerHTML = `<div class="message-erreur">${esc(t)}</div>`;
    } finally {
      b.disabled = false;
    }
  });
}

function formulaireMotDePasse(id) {
  return `
    <div class="champ"><label for="${id}-1">Nouveau mot de passe</label><input id="${id}-1" name="mdp1" type="password" autocomplete="new-password" minlength="8" required><span class="aide">Au moins 8 caractères.</span></div>
    <div class="champ"><label for="${id}-2">Confirme le mot de passe</label><input id="${id}-2" name="mdp2" type="password" autocomplete="new-password" required></div>`;
}
async function changerMotDePasse(form) {
  const { mdp1, mdp2 } = valeursFormulaire(form);
  if ((mdp1 || "").length < 8) throw new Error("Le mot de passe doit contenir au moins 8 caractères.");
  if (mdp1 !== mdp2) throw new Error("Les deux mots de passe ne correspondent pas.");
  const { error } = await sb.auth.updateUser({ password: mdp1 });
  if (error) throw error;
  await q(sb.rpc("mdp_change"));
}

function rendreNouveauMotDePasse() {
  $app.innerHTML = `
  <div class="page-connexion">
    <div class="visuel">${LOGO}<div><div class="horloge-deco">Bienvenue</div><p>Choisis ton mot de passe pour accéder à ton horaire, tes heures et tes messages.</p></div></div>
    <div class="formulaire"><form id="f-mdp">
      <h1>${etat.choisirMdp === "recovery" ? "Nouveau mot de passe" : "Choisis ton mot de passe"}</h1>
      <p class="doux">${etat.choisirMdp === "invite" ? "Bienvenue dans l'équipe Cielo ! Choisis un mot de passe que toi seul connais."
        : etat.choisirMdp === "recovery" ? "Choisis un nouveau mot de passe pour ton compte."
        : "Ton gérant t'a donné un mot de passe temporaire. Remplace-le par un mot de passe que toi seul connais."}</p>
      <div id="msg"></div>
      ${formulaireMotDePasse("n")}
      <button class="btn btn-principal" style="width:100%" type="submit">Enregistrer et continuer</button>
      <div class="alt"><button type="button" class="lien-btn" data-deconnexion>Se déconnecter</button></div>
    </form></div>
  </div>`;
  $app.querySelector("[data-deconnexion]").addEventListener("click", deconnexion);
  const form = document.getElementById("f-mdp");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await changerMotDePasse(form);
      etat.acces = null;
      etat.choisirMdp = null;
      toast("Mot de passe enregistré.");
      aller("");
    } catch (err) {
      document.getElementById("msg").innerHTML = `<div class="message-erreur">${esc(err.message)}</div>`;
    }
  });
}

function rendreAucunAcces() {
  $app.innerHTML = `
  <div class="page-connexion">
    <div class="visuel">${LOGO}<div><div class="horloge-deco">Oups</div></div></div>
    <div class="formulaire"><div style="max-width:380px">
      <h1>Aucun accès</h1>
      <p class="doux">Le compte ${esc(etat.acces?.courriel || "")} n'est relié à aucune fiche employé Cielo. Demande à ton gérant d'inscrire ce courriel dans ta fiche (page Équipe), puis reconnecte-toi.</p>
      <button class="btn" data-deconnexion>Se déconnecter</button>
    </div></div>
  </div>`;
  $app.querySelector("[data-deconnexion]").addEventListener("click", deconnexion);
}

// ===========================================================================
// Gestion — Aujourd'hui
// ===========================================================================

async function chargerEmployes(inclureInactifs = false) {
  let r = sb.from("employes")
    .select("id, prenom, nom, courriel, telephone, role, permissions, departement, poste, taux_horaire, date_embauche, actif, notes, user_id, mdp_temporaire")
    .eq("etablissement_id", etat.etabId)
    .order("prenom");
  if (!inclureInactifs) r = r.eq("actif", true);
  return q(r);
}

async function vueAujourdhui(el) {
  const tz = fuseau();
  const jour = aujourdhui(tz);
  const lun = lundi(jour);
  const debutJour = versUtc(jour, "00:00", tz);
  const [rapport, ouverts, duJour, quarts, employes, prochains] = await Promise.all([
    q(sb.rpc("rapport_journalier", { p_etab: etat.etabId, p_du: lun, p_au: ajouterJours(lun, 6) })),
    q(sb.from("pointages").select("id, employe_id, debut, fin, pause_min, pause_debut").eq("etablissement_id", etat.etabId).is("fin", null)),
    q(sb.from("pointages").select("id, employe_id, debut, fin, pause_min, pause_debut").eq("etablissement_id", etat.etabId).gte("debut", debutJour)),
    q(sb.from("quarts").select("id, employe_id, debut, fin, pause_min, poste").eq("etablissement_id", etat.etabId).eq("jour", jour).order("debut")),
    chargerEmployes(),
    q(sb.from("quarts").select("id").eq("etablissement_id", etat.etabId).eq("publie", false)
      .gte("jour", ajouterJours(lun, 7)).lte("jour", ajouterJours(lun, 13))),
  ]);
  const nips = new Set((await q(sb.rpc("a_un_nip", { p_employes: employes.map((e) => e.id) }))).map((x) => x.employe_id));
  const parId = Object.fromEntries(employes.map((e) => [e.id, e]));
  const rj = rapport.find((r) => r.jour === jour) || {};
  const semaine = rapport.reduce((a, r) => ({
    ventes: a.ventes + Number(r.ventes || 0),
    cout: a.cout + Number(r.cout_reel || 0),
    joursVentes: a.joursVentes + (r.ventes !== null ? 1 : 0),
    coutAvecVentes: a.coutAvecVentes + (r.ventes !== null ? Number(r.cout_reel || 0) : 0),
  }), { ventes: 0, cout: 0, joursVentes: 0, coutAvecVentes: 0 });
  const pctSemaine = semaine.ventes > 0 ? (semaine.coutAvecVentes / semaine.ventes) * 100 : null;

  const maintenant = Date.now();
  const presents = new Set([...ouverts, ...duJour].map((p) => p.employe_id));
  const enPoste = ouverts
    .filter((p) => parId[p.employe_id])
    .sort((a, b) => a.debut.localeCompare(b.debut))
    .map((p) => {
      const e = parId[p.employe_id];
      const longue = (maintenant - new Date(p.debut).getTime()) / 3600000 > 14;
      const pastille = p.pause_debut
        ? `<span class="pastille pause">En pause depuis ${hTexte(heureDe(p.pause_debut))}</span>`
        : longue ? `<span class="pastille alerte">Sortie oubliée ?</span>`
        : `<span class="pastille poste">En poste</span>`;
      return `<tr><td><div class="personne"><span class="avatar">${initiales(e.prenom, e.nom)}</span><div><div class="nom">${esc(nomComplet(e))}</div><div class="sous-titre">${esc(e.poste || "")}</div></div></div></td>
        <td>${pastille}</td><td class="num">${longue ? dateTexte(jourDe(p.debut)) + ", " : ""}${hTexte(heureDe(p.debut))}</td><td class="d num">${longue ? "—" : heures(heuresPointage(p, maintenant))}</td></tr>`;
    });
  const attendus = quarts
    .filter((qt) => qt.employe_id && parId[qt.employe_id] && !presents.has(qt.employe_id))
    .map((qt) => {
      const e = parId[qt.employe_id];
      const retard = maintenant > new Date(versUtc(jour, qt.debut.slice(0, 5), tz)).getTime() + 5 * 60000;
      const fini = maintenant > new Date(versUtc(jour, qt.fin.slice(0, 5), tz)).getTime() && qt.fin > qt.debut;
      return `<tr><td><div class="personne"><span class="avatar">${initiales(e.prenom, e.nom)}</span><div><div class="nom">${esc(nomComplet(e))}</div><div class="sous-titre">${esc(qt.poste || e.poste || "")}</div></div></div></td>
        <td>${fini ? `<span class="pastille alerte">Absent</span>` : retard ? `<span class="pastille alerte">En retard</span>` : `<span class="pastille ciel">Prévu</span>`}</td>
        <td class="num" colspan="2">${hTexte(qt.debut)} – ${hTexte(qt.fin)}</td></tr>`;
    });
  const sansNip = employes.filter((e) => !nips.has(e.id));
  const [congesAttente, ptsAttente] = await Promise.all([
    q(sb.from("conges").select("id").eq("etablissement_id", etat.etabId).eq("statut", "attente")).catch(() => []),
    q(sb.from("pointages").select("id").eq("etablissement_id", etat.etabId).eq("approuve", false).not("fin", "is", null).gte("debut", versUtc(ajouterJours(jour, -14), "00:00", tz))).catch(() => []),
  ]);
  const oublis = ouverts.filter((p) => (maintenant - new Date(p.debut).getTime()) / 3600000 > 14);

  const alertes = [];
  if (oublis.length) alertes.push(`<li><strong>${oublis.length} pointage${oublis.length > 1 ? "s" : ""} sans sortie</strong> depuis plus de 14 h. <a href="#/temps">Corriger dans les feuilles de temps</a></li>`);
  if (congesAttente.length) alertes.push(`<li><strong>${congesAttente.length} demande${congesAttente.length > 1 ? "s" : ""} de congé</strong> en attente. <a href="#/disponibilites">Répondre</a></li>`);
  if (ptsAttente.length) alertes.push(`<li><strong>${ptsAttente.length} pointage${ptsAttente.length > 1 ? "s" : ""} à approuver</strong> (14 derniers jours). <a href="#/temps">Vérifier</a></li>`);
  if (sansNip.length) alertes.push(`<li><strong>${sansNip.length} employé${sansNip.length > 1 ? "s" : ""} sans NIP</strong> (${esc(sansNip.slice(0, 4).map((e) => e.prenom).join(", "))}${sansNip.length > 4 ? "…" : ""}) : ils ne peuvent pas pointer. <a href="#/equipe">Ouvrir l'équipe</a></li>`);
  if (prochains.length) alertes.push(`<li><strong>${prochains.length} quart${prochains.length > 1 ? "s" : ""} non publié${prochains.length > 1 ? "s" : ""}</strong> la semaine prochaine. <a href="#/horaire?s=${ajouterJours(lun, 7)}">Voir l'horaire</a></li>`);
  if (!quarts.length && !ouverts.length) alertes.push(`<li>Aucun quart n'est prévu aujourd'hui. <a href="#/horaire">Préparer l'horaire</a></li>`);

  el.innerHTML = `
    <div class="entete-page"><div><h1>${esc(dateTexte(jour, { weekday: "long", day: "numeric", month: "long" }))}</h1>
      <p>${esc(etat.etab.nom)}</p></div>
      <div class="actions"><a class="btn" href="${localStorage.getItem("cielo-borne-cle") ? "#/borne" : "#/reglages"}">${ICONES.borne}Borne de pointage</a></div></div>
    <div class="chiffres" style="margin-bottom:16px">
      <div class="chiffre"><div class="libelle">Ventes aujourd'hui</div><div class="valeur">${rj.ventes !== null && rj.ventes !== undefined ? argent(rj.ventes) : "—"}</div><div class="detail">${rj.ventes !== null && rj.ventes !== undefined ? "" : `<a href="#/ventes">Saisir les ventes</a>`}</div></div>
      <div class="chiffre"><div class="libelle">Main-d'œuvre aujourd'hui</div><div class="valeur">${argent(rj.cout_reel || 0)}</div><div class="detail">${heures(rj.heures_reelles || 0)} pointées · prévu ${argent(rj.cout_prevu || 0)}</div></div>
      <div class="chiffre"><div class="libelle">% main-d'œuvre, aujourd'hui</div><div class="valeur pct ${classePct(rj.pct_reel)}">${pctTexte(rj.pct_reel)}</div><div class="detail">Salaires bruts ÷ ventes</div></div>
      <div class="chiffre"><div class="libelle">% main-d'œuvre, semaine</div><div class="valeur pct ${classePct(pctSemaine)}">${pctTexte(pctSemaine)}</div><div class="detail">${argent(semaine.ventes)} de ventes sur ${semaine.joursVentes} jour${semaine.joursVentes > 1 ? "s" : ""}</div></div>
    </div>
    <section class="panneau carte-loc" id="carteLoc"></section>
    <div class="grille-2 large-gauche">
      <section class="panneau"><div class="entete-panneau"><h2>Qui travaille</h2><span class="pastille neutre">${enPoste.length} en poste</span></div>
        ${enPoste.length + attendus.length
          ? `<div class="defile"><table class="tableau"><thead><tr><th>Employé</th><th>État</th><th>Depuis / prévu</th><th class="d">Heures</th></tr></thead><tbody>${enPoste.join("")}${attendus.join("")}</tbody></table></div>`
          : `<div class="vide"><strong>Personne n'est en poste.</strong>Les employés pointent leur arrivée sur la borne.</div>`}
      </section>
      <section class="panneau"><h2>À surveiller</h2>
        ${alertes.length ? `<ul style="margin:0;padding-left:18px;display:grid;gap:10px">${alertes.join("")}</ul>` : `<div class="vide"><strong>Tout est en ordre.</strong>Rien à corriger pour le moment.</div>`}
      </section>
    </div>`;

  carteLocalisation(el.querySelector("#carteLoc")).catch(erreur);
  const rafraichir = setInterval(() => { if (route() === "aujourdhui" || route() === "") vueAujourdhui(el).catch(() => {}); }, 60000);
  etat.nettoyages.push(() => clearInterval(rafraichir));
}


// ===========================================================================
// Tableau de bord — Informations sur votre établissement (ventes vs main-d'œuvre)
async function carteLocalisation(box) {
  const tz = fuseau();
  const st = etat.carteLoc || (etat.carteLoc = { mode: "mois", ref: aujourdhui(tz) });
  const borne = () => {
    if (st.mode === "mois") { const d = st.ref.slice(0, 8) + "01"; const f = new Date(d + "T12:00:00"); f.setMonth(f.getMonth() + 1); f.setDate(0); return [d, f.toISOString().slice(0, 10)]; }
    const l = lundi(st.ref); return [l, ajouterJours(l, 6)];
  };
  const precedente = ([d, f]) => {
    if (st.mode === "mois") { const x = new Date(d + "T12:00:00"); x.setMonth(x.getMonth() - 1); const d2 = x.toISOString().slice(0, 10); const y = new Date(d2 + "T12:00:00"); y.setMonth(y.getMonth() + 1); y.setDate(0); return [d2, y.toISOString().slice(0, 10)]; }
    return [ajouterJours(d, -7), ajouterJours(f, -7)];
  };
  const [du, au] = borne(); const [pdu, pau] = precedente([du, au]);
  box.innerHTML = `<div class="vide">Chargement…</div>`;
  const [rap, prev, rapP] = await Promise.all([
    q(sb.rpc("rapport_journalier", { p_etab: etat.etabId, p_du: du, p_au: au })),
    q(sb.from("ventes_prevues").select("jour, montant").eq("etablissement_id", etat.etabId).gte("jour", du).lte("jour", au)),
    q(sb.rpc("rapport_journalier", { p_etab: etat.etabId, p_du: pdu, p_au: pau })),
  ]);
  const pv = Object.fromEntries(prev.map((p) => [p.jour, Number(p.montant)]));
  const auj = aujourdhui(tz);
  const jours = rap.map((r) => ({ j: r.jour, v: r.ventes === null ? null : Number(r.ventes), c: Number(r.cout_reel || 0), cp: Number(r.cout_prevu || 0), vp: pv[r.jour] ?? null, passe: r.jour <= auj }));
  const somme = (a, k) => a.reduce((s, x) => s + (Number(x[k]) || 0), 0);
  const nbPasses = rap.filter((r) => r.jour <= auj).length || rap.length;
  const rapPc = au > auj ? rapP.slice(0, nbPasses) : rapP;
  const V = somme(rap, "ventes"), C = somme(rap, "cout_reel"), Vp = somme(rapPc, "ventes"), Cp = somme(rapPc, "cout_reel");
  const P = V > 0 ? (C / V) * 100 : null, Pp = Vp > 0 ? (Cp / Vp) * 100 : null;
  const ecart = (a, b, pct, inv) => { if (b === null || b === undefined) return ""; const d = a - b; if (!pct && !b) return ""; const haut = d >= 0; return `<span class="ecart ${haut !== !!inv ? "monte" : "baisse"}">${haut ? "▲" : "▼"} ${pct ? nombre(Math.abs(d), 0) + " pts" : argent(Math.abs(d))}</span> <span class="sous">${st.mode === "mois" ? "même période, mois dernier" : "même période, semaine dernière"}</span>`; };
  const titre = st.mode === "mois" ? new Date(du + "T12:00:00").toLocaleDateString("fr-CA", { month: "long", year: "numeric" }) : `${dateTexte(du, { day: "numeric", month: "short" })} – ${dateTexte(au, { day: "numeric", month: "short" })}`;
  box.innerHTML = `
    <div class="entete-panneau loc-entete"><h2>Informations sur votre établissement</h2>
      <div class="loc-ctl"><div class="nav-date"><button class="btn icone" data-n="-1" aria-label="Précédent">‹</button><span class="loc-periode">${esc(titre)}</span><button class="btn icone" data-n="1" aria-label="Suivant">›</button></div>
      <div class="segment"><button data-m="semaine" class="${st.mode === "semaine" ? "actif" : ""}">Semaine</button><button data-m="mois" class="${st.mode === "mois" ? "actif" : ""}">Mois</button></div></div></div>
    <div class="loc-legende"><span><i class="lv"></i>Ventes réelles</span><span><i class="lc"></i>Main-d'œuvre réelle</span><span><i class="lvp"></i>Ventes prévues</span><span><i class="lcp"></i>Main-d'œuvre prévue</span></div>
    <div class="loc-fig"><svg></svg><div class="loc-bulle" hidden></div></div>
    <div class="loc-kpi">
      <div><div class="libelle">Ventes</div><div class="valeur">${argent(V)}</div><div class="detail">${ecart(V, Vp)}</div></div>
      <div><div class="libelle">Coût de main-d'œuvre</div><div class="valeur">${argent(C)}</div><div class="detail">${ecart(C, Cp, false, true)}</div></div>
      <div><div class="libelle">% main-d'œuvre</div><div class="valeur pct ${classePct(P)}">${P === null ? "—" : nombre(P, 0) + " %"}</div><div class="detail">${P !== null && Pp !== null ? ecart(P, Pp, true) : ""}</div></div>
    </div>`;
  box.querySelectorAll("[data-m]").forEach((b) => b.onclick = () => { st.mode = b.dataset.m; carteLocalisation(box).catch(erreur); });
  box.querySelectorAll("[data-n]").forEach((b) => b.onclick = () => {
    const n = Number(b.dataset.n);
    if (st.mode === "mois") { const x = new Date(st.ref.slice(0, 8) + "15T12:00:00"); x.setMonth(x.getMonth() + n); st.ref = x.toISOString().slice(0, 10); }
    else st.ref = ajouterJours(st.ref, 7 * n);
    carteLocalisation(box).catch(erreur);
  });
  const fig = box.querySelector(".loc-fig"), svg = fig.querySelector("svg"), bulle = fig.querySelector(".loc-bulle");
  const dessiner = () => {
    const W = fig.clientWidth, H = fig.clientHeight, m = { l: 52, r: 8, t: 10, b: 34 };
    const max = Math.max(100, ...jours.map((x) => Math.max(x.v || 0, x.vp || 0, x.c, x.cp))) * 1.1;
    const pas = [50, 100, 200, 250, 450, 500, 1000, 2000].find((p) => max / p <= 5) || 2000;
    const n = jours.length, bw = (W - m.l - m.r) / n, y = (v) => H - m.b - (v / max) * (H - m.t - m.b), x = (i) => m.l + i * bw + bw / 2;
    let o = "";
    for (let v = 0; v <= max; v += pas) o += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" class="grille"/><text x="${m.l - 6}" y="${y(v) + 4}" text-anchor="end">${v >= 1000 ? nombre(v / 1000, v % 1000 ? 1 : 0) + " k$" : v + " $"}</text>`;
    const larg = Math.max(2, Math.min(14, bw * 0.34));
    jours.forEach((d, i) => {
      if (d.v !== null) o += `<rect class="bv" x="${x(i) - larg - 1}" y="${y(d.v)}" width="${larg}" height="${H - m.b - y(d.v)}" rx="2"/>`;
      if (d.passe && d.c) o += `<rect class="bc" x="${x(i) + 1}" y="${y(d.c)}" width="${larg}" height="${H - m.b - y(d.c)}" rx="2"/>`;
      const lab = new Date(d.j + "T12:00:00").toLocaleDateString("fr-CA", st.mode === "mois" ? { day: "numeric" } : { weekday: "short", day: "numeric" });
      if (st.mode === "semaine" || n < 20 || i % (W < 600 ? 3 : 2) === 0) o += `<text x="${x(i)}" y="${H - m.b + 16}" text-anchor="middle">${lab}</text>`;
    });
    const ligne = (k, cl) => { const pts = jours.map((d, i) => d[k] ? `${x(i)},${y(d[k])}` : null).filter(Boolean); return pts.length > 1 ? `<polyline class="${cl}" points="${pts.join(" ")}"/>` : ""; };
    o += ligne("vp", "lvp") + ligne("cp", "lcp");
    o += jours.map((d, i) => `<rect class="zone" x="${m.l + i * bw}" y="${m.t}" width="${bw}" height="${H - m.t - m.b}" data-i="${i}"/>`).join("");
    svg.innerHTML = o;
    svg.querySelectorAll(".zone").forEach((z) => {
      const montrer = () => { const d = jours[+z.dataset.i]; bulle.hidden = false; bulle.innerHTML = `<strong>${esc(dateTexte(d.j, { weekday: "long", day: "numeric", month: "long" }))}</strong><div>Ventes : ${argent(d.v)}${d.vp ? ` <span class="sous">(prévu ${argent(d.vp)})</span>` : ""}</div><div>Main-d'œuvre : ${argent(d.c)}${d.cp ? ` <span class="sous">(prévu ${argent(d.cp)})</span>` : ""}</div>${d.v ? `<div>% M-O : ${nombre((d.c / d.v) * 100, 1)} %</div>` : ""}`; const bx = Math.min(W - 200, Math.max(0, x(+z.dataset.i) - 100)); bulle.style.left = bx + "px"; };
      z.onmouseenter = montrer; z.onclick = montrer; z.onmouseleave = () => (bulle.hidden = true);
    });
  };
  dessiner();
  const ro = new ResizeObserver(dessiner); ro.observe(fig); etat.nettoyages.push(() => ro.disconnect());
}

// ===========================================================================
// Gestion — Horaire
// ===========================================================================

function groupesDepartements(employes) {
  const ordre = [...(etat.etab.departements || [])];
  employes.forEach((e) => { if (e.departement && !ordre.includes(e.departement)) ordre.push(e.departement); });
  const groupes = ordre.map((d) => [d, employes.filter((e) => e.departement === d)]).filter(([, l]) => l.length);
  const sans = employes.filter((e) => !e.departement);
  if (sans.length) groupes.push(["Sans département", sans]);
  return groupes;
}

async function vueHoraire(el) {
  const p = params();
  const lun = lundi(p.s || aujourdhui());
  const dim = ajouterJours(lun, 6);
  const jours = [...Array(7)].map((_, i) => ajouterJours(lun, i));
  const auj = aujourdhui();
  const [employes, quarts, rapport] = await Promise.all([
    chargerEmployes(),
    q(sb.from("quarts").select("*").eq("etablissement_id", etat.etabId).gte("jour", lun).lte("jour", dim).order("debut")),
    q(sb.rpc("rapport_journalier", { p_etab: etat.etabId, p_du: lun, p_au: dim })),
  ]);
  const [dispos, conges] = await Promise.all([
    q(sb.from("disponibilites").select("employe_id, semaine, jour_semaine, statut, debut, fin").eq("etablissement_id", etat.etabId).or(`semaine.is.null,semaine.eq.${lun}`)),
    q(sb.from("conges").select("employe_id, du, au, statut, motif").eq("etablissement_id", etat.etabId).in("statut", ["attente", "approuve"]).lte("du", dim).gte("au", lun)),
  ]);
  const marque = (eid, j) => {
    const c = conges.find((x) => x.employe_id === eid && x.du <= j && x.au >= j);
    if (c) return `<span class="marque-dispo ${c.statut === "approuve" ? "conge" : "attente"}">${c.statut === "approuve" ? "Congé" : "Congé demandé"}</span>`;
    const js = ((new Date(j + "T12:00:00").getDay() + 6) % 7) + 1;
    const d = dispos.find((x) => x.employe_id === eid && x.semaine === lun && x.jour_semaine === js) || dispos.find((x) => x.employe_id === eid && !x.semaine && x.jour_semaine === js);
    if (!d || d.statut === "dispo") return "";
    return d.statut === "indispo" ? `<span class="marque-dispo indispo">Indisponible</span>` : `<span class="marque-dispo partiel">Dispo ${hTexte(d.debut)}–${hTexte(d.fin)}</span>`;
  };
  const parId = Object.fromEntries(employes.map((e) => [e.id, e]));
  const nonPublies = quarts.filter((x) => !x.publie).length;

  const chip = (x) => {
    const e = parId[x.employe_id];
    const cls = !x.publie ? "brouillon" : !x.employe_id ? "ouvert" : "";
    return `<button class="quart ${cls}" data-quart="${x.id}" title="${x.publie ? "Publié" : "Brouillon (non publié)"}">
      <strong>${hTexte(x.debut)} – ${hTexte(x.fin)}</strong>
      <span class="q-poste">${esc(x.poste || e?.poste || (x.employe_id ? "" : "À combler"))}${x.pause_min ? ` · pause ${x.pause_min} min` : ""}</span></button>`;
  };
  const ligne = (e) => {
    const sesQuarts = quarts.filter((x) => x.employe_id === (e ? e.id : null));
    const h = sesQuarts.reduce((s, x) => s + dureeQuart(x), 0);
    const nomCell = e
      ? `<div class="personne"><span class="avatar">${initiales(e.prenom, e.nom)}</span><div><div class="nom">${esc(nomComplet(e))}</div><div class="heures-emp num">${heures(h)} · ${argent(h * Number(e.taux_horaire || 0))}</div></div></div>`
      : `<div class="nom">Quarts à combler</div><div class="heures-emp">${sesQuarts.length} quart${sesQuarts.length > 1 ? "s" : ""}</div>`;
    return `<tr><td class="col-nom">${nomCell}</td>${jours.map((j) => `<td><div class="cellule">${e ? marque(e.id, j) : ""}${sesQuarts.filter((x) => x.jour === j).map(chip).join("")}
      <button class="ajout" data-ajout="${e ? e.id : ""}" data-jour="${j}" aria-label="Ajouter un quart">+</button></div></td>`).join("")}</tr>`;
  };

  const groupes = groupesDepartements(employes);
  const corps = [
    `<tr class="groupe"><td class="col-nom">Ouverts</td><td colspan="7"></td></tr>`,
    ligne(null),
    ...groupes.flatMap(([d, liste]) => [`<tr class="groupe"><td class="col-nom">${esc(d)}</td><td colspan="7"></td></tr>`, ...liste.map(ligne)]),
  ].join("");

  const pied = (lib, f) => `<tr><td class="col-nom">${lib}</td>${jours.map((j) => `<td class="total-jour">${f(rapport.find((r) => r.jour === j) || {}, j)}</td>`).join("")}</tr>`;
  const totalH = quarts.reduce((s, x) => s + dureeQuart(x), 0);
  const totalC = rapport.reduce((s, r) => s + Number(r.cout_prevu || 0), 0);

  el.innerHTML = `
    <div class="entete-page">
      <div><h1>Horaire</h1><p>${plageTexte(lun, dim)} · ${heures(totalH)} prévues · ${argent(totalC)}</p></div>
      <div class="actions">
        <div class="periode"><button class="btn btn-icone" data-sem="-7" aria-label="Semaine précédente">${ICONES.gauche}</button><span>Semaine du ${dateTexte(lun, { day: "numeric", month: "long" })}</span><button class="btn btn-icone" data-sem="7" aria-label="Semaine suivante">${ICONES.droite}</button></div>
        <button class="btn" data-copier>Copier la semaine précédente</button>
        <button class="btn btn-principal" data-publier ${nonPublies ? "" : "disabled"}>${nonPublies ? `Publier ${nonPublies} quart${nonPublies > 1 ? "s" : ""}` : "Tout est publié"}</button>
      </div>
    </div>
    ${employes.length ? "" : `<div class="panneau" style="margin-bottom:16px"><div class="vide"><strong>Ajoute d'abord ton équipe.</strong><a href="#/equipe">Ouvrir la page Équipe</a></div></div>`}
    <div class="horaire"><table>
      <thead><tr><th class="col-nom">Employé</th>${jours.map((j) => `<th class="${j === auj ? "auj" : ""}">${dateTexte(j, { weekday: "short" })}<span class="jour-num">${dateTexte(j, { day: "numeric", month: "short" })}</span></th>`).join("")}</tr></thead>
      <tbody>${corps}</tbody>
      <tfoot>
        ${pied("Heures prévues", (r) => heures(r.heures_prevues || 0))}
        ${pied("Coût prévu", (r) => argent(r.cout_prevu || 0))}
        ${pied("Ventes", (r) => (r.ventes !== null && r.ventes !== undefined ? argent(r.ventes) : "—"))}
        ${pied("% main-d'œuvre prévu", (r) => `<span class="pct ${classePct(r.pct_prevu)}">${pctTexte(r.pct_prevu)}</span>`)}
      </tfoot>
    </table></div>
    <div class="legende"><span><i style="background:var(--ciel-pale);border-left:4px solid var(--ciel-fonce)"></i>Publié</span><span><i style="border:1px dashed var(--ligne-forte);border-left:4px solid var(--encre-pale)"></i>Brouillon, invisible pour l'équipe</span><span><i style="background:var(--mangue-pale);border-left:4px solid var(--mangue)"></i>À combler</span></div>`;

  el.querySelectorAll("[data-sem]").forEach((b) => b.addEventListener("click", () => aller("horaire", { s: ajouterJours(lun, Number(b.dataset.sem)) })));
  el.querySelectorAll("[data-ajout]").forEach((b) => b.addEventListener("click", () =>
    modaleQuart({ employe_id: b.dataset.ajout || null, jour: b.dataset.jour }, employes, () => vueHoraire(el))));
  el.querySelectorAll("[data-quart]").forEach((b) => b.addEventListener("click", () =>
    modaleQuart(quarts.find((x) => x.id === b.dataset.quart), employes, () => vueHoraire(el))));
  el.querySelector("[data-copier]").addEventListener("click", async () => {
    const source = ajouterJours(lun, -7);
    if (quarts.length && !(await confirmer("Copier la semaine précédente", `Cette semaine contient déjà ${quarts.length} quart${quarts.length > 1 ? "s" : ""}. Les quarts copiés s'ajouteront à ceux-ci.`, "Copier quand même"))) return;
    try {
      const n = await q(sb.rpc("copier_semaine", { p_etab: etat.etabId, p_source: source, p_cible: lun }));
      toast(n ? `${n} quart${n > 1 ? "s" : ""} copié${n > 1 ? "s" : ""} en brouillon.` : "La semaine précédente ne contient aucun quart.");
      vueHoraire(el);
    } catch (e) { erreur(e); }
  });
  el.querySelector("[data-publier]").addEventListener("click", async () => {
    try {
      await q(sb.from("quarts").update({ publie: true }).eq("etablissement_id", etat.etabId).eq("publie", false).gte("jour", lun).lte("jour", dim));
      toast("Horaire publié. L'équipe le voit maintenant.");
      vueHoraire(el);
    } catch (e) { erreur(e); }
  });
}

function modaleQuart(quart, employes, apres) {
  const existe = Boolean(quart.id);
  const opts = [`<option value="">À combler (quart ouvert)</option>`]
    .concat(employes.map((e) => `<option value="${e.id}" ${e.id === quart.employe_id ? "selected" : ""}>${esc(nomComplet(e))}${e.poste ? ` — ${esc(e.poste)}` : ""}</option>`))
    .join("");
  ouvrirModale(`
    ${enteteModale(existe ? "Modifier le quart" : "Nouveau quart")}
    <form id="f-quart">
      <div class="champ"><label for="q-emp">Employé</label><select id="q-emp" name="employe_id">${opts}</select></div>
      <div class="rangee">
        <div class="champ"><label for="q-jour">Jour</label><input id="q-jour" type="date" name="jour" value="${quart.jour}" required></div>
        <div class="champ"><label for="q-debut">Début</label><input id="q-debut" type="time" name="debut" value="${(quart.debut || "09:00").slice(0, 5)}" required></div>
        <div class="champ"><label for="q-fin">Fin</label><input id="q-fin" type="time" name="fin" value="${(quart.fin || "17:00").slice(0, 5)}" required></div>
      </div>
      <div class="rangee">
        <div class="champ"><label for="q-pause">Pause non payée (min)</label><input id="q-pause" type="number" min="0" max="240" step="5" name="pause_min" value="${quart.pause_min ?? 0}"></div>
        <div class="champ"><label for="q-poste">Poste</label><input id="q-poste" name="poste" value="${esc(quart.poste || "")}" placeholder="Ex. Caisse, Cuisine"></div>
      </div>
      <div class="champ"><label for="q-note">Note</label><input id="q-note" name="note" value="${esc(quart.note || "")}"></div>
      <p class="petit doux" id="q-duree"></p>
      <div class="pied-modale">
        ${existe ? `<button type="button" class="btn btn-danger gauche" data-suppr>Supprimer</button>` : ""}
        <button type="button" class="btn" data-fermer>Annuler</button>
        <button type="submit" class="btn btn-principal">${existe ? "Enregistrer" : "Ajouter le quart"}</button>
      </div>
    </form>`, (b, fermer) => {
    const f = b.querySelector("form");
    const maj = () => {
      const v = valeursFormulaire(f);
      if (!v.debut || !v.fin) return;
      const h = dureeQuart({ debut: v.debut, fin: v.fin, pause_min: Number(v.pause_min || 0) });
      const e = employes.find((x) => x.id === v.employe_id);
      b.querySelector("#q-duree").textContent = `${heures(h)}${e ? ` · coût estimé ${argent(h * Number(e.taux_horaire || 0))}` : ""}${v.fin < v.debut ? " · se termine le lendemain" : ""}`;
    };
    f.addEventListener("input", maj);
    maj();
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const v = valeursFormulaire(f);
      const ligne = {
        etablissement_id: etat.etabId,
        employe_id: v.employe_id || null,
        jour: v.jour,
        debut: v.debut,
        fin: v.fin,
        pause_min: Number(v.pause_min || 0),
        poste: v.poste.trim() || null,
        note: v.note.trim() || null,
      };
      if (v.debut === v.fin) return toast("Le début et la fin ne peuvent pas être identiques.", "erreur");
      try {
        if (existe) await q(sb.from("quarts").update(ligne).eq("id", quart.id));
        else await q(sb.from("quarts").insert(ligne));
        fermer();
        apres();
      } catch (err) { erreur(err); }
    });
    b.querySelector("[data-suppr]")?.addEventListener("click", async () => {
      try {
        await q(sb.from("quarts").delete().eq("id", quart.id));
        fermer();
        toast("Quart supprimé.");
        apres();
      } catch (err) { erreur(err); }
    });
  });
}


// ===========================================================================
// Disponibilités et congés
// ===========================================================================
const JOURS_SEM = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
const MOTIFS = { vacances: "Vacances", maladie: "Maladie", personnel: "Personnel", autre: "Autre" };
const STATUTS_C = { attente: ["En attente", "ciel"], approuve: ["Approuvé", "poste"], refuse: ["Refusé", "alerte"], annule: ["Annulé", "neutre"] };
const plageConge = (c) => c.du === c.au ? dateTexte(c.du, { weekday: "short", day: "numeric", month: "short" }) : `${dateTexte(c.du, { day: "numeric", month: "short" })} au ${dateTexte(c.au, { day: "numeric", month: "short" })}`;
const texteDispo = (d) => !d || d.statut === "dispo" ? "Disponible" : d.statut === "indispo" ? "Indisponible" : `${hTexte(d.debut)} – ${hTexte(d.fin)}`;

function formDispos(dispos) {
  return `<table class="tableau"><tbody>${JOURS_SEM.map((nom, i) => {
    const d = dispos.find((x) => x.jour_semaine === i + 1) || { statut: "dispo" };
    return `<tr data-js="${i + 1}"><td style="width:28%"><strong>${nom}</strong></td>
      <td><select class="sel-dispo" aria-label="${nom}"><option value="dispo" ${d.statut === "dispo" ? "selected" : ""}>Disponible toute la journée</option><option value="partiel" ${d.statut === "partiel" ? "selected" : ""}>Disponible de… à…</option><option value="indispo" ${d.statut === "indispo" ? "selected" : ""}>Indisponible</option></select>
      <span class="heures-dispo" ${d.statut === "partiel" ? "" : "hidden"}><input type="time" class="h-debut" value="${(d.debut || "09:00").slice(0, 5)}" aria-label="De"> à <input type="time" class="h-fin" value="${(d.fin || "17:00").slice(0, 5)}" aria-label="À"></span></td></tr>`;
  }).join("")}</tbody></table>`;
}
function brancherDispos(box) {
  box.querySelectorAll(".sel-dispo").forEach((s) => s.addEventListener("change", () => { s.parentElement.querySelector(".heures-dispo").hidden = s.value !== "partiel"; }));
}
async function sauverDispos(box, employeId, semaine) {
  const lignes = lireDispos(box, employeId).map((l) => ({ ...l, semaine: semaine || null }));
  let del = sb.from("disponibilites").delete().eq("employe_id", employeId);
  del = semaine ? del.eq("semaine", semaine) : del.is("semaine", null);
  await q(del);
  await q(sb.from("disponibilites").insert(lignes));
}
function choixSemaine(id, valeur) {
  const l0 = lundi(aujourdhui());
  const opts = [...Array(8)].map((_, i) => ajouterJours(l0, 7 * i));
  return `<div class="champ"><label for="${id}">S'applique à</label><select id="${id}"><option value="">Chaque semaine (dispos habituelles)</option>${opts.map((w) => `<option value="${w}" ${w === valeur ? "selected" : ""}>Seulement la semaine du ${dateTexte(w, { day: "numeric", month: "long" })}</option>`).join("")}</select></div>`;
}
function lireDispos(box, employeId) {
  return [...box.querySelectorAll("tr[data-js]")].map((tr) => {
    const st = tr.querySelector(".sel-dispo").value;
    return { etablissement_id: etat.etabId, employe_id: employeId, jour_semaine: Number(tr.dataset.js), statut: st,
      debut: st === "partiel" ? tr.querySelector(".h-debut").value : null, fin: st === "partiel" ? tr.querySelector(".h-fin").value : null, maj_le: new Date().toISOString() };
  });
}

async function vueDisposGestion(el) {
  const [employes, dispos, conges] = await Promise.all([
    chargerEmployes(),
    q(sb.from("disponibilites").select("*").eq("etablissement_id", etat.etabId).or(`semaine.is.null,semaine.gte.${lundi(aujourdhui())}`)),
    q(sb.from("conges").select("*").eq("etablissement_id", etat.etabId).gte("au", ajouterJours(aujourdhui(), -60)).order("du")),
  ]);
  const parId = Object.fromEntries(employes.map((e) => [e.id, e]));
  const enAttente = conges.filter((c) => c.statut === "attente");
  const autres = conges.filter((c) => c.statut !== "attente").sort((a, b) => b.du.localeCompare(a.du));
  const ligneConge = (c, actions) => {
    const e = parId[c.employe_id]; const [lib, cl] = STATUTS_C[c.statut];
    return `<tr><td><div class="personne"><span class="avatar">${e ? initiales(e.prenom, e.nom) : "?"}</span><div><div class="nom">${esc(e ? nomComplet(e) : "Ancien employé")}</div><div class="sous-titre">${esc(MOTIFS[c.motif] || "")}${c.note ? " · " + esc(c.note) : ""}</div></div></div></td>
      <td class="nowrap">${esc(plageConge(c))}${c.journee ? "" : `<div class="petit pale">${hTexte(c.debut)} – ${hTexte(c.fin)}</div>`}</td>
      <td>${actions ? `<div class="nowrap"><button class="btn btn-petit btn-ok" data-dec="approuve" data-id="${c.id}">Approuver</button> <button class="btn btn-petit" data-dec="refuse" data-id="${c.id}">Refuser</button></div>` : `<span class="pastille ${cl}">${lib}</span>`}</td></tr>`;
  };
  el.innerHTML = `
    <div class="entete-page"><div><h1>Dispos et congés</h1><p>Les employés envoient leurs disponibilités et leurs demandes de congé depuis leur compte.</p></div>
      <div class="actions"><button class="btn btn-principal" data-nouveau>${ICONES.plus}Ajouter un congé</button></div></div>
    <section class="panneau" style="margin-bottom:16px"><div class="entete-panneau"><h2>Demandes de congé</h2><span class="pastille ${enAttente.length ? "ciel" : "neutre"}">${enAttente.length} en attente</span></div>
      ${enAttente.length ? `<div class="defile"><table class="tableau"><tbody>${enAttente.map((c) => ligneConge(c, true)).join("")}</tbody></table></div>` : `<div class="vide"><strong>Aucune demande en attente.</strong>Les nouvelles demandes apparaîtront ici.</div>`}
      ${autres.length ? `<details style="margin-top:12px"><summary class="petit">Demandes traitées (${autres.length})</summary><div class="defile"><table class="tableau"><tbody>${autres.map((c) => ligneConge(c, false)).join("")}</tbody></table></div></details>` : ""}
    </section>
    <section class="panneau"><div class="entete-panneau"><h2>Disponibilités de l'équipe</h2><span class="petit pale">Clique sur un employé pour modifier</span></div>
      <div class="defile"><table class="tableau grille-dispos"><thead><tr><th>Employé</th>${JOURS_SEM.map((j) => `<th>${j.slice(0, 3)}.</th>`).join("")}</tr></thead>
      <tbody>${employes.map((e) => `<tr class="cliquable" data-emp="${e.id}"><td><div class="personne"><span class="avatar">${initiales(e.prenom, e.nom)}</span><div class="nom">${esc(nomComplet(e))}</div></div></td>${JOURS_SEM.map((_, i) => {
        const d = dispos.find((x) => x.employe_id === e.id && !x.semaine && x.jour_semaine === i + 1);
        return `<td class="dispo-${d ? d.statut : "vide"}">${d ? esc(texteDispo(d)) : "—"}</td>`;
      }).join("")}</tr>${[...new Set(dispos.filter((x) => x.employe_id === e.id && x.semaine).map((x) => x.semaine))].sort().map((w) => `<tr class="exception" data-emp="${e.id}" data-sem="${w}"><td class="petit doux" style="padding-left:54px">Semaine du ${esc(dateTexte(w, { day: "numeric", month: "short" }))}</td>${JOURS_SEM.map((_, i) => { const d = dispos.find((x) => x.employe_id === e.id && x.semaine === w && x.jour_semaine === i + 1); return `<td class="dispo-${d ? d.statut : "vide"}">${d ? esc(texteDispo(d)) : "—"}</td>`; }).join("")}</tr>`).join("")}`).join("")}</tbody></table></div>
      <p class="petit pale" style="margin:10px 0 0">« — » : l'employé n'a pas encore donné ses disponibilités. Les indisponibilités et les congés s'affichent aussi dans l'horaire.</p>
    </section>`;
  el.querySelectorAll("[data-dec]").forEach((b) => b.addEventListener("click", async () => {
    try {
      await q(sb.from("conges").update({ statut: b.dataset.dec, decide_par: etat.session.user.id, decide_le: new Date().toISOString() }).eq("id", b.dataset.id));
      toast(b.dataset.dec === "approuve" ? "Congé approuvé." : "Demande refusée."); vueDisposGestion(el);
    } catch (e) { erreur(e); }
  }));
  el.querySelectorAll("[data-emp]").forEach((tr) => tr.addEventListener("click", () => {
    const e = parId[tr.dataset.emp];
    const de = (w) => dispos.filter((x) => x.employe_id === e.id && (x.semaine || "") === (w || ""));
    ouvrirModale(`${enteteModale(`Disponibilités de ${esc(nomComplet(e))}`)}${choixSemaine("sem-d", tr.dataset.sem || "")}<div id="fd">${formDispos(de(tr.dataset.sem))}</div>
      <div class="pied-modale"><button class="btn" data-fermer>Annuler</button><button class="btn btn-principal" data-ok>Enregistrer</button></div>`, (b, fermer) => {
      brancherDispos(b);
      b.querySelector("#sem-d").addEventListener("change", (ev) => { b.querySelector("#fd").innerHTML = formDispos(de(ev.target.value)); brancherDispos(b); });
      b.querySelector("[data-ok]").addEventListener("click", async () => {
        try { await sauverDispos(b, e.id, b.querySelector("#sem-d").value); fermer(); toast("Disponibilités enregistrées."); vueDisposGestion(el); } catch (err) { erreur(err); }
      });
    });
  }));
  el.querySelector("[data-nouveau]").addEventListener("click", () => modaleConge(employes, null, () => vueDisposGestion(el)));
}

function modaleConge(employes, moi, apres) {
  const auj = aujourdhui();
  ouvrirModale(`${enteteModale(moi ? "Demander un congé" : "Ajouter un congé")}
    <form id="f-conge">
      ${moi ? "" : `<div class="champ"><label for="c-emp">Employé</label><select id="c-emp" name="employe_id" required><option value="">Choisir…</option>${employes.map((e) => `<option value="${e.id}">${esc(nomComplet(e))}</option>`).join("")}</select></div>`}
      <div class="rangee"><div class="champ"><label for="c-du">Du</label><input id="c-du" type="date" name="du" value="${auj}" required></div><div class="champ"><label for="c-au">Au</label><input id="c-au" type="date" name="au" value="${auj}" required></div></div>
      <div class="rangee"><div class="champ"><label for="c-motif">Motif</label><select id="c-motif" name="motif">${Object.entries(MOTIFS).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></div>
        <div class="champ"><label for="c-jour">Durée</label><select id="c-jour" name="journee"><option value="1">Journée complète</option><option value="0">Quelques heures</option></select></div></div>
      <div class="rangee" id="c-heures" hidden><div class="champ"><label for="c-debut">De</label><input id="c-debut" type="time" name="debut" value="09:00"></div><div class="champ"><label for="c-fin">À</label><input id="c-fin" type="time" name="fin" value="13:00"></div></div>
      <div class="champ"><label for="c-note">Message (facultatif)</label><input id="c-note" name="note" placeholder="Ex. rendez-vous, voyage…"></div>
      <div class="pied-modale"><button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn btn-principal">${moi ? "Envoyer la demande" : "Enregistrer"}</button></div>
    </form>`, (b, fermer) => {
    const f = b.querySelector("form");
    b.querySelector("#c-jour").addEventListener("change", (e) => { b.querySelector("#c-heures").hidden = e.target.value === "1"; });
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const v = valeursFormulaire(f);
      if (v.au < v.du) return toast("La date de fin est avant la date de début.", "erreur");
      const journee = v.journee === "1";
      try {
        await q(sb.from("conges").insert({ etablissement_id: etat.etabId, employe_id: moi || v.employe_id, du: v.du, au: v.au, motif: v.motif, journee, debut: journee ? null : v.debut, fin: journee ? null : v.fin, note: (v.note || "").trim() || null, statut: moi ? "attente" : "approuve", decide_par: moi ? null : etat.session.user.id, decide_le: moi ? null : new Date().toISOString() }));
        fermer(); toast(moi ? "Demande envoyée à ton gérant." : "Congé ajouté."); apres();
      } catch (err) { erreur(err); }
    });
  });
}

async function vueMesDispos(el) {
  const moi = etabCourant()?.employe_id;
  if (!moi) { el.innerHTML = `<div class="vide"><strong>Ton compte n'est pas encore relié à une fiche d'employé.</strong>Demande à ton gérant.</div>`; return; }
  const [dispos, conges] = await Promise.all([
    q(sb.from("disponibilites").select("*").eq("employe_id", moi).or(`semaine.is.null,semaine.gte.${lundi(aujourdhui())}`)),
    q(sb.from("conges").select("*").eq("employe_id", moi).order("du", { ascending: false }).limit(30)),
  ]);
  el.innerHTML = `
    <div class="entete-page"><div><h1>Dispos et congés</h1><p>Indique quand tu peux travailler et demande tes congés.</p></div>
      <div class="actions"><button class="btn btn-principal" data-conge>${ICONES.plus}Demander un congé</button></div></div>
    <div class="grille-2">
      <section class="panneau"><h2>Mes disponibilités</h2><p class="petit doux" style="margin-top:-4px">Pour chaque semaine, en général. Ton gérant les voit en préparant l'horaire.</p>
        ${choixSemaine("sem-m", "")}
        <div id="fd">${formDispos(dispos.filter((x) => !x.semaine))}</div>
        <div style="margin-top:12px"><button class="btn btn-principal" data-ok>Enregistrer mes disponibilités</button></div></section>
      <section class="panneau"><h2>Mes demandes de congé</h2>
        ${conges.length ? `<table class="tableau"><tbody>${conges.map((c) => { const [lib, cl] = STATUTS_C[c.statut]; return `<tr><td><strong>${esc(plageConge(c))}</strong><div class="petit pale">${esc(MOTIFS[c.motif])}${c.journee ? "" : ` · ${hTexte(c.debut)} – ${hTexte(c.fin)}`}${c.note ? " · " + esc(c.note) : ""}</div></td><td class="d"><span class="pastille ${cl}">${lib}</span>${c.statut === "attente" ? ` <button class="lien-btn petit" data-annuler="${c.id}">Annuler</button>` : ""}</td></tr>`; }).join("")}</tbody></table>`
          : `<div class="vide"><strong>Aucune demande.</strong>Clique sur « Demander un congé » pour en envoyer une.</div>`}
      </section>
    </div>`;
  brancherDispos(el);
  el.querySelector("#sem-m").addEventListener("change", (ev) => { el.querySelector("#fd").innerHTML = formDispos(dispos.filter((x) => (x.semaine || "") === ev.target.value)); brancherDispos(el); });
  el.querySelector("[data-ok]").addEventListener("click", async () => {
    try { await sauverDispos(el, moi, el.querySelector("#sem-m").value); toast("Disponibilités enregistrées."); vueMesDispos(el); } catch (e) { erreur(e); }
  });
  el.querySelector("[data-conge]").addEventListener("click", () => modaleConge([], moi, () => vueMesDispos(el)));
  el.querySelectorAll("[data-annuler]").forEach((b) => b.addEventListener("click", async () => {
    try { await q(sb.from("conges").update({ statut: "annule" }).eq("id", b.dataset.annuler)); toast("Demande annulée."); vueMesDispos(el); } catch (e) { erreur(e); }
  }));
}

// ===========================================================================
// Gestion — Feuilles de temps
// ===========================================================================

async function vueTemps(el) {
  const p = params();
  const { du, au } = periodeDe(p.p || aujourdhui());
  const tz = fuseau();
  const [rapport, pointages, employes] = await Promise.all([
    q(sb.rpc("rapport_paie", { p_etab: etat.etabId, p_du: du, p_au: au })),
    q(sb.from("pointages").select("id, employe_id, debut, fin, pause_min, pause_debut, source, note, modifie_le, approuve")
      .eq("etablissement_id", etat.etabId).gte("debut", versUtc(du, "00:00", tz)).lt("debut", versUtc(ajouterJours(au, 1), "00:00", tz)).order("debut")),
    chargerEmployes(true),
  ]);
  const parId = Object.fromEntries(employes.map((e) => [e.id, e]));
  const ouvert = new Set((p.ouvert || "").split(",").filter(Boolean));
  // Photos et distances des pointages affichés
  const idsVisibles = pointages.filter((x) => ouvert.has(x.employe_id)).map((x) => x.id);
  const photos = idsVisibles.length
    ? Object.fromEntries((await q(sb.rpc("pointages_avec_photo", { p_ids: idsVisibles }))).map((r) => [r.pointage_id, r]))
    : {};
  const rayon = etat.etab.latitude != null ? etat.etab.rayon_m : null;
  const tot = rapport.reduce((a, r) => ({
    reg: a.reg + Number(r.heures_reg), sup: a.sup + Number(r.heures_sup), tot: a.tot + Number(r.heures_total), brut: a.brut + Number(r.brut),
  }), { reg: 0, sup: 0, tot: 0, brut: 0 });
  const nbOuverts = pointages.filter((x) => !x.fin).length;
  const maintenant = Date.now();

  const lignesDetail = (empId) => pointages.filter((x) => x.employe_id === empId).map((x) => {
    const longue = !x.fin && (maintenant - new Date(x.debut).getTime()) / 3600000 > 14;
    const etatP = !x.fin ? (longue ? `<span class="pastille alerte">Sortie manquante</span>` : `<span class="pastille poste">En cours</span>`)
      : x.source === "manuel" || x.modifie_le ? `<span class="pastille neutre">Corrigé</span>` : "";
    const btnAppr = x.fin ? `<button class="btn btn-petit ${x.approuve ? "btn-ok" : ""}" data-appr="${x.id}" data-v="${x.approuve ? 0 : 1}">${x.approuve ? "✓ Approuvé" : "Approuver"}</button>` : "";
    const sortie = x.fin ? `${hTexte(heureDe(x.fin))}${jourDe(x.fin) !== jourDe(x.debut) ? " (lendemain)" : ""}` : "—";
    const ph = photos[x.id];
    const loin = ph && rayon != null && ph.distance_max > rayon;
    const btnPhotos = ph ? `<button class="btn btn-petit${loin ? " btn-alerte" : ""}" data-photos="${x.id}" title="${loin ? `Pointé à ${ph.distance_max} m du restaurant` : "Voir les photos du pointage"}" aria-label="Photos du pointage">${ICONES.photo}${ph.nb_photos || ""}</button> ` : "";
    return `<tr class="sous ligne-pt"><td style="padding-left:54px">${esc(dateTexte(jourDe(x.debut)))}</td><td class="num">${hTexte(heureDe(x.debut))}</td><td class="num">${sortie}</td>
      <td class="num">${x.pause_min ? `${x.pause_min} min` : "—"}</td><td class="d num">${x.fin ? heures(heuresPointage(x)) : "—"}</td><td>${etatP}</td>
      <td class="d nowrap">${btnAppr}${btnPhotos}<button class="btn btn-petit" data-modif="${x.id}">Modifier</button></td></tr>`;
  }).join("");

  const aApprouver = pointages.filter((x) => x.fin && !x.approuve);
  const stat = (id) => { const l = pointages.filter((x) => x.employe_id === id && x.fin); const a = l.filter((x) => x.approuve).length; return l.length ? (a === l.length ? `<span class="pastille poste">Tout approuvé</span>` : `<span class="pastille ciel">${l.length - a} à approuver</span>`) : ""; };
  const lignes = rapport.map((r) => {
    const deplie = ouvert.has(r.employe_id);
    return `<tr class="cliquable" data-emp="${r.employe_id}" aria-expanded="${deplie}">
      <td><div class="personne"><span class="avatar">${initiales(r.prenom, r.nom)}</span><div><div class="nom">${esc(`${r.prenom} ${r.nom}`)}</div><div class="sous-titre">${stat(r.employe_id)} ${esc(r.poste || "")}${r.quarts_ouverts ? ` · <span style="color:var(--framboise)">${r.quarts_ouverts} sans sortie</span>` : ""}</div></div></div></td>
      <td class="d num">${r.nb_quarts}</td><td class="d num">${heures(r.heures_reg)}</td><td class="d num">${Number(r.heures_sup) > 0 ? `<strong>${heures(r.heures_sup)}</strong>` : heures(0)}</td>
      <td class="d num">${heures(r.heures_total)}</td><td class="d num">${argent(r.taux)}</td><td class="d num"><strong>${argent(r.brut)}</strong></td></tr>
      ${deplie ? `<tr class="detail"><td colspan="7" style="padding:0"><table class="tableau"><thead><tr><th style="padding-left:54px">Jour</th><th>Entrée</th><th>Sortie</th><th>Pause</th><th class="d">Heures</th><th>État</th><th></th></tr></thead><tbody>${lignesDetail(r.employe_id)}</tbody></table></td></tr>` : ""}`;
  }).join("");

  el.innerHTML = `
    <div class="entete-page">
      <div><h1>Feuilles de temps</h1><p>Période de paie du ${plageTexte(du, au)}</p></div>
      <div class="actions">
        <div class="periode"><button class="btn btn-icone" data-per="-14" aria-label="Période précédente">${ICONES.gauche}</button><span>${dateTexte(du, { day: "numeric", month: "short" })} – ${dateTexte(au, { day: "numeric", month: "short" })}</span><button class="btn btn-icone" data-per="14" aria-label="Période suivante">${ICONES.droite}</button></div>
        <button class="btn" data-ajout>${ICONES.plus}Ajouter un pointage</button>
        <button class="btn" data-appr-tout ${aApprouver.length ? "" : "disabled"}>${aApprouver.length ? `Approuver les ${aApprouver.length} pointages` : "Tout est approuvé"}</button>
        <button class="btn btn-principal" data-export ${rapport.length ? "" : "disabled"}>${ICONES.telecharger}Exporter pour le comptable</button>
      </div>
    </div>
    ${aApprouver.length ? `<div class="annonce" style="margin-bottom:16px"><div class="meta">Pointages à vérifier</div>${aApprouver.length} pointage${aApprouver.length > 1 ? "s attendent" : " attend"} ton approbation. Ouvre un employé pour vérifier ses heures, ou approuve tout d'un coup.</div>` : ""}
    ${nbOuverts ? `<div class="annonce" style="margin-bottom:16px"><div class="meta">À vérifier avant d'exporter</div>${nbOuverts} pointage${nbOuverts > 1 ? "s n'ont" : " n'a"} pas de sortie. Ces quarts ne sont pas comptés dans la paie tant qu'ils ne sont pas corrigés.</div>` : ""}
    <div class="chiffres" style="margin-bottom:16px">
      <div class="chiffre"><div class="libelle">Heures régulières</div><div class="valeur">${heures(tot.reg)}</div></div>
      <div class="chiffre"><div class="libelle">Heures supplémentaires</div><div class="valeur">${heures(tot.sup)}</div><div class="detail">Au-delà de ${nombre(etat.etab.seuil_heures_sup, 0)} h par semaine, à 150 %</div></div>
      <div class="chiffre"><div class="libelle">Salaires bruts estimés</div><div class="valeur">${argent(tot.brut)}</div><div class="detail">Avant déductions et charges</div></div>
    </div>
    <section class="panneau">
      ${rapport.length ? `<div class="defile"><table class="tableau">
        <thead><tr><th>Employé</th><th class="d">Quarts</th><th class="d">Rég.</th><th class="d">Sup.</th><th class="d">Total</th><th class="d">Taux</th><th class="d">Brut estimé</th></tr></thead>
        <tbody>${lignes}</tbody>
        <tfoot><tr><td>Total</td><td></td><td class="d num">${heures(tot.reg)}</td><td class="d num">${heures(tot.sup)}</td><td class="d num">${heures(tot.tot)}</td><td></td><td class="d num">${argent(tot.brut)}</td></tr></tfoot>
      </table></div>
      <p class="petit pale" style="margin:12px 0 0">Clique sur un employé pour voir et corriger ses pointages. Chaque correction est conservée au journal.</p>
      <button class="lien-btn petit" data-export-detail>Exporter aussi le détail des pointages</button>`
      : `<div class="vide"><strong>Aucun pointage pour cette période.</strong>Les heures apparaissent ici dès que l'équipe pointe sur la borne.</div>`}
    </section>`;

  el.querySelectorAll("[data-per]").forEach((b) => b.addEventListener("click", () => aller("temps", { p: ajouterJours(du, Number(b.dataset.per)) })));
  el.querySelectorAll("[data-emp]").forEach((tr) => tr.addEventListener("click", () => {
    const id = tr.dataset.emp;
    ouvert.has(id) ? ouvert.delete(id) : ouvert.add(id);
    history.replaceState(null, "", `#/temps?${new URLSearchParams({ p: du, ouvert: [...ouvert].join(",") })}`);
    vueTemps(el);
  }));
  const approuver = async (ids, v) => {
    await q(sb.from("pointages").update({ approuve: v, approuve_par: v ? etat.session.user.id : null, approuve_le: v ? new Date().toISOString() : null }).in("id", ids));
  };
  el.querySelectorAll("[data-appr]").forEach((b) => b.addEventListener("click", async (e) => {
    e.stopPropagation();
    try { await approuver([b.dataset.appr], b.dataset.v === "1"); vueTemps(el); } catch (err) { erreur(err); }
  }));
  el.querySelector("[data-appr-tout]")?.addEventListener("click", async () => {
    if (!(await confirmer("Approuver les pointages", `${aApprouver.length} pointage${aApprouver.length > 1 ? "s" : ""} de la période seront marqués comme vérifiés. Une correction ultérieure retire l'approbation.`, "Approuver"))) return;
    try { await approuver(aApprouver.map((x) => x.id), true); toast("Pointages approuvés."); vueTemps(el); } catch (err) { erreur(err); }
  });
  el.querySelectorAll("[data-modif]").forEach((b) => b.addEventListener("click", (e) => {
    e.stopPropagation();
    modalePointage(pointages.find((x) => x.id === b.dataset.modif), employes, () => vueTemps(el));
  }));
  el.querySelectorAll("[data-photos]").forEach((b) => b.addEventListener("click", (e) => {
    e.stopPropagation();
    const x = pointages.find((y) => y.id === b.dataset.photos);
    modalePhotos(x, parId[x.employe_id]);
  }));
  el.querySelector("[data-ajout]").addEventListener("click", () => modalePointage({ debut: null }, employes.filter((e) => e.actif), () => vueTemps(el)));
  el.querySelector("[data-export]")?.addEventListener("click", () => {
    const lignesCsv = [["Établissement", etat.etab.nom], ["Période", `${du} au ${au}`], [],
      ["Employé", "Poste", "Taux horaire", "Heures régulières", "Heures supplémentaires", "Total heures", "Salaire brut estimé", "Quarts"]];
    rapport.forEach((r) => lignesCsv.push([`${r.prenom} ${r.nom}`.trim(), r.poste || "", Number(r.taux), Number(r.heures_reg), Number(r.heures_sup), Number(r.heures_total), Number(r.brut), r.nb_quarts]));
    lignesCsv.push(["Total", "", "", tot.reg, tot.sup, tot.tot, tot.brut, ""]);
    telecharger(`paie-${slug(etat.etab.nom)}-${du}-au-${au}.csv`, csv(lignesCsv));
  });
  el.querySelector("[data-export-detail]")?.addEventListener("click", () => {
    const l = [["Employé", "Date", "Entrée", "Sortie", "Pause (min)", "Heures", "Source"]];
    pointages.forEach((x) => {
      const e = parId[x.employe_id];
      l.push([e ? nomComplet(e) : "", jourDe(x.debut), heureDe(x.debut), x.fin ? heureDe(x.fin) : "", x.pause_min || 0, x.fin ? heuresPointage(x) : "", x.source === "manuel" || x.modifie_le ? "Corrigé" : "Borne"]);
    });
    telecharger(`pointages-${slug(etat.etab.nom)}-${du}-au-${au}.csv`, csv(l));
  });
}

async function modalePhotos(pt, emp) {
  const libelles = { entrer: "Arrivée", pause: "Début de pause", retour: "Retour de pause", sortir: "Départ" };
  ouvrirModale(`${enteteModale(`Pointage de ${esc(emp ? nomComplet(emp) : "")}`)}<p class="doux" style="margin-top:-6px">${esc(dateTexte(jourDe(pt.debut), { weekday: "long", day: "numeric", month: "long" }))}</p><div class="galerie" id="g-photos"><div class="vide">Chargement…</div></div>`);
  try {
    const ev = await q(sb.rpc("pointage_evenements", { p_pointage: pt.id }));
    const rayon = etat.etab.latitude != null ? etat.etab.rayon_m : null;
    const g = document.getElementById("g-photos");
    if (!g) return;
    g.innerHTML = ev.length ? ev.map((x) => `<figure class="${rayon != null && x.distance_m > rayon ? "loin" : ""}">
        ${x.photo ? `<img src="${x.photo}" alt="Photo : ${esc(libelles[x.action] || x.action)}">` : `<div class="sans-photo">Sans photo</div>`}
        <figcaption><div><strong>${esc(libelles[x.action] || x.action)}</strong> · <span class="num">${hTexte(heureDe(x.le))}</span></div>
        <span class="petit ${rayon != null && x.distance_m > rayon ? "rouge" : "pale"}">${x.distance_m != null ? `${ICONES.lieu}à ${x.distance_m} m${x.precision_m ? ` (± ${x.precision_m} m)` : ""}` : "Position non reçue"}</span></figcaption>
      </figure>`).join("")
      : `<div class="vide"><strong>Aucune photo pour ce pointage.</strong>Il a été saisi à la main ou avant l'activation des photos.</div>`;
  } catch (e) { erreur(e); }
}

function slug(s) {
  return String(s || "cielo").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function modalePointage(pt, employes, apres) {
  const existe = Boolean(pt.id);
  const jour = pt.debut ? jourDe(pt.debut) : aujourdhui();
  ouvrirModale(`
    ${enteteModale(existe ? "Corriger le pointage" : "Ajouter un pointage")}
    <form id="f-pt">
      <div class="champ"><label for="p-emp">Employé</label><select id="p-emp" name="employe_id" ${existe ? "disabled" : ""} required>
        ${existe ? "" : `<option value="">Choisir…</option>`}
        ${employes.map((e) => `<option value="${e.id}" ${e.id === pt.employe_id ? "selected" : ""}>${esc(nomComplet(e))}</option>`).join("")}</select></div>
      <div class="rangee">
        <div class="champ"><label for="p-jour">Jour d'entrée</label><input id="p-jour" type="date" name="jour" value="${jour}" required></div>
        <div class="champ"><label for="p-debut">Entrée</label><input id="p-debut" type="time" name="debut" value="${pt.debut ? heureDe(pt.debut) : "09:00"}" required></div>
        <div class="champ"><label for="p-fin">Sortie</label><input id="p-fin" type="time" name="fin" value="${pt.fin ? heureDe(pt.fin) : ""}"></div>
      </div>
      <div class="rangee">
        <div class="champ"><label for="p-pause">Pause (min)</label><input id="p-pause" type="number" min="0" step="1" name="pause_min" value="${pt.pause_min || 0}"></div>
        <div class="champ"><label for="p-note">Raison de la correction</label><input id="p-note" name="note" value="${esc(pt.note || "")}" placeholder="Ex. oubli de pointer la sortie"></div>
      </div>
      <p class="petit doux" id="p-duree"></p>
      <div class="pied-modale">
        ${existe ? `<button type="button" class="btn btn-danger gauche" data-suppr>Supprimer</button>` : ""}
        <button type="button" class="btn" data-fermer>Annuler</button>
        <button type="submit" class="btn btn-principal">Enregistrer</button>
      </div>
    </form>`, (b, fermer) => {
    const f = b.querySelector("form");
    const calcul = () => {
      const v = valeursFormulaire(f);
      if (!v.jour || !v.debut) return null;
      const debut = versUtc(v.jour, v.debut);
      let fin = null;
      if (v.fin) {
        fin = versUtc(v.fin <= v.debut ? ajouterJours(v.jour, 1) : v.jour, v.fin);
      }
      return { debut, fin, pause_min: Math.max(0, Number(v.pause_min || 0)), note: (v.note || "").trim() || null, employe_id: v.employe_id || pt.employe_id };
    };
    const maj = () => {
      const c = calcul();
      b.querySelector("#p-duree").textContent = c?.fin ? `${heures(heuresPointage(c))}${jourDe(c.fin) !== jourDe(c.debut) ? " · sortie le lendemain" : ""}` : "Sans heure de sortie, le quart reste « en cours ».";
    };
    f.addEventListener("input", maj);
    maj();
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const c = calcul();
      if (!c?.employe_id) return toast("Choisis un employé.", "erreur");
      try {
        const ligne = { debut: c.debut, fin: c.fin, pause_min: c.pause_min, note: c.note, pause_debut: c.fin ? null : pt.pause_debut ?? null };
        if (existe) await q(sb.from("pointages").update(ligne).eq("id", pt.id));
        else await q(sb.from("pointages").insert({ ...ligne, etablissement_id: etat.etabId, employe_id: c.employe_id }));
        fermer();
        toast("Pointage enregistré.");
        apres();
      } catch (err) {
        erreur(/pointages_un_ouvert/.test(err.message) ? new Error("Cet employé a déjà un quart en cours. Ajoute une heure de sortie.") : err);
      }
    });
    b.querySelector("[data-suppr]")?.addEventListener("click", async () => {
      if (!(await confirmer("Supprimer le pointage", "Ce pointage sera retiré de la paie. La suppression reste inscrite au journal.", "Supprimer", true))) return;
      try {
        await q(sb.from("pointages").delete().eq("id", pt.id));
        toast("Pointage supprimé.");
        apres();
      } catch (err) { erreur(err); }
    });
  });
}

// ===========================================================================
// Gestion — Ventes et main-d'œuvre
// ===========================================================================

function graphique(rapport) {
  const L = 720, H = 240, g = 62, b = 32, h = H - b - 14;
  const max = Math.max(1, ...rapport.map((r) => Math.max(Number(r.ventes || 0), Number(r.cout_reel || 0))));
  const pas = (L - g) / rapport.length;
  const lb = Math.min(28, pas / 3.2);
  const y = (v) => 14 + h - (v / max) * h;
  const graduations = [0, 0.5, 1].map((t) => {
    const v = max * t;
    return `<line x1="${g}" x2="${L}" y1="${y(v)}" y2="${y(v)}" stroke="var(--ligne)" /><text x="${g - 6}" y="${y(v) + 4}" text-anchor="end">${Math.round(v).toLocaleString("fr-CA")} $</text>`;
  }).join("");
  const barres = rapport.map((r, i) => {
    const x = g + i * pas + pas / 2;
    const v = Number(r.ventes || 0), c = Number(r.cout_reel || 0);
    return `<rect x="${x - lb - 2}" y="${y(v)}" width="${lb}" height="${Math.max(0, 14 + h - y(v))}" rx="3" fill="var(--ciel)"><title>Ventes ${argent(r.ventes)}</title></rect>
      <rect x="${x + 2}" y="${y(c)}" width="${lb}" height="${Math.max(0, 14 + h - y(c))}" rx="3" fill="var(--marine)"><title>Main-d'œuvre ${argent(c)}</title></rect>
      ${r.pct_reel !== null ? `<text class="lbl-pct" x="${x}" y="${Math.min(y(v), y(c)) - 6}" text-anchor="middle" fill="var(--encre)">${nombre(r.pct_reel, 0)} %</text>` : ""}
      <text x="${x}" y="${H - 10}" text-anchor="middle">${dateTexte(r.jour, { weekday: "short", day: "numeric" })}</text>`;
  }).join("");
  return `<svg class="graphique" viewBox="0 0 ${L} ${H}" role="img" aria-label="Ventes et coût de main-d'œuvre par jour">${graduations}${barres}</svg>
    <div class="legende"><span><i style="background:var(--ciel)"></i>Ventes</span><span><i style="background:var(--marine)"></i>Main-d'œuvre (salaires bruts)</span><span>Le pourcentage au-dessus de chaque jour = main-d'œuvre ÷ ventes</span></div>`;
}

async function vueVentes(el) {
  const p = params();
  const lun = lundi(p.s || aujourdhui());
  const dim = ajouterJours(lun, 6);
  const [rapport, cles] = await Promise.all([
    q(sb.rpc("rapport_journalier", { p_etab: etat.etabId, p_du: lun, p_au: dim })),
    q(sb.from("etablissements_cles").select("cle_ventes_creee_le").eq("etablissement_id", etat.etabId).maybeSingle()),
  ]);
  const t = rapport.reduce((a, r) => ({
    ventes: a.ventes + Number(r.ventes || 0),
    cout: a.cout + (r.ventes !== null ? Number(r.cout_reel || 0) : 0),
    prevu: a.prevu + (r.ventes !== null ? Number(r.cout_prevu || 0) : 0),
    coutTotal: a.coutTotal + Number(r.cout_reel || 0),
  }), { ventes: 0, cout: 0, prevu: 0, coutTotal: 0 });
  const pct = t.ventes > 0 ? (t.cout / t.ventes) * 100 : null;
  const pctP = t.ventes > 0 ? (t.prevu / t.ventes) * 100 : null;
  const sourceTxt = { manuel: "Saisie", import: "Import", myr: "MYR" };

  el.innerHTML = `
    <div class="entete-page">
      <div><h1>Ventes et main-d'œuvre</h1><p>${plageTexte(lun, dim)}</p></div>
      <div class="actions">
        <div class="periode"><button class="btn btn-icone" data-sem="-7" aria-label="Semaine précédente">${ICONES.gauche}</button><span>Semaine du ${dateTexte(lun, { day: "numeric", month: "long" })}</span><button class="btn btn-icone" data-sem="7" aria-label="Semaine suivante">${ICONES.droite}</button></div>
        ${(() => { const j = aujourdhui() >= lun && aujourdhui() <= dim ? aujourdhui() : dim; const r = rapport.find((x) => x.jour === j) || {}; return `<button class="btn btn-principal" data-saisir="${j}" data-montant="${r.ventes ?? ""}" data-source="${r.ventes_source || ""}">Saisir les ventes d'un jour</button>`; })()}
      </div>
    </div>
    <div class="chiffres" style="margin-bottom:16px">
      <div class="chiffre"><div class="libelle">Ventes de la semaine</div><div class="valeur">${argent(t.ventes)}</div></div>
      <div class="chiffre"><div class="libelle">Main-d'œuvre réelle</div><div class="valeur">${argent(t.coutTotal)}</div><div class="detail">Salaires bruts des heures pointées</div></div>
      <div class="chiffre"><div class="libelle">% main-d'œuvre réel</div><div class="valeur pct ${classePct(pct)}">${pctTexte(pct)}</div><div class="detail">Jours avec ventes seulement</div></div>
      <div class="chiffre"><div class="libelle">% prévu à l'horaire</div><div class="valeur pct ${classePct(pctP)}">${pctTexte(pctP)}</div></div>
    </div>
    <section class="panneau">${graphique(rapport)}</section>
    <section class="panneau">
      <div class="defile"><table class="tableau">
        <thead><tr><th>Jour</th><th class="d">Ventes</th><th>Source</th><th class="d">Heures</th><th class="d">Coût réel</th><th class="d">% réel</th><th class="d">Coût prévu</th><th class="d">% prévu</th><th></th></tr></thead>
        <tbody>${rapport.map((r) => `<tr>
          <td>${esc(dateTexte(r.jour, { weekday: "long", day: "numeric", month: "short" }))}</td>
          <td class="d num">${r.ventes !== null ? argent(r.ventes) : "—"}</td><td>${r.ventes_source ? `<span class="pastille neutre">${sourceTxt[r.ventes_source] || r.ventes_source}</span>` : ""}</td>
          <td class="d num">${heures(r.heures_reelles)}</td><td class="d num">${argent(r.cout_reel)}</td><td class="d"><span class="pct ${classePct(r.pct_reel)}">${pctTexte(r.pct_reel)}</span></td>
          <td class="d num">${argent(r.cout_prevu)}</td><td class="d"><span class="pct ${classePct(r.pct_prevu)}">${pctTexte(r.pct_prevu)}</span></td>
          <td class="d"><button class="btn btn-petit" data-saisir="${r.jour}" data-montant="${r.ventes ?? ""}" data-source="${r.ventes_source || ""}">${r.ventes !== null ? "Modifier" : "Saisir"}</button></td></tr>`).join("")}</tbody>
      </table></div>
    </section>
    <div class="grille-2" style="margin-top:16px">
      <section class="panneau">
        <h2>Importer un rapport de ventes</h2>
        <p class="doux">Exporte le rapport de ventes de MYR (fichier CSV), puis dépose-le ici. Les ventes sont additionnées par jour ; un jour déjà présent est remplacé.</p>
        <div class="champ"><label for="f-csv">Fichier CSV</label><input id="f-csv" type="file" accept=".csv,text/csv,.txt"></div>
        <div id="apercu-import"></div>
      </section>
      <section class="panneau">
        <h2>Connexion automatique du point de vente</h2>
        <p class="doux">Quand MYR (ou un autre point de vente) offrira une API, il pourra envoyer les ventes ici automatiquement.</p>
        <p class="petit">Adresse de réception :</p>
        <div class="code">${esc(`${CFG.supabaseUrl}/functions/v1/ventes-myr`)}</div>
        <p class="petit" style="margin-top:10px">${cles?.cle_ventes_creee_le ? `Clé active depuis le ${esc(dateTexte(jourDe(cles.cle_ventes_creee_le), { day: "numeric", month: "long", year: "numeric" }))}.` : "Aucune clé générée pour l'instant."}</p>
        <button class="btn" data-cle>${cles?.cle_ventes_creee_le ? "Générer une nouvelle clé" : "Générer une clé API"}</button>
      </section>
    </div>`;

  el.querySelectorAll("[data-sem]").forEach((b) => b.addEventListener("click", () => aller("ventes", { s: ajouterJours(lun, Number(b.dataset.sem)) })));
  el.querySelectorAll("[data-saisir]").forEach((b) => b.addEventListener("click", () => modaleVente(b.dataset.saisir, b.dataset.montant, b.dataset.source, () => vueVentes(el))));
  el.querySelector("#f-csv").addEventListener("change", (e) => preparerImport(e.target.files[0], el.querySelector("#apercu-import"), () => vueVentes(el)));
  el.querySelector("[data-cle]").addEventListener("click", async () => {
    if (cles?.cle_ventes_creee_le && !(await confirmer("Nouvelle clé API", "L'ancienne clé cessera de fonctionner immédiatement.", "Générer"))) return;
    try {
      const cle = await q(sb.rpc("generer_cle_ventes", { p_etab: etat.etabId }));
      const exemple = `POST ${CFG.supabaseUrl}/functions/v1/ventes-myr\nx-api-key: ${cle}\nContent-Type: application/json\n\n{ "ventes": [\n  { "date": "2026-10-27", "heure": 12, "montant": 410.00 },\n  { "date": "2026-10-27", "heure": 13, "montant": 385.50 }\n] }`;
      ouvrirModale(`${enteteModale("Clé API des ventes")}
        <p>Copie cette clé maintenant : elle ne sera plus affichée. Transmets-la seulement au fournisseur du point de vente.</p>
        <div class="secret" style="font-size:14px;word-break:break-all">${esc(cle)}</div>
        <p class="petit" style="margin-top:14px">Exemple d'envoi pour le fournisseur :</p>
        <div class="code">${esc(exemple)}</div>
        <div class="pied-modale"><button class="btn" data-copier-ex>${ICONES.copier}Copier l'exemple</button><button class="btn btn-principal" data-copier-cle>${ICONES.copier}Copier la clé</button></div>`,
      (b) => {
        b.querySelector("[data-copier-cle]").addEventListener("click", () => copier(cle));
        b.querySelector("[data-copier-ex]").addEventListener("click", () => copier(exemple));
      });
      vueVentes(el);
    } catch (e) { erreur(e); }
  });
}

function modaleVente(jour, montant, source, apres) {
  ouvrirModale(`
    ${enteteModale("Ventes du jour")}
    <form>
      <div class="rangee">
        <div class="champ"><label for="v-jour">Jour</label><input id="v-jour" type="date" name="jour" value="${jour}" required></div>
        <div class="champ"><label for="v-montant">Ventes nettes ($)</label><input id="v-montant" type="text" inputmode="decimal" name="montant" value="${montant ? String(montant).replace(".", ",") : ""}" placeholder="Ex. 2 396,10" required></div>
      </div>
      <p class="petit doux">Inscris le total des ventes avant taxes et pourboires, tel qu'il apparaît dans le rapport de fin de journée de MYR.</p>
      <div class="pied-modale">
        ${source === "manuel" || source === "import" ? `<button type="button" class="btn btn-danger gauche" data-effacer>Effacer</button>` : ""}
        <button type="button" class="btn" data-fermer>Annuler</button>
        <button type="submit" class="btn btn-principal">Enregistrer</button>
      </div>
    </form>`, (b, fermer) => {
    const f = b.querySelector("form");
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const v = valeursFormulaire(f);
      const m = lireMontant(v.montant);
      if (m === null) return toast("Montant invalide.", "erreur");
      try {
        await q(sb.from("ventes_jour").upsert({ etablissement_id: etat.etabId, jour: v.jour, montant: m, source: "manuel", maj_le: new Date().toISOString() }, { onConflict: "etablissement_id,jour" }));
        fermer();
        toast("Ventes enregistrées.");
        apres();
      } catch (err) { erreur(err); }
    });
    b.querySelector("[data-effacer]")?.addEventListener("click", async () => {
      try {
        await q(sb.from("ventes_jour").delete().eq("etablissement_id", etat.etabId).eq("jour", jour));
        fermer();
        apres();
      } catch (err) { erreur(err); }
    });
  });
}

function lireMontant(s) {
  if (s === null || s === undefined) return null;
  let t = String(s).replace(/[\s $€]/g, "").replace(/CAD/i, "");
  if (!t) return null;
  const neg = /^\(.*\)$/.test(t) || t.startsWith("-");
  t = t.replace(/[()\-]/g, "");
  if (t.includes(",") && t.includes(".")) {
    t = t.lastIndexOf(",") > t.lastIndexOf(".") ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
  } else if (t.includes(",")) {
    t = /,\d{1,2}$/.test(t) ? t.replace(",", ".") : t.replace(/,/g, "");
  }
  const n = Number(t);
  return Number.isFinite(n) ? (neg ? -n : n) : null;
}
function lireDate(s) {
  const t = String(s || "").trim();
  let m = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  if (m) {
    // Format québécois par défaut : JJ/MM/AAAA (MM/JJ si le jour dépasse 12)
    let [, a, b2, an] = m;
    let jj = Number(a), mm = Number(b2);
    if (mm > 12 && jj <= 12) [jj, mm] = [mm, jj];
    return `${an}-${String(mm).padStart(2, "0")}-${String(jj).padStart(2, "0")}`;
  }
  return null;
}
function lireCsv(texte) {
  const premiere = texte.split(/\r?\n/)[0] || "";
  const sep = [";", "\t", ","].map((c) => [c, premiere.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
  const lignes = [];
  let ligne = [], champ = "", guillemets = false;
  for (let i = 0; i < texte.length; i++) {
    const c = texte[i];
    if (guillemets) {
      if (c === '"' && texte[i + 1] === '"') { champ += '"'; i++; }
      else if (c === '"') guillemets = false;
      else champ += c;
    } else if (c === '"') guillemets = true;
    else if (c === sep) { ligne.push(champ); champ = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && texte[i + 1] === "\n") i++;
      ligne.push(champ); champ = "";
      if (ligne.some((x) => x.trim() !== "")) lignes.push(ligne);
      ligne = [];
    } else champ += c;
  }
  ligne.push(champ);
  if (ligne.some((x) => x.trim() !== "")) lignes.push(ligne);
  return lignes.map((l) => l.map((x) => x.replace(/^﻿/, "").trim()));
}

async function preparerImport(fichier, zone, apres) {
  if (!fichier) return;
  const lignes = lireCsv(await fichier.text());
  if (lignes.length < 2) {
    zone.innerHTML = `<div class="message-erreur">Ce fichier ne contient pas de lignes de données.</div>`;
    return;
  }
  const entetes = lignes[0];
  const devineDate = entetes.findIndex((h) => /date|jour|day/i.test(h));
  const prefs = [/ventes? nettes|net sales|net/i, /sous-total|subtotal/i, /total|ventes|sales|montant|amount/i];
  let devineMontant = -1;
  for (const r of prefs) { devineMontant = entetes.findIndex((h, i) => i !== devineDate && r.test(h)); if (devineMontant >= 0) break; }
  const options = (sel) => entetes.map((h, i) => `<option value="${i}" ${i === sel ? "selected" : ""}>${esc(h || `Colonne ${i + 1}`)}</option>`).join("");
  zone.innerHTML = `
    <div class="rangee">
      <div class="champ"><label for="i-date">Colonne de la date</label><select id="i-date">${options(devineDate)}</select></div>
      <div class="champ"><label for="i-mont">Colonne du montant</label><select id="i-mont">${options(devineMontant)}</select></div>
    </div>
    <div id="i-res"></div>`;
  const calcul = () => {
    const iD = Number(zone.querySelector("#i-date").value), iM = Number(zone.querySelector("#i-mont").value);
    const parJour = new Map();
    let ignorees = 0;
    lignes.slice(1).forEach((l) => {
      const d = lireDate(l[iD]), m = lireMontant(l[iM]);
      if (!d || m === null) { ignorees++; return; }
      parJour.set(d, (parJour.get(d) || 0) + m);
    });
    return { jours: [...parJour.entries()].sort(), ignorees };
  };
  const afficher = () => {
    const { jours, ignorees } = calcul();
    zone.querySelector("#i-res").innerHTML = jours.length
      ? `<table class="tableau"><thead><tr><th>Jour</th><th class="d">Ventes</th></tr></thead><tbody>${jours.slice(0, 8).map(([d, m]) => `<tr><td>${esc(dateTexte(d))}</td><td class="d num">${argent(m)}</td></tr>`).join("")}</tbody></table>
         <p class="petit doux">${jours.length} jour${jours.length > 1 ? "s" : ""} trouvé${jours.length > 1 ? "s" : ""}${jours.length > 8 ? " (8 premiers affichés)" : ""}${ignorees ? ` · ${ignorees} ligne${ignorees > 1 ? "s" : ""} ignorée${ignorees > 1 ? "s" : ""} (total, ligne vide ou date illisible)` : ""}.</p>
         <button class="btn btn-principal" data-importer>Importer ${jours.length} jour${jours.length > 1 ? "s" : ""}</button>`
      : `<div class="message-erreur">Aucune date ou aucun montant reconnu avec ces colonnes. Choisis d'autres colonnes.</div>`;
    zone.querySelector("[data-importer]")?.addEventListener("click", async () => {
      try {
        const maintenant = new Date().toISOString();
        await q(sb.from("ventes_jour").upsert(
          jours.map(([jour, montant]) => ({ etablissement_id: etat.etabId, jour, montant: Math.round(montant * 100) / 100, source: "import", maj_le: maintenant })),
          { onConflict: "etablissement_id,jour" },
        ));
        toast(`${jours.length} jour${jours.length > 1 ? "s" : ""} de ventes importé${jours.length > 1 ? "s" : ""}.`);
        apres();
      } catch (e) { erreur(e); }
    });
  };
  zone.querySelectorAll("select").forEach((s) => s.addEventListener("change", afficher));
  afficher();
}

// ===========================================================================
// Gestion — Équipe
// ===========================================================================

async function vueEquipe(el) {
  const p = params();
  const tous = p.inactifs === "1";
  const employes = await chargerEmployes(true);
  const nips = new Set((await q(sb.rpc("a_un_nip", { p_employes: employes.map((e) => e.id) }))).map((x) => x.employe_id));
  const visibles = employes.filter((e) => tous || e.actif);
  const dossiers = Object.fromEntries(((await sb.from("employes_dossier").select("employe_id, nas").then((r) => r.data)) || []).map((d) => [d.employe_id, d]));
  const accesTxt = (e) => (!e.user_id ? `<span class="pastille neutre">Aucun</span>` : e.mdp_temporaire ? `<span class="pastille pause">Mot de passe temporaire</span>` : `<span class="pastille poste">Actif</span>`);
  const groupes = groupesDepartements(visibles);

  el.innerHTML = `
    <div class="entete-page">
      <div><h1>Équipe</h1><p>${employes.filter((e) => e.actif).length} employés actifs</p></div>
      <div class="actions">
        <label class="case" style="margin:0"><input type="checkbox" id="c-inactifs" ${tous ? "checked" : ""}>Afficher les anciens employés</label>
        ${employes.some((e) => e.actif && e.courriel && !e.user_id) ? `<button class="btn" data-inviter-tous>Inviter tous les employés (${employes.filter((e) => e.actif && e.courriel && !e.user_id).length})</button>` : ""}
        <button class="btn btn-principal" data-nouveau>${ICONES.plus}Ajouter un employé</button>
      </div>
    </div>
    <section class="panneau">
    ${visibles.length ? `<div class="defile"><table class="tableau">
      <thead><tr><th>Employé</th><th>Rôle</th><th class="d">Taux horaire</th><th>NIP de pointage</th><th>Accès à l'app</th><th>Dossier</th></tr></thead>
      <tbody>${groupes.map(([d, liste]) => `<tr><td colspan="6" style="background:var(--fond);font-weight:700;font-size:13px">${esc(d)}</td></tr>` + liste.map((e) => `
        <tr class="cliquable" data-emp="${e.id}" style="${e.actif ? "" : "opacity:.55"}">
          <td><div class="personne"><span class="avatar">${initiales(e.prenom, e.nom)}</span><div><div class="nom">${esc(nomComplet(e))}${e.actif ? "" : " (inactif)"}</div><div class="sous-titre">${esc(e.poste || "")}${e.courriel ? ` · ${esc(e.courriel)}` : ""}</div></div></div></td>
          <td>${ROLES[roleDe(e)] || "Employé"}${roleDe(e) === "gerant" && e.permissions ? `<div class="sous-titre">${PERMISSIONS.filter(([k]) => e.permissions[k] !== false).map(([, l]) => l).join(", ") || "Aucune permission"}</div>` : ""}</td>
          <td class="d num">${argent(e.taux_horaire)}</td>
          <td>${nips.has(e.id) ? `<span class="pastille poste">Défini</span>` : `<span class="pastille alerte">À définir</span>`}</td>
          <td>${accesTxt(e)}</td>
          <td>${dossiers[e.id]?.nas ? `<span class="pastille poste">Complet</span>` : `<span class="pastille alerte">Incomplet</span>`}</td></tr>`).join("")).join("")}</tbody></table></div>`
    : `<div class="vide"><strong>Ton équipe est vide.</strong>Ajoute tes employés pour préparer l'horaire et la borne.</div>`}
    </section>`;

  el.querySelector("#c-inactifs").addEventListener("change", (e) => aller("equipe", e.target.checked ? { inactifs: "1" } : {}));
  el.querySelector("[data-nouveau]").addEventListener("click", () => modaleEmploye({ actif: true, role: "employe" }, nips, () => vueEquipe(el)));
  el.querySelector("[data-inviter-tous]")?.addEventListener("click", () => modaleInviterTous(employes.filter((e) => e.actif && e.courriel && !e.user_id), () => vueEquipe(el)));
  el.querySelectorAll("[data-emp]").forEach((tr) => tr.addEventListener("click", () => modaleEmploye(employes.find((e) => e.id === tr.dataset.emp), nips, () => vueEquipe(el))));
}

async function modaleEmploye(e, nips, apres) {
  const existe = Boolean(e.id);
  if (existe && !e._dossier) e._dossier = (await sb.from("employes_dossier").select("*").eq("employe_id", e.id).maybeSingle()).data || {};
  const deps = etat.etab.departements || [];
  const lienApp = location.origin + location.pathname;
  ouvrirModale(`
    ${enteteModale(existe ? nomComplet(e) : "Nouvel employé")}
    <form id="f-emp">
      <div class="rangee">
        <div class="champ"><label for="e-prenom">Prénom</label><input id="e-prenom" name="prenom" value="${esc(e.prenom || "")}" required></div>
        <div class="champ"><label for="e-nom">Nom</label><input id="e-nom" name="nom" value="${esc(e.nom || "")}"></div>
      </div>
      <div class="rangee">
        <div class="champ"><label for="e-courriel">Courriel</label><input id="e-courriel" type="email" name="courriel" value="${esc(e.courriel || "")}"><span class="aide">Sert à se connecter à l'app.</span></div>
        <div class="champ"><label for="e-tel">Téléphone</label><input id="e-tel" type="tel" name="telephone" value="${esc(e.telephone || "")}"></div>
      </div>
      <div class="rangee">
        <div class="champ"><label for="e-dep">Département</label><select id="e-dep" name="departement"><option value="">—</option>${deps.map((d) => `<option ${d === e.departement ? "selected" : ""}>${esc(d)}</option>`).join("")}${e.departement && !deps.includes(e.departement) ? `<option selected>${esc(e.departement)}</option>` : ""}</select></div>
        <div class="champ"><label for="e-poste">Poste</label><input id="e-poste" name="poste" value="${esc(e.poste || "")}" placeholder="Ex. Cuisinier, Caissière"></div>
      </div>
      <div class="rangee">
        <div class="champ"><label for="e-taux">Taux horaire ($)</label><input id="e-taux" name="taux_horaire" inputmode="decimal" value="${e.taux_horaire !== undefined ? String(e.taux_horaire).replace(".", ",") : ""}" placeholder="Ex. 16,10"></div>
        <div class="champ"><label for="e-emb">Date d'embauche</label><input id="e-emb" type="date" name="date_embauche" value="${e.date_embauche || ""}"></div>
        <div class="champ"><label for="e-role">Rôle</label><select id="e-role" name="role" ${proprio() ? "" : "disabled"}><option value="employe" ${roleDe(e) === "employe" ? "selected" : ""}>Employé</option><option value="gerant" ${roleDe(e) === "gerant" ? "selected" : ""}>Gérant</option><option value="proprietaire" ${roleDe(e) === "proprietaire" ? "selected" : ""}>Propriétaire</option></select>${proprio() ? "" : `<span class="aide">Seul le propriétaire change les rôles.</span>`}</div>
      </div>
      ${proprio() ? `<fieldset id="e-perms" class="panneau" style="background:var(--fond);margin-bottom:14px;${roleDe(e) === "gerant" ? "" : "display:none"}"><legend style="font-weight:700;padding:0 4px">Permissions du gérant</legend>
        <p class="petit doux" style="margin:4px 0 10px">Ce que ce gérant peut voir et modifier. Tout est permis par défaut.</p>
        <div class="rangee" style="flex-wrap:wrap">${PERMISSIONS.map(([k, l]) => `<label class="case" style="margin:0 14px 6px 0"><input type="checkbox" name="perm_${k}" ${!e.permissions || e.permissions[k] !== false ? "checked" : ""}>${l}</label>`).join("")}</div>
      </fieldset>` : ""}
      <details class="panneau" style="background:var(--fond);margin-bottom:14px" ${existe && !e._dossier?.nas ? "open" : ""}><summary style="cursor:pointer;font-weight:700">Dossier d'employé (NAS, naissance, adresse, urgence)</summary>
        <p class="petit doux" style="margin:6px 0 10px">Visible seulement par la direction et par l'employé lui-même. L'employé peut aussi compléter ces champs dans son profil.</p>
        <div class="rangee">
          <div class="champ"><label for="d-nas">Numéro d'assurance sociale</label><input id="d-nas" name="nas" inputmode="numeric" placeholder="123 456 789" value="${esc(e._dossier?.nas || "")}" autocomplete="off"></div>
          <div class="champ"><label for="d-naiss">Date de naissance</label><input id="d-naiss" type="date" name="date_naissance" value="${e._dossier?.date_naissance || ""}"></div>
        </div>
        <div class="champ"><label for="d-adr">Adresse complète</label><input id="d-adr" name="adresse" value="${esc(e._dossier?.adresse || "")}" placeholder="N°, rue, ville, code postal"></div>
        <div class="rangee">
          <div class="champ"><label for="d-urg">Contact d'urgence</label><input id="d-urg" name="urgence_nom" value="${esc(e._dossier?.urgence_nom || "")}" placeholder="Nom et lien"></div>
          <div class="champ"><label for="d-urgt">Téléphone d'urgence</label><input id="d-urgt" type="tel" name="urgence_tel" value="${esc(e._dossier?.urgence_tel || "")}"></div>
        </div>
      </details>
      <div class="champ"><label for="e-notes">Notes internes</label><textarea id="e-notes" name="notes" rows="2">${esc(e.notes || "")}</textarea></div>
      ${existe ? `
      <div class="panneau" style="background:var(--fond);margin-bottom:14px">
        <h3 style="margin-bottom:8px">Pointage et accès</h3>
        <p class="petit doux" style="margin-bottom:10px">NIP : ${nips.has(e.id) ? "défini" : "à définir"} · Accès à l'app : ${!e.user_id ? "aucun" : e.mdp_temporaire ? "mot de passe temporaire" : "actif"}</p>
        <div class="actions">
          <button type="button" class="btn btn-petit" data-nip>${nips.has(e.id) ? "Changer le NIP" : "Définir le NIP"}</button>
          ${e.actif ? `<button type="button" class="btn btn-petit btn-principal" data-inviter>${e.user_id ? "Renvoyer un lien par courriel" : "Inviter par courriel"}</button>
            <button type="button" class="btn btn-petit" data-acces>Mot de passe temporaire</button>` : ""}
          ${e.user_id ? `<button type="button" class="btn btn-petit btn-danger" data-retirer>Retirer l'accès</button>` : ""}
        </div>
      </div>` : ""}
      <div class="pied-modale">
        ${existe ? `<button type="button" class="btn gauche ${e.actif ? "btn-danger" : ""}" data-actif>${e.actif ? "Marquer comme parti" : "Réactiver"}</button>` : ""}
        <button type="button" class="btn" data-fermer>Annuler</button>
        <button type="submit" class="btn btn-principal">${existe ? "Enregistrer" : "Ajouter"}</button>
      </div>
    </form>`, (b, fermer) => {
    const f = b.querySelector("form");
    f.querySelector("#e-role")?.addEventListener("change", (ev) => { const fs = f.querySelector("#e-perms"); if (fs) fs.style.display = ev.target.value === "gerant" ? "" : "none"; });
    f.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const v = valeursFormulaire(f);
      const taux = v.taux_horaire ? lireMontant(v.taux_horaire) : 0;
      if (taux === null || taux < 0) return toast("Taux horaire invalide.", "erreur");
      const ligne = {
        prenom: v.prenom.trim(), nom: v.nom.trim(), courriel: v.courriel.trim().toLowerCase() || null,
        telephone: v.telephone.trim() || null, departement: v.departement || null, poste: v.poste.trim() || null,
        taux_horaire: taux, date_embauche: v.date_embauche || null, notes: v.notes.trim() || null,
      };
      if (proprio()) {
        const r = v.role || "employe";
        // « propriétaire » = gérant avec le drapeau proprietaire (tous les droits)
        ligne.role = r === "proprietaire" ? "gerant" : r;
        ligne.permissions = r === "proprietaire" ? { proprietaire: true } : r === "gerant" ? Object.fromEntries(PERMISSIONS.map(([k]) => [k, f.querySelector(`[name="perm_${k}"]`).checked])) : null;
      }
      if (!ligne.prenom) return toast("Le prénom est obligatoire.", "erreur");
      const nas = (v.nas || "").replace(/\D/g, "");
      if (nas && !nasValide(nas)) return toast("Le numéro d'assurance sociale est invalide (9 chiffres).", "erreur");
      const dossier = { nas: nas || null, date_naissance: v.date_naissance || null, adresse: v.adresse.trim() || null, urgence_nom: v.urgence_nom.trim() || null, urgence_tel: v.urgence_tel.trim() || null };
      const aDossier = Object.values(dossier).some(Boolean) || e._dossier?.employe_id;
      try {
        if (existe) {
          await q(sb.from("employes").update(ligne).eq("id", e.id));
          if (aDossier) await q(sb.from("employes_dossier").upsert({ employe_id: e.id, ...dossier }));
        } else {
          const cree = await q(sb.from("employes").insert({ ...ligne, etablissement_id: etat.etabId }).select("id").single());
          if (aDossier) await q(sb.from("employes_dossier").upsert({ employe_id: cree.id, ...dossier }));
          fermer();
          toast(`${ligne.prenom} ajouté${ligne.prenom ? "" : ""}. Définis maintenant son NIP de pointage.`);
          apres();
          return modaleNip({ id: cree.id, prenom: ligne.prenom }, apres);
        }
        fermer();
        toast("Fiche enregistrée.");
        apres();
      } catch (err) { erreur(err); }
    });
    b.querySelector("[data-nip]")?.addEventListener("click", () => { fermer(); modaleNip(e, apres); });
    b.querySelector("[data-acces]")?.addEventListener("click", async (ev) => {
      if (!e.courriel) return toast("Ajoute d'abord un courriel à la fiche, puis enregistre.", "erreur");
      ev.target.disabled = true;
      try {
        const { data, error } = await sb.functions.invoke("acces-employe", { body: { action: "acces", employe_id: e.id } });
        if (error) throw new Error((await error.context?.json?.().catch(() => null))?.message || error.message);
        fermer();
        apres();
        const message = `Bonjour ${e.prenom},\n\nVoici ton accès à Cielo Équipe (horaire, heures et messages) :\n${lienApp}\n\nCourriel : ${data.courriel}\nMot de passe temporaire : ${data.mot_de_passe}\n\nTu choisiras ton propre mot de passe à la première connexion.`;
        ouvrirModale(`${enteteModale(`Accès de ${e.prenom}`)}
          <p>Transmets ces informations à ${esc(e.prenom)} (texto ou en personne). Le mot de passe ne sera plus affiché.</p>
          <p class="petit doux" style="margin-bottom:4px">Courriel</p><div class="secret" style="font-size:16px">${esc(data.courriel)}</div>
          <p class="petit doux" style="margin:12px 0 4px">Mot de passe temporaire</p><div class="secret">${esc(data.mot_de_passe)}</div>
          <div class="pied-modale"><button class="btn" data-fermer>Fermer</button><button class="btn btn-principal" data-copier-msg>${ICONES.copier}Copier le message à envoyer</button></div>`,
        (b2) => b2.querySelector("[data-copier-msg]").addEventListener("click", () => copier(message)));
      } catch (err) { erreur(err); ev.target.disabled = false; }
    });
    b.querySelector("[data-inviter]")?.addEventListener("click", async (ev) => {
      if (!e.courriel) return toast("Ajoute d'abord un courriel à la fiche, puis enregistre.", "erreur");
      ev.target.disabled = true;
      try {
        const { data, error } = await sb.functions.invoke("acces-employe", { body: { action: "inviter", employe_id: e.id, site: lienApp } });
        if (error) throw new Error((await error.context?.json?.().catch(() => null))?.message || error.message);
        fermer();
        apres();
        toast(data.envoi === "invitation"
          ? `Invitation envoyée à ${data.courriel}. ${e.prenom} choisira son mot de passe en ouvrant le courriel.`
          : `Lien envoyé à ${data.courriel} pour choisir un nouveau mot de passe.`);
      } catch (err) { erreur(err); ev.target.disabled = false; }
    });
    b.querySelector("[data-retirer]")?.addEventListener("click", async () => {
      if (!(await confirmer("Retirer l'accès", `${esc(e.prenom)} ne pourra plus se connecter à l'app. Son NIP de pointage reste actif tant que la fiche est active.`, "Retirer l'accès", true))) return;
      try {
        const { error } = await sb.functions.invoke("acces-employe", { body: { action: "retirer", employe_id: e.id } });
        if (error) throw error;
        toast("Accès retiré.");
        apres();
      } catch (err) { erreur(err); }
    });
    b.querySelector("[data-actif]")?.addEventListener("click", async () => {
      if (e.actif && !(await confirmer("Marquer comme parti", `${esc(e.prenom)} disparaîtra de l'horaire et de la borne. Son historique d'heures est conservé.`, "Confirmer", true))) return;
      try {
        await q(sb.from("employes").update({ actif: !e.actif }).eq("id", e.id));
        if (e.actif && e.user_id) await sb.functions.invoke("acces-employe", { body: { action: "retirer", employe_id: e.id } });
        toast(e.actif ? "Employé retiré de l'équipe active." : "Employé réactivé.");
        apres();
      } catch (err) { erreur(err); }
    });
  });
}

function modaleInviterTous(liste, apres) {
  const lienApp = location.origin + location.pathname;
  ouvrirModale(`
    ${enteteModale("Inviter tous les employés")}
    <p class="doux">${liste.length} employé${liste.length > 1 ? "s" : ""} actif${liste.length > 1 ? "s" : ""} avec un courriel n'${liste.length > 1 ? "ont" : "a"} pas encore d'accès à l'app.</p>
    <ul style="margin:10px 0 16px;padding-left:18px">${liste.map((e) => `<li>${esc(nomComplet(e))} — <span class="doux">${esc(e.courriel)}</span></li>`).join("")}</ul>
    <div class="panneau" style="background:var(--fond);margin-bottom:12px"><strong>Par courriel</strong><p class="petit doux" style="margin:4px 0 0">Chacun reçoit un lien pour choisir son mot de passe. Le courriel vient de l'app (vérifie les pourriels).</p></div>
    <div class="panneau" style="background:var(--fond)"><strong>Mots de passe temporaires</strong><p class="petit doux" style="margin:4px 0 0">Aucun courriel envoyé : tu reçois la liste des mots de passe à transmettre toi-même (texto ou en personne).</p></div>
    <div id="inv-progres" class="petit doux" style="margin-top:10px"></div>
    <div class="pied-modale"><button type="button" class="btn" data-fermer>Annuler</button><button type="button" class="btn" data-mode="acces">Créer les mots de passe</button><button type="button" class="btn btn-principal" data-mode="inviter">Envoyer les invitations</button></div>`, (b, fermer) => {
    b.querySelectorAll("[data-mode]").forEach((btn) => btn.addEventListener("click", async () => {
      const mode = btn.dataset.mode;
      b.querySelectorAll("button").forEach((x) => { x.disabled = true; });
      const prog = b.querySelector("#inv-progres");
      const ok = [], ko = [];
      for (const e of liste) {
        prog.textContent = `${ok.length + ko.length + 1} / ${liste.length} — ${nomComplet(e)}…`;
        try {
          const { data, error } = await sb.functions.invoke("acces-employe", { body: { action: mode, employe_id: e.id, site: lienApp } });
          if (error) throw new Error((await error.context?.json?.().catch(() => null))?.message || error.message);
          ok.push({ e, data });
        } catch (err) { ko.push({ e, msg: err.message || String(err) }); }
      }
      fermer();
      apres();
      const lignes = ok.map(({ e, data }) => mode === "acces" ? `${nomComplet(e)} — ${data.courriel} — mot de passe : ${data.mot_de_passe}` : `${nomComplet(e)} — ${data.courriel}`).join("\n");
      const texteCopie = mode === "acces" ? `Accès Cielo Équipe : ${lienApp}\n\n${lignes}\n\nChacun choisit son propre mot de passe à la première connexion.` : lignes;
      ouvrirModale(`${enteteModale(mode === "acces" ? "Mots de passe temporaires" : "Invitations envoyées")}
        ${ok.length ? `<p>${ok.length} accès ${mode === "acces" ? "créés" : "invités"}.${mode === "acces" ? " Ces mots de passe ne seront plus affichés : copie-les maintenant." : ""}</p><div class="secret" style="font-size:14px;white-space:pre-wrap;text-align:left">${esc(lignes)}</div>` : ""}
        ${ko.length ? `<p style="margin-top:12px"><strong>Échecs (${ko.length})</strong></p><ul style="padding-left:18px">${ko.map(({ e, msg }) => `<li>${esc(nomComplet(e))} : ${esc(msg)}</li>`).join("")}</ul>` : ""}
        <div class="pied-modale"><button class="btn" data-fermer>Fermer</button>${ok.length ? `<button class="btn btn-principal" data-copier-liste>${ICONES.copier}Copier la liste</button>` : ""}</div>`,
      (b2) => b2.querySelector("[data-copier-liste]")?.addEventListener("click", () => copier(texteCopie)));
    }));
  });
}

function modaleNip(e, apres) {
  ouvrirModale(`
    ${enteteModale(`NIP de ${e.prenom}`)}
    <form>
      <p class="doux">Le NIP sert à pointer sur la borne. Choisis-le avec ${esc(e.prenom)}, ou laisse-le choisir le sien dans son profil.</p>
      <div class="rangee">
        <div class="champ"><label for="n-1">NIP (4 à 6 chiffres)</label><input id="n-1" name="nip" inputmode="numeric" pattern="[0-9]{4,6}" maxlength="6" autocomplete="off" required></div>
        <div class="champ"><label for="n-2">Confirme le NIP</label><input id="n-2" name="nip2" inputmode="numeric" maxlength="6" autocomplete="off" required></div>
      </div>
      <div class="pied-modale"><button type="button" class="btn" data-fermer>Plus tard</button><button type="submit" class="btn btn-principal">Enregistrer le NIP</button></div>
    </form>`, (b, fermer) => {
    b.querySelector("form").addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const { nip, nip2 } = valeursFormulaire(ev.target);
      if (!/^\d{4,6}$/.test(nip)) return toast("Le NIP doit contenir de 4 à 6 chiffres.", "erreur");
      if (nip !== nip2) return toast("Les deux NIP ne correspondent pas.", "erreur");
      try {
        await q(sb.rpc("definir_nip", { p_employe: e.id, p_nip: nip }));
        fermer();
        toast("NIP enregistré.");
        apres?.();
      } catch (err) { erreur(err); }
    });
  });
}

// ===========================================================================
// Messages (gestion et employés)
// ===========================================================================

async function vueMessages(el) {
  const p = params();
  const canal = p.canal === "annonces" ? "annonces" : p.canal === "prive" ? "prive" : "equipe";
  const moi = etat.session.user.id;
  const avec = canal === "prive" ? p.avec || "" : "";
  const contacts = (await q(sb.rpc("contacts", { e: etat.etabId })).catch(() => [])).map((c) => ({ ...c, role: c.role }));
  const contact = contacts.find((c) => c.user_id === avec);
  const peutEcrire = canal === "equipe" || (canal === "annonces" && permis("annonces")) || (canal === "prive" && Boolean(contact));
  const cle = canal === "prive" ? `prive:${avec}` : canal;

  let req = sb.from("messages").select("id, auteur, auteur_nom, texte, created_at, canal, destinataire").eq("etablissement_id", etat.etabId).eq("canal", canal);
  if (canal === "prive") req = avec ? req.or(`and(auteur.eq.${moi},destinataire.eq.${avec}),and(auteur.eq.${avec},destinataire.eq.${moi})`) : req.eq("id", "00000000-0000-0000-0000-000000000000");
  const liste = (await q(req.order("created_at", { ascending: false }).limit(200))).reverse();

  const bulle = (m) => {
    const d = new Date(m.created_at);
    const quand = `${jourDe(m.created_at) === aujourdhui() ? "Aujourd'hui" : dateTexte(jourDe(m.created_at))}, ${hTexte(heureDe(d))}`;
    if (canal === "annonces") return `<div class="annonce"><div class="meta"><strong>${esc(m.auteur_nom)}</strong> · ${quand}</div><div class="texte">${esc(m.texte)}</div></div>`;
    const nom = (m.auteur_nom || "").split(" ");
    return `<div class="msg ${m.auteur === moi ? "moi" : ""}"><span class="avatar">${initiales(nom[0], nom[1])}</span><div><div class="meta"><strong>${esc(m.auteur === moi ? "Moi" : m.auteur_nom)}</strong> · ${quand}</div><div class="bulle"><div class="texte">${esc(m.texte)}</div></div></div></div>`;
  };
  const nb = (k) => (nonLus[k] ? `<span class="badge-nonlus">${nonLus[k]}</span>` : "");
  const sousTitre = canal === "annonces" ? "Les annonces de la direction s'affichent aussi sur la borne pendant 7 jours."
    : canal === "prive" ? (contact ? `Conversation privée avec ${esc(contact.nom)}.` : "Choisis une personne pour lui écrire en privé.") : "Fil de discussion de toute l'équipe.";

  el.innerHTML = `
    <div class="entete-page">
      <div><h1>Messages</h1><p>${sousTitre}</p></div>
      <div class="onglets" role="tablist">
        <button class="${canal === "equipe" ? "actif" : ""}" data-canal="equipe">Équipe${nb("equipe")}</button>
        <button class="${canal === "annonces" ? "actif" : ""}" data-canal="annonces">Annonces${nb("annonces")}</button>
        <button class="${canal === "prive" ? "actif" : ""}" data-canal="prive">Privé${Object.keys(nonLus).some((k) => k.startsWith("prive:")) ? `<span class="badge-nonlus">${Object.entries(nonLus).filter(([k]) => k.startsWith("prive:")).reduce((a, [, n]) => a + Number(n), 0)}</span>` : ""}</button>
      </div>
    </div>
    ${canal === "prive" && !contact ? `<section class="panneau">
      ${contacts.length ? `<div class="liste-contacts">${contacts.map((c) => { const n = c.nom.split(" "); return `<button class="contact" data-avec="${c.user_id}"><span class="avatar">${initiales(n[0], n[1])}</span><span><strong>${esc(c.nom)}</strong><span class="sous-titre">${ROLES[c.role] || "Employé"}</span></span>${nb(`prive:${c.user_id}`)}</button>`; }).join("")}</div>`
        : `<div class="vide"><strong>Personne à joindre pour l'instant.</strong>Les collègues apparaissent ici dès qu'ils ont un accès à l'app.</div>`}
    </section>` : `<section class="panneau">
      ${contact ? `<div class="personne" style="margin-bottom:10px"><a class="btn btn-petit" href="#/messages?canal=prive">${ICONES.gauche}<span>Contacts</span></a><span class="avatar">${initiales(...contact.nom.split(" "))}</span><strong>${esc(contact.nom)}</strong></div>` : ""}
      <div class="fil" id="fil">${liste.length ? liste.map(bulle).join("") : `<div class="vide"><strong>${canal === "annonces" ? "Aucune annonce." : "Aucun message pour l'instant."}</strong>${peutEcrire ? "Écris le premier." : ""}</div>`}</div>
      ${peutEcrire ? `<form class="composer" id="f-msg"><label class="cache" for="m-texte">Message</label><textarea id="m-texte" name="texte" rows="2" maxlength="2000" placeholder="${canal === "annonces" ? "Écrire une annonce à toute l'équipe…" : "Écrire un message…"}"></textarea><button class="btn btn-principal" type="submit">${ICONES.envoyer}Envoyer</button></form>` : `<p class="petit doux" style="margin:12px 0 0">Seule la direction publie des annonces.</p>`}
    </section>`}`;
  el.querySelectorAll("[data-canal]").forEach((b) => b.addEventListener("click", () => aller("messages", b.dataset.canal === "equipe" ? {} : { canal: b.dataset.canal })));
  el.querySelectorAll("[data-avec]").forEach((b) => b.addEventListener("click", () => aller("messages", { canal: "prive", avec: b.dataset.avec })));
  const fil = el.querySelector("#fil");
  if (!fil) return;
  fil.scrollTop = fil.scrollHeight;
  if (liste.length) marquerLu(cle);
  const vus = new Set(liste.map((m) => m.id));
  const concerne = (m) => m.canal === canal && (canal !== "prive" || (m.auteur === moi && m.destinataire === avec) || (m.auteur === avec && m.destinataire === moi));
  const ajouter = (m) => {
    if (vus.has(m.id) || !concerne(m)) return;
    vus.add(m.id);
    liste.push(m);
    fil.querySelector(".vide")?.remove();
    fil.insertAdjacentHTML("beforeend", bulle(m));
    fil.scrollTop = fil.scrollHeight;
    if (m.auteur !== moi) marquerLu(cle);
  };
  const f = el.querySelector("#f-msg");
  f?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const texte = f.texte.value.trim();
    if (!texte) return;
    f.querySelector("button").disabled = true;
    try {
      const ligne = { etablissement_id: etat.etabId, canal, texte };
      if (canal === "prive") ligne.destinataire = avec;
      const m = await q(sb.from("messages").insert(ligne).select("id, auteur, auteur_nom, texte, created_at, canal, destinataire").single());
      f.texte.value = "";
      ajouter(m);
    } catch (err) { erreur(err); }
    f.querySelector("button").disabled = false;
    f.texte.focus();
  });
  f?.texte.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); f.requestSubmit(); }
  });

  // Temps réel (avec relève par sondage si la connexion temps réel échoue)
  const canalRt = sb.channel(`messages-${etat.etabId}-${canal}-${avec}`)
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `etablissement_id=eq.${etat.etabId}` }, (pl) => { ajouter(pl.new); chargerNonLus(); })
    .subscribe();
  const sondage = setInterval(async () => {
    const dernier = liste.length ? liste[liste.length - 1].created_at : "1970-01-01";
    const { data } = await sb.from("messages").select("id, auteur, auteur_nom, texte, created_at, canal, destinataire")
      .eq("etablissement_id", etat.etabId).eq("canal", canal).gt("created_at", dernier).order("created_at");
    (data || []).forEach(ajouter);
    chargerNonLus();
  }, 30000);
  etat.nettoyages.push(() => { sb.removeChannel(canalRt); clearInterval(sondage); });
}

// ===========================================================================
// Réglages
// ===========================================================================

async function vueReglages(el) {
  const siege = etat.acces.siege;
  if (!etat.etabId) {
    el.innerHTML = `<div class="entete-page"><div><h1>Bienvenue</h1><p>Crée ton premier établissement pour commencer.</p></div></div>
      <section class="panneau" style="max-width:560px">${formEtab({})}</section>`;
    brancherFormEtab(el, null);
    return;
  }
  const [cles] = await Promise.all([
    q(sb.from("etablissements_cles").select("cle_borne").eq("etablissement_id", etat.etabId).maybeSingle()),
  ]);
  const lienBorne = `${location.origin}${location.pathname}#/borne?cle=${cles?.cle_borne || ""}`;
  const reseau = siege ? await q(sb.from("etablissements").select("id, nom, adresse").order("nom")) : [];

  el.innerHTML = `
    <div class="entete-page"><div><h1>Réglages</h1><p>${esc(etat.etab.nom)}</p></div></div>
    <div class="grille-2">
      <section class="panneau"><h2>Établissement</h2>${formEtab(etat.etab)}</section>
      <div>
        <section class="panneau">
          <h2>Borne de pointage</h2>
          <p class="doux">Ouvre ce lien sur la tablette du comptoir. Les employés pointent avec leur NIP, sans se connecter.</p>
          <div class="actions" style="margin-bottom:12px">
            <button class="btn btn-principal" data-ouvrir-borne>${ICONES.borne}Faire de cet appareil la borne</button>
            <button class="btn" data-copier-borne>${ICONES.copier}Copier le lien</button>
          </div>
          <p class="petit pale">Sur iPad : ouvre le lien dans Safari, puis Partager › Sur l'écran d'accueil. Active « Accès guidé » pour verrouiller la tablette sur la borne.</p>
          <button class="lien-btn petit" data-nouvelle-cle>Désactiver l'ancien lien et en créer un nouveau</button>
        </section>
        <section class="panneau">
          <h2>Pointage sur place</h2>
          <form data-form-geo>
            <label class="case"><input type="checkbox" name="photo_obligatoire" ${etat.etab.photo_obligatoire !== false ? "checked" : ""}>Photo obligatoire à chaque pointage</label>
            <label class="case"><input type="checkbox" name="geo_obligatoire" ${etat.etab.geo_obligatoire !== false ? "checked" : ""}>Refuser les pointages faits hors du restaurant</label>
            <div class="rangee">
              <div class="champ"><label for="g-lat">Latitude</label><input id="g-lat" name="latitude" inputmode="decimal" value="${etat.etab.latitude ?? ""}" placeholder="45.4935"></div>
              <div class="champ"><label for="g-lng">Longitude</label><input id="g-lng" name="longitude" inputmode="decimal" value="${etat.etab.longitude ?? ""}" placeholder="-73.5605"></div>
              <div class="champ"><label for="g-ray">Rayon (m)</label><input id="g-ray" type="number" min="25" max="5000" step="5" name="rayon_m" value="${etat.etab.rayon_m ?? 200}"></div>
            </div>
            <div class="actions" style="margin-bottom:12px">
              <button type="button" class="btn" data-ma-position>${ICONES.lieu}Utiliser la position de cet appareil</button>
              <a class="lien-btn petit" data-voir-carte target="_blank" rel="noopener" href="#">Voir sur la carte</a>
            </div>
            <p class="petit pale">Sur place, appuie sur « Utiliser la position de cet appareil ». La borne demandera l'accès à la caméra et à la position la première fois : réponds « Autoriser ». Les photos sont gardées 90 jours, puis effacées. Informe l'équipe que la borne prend une photo à chaque pointage.</p>
            <button class="btn btn-principal" type="submit">Enregistrer</button>
          </form>
        </section>
        ${siege ? `<section class="panneau">
          <h2>Réseau Cielo</h2>
          <table class="tableau"><tbody>${reseau.map((r) => `<tr><td><strong>${esc(r.nom)}</strong><div class="petit pale">${esc(r.adresse || "")}</div></td><td class="d">${r.id === etat.etabId ? `<span class="pastille ciel">Affiché</span>` : `<button class="btn btn-petit" data-aller-etab="${r.id}">Ouvrir</button>`}</td></tr>`).join("")}</tbody></table>
          <button class="btn" style="margin-top:12px" data-nouvel-etab>${ICONES.plus}Ajouter un établissement</button>
        </section>` : ""}
      </div>
    </div>`;
  brancherFormEtab(el, etat.etab);
  brancherFormGeo(el);
  el.querySelector("[data-copier-borne]").addEventListener("click", () => copier(lienBorne));
  el.querySelector("[data-ouvrir-borne]").addEventListener("click", () => {
    localStorage.setItem("cielo-borne-cle", cles.cle_borne);
    location.hash = "#/borne";
  });
  el.querySelector("[data-nouvelle-cle]").addEventListener("click", async () => {
    if (!(await confirmer("Nouveau lien de borne", "L'ancien lien cessera de fonctionner. Il faudra ouvrir le nouveau lien sur la tablette.", "Créer un nouveau lien", true))) return;
    try {
      await q(sb.rpc("regenerer_cle_borne", { p_etab: etat.etabId }));
      localStorage.removeItem("cielo-borne-cle");
      toast("Nouveau lien créé. Ouvre-le sur la tablette.");
      vueReglages(el);
    } catch (e) { erreur(e); }
  });
  el.querySelectorAll("[data-aller-etab]").forEach((b) => b.addEventListener("click", async () => {
    localStorage.setItem("cielo-etab", b.dataset.allerEtab);
    etat.acces = null;
    await chargerAcces();
    aller("aujourdhui");
  }));
  el.querySelector("[data-nouvel-etab]")?.addEventListener("click", () => {
    ouvrirModale(`${enteteModale("Nouvel établissement")}${formEtab({})}`, (b) => brancherFormEtab(b, null));
  });
}

function brancherFormGeo(el) {
  const f = el.querySelector("[data-form-geo]");
  const carte = f.querySelector("[data-voir-carte]");
  const majCarte = () => {
    const { latitude: la, longitude: lo } = valeursFormulaire(f);
    const ok = la && lo && !isNaN(la) && !isNaN(lo);
    carte.hidden = !ok;
    if (ok) carte.href = `https://www.openstreetmap.org/?mlat=${Number(la)}&mlon=${Number(lo)}#map=18/${Number(la)}/${Number(lo)}`;
  };
  f.addEventListener("input", majCarte);
  majCarte();
  f.querySelector("[data-ma-position]").addEventListener("click", (ev) => {
    if (!navigator.geolocation) return toast("Cet appareil ne donne pas sa position.", "erreur");
    const b = ev.currentTarget;
    b.disabled = true;
    navigator.geolocation.getCurrentPosition((p) => {
      b.disabled = false;
      f.latitude.value = p.coords.latitude.toFixed(6);
      f.longitude.value = p.coords.longitude.toFixed(6);
      majCarte();
      toast(`Position trouvée (précision ± ${Math.round(p.coords.accuracy)} m). Enregistre pour l'appliquer.`);
    }, (e) => {
      b.disabled = false;
      toast(e.code === 1 ? "La localisation est refusée sur cet appareil. Autorise-la dans les réglages du navigateur." : "Position introuvable. Réessaie.", "erreur");
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  });
  f.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const la = f.latitude.value.trim().replace(",", ".");
    const lo = f.longitude.value.trim().replace(",", ".");
    const ligne = {
      photo_obligatoire: f.photo_obligatoire.checked,
      geo_obligatoire: f.geo_obligatoire.checked,
      latitude: la ? Number(la) : null,
      longitude: lo ? Number(lo) : null,
      rayon_m: Math.min(5000, Math.max(25, Number(f.rayon_m.value || 200))),
    };
    if ((la && (isNaN(ligne.latitude) || Math.abs(ligne.latitude) > 90)) || (lo && (isNaN(ligne.longitude) || Math.abs(ligne.longitude) > 180)) || (!la !== !lo)) {
      return toast("Coordonnées invalides.", "erreur");
    }
    if (ligne.geo_obligatoire && ligne.latitude == null) return toast("Indique la position du restaurant pour refuser les pointages à distance.", "erreur");
    try {
      await q(sb.from("etablissements").update(ligne).eq("id", etat.etabId));
      etat.etab = { ...etat.etab, ...ligne };
      toast("Réglages du pointage enregistrés.");
    } catch (e) { erreur(e); }
  });
}

function formEtab(e) {
  return `<form data-form-etab>
    <div class="champ"><label for="t-nom">Nom</label><input id="t-nom" name="nom" value="${esc(e.nom || "")}" placeholder="Ex. Cielo Griffintown" required></div>
    <div class="champ"><label for="t-adr">Adresse</label><input id="t-adr" name="adresse" value="${esc(e.adresse || "")}"></div>
    <div class="rangee">
      <div class="champ"><label for="t-per">Début d'une période de paie</label><input id="t-per" type="date" name="debut_periode" value="${e.debut_periode || "2026-10-26"}"><span class="aide">Un lundi. Les périodes durent 2 semaines.</span></div>
      <div class="champ"><label for="t-sup">Heures sup. après (h / semaine)</label><input id="t-sup" type="number" min="1" step="0.5" name="seuil_heures_sup" value="${e.seuil_heures_sup ?? 40}"></div>
    </div>
    <div class="champ"><label for="t-dep">Départements</label><input id="t-dep" name="departements" value="${esc((e.departements || ["Cuisine", "Service", "Administration"]).join(", "))}"><span class="aide">Séparés par des virgules, dans l'ordre d'affichage de l'horaire.</span></div>
    <button class="btn btn-principal" type="submit">${e.id ? "Enregistrer" : "Créer l'établissement"}</button>
  </form>`;
}
function brancherFormEtab(racine, existant) {
  const f = racine.querySelector("[data-form-etab]");
  f.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const v = valeursFormulaire(f);
    if (v.debut_periode && lundi(v.debut_periode) !== v.debut_periode) return toast("La période de paie doit commencer un lundi.", "erreur");
    const ligne = {
      nom: v.nom.trim(), adresse: v.adresse.trim() || null, debut_periode: v.debut_periode || "2026-10-26",
      seuil_heures_sup: Number(v.seuil_heures_sup || 40),
      departements: v.departements.split(",").map((s) => s.trim()).filter(Boolean),
    };
    if (!ligne.nom) return toast("Le nom est obligatoire.", "erreur");
    try {
      if (existant) {
        await q(sb.from("etablissements").update(ligne).eq("id", existant.id));
        etat.etab = { ...etat.etab, ...ligne };
        toast("Réglages enregistrés.");
      } else {
        const cree = await q(sb.from("etablissements").insert(ligne).select("id").single());
        localStorage.setItem("cielo-etab", cree.id);
        etat.acces = null;
        $modale.innerHTML = "";
        toast("Établissement créé.");
        aller("equipe");
      }
    } catch (e) { erreur(e); }
  });
}

// ===========================================================================
// Profil (tous)
// ===========================================================================

async function vueProfil(el) {
  const e = etabCourant();
  const fiche = e?.employe_id ? (await sb.from("employes").select("prenom, nom, telephone, courriel").eq("id", e.employe_id).maybeSingle()).data : null;
  const dossier = e?.employe_id ? (await sb.from("employes_dossier").select("*").eq("employe_id", e.employe_id).maybeSingle()).data || {} : null;
  el.innerHTML = `
    <div class="entete-page"><div><h1>Mon profil</h1><p>${esc(etat.acces.courriel || "")}</p></div><button class="btn" data-deconnexion>Se déconnecter</button></div>
    ${fiche ? `<section class="panneau" style="margin-bottom:16px"><h2>Mes informations</h2><p class="doux">Requises pour la paie et les relevés. Visibles seulement par toi et la direction.</p>
      <form id="f-infos">
        <div class="rangee"><div class="champ"><label for="i-tel">Téléphone</label><input id="i-tel" type="tel" name="telephone" value="${esc(fiche.telephone || "")}"></div>
          <div class="champ"><label for="i-nas">Numéro d'assurance sociale</label><input id="i-nas" name="nas" inputmode="numeric" placeholder="123 456 789" value="${esc(fmtNas(dossier.nas))}" autocomplete="off"></div>
          <div class="champ"><label for="i-naiss">Date de naissance</label><input id="i-naiss" type="date" name="date_naissance" value="${dossier.date_naissance || ""}"></div></div>
        <div class="champ"><label for="i-adr">Adresse complète</label><input id="i-adr" name="adresse" value="${esc(dossier.adresse || "")}" placeholder="N°, rue, ville, code postal"></div>
        <div class="rangee"><div class="champ"><label for="i-urg">Contact d'urgence</label><input id="i-urg" name="urgence_nom" value="${esc(dossier.urgence_nom || "")}" placeholder="Nom et lien"></div>
          <div class="champ"><label for="i-urgt">Téléphone d'urgence</label><input id="i-urgt" type="tel" name="urgence_tel" value="${esc(dossier.urgence_tel || "")}"></div></div>
        <button class="btn btn-principal" type="submit">Enregistrer mes informations</button>
      </form></section>` : ""}
    <div class="grille-2">
      <section class="panneau"><h2>Mot de passe</h2><form id="f-pw">${formulaireMotDePasse("p")}<button class="btn btn-principal" type="submit">Changer le mot de passe</button></form></section>
      ${e?.employe_id ? `<section class="panneau"><h2>Mon NIP de pointage</h2><p class="doux">Le code que tu entres sur la borne pour pointer. Ne le partage avec personne.</p>
        <form id="f-nip"><div class="rangee"><div class="champ"><label for="mn-1">Nouveau NIP</label><input id="mn-1" name="nip" inputmode="numeric" maxlength="6" autocomplete="off"></div>
        <div class="champ"><label for="mn-2">Confirme</label><input id="mn-2" name="nip2" inputmode="numeric" maxlength="6" autocomplete="off"></div></div>
        <button class="btn btn-principal" type="submit">Enregistrer mon NIP</button></form></section>` : ""}
    </div>`;
  el.querySelector("[data-deconnexion]").addEventListener("click", deconnexion);
  el.querySelector("#f-infos")?.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const v = valeursFormulaire(ev.target);
    const nas = (v.nas || "").replace(/\D/g, "");
    if (nas && !nasValide(nas)) return toast("Le numéro d'assurance sociale est invalide (9 chiffres).", "erreur");
    try {
      await q(sb.from("employes").update({ telephone: v.telephone.trim() || null }).eq("id", e.employe_id));
      await q(sb.from("employes_dossier").upsert({ employe_id: e.employe_id, nas: nas || null, date_naissance: v.date_naissance || null, adresse: v.adresse.trim() || null, urgence_nom: v.urgence_nom.trim() || null, urgence_tel: v.urgence_tel.trim() || null }));
      toast("Informations enregistrées.");
    } catch (err) { erreur(err); }
  });
  const f = el.querySelector("#f-pw");
  f.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    try { await changerMotDePasse(f); f.reset(); toast("Mot de passe changé."); } catch (err) { erreur(err); }
  });
  el.querySelector("#f-nip")?.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const { nip, nip2 } = valeursFormulaire(ev.target);
    if (!/^\d{4,6}$/.test(nip)) return toast("Le NIP doit contenir de 4 à 6 chiffres.", "erreur");
    if (nip !== nip2) return toast("Les deux NIP ne correspondent pas.", "erreur");
    try { await q(sb.rpc("definir_nip", { p_employe: e.employe_id, p_nip: nip })); ev.target.reset(); toast("NIP enregistré."); } catch (err) { erreur(err); }
  });
}

// ===========================================================================
// Espace employé
// ===========================================================================

async function vueMonHoraire(el) {
  const p = params();
  const lun = lundi(p.s || aujourdhui());
  const dim = ajouterJours(lun, 6);
  const jours = [...Array(7)].map((_, i) => ajouterJours(lun, i));
  const moi = etabCourant()?.employe_id;
  const [quarts, collegues] = await Promise.all([
    q(sb.from("quarts").select("id, employe_id, jour, debut, fin, pause_min, poste, note").eq("etablissement_id", etat.etabId).gte("jour", lun).lte("jour", dim).order("debut")),
    q(sb.rpc("collegues", { p_etab: etat.etabId })),
  ]);
  const parId = Object.fromEntries(collegues.map((c) => [c.id, c]));
  const miens = quarts.filter((x) => x.employe_id === moi);
  const total = miens.reduce((s, x) => s + dureeQuart(x), 0);
  const auj = aujourdhui();

  el.innerHTML = `
    <div class="entete-page">
      <div><h1>Mon horaire</h1><p>${miens.length} quart${miens.length > 1 ? "s" : ""} · ${heures(total)} prévues</p></div>
      <div class="periode"><button class="btn btn-icone" data-sem="-7" aria-label="Semaine précédente">${ICONES.gauche}</button><span>${dateTexte(lun, { day: "numeric", month: "short" })} – ${dateTexte(dim, { day: "numeric", month: "short" })}</span><button class="btn btn-icone" data-sem="7" aria-label="Semaine suivante">${ICONES.droite}</button></div>
    </div>
    <div class="grille-2">
      <section class="panneau"><h2>Mes quarts</h2>
        <table class="tableau"><tbody>${jours.map((j) => {
          const qs = miens.filter((x) => x.jour === j);
          return `<tr style="${j === auj ? "background:var(--ciel-pale)" : ""}"><td style="width:42%"><strong>${esc(dateTexte(j, { weekday: "long" }))}</strong><div class="petit pale">${esc(dateTexte(j, { day: "numeric", month: "long" }))}</div></td>
            <td>${qs.length ? qs.map((x) => `<div><strong class="num">${hTexte(x.debut)} – ${hTexte(x.fin)}</strong><div class="petit doux">${esc([x.poste, x.pause_min ? `pause ${x.pause_min} min` : ""].filter(Boolean).join(" · "))}</div>${x.note ? `<div class="petit pale">${esc(x.note)}</div>` : ""}</div>`).join("") : `<span class="pale">Congé</span>`}</td></tr>`;
        }).join("")}</tbody></table>
      </section>
      <section class="panneau"><h2>Qui travaille</h2>
        ${jours.map((j) => {
          const qs = quarts.filter((x) => x.jour === j && x.employe_id);
          return qs.length ? `<div style="margin-bottom:12px"><h3 style="margin-bottom:6px">${esc(dateTexte(j, { weekday: "long", day: "numeric" }))}</h3>${qs.map((x) => `<div class="petit" style="display:flex;justify-content:space-between;gap:8px;padding:3px 0"><span>${esc(parId[x.employe_id] ? nomComplet(parId[x.employe_id]) : "")}${x.employe_id === moi ? " (moi)" : ""}</span><span class="num doux">${hTexte(x.debut)} – ${hTexte(x.fin)}</span></div>`).join("")}</div>` : "";
        }).join("") || `<div class="vide"><strong>L'horaire n'est pas encore publié.</strong>Il apparaîtra ici dès que ton gérant le publie.</div>`}
      </section>
    </div>`;
  el.querySelectorAll("[data-sem]").forEach((b) => b.addEventListener("click", () => aller("mon-horaire", { s: ajouterJours(lun, Number(b.dataset.sem)) })));
}

async function vueMesHeures(el) {
  const p = params();
  const { du, au } = periodeDe(p.p || aujourdhui());
  const tz = fuseau();
  const moi = etabCourant()?.employe_id;
  const [rapport, pointages] = await Promise.all([
    q(sb.rpc("rapport_paie", { p_etab: etat.etabId, p_du: du, p_au: au })),
    q(sb.from("pointages").select("id, debut, fin, pause_min, pause_debut").eq("employe_id", moi)
      .gte("debut", versUtc(du, "00:00", tz)).lt("debut", versUtc(ajouterJours(au, 1), "00:00", tz)).order("debut")),
  ]);
  const r = rapport[0] || { heures_reg: 0, heures_sup: 0, heures_total: 0, brut: 0, taux: null };
  el.innerHTML = `
    <div class="entete-page">
      <div><h1>Mes heures</h1><p>Période de paie du ${plageTexte(du, au)}</p></div>
      <div class="periode"><button class="btn btn-icone" data-per="-14" aria-label="Période précédente">${ICONES.gauche}</button><span>${dateTexte(du, { day: "numeric", month: "short" })} – ${dateTexte(au, { day: "numeric", month: "short" })}</span><button class="btn btn-icone" data-per="14" aria-label="Période suivante">${ICONES.droite}</button></div>
    </div>
    <div class="chiffres" style="margin-bottom:16px">
      <div class="chiffre"><div class="libelle">Heures travaillées</div><div class="valeur">${heures(r.heures_total)}</div><div class="detail">${Number(r.heures_sup) > 0 ? `dont ${heures(r.heures_sup)} en heures sup.` : "Aucune heure supplémentaire"}</div></div>
      <div class="chiffre"><div class="libelle">Paie brute estimée</div><div class="valeur">${argent(r.brut)}</div><div class="detail">Avant impôts et déductions</div></div>
    </div>
    <section class="panneau"><h2>Mes pointages</h2>
      ${pointages.length ? `<div class="defile"><table class="tableau"><thead><tr><th>Jour</th><th>Entrée</th><th>Sortie</th><th class="masquer-mobile">Pause</th><th class="d">Heures</th></tr></thead><tbody>
        ${pointages.map((x) => `<tr><td class="num">${esc(dateTexte(jourDe(x.debut), { weekday: "short", day: "numeric" }))}</td><td class="num">${hTexte(heureDe(x.debut))}</td><td class="num">${x.fin ? hTexte(heureDe(x.fin)) : `<span class="pastille poste">En cours</span>`}</td><td class="num masquer-mobile">${x.pause_min ? `${x.pause_min} min` : "—"}</td><td class="d num">${heures(heuresPointage(x))}</td></tr>`).join("")}
      </tbody></table></div><p class="petit pale" style="margin:12px 0 0">Une erreur ? Écris à ton gérant dans Messages : il peut corriger un pointage.</p>`
      : `<div class="vide"><strong>Aucun pointage pour cette période.</strong>Tes heures apparaissent ici dès que tu pointes sur la borne.</div>`}
    </section>`;
  el.querySelectorAll("[data-per]").forEach((b) => b.addEventListener("click", () => aller("mes-heures", { p: ajouterJours(du, Number(b.dataset.per)) })));
}

// ===========================================================================
// Borne de pointage (tablette au comptoir, sans connexion)
// ===========================================================================

// Caméra frontale et position de la tablette
function capteursBorne() {
  let flux = null;
  let arret;
  let position = null;
  let posErreur = "";
  const video = document.createElement("video");
  video.setAttribute("playsinline", "");
  video.setAttribute("muted", "");
  video.muted = true;
  video.autoplay = true;

  const messageCamera = (e) => e?.name === "NotAllowedError"
    ? "L'accès à la caméra est refusé. Sur iPad : Réglages › Safari › Caméra › Autoriser, puis rouvre la borne."
    : e?.name === "NotFoundError" ? "Aucune caméra trouvée sur cet appareil." : "La caméra ne répond pas. Rouvre la borne.";

  return {
    video,
    async camera() {
      clearTimeout(arret);
      if (!flux || !flux.getVideoTracks().some((t) => t.readyState === "live")) {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("Cet appareil ne permet pas la prise de photo.");
        try {
          flux = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
        } catch (e) { throw new Error(messageCamera(e)); }
      }
      if (video.srcObject !== flux) video.srcObject = flux;
      video.play().catch(() => {});
      return flux;
    },
    // Garde la caméra prête un moment pour le prochain employé, puis l'éteint
    relacher(delai = 90000) {
      clearTimeout(arret);
      arret = setTimeout(() => { flux?.getTracks().forEach((t) => t.stop()); flux = null; video.srcObject = null; }, delai);
    },
    photo() {
      if (!video.videoWidth || video.readyState < 2) return null;
      const l = 480;
      const h = Math.round((l * video.videoHeight) / video.videoWidth);
      const c = document.createElement("canvas");
      c.width = l; c.height = h;
      c.getContext("2d").drawImage(video, 0, 0, l, h);
      return c.toDataURL("image/jpeg", 0.72);
    },
    position(frais = false) {
      return new Promise((ok) => {
        if (!navigator.geolocation) { posErreur = "Cet appareil ne donne pas sa position."; return ok(null); }
        if (!frais && position && Date.now() - position.t < 120000) return ok(position);
        navigator.geolocation.getCurrentPosition(
          (p) => { position = { lat: p.coords.latitude, lng: p.coords.longitude, precision: p.coords.accuracy, t: Date.now() }; posErreur = ""; ok(position); },
          (e) => {
            posErreur = e.code === 1
              ? "La localisation est refusée. Sur iPad : Réglages › Confidentialité › Service de localisation › Safari › Lorsque l'app est active."
              : "Position introuvable. Vérifie le Wi-Fi et réessaie.";
            ok(null);
          },
          { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
      });
    },
    get posErreur() { return posErreur; },
    fin() { clearTimeout(arret); flux?.getTracks().forEach((t) => t.stop()); flux = null; },
  };
}

function rendreBorne() {
  const p = params();
  if (p.cle) {
    localStorage.setItem("cielo-borne-cle", p.cle);
    history.replaceState(null, "", "#/borne");
  }
  const cle = localStorage.getItem("cielo-borne-cle");
  if (!cle) {
    $app.innerHTML = `<div class="borne"><div class="borne-entete"><div class="bloc-lieu">${LOGO}</div></div>
      <div class="borne-corps"><div class="vide" style="max-width:520px;margin:40px auto"><strong>Cet appareil n'est pas encore une borne.</strong>
      Un gérant doit se connecter, ouvrir Réglages, puis choisir « Faire de cet appareil la borne ».<p style="margin-top:16px"><a class="btn" href="#/connexion">Se connecter</a></p></div></div></div>`;
    return;
  }
  const client = createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: "cielo-borne-auth" },
  });
  let donnees = null;
  let filtre = "tous";
  let verifie = false;
  const capteurs = capteursBorne();

  $app.innerHTML = `
    <div class="borne">
      <header class="borne-entete">
        <div class="bloc-lieu">${LOGO}<div><div class="titre-borne">Pointage</div><div class="lieu" id="b-lieu"></div></div></div>
        <div class="horloge"><div class="heure num" id="b-heure">--:--</div><div class="date" id="b-date"></div></div>
      </header>
      <div id="b-annonce"></div>
      <div id="b-alerte"></div>
      <main class="borne-corps">
        <div class="borne-filtres">
          <div class="onglets" role="tablist">
            <button data-filtre="tous" class="actif">Toute l'équipe</button>
            <button data-filtre="prevus">Prévus aujourd'hui</button>
            <button data-filtre="poste">En poste</button>
          </div>
          <span class="resume" id="b-resume"></span>
        </div>
        <div class="tuiles" id="b-tuiles"><div class="vide">Chargement…</div></div>
        <div class="borne-pied"><button data-quitter>Fermer la borne sur cet appareil</button></div>
      </main>
    </div>
    <div id="b-pave"></div>`;

  const horloge = () => {
    const tz = donnees?.etablissement?.fuseau || "America/Toronto";
    const h = heureDe(Date.now(), tz);
    const el = document.getElementById("b-heure");
    if (!el) return;
    el.textContent = h.replace(":", " h ").replace(/^0/, "");
    document.getElementById("b-date").textContent = dateTexte(aujourdhui(tz), { weekday: "long", day: "numeric", month: "long" });
  };

  const tuiles = () => {
    if (!donnees) return;
    const liste = donnees.employes.filter((e) =>
      filtre === "tous" ? true : filtre === "poste" ? e.statut !== "absent" : (e.quarts || []).length > 0 || e.statut !== "absent");
    const enPoste = donnees.employes.filter((e) => e.statut !== "absent").length;
    document.getElementById("b-resume").textContent = `${enPoste} en poste`;
    const txt = (e) => e.statut === "en_poste" ? `En poste · ${hTexte(heureDe(e.depuis, donnees.etablissement.fuseau))}`
      : e.statut === "en_pause" ? `En pause · ${hTexte(heureDe(e.depuis, donnees.etablissement.fuseau))}`
      : e.termine ? "Quart terminé" : "Absent";
    document.getElementById("b-tuiles").innerHTML = liste.length
      ? liste.map((e) => `<button class="tuile ${e.statut}" data-tuile="${e.id}">
          <span class="t-nom">${esc(e.prenom)} ${esc(e.nom ? e.nom + "." : "")}</span>
          <span class="t-poste">${esc(e.poste || "")}</span>
          ${(e.quarts || []).length ? `<span class="t-prevu">Prévu ${e.quarts.map((x) => `${hTexte(x.debut)} – ${hTexte(x.fin)}`).join(", ")}</span>` : ""}
          <span class="t-etat">${txt(e)}</span></button>`).join("")
      : `<div class="vide"><strong>Personne dans cette liste.</strong></div>`;
    document.querySelectorAll("[data-tuile]").forEach((b) => b.addEventListener("click", () => pave(donnees.employes.find((e) => e.id === b.dataset.tuile))));
  };

  const charger = async () => {
    try {
      const r = await q(client.rpc("borne_etat", { p_cle: cle }));
      if (!r.ok) {
        document.getElementById("b-tuiles").innerHTML = `<div class="vide" style="grid-column:1/-1"><strong>${esc(r.message)}</strong></div>`;
        return;
      }
      donnees = r;
      document.getElementById("b-lieu").textContent = r.etablissement.nom;
      document.getElementById("b-annonce").innerHTML = r.annonce
        ? `<div class="borne-annonce"><strong>Annonce</strong> · ${esc(r.annonce.auteur || "")} — ${esc(r.annonce.texte)}</div>` : "";
      horloge();
      if (!document.querySelector(".pave")) tuiles();
      if (!verifie) { verifie = true; verifierAutorisations(); }
    } catch (e) {
      document.getElementById("b-resume").textContent = "Hors ligne — nouvelle tentative…";
      console.error(e);
    }
  };

  // Au démarrage : déclenche les demandes d'autorisation (caméra, position) une seule fois
  const verifierAutorisations = async () => {
    const et = donnees.etablissement;
    const alertes = [];
    if (et.photo_obligatoire) {
      try { await capteurs.camera(); capteurs.relacher(4000); } catch (e) { alertes.push(e.message); }
    }
    if (et.geo_obligatoire && !(await capteurs.position(true))) alertes.push(capteurs.posErreur);
    const z = document.getElementById("b-alerte");
    if (z) z.innerHTML = alertes.length ? `<div class="borne-annonce alerte"><strong>À régler sur cette tablette</strong> · ${alertes.map(esc).join(" ")}</div>` : "";
  };

  const pave = (e) => {
    if (!e) return;
    const et = donnees.etablissement;
    const avecPhoto = Boolean(et.photo_obligatoire);
    const avecGeo = Boolean(et.geo_obligatoire);
    let camErreur = "";
    if (avecPhoto) capteurs.camera().catch((err) => { camErreur = err.message; dessiner(); });
    if (avecGeo) capteurs.position();
    const zone = document.getElementById("b-pave");
    const actions = e.statut === "absent" ? [["entrer", "Commencer mon quart"]]
      : e.statut === "en_pause" ? [["retour", "Retour de pause"], ["sortir", "Fin de quart"]]
      : [["pause", "Pause"], ["sortir", "Fin de quart"]];
    let action = actions[0][0];
    let nip = "";
    let minuterie;
    const fermer = () => { clearTimeout(minuterie); zone.innerHTML = ""; document.removeEventListener("keydown", clavier); if (avecPhoto) capteurs.relacher(); tuiles(); };
    const relancer = () => { clearTimeout(minuterie); minuterie = setTimeout(fermer, 30000); };
    const etatTxt = e.statut === "absent" ? "Pas encore en poste" : e.statut === "en_pause" ? `En pause depuis ${hTexte(heureDe(e.depuis, donnees.etablissement.fuseau))}` : `En poste depuis ${hTexte(heureDe(e.depuis, donnees.etablissement.fuseau))}`;

    const dessiner = (erreurTxt = "") => {
      relancer();
      if (!e.a_nip) {
        zone.innerHTML = `<div class="pave-voile"><div class="pave"><h2>${esc(e.prenom)}</h2><p class="p-etat">Aucun NIP n'est défini pour toi.</p><p>Demande à ton gérant de définir ton NIP, ou choisis-le dans ton profil sur l'app.</p><button class="btn annuler" data-annuler>Retour</button></div></div>`;
        zone.querySelector("[data-annuler]").addEventListener("click", fermer);
        return;
      }
      zone.innerHTML = `<div class="pave-voile" data-voile-pave><div class="pave" role="dialog" aria-modal="true" aria-label="Pointage de ${esc(e.prenom)}">
        <div class="p-tete">
          ${avecPhoto ? `<div class="p-camera ${camErreur ? "bloquee" : ""}" data-camera>${camErreur ? ICONES.photo : ""}</div>` : ""}
          <div><h2>${esc(e.prenom)}</h2>
          <p class="p-etat">${etatTxt}</p>
          ${avecPhoto ? `<p class="p-aide">${camErreur ? esc(camErreur) : "Regarde la caméra : ta photo est prise quand tu valides."}</p>` : ""}</div>
        </div>
        <div class="choix-action">${actions.map(([a, lib]) => `<button class="${a} ${a === action ? "choisi" : ""}" data-action="${a}" ${actions.length === 1 ? 'style="grid-column:1/-1"' : ""}>${lib}</button>`).join("")}</div>
        <div class="p-erreur" role="alert">${esc(erreurTxt)}</div>
        <div class="points-nip" aria-label="${nip.length} chiffres entrés">${[...Array(Math.max(4, nip.length))].map((_, i) => `<i class="${i < nip.length ? "plein" : ""}"></i>`).join("")}</div>
        <div class="clavier">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button data-chiffre="${n}">${n}</button>`).join("")}
          <button class="effacer" data-effacer>Effacer</button><button data-chiffre="0">0</button>
          <button class="valider" data-valider ${nip.length >= 4 ? "" : "disabled"}>Valider</button></div>
        <button class="btn annuler" data-annuler>Annuler</button>
      </div></div>`;
      const cadre = zone.querySelector("[data-camera]");
      if (cadre && !camErreur) { cadre.appendChild(capteurs.video); capteurs.video.play().catch(() => {}); }
      zone.querySelectorAll("[data-action]").forEach((b) => b.addEventListener("click", () => { action = b.dataset.action; dessiner(); }));
      zone.querySelectorAll("[data-chiffre]").forEach((b) => b.addEventListener("click", () => { if (nip.length < 6) { nip += b.dataset.chiffre; dessiner(); } }));
      zone.querySelector("[data-effacer]").addEventListener("click", () => { nip = nip.slice(0, -1); dessiner(); });
      zone.querySelector("[data-annuler]").addEventListener("click", fermer);
      zone.querySelector("[data-valider]").addEventListener("click", valider);
      zone.querySelector("[data-voile-pave]").addEventListener("mousedown", (ev) => { if (ev.target === ev.currentTarget) fermer(); });
    };
    const valider = async () => {
      if (nip.length < 4) return;
      const b = zone.querySelector("[data-valider]");
      if (b) b.disabled = true;
      let image = null;
      let pos = null;
      if (avecPhoto) {
        image = capteurs.photo();
        if (!image) return dessiner(camErreur || "La caméra n'est pas prête. Regarde la caméra et réessaie.");
      }
      if (avecGeo) {
        if (b) b.textContent = "Position…";
        pos = await capteurs.position();
        if (!pos) { nip = ""; return dessiner(capteurs.posErreur); }
      }
      try {
        const r = await q(client.rpc("borne_pointer", {
          p_cle: cle, p_employe: e.id, p_nip: nip, p_action: action,
          p_photo: image, p_lat: pos?.lat ?? null, p_lng: pos?.lng ?? null, p_precision: pos ? Math.round(pos.precision) : null,
        }));
        nip = "";
        if (!r.ok) return dessiner(r.message);
        const couleur = action === "entrer" ? "var(--basilic)" : action === "sortir" ? "var(--framboise)" : "var(--marine)";
        zone.innerHTML = `<div class="pave-voile"><div class="pave"><div class="confirmation">
          ${image ? `<img class="photo-pointee" src="${image}" alt="">` : ""}
          <div class="heure-pointee" style="color:${couleur}">${hTexte(heureDe(Date.now(), donnees.etablissement.fuseau))}</div>
          <div class="grand">${esc(r.message)}</div>
          <p class="doux">${{ entrer: "Arrivée enregistrée", pause: "Début de pause enregistré", retour: "Fin de pause enregistrée", sortir: "Départ enregistré" }[action]}</p>
        </div></div></div>`;
        clearTimeout(minuterie);
        minuterie = setTimeout(fermer, 3500);
        zone.querySelector(".pave-voile").addEventListener("click", fermer);
        charger();
      } catch (err) {
        nip = "";
        dessiner(/fetch|network/i.test(err.message) ? "Pas de connexion Internet. Réessaie." : err.message);
      }
    };
    const clavier = (ev) => {
      if (!zone.querySelector(".clavier")) return;
      if (/^\d$/.test(ev.key) && nip.length < 6) { nip += ev.key; dessiner(); }
      else if (ev.key === "Backspace") { nip = nip.slice(0, -1); dessiner(); }
      else if (ev.key === "Enter") valider();
      else if (ev.key === "Escape") fermer();
    };
    document.addEventListener("keydown", clavier);
    dessiner();
  };

  document.querySelectorAll("[data-filtre]").forEach((b) => b.addEventListener("click", () => {
    filtre = b.dataset.filtre;
    document.querySelectorAll("[data-filtre]").forEach((x) => x.classList.toggle("actif", x === b));
    tuiles();
  }));
  document.querySelector("[data-quitter]").addEventListener("click", async () => {
    if (!(await confirmer("Fermer la borne", "Cet appareil ne servira plus de borne de pointage. Il faudra rouvrir le lien depuis les Réglages.", "Fermer la borne", true))) return;
    localStorage.removeItem("cielo-borne-cle");
    location.hash = "#/connexion";
  });

  charger();
  const t1 = setInterval(horloge, 1000);
  const t2 = setInterval(charger, 30000);
  etat.nettoyages.push(() => { clearInterval(t1); clearInterval(t2); capteurs.fin(); document.getElementById("b-pave")?.remove(); });
}

// ===========================================================================
// Lancement
// ===========================================================================

async function demarrer() {
  if (!configOk) return rendre();
  // Lien reçu par courriel : invitation, lien de connexion ou mot de passe oublié
  const qs = new URLSearchParams(location.search);
  let messageLien = "";
  if (qs.get("token_hash") && qs.get("type")) {
    const type = qs.get("type");
    history.replaceState(null, "", location.pathname + "#/");
    const { data: v, error } = await sb.auth.verifyOtp({ token_hash: qs.get("token_hash"), type });
    if (error) {
      messageLien = `<div class="message-erreur">Ce lien a expiré ou a déjà servi. Demande un nouveau lien ci-dessous ou à ton gérant.</div>`;
    } else {
      etat.session = v.session;
      if (type === "invite" || type === "recovery") etat.choisirMdp = type;
    }
  }
  // Retour de Google avec une erreur (accès refusé, etc.)
  if (qs.get("error_description")) {
    messageLien = `<div class="message-erreur">Connexion avec Google impossible : ${esc(qs.get("error_description"))}</div>`;
    history.replaceState(null, "", location.pathname + "#/");
  }
  const { data } = await sb.auth.getSession();
  etat.session = data.session;
  if (location.search.includes("code=")) history.replaceState(null, "", location.pathname + location.hash);
  if (messageLien && !etat.session) etat.messageConnexion = messageLien;
  sb.auth.onAuthStateChange((evt, session) => {
    const avant = etat.session?.user?.id;
    etat.session = session;
    if (evt === "SIGNED_OUT" || (session?.user?.id && session.user.id !== avant)) {
      etat.acces = null;
      if (route() !== "borne") setTimeout(rendre, 0);
    }
  });
  window.addEventListener("hashchange", rendre);
  rendre();
}

demarrer();
