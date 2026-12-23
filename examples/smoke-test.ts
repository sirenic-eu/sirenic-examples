/**
 * Pay-and-call Sirenic endpoints with REAL money on Base mainnet, in USDC,
 * EURC, or both: a self-check of the core routes from your side (one paid call per entry of CALLS below; country deep-dive sub-routes have their own dedicated smokes in this folder).
 *
 *   # Core endpoints once in USDC (data check, about $7.60 at the prices served on 2026-12-23):
 *   TEST_WALLET_KEY=0x... npx tsx examples/smoke-test.ts
 *
 *   # Validate the EURC rail cheaply (only endpoints ≤ $0.005: searches,
 *   # establishments, VAT, IBAN, association, in EURC):
 *   ASSET=eurc MAX_PRICE=0.005 TEST_WALLET_KEY=0x... npx tsx examples/smoke-test.ts
 *
 *   # Exhaustive: every endpoint in BOTH assets (≈ 2× the cost):
 *   ASSET=both TEST_WALLET_KEY=0x... npx tsx examples/smoke-test.ts
 *
 *   # Same calls through an API key: content check, debited in credits, no
 *   # on-chain settlement (the key wins when both are set; ASSET is ignored):
 *   SIRENIC_API_KEY=... npx tsx examples/smoke-test.ts
 *
 * Env:
 *   SIRENIC_API_KEY  an API key (header X-Api-Key). See examples/rail.ts.
 *   TEST_WALLET_KEY  private key of a DEDICATED throwaway wallet (cleartext).
 *   ASSET            usdc (default) | eurc | both.
 *   MAX_PRICE        skip endpoints above this price (e.g. 0.05). Default: no cap.
 *   SIRENIC_URL      defaults to https://api.sirenic.eu.
 *
 * Prerequisites: fund the wallet on **Base mainnet** with a few USDC AND, to
 * test EURC, a little EURC (Circle's euro stablecoin; buy on Coinbase or swap
 * on a Base DEX). No ETH needed: the x402 `exact` scheme is gasless for the payer
 * (signed EIP-3009 authorization; the facilitator submits the tx).
 *
 * Note: USDC vs EURC only differs in the settlement layer: it is identical for
 * every route. One EURC settlement proves the EURC path works for all of them.
 *
 * Two routes are STATEFUL and are therefore exercised once, on the first rail
 * only, then cleaned up:
 *   - the watchlist is created, renewed, then STOPPED (stopping is free, so no
 *     watch is left running and no daily e-mail is triggered). Deliberately
 *     WITHOUT `duree`: this run is the non-regression proof that a caller who
 *     ignores the parameter still pays the historical 30-day price. The three
 *     durations have their own smoke, examples/smoke-surveillance-durees-2026-08-11.ts;
 *   - Belgian filings are listed, then one deposit is fetched by its reference.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { privateKeyToAccount } from "viem/accounts";
import { wrapFetchWithPayment } from "@x402/fetch";
import { x402Client } from "@x402/core/client";
import { registerExactEvmScheme } from "@x402/evm/exact/client";
import { choisirRail, creditsDebites, fetchAvecRail, ligneRail } from "./rail.js";

const apiUrl = process.env.SIRENIC_URL ?? "https://api.sirenic.eu";
const choix = choisirRail();
if ("erreur" in choix) {
  console.error(choix.erreur);
  process.exit(2);
}
const rail = choix;
/** Base fetch of this rail: API key header, or the motif header under x402 (wrapped below for payment). */
const fetchRail = fetchAvecRail(rail);
const asset = (process.env.ASSET ?? "usdc").toLowerCase();
if (!["usdc", "eurc", "both"].includes(asset)) {
  console.error("ASSET must be one of: usdc | eurc | both");
  process.exit(2);
}
const maxPrice = process.env.MAX_PRICE ? Number(process.env.MAX_PRICE) : Infinity;

const account = rail.type === "x402" ? privateKeyToAccount(rail.cleWallet) : null;

