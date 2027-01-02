import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import vm from "node:vm";

const DEFAULTS = {
  serverUrl: "https://nsfwnbi.nsf.or.th",
  siteContentUrl: "nsf",
  restApiVersion: "3.27",
  datasourceLuid: "08ae6a5c-4b0d-418f-8881-95a11ed5ab28"
};

const YEAR_AD = Number(process.argv[2] || 2026);
if (![2026,2027].includes(YEAR_AD)) throw new Error("Unsupported dashboard year");
const current = YEAR_AD === 2027;
const liveName = current ? "tableau-2570.js" : "tableau-live.js";
const liveKey = current ? "NSF_TABLEAU_2570" : "NSF_TABLEAU_LIVE";
const HISTORY_START_YEAR_AD = 2015;
const YEAR_BE = YEAR_AD + 543;
const PRIOR_YEAR_AD = YEAR_AD - 1;
const PRIOR_YEAR_BE = PRIOR_YEAR_AD + 543;
const PERIOD_START = `${YEAR_AD}-01-01`;
const PERIOD_END = `${YEAR_AD}-12-31`;
const PRIOR_PERIOD_START = `${PRIOR_YEAR_AD}-01-01`;
const DATA_FILE = new URL("../data/2569.js", import.meta.url);
const LIVE_FILE = new URL(`../data/${liveName}`, import.meta.url);
const INDEX_FILE = new URL("../index.html", import.meta.url);
const THAI_MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const CHANNEL_NAMES = new Map([
  ["บ. ทรู มันนี่ จำกัด", "ทรูมันนี่"],
  ["ธ. กรุงไทย จำกัด (มหาชน)", "ธ.กรุงไทย"],
  ["ธ. กสิกรไทย จำกัด (มหาชน)", "ธ.กสิกรไทย"],
  ["บ. แอดวานซ์ เอ็มเปย์ จำกัด", "แอดวานซ์ เอ็มเปย์"],
  ["กองทุนการออมแห่งชาติ (agent)", "กอช. (agent)"],
  ["ธ. ออมสิน", "ธ.ออมสิน"],
  ["ธ. เพื่อการเกษตรและสหกรณ์การเกษตร", "ธ.ก.ส."],
  ["สำนักงานคลังจังหวัด", "สนง.คลังจังหวัด"],
  ["บริษัท ช้อปปี้เพย์ (ประเทศไทย) จำกัด", "ช้อปปี้เพย์"],
  ["ร้านเซเว่นอีเลฟเว่น", "เซเว่นอีเลฟเว่น"],
  ["กองทุนการออมแห่งชาติ", "กอช. (สำนักงาน)"],
  ["บริษัท ฟอร์ท สมาร์ท เซอร์วิส จำกัด(มหาชน)(บุญเติม)", "บุญเติม"],
  ["ธ. อาคารสงเคราะห์", "ธ.อาคารสงเคราะห์"],
  ["บริษัท ซีพี แอ็กซ์ตร้า จำกัด (มหาชน)", "ซีพี แอ็กซ์ตร้า"]
]);
const CHANNEL_TYPE_LABELS = new Map([
  ["1", "เคาน์เตอร์ / สาขา"],
  ["2", "ตู้เติมเงิน"],
  ["3", "แอป / e-Wallet"],
  ["4", "ไม่ทราบ"],
  ["5", "โมบายแบงก์กิ้ง"],
  ["6", "ตัวแทน / เจ้าหน้าที่"]
]);
const STATUS_LABELS = new Map([
  ["A", "ปกติ"],
  ["A3", "ปกติ (สถานะย่อย)"],
  ["Q", "ลาออก"],
  ["R1", "ลาออก"],
  ["R3", "ลาออก"],
  ["C", "ไม่ทราบ"]
]);
const PREFERRED_GENDER_FIELDS = ["เพศ", "GENDER_NAME", "GENDER", "SEX_NAME", "SEX", "เพศสมาชิก"];
const PREFERRED_CAMPAIGN_FIELDS = [
  "CAMPAIGN_NAME", "NAME_CAMPAIGN", "CAMPAIGN", "CAMPAIGN_CODE", "CAMPAIGN_ID",
  "ชื่อแคมเปญ", "แคมเปญ", "รหัสแคมเปญ", "ชื่อโครงการ", "โครงการ",
  "PROJECT_NAME", "PROJECT_CODE"
];
const AGE_GROUPS = [
  { label: "15–19 ปี", min: 15, max: 19 },
  { label: "20–24 ปี", min: 20, max: 24 },
  { label: "25–29 ปี", min: 25, max: 29 },
  { label: "30–39 ปี", min: 30, max: 39 },
  { label: "40–49 ปี", min: 40, max: 49 },
  { label: "50–59 ปี", min: 50, max: 59 },
  { label: "60 ปีขึ้นไป", min: 60, max: null },
  { label: "ไม่ระบุอายุ", unknown: true }
];

const serverUrl = (process.env.TABLEAU_SERVER_URL || DEFAULTS.serverUrl).replace(/\/$/, "");
const siteContentUrl = process.env.TABLEAU_SITE_CONTENT_URL || DEFAULTS.siteContentUrl;
const restApiVersion = process.env.TABLEAU_REST_API_VERSION || DEFAULTS.restApiVersion;
const datasourceLuid = process.env.TABLEAU_DATASOURCE_LUID || DEFAULTS.datasourceLuid;
const patName = requireSecret("TABLEAU_PAT_NAME");
const patSecret = requireSecret("TABLEAU_PAT_SECRET");