// Chaque passage CONSERVE tout ce qu'il a payé : corps JSON et PDF, un fichier
// par appel, sous resultats/<horodatage>/ (gitignoré). On a perdu une réponse
// à 1 $ faute de ça le 24/07 : plus jamais.
const dossierResultats = join("resultats", new Date().toISOString().replace(/[:.]/g, "-"));
mkdirSync(dossierResultats, { recursive: true });
let ordre = 0;
function conserver(rail: string, path: string, extension: string, contenu: string | Buffer): void {
  ordre += 1;
  const nom = `${String(ordre).padStart(2, "0")}-${rail.toLowerCase()}-${path.replace(/^\/v1\//, "").replace(/[^a-z0-9]+/gi, "_").slice(0, 80)}.${extension}`;
  writeFileSync(join(dossierResultats, nom), contenu);
}

// EURC contracts (Circle) on Base, used by the selector to force the EURC
// option of the 402 quote. USDC is the default option, so no selector needed.
const EURC = new Set([
  "0x60a3e35cc302bfa44cb288bc5a4f316fdb1adb42", // Base mainnet
  "0x808456652fdb597867f38412077a9182bf77359f", // Base Sepolia
]);
type FetchPaye = typeof fetch;
function railsX402(signer: NonNullable<typeof account>): Array<[string, FetchPaye]> {
  const usdcClient = new x402Client();
  registerExactEvmScheme(usdcClient, { signer });
  const eurcClient = new x402Client((_v, requirements) => {
    const e = requirements.find((r) => EURC.has(r.asset.toLowerCase()));
    if (!e) throw new Error("no EURC option offered in the 402 quote");
    return e;
  });
  registerExactEvmScheme(eurcClient, { signer });
  // The rail headers sit UNDER the payment wrapper: the paid retry carries them too.
  return asset === "both"
    ? [["USDC", wrapFetchWithPayment(fetchRail, usdcClient)], ["EURC", wrapFetchWithPayment(fetchRail, eurcClient)]]
    : asset === "eurc"
      ? [["EURC", wrapFetchWithPayment(fetchRail, eurcClient)]]
      : [["USDC", wrapFetchWithPayment(fetchRail, usdcClient)]];
}
// Under the API key: one pass, same calls, same files (rail segment `key`), never a payment.
const RAILS: Array<[string, FetchPaye]> = account ? railsX402(account) : [["KEY", fetchRail]];

// Every paid endpoint, cheapest sample parameters (Danone = SIREN 552032534).
const CALLS: Array<{ path: string; expect: string; price: string }> = [
  { path: "/v1/recherche?q=danone", expect: "resultats", price: "$0.002" },
  { path: "/v1/entreprise/552032534", expect: "denomination", price: "$0.01" },
  { path: "/v1/entreprise/552032534/etablissements", expect: "etablissements", price: "$0.003" },
  { path: "/v1/entreprise/552032534/alertes", expect: "total_annonces", price: "$0.01" },
  // 06/09/2026 : `interpretabilite` : les ratios d'activité d'une holding sont calculables, pas interprétables.
  { path: "/v1/entreprise/552032534/finances", expect: "interpretabilite", price: "$0.03" },
  { path: "/v1/entreprise/552032534/marches-publics", expect: "nombre_marches_dedoublonne", price: "$0.01" },
  { path: "/v1/entreprise/552032534/changements?depuis=2020-01-01", expect: "siren", price: "$0.01" },
  { path: "/v1/entreprise/552032534/pi", expect: "marques", price: "$0.03" },
  { path: "/v1/entreprise/552032534/marches-publics-ue", expect: "nombre_avis", price: "$0.02" },
  { path: "/v1/entreprise/319632790/financements-ue", expect: "nombre_projets", price: "$0.02" }, // ARKEMA FRANCE SA, CORDIS H2020 + Horizon Europe (17/09/2026)
  { path: "/v1/entreprise/552032534/risques-industriels", expect: "synthese", price: "$0.01" },
  { path: "/v1/entreprise/095580841/emploi", expect: "signaux_recrutement", price: "$0.02" },
  { path: "/v1/entreprise/450776968/contentieux", expect: "synthese", price: "$0.01" },
  { path: "/v1/entreprise/552032534/lobbying", expect: "inscrit", price: "$0.01" },
  // Circle Internet Financial Europe : établissement de monnaie électronique
  // agréé par l'ACPR, l'émetteur de l'USDC avec lequel on nous paie.
  { path: "/v1/entreprise/953990934/agrements", expect: "resume", price: "$0.02" },
  // IBA (Ion Beam Applications), societe belge cotee : agregat sans aucun nom.
  { path: "/v1/eu/entreprise/BE/0428750985/transactions-dirigeants", expect: "synthese", price: "$0.02" },
  // Zalando SE, societe allemande cotee, interrogee par LEI : la BaFin ne publie
  // aucun numero de registre. Ajoutee le 03/09/2026 apres un achat REEL : la
  // tranche allemande etait en production depuis le 15/08 sans avoir jamais ete
  // eprouvee par ce smoke (voir examples/smoke-dirigeants-de-2026-09-03.ts).
  { path: "/v1/eu/entreprise/DE/529900YRFFGH5AXU4S86/transactions-dirigeants", expect: "synthese", price: "$0.02" },
  { path: "/v1/entreprise/552032534/facturation-prep", expect: "destinataire", price: "$0.02" },
  { path: "/v1/tva/verifier/FR27552032534", expect: "statut", price: "$0.003" },
  { path: "/v1/iban/verifier/FR1420041010050500013M02606", expect: "iban_normalise", price: "$0.005" },
  { path: "/v1/facturation/dossier?siren=552032534&iban=FR1420041010050500013M02606", expect: "verdict", price: "$0.03" },
  // Colruyt : mandat B2B belge en vigueur depuis le 01/01/2026. L'IBAN d'exemple
  // public suffit : le pack valide sa structure et identifie la banque, il ne
  // vérifie jamais qu'il appartient bien à cette société.
  { path: "/v1/eu/facturation/dossier?pays=BE&id=0400378485&iban=BE68539007547034", expect: "verdict", price: "$0.03" },
  { path: "/v1/regulateurs/fr/alertes?siren=552032534", expect: "source", price: "$0.01" },
  { path: "/v1/eu/agrements?q=BNP%20Paribas", expect: "supervision_bce", price: "$0.01" }, // five registers since 17/09/2026: ESMA MiFID + ECB list of supervised entities + ESMA benchmark administrators + ESMA money market funds + EIOPA IORPs
  // Facturé PAR SOCIÉTÉ : 2 SIREN = 2 × $0.63.
  { path: "/v1/kyb/batch?sirens=552032534,542065479", expect: "nombre_demande", price: "$1.26" },
  // 08/09/2026 : chaque classement porte un statut dans `eligibilite_classements`
  // (`autorise` / `interdit` avec ses raisons, `evaluatif` / `descriptif`) ; le classement
  // risque n'est servi qu'entre scores calculés sur les MÊMES axes, dans un lot comparable :
  // ce lot (secteurs différents, holding) le sert `interdit`, sans `risque_le_plus_faible`.
  { path: "/v1/comparer?sirens=552032534,542065479", expect: "eligibilite_classements", price: "$0.24" },
  { path: "/v1/sanctions/check?name=Danone", expect: "correspondances", price: "$0.02" },
  { path: "/v1/dirigeant/recherche?nom=Faber", expect: "resultats", price: "$0.02" },
  { path: "/v1/eu/recherche?q=equinor&pays=NO", expect: "resultats", price: "$0.003" },
  // Un appel par pays : chaque pays a sa carte Bazaar dédiée depuis le 29/07,
  // et une carte n'est indexée/rafraîchie qu'au premier paiement réglé dessus.
  { path: "/v1/eu/entreprise/NO/923609016", expect: "denomination", price: "$0.01" }, // Equinor
  // Norway depth (16/09/2026): roles and local units from the daily national Brreg bulks, legal persons only.
  { path: "/v1/eu/entreprise/NO/923609016/dirigeants", expect: "mandats", price: "$0.01" }, // Equinor: officers and board
  { path: "/v1/eu/entreprise/NO/923609016/etablissements", expect: "unites_locales", price: "$0.01" }, // Equinor: local units (SIRET-like)
  // United Kingdom (16/09/2026): The Gazette corporate insolvency notices (official journal, category 24), partial coverage, said so.
  { path: "/v1/eu/entreprise/GB/SC540982/annonces", expect: "annonces", price: "$0.02" }, // PRIME PSYCHOLOGY LTD: CVL notices of 16/09/2026
  { path: "/v1/eu/entreprise/GB/10868035/marches-publics", expect: "nombre_attributions", price: "$0.02" }, // CHANGEMAKER ASSOCIATES LIMITED: FTS award of 16/09/2026
  { path: "/v1/eu/entreprise/CZ/45274649", expect: "denomination", price: "$0.01" }, // ČEZ
  { path: "/v1/eu/entreprise/CH/CHE-107.480.920", expect: "denomination", price: "$0.01" }, // Logitech (Zefix)
  { path: "/v1/eu/entreprise/SK/35763469", expect: "denomination", price: "$0.01" }, // Slovak Telekom
  { path: "/v1/eu/entreprise/FI/0112038-9", expect: "denomination", price: "$0.01" }, // Nokia (PRH)
  { path: "/v1/eu/entreprise/PL/0000006865", expect: "denomination", price: "$0.01" }, // CD Projekt (KRS)
  // Poland (KRS extract, read live): insolvency proceedings and annual-accounts filings, metadata only.
  { path: "/v1/eu/entreprise/PL/0000034143/insolvabilite", expect: "procedures", price: "$0.02" },
  { path: "/v1/eu/entreprise/PL/0000006865/comptes", expect: "nombre_depots", price: "$0.01" }, // CD Projekt
  { path: "/v1/eu/entreprise/EE/12417834", expect: "denomination", price: "$0.01" }, // Bolt Technology
  // 17/09/2026 : tranche 5 Europe : dirigeants et associés estoniens (e-äriregister, RIK, CC BY 4.0, photo quotidienne).
  { path: "/v1/eu/entreprise/EE/10060701/dirigeants", expect: "mandats", price: "$0.01" }, // Swedbank AS
  { path: "/v1/eu/entreprise/EE/14532901/associes", expect: "associes", price: "$0.02" }, // Bolt Operations OÜ
  // 17/09/2026 : tranche 6 Europe : Lituanie, pays neuf (data.gov.lt / API Spinta, CC BY 4.0, cinq photos quotidiennes).
  { path: "/v1/eu/entreprise/LT/304500803", expect: "registre_lt", price: "$0.01" }, // UAB Autotitanas
  { path: "/v1/eu/entreprise/LT/304500803/comptes", expect: "exercices", price: "$0.02" },
  { path: "/v1/eu/entreprise/LT/110518825/insolvabilite", expect: "procedures", price: "$0.02" }, // IS FASHION BALTIC, liquidation pour cause de faillite
  // 18/09/2026 : tranche 7 Europe : avis du registre du commerce finlandais (PRH, en direct).
  { path: "/v1/eu/entreprise/FI/0112038-9/evenements", expect: "evenements", price: "$0.02" }, // Nokia Oyj
  // 18/09/2026 : tranche 8 Europe : publications FOSC/SHAB suisses (SECO, API publique, en direct).
  { path: "/v1/eu/entreprise/CH/CHE-102.732.681/evenements", expect: "publications", price: "$0.02" }, // A.S. Consulta AG
  { path: "/v1/eu/entreprise/CH/CHE-138.657.350/insolvabilite", expect: "procedures", price: "$0.02" }, // Skytender Group Holding AG
  { path: "/v1/eu/entreprise/CY/HE165", expect: "registre_cy", price: "$0.01" }, // Bank of Cyprus Public Company Limited (tranche 9, after the first monthly ingestion)
  { path: "/v1/eu/entreprise/CY/HE165/dirigeants", expect: "mandats", price: "$0.01" },
  { path: "/v1/eu/entreprise/RO/3474203", expect: "registre_ro", price: "$0.01" }, // ORIENT COMEX S.R.L. (tranche 10, after the first monthly ingestion)
  { path: "/v1/eu/entreprise/RO/3474203/dirigeants", expect: "mandats", price: "$0.01" },
  { path: "/v1/eu/entreprise/RO/29023037/insolvabilite", expect: "statuts_procedure", price: "$0.02" }, // ALPIN IMPACT TELECOM SRL, faliment
  { path: "/v1/eu/entreprise/ES/A28582013/marches-publics", expect: "attributions", price: "$0.02" }, // CHM OBRAS E INFRAESTRUCTURAS SA (tranche 11 PLACSP, after the archive backfill)
  { path: "/v1/eu/entreprise/PL/6040248554/marches-publics", expect: "attributions", price: "$0.02" }, // M&M JOB CONNECT Sp. z o.o. (tranche 12 BZP, after the 2021→ backfill)
  { path: "/v1/eu/entreprise/LV/40003245752", expect: "denomination", price: "$0.01" }, // airBaltic
  // 10/09/2026 : tranche 1 Europe : événements de vie et associés lettons (Uzņēmumu reģistrs, CC0).
  { path: "/v1/eu/entreprise/LV/40103637844/evenements", expect: "evenements", price: "$0.02" },
  { path: "/v1/eu/entreprise/LV/40103774127/associes", expect: "associes", price: "$0.02" },
  { path: "/v1/eu/entreprise/LV/40003242737/marches-publics", expect: "nombre_attributions", price: "$0.02" }, // VIRŠI-A: IUB awards (17/09/2026)
  { path: "/v1/eu/entreprise/LV/40003242722/marches-publics-ue", expect: "nombre_avis", price: "$0.02" }, // SIA NORDE: TED award notices matched by national identifier, nine countries (17/09/2026)
  // Croatia (17/09/2026): Sudski registar daily snapshot: profile by OIB, insolvency, court-register entries, filings.
  { path: "/v1/eu/entreprise/HR/92803032010", expect: "registre_hr", price: "$0.01" }, // KOESTLIN d.d.
  { path: "/v1/eu/entreprise/HR/39620744214/insolvabilite", expect: "procedure", price: "$0.02" }, // TIM-PUTEVI: bankruptcy (stečaj)
  { path: "/v1/prospection?naf=62.01Z&departement=75", expect: "resultats", price: "$0.02" },
  { path: "/v1/secteur/62.01Z/benchmarks", expect: "code_naf", price: "$0.05" },
  // 06/09/2026 : `couverture_axes` : les axes évalués et les axes muets, avec leur motif.
  { path: "/v1/score/defaillance/552032534", expect: "couverture_axes", price: "$0.10" },
  { path: "/v1/entreprise/552032534/documents", expect: "actes", price: "$0.02" },
  { path: "/v1/kyb/552032534", expect: "score_completude", price: "$0.90" },
  { path: "/v1/entreprise/552032534/sante", expect: "synthese", price: "$0.15" },
  { path: "/v1/entreprise/552032534/capital", expect: "capital", price: "$0.35" },
  { path: "/v1/intelligence/552032534", expect: "synthese", price: "$1.00" },
  { path: "/v1/rapport/552032534", expect: "(PDF)", price: "$2.00" },
  // 06/09/2026 : associations loi 1901 (RNA + JOAFE) : the Red Cross (W751004076 ;
  // served without a SIREN since 2026-10-21, three Sirene units declare this RNA
  // number) and a search by name ; the notices route is smoked on an association
  // created in the 2026-0035 issue.
  { path: "/v1/association/W751004076", expect: "titre", price: "$0.005" },
  { path: "/v1/associations/recherche?q=croix%20rouge&code_postal=75", expect: "resultats", price: "$0.002" },
  { path: "/v1/association/W011006690/annonces", expect: "couverture", price: "$0.01" },
];