function requireSecret(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not configured`);
  return value;
}

function describeNetworkError(error) {
  const details = [error?.message || "unknown network error"];
  if (error?.cause?.code) details.push(`code=${error.cause.code}`);
  if (error?.cause?.message && error.cause.message !== error?.message) {
    details.push(`cause=${error.cause.message}`);
  }
  return details.join("; ");
}

async function requestJson(url, init, label) {
  let response;
  try {
    response = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(90_000),
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        ...init.headers
      }
    });
  } catch (error) {
    throw new Error(`${label} could not reach Tableau Server: ${describeNetworkError(error)}`);
  }

  const text = await response.text();
  let body = {};
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = { message: text.slice(0, 300) };
    }
  }

  if (!response.ok) {
    const safeMessage = body?.error?.detail || body?.error?.summary || body?.message || "No error detail returned";
    throw new Error(`${label} failed with HTTP ${response.status}: ${safeMessage}`);
  }
  if (body?.error && Object.keys(body.error).length) {
    const safeMessage = body.error.detail || body.error.summary || "Tableau returned a query error";
    throw new Error(`${label} failed: ${safeMessage}`);
  }
  return body;
}

async function signIn() {
  const body = await requestJson(
    `${serverUrl}/api/${restApiVersion}/auth/signin`,
    {
      method: "POST",
      body: JSON.stringify({
        credentials: {
          personalAccessTokenName: patName,
          personalAccessTokenSecret: patSecret,
          site: { contentUrl: siteContentUrl }
        }
      })
    },
    "PAT sign-in"
  );
  const token = body?.credentials?.token;
  if (!token) throw new Error("PAT sign-in succeeded but returned no credentials token");
  return token;
}

async function signOut(token) {
  try {
    await fetch(`${serverUrl}/api/${restApiVersion}/auth/signout`, {
      method: "POST",
      signal: AbortSignal.timeout(30_000),
      headers: { "X-Tableau-Auth": token }
    });
  } catch {
    // The Tableau session expires automatically. Do not hide a completed sync.
  }
}

function calculation(fieldCaption, formula) {
  return { fieldCaption, fieldAlias: fieldCaption, calculation: formula };
}

function periodFilters(types, minDate = PERIOD_START, maxDate = PERIOD_END) {
  return [
    {
      field: { fieldCaption: "TYPE" },
      filterType: "SET",
      values: types,
      exclude: false
    },
    {
      field: { fieldCaption: "TR_DATE" },
      filterType: "QUANTITATIVE_DATE",
      quantitativeFilterType: "RANGE",
      minDate,
      maxDate
    }
  ];
}

async function queryDatasource(token, label, fields, types, range = {}) {
  const body = await requestJson(
    `${serverUrl}/api/v1/vizql-data-service/query-datasource`,
    {
      method: "POST",
      headers: { "X-Tableau-Auth": token },
      body: JSON.stringify({
        datasource: { datasourceLuid },
        query: { fields, filters: periodFilters(types, range.minDate, range.maxDate) },
        options: { debug: false, disaggregate: false, returnFormat: "OBJECTS" }
      })
    },
    label
  );
  if (!Array.isArray(body?.data)) throw new Error(`${label} returned no aggregate rows`);
  return body.data;
}

async function readDatasourceMetadata(token) {
  const body = await requestJson(
    `${serverUrl}/api/v1/vizql-data-service/read-metadata`,
    {
      method: "POST",
      headers: { "X-Tableau-Auth": token },
      body: JSON.stringify({ datasource: { datasourceLuid } })
    },
    "Approved aggregate field metadata check"
  );
  return new Set(
    (Array.isArray(body?.data) ? body.data : [])
      .map((field) => field?.fieldCaption)
      .filter((caption) => typeof caption === "string")
  );
}

function resolveGenderField(captions) {
  for (const field of PREFERRED_GENDER_FIELDS) {
    if (captions.has(field)) return field;
  }
  const matches = [...captions].filter((field) => /gender|sex|เพศ/i.test(field));
  if (matches.length === 1) return matches[0];
  throw new Error(`Could not resolve one approved gender aggregate field (matched ${matches.length})`);
}

function resolveCampaignField(captions) {
  for (const field of PREFERRED_CAMPAIGN_FIELDS) {
    if (captions.has(field)) return field;
  }
  const matches = [...captions].filter((field) => /campaign|แคมเปญ|โครงการ/i.test(field));
  if (matches.length === 1) return matches[0];
  throw new Error(`Could not resolve one approved campaign aggregate field (matched ${matches.length})`);
}

function expectSingleRow(rows, label) {
  if (rows.length !== 1 || !rows[0] || typeof rows[0] !== "object") {
    throw new Error(`${label} expected exactly one aggregate row`);
  }
  return rows[0];
}

function numberField(row, name, label) {
  const raw = row?.[name];
  if (raw === null || raw === undefined || raw === "") {
    throw new Error(`${label} is missing aggregate field ${name}`);
  }
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error(`${label} is missing aggregate field ${name}`);
  return value;
}

function textField(row, name, label) {
  const value = row?.[name];
  if (value === null || value === undefined || value === "") return "ไม่ระบุ";
  if (typeof value !== "string" && typeof value !== "number") {
    throw new Error(`${label} has an invalid aggregate dimension`);
  }
  return String(value).trim() || "ไม่ระบุ";
}

function normalizeDate(value, label, minDate = PERIOD_START, maxDate = PERIOD_END) {
  const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) throw new Error(`${label} returned an invalid maximum TR_DATE`);
  const iso = `${match[1]}-${match[2]}-${match[3]}`;
  if (iso < minDate || iso > maxDate) throw new Error(`${label} returned TR_DATE outside the approved range`);
  return iso;
}

function roundMoney(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function thaiDate(iso) {
  const [year, month, day] = iso.split("-").map(Number);
  return `${day} ${THAI_MONTHS[month - 1]} ${year + 543}`;
}

function sum(rows, field) {
  return rows.reduce((total, row) => total + Number(row[field] || 0), 0);
}

function assertClose(actual, expected, tolerance, label) {
  if (Math.abs(actual - expected) > tolerance) {
    throw new Error(`${label} did not reconcile with the Tableau summary`);
  }
}

function loadBaseData(source) {
  const context = { window: {} };
  vm.runInNewContext(source, context, { timeout: 1_000, filename: "data/2569.js" });
  if (!context.window.NSF_DATA) throw new Error("Could not read the current dashboard snapshot");
  return context.window.NSF_DATA;
}

function monthlyRows(rows, asOf, label = "Monthly query", minDate = PERIOD_START, maxDate = PERIOD_END) {
  return rows
    .map((row) => {
      const monthDate = normalizeDate(textField(row, "month", label), label, minDate, maxDate);
      const key = monthDate.slice(0, 7);
      const monthIndex = Number(key.slice(5, 7)) - 1;
      return {
        key,
        label: THAI_MONTHS[monthIndex],
        members: Math.round(numberField(row, "members", label)),
        money: roundMoney(numberField(row, "money", label)),
        memberAsOf: thaiDate(asOf),
        moneyAsOf: thaiDate(asOf),
        ...(key === asOf.slice(0, 7) && Number(asOf.slice(8, 10)) < new Date(Date.UTC(Number(asOf.slice(0, 4)), monthIndex + 1, 0)).getUTCDate() ? { partial: true } : {})
      };
    })
    .sort((a, b) => a.key.localeCompare(b.key));
}

function dailyRows(rows, asOf, label = "Daily query", minDate = PERIOD_START, maxDate = PERIOD_END) {
  const byDate = new Map();
  for (const row of rows) {
    const date = normalizeDate(textField(row, "date", label), label, minDate, maxDate);
    if (date > asOf) throw new Error(`${label} returned a date after the Tableau as-of date`);
    if (byDate.has(date)) throw new Error(`${label} returned duplicate aggregate rows for ${date}`);
    const members = Math.round(numberField(row, "members", label));
    if (!Number.isInteger(members) || members < 0) {
      throw new Error(`${label} returned an invalid member count for ${date}`);
    }
    byDate.set(date, members);
  }

  const daily = [];
  const cursor = new Date(`${minDate}T00:00:00Z`);
  const last = new Date(`${asOf}T00:00:00Z`);
  while (cursor <= last) {
    const date = cursor.toISOString().slice(0, 10);
    daily.push({ date, members: byDate.get(date) || 0 });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return daily;
}

function channelRows(rows) {
  return rows
    .map((row) => {
      const full = textField(row, "name", "Channel query");
      return {
        name: CHANNEL_NAMES.get(full) || full,
        full,
        members: Math.round(numberField(row, "members", "Channel query")),
        money: roundMoney(numberField(row, "money", "Channel query"))
      };
    })
    .sort((a, b) => b.members - a.members || b.money - a.money);
}

function channelTypeRows(rows) {
  return rows
    .map((row) => {
      const code = textField(row, "code", "Channel-type query");
      return {
        code,
        label: CHANNEL_TYPE_LABELS.get(code) || `รหัส ${code}`,
        members: Math.round(numberField(row, "members", "Channel-type query")),
        money: roundMoney(numberField(row, "money", "Channel-type query"))
      };
    })
    .sort((a, b) => b.members - a.members || b.money - a.money);
}

function dimensionRows(rows, label) {
  const grouped = new Map();
  for (const row of rows) {
    const name = textField(row, "name", label);
    const current = grouped.get(name) || { name, members: 0, money: 0 };
    current.members += Math.round(numberField(row, "members", label));
    current.money = roundMoney(current.money + numberField(row, "money", label));
    grouped.set(name, current);
  }
  return [...grouped.values()].sort((a, b) => b.members - a.members || b.money - a.money || a.name.localeCompare(b.name, "th"));
}

function validateDimensionRows(rows, totalMembers, totalMoney, label) {
  if (!rows.length) throw new Error(`${label} returned no aggregate groups`);
  for (const row of rows) {
    if (!row.name || !Number.isInteger(row.members) || row.members < 0 || !Number.isFinite(row.money) || row.money < 0) {
      throw new Error(`${label} returned an invalid aggregate group`);
    }
  }
  assertClose(sum(rows, "members"), totalMembers, 0, `${label} member counts`);
  assertClose(roundMoney(sum(rows, "money")), totalMoney, 1, `${label} money`);
  return rows;
}

function statusRows(rows, totalMembers, totalMoney) {
  return validateDimensionRows(
    dimensionRows(rows, "Status aggregate query"),
    totalMembers,
    totalMoney,
    "Status aggregate query"
  ).map((row) => ({
    code: row.name,
    name: `${row.name} · ${STATUS_LABELS.get(row.name) || "ยังไม่ยืนยันความหมาย"}`,
    label: STATUS_LABELS.get(row.name) || "ยังไม่ยืนยันความหมาย",
    members: row.members,
    money: row.money
  }));
}

function topRowsWithOther(rows, limit, unit) {
  const top = rows.slice(0, limit);
  const rest = rows.slice(limit);
  if (!rest.length) return top;
  top.push({
    name: `${unit}อื่นๆ (${rest.length} ${unit})`,
    members: sum(rest, "members"),
    money: roundMoney(sum(rest, "money"))
  });
  return top;
}

function campaignRows(rows, totalMembers, totalMoney) {
  return validateDimensionRows(
    dimensionRows(rows, "Campaign aggregate query"),
    totalMembers,
    totalMoney,
    "Campaign aggregate query"
  ).map((row) => {
    const isUnassigned = row.name === "ไม่ระบุ" || row.name === "-";
    return {
      code: isUnassigned ? "-" : row.name,
      name: isUnassigned ? "ไม่มีแคมเปญ" : row.name,
      members: row.members,
      money: row.money
    };
  });
}

function formatNumber(value) {
  return Math.round(Number(value) || 0).toLocaleString("en-US");
}

function formatPercent(value, total) {
  return total ? `${(value / total * 100).toFixed(1)}%` : "0.0%";
}

function averageMoney(row) {
  return row?.members ? row.money / row.members : 0;
}

function latestFindings({ totals, channels, campaigns, ages, occupations, regions, provinces, genders, months, asOf, displayDate }) {
  const findings = [];
  const overallAverage = totals.members ? totals.money / totals.members : 0;
  const topChannel = channels[0];
  const topThreeChannels = channels.slice(0, 3);
  const topThreeMembers = sum(topThreeChannels, "members");
  const noCampaign = campaigns.find((row) => row.code === "-" || /ไม่มีแคมเปญ|ไม่ระบุ/.test(row.name));
  const topNamedCampaign = campaigns.find((row) => row !== noCampaign);
  const topAge = [...ages].sort((a, b) => b.members - a.members)[0];
  const topOccupation = occupations[0];
  const topRegionMembers = regions[0];
  const topRegionMoney = [...regions].sort((a, b) => b.money - a.money)[0];


  if (topChannel) {
    findings.push({
      title: `${topChannel.name} เป็นช่องทางหลัก ${formatPercent(topChannel.members, totals.members)}`,
      body: `${formatNumber(topChannel.members)} คน เงินงวดแรก ${formatNumber(topChannel.money)} บาท เฉลี่ย ${formatNumber(averageMoney(topChannel))} บาท/คน เทียบค่าเฉลี่ยรวม ${formatNumber(overallAverage)} บาท/คน`,
      tone: topChannel.members / totals.members >= 0.4 ? "warn" : "neutral"
    });
  }

  if (topThreeChannels.length === 3) {
    findings.push({
      title: `3 ช่องทางแรกคิดเป็น ${formatPercent(topThreeMembers, totals.members)} ของสมาชิกใหม่`,
      body: `${topThreeChannels.map((row) => row.name).join(" + ")} รวม ${formatNumber(topThreeMembers)} คน การกระจุกตัวระดับนี้ควรติดตามความต่อเนื่องของช่องทางหลัก`,
      tone: topThreeMembers / totals.members >= 0.75 ? "warn" : "neutral"
    });
  }

  if (topNamedCampaign) {
    const assignedMembers = totals.members - Number(noCampaign?.members || 0);
    findings.push({
      title: `${topNamedCampaign.name} เป็นแคมเปญที่มีสมาชิกสูงสุด`,
      body: `${formatNumber(topNamedCampaign.members)} คน (${formatPercent(topNamedCampaign.members, totals.members)}) เงินงวดแรก ${formatNumber(topNamedCampaign.money)} บาท เฉลี่ย ${formatNumber(averageMoney(topNamedCampaign))} บาท/คน; สมาชิกที่มีรหัสแคมเปญรวม ${formatNumber(assignedMembers)} คน (${formatPercent(assignedMembers, totals.members)})`,
      tone: "neutral"
    });
  }

  if (topAge) {
    findings.push({
      title: `${topAge.label || topAge.name} เป็นช่วงอายุที่มีสมาชิกมากที่สุด`,
      body: `${formatNumber(topAge.members)} คน (${formatPercent(topAge.members, totals.members)}) เงินงวดแรก ${formatNumber(topAge.money)} บาท เฉลี่ย ${formatNumber(averageMoney(topAge))} บาท/คน`,
      tone: "neutral"
    });
  }

  if (topOccupation) {
    findings.push({
      title: `${topOccupation.name} เป็นกลุ่มอาชีพหลัก`,
      body: `${formatNumber(topOccupation.members)} คน (${formatPercent(topOccupation.members, totals.members)}) เงินงวดแรก ${formatNumber(topOccupation.money)} บาท เฉลี่ย ${formatNumber(averageMoney(topOccupation))} บาท/คน`,
      tone: "neutral"
    });
  }

  if (topRegionMembers && topRegionMoney) {
    findings.push({
      title: `${topRegionMembers.name} มีสมาชิกใหม่มากที่สุด`,
      body: `${formatNumber(topRegionMembers.members)} คน (${formatPercent(topRegionMembers.members, totals.members)}); ส่วน${topRegionMoney.name}มีเงินงวดแรกสูงสุด ${formatNumber(topRegionMoney.money)} บาท (${formatPercent(topRegionMoney.money, totals.money)})`,
      tone: "neutral"
    });
  }

  const topGender = [...genders].sort((a, b) => b.members - a.members)[0];
  if (topGender) findings.push({
    title: `สมาชิกเพศ${topGender.name}มีสัดส่วน ${formatPercent(topGender.members, totals.members)}`,
    body: `จำนวน ${formatNumber(topGender.members)} คน จากสมาชิกใหม่ทั้งหมด ${formatNumber(totals.members)} คน ณ ${displayDate} ใช้ประกอบการออกแบบการสื่อสารให้เหมาะกับกลุ่มสมาชิก`,
    tone: "neutral"
  });
  const topProvince = [...provinces].filter(row => !row.name.startsWith("จังหวัดอื่นๆ")).sort((a, b) => b.members - a.members)[0];
  if (topProvince) findings.push({
    title: `${topProvince.name} มีสมาชิกใหม่สูงสุดรายจังหวัด`,
    body: `${formatNumber(topProvince.members)} คน คิดเป็น ${formatPercent(topProvince.members, totals.members)} ของสมาชิกใหม่ทั้งหมด เป็นพื้นที่สำคัญสำหรับศึกษาช่องทางเข้าถึงสมาชิก`,
    tone: "neutral"
  });
  const lastDay = new Date(Date.UTC(Number(asOf.slice(0,4)), Number(asOf.slice(5,7)), 0)).getUTCDate();
  const completeMonths = months.filter(row => row.key < asOf.slice(0,7) || (row.key === asOf.slice(0,7) && Number(asOf.slice(8,10)) === lastDay));
  const peakMonth = [...completeMonths].sort((a, b) => b.members - a.members)[0];
  if (peakMonth) findings.push({
    title: `${peakMonth.label} เป็นเดือนที่มีสมาชิกใหม่สูงสุด`,
    body: `${formatNumber(peakMonth.members)} คน เมื่อเทียบเฉพาะ ${completeMonths.length} เดือนที่มีข้อมูลครบเดือนในปี ${Number(asOf.slice(0,4))+543} ควรศึกษากิจกรรมและช่องทางในเดือนนี้เพื่อใช้วางแผนต่อ`,
    tone: "neutral"
  });

  return findings;
}

function ageCondition(group) {
  if (group.unknown) {
    return `ISNULL([วดป_วันเกิด]) OR YEAR([วดป_วันเกิด]) > ${YEAR_AD} OR ${YEAR_AD} - YEAR([วดป_วันเกิด]) < 15`;
  }
  const upper = group.max === null ? "" : ` AND ${YEAR_AD} - YEAR([วดป_วันเกิด]) <= ${group.max}`;
  return `NOT ISNULL([วดป_วันเกิด]) AND ${YEAR_AD} - YEAR([วดป_วันเกิด]) >= ${group.min}${upper}`;
}

function ageFields() {
  return AGE_GROUPS.flatMap((group, index) => {
    const condition = ageCondition(group);
    return [
      calculation(`ageMembers${index}`, `COUNTD(IF ${condition} THEN [INVESTOR_CODE] END)`),
      calculation(`ageMoney${index}`, `SUM(IF ${condition} THEN [PRINCIPLE] ELSE 0 END)`)
    ];
  });
}

function ageRows(row, totalMembers, totalMoney) {
  const rows = AGE_GROUPS.map((group, index) => ({
    label: group.label,
    members: Math.round(numberField(row, `ageMembers${index}`, "Age aggregate query")),
    money: roundMoney(numberField(row, `ageMoney${index}`, "Age aggregate query"))
  }));
  for (const item of rows) {
    if (!Number.isInteger(item.members) || item.members < 0 || !Number.isFinite(item.money) || item.money < 0) {
      throw new Error("Age aggregate query returned an invalid value");
    }
  }
  assertClose(sum(rows, "members"), totalMembers, 0, "Age member counts");
  assertClose(roundMoney(sum(rows, "money")), totalMoney, 1, "Age money");
  return rows.filter((item) => item.members > 0 || item.money > 0);
}


function validateHistoryMonths(rows, asOf, year, totalMembers, totalMoney) {
  const label = `Historical monthly query ${year + 543}`;
  const byMonth = new Map();
  for (const row of rows) {
    if (byMonth.has(row.key) || !row.key.startsWith(`${year}-`) ||
        row.key > asOf.slice(0, 7) || !Number.isInteger(row.members) ||
        row.members < 0 || !Number.isFinite(row.money) || row.money < 0) {
      throw new Error(`${label} returned invalid or duplicate aggregate months`);
    }
    byMonth.set(row.key, row);
  }
  if (!Number.isSafeInteger(totalMembers) || totalMembers < 1 ||
      !Number.isFinite(totalMoney) || totalMoney < 0) {
    throw new Error(`${label} summary is outside the approved range (members=${totalMembers}, money=${totalMoney})`);
  }
  assertClose(sum(rows, "members"), totalMembers, Math.max(10, totalMembers * 0.02), `${label} members`);
  assertClose(roundMoney(sum(rows, "money")), totalMoney, 1, `${label} money`);
  // A missing group is zero only after a successful query reconciles with its summary.
  return Array.from({ length: Number(asOf.slice(5, 7)) }, (_, index) => {
    const key = `${year}-${String(index + 1).padStart(2, "0")}`;
    return byMonth.get(key) || {
      key, label: THAI_MONTHS[index], members: 0, money: 0,
      memberAsOf: thaiDate(asOf), moneyAsOf: thaiDate(asOf),
      ...(index + 1 === Number(asOf.slice(5, 7)) &&
        Number(asOf.slice(8, 10)) < new Date(Date.UTC(year, index + 1, 0)).getUTCDate()
        ? { partial: true } : {})
    };
  });
}

async function queryHistoryYear(token, year, currentAsOf) {
  const asOf = `${year}${currentAsOf.slice(4)}`;
  const range = { minDate: `${year}-01-01`, maxDate: asOf };
  const label = `Historical year ${year + 543}`;
  const [summaryRows, monthRows] = await Promise.all([
    queryDatasource(token, `${label} summary`, [
      calculation("members", "COUNTD([INVESTOR_CODE])"),
      calculation("money", "SUM([PRINCIPLE])")
    ], ["1", "3"], range),
    queryDatasource(token, `${label} months`, [
      { fieldCaption: "TR_DATE", function: "TRUNC_MONTH", fieldAlias: "month", sortPriority: 1 },
      { fieldCaption: "INVESTOR_CODE", function: "COUNTD", fieldAlias: "members" },
      { fieldCaption: "PRINCIPLE", function: "SUM", fieldAlias: "money" }
    ], ["1", "3"], range)
  ]);
  if (!monthRows.length && (!summaryRows.length ||
      (summaryRows.length === 1 && Number(summaryRows[0].members) === 0))) return null;
  const summary = expectSingleRow(summaryRows, label);
  const members = numberField(summary, "members", label);
  const money = roundMoney(numberField(summary, "money", label));
  const months = validateHistoryMonths(
    monthlyRows(monthRows, asOf, label, range.minDate, range.maxDate),
    asOf, year, members, money
  );
  return { year: year + 543, asOf, members, money, months };
}


function cumulativeMonthEnds(year) {
  return Array.from({ length: 12 }, (_, index) =>
    new Date(Date.UTC(year, index + 1, 0)).toISOString().slice(0, 10));
}

function validateCumulativeYear(row, year) {
  const label = `Full-year cumulative query ${year + 543}`;
  const members = numberField(row, "members", label);
  if (!Number.isSafeInteger(members) || members < 1) {
    throw new Error(`${label} total is outside the approved range`);
  }
  let previous = 0;
  const points = cumulativeMonthEnds(year).map((date, index) => {
    const value = numberField(row, `cumulative${String(index + 1).padStart(2, "0")}`, label);
    if (!Number.isInteger(value) || value < previous || value > members) {
      throw new Error(`${label} has invalid or decreasing cumulative counts`);
    }
    previous = value;
    return { date, members: value };
  });
  if (points[11].members !== members) {
    throw new Error(`${label} December does not reconcile with the annual distinct-member total`);
  }
  return { year: year + 543, asOf: `${year}-12-31`, grain: "month-end", members, points };
}

async function queryCumulativeYear(token, year) {
  const fields = [calculation("members", "COUNTD([INVESTOR_CODE])")];
  cumulativeMonthEnds(year).forEach((date, index) => {
    // COUNTD at every cutoff avoids double-counting a member who appears in two months.
    fields.push(calculation(`cumulative${String(index + 1).padStart(2, "0")}`,
      `COUNTD(IF DATE([TR_DATE]) <= #${date}# THEN [INVESTOR_CODE] END)`));
  });
  const rows = await queryDatasource(token, `Full-year cumulative query ${year + 543}`,
    fields, ["1", "3"], { minDate: `${year}-01-01`, maxDate: `${year}-12-31` });
  return validateCumulativeYear(expectSingleRow(rows, `Cumulative year ${year + 543}`), year);
}