let paid = 0;
let failed = 0;
let calls = 0;
/** API key rail: credits read from x-credits-charged, and responses that did not say it. */
let debited = 0;
let sansDebit = 0;
/** Counts what one 200 cost: the table price on x402 (the quote is capped by MAX_PRICE before the call),
 *  the debit the server reports under the key (checked AFTER the call: no quote is asked with a key). */
function compter(r: Response, price: number): string {
  if (rail.type === "x402") {
    paid += price;
    return `$${price}`;
  }
  const d = creditsDebites(r);
  if (d === null) {
    sansDebit++;
    return "debit not stated";
  }
  debited += d;
  return `$${d} in credits${d > price ? ` ⚠ above the table price $${price}` : ""}`;
}
/** Since 2026-09-06 every paid JSON response carries `provenance[]` with a closed-list
 *  `etat` per block (the common envelope). A paid JSON body without it is a defect,
 *  not a style choice: counted, and reported in the final summary. */
let sansEnveloppe = 0;
const ETATS = new Set(["servi", "absence_mesuree", "absence_non_conclusive", "partiel", "perime", "indisponible", "sans_objet"]);
function enveloppeOk(body: Record<string, unknown>): boolean {
  const provenance = body.provenance;
  if (Array.isArray(provenance) && provenance.length > 0) {
    return provenance.every((p) => p && typeof p === "object" && ETATS.has(String((p as { etat?: unknown }).etat)));
  }
  // The KYB batch carries the envelope INSIDE each found company file.
  const entreprises = body.entreprises;
  if (Array.isArray(entreprises)) {
    return entreprises
      .filter((e) => e && typeof e === "object" && (e as { trouve?: unknown }).trouve === true)
      .every((e) => enveloppeOk(e as Record<string, unknown>));
  }
  return false;
}

/** Pays via one rail, prints a report line, returns the JSON body (null for PDF/error/skip). */
async function call(
  rail: string,
  paidFetch: FetchPaye,
  path: string,
  expect: string,
  price: string,
): Promise<Record<string, unknown> | null> {
  if (Number(price.slice(1)) > maxPrice) {
    console.log(`– [${rail}] ${path} skipped (${price} > MAX_PRICE)`);
    return null;
  }
  const started = Date.now();
  calls++;
  try {
    const r = await paidFetch(`${apiUrl}${path}`, { signal: AbortSignal.timeout(210_000) });
    const ms = Date.now() - started;
    const type = r.headers.get("content-type") ?? "";
    if (r.status !== 200) {
      failed++;
      console.log(`✗ [${rail}] ${path} → HTTP ${r.status} (${ms} ms)`);
      return null;
    }
    if (type.includes("pdf")) {
      const octets = Buffer.from(await r.arrayBuffer());
      conserver(rail, path, "pdf", octets);
      const cout = compter(r, Number(price.slice(1)));
      console.log(`✓ [${rail}] ${path} → PDF ${(octets.byteLength / 1024).toFixed(0)} KB, ${cout} (${ms} ms)`);
      return null;
    }
    const body = (await r.json()) as Record<string, unknown>;
    conserver(rail, path, "json", JSON.stringify(body, null, 1));
    const cout = compter(r, Number(price.slice(1)));
    const enveloppe = enveloppeOk(body);
    if (!enveloppe) sansEnveloppe++;
    console.log(`${expect in body ? "✓" : "?"} [${rail}] ${path} → ${cout} (${ms} ms)${enveloppe ? "" : " ⚠ sans enveloppe provenance[].etat"}`);
    return body;
  } catch (error) {
    failed++;
    console.log(`✗ [${rail}] ${path} → ${String(error).slice(0, 120)}`);
    return null;
  }
}