const context = {window:{}};
vm.runInNewContext(await readFile(LIVE_FILE, "utf8"),context,{timeout:1000});
const previous = context.window[liveKey];
const base = current ? {} : loadBaseData(await readFile(DATA_FILE,"utf8"));
let token;

try {
  token = await signIn();
  const metadataCaptions = await readDatasourceMetadata(token);
  const genderField = resolveGenderField(metadataCaptions);
  const campaignField = resolveCampaignField(metadataCaptions);
  console.log(`Approved gender aggregate field: ${genderField}`);
  console.log(`Approved campaign aggregate field: ${campaignField}`);

  await syncYear();
  async function syncYear(){
  const summaryRows = await queryDatasource(token, "New-member summary query", [
    calculation("members", "COUNTD([INVESTOR_CODE])"),
    calculation("money", "SUM([PRINCIPLE])"),
    calculation("avg", "AVG([PRINCIPLE])"),
    calculation("median", "MEDIAN([PRINCIPLE])"),
    calculation("min", "MIN([PRINCIPLE])"),
    calculation("max", "MAX([PRINCIPLE])"),
    calculation("asOf", "MAX([TR_DATE])")
  ], ["1", "3"]);

  if (current && !previous && (!summaryRows.length ||
      (summaryRows.length === 1 && !summaryRows[0].asOf && Number(summaryRows[0].members || 0) === 0))) {
    console.log("Waiting for first Tableau transactions for 2570");
    return;
  }
  const summary = expectSingleRow(summaryRows, "New-member summary query");
  const members = Math.round(numberField(summary, "members", "New-member summary query"));
  const money = roundMoney(numberField(summary, "money", "New-member summary query"));
  const avg = roundMoney(numberField(summary, "avg", "New-member summary query"));
  const median = roundMoney(numberField(summary, "median", "New-member summary query"));
  const min = roundMoney(numberField(summary, "min", "New-member summary query"));
  const max = roundMoney(numberField(summary, "max", "New-member summary query"));
  const rawAsOf = textField(summary, "asOf", "New-member summary query");
  console.log(`Tableau aggregate MAX(TR_DATE): ${rawAsOf}`);
  const asOf = normalizeDate(rawAsOf, "New-member summary query");
  if (previous && asOf < previous.meta.periodEnd) throw new Error("Refusing older cutoff");
  const priorAsOf = `${PRIOR_YEAR_AD}${asOf.slice(4)}`;

  const [monthResult, dailyResult, channelResult, channelTypeResult, campaignResult, ageResult, occupationResult, regionResult, provinceResult, genderResult, statusResult, priorSummaryRows, priorMonthResult, priorDailyResult] = await Promise.all([
    queryDatasource(token, "Monthly aggregate query", [
      { fieldCaption: "TR_DATE", function: "TRUNC_MONTH", fieldAlias: "month", sortPriority: 1 },
      { fieldCaption: "INVESTOR_CODE", function: "COUNTD", fieldAlias: "members" },
      { fieldCaption: "PRINCIPLE", function: "SUM", fieldAlias: "money" }
    ], ["1", "3"]),
    queryDatasource(token, "Daily aggregate query", [
      { fieldCaption: "TR_DATE", function: "TRUNC_DAY", fieldAlias: "date", sortPriority: 1 },
      { fieldCaption: "INVESTOR_CODE", function: "COUNTD", fieldAlias: "members" }
    ], ["1", "3"]),
    queryDatasource(token, "Channel aggregate query", [
      { fieldCaption: "TR_CHANNEL_NAME", fieldAlias: "name" },
      { fieldCaption: "INVESTOR_CODE", function: "COUNTD", fieldAlias: "members" },
      { fieldCaption: "PRINCIPLE", function: "SUM", fieldAlias: "money" }
    ], ["1", "3"]),
    queryDatasource(token, "Channel-type aggregate query", [
      { fieldCaption: "TR_CHANNEL_TYPE", fieldAlias: "code" },
      { fieldCaption: "INVESTOR_CODE", function: "COUNTD", fieldAlias: "members" },
      { fieldCaption: "PRINCIPLE", function: "SUM", fieldAlias: "money" }
    ], ["1", "3"]),
    queryDatasource(token, "Campaign aggregate query", [
      { fieldCaption: campaignField, fieldAlias: "name" },
      { fieldCaption: "INVESTOR_CODE", function: "COUNTD", fieldAlias: "members" },
      { fieldCaption: "PRINCIPLE", function: "SUM", fieldAlias: "money" }
    ], ["1", "3"]),
    queryDatasource(token, "Age aggregate query", ageFields(), ["1", "3"]),
    queryDatasource(token, "Occupation aggregate query", [
      { fieldCaption: "อาชีพ", fieldAlias: "name" },
      { fieldCaption: "INVESTOR_CODE", function: "COUNTD", fieldAlias: "members" },
      { fieldCaption: "PRINCIPLE", function: "SUM", fieldAlias: "money" }
    ], ["1", "3"]),
    queryDatasource(token, "Region aggregate query", [
      { fieldCaption: "ภาค", fieldAlias: "name" },
      { fieldCaption: "INVESTOR_CODE", function: "COUNTD", fieldAlias: "members" },
      { fieldCaption: "PRINCIPLE", function: "SUM", fieldAlias: "money" }
    ], ["1", "3"]),
    queryDatasource(token, "Province aggregate query", [
      { fieldCaption: "จังหวัด", fieldAlias: "name" },
      { fieldCaption: "INVESTOR_CODE", function: "COUNTD", fieldAlias: "members" },
      { fieldCaption: "PRINCIPLE", function: "SUM", fieldAlias: "money" }
    ], ["1", "3"]),
    queryDatasource(token, "Gender aggregate query", [
      { fieldCaption: genderField, fieldAlias: "name" },
      { fieldCaption: "INVESTOR_CODE", function: "COUNTD", fieldAlias: "members" },
      { fieldCaption: "PRINCIPLE", function: "SUM", fieldAlias: "money" }
    ], ["1", "3"]),
    queryDatasource(token, "Status aggregate query", [
      { fieldCaption: "MEMBER_STATUS", fieldAlias: "name" },
      { fieldCaption: "INVESTOR_CODE", function: "COUNTD", fieldAlias: "members" },
      { fieldCaption: "PRINCIPLE", function: "SUM", fieldAlias: "money" }
    ], ["1", "3"]),
    queryDatasource(token, "Prior-year summary query", [
      calculation("members", "COUNTD([INVESTOR_CODE])"),
      calculation("money", "SUM([PRINCIPLE])")
    ], ["1", "3"], { minDate: PRIOR_PERIOD_START, maxDate: priorAsOf }),
    queryDatasource(token, "Prior-year monthly aggregate query", [
      { fieldCaption: "TR_DATE", function: "TRUNC_MONTH", fieldAlias: "month", sortPriority: 1 },
      { fieldCaption: "INVESTOR_CODE", function: "COUNTD", fieldAlias: "members" },
      { fieldCaption: "PRINCIPLE", function: "SUM", fieldAlias: "money" }
    ], ["1", "3"], { minDate: PRIOR_PERIOD_START, maxDate: priorAsOf }),
    queryDatasource(token, "Prior-year daily aggregate query", [
      { fieldCaption: "TR_DATE", function: "TRUNC_DAY", fieldAlias: "date", sortPriority: 1 },
      { fieldCaption: "INVESTOR_CODE", function: "COUNTD", fieldAlias: "members" }
    ], ["1", "3"], { minDate: PRIOR_PERIOD_START, maxDate: priorAsOf })
  ]);

  if (!Number.isInteger(members) || members < 1 || members > 1_000_000) {
    throw new Error("New-member total is outside the approved validation range");
  }
  const previousMembers = Number(previous?.totals?.members || base?.totals?.members || 0);
  if (previousMembers && members < previousMembers * 0.8) {
    throw new Error("New-member total decreased by more than 20%; refusing to overwrite the dashboard");
  }
  if (money < 0 || avg < 0 || median < 0 || min < 0 || max < min) {
    throw new Error("New-member monetary aggregates failed validation");
  }
  assertClose(avg, money / members, 0.1, "Average first contribution");

  const months = monthlyRows(monthResult, asOf);
  const priorSummary = expectSingleRow(priorSummaryRows, "Prior-year summary query");
  const priorMembers = Math.round(numberField(priorSummary, "members", "Prior-year summary query"));
  const priorMonths = monthlyRows(
    priorMonthResult,
    priorAsOf,
    "Prior-year monthly query",
    PRIOR_PERIOD_START,
    priorAsOf
  );
  const priorDaily = dailyRows(
    priorDailyResult,
    priorAsOf,
    "Prior-year daily query",
    PRIOR_PERIOD_START,
    priorAsOf
  );
  const daily = dailyRows(dailyResult, asOf);
  const channels = channelRows(channelResult);
  const channelTypes = channelTypeRows(channelTypeResult);
  const allCampaigns = campaignRows(campaignResult, members, money);
  const campaigns = topRowsWithOther(allCampaigns, 14, "แคมเปญ").map((row) => ({
    ...row,
    code: row.code || "*"
  }));
  const ages = ageRows(expectSingleRow(ageResult, "Age aggregate query"), members, money);
  const occupations = validateDimensionRows(dimensionRows(occupationResult, "Occupation aggregate query"), members, money, "Occupation aggregate query");
  const regions = validateDimensionRows(dimensionRows(regionResult, "Region aggregate query"), members, money, "Region aggregate query");
  const allProvinces = validateDimensionRows(dimensionRows(provinceResult, "Province aggregate query"), members, money, "Province aggregate query");
  const provinces = topRowsWithOther(allProvinces, 20, "จังหวัด");
  const genders = validateDimensionRows(dimensionRows(genderResult, "Gender aggregate query"), members, money, "Gender aggregate query");
  const statuses = statusRows(statusResult, members, money);
  if (!months.length || !priorMonths.length || !daily.length || !priorDaily.length || !channels.length || !channelTypes.length || !campaigns.length || !ages.length || !occupations.length || !regions.length || !provinces.length || !genders.length || !statuses.length) {
    throw new Error("One or more approved aggregate breakdowns returned no rows");
  }
  if (!Number.isInteger(priorMembers) || priorMembers < 1 || priorMembers > 1_000_000) {
    throw new Error("Prior-year member total is outside the approved validation range");
  }
  if (priorMonths.length !== months.length) {
    throw new Error("Prior-year comparison did not return the same number of calendar months");
  }
  months.forEach((month) => {
    const monthNumber = month.key.slice(5, 7);
    if (!priorMonths.some((prior) => prior.key.slice(5, 7) === monthNumber)) {
      throw new Error(`Prior-year comparison is missing calendar month ${monthNumber}`);
    }
  });
  assertClose(roundMoney(sum(months, "money")), money, 1, "Monthly money");
  assertClose(roundMoney(sum(channels, "money")), money, 1, "Channel money");
  assertClose(roundMoney(sum(channelTypes, "money")), money, 1, "Channel-type money");
  if (Math.abs(sum(months, "members") - members) > Math.max(10, members * 0.02)) {
    throw new Error("Monthly member counts differ from the distinct-member total by more than 2%");
  }
  if (Math.abs(sum(daily, "members") - sum(months, "members")) > Math.max(10, members * 0.02)) {
    throw new Error("Daily member counts differ from the monthly member counts by more than 2%");
  }
  if (sum(daily, "members") !== members) {
    throw new Error("Current-year daily member counts do not exactly reconcile with the distinct-member total");
  }
  if (Math.abs(sum(priorMonths, "members") - priorMembers) > Math.max(10, priorMembers * 0.02)) {
    throw new Error("Prior-year monthly member counts differ from the prior-year distinct-member total by more than 2%");
  }
  if (Math.abs(sum(priorDaily, "members") - sum(priorMonths, "members")) > Math.max(10, priorMembers * 0.02)) {
    throw new Error("Prior-year daily member counts differ from the prior-year monthly member counts by more than 2%");
  }
  if (sum(priorDaily, "members") !== priorMembers) {
    throw new Error("Prior-year daily member counts do not exactly reconcile with the prior-year distinct-member total");
  }


  const priorMoney = roundMoney(numberField(priorSummary, "money", "Prior-year summary query"));
  const historicalYears = [{
    year: PRIOR_YEAR_BE, asOf: priorAsOf, members: priorMembers, money: priorMoney,
    months: validateHistoryMonths(priorMonths, priorAsOf, PRIOR_YEAR_AD, priorMembers, priorMoney)
  }];
  // Query one historical year at a time to keep the Tableau workload bounded.
  for (let year = YEAR_AD - 2; year >= HISTORY_START_YEAR_AD; year -= 1) {
    const history = await queryHistoryYear(token, year, asOf);
    if (history) historicalYears.push(history);
  }

  const cumulativeYears = [];
  for (let year = YEAR_AD - 1; year >= HISTORY_START_YEAR_AD; year -= 1) {
    cumulativeYears.push(await queryCumulativeYear(token, year));
  }

  let memberDrive;
  if (base.memberDrive) {
    const allocated = (base.memberDrive.weekly || []).reduce(
      (total, week) => total + Object.values(week.values || {}).reduce((subtotal, value) => subtotal + Number(value || 0), 0),
      0
    );
    const pendingMembers = Math.max(0, members - Number(base.memberDrive.carryOver || 0) - allocated);
    memberDrive = {
      asOf,
      pending: {
        members: pendingMembers,
        from: base.memberDrive.pending?.from || "2026-08-10",
        to: asOf,
        label: "รอจัดสรรเข้าแคมเปญ"
      }
    };
  }

  const displayDate = thaiDate(asOf);
  const totals = { members, money, avg, median, min, max };
  const findings = latestFindings({
    totals,
    channels,
    campaigns: allCampaigns,
    ages,
    occupations,
    regions,
    provinces,
    genders,
    months,
    asOf,
    displayDate
  });
  const caveats = [
    `ยอดรวม รายเดือน ช่องทาง แคมเปญ ช่วงอายุ อาชีพ พื้นที่ เพศ สถานะ และข้อสังเกต อัปเดตจาก Tableau ถึง ${displayDate} โดยใช้ข้อมูล aggregate เท่านั้น`,
    `เดือน ${THAI_MONTHS[Number(asOf.slice(5, 7)) - 1]} เป็นข้อมูลถึงวันที่ ${Number(asOf.slice(8, 10))} และอาจยังไม่ครบเดือน`,
    "รายการที่ Tableau ไม่ระบุรหัสแคมเปญแสดงเป็น “ไม่มีแคมเปญ” และรวมอยู่ในการกระทบยอด",
    "ป้ายกำกับ TR_CHANNEL_TYPE (แอป/โมบายแบงก์กิ้ง/เคาน์เตอร์/ตัวแทน) เป็นการตีความจากรูปแบบข้อมูล ยังไม่ได้ยืนยันกับเจ้าของข้อมูล",
    "คำอธิบายรหัส MEMBER_STATUS (A/Q/A3/R3/C/R1) เป็นการอนุมานและยังไม่ได้ยืนยันกับเจ้าของข้อมูล"
  ];
  const live = {
    meta: {
      year: YEAR_BE, periodStart: PERIOD_START, periodEnd: asOf,
      periodLabel: `1 ม.ค. – ${displayDate}`,
      dataAsOf: displayDate,
      summaryAsOf: displayDate,
      summaryMembers: members,
      summarySource: "Tableau · VIEW_BI_DS (VizQL Data Service)",
      latestSource: "Tableau · VIEW_BI_DS",
      autoRefresh: "tableau-10m",
      comparisonAsOf: thaiDate(priorAsOf),
      comparisonBasis: "เดือนที่จบแล้วเทียบเต็มเดือน; เดือนล่าสุดเทียบถึงวันที่เดียวกันของทุกปี",
      ageAsOf: displayDate,
      ageMembers: members,
      occupationAsOf: displayDate,
      occupationMoneyAsOf: displayDate,
      areaAsOf: displayDate,
      areaMoneyAsOf: displayDate,
      genderStatusAsOf: displayDate,
      detailAsOf: displayDate,
      campaignAsOf: displayDate,
      findingsAsOf: displayDate,
      liveSections: ["totals", "months", "priorMonths", "historicalYears", "cumulativeYears", "daily", "priorDaily", "channels", "channelTypes", "campaigns", "ages", "occupations", "regions", "provinces", "genders", "statuses", "findings", "caveats"]
    },
    totals,
    priorYear: { year: PRIOR_YEAR_BE, asOf: priorAsOf, members: priorMembers },
    ...(memberDrive ? { memberDrive } : {}),
    months,
    priorMonths,
    historicalYears,
    cumulativeYears,
    daily,
    priorDaily,
    channels,
    channelTypes,
    campaigns,
    ages,
    occupations,
    regions,
    provinces,
    genders,
    statuses,
    findings,
    caveats
  };

  const payload = `/* Generated from aggregate-only Tableau VDS queries. Do not edit manually. */\nwindow.${liveKey} = ${JSON.stringify(live, null, 2)};\n`;
  const fingerprint = createHash("sha256").update(payload).digest("hex").slice(0, 12);
  let index = await readFile(INDEX_FILE, "utf8");
  const cachePattern = current ? /data\/tableau-2570\.js\?v=[A-Za-z0-9._-]+/g : /data\/tableau-live\.js\?v=[A-Za-z0-9._-]+/g;
  const cacheMatches = index.match(cachePattern);
  if (!cacheMatches || cacheMatches.length !== 1) {
    throw new Error("Expected one Tableau live-data cache-buster in index.html");
  }
  index = index.replace(cachePattern, `data/${liveName}?v=${fingerprint}`);

  await writeFile(LIVE_FILE, payload, "utf8");
  await writeFile(INDEX_FILE, index, "utf8");

  console.log(`Tableau aggregate sync passed: ${members.toLocaleString("en-US")} members as of ${displayDate}`);
  console.log(`Approved live sections: ${live.meta.liveSections.join(", ")}`);
  console.log("No person-level rows, unrestricted metadata, or credentials were written to the repository");
  }
} finally {
  if (token) await signOut(token);
}