/**
 * `?format=json` doit rendre SOIT un objet, SOIT 406 non facturé, jamais un
 * PDF. C'est la garantie sur laquelle reposent les clients typés : un module
 * Make, par exemple, ne branche son analyse de réponse que sur le CODE HTTP,
 * jamais sur le Content-Type, et un PDF servi sur un 200 le casse net
 * (« Expected Object, but found Uint8Array », constaté le 02/09/2026).
 * `call()` ne convient pas ici : il compte tout non-200 comme un échec, or le
 * 406 est le succès attendu quand la BNB ne publie pas ce dépôt en JSON.
 */
async function verifierFormatJson(
  rail: string,
  paidFetch: FetchPaye,
  path: string,
): Promise<void> {
  const started = Date.now();
  calls++;
  try {
    const r = await paidFetch(`${apiUrl}${path}`, { signal: AbortSignal.timeout(210_000) });
    const ms = Date.now() - started;
    const type = r.headers.get("content-type") ?? "";
    const debite = r.headers.get("x-credits-charged");
    if (type.includes("pdf")) {
      failed++;
      console.log(`✗ [${rail}] ${path} → PDF servi malgré format=json (${ms} ms)`);
      return;
    }
    const body = (await r.json()) as Record<string, unknown>;
    if (r.status === 406) {
      // Un refus ne se facture jamais : le vérifier ici, pas le supposer.
      const gratuit = debite === null || Number(debite) === 0;
      if (body.error !== "json_indisponible" || !gratuit) {
        failed++;
        console.log(`✗ [${rail}] ${path} → 406 inattendu (error=${String(body.error)}, débité=${String(debite)})`);
        return;
      }
      conserver(rail, path, "json", JSON.stringify(body, null, 1));
      console.log(`✓ [${rail}] ${path} → 406 json_indisponible, NON facturé (${ms} ms)`);
      return;
    }
    if (r.status !== 200) {
      failed++;
      console.log(`✗ [${rail}] ${path} → HTTP ${r.status} (${ms} ms)`);
      return;
    }
    conserver(rail, path, "json", JSON.stringify(body, null, 1));
    console.log(`✓ [${rail}] ${path} → JSON structuré, ${compter(r, 0.15)} (${ms} ms)`);
  } catch (error) {
    failed++;
    console.log(`✗ [${rail}] ${path} → ${String(error).slice(0, 120)}`);
  }
}

/**
 * `/v1/marches/expirations`, et pourquoi elle a sa propre vérification.
 *
 * Cette route a coûté de l'argent pour rien le 03/09/2026 : 67 SECONDES à
 * froid, alors qu'un module Make coupe à ~40 s. Le journal du service porte la
 * trace exacte, `responseTime: 39910` avec `x-credits-charged: 0.05` : le
 * client avait abandonné, notre API a terminé et FACTURÉ. Personne ne doit
 * payer une réponse qu'il n'a pas reçue.
 *
 * Cause : la requête touchait 129 180 pages (≈ 1 Go) pour servir 50 lignes.
 * Corrigée par le lot fdc5792 (pagination sur les seules colonnes indexées,
 * index couvrant + VACUUM) ; mesure après correctif : 2 620 pages, 1,2 s.
 *
 * ⚠️ `call()` NE CONVIENT PAS pour l'éprouver : il journalise la durée mais
 * n'asserte JAMAIS dessus. La route reviendrait à 67 s qu'il l'afficherait en
 * VERT. Or ici le défaut EST la durée. D'où ce contrôle dédié, avec un plafond
 * franc, et le plafond n'est pas décoratif : au-delà, un client Make ne reçoit
 * rien tout en payant.
 */
const PLAFOND_EXPIRATIONS_MS = 20_000;

async function verifierExpirations(
  rail: string,
  paidFetch: FetchPaye,
  path: string,
): Promise<void> {
  const started = Date.now();
  calls++;
  try {
    const r = await paidFetch(`${apiUrl}${path}`, { signal: AbortSignal.timeout(210_000) });
    const ms = Date.now() - started;
    if (r.status !== 200) {
      failed++;
      console.log(`✗ [${rail}] ${path} → HTTP ${r.status} (${ms} ms)`);
      return;
    }
    const body = (await r.json()) as Record<string, unknown>;
    conserver(rail, path, "json", JSON.stringify(body, null, 1));
    const cout = compter(r, 0.05);
    const marches = body.marches as unknown[] | undefined;
    // La réponse doit être COMPLÈTE, sinon un plafond de latence se satisferait
    // d'une page vide servie vite.
    if (!Array.isArray(marches) || marches.length === 0 || typeof body.total_marches !== "number") {
      failed++;
      console.log(`✗ [${rail}] ${path} → corps incomplet (marches=${marches?.length}, total=${String(body.total_marches)})`);
      return;
    }
    if (ms > PLAFOND_EXPIRATIONS_MS) {
      failed++;
      console.log(`✗ [${rail}] ${path} → ${ms} ms > ${PLAFOND_EXPIRATIONS_MS} ms : un client Make aurait été coupé APRÈS avoir payé`);
      return;
    }
    console.log(`✓ [${rail}] ${path} → ${marches.length} marchés sur ${body.total_marches}, ${cout} (${ms} ms)`);
  } catch (error) {
    failed++;
    console.log(`✗ [${rail}] ${path} → ${String(error).slice(0, 120)}`);
  }
}

console.log(ligneRail(rail));
console.log(account ? `Wallet: ${account.address}\nAPI: ${apiUrl}\nAssets: ${RAILS.map((r) => r[0]).join(" + ")}\n` : `API: ${apiUrl}\n`);
// Colruyt : société belge dont les comptes déposés sont nombreux et stables.
const BE_ENTREPRISE = "0400378485";
let documentId: { type: string; id: string } | null = null;
let surveillanceFaite = false;
for (const [rail, paidFetch] of RAILS) {
  for (const c of CALLS) {
    const body = await call(rail, paidFetch, c.path, c.expect, c.price);
    // Since 2026-09-19 articles and minutes (`actes`) are served to API-key accounts
    // only (401 compte_requis without a key, no quote): this x402 run buys a balance
    // sheet. examples/smoke-jautiva-2026-09-19.ts checks the 401 for free.
    if (c.path.endsWith("/documents") && body && !documentId) {
      const bilans = body.bilans as Array<{ id: string }> | undefined;
      if (bilans?.[0]) documentId = { type: "bilans", id: bilans[0].id };
    }
  }
  if (documentId) {
    await call(rail, paidFetch, `/v1/documents/${documentId.type}/${documentId.id}`, "(PDF)", "$0.10");
  } else {
    console.log(`– [${rail}] PDF document skipped (no balance sheet in the list response)`);
  }

  // -- Belgian filings: list, then fetch one deposit by its reference --------
  const comptes = await call(rail, paidFetch, `/v1/eu/entreprise/BE/${BE_ENTREPRISE}/comptes`, "nombre_depots", "$0.01");
  // Dépôt le plus RÉCENT : tri explicite sur la référence (AAAA-NNNNNNNN) :
  // l'API liste du plus récent au plus ancien, et les dépôts très anciens
  // (ex. 1981) ne sont plus servis par la NBB → .at(-1) piochait un 404
  // (constaté au smoke du 29/07, appel non facturé).
  const depot = (comptes?.depots as Array<{ reference?: string }> | undefined)
    ?.filter((d): d is { reference: string } => !!d.reference)
    .sort((a, b) => b.reference.localeCompare(a.reference))[0];
  if (depot?.reference) {
    await call(rail, paidFetch, `/v1/eu/entreprise/BE/${BE_ENTREPRISE}/comptes/${depot.reference}`, "reference", "$0.15");
    await verifierFormatJson(rail, paidFetch, `/v1/eu/entreprise/BE/${BE_ENTREPRISE}/comptes/${depot.reference}?format=json`);
  } else {
    console.log(`– [${rail}] Belgian deposit skipped (no reference in the list response)`);
  }

  // Deux appels : la fenêtre par défaut, puis une fenêtre + filtre CPV qu'aucun
  // appel précédent n'a réchauffée : c'est le cas FROID qui avait coûté 67 s.
  await verifierExpirations(rail, paidFetch, "/v1/marches/expirations");
  await verifierExpirations(rail, paidFetch, "/v1/marches/expirations?fenetre_mois=18&cpv=45");

  // -- Watchlist: create → renew → stop (only once; stopping is free) --------
  // No `duree` on purpose: see the header: this is the compatibility check.
  if (!surveillanceFaite) {
    surveillanceFaite = true;
    const cibles = "552032534,542065479";
    const creee = await call(rail, paidFetch, `/v1/surveillance/creer?cibles=${cibles}`, "surveillance_id", "$0.10");
    const jeton = creee?.surveillance_id as string | undefined;
    if (jeton) {
      await call(rail, paidFetch, `/v1/surveillance/${jeton}/renouveler?cibles=${cibles}`, "expire_le", "$0.10");
      // Arrêt GRATUIT : ne laisse pas tourner une surveillance de 30 jours.
      const arret = await fetchRail(`${apiUrl}/v1/surveillance/${jeton}/arreter`, { signal: AbortSignal.timeout(30_000) });
      console.log(`${arret.ok ? "✓" : "✗"} [${rail}] watchlist stopped (free) → HTTP ${arret.status}`);
    } else {
      console.log(`– [${rail}] watchlist renewal skipped (no token returned)`);
    }
  }
}
// recap.json (conservation rule): the rail, what was called, what it cost, what failed.
writeFileSync(
  join(dossierResultats, "recap.json"),
  JSON.stringify(
    {
      rail: rail.type,
      api: apiUrl,
      actifs: account ? RAILS.map((r) => r[0]) : [],
      appels: calls,
      echecs: failed,
      sans_enveloppe: sansEnveloppe,
      ...(rail.type === "x402"
        ? { depense_estimee_usd: Number(paid.toFixed(3)) }
        : { credits_debites_usd: Number(debited.toFixed(3)), reponses_sans_debit_dit: sansDebit }),
    },
    null,
    1,
  ),
);
if (rail.type === "x402") {
  console.log(`\nTotal paid: ~$${paid.toFixed(3)}, failures: ${failed}, paid JSON bodies without the provenance envelope: ${sansEnveloppe}`);
} else {
  console.log(`\nTotal debited: $${debited.toFixed(3)} in credits (${sansDebit} response(s) without x-credits-charged); failures: ${failed}; JSON bodies without the provenance envelope: ${sansEnveloppe}`);
}
console.log(`Every paid response was saved under ${dossierResultats}/`);
console.log(
  rail.type === "x402"
    ? "Every 200 response above was settled on-chain via x402 before being released."
    : "Every 200 response above was debited in credits through the API key; nothing was settled on-chain.",
);
